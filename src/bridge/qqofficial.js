/**
 * QQ 官方机器人（QQ Bot 开放平台）桥接 —— WebSocket 长连接模式
 *
 * 协议要点（据官方文档 bot.q.qq.com/wiki）：
 *   1) 换取凭证：POST https://api.bot.qq.com/app/getAppAccessToken {appId, clientSecret}
 *   2) 取网关：  GET  https://api.bot.qq.com/gateway   -> { url: "wss://api.bot.qq.com/websocket/" }
 *   3) 长连接：  收到 op10 Hello(heartbeat_interval) 后发 op2 Identify
 *                token 格式为 "QQBot {AccessToken}"，intents 1<<25 (GROUP_AND_C2C_EVENT)
 *   4) 心跳：    op1，d 为收到的最新 s；回 op11 Heartbeat ACK
 *   5) 断线：    op6 Resume 带 session_id + seq；op9 Invalid Session 需重新 Identify
 *   6) 收事件：  C2C_MESSAGE_CREATE / GROUP_AT_MESSAGE_CREATE / GROUP_MESSAGE_CREATE
 *   7) 发消息：  POST /v2/users/{user_openid}/messages   或
 *                /v2/groups/{group_openid}/messages  （msg_type=0 文本，带 msg_id 为被动回复）
 *
 * 零依赖：只用 Node 内置 fetch 与 WebSocket。
 */

const OP = {
  DISPATCH: 0,
  HEARTBEAT: 1,
  IDENTIFY: 2,
  RESUME: 6,
  RECONNECT: 7,
  INVALID_SESSION: 9,
  HELLO: 10,
  HEARTBEAT_ACK: 11,
};

const GROUP_AND_C2C_INTENT = 1 << 25; // 33554432

