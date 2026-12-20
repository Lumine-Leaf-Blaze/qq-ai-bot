/**
 * OneBot v11 桥接（正向 WebSocket 客户端）
 * 协议层（NapCat / LuckyLilliaBot / Lagrange 等）对外开 WebSocket 服务，本 bot 主动连上去。
 * 用 Node 内置 WebSocket，零依赖。
 */

function segmentText(seg) {
  if (!seg) return '';
  if (typeof seg === 'string') return seg;
  switch (seg.type) {
    case 'text':
      return seg.data?.text ?? '';
    case 'face':
      return '[表情]';
    case 'image':
      return '[图片]';
    case 'record':
      return '[语音]';
    case 'video':
      return '[视频]';
    case 'file':
      return '[文件]';
    case 'at': {
      const q = seg.data?.qq;
      return q === 'all' ? '@全体成员' : `@${seg.data?.name || q}`;
    }
    case 'reply':
      return '';
    default:
      return '';
  }
}

export function normalizeOneBot(event, selfId) {
  if (event.post_type !== 'message') return null;
  if (event.user_id != null && selfId != null && String(event.user_id) === String(selfId)) return null;

  const segs = Array.isArray(event.message)
    ? event.message
    : [{ type: 'text', data: { text: String(event.raw_message ?? event.message ?? '') } }];

  const atMe = segs.some((s) => s?.type === 'at' && String(s.data?.qq) === String(selfId));
  const text = segs
    .map(segmentText)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

  const isGroup = event.message_type === 'group';
  return {
    scene: isGroup ? 'group' : 'private',
    userId: String(event.user_id),
    senderName: event.sender?.card || event.sender?.nickname || String(event.user_id),
    groupId: isGroup ? String(event.group_id) : null,
    groupName: isGroup ? event.group_name || String(event.group_id) : null,
    text,
    atMe,
    fromSelf: false,
    fromBot: false, // OneBot 协议没有「是否机器人」标记
    messageId: event.message_id,
    raw: event,
  };
}

export function createOneBotBridge(cfg, log, { onMessage, onCommand }) {
  const { wsUrl, accessToken, reconnectDelayMs } = cfg.onebot;
  const url = accessToken
    ? `${wsUrl}${wsUrl.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(accessToken)}`
    : wsUrl;

  let ws = null;
  let selfId = null;
  let stopped = false;
  let attempt = 0;
  const pending = new Map(); // echo -> {resolve, reject}

  function api(action, params = {}) {
    return new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== 1) return reject(new Error('WebSocket 未连接'));
      const echo = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const timer = setTimeout(() => {
        pending.delete(echo);
        reject(new Error(`调用 ${action} 超时`));
      }, 30000);
      pending.set(echo, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      ws.send(JSON.stringify({ action, params, echo }));
    });
  }

  async function sendText(text, msg) {
    const wantAt = cfg.output.atSender && msg.scene === 'group';
    const message = [];
    if (wantAt) message.push({ type: 'at', data: { qq: msg.userId } });
    message.push({ type: 'text', data: { text: (wantAt ? ' ' : '') + text } });

    const payload = { message, auto_escape: false };
    if (msg.scene === 'group') {
      payload.group_id = Number(msg.groupId);
      const r = await api('send_group_msg', payload);
      log.debug(`群消息已发 id=${r?.message_id}`);
      return r;
    }
    payload.user_id = Number(msg.userId);
    const r = await api('send_private_msg', payload);
    log.debug(`私聊已发 id=${r?.message_id}`);
    return r;
  }

  function connect() {
    if (stopped) return;
    log.info(`连接协议端 ${wsUrl} ...`);
    try {
      ws = new WebSocket(url);
    } catch (e) {
      log.error(`WebSocket 创建失败: ${e.message}`);
      return scheduleReconnect();
    }

    ws.addEventListener('open', async () => {
      attempt = 0;
      log.info('协议端已连接');
      try {
        const info = await api('get_login_info');
        selfId = info?.user_id ?? info?.data?.user_id ?? null;
        log.info(`登录 QQ: ${info?.nickname || '?'} (${selfId})`);
      } catch (e) {
        log.warn(`get_login_info 失败: ${e.message}`);
      }
    });

    ws.addEventListener('message', async (ev) => {
      let data;
      try {
        data = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      } catch {
        return;
      }

      // 动作响应
      if (data.echo && pending.has(data.echo)) {
        const p = pending.get(data.echo);
        pending.delete(data.echo);
        const status = data.status;
        if (status === 'failed' || data.retcode > 0) p.reject(new Error(data.message || data.wording || `retcode=${data.retcode}`));
        else p.resolve(data.data ?? data);
        return;
      }

      // 事件
      if (data.post_type === 'meta_event') {
        if (data.meta_event_type === 'lifecycle') log.info(`生命周期事件: ${data.sub_type}`);
        return;
      }
      if (data.post_type === 'message') {
        // 自身消息也要拿到 self_id，用于过滤
        if (selfId == null && data.self_id != null) {
          selfId = data.self_id;
          log.info(`从事件推断 self_id=${selfId}`);
        }
        const msg = normalizeOneBot(data, selfId ?? data.self_id);
        if (!msg) return;
        log.debug(`收到 ${msg.scene} ${msg.groupId ?? msg.userId} <- ${msg.text.slice(0, 50)}`);

        // 内置指令
        if (msg.text === '/reset' || msg.text === '重置对话') {
          await onCommand?.('reset', msg);
          return;
        }
        if (msg.text === '/help') {
          await sendText(`我可以这样用：\n1) 私聊直接跟我说话\n2) 群里 @我 或者提到关键词\n3) 发送 /reset 清空当前对话记忆`, msg);
          return;
        }
        await onMessage?.(msg);
      }
    });

    ws.addEventListener('close', (ev) => {
      log.warn(`连接断开 (code=${ev.code})`);
      for (const [, p] of pending) p.reject(new Error('连接已断开'));
      pending.clear();
      scheduleReconnect();
    });

    ws.addEventListener('error', (e) => {
      log.debug(`WebSocket 错误: ${e.message || e.type || 'unknown'}`);
    });
  }

  function scheduleReconnect() {
    if (stopped) return;
    attempt++;
    const delay = Math.min(reconnectDelayMs * Math.min(attempt, 6), 30000);
    log.info(`${Math.round(delay / 1000)} 秒后重连（第 ${attempt} 次）`);
    setTimeout(connect, delay);
  }

  return {
    start() {
      stopped = false;
      connect();
    },
    stop() {
      stopped = true;
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    },
    sendText,
    api,
    get selfId() {
      return selfId;
    },
  };
}
