/**
 * LLM 客户端：同时支持 Ollama 原生接口与 OpenAI 兼容接口。
 * 用 Node 内置 fetch，无需任何第三方依赖。
 */

function joinUrl(base, path) {
  return base.replace(/\/+$/, '') + path;
}

/** 把 NDJSON 流按行解析成对象序列 */
async function* ndjson(res) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      try {
        yield JSON.parse(line);
      } catch {
        /* 忽略不完整行 */
      }
    }
  }
  const tail = buf.trim();
  if (tail) {
    try {
      yield JSON.parse(tail);
    } catch {
      /* ignore */
    }
  }
}

/** 把 SSE 流解析成 data: 负载序列 */
async function* sse(res) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        yield JSON.parse(payload);
      } catch {
        /* ignore */
      }
    }
  }
}

export function createLLM(cfg, log) {
  const { provider, baseUrl, model, apiKey, temperature, numPredict, numCtx, timeoutMs } = cfg.llm;

  async function withTimeout(fn) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new Error('LLM 请求超时')), timeoutMs);
    try {
      return await fn(ac.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Ollama /api/chat 流式 */
  async function chatOllama(messages, { onDelta } = {}) {
    const res = await withTimeout((signal) =>
      fetch(joinUrl(baseUrl, '/api/chat'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          options: { temperature, num_predict: numPredict, num_ctx: numCtx },
        }),
        signal,
      }),
    );
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${await res.text().catch(() => '')}`);

    let text = '';
    for await (const chunk of ndjson(res)) {
      if (chunk.error) throw new Error(`Ollama 错误: ${chunk.error}`);
      const piece = chunk.message?.content;
      if (piece) {
        text += piece;
        onDelta?.(piece, text);
      }
      if (chunk.done) break;
    }
    return text.trim();
  }

  /** OpenAI 兼容 /v1/chat/completions 流式 */
  async function chatOpenAI(messages, { onDelta } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (apiKey) headers.authorization = `Bearer ${apiKey}`;
    const res = await withTimeout((signal) =>
      fetch(joinUrl(baseUrl, '/v1/chat/completions'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ model, messages, stream: true, temperature, max_tokens: numPredict }),
        signal,
      }),
    );
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${await res.text().catch(() => '')}`);

    let text = '';
    for await (const chunk of sse(res)) {
      const piece = chunk.choices?.[0]?.delta?.content;
      if (piece) {
        text += piece;
        onDelta?.(piece, text);
      }
    }
    return text.trim();
  }

  return {
    model,
    async chat(messages, opts = {}) {
      const fn = provider === 'openai' ? chatOpenAI : chatOllama;
      const t0 = Date.now();
      const reply = await fn(messages, opts);
      log.debug(`LLM 完成，${reply.length} 字 / ${Date.now() - t0}ms`);
      return reply;
    },
    /** 启动自检：模型是否可用 */
    async health() {
      try {
        if (provider === 'openai') {
          const res = await fetch(joinUrl(baseUrl, '/v1/models'));
          return { ok: res.ok, detail: `HTTP ${res.status}` };
        }
        const res = await fetch(joinUrl(baseUrl, '/api/tags'));
        if (!res.ok) return { ok: false, detail: `HTTP ${res.status}` };
        const j = await res.json();
        const names = (j.models || []).map((m) => m.name);
        const has = names.includes(model) || names.includes(`${model}:latest`);
        return { ok: has, detail: has ? `模型就绪: ${model}` : `未找到模型 ${model}，已装: ${names.join(', ') || '无'}` };
      } catch (e) {
        return { ok: false, detail: `连接失败: ${e.message}` };
      }
    },
  };
}
