# QQ AI 聊天机器人

用**本地 Ollama** 当大脑，接进 QQ 的 AI 聊天机器人。
整套跑在 **Windows** 上，Node 原生零依赖，不需要 Docker、不需要 Python。

支持两种接入方式，改 `config.json` 里一个字段就能切：

| 接入方式 | 说明 | 风险 |
|---|---|---|
| **`qq-official`**（默认，推荐） | 腾讯官方 QQ 机器人开放平台，走官方 API + WebSocket 长连接 | ✅ 零封号风险 |
| `onebot` | 第三方协议端（如 LuckyLilliaBot）伪装成一个真实 QQ 号 | ⚠️ 有风控风险 |

```
QQ 用户
   │  私聊 / 群里 @机器人
   ▼
┌────────────────────────── Windows ──────────────────────────┐
│  bridge 层（二选一）                                         │
│    qq-official  → 官方 WebSocket 网关                        │
│    onebot       → OneBot 11 协议端 (ws://127.0.0.1:3001)     │
│              │                                               │
│              ▼                                               │
│  qq-ai-bot（本项目，Node 原生零依赖）                        │
│    • 触发规则：私聊必回 / 群里 @ 或关键词才回                │
│    • 人设卡、会话记忆、并发与冷却控制                        │
│              │                                               │
└──────────────┼───────────────────────────────────────────────┘
               ▼  http://127.0.0.1:11434
         Ollama（本地）→ qwen2.5-ling / qwen2.5 / qwen3 ...
```

---

## 快速开始

### 0. 前置

- **Node.js ≥ 22**（`node -v` 检查）
- **Ollama** 在跑，且有一个聊天模型（`curl http://127.0.0.1:11434/api/tags`）

### 1. 走官方机器人（推荐）

#### 1.1 注册并创建机器人

1. 打开 <https://q.qq.com> 用 QQ 扫码登录开放平台
2. 完成 **主体认证**（个人主体：身份证 + 手机号 + 人脸识别）
3. 进入机器人管理端 → **创建机器人**
   - 个人认证开发者最多可建 **5 个**
4. 在管理端里拿到 **AppID** 和 **AppSecret**

#### 1.2 填进 `config.json`

```json
{
  "transport": "qq-official",
  "qqOfficial": {
    "appId": "你的 AppID",
    "appSecret": "你的 AppSecret",
    "intents": 33554432,
    "apiBase": "https://api.bot.qq.com",
    "reconnectDelayMs": 3000
  }
}
```

> `intents: 33554432` 就是 `1 << 25`（`GROUP_AND_C2C_EVENT`），订阅单聊消息和群 @ 消息，不用改。
> 不需要公网服务器，WebSocket 长连接即可。

#### 1.3 把机器人拉进群 / 开私聊

官方对**个人主体**有两个限制，必须知道：

| 场景 | 怎么做 |
|---|---|
| **群聊** | 只能加入**你自己是群主或管理员**的群。用**最新版手机 QQ** 添加机器人入群 |
| **私聊** | 到管理端「**开发设置**」里添加「**开发体验用户号码**」，只有白名单里的 QQ 号能和机器人私聊 |

**群里想「关键词触发」（不 @ 也回）？** 需要群主手动开权限。
群主在手机 QQ 里打开机器人资料页 →「设置权限」：

1. 打开「**接收全量消息能力**」→ 机器人能收到群里所有消息（关键词触发才有效）
2. 打开「**主动推送消息能力**」→ 机器人才能在群里主动发言

不开这两项的话，机器人只能收到 `@机器人` 的消息（也就是只能「@ 触发」）。

#### 1.4 启动

```bat
start.bat
```

环境自检（模型 + 凭证是否可用）：

```bat
check.bat
```

---

### 2. 走 OneBot 协议端（备选）

> 想让机器人进**别人的群**、想让群里所有人都能随意触发 —— 官方做不到，只能用这条。
> ⚠️ 这是伪装真实 QQ 号，违反 QQ 使用规则，有风控/封号风险，**务必用小号**。

1. 装协议端：LuckyLilliaBot（见文末「安装协议层」）
2. 配置里切过来：

```json
{ "transport": "onebot",
  "onebot": { "wsUrl": "ws://127.0.0.1:3001", "accessToken": "", "reconnectDelayMs": 3000 } }
```

3. 先启动协议层 `start-protocol.bat`，再启动 `start.bat`

⚠️ 同一个 QQ 号**不能同时在两台"电脑类"设备上登录**（QQ 规则：手机/平板/电脑各一个位）。
协议端默认模拟电脑端，会和你的电脑 QQ 互顶 —— 这就是必须用小号的原因。

---

### 3. 开机自启（可选）

```powershell
powershell -ExecutionPolicy Bypass -File .\install-autostart.ps1
```

---

## 配置说明 `config.json`

### 走哪个模型

