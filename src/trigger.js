/**
 * 回复触发规则：决定某条收到的消息要不要回。
 */

const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

/**
 * @param {object} msg 归一化消息
 *   { scene:'private'|'group', userId, groupId, text, atMe, raw }
 * @returns {{reply:boolean, reason:string, text:string}}
 */
export function decide(msg, cfg) {
  const t = cfg.trigger;
  const f = cfg.filter;
  const text = clean(msg.text);

  if (f.ignoreSelf && msg.fromSelf) return { reply: false, reason: 'self' };
  // 来自别的机器人的消息：默认不接话（避免两个机器人无限对聊）
  if (msg.fromBot && !t.replyToBots) return { reply: false, reason: 'bot-to-bot-off' };
  if (f.userBlacklist?.includes(String(msg.userId))) return { reply: false, reason: 'blacklist-user' };
  if (text.length < (f.minLength ?? 1)) return { reply: false, reason: 'too-short' };

  if (msg.scene === 'private') {
    if (!t.privateAlwaysReply) return { reply: false, reason: 'private-disabled' };
    return { reply: true, reason: 'private', text };
  }

  // group
  if (f.groupWhitelist?.length && !f.groupWhitelist.includes(String(msg.groupId))) {
    return { reply: false, reason: 'group-not-whitelisted' };
  }

  // 机器人和机器人对聊：开了 replyToBots 就直接接话，不看 @ / 关键词
  // （轮次上限在 core.js 里按 botChainMax 控制，防止无限套娃）
  if (msg.fromBot && t.replyToBots) {
    return { reply: true, reason: 'bot-to-bot', text };
  }

  if (t.groupReplyOnAt && msg.atMe) {
    return { reply: true, reason: 'at', text: stripKeywords(text, t.groupKeywords) };
  }

  const hit = t.groupKeywords?.find((k) => text.toLowerCase().includes(String(k).toLowerCase()));
  if (hit) {
    if (t.requireKeywordPrefix) {
      if (!text.toLowerCase().startsWith(String(hit).toLowerCase())) return { reply: false, reason: 'keyword-not-prefix' };
    }
    return { reply: true, reason: `keyword:${hit}`, text: stripKeywords(text, t.groupKeywords) };
  }

  if (t.groupRandomReplyRate > 0 && Math.random() < t.groupRandomReplyRate) {
    return { reply: true, reason: 'random', text };
  }

  return { reply: false, reason: 'no-trigger' };
}

/** 触发后去掉开头的关键词（如 "@小娜 "/"小娜，"），让模型看到干净的问题 */
function stripKeywords(text, keywords = []) {
  let out = text;
  for (const k of keywords) {
    if (!k) continue;
    const re = new RegExp(`^\\s*(?:@|＠)?${escapeRe(String(k))}\\s*[:：,，、]?\\s*`, 'i');
    out = out.replace(re, '');
  }
  return out.trim() || text;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
