/**
 * 测试用：极简「QQ 官方机器人」平台模拟器（HTTP 接口 + WebSocket 网关）
 *
 * 用法：
 *   node tools/mock-qqofficial.mjs 4501
 * 然后把 config.json 的 qqOfficial.apiBase 指向 http://127.0.0.1:4501，
 * appId/appSecret 随便填（模拟器不校验）。
 *
 * 模拟的接口：
 *   POST /app/getAppAccessToken   -> { access_token, expires_in }
 *   GET  /gateway                 -> { url: "ws://127.0.0.1:4501/ws" }
 *   POST /v2/users/:openid/messages  （打印机器人发出的私聊消息）
 *   POST /v2/groups/:gid/messages    （打印机器人发出的群消息）
 *
 * 模拟的事件（连上后按时间注入）：
 *   2s  C2C_MESSAGE_CREATE        私聊消息
 *   13s GROUP_AT_MESSAGE_CREATE   群里 @机器人
 *   26s GROUP_MESSAGE_CREATE      群里没 @，但提到关键词（验证关键词触发）
 */
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.argv[2] || 4501);
const BOT = { id: 'mock-bot', username: '小娜（模拟机器人）' };

function accept(key) {
  return crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
}

function parseFrames(state, chunk) {
  state.buf = Buffer.concat([state.buf, chunk]);
  const out = [];
  while (true) {
    const b = state.buf;
    if (b.length < 2) break;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) === 0x80;
    let len = b[1] & 0x7f;
    let off = 2;
    if (len === 126) {
      if (b.length < 4) break;
      len = b.readUInt16BE(2);
      off = 4;
    } else if (len === 127) {
      if (b.length < 10) break;
      len = Number(b.readBigUInt64BE(2));
      off = 10;
    }
    let mask = null;
    if (masked) {
      if (b.length < off + 4) break;
      mask = b.subarray(off, off + 4);
      off += 4;
    }
    if (b.length < off + len) break;
    let payload = b.subarray(off, off + len);
    if (mask) payload = payload.map((x, i) => x ^ mask[i % 4]);
    state.buf = b.subarray(off + len);
    out.push({ opcode, payload });
  }
  return out;
}

function encodeText(str) {
  const payload = Buffer.from(str, 'utf8');
  let header;
  if (payload.length < 126) header = Buffer.from([0x81, payload.length]);
  else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  return Buffer.concat([header, payload]);
}

const server = http.createServer((req, res) => {
  const parts = (req.url || '').split('?')[0].split('/').filter(Boolean);
  const json = (code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(obj));
  };

  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.method === 'POST' && req.url === '/app/getAppAccessToken') {
      console.log('[MOCK] 换取 access_token');
      return json(200, { access_token: 'MOCK_TOKEN', expires_in: '7200' });
    }
    if (req.method === 'GET' && req.url === '/gateway') {
      console.log('[MOCK] 下发网关地址');
      return json(200, { url: `ws://127.0.0.1:${PORT}/ws` });
    }
    // /v2/users/{openid}/messages   或   /v2/groups/{gid}/messages
    if (req.method === 'POST' && parts[0] === 'v2' && parts[3] === 'messages') {
      let payload = {};
      try {
        payload = JSON.parse(body || '{}');
      } catch {}
      const kind = parts[1] === 'groups' ? '群聊' : '私聊';
      console.log(`[MOCK] >>> 机器人发送(${kind} ${parts[2]}): ${payload.content}`);
      console.log(`        (msg_type=${payload.msg_type}, msg_id=${payload.msg_id}, msg_seq=${payload.msg_seq})`);
      return json(200, { id: `mock-${Date.now()}`, timestamp: new Date().toISOString() });
    }
    return json(404, { message: 'not found' });
  });
});

server.on('upgrade', (req, socket) => {
  if (!(req.url || '').startsWith('/ws')) return socket.destroy();
  const key = req.headers['sec-websocket-key'];
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept(key)}\r\n\r\n`,
  );
  socket.on('error', () => {});
  const state = { buf: Buffer.alloc(0) };
  const send = (obj) => socket.write(encodeText(JSON.stringify(obj)));

  let seq = 0;
  const dispatch = (t, d) => send({ op: 0, s: ++seq, t, d });

  // 1) Hello
  send({ op: 10, d: { heartbeat_interval: 45000 } });

  socket.on('data', (chunk) => {
    for (const f of parseFrames(state, chunk)) {
      if (f.opcode === 0x8) {
        socket.end();
        continue;
      }
      if (f.opcode !== 0x1) continue;
      const p = JSON.parse(f.payload.toString('utf8'));
      if (p.op === 2) {
        console.log(`[MOCK] 收到 Identify（intents=${p.d?.intents}）`);
        dispatch('READY', { version: 1, session_id: 'mock-session-1', user: BOT, shard: [0, 1] });
      } else if (p.op === 1) {
        console.log(`[MOCK] 收到心跳（seq=${p.d}）`);
        send({ op: 11 });
      } else if (p.op === 6) {
        console.log('[MOCK] 收到 Resume');
        dispatch('RESUMED', {});
      } else {
        console.log(`[MOCK] 收到 op=${p.op}`);
      }
    }
  });

  setTimeout(() => {
    console.log('[MOCK] <<< 注入私聊消息 C2C_MESSAGE_CREATE');
    dispatch('C2C_MESSAGE_CREATE', {
      id: 'mock-c2c-1',
      author: { user_openid: 'USER_OPENID_1', username: '小明' },
      content: '你好呀，你是谁？',
      timestamp: new Date().toISOString(),
    });
  }, 2000);

  setTimeout(() => {
    console.log('[MOCK] <<< 注入群聊@消息 GROUP_AT_MESSAGE_CREATE');
    dispatch('GROUP_AT_MESSAGE_CREATE', {
      id: 'mock-grp-1',
      group_openid: 'GROUP_OPENID_1',
      author: { member_openid: 'MEMBER_OPENID_1', member_nickname: '老王' },
      content: '用一句话解释什么是量子力学', // 官方已去掉 @机器人 前缀
      timestamp: new Date().toISOString(),
    });
  }, 13000);

  setTimeout(() => {
    console.log('[MOCK] <<< 注入群聊关键词消息 GROUP_MESSAGE_CREATE（没 @ 但提到关键词）');
    dispatch('GROUP_MESSAGE_CREATE', {
      id: 'mock-grp-2',
      group_openid: 'GROUP_OPENID_1',
      author: { member_openid: 'MEMBER_OPENID_2', member_nickname: '小李' },
      content: '小娜 今天晚上吃什么好',
      timestamp: new Date().toISOString(),
    });
  }, 26000);
});

server.listen(PORT, '127.0.0.1', () => console.log(`[MOCK] QQ 官方机器人模拟平台已启动 http://127.0.0.1:${PORT}`));