```json
"llm": {
  "provider": "ollama",
  "baseUrl": "http://127.0.0.1:11434",
  "model": "qwen2.5-ling:latest",
  "temperature": 0.8,
  "numPredict": 512,
  "timeoutMs": 180000
}
```

`provider` 支持 `ollama`（本地原生接口）和 `openai`（任何 OpenAI 兼容的 `/v1/chat/completions`）。

**接 DeepSeek（推荐，比本地 7B 强很多）**：

```json
"llm": {
  "provider": "openai",
  "baseUrl": "https://api.deepseek.com",
  "model": "deepseek-chat",
  "apiKey": "sk-你的key",
  "temperature": 0.8,
  "numPredict": 80,
  "timeoutMs": 60000
}
```

`baseUrl` 带不带 `/v1` 都行（代码会自动处理）。同样的写法也能接硅基流动、通义、Kimi、OpenRouter 等。

> 本地 Ollama 的 7B 模型在「知识准确 / 成语 / 长对话」上明显吃力
> （会自造成语、记错事实），能用 API 就优先用 API。

### 人设 / 人设卡

人设写在 **`persona/default.md`** 这个「人设卡」里，改它就行，不用碰代码：

```json
"persona": {
  "name": "小娜",
  "cardFile": "persona/default.md",
  "systemPrompt": "...（人设卡不存在时的兜底）",
  "maxHistoryTurns": 12,
  "maxHistoryChars": 4000
}
```

- `cardFile` 指向的文件存在就用它，否则回退 `systemPrompt`
- 人设卡里 `<!-- ... -->` 注释是写给你看的，**不会发给模型**
- 想换个人设：复制 `persona/default.md` 成 `persona/小夜.md`，把 `cardFile` 指过去
- 改完重启机器人生效

人设卡结构建议：

| 段落 | 内容 |
|---|---|
| 基本信息 | 名字、身份、年龄感、**不是**什么 |
| 性格 | 几个关键词 + 一句解释 |
| 说话风格 | 长度、口气、语气词、emoji 态度 |
| 规则（必须遵守） | 硬约束，编号列出来 |
| 示例对话 | 几组问答，最能定住语气 |

### 什么时候回复

```json
"trigger": {
  "privateAlwaysReply": true,
  "groupReplyOnAt": true,
  "groupKeywords": ["小娜", "ai", "机器人"],
  "requireKeywordPrefix": false,
  "groupRandomReplyRate": 0,
  "maxConcurrent": 1,
  "cooldownMs": 1200
}
```

| 项 | 含义 |
|---|---|
| `privateAlwaysReply` | 私聊一律回复 |
| `groupReplyOnAt` | 群里被 @ 时回复 |
| `groupKeywords` | 群里消息包含这些词就回复（大小写不敏感） |
| `requireKeywordPrefix` | `true` = 关键词必须在句首才算触发 |
| `groupRandomReplyRate` | 群聊随机插话概率，`0` 关闭；`0.05` = 5% |
| `maxConcurrent` | 同时进行的模型请求数（本地模型别开太大） |
| `cooldownMs` | 同一会话两次回复的最小间隔，防刷屏 |

### 过滤与输出

```json
"filter": { "groupWhitelist": [], "userBlacklist": [], "maxInputChars": 1500 },
"output": { "maxReplyChars": 800, "atSender": true, "typingDelayMs": 300 }
```

- `groupWhitelist`：留空 = 所有群都生效；填群号/群 openid 就只在这些群工作
- `atSender`：群里回复时 @ 上提问的人（仅 OneBot 模式）
- `maxReplyChars`：回答截断长度

---

## 内置指令

在私聊或群里发这些：

| 指令 | 作用 |
|---|---|
| `/reset` 或 `重置对话` | 清空当前会话的记忆 |
| `/help` | 显示用法提示 |

---

## 自测 / 排错

### 不开 QQ 先测 AI 核心

```bash
node tools/selftest.mjs
```

### 模拟平台端到端联调（不用真 AppID）

```bash
# 终端 1：启动模拟的 QQ 官方平台
node tools/mock-qqofficial.mjs 4501
# 临时把 config.json 的 qqOfficial.apiBase 指向 http://127.0.0.1:4501，appId 随便填
# 终端 2：
node src/index.js
```

模拟平台会注入：私聊消息、群 @ 消息、群关键词消息，验证三种触发路径。

OneBot 路线同理：`node tools/mock-onebot.mjs 3001`

### 常见问题

