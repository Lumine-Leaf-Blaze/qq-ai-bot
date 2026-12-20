import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function readJson(p) {
  return JSON.parse(readFileSync(p, 'utf8'));
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** 递归合并：over 覆盖 base，数组整体替换 */
function deepMerge(base, over) {
  if (!isPlainObject(base) || !isPlainObject(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    out[k] = isPlainObject(v) && isPlainObject(base[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
}

export function loadConfig() {
  const examplePath = join(ROOT, 'config.example.json');
  const userPath = join(ROOT, 'config.json');

  if (!existsSync(examplePath)) {
    throw new Error(`缺少 ${examplePath}`);
  }
  const base = readJson(examplePath);
  const cfg = existsSync(userPath) ? deepMerge(base, readJson(userPath)) : base;

  // 允许用环境变量覆盖关键项（便于临时调试）
  if (process.env.QQBOT_WS_URL) cfg.onebot.wsUrl = process.env.QQBOT_WS_URL;
  if (process.env.QQBOT_TOKEN) cfg.onebot.accessToken = process.env.QQBOT_TOKEN;
  if (process.env.OLLAMA_URL) cfg.llm.baseUrl = process.env.OLLAMA_URL;
  if (process.env.OLLAMA_MODEL) cfg.llm.model = process.env.OLLAMA_MODEL;

  cfg._userConfigExists = existsSync(userPath);
  return cfg;
}
