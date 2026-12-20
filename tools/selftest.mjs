import { loadConfig } from '/mnt/d/AI_Projects/qq-ai-bot/src/config.js';
import { createLogger } from '/mnt/d/AI_Projects/qq-ai-bot/src/log.js';
import { createLLM } from '/mnt/d/AI_Projects/qq-ai-bot/src/llm.js';
import { createMemory } from '/mnt/d/AI_Projects/qq-ai-bot/src/memory.js';
import { createCore } from '/mnt/d/AI_Projects/qq-ai-bot/src/core.js';

const cfg = loadConfig();
const log = createLogger('info');
const llm = createLLM(cfg, log.child('llm'));
const memory = createMemory(cfg, log.child('mem'));

console.log('健康检查:', JSON.stringify(await llm.health()));

const sent = [];
const core = createCore(cfg, { llm, memory, log, send: async (t, m) => sent.push({ t, m }) });

// 1) 私聊必回
console.log('\n[1] 私聊:', JSON.stringify(await core.handle({
  scene: 'private', userId: '10001', senderName: '测试员', text: '你好，你是谁？', atMe: false, fromSelf: false
})));

// 2) 群里没 @ 没关键词 -> 应该跳过
console.log('[2] 群聊无触发:', JSON.stringify(await core.handle({
  scene: 'group', groupId: '555', groupName: '测试群', userId: '10001', senderName: '测试员',
  text: '今天天气不错', atMe: false, fromSelf: false
})));

// 3) 群里 @ -> 应该回复
console.log('[3] 群聊@:', JSON.stringify(await core.handle({
  scene: 'group', groupId: '555', groupName: '测试群', userId: '10002', senderName: '老王',
  text: '小娜 1+1等于几', atMe: true, fromSelf: false
})));

console.log('\n--- 实际发出的消息 ---');
sent.forEach((s, i) => console.log(i + 1, '>', s.t));
console.log('\n历史记录:', JSON.stringify(memory.get('private:10001')));