| 现象 | 原因 / 处理 |
|---|---|
| `未填写 qqOfficial.appId / appSecret` | 到 <https://q.qq.com> 机器人管理端复制 AppID/AppSecret 填进 `config.json` |
| 私聊机器人没反应 | 个人主体需要先在管理端「开发设置」添加**开发体验用户号码** |
| 群里 @ 了不回 | ①机器人是否已在群里（个人主体只能加自己是群主的群）②群主是否开了「接收全量消息」 |
| 群里说关键词不回 | 群主没开「**接收全量消息能力**」，机器人收不到非 @ 的群消息 |
| `模型就绪` 显示未找到模型 | `config.json` 的 `model` 名字和 `ollama list` 对不上 |
| 连不上 Ollama | WSL 里的 Ollama 没跑；`curl http://127.0.0.1:11434/api/version` 验一下 |
| 回复很慢（十几秒） | 首次冷启动加载模型，之后就快了；或换小一点的模型 |
| OneBot 的 3001 端口没监听 | 协议端没登录成功，OneBot 插件在等服务就绪 |

---

## 目录结构

```
qq-ai-bot\
├─ config.json              ← 你的配置（改这个，不入库）
├─ config.example.json      ← 默认值参考
├─ start.bat                ← 启动 AI 机器人
├─ check.bat                ← 环境自检
├─ start-protocol.bat       ← 启动 QQ 协议层（仅 OneBot 路线需要）
├─ start-protocol-hidden.ps1  ← 同上，后台无窗口
├─ install-autostart.ps1    ← 加开机自启
├─ src/
│  ├─ index.js              入口（按 transport 选 bridge）
│  ├─ config.js             配置加载（递归合并默认值）
│  ├─ llm.js                Ollama / OpenAI 兼容客户端（流式）
│  ├─ memory.js             会话记忆（落盘 data/history.json）
│  ├─ trigger.js            触发规则
│  ├─ core.js               编排：触发→组装prompt→调模型→发消息
│  ├─ persona.js            加载人设卡
│  └─ bridge/
│     ├─ qqofficial.js      QQ 官方机器人（WebSocket 长连接）
│     └─ onebot11.js        OneBot 11 正向 WebSocket 客户端
├─ persona/
│  └─ default.md            ← 人设卡（改这个换性格）
├─ tools/
│  ├─ selftest.mjs          只测 AI 核心
│  ├─ mock-qqofficial.mjs   模拟官方平台（HTTP+WS），测官方 bridge
│  └─ mock-onebot.mjs       模拟 OneBot 协议端，测 OneBot bridge
├─ screenshots/
│  ├─ proof.png             功能自测截图（真实日志渲染）
│  └─ proof.html            同上，网页源文件
├─ protocol/                ← 第三方协议层，不入库（仅 OneBot 路线）
│  └─ luckylillia/          LuckyLilliaBot + 插件
├─ data/history.json        聊天记忆（自动生成，不入库）
└─ logs/                    运行日志（不入库）
```

---

## 功能截图

![功能自测](screenshots/proof.png)

上面这张是真实运行日志渲染出来的自测结果：私聊必回、群聊 @ 才回、
群聊无触发时静默忽略，用的都是本地 Ollama 的真实推理输出。

---

## 安装协议层（仅 OneBot 路线需要）

协议层是第三方组件（LuckyLilliaBot + 插件），体积大、含二进制和授权文件，
所以**不入库**，需要自己放一份到 `protocol\luckylillia\`。

1. 下载 CLI 包（约 3.3MB）解压到 `protocol\luckylillia\`：
   <https://github.com/LuckyLilliaDev/LuckyLilliaBot/releases/latest>
2. 在该目录跑一次 `LuckyLillia.cmd`，自动下载组件
3. 安装两个插件：

   ```bat
   LuckyLillia.cmd --plugin @luckylillia-dev/plugin-nt-protocol --plugin @luckylillia-dev/plugin-onebot11
   ```

4. 到 <https://auth.luckylillia.com> 拿 **Auth Token**，写进
   `data\plugin-data\@luckylillia-dev+plugin-nt-protocol\auth_token.txt`
5. 配置 OneBot 11 的正向 WebSocket（端口 3001），编辑
   `data\instances\default\plugins.json` 里 `@luckylillia-dev/plugin-onebot11` 那条的 `config`：

   ```json
   { "enable": true, "connect": [{ "type": "ws", "enable": true, "host": "127.0.0.1",
     "port": 3001, "token": "", "messageFormat": "array" }] }
   ```

> 参考：NapCat 已停更（仓库只剩一句告一段落），LiteLoaderQQNT 已归档，Lagrange V2 不再做 OneBot。
> LuckyLilliaBot 是目前维护最活跃的 OneBot 11 方案。

---

## 为什么默认走官方

2026 年底的 QQ 机器人生态：NapCat 停更、SnowLuma 下线、LiteLoaderQQNT 归档、
Lagrange V1 终止 —— 社区协议端越来越不稳定，而且**始终违反 QQ 使用规则**。

官方平台现在对个人开发者开放，且明确支持 WebSocket 长连接、不需要公网服务器，
正适合单机自用。代价是：**个人主体的机器人不能进别人的群**，也只能服务加白的用户。

如果你的使用场景是「自己的群 + 几个朋友」，官方是明显更省心的选择。
