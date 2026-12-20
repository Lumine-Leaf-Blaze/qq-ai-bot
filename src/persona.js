import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { ROOT } from './config.js';

/**
 * 人设卡热加载。
 *
 * 优先用 config.persona.cardFile 指向的「人设卡」文件（可直接编辑的 Markdown），
 * 找不到/为空时回退到 config.persona.systemPrompt。
 * 每次取用前检查文件 mtime：改完保存即生效，**不用重启机器人**。
 */
export function loadPersona(cfg, log) {
  const p = cfg.persona || {};
  const fallback = { prompt: p.systemPrompt || '', source: 'config.json > persona.systemPrompt' };
  const file = p.cardFile ? (isAbsolute(p.cardFile) ? p.cardFile : join(ROOT, p.cardFile)) : null;

  let cache = null; // { prompt, source, mtimeMs }
  let warned = false;

  function readCard() {
    if (!file) return null;

    if (!existsSync(file)) {
      if (!warned) {
        log?.warn(`人设卡不存在，改用 config 里的 systemPrompt: ${file}`);
        warned = true;
      }
      return null;
    }

    let st;
    try {
      st = statSync(file);
    } catch {
      return cache;
    }
    if (cache && cache.mtimeMs === st.mtimeMs) return cache;

    // 去掉给人看的 HTML 注释（人设卡里用来写编辑说明），不发给模型
    let raw = '';
    try {
      raw = readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '').trim();
    } catch (e) {
      log?.warn(`人设卡读取失败: ${e.message}`);
      return cache;
    }

    if (!raw) {
      log?.warn(`人设卡是空文件，改用 config 里的 systemPrompt: ${file}`);
      return null;
    }

    const isReload = cache !== null;
    cache = { prompt: raw, source: p.cardFile, mtimeMs: st.mtimeMs };
    if (isReload) log?.info(`人设卡已重新加载（${raw.length} 字）`);
    warned = false;
    return cache;
  }

  const loadPersona_once = () => readCard() || fallback;

  // 首次加载就打一次日志
  const first = loadPersona_once();
  log?.info(`人设来源: ${first.source} (${first.prompt.length} 字)`);

  return {
    /** 每次调用都会按需重读人设卡（mtime 变了才真正读盘） */
    current: loadPersona_once,
    /** 兼容旧用法：拿到当前 prompt 字符串 */
    get prompt() {
      return loadPersona_once().prompt;
    },
    get source() {
      return loadPersona_once().source;
    },
  };
}
