import { decide } from './trigger.js';
import { loadPersona } from './persona.js';

/** 极简信号量：限制同时进行的 LLM 请求数（本地模型并发能力有限） */
function createLimiter(max) {
  let active = 0;
  const waiting = [];
  return async function run(task) {
    if (active >= max) {
      await new Promise((resolve) => waiting.push(resolve));
    }
    active++;
    try {
      return await task();
    } finally {
      active--;
      const next = waiting.shift();
      if (next) next();
    }
  };
}

/** 清理模型输出的 markdown / 噪声，适配 QQ 纯文本 */
export function tidyReply(text, cfg) {
  let out = (text || '').trim();
  // 去掉整体包裹的代码块围栏
  out = out.replace(/^```[a-zA-Z]*\s*\n?([\s\S]*?)\n?```$/m, '$1').trim();
  // 去掉 markdown 加粗/标题符号
  out = out.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,6}\s+/gm, '');
  // 压缩过多空行
  out = out.replace(/\n{3,}/g, '\n\n');
  const max = cfg.output.maxReplyChars;
  if (max > 0 && out.length > max) {
    // 优先在句子边界截断，别把一句话/括号劈开
    const head = out.slice(0, max);
    const cut = Math.max(
      head.lastIndexOf('。'),
      head.lastIndexOf('！'),
      head.lastIndexOf('？'),
      head.lastIndexOf('~'),
      head.lastIndexOf('～'),
      head.lastIndexOf(')'),
      head.lastIndexOf('）'),
    );
    out = cut >= Math.floor(max * 0.5) ? head.slice(0, cut + 1).trimEnd() : head.trimEnd() + '…';
  }
  return out;
}

export function createCore(cfg, { llm, memory, log, send }) {
  const run = createLimiter(Math.max(1, cfg.trigger.maxConcurrent || 1));
  const sessionKeyOf = (m) => (m.scene === 'group' ? `group:${m.groupId}` : `private:${m.userId}`);
  const lastReplyAt = new Map();
  const botChain = new Map(); // 会话 -> 连续接机器人话的轮数

  // 人设：优先读 persona/*.md 人设卡（支持热加载），回退 config.persona.systemPrompt
  const persona = loadPersona(cfg, log);

  /**
   * 长度硬约束：放在系统提示词最前面模型才最听话。
   * 人设卡里写「尽量短」往往不管用（实测 40~60 字），
   * 加这段之后稳定压到 12~20 字，所以做进代码里、由 config 控制。
   */
  function lengthDirective() {
    const n = Number(cfg.output.targetReplyChars) || 0;
    if (n <= 0) return '';
    return (
      `【最高优先级·输出长度】每次回复只准一句话，**硬性不超过 ${n} 个汉字**（括号动作和颜文字也算在内）。` +
      '禁止解释、禁止举例、禁止反问、禁止补充说明。写多了就是错。\n\n'
    );
  }

  function buildMessages(key, userText, msg) {
    const sys = lengthDirective() + persona.current().prompt;
    const history = memory.get(key);
    const who = msg.senderName
      ? `[${msg.scene === 'group' ? `群聊 ${msg.groupName || msg.groupId}` : '私聊'}] ${msg.senderName} 说：`
      : '';
    return [
      { role: 'system', content: sys },
      ...history.map((h) => ({ role: h.role, content: h.content })),
      { role: 'user', content: who + userText },
    ];
  }

  return {
    /** 处理一条归一化消息；返回是否有回复 */
    async handle(msg) {
      const d = decide(msg, cfg);
      if (!d.reply) {
        log.debug(`跳过(${d.reason}) ${msg.scene}:${msg.groupId ?? msg.userId} ${String(msg.text).slice(0, 30)}`);
        return { replied: false, reason: d.reason };
      }

      const key = sessionKeyOf(msg);

      // 机器人对聊的轮次保护：同一会话里连着接机器人的话最多 botChainMax 轮，
      // 人类一说话就归零。防止两个机器人无限套娃刷屏。
      if (msg.fromBot) {
        const n = botChain.get(key) || 0;
        const max = Number(cfg.trigger.botChainMax);
        const limit = Number.isFinite(max) && max >= 0 ? max : 4;
        if (n >= limit) {
          log.info(`机器人对聊已达上限 ${limit} 轮，停止接话（${key}）`);
          return { replied: false, reason: 'bot-chain-limit' };
        }
        botChain.set(key, n + 1);
      } else {
        botChain.set(key, 0);
      }

      const text = d.text || msg.text;
      if (text.length > cfg.filter.maxInputChars) {
        log.info(`输入过长，截断到 ${cfg.filter.maxInputChars} 字`);
      }
      const userText = text.slice(0, cfg.filter.maxInputChars);

      const cool = cfg.trigger.cooldownMs || 0;
      const last = lastReplyAt.get(key) || 0;
      const wait = Math.max(0, cool - (Date.now() - last));
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));

      return run(async () => {
        const t0 = Date.now();
        log.info(`回应(${d.reason}) ${key} <- ${userText.slice(0, 60)}`);
        try {
          const messages = buildMessages(key, userText, msg);
          const raw = await llm.chat(messages);
          const reply = tidyReply(raw, cfg);
          if (!reply) {
            log.warn('模型返回空内容');
            return { replied: false, reason: 'empty-reply' };
          }

          memory.append(key, 'user', userText);
          memory.append(key, 'assistant', reply);

          if (cfg.output.typingDelayMs > 0) {
            await new Promise((r) => setTimeout(r, cfg.output.typingDelayMs));
          }
          await send(reply, msg);
          lastReplyAt.set(key, Date.now());
          log.info(`已回复 ${key} (${reply.length} 字, ${Date.now() - t0}ms)`);
          return { replied: true, reply };
        } catch (e) {
          log.error(`回复失败: ${e.message}`);
          await send(`[出错了] ${e.message}`, msg).catch(() => {});
          return { replied: false, reason: 'error', error: e.message };
        }
      });
    },

    /** 简单指令：/reset 清空当前会话上下文 */
    resetSession(msg) {
      memory.reset(sessionKeyOf(msg));
    },
  };
}
