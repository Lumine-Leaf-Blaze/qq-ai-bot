import { loadConfig } from './config.js';
import { createLogger } from './log.js';
import { createLLM } from './llm.js';
import { createMemory } from './memory.js';
import { createCore } from './core.js';
import { createOneBotBridge } from './bridge/onebot11.js';
import { createQQOfficialBridge } from './bridge/qqofficial.js';

const cfg = loadConfig();
const log = createLogger(cfg.logging.level || 'info');

const TRANSPORTS = {
  'qq-official': { label: 'QQ 官方机器人', create: createQQOfficialBridge },
  onebot: { label: 'OneBot 11 协议端', create: createOneBotBridge },
};

function makeBridge(l, handlers) {
  const t = cfg.transport || 'qq-official';
  const def = TRANSPORTS[t];
  if (!def) {
    throw new Error(`未知的 transport: ${t}（可选：${Object.keys(TRANSPORTS).join(' / ')}）`);
  }
  return { def, bridge: def.create(cfg, l.child('bridge'), handlers) };
}

async function runCheck() {
  log.info('=== 自检模式 ===');
  log.info(`配置文件: ${cfg._userConfigExists ? 'config.json' : 'config.example.json（请复制一份并改名）'}`);
  log.info(`接入方式: ${cfg.transport} —— ${TRANSPORTS[cfg.transport]?.label || '未知'}`);
  log.info(`LLM: ${cfg.llm.provider} / ${cfg.llm.model} @ ${cfg.llm.baseUrl}`);

  let ok = true;

  const llm = createLLM(cfg, log);
  const lh = await llm.health();
  ok = ok && lh.ok;
  log.info(`LLM 检查: ${lh.ok ? 'OK' : '失败'} — ${lh.detail}`);

  const { def, bridge } = makeBridge(log, {});
  if (typeof bridge.health === 'function') {
    const bh = await bridge.health();
    ok = ok && bh.ok;
    log.info(`${def.label} 检查: ${bh.ok ? 'OK' : '失败'} — ${bh.detail}`);
  } else if (cfg.transport === 'onebot') {
    // OneBot 只能试连一下 WebSocket
    const reachable = await new Promise((resolve) => {
      let done = false;
      const finish = (v) => {
        if (!done) {
          done = true;
          resolve(v);
        }
      };
      try {
        const ws = new WebSocket(cfg.onebot.wsUrl);
        const t = setTimeout(() => finish(false), 6000);
        ws.addEventListener('open', () => {
          clearTimeout(t);
          ws.close();
          finish(true);
        });
        ws.addEventListener('error', () => {
          clearTimeout(t);
          finish(false);
        });
      } catch {
        finish(false);
      }
    });
    ok = ok && reachable;
    log.info(`OneBot 协议端检查: ${reachable ? 'OK — 可以连上' : '失败 — 协议端没启动或地址/Token 不对'}`);
  }

  process.exit(ok ? 0 : 1);
}

if (process.argv.includes('--check')) {
  await runCheck();
} else {
  const llm = createLLM(cfg, log.child('llm'));
  const memory = createMemory(cfg, log.child('memory'));

  let bridge;
  const core = createCore(cfg, {
    llm,
    memory,
    log: log.child('core'),
    send: (text, msg) => bridge.sendText(text, msg),
  });

  const made = makeBridge(log, {
    onMessage: (msg) => core.handle(msg).catch((e) => log.error(`处理消息出错: ${e.stack || e.message}`)),
    onCommand: async (cmd, msg) => {
      if (cmd === 'reset') {
        core.resetSession(msg);
        await bridge.sendText('好的，这段对话我忘掉啦 🙂', msg);
      }
    },
  });
  bridge = made.bridge;

  log.info(`接入方式: ${cfg.transport} —— ${made.def.label}`);

  const h = await llm.health();
  if (!h.ok) log.warn(`LLM 自检未通过: ${h.detail}`);
  else log.info(`LLM 就绪: ${h.detail}`);

  bridge.start();
  log.info('机器人已启动，Ctrl+C 退出');

  const bye = () => {
    log.info('正在退出...');
    bridge.stop();
    process.exit(0);
  };
  process.on('SIGINT', bye);
  process.on('SIGTERM', bye);
}
