const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

function ts() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function createLogger(level = 'info') {
  const min = LEVELS[level] ?? LEVELS.info;

  const emit = (lvl, tag, args) => {
    if (LEVELS[lvl] < min) return;
    const prefix = `${ts()} [${lvl.toUpperCase()}]${tag ? ` [${tag}]` : ''}`;
    const line = args
      .map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.stack || a.message : JSON.stringify(a)))
      .join(' ');
    const out = lvl === 'error' || lvl === 'warn' ? process.stderr : process.stdout;
    out.write(`${prefix} ${line}\n`);
  };

  return {
    debug: (...a) => emit('debug', '', a),
    info: (...a) => emit('info', '', a),
    warn: (...a) => emit('warn', '', a),
    error: (...a) => emit('error', '', a),
    child: (tag) => ({
      debug: (...a) => emit('debug', tag, a),
      info: (...a) => emit('info', tag, a),
      warn: (...a) => emit('warn', tag, a),
      error: (...a) => emit('error', tag, a),
    }),
  };
}