export function createQQOfficialBridge(cfg, log, { onMessage, onCommand }) {
  const o = cfg.qqOfficial || {};
  const apiBase = (o.apiBase || 'https://api.bot.qq.com').replace(/\/+$/, '');
  const intents = Number(o.intents) || GROUP_AND_C2C_INTENT;

  let token = null;
  let tokenExpireAt = 0;
  let ws = null;
  let sessionId = null;
  let lastSeq = null;
  let heartbeatTimer = null;
  let reconnectTimer = null;
  let attempt = 0;
  let stopped = false;
  let selfInfo = null;

  const seenIds = new Set(); // 事件去重（平台可能重复推送同一 msg_id）
  const replySeq = new Map(); // msg_id -> 已回复次数（msg_seq 必须递增且唯一）

  // ---------- 凭证 ----------
  async function getToken(force = false) {
    if (!force && token && Date.now() < tokenExpireAt - 60_000) return token;
    if (!o.appId || !o.appSecret) throw new Error('缺少 qqOfficial.appId / appSecret，请到 q.qq.com 机器人管理端获取');
    const res = await fetch(`${apiBase}/app/getAppAccessToken`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ appId: String(o.appId), clientSecret: String(o.appSecret) }),
    });
    const text = await res.text();
    let j;
    try {
      j = JSON.parse(text);
    } catch {
      throw new Error(`getAppAccessToken 返回非 JSON: ${text.slice(0, 200)}`);
    }
    if (!j.access_token) throw new Error(`获取 access_token 失败: ${text.slice(0, 200)}`);
    token = j.access_token;
    tokenExpireAt = Date.now() + (Number(j.expires_in) || 7200) * 1000;
    log.info(`access_token 已获取（有效期 ${j.expires_in}s）`);
    return token;
  }

  async function api(path, { method = 'GET', body } = {}) {
    const t = await getToken();
    const res = await fetch(`${apiBase}${path}`, {
      method,
      headers: { authorization: `QQBot ${t}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} -> HTTP ${res.status}: ${text.slice(0, 200)}`);
    try {
      return text ? JSON.parse(text) : {};
    } catch {
      return { raw: text };
    }
  }

  // ---------- 事件归一化 ----------
  function normalize(eventType, d) {
    if (!d) return null;
    if (eventType === 'C2C_MESSAGE_CREATE') {
      return {
        scene: 'private',
        userId: d.author?.user_openid || d.author?.id,
        senderName: d.author?.username || '好友',
        groupId: null,
        groupName: null,
        text: String(d.content ?? '').trim(),
        atMe: true, // 私聊天然是找机器人
        fromSelf: false,
        fromBot: Boolean(d.author?.bot),
        messageId: d.id,
        raw: d,
      };
    }
    if (eventType === 'GROUP_AT_MESSAGE_CREATE' || eventType === 'GROUP_MESSAGE_CREATE') {
      return {
        scene: 'group',
        userId: d.author?.member_openid || d.author?.id,
        senderName: d.author?.member_nickname || d.author?.username || '群友',
        groupId: d.group_openid,
        groupName: d.group_openid,
        text: String(d.content ?? '').trim(), // GROUP_AT 已自动去掉 @机器人 前缀
        atMe: eventType === 'GROUP_AT_MESSAGE_CREATE',
        fromSelf: false,
        fromBot: Boolean(d.author?.bot),
        messageId: d.id,
        raw: d,
      };
    }
    return null;
  }

  // ---------- 发送 ----------
  function nextSeq(msgId) {
    if (!msgId) return 1;
    const n = (replySeq.get(msgId) || 0) + 1;
    replySeq.set(msgId, n);
    if (replySeq.size > 800) {
      // 简单的老记录清理
      const firstKey = replySeq.keys().next().value;
      replySeq.delete(firstKey);
    }
    return n;
  }

  async function sendText(text, msg) {
    const body = { msg_type: 0, content: String(text), msg_seq: nextSeq(msg.messageId) };
    if (msg.messageId) body.msg_id = msg.messageId; // 被动回复（60 分钟内有效，单聊 4 次 / 群聊 5 次）

    const path =
      msg.scene === 'group'
        ? `/v2/groups/${encodeURIComponent(msg.groupId)}/messages`
        : `/v2/users/${encodeURIComponent(msg.userId)}/messages`;

    const r = await api(path, { method: 'POST', body });
    log.debug(`已发送(${msg.scene}) id=${r.id || '?'}`);
    return r;
  }

  // ---------- 长连接 ----------
  function sendJson(obj) {
    if (!ws || ws.readyState !== 1) return false;
    try {
      ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  function startHeartbeat(intervalMs) {
    stopHeartbeat();
    heartbeatTimer = setInterval(() => {
      sendJson({ op: OP.HEARTBEAT, d: lastSeq });
    }, intervalMs);
  }

  function stopHeartbeat() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  async function identify() {
    const t = await getToken(true);
    const ok = sendJson({
      op: OP.IDENTIFY,
      d: {
        token: `QQBot ${t}`,
        intents,
        shard: [0, 1],
        properties: { $os: 'linux', $browser: 'qq-ai-bot', $device: 'qq-ai-bot' },
      },
    });
    log.info(ok ? `已发送 Identify（intents=${intents}）` : 'Identify 发送失败：连接不可用');
  }

  async function resume() {
    const t = await getToken();
    const ok = sendJson({ op: OP.RESUME, d: { token: `QQBot ${t}`, session_id: sessionId, seq: lastSeq } });
    log.info(ok ? `已发送 Resume（session=${sessionId}）` : 'Resume 发送失败：连接不可用');
  }

  async function handlePayload(raw) {
    let p;
    try {
      p = JSON.parse(typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8'));
    } catch {
      return;
    }

    switch (p.op) {
      case OP.HELLO: {
        const interval = Number(p.d?.heartbeat_interval) || 45000;
        log.info(`收到 Hello，心跳周期 ${interval}ms`);
        startHeartbeat(interval);
        if (sessionId) await resume();
        else await identify();
        break;
      }
      case OP.DISPATCH: {
        if (typeof p.s === 'number') lastSeq = p.s;
        await handleDispatch(p.t, p.d, p.id);
        break;
      }
      case OP.HEARTBEAT_ACK:
        log.debug('心跳 ACK');
        break;
      case OP.HEARTBEAT:
        sendJson({ op: OP.HEARTBEAT, d: lastSeq });
        break;
      case OP.RECONNECT:
        log.warn('服务端要求重连(7)');
        try {
          ws?.close();
        } catch {}
        break;
      case OP.INVALID_SESSION:
        log.warn('会话无效(9)，下次连接将重新 Identify');
        sessionId = null;
        lastSeq = null;
        try {
          ws?.close();
        } catch {}
        break;
      default:
        log.debug(`未处理的 op=${p.op}`);
    }
  }

  async function handleDispatch(t, d, eventId) {
    if (t === 'READY') {
      sessionId = d?.session_id || null;
      selfInfo = d?.user || null;
      log.info(`鉴权成功：${selfInfo?.username || '机器人'} (${selfInfo?.id || '?'})`);
      return;
    }

    if (t === 'RESUMED') {
      log.info('会话已恢复(RESUMED)');
      return;
    }

    if (t !== 'C2C_MESSAGE_CREATE' && t !== 'GROUP_AT_MESSAGE_CREATE' && t !== 'GROUP_MESSAGE_CREATE') {
      log.debug(`忽略事件 ${t}`);
      return;
    }

    const key = d?.id || eventId;
    if (key) {
      if (seenIds.has(key)) {
        log.debug(`重复事件，已跳过 ${key}`);
        return;
      }
      seenIds.add(key);
      if (seenIds.size > 2000) {
        const first = seenIds.values().next().value;
        seenIds.delete(first);
      }
    }

    const msg = normalize(t, d);
    if (!msg || !msg.text) return;
    log.debug(`收到 ${t} ${msg.scene} ${msg.groupId ?? msg.userId} <- ${msg.text.slice(0, 50)}`);

    if (msg.text === '/reset' || msg.text === '重置对话') {
      await onCommand?.('reset', msg);
      return;
    }
    if (msg.text === '/help') {
      await sendText(
        '我可以这样用：\n1) 私聊直接跟我说话\n2) 群里 @我 或者提到关键词\n3) 发送 /reset 清空当前对话记忆',
        msg,
      );
      return;
    }
    await onMessage?.(msg);
  }

  async function connect() {
    if (stopped) return;
    let url;
    try {
      const gw = await api('/gateway');
      url = gw.url;
      if (!url) throw new Error(`未拿到网关地址: ${JSON.stringify(gw).slice(0, 150)}`);
    } catch (e) {
      log.error(`获取网关失败: ${e.message}`);
      return scheduleReconnect();
    }

    log.info(`连接网关 ${url}`);
    try {
      ws = new WebSocket(url);
    } catch (e) {
      log.error(`WebSocket 创建失败: ${e.message}`);
      return scheduleReconnect();
    }

    ws.addEventListener('open', () => {
      attempt = 0;
      log.info('网关已连接');
    });
    ws.addEventListener('message', (ev) => {
      handlePayload(ev.data).catch((e) => log.error(`事件处理出错: ${e.stack || e.message}`));
    });
    ws.addEventListener('close', (ev) => {
      stopHeartbeat();
      log.warn(`网关连接断开 (code=${ev.closeCode ?? ev.code ?? '?'})`);
      scheduleReconnect();
    });
    ws.addEventListener('error', (e) => {
      log.debug(`WebSocket 错误: ${e.message || e.type || 'unknown'}`);
    });
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer) return;
    attempt++;
    const base = Number(o.reconnectDelayMs) || 3000;
    const delay = Math.min(base * Math.min(attempt, 6), 30000);
    log.info(`${Math.round(delay / 1000)} 秒后重连（第 ${attempt} 次）`);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  return {
    start() {
      stopped = false;
      connect();
    },
    stop() {
      stopped = true;
      stopHeartbeat();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {}
    },
    sendText,
    api,
    /** 自检：凭证是否可用 */
    async health() {
      try {
        if (!o.appId || !o.appSecret) return { ok: false, detail: '未填写 qqOfficial.appId / appSecret' };
        const t = await getToken(true);
        const gw = await api('/gateway');
        return {
          ok: Boolean(t && gw?.url),
          detail: gw?.url ? `凭证有效，网关 ${gw.url}` : '凭证有效但未取到网关',
        };
      } catch (e) {
        return { ok: false, detail: e.message };
      }
    },
    get selfInfo() {
      return selfInfo;
    },
  };
}
