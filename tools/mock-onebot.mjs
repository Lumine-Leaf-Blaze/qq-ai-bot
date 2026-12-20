/**
 * 测试用：极简 OneBot v11 WebSocket 服务端（RFC6455 手写，仅用于本地联调）
 */
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.argv[2] || 3001);
const SELF_ID = 10086;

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
  if (payload.length < 126) {
    header = Buffer.from([0x81, payload.length]);
  } else if (payload.length < 65536) {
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

const server = http.createServer((_, res) => res.writeHead(426).end());
server.on('upgrade', (req, socket) => {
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

  // 1) 模拟协议端给的生命周期事件
  send({ time: Math.floor(Date.now() / 1000), self_id: SELF_ID, post_type: 'meta_event', meta_event_type: 'lifecycle', sub_type: 'connect' });

  socket.on('data', (chunk) => {
    for (const f of parseFrames(state, chunk)) {
      if (f.opcode === 0x8) {
        socket.end();
        continue;
      }
      if (f.opcode !== 0x1) continue;
      const req = JSON.parse(f.payload.toString('utf8'));
      console.log(`[MOCK] 收到动作: ${req.action}`);

      if (req.action === 'get_login_info') {
        send({ status: 'ok', retcode: 0, data: { user_id: SELF_ID, nickname: '测试小号' }, echo: req.echo });
      } else if (req.action === 'send_private_msg' || req.action === 'send_group_msg') {
        const segs = (req.params.message || []).map((s) => (s.type === 'text' ? s.data.text : `[@${s.data.qq}]`));
        console.log(`[MOCK] >>> 机器人要发送(${req.action}): ${segs.join('')}`);
        send({ status: 'ok', retcode: 0, data: { message_id: Math.floor(Math.random() * 1e6) }, echo: req.echo });
      } else {
        send({ status: 'ok', retcode: 0, data: {}, echo: req.echo });
      }
    }
  });

  // 2) 连上 2 秒后丢一条私聊消息过来
  setTimeout(() => {
    console.log('[MOCK] <<< 注入私聊消息');
    send({
      self_id: SELF_ID,
      post_type: 'message',
      message_type: 'private',
      sub_type: 'friend',
      message_id: 1,
      user_id: 20001,
      sender: { user_id: 20001, nickname: '小明' },
      message: [{ type: 'text', data: { text: '你好呀，你是谁？' } }],
      raw_message: '你好呀，你是谁？',
      time: Math.floor(Date.now() / 1000),
    });
  }, 2000);

  // 3) 再过 9 秒丢一条群聊 @ 消息
  setTimeout(() => {
    console.log('[MOCK] <<< 注入群聊@消息');
    send({
      self_id: SELF_ID,
      post_type: 'message',
      message_type: 'group',
      sub_type: 'normal',
      message_id: 2,
      group_id: 888888,
      group_name: '测试群',
      user_id: 20002,
      sender: { user_id: 20002, nickname: '老王', card: '王哥' },
      message: [
        { type: 'at', data: { qq: String(SELF_ID), name: '小娜' } },
        { type: 'text', data: { text: ' 用一句话解释什么是量子力学' } },
      ],
      raw_message: '@小娜 用一句话解释什么是量子力学',
      time: Math.floor(Date.now() / 1000),
    });
  }, 11000);

  // 4) 群聊里没有 @ 也没关键词的消息，应该被忽略
  setTimeout(() => {
    console.log('[MOCK] <<< 注入群聊无关消息（应当忽略）');
    send({
      self_id: SELF_ID,
      post_type: 'message',
      message_type: 'group',
      sub_type: 'normal',
      message_id: 3,
      group_id: 888888,
      group_name: '测试群',
      user_id: 20003,
      sender: { user_id: 20003, nickname: '路人甲' },
      message: [{ type: 'text', data: { text: '今天晚上吃什么呢' } }],
      raw_message: '今天晚上吃什么呢',
      time: Math.floor(Date.now() / 1000),
    });
  }, 25000);
});

server.listen(PORT, '127.0.0.1', () => console.log(`[MOCK] OneBot 协议端已启动 ws://127.0.0.1:${PORT}`));
