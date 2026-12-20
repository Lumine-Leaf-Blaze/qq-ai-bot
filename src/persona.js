import { readFileSync, existsSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { ROOT } from './config.js';

/**
 * 加载人设。
 * 优先用 config.persona.cardFile 指向的「人设卡」文件（可直接编辑的 Markdown），
 * 找不到/为空时回退到 config.persona.systemPrompt。
 */
export function loadPersona(cfg, log) {
  const p = cfg.persona || {};
  let prompt = p.systemPrompt || '';
  let source = 'config.json > persona.systemPrompt';

  if (p.cardFile) {
    const file = isAbsolute(p.cardFile) ? p.cardFile : join(ROOT, p.cardFile);
    if (existsSync(file)) {
      // 去掉给人看的 HTML 注释（人设卡里用来写编辑说明），不发给模型
      const raw = readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '').trim();
      if (raw) {
        prompt = raw;
        source = p.cardFile;
      } else {
        log?.warn(`人设卡是空文件，改用 config 里的 systemPrompt: ${file}`);
      }
    } else {
      log?.warn(`人设卡不存在，改用 config 里的 systemPrompt: ${file}`);
    }
  }

  return { prompt, source };
}
