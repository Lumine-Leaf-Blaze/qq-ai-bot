import { loadConfig } from './config.js';
import { createLogger } from './log.js';
import { createLLM } from './llm.js';
import { createMemory } from './memory.js';
import { createCore } from './core.js';
import { createOneBotBridge } from './bridge/onebot11.js';

const cfg = loadConfig();
const log = createLogger(cfg.logging.level || 'info');

async function runCheck() {
  log.info('=== 自检模式 ===');
  log.info(`配置文件: ${cfg._userConfigExists ? '已找到 config.json' : '未找到 config.json，正在使用 config.example.json（请复制一份并改名）'}`);
  log.info(`协议端地址: ${cfg.onebot.wsUrl}`);
  log.info(`模型: ${cfg.llm.provider} / ${cfg.llm.model} @ ${cfg.llm.baseUrl}`);

  const llm = createLLM(cfg, log);
  const h = await llm.health();
  log.info(`LLM 检查: ${h.ok ? 'OK' : '失败'} — ${h.detail}`);

  // 试连协议端
  const ok = await new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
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
  log.info(`协议端检查: ${ok ? 'OK — 可以连上' : '失败 — 协议端没启动或地址/Token 不对'}`);
  process.exit(h.ok && ok ? 0 : 1);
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

  bridge = createOneBotBridge(cfg, log.child('onebot'), {
    onMessage: (msg) => core.handle(msg).catch((e) => log.error(`处理消息出错: ${e.stack || e.message}`)),
    onCommand: async (cmd, msg) => {
      if (cmd === 'reset') {
        core.resetSession(msg);
        await bridge.sendText('好的，这段对话我忘掉啦 🙂', msg);
      }
    },
  });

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
