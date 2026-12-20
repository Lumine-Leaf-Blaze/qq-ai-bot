import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './config.js';

/**
 * 成语词库（assets/idioms.json，29502 条四字成语 + 拼音）。
 *
 * 为什么需要：7B 本地模型记不住成语，玩成语接龙会编出「Pru套」「意气」
 * 「屈意逢迎」这种东西。所以给它一份真词表 —— 出言前先把候选喂进提示词，
 * 出言后再校验一遍：不是词表里的就不算数。
 *
 * 还支持「同音接龙」：像「画龙点睛」→ 以「睛」开头根本没有成语，
 * 但同音的「精」字头有很多（精打细算…），成语接龙本来也允许同音。
 */

const FILE = join(ROOT, 'assets', 'idioms.json');

let WORDS = null; // Set<string>
let BY_CHAR = null; // Map<char, string[]>
let BY_PINYIN = null; // Map<normPinyin, string[]>  首字同音的成语
let PINYIN_OF = null; // Map<word, string[]>

/** 去掉声调：ā á ǎ à → a */
function normPinyin(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function loadIdioms(log) {
  if (WORDS) return true;
  if (!existsSync(FILE)) {
    log?.warn?.(`没找到成语词库 ${FILE}，成语接龙功能关闭`);
    return false;
  }
  try {
    const raw = JSON.parse(readFileSync(FILE, 'utf8'));
    WORDS = new Set();
    BY_CHAR = new Map();
    BY_PINYIN = new Map();
    PINYIN_OF = new Map();

    for (const item of raw) {
      const w = Array.isArray(item) ? item[0] : item.word;
      const py = Array.isArray(item) ? item[1] : item.pinyin || '';
      if (!w) continue;
      WORDS.add(w);

      if (!BY_CHAR.has(w[0])) BY_CHAR.set(w[0], []);
      BY_CHAR.get(w[0]).push(w);

      const syllables = String(py).split(/\s+/).map(normPinyin).filter(Boolean);
      PINYIN_OF.set(w, syllables);
      const first = syllables[0];
      if (first) {
        if (!BY_PINYIN.has(first)) BY_PINYIN.set(first, []);
        BY_PINYIN.get(first).push(w);
      }
    }
    log?.info?.(`成语词库已加载：${WORDS.size} 条`);
    return true;
  } catch (e) {
    log?.warn?.(`成语词库读取失败: ${e.message}`);
    return false;
  }
}

export function isIdiom(w) {
  return Boolean(WORDS && WORDS.has(w));
}

/** 从一段文本里找出所有真成语（按出现顺序） */
export function findIdiomsIn(text) {
  if (!WORDS || !text) return [];
  const s = String(text);
  const out = [];
  for (let i = 0; i + 4 <= s.length; i++) {
    const w = s.slice(i, i + 4);
    if (WORDS.has(w)) out.push(w);
  }
  return out;
}

/** 均匀采样，保证候选多样 */
function sample(arr, n) {
  if (!arr || !arr.length) return [];
  const picked = [];
  const step = Math.max(1, Math.floor(arr.length / n));
  for (let i = 0; i < arr.length && picked.length < n; i += step) picked.push(arr[i]);
  return picked;
}

/** 某个字的拼音（去声调），从词库里反查 */
export function pinyinOfChar(ch) {
  if (!PINYIN_OF) return null;
  for (const [w, syllables] of PINYIN_OF) {
    const i = w.indexOf(ch);
    if (i >= 0 && syllables[i]) return syllables[i];
  }
  return null;
}

/**
 * 接龙候选：
 *   1) 首字与 needChar 相同的成语（最标准）
 *   2) 若一条都没有，退而用「首字同音」的成语（睛 jīng → 精 jīng）
 */
export function candidatesFor(needChar, n = 12) {
  if (!BY_CHAR) return { exact: [], homophone: [], pinyin: null };

  const exact = sample(BY_CHAR.get(needChar), n);
  const py = pinyinOfChar(needChar);
  let homophone = [];
  if (py) homophone = sample((BY_PINYIN.get(py) || []).filter((w) => w[0] !== needChar), n);
  return { exact, homophone, pinyin: py };
}

/** 随机一个成语 */
export function randomIdiom() {
  if (!WORDS || !WORDS.size) return null;
  const arr = [...WORDS];
  return arr[Math.floor(Math.random() * arr.length)];
}
