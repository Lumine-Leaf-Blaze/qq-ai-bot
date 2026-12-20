import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './config.js';

const DATA_DIR = join(ROOT, 'data');
const FILE = join(DATA_DIR, 'history.json');
const MAX_SESSIONS = 200;

/**
 * 会话历史存储：按 sessionKey 分桶，落盘到 data/history.json
 * 会话键：private:<userId> / group:<groupId>
 */
export function createMemory(cfg, log) {
  const { maxHistoryTurns, maxHistoryChars } = cfg.persona;
  let store = {};
  let saveTimer = null;

  if (existsSync(FILE)) {
    try {
      store = JSON.parse(readFileSync(FILE, 'utf8'));
    } catch (e) {
      log.warn(`历史记录读取失败，已重置: ${e.message}`);
      store = {};
    }
  }

  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
        // 只保留最近活跃的若干会话，避免文件无限增长
        const keys = Object.keys(store);
        if (keys.length > MAX_SESSIONS) {
          const sorted = keys.sort((a, b) => (store[b].updatedAt || 0) - (store[a].updatedAt || 0));
          const keep = new Set(sorted.slice(0, MAX_SESSIONS));
          store = Object.fromEntries(Object.entries(store).filter(([k]) => keep.has(k)));
        }
        writeFileSync(FILE, JSON.stringify(store), 'utf8');
      } catch (e) {
        log.warn(`历史记录写入失败: ${e.message}`);
      }
    }, 2000);
  }

  function trim(list) {
    let out = list.slice(-Math.max(0, maxHistoryTurns * 2));
    let chars = out.reduce((n, m) => n + m.content.length, 0);
    while (out.length > 2 && chars > maxHistoryChars) {
      chars -= out[0].content.length;
      out = out.slice(1);
    }
    return out;
  }

  return {
    get(key) {
      return (store[key]?.messages ?? []).slice();
    },
    append(key, role, content) {
      const bucket = store[key] ?? { messages: [], updatedAt: 0 };
      bucket.messages.push({ role, content, ts: Date.now() });
      bucket.messages = trim(bucket.messages);
      bucket.updatedAt = Date.now();
      store[key] = bucket;
      scheduleSave();
    },
    reset(key) {
      delete store[key];
      scheduleSave();
    },
    stats() {
      return { sessions: Object.keys(store).length };
    },
  };
}
