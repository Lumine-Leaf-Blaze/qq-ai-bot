# QQ AI 聊天机器人

用**本地 Ollama**（WSL 里那个）当大脑，用一个真 QQ 账号收发消息的 AI 聊天机器人。
整套东西跑在 **Windows 侧**，Node 原生零依赖，不需要 Docker、不需要装 Python。

```
QQ 用户
   │  发消息 / @ 机器人
   ▼
┌───────────────────────────── Windows ─────────────────────────────┐
│  LuckyLilliaBot（QQ 协议层）                                      │
│     • NTQQ 协议插件（direct 纯协议，不需要装 QQ 客户端）          │
│     • OneBot 11 插件  →  ws://127.0.0.1:3001                      │
│              │                                                     │
│              ▼                                                     │
│  qq-ai-bot（本项目，Node 原生，无依赖）                            │
│     • 触发规则：私聊必回 / 群里 @ 或关键词才回                     │
│     • 会话记忆、人设、并发控制                                     │
│              │                                                     │
└──────────────┼─────────────────────────────────────────────────────┘
               ▼  http://127.0.0.1:11434
         Ollama（在 WSL 里）→ qwen2.5-ling / qwen3:8b ...
```

---

## 当前进度

| 环节 | 状态 |
|---|---|
| AI 核心（Ollama 接入、人设、记忆、触发规则） | ✅ 完成并自测通过 |
| OneBot 11 桥接层 | ✅ 完成，已用 Mock 协议端联调通过 |
| QQ 协议层（LuckyLilliaBot + NTQQ 插件 + OneBot11 插件） | ✅ 已装好，WebUI 可访问 |
| QQ 登录 | ⏸ 卡在 **Auth Token**（见下方「你需要做的」） |

---

## 你需要做的一步：拿 Auth Token

LuckyLillia 登录**个人 QQ 号**必须用它的签名服务（QQ 协议签名），也就是一个 Auth Token。
这不是我们的代码问题，是当前所有社区 QQ 协议端（NapCat 已停更、Lagrange 走白名单签名）共有的门槛。

**步骤：**

1. 打开 <https://auth.luckylillia.com>
2. 用**邮箱验证码**或**微信扫码**注册/登录（GitHub 新注册目前是关闭的，别走 GitHub）
   - 若注册入口关闭，页面上有「**人工注册申请**」，填用途 + 截图提交，等审核
   - 备用线路：<https://llbot.wumiao.wang>（中国大陆线路）
3. 登录后在控制台复制 **Auth Token**
4. 把 token 给我，或者自己写进这个文件（**新建文件，只放 token 一行**）：

   ```
   D:\AI_Projects\qq-ai-bot\protocol\luckylillia\bin\llbot\data\plugin-data\@luckylillia-dev+plugin-nt-protocol\auth_token.txt
   ```

   也可以打开 WebUI「NTQQ 协议」页面直接粘贴，保存后会自动校验并登录。

5. 然后扫码登录 QQ（建议用**小号**，别用主号——社区协议端有风控风险）

⚠️ 说明：社区协议端的发送签名包会经过第三方签名服务，运营方有合规审查能力。
别在第三方群里跑敏感内容。想零风险就走官方的 QQ 机器人开放平台（见文末「备选方案」）。

---

## 安装协议层（一次性）

协议层是第三方组件（LuckyLilliaBot + 两个插件），体积大、含二进制和授权文件，
所以**不入库**，需要自己放一份到 `protocol\luckylillia\`。

1. 下载 CLI 包（约 3.3MB）并解压到 `protocol\luckylillia\`：
   <https://github.com/LuckyLilliaDev/LuckyLilliaBot/releases/latest>
   文件名形如 `LuckyLillia-CLI-win-x64.zip`
2. 在该目录跑一次 `LuckyLillia.cmd`，它会自动下载 Node.js 组件和 LLBot 本体
   （用的是 npmmirror，国内很快）
3. 安装两个插件：

   ```bat
   LuckyLillia.cmd --plugin @luckylillia-dev/plugin-nt-protocol --plugin @luckylillia-dev/plugin-onebot11
   ```

   > ⚠️ 一定要通过插件市场装（上面的命令就是走市场），别手动 `npm i`。
   > `plugin-onebot11` 依赖 `plugin-nt-protocol ^1.1.2`，而 npm 上只到 1.0.4，
   > 最新的 1.2.0 只在 CNB 制品库，市场源里有。

4. 配好 OneBot 11 的正向 WebSocket：编辑
   `protocol\luckylillia\bin\llbot\data\instances\default\plugins.json`，
   给 `@luckylillia-dev/plugin-onebot11` 那条加 `config`：

   ```json
   {
     "enable": true,
     "connect": [{
       "type": "ws", "name": "本地AI机器人", "enable": true,
       "host": "127.0.0.1", "port": 3001, "token": "",
       "heartInterval": 60000, "reportSelfMessage": false,
       "reportOfflineMessage": false, "messageFormat": "array", "debug": false
     }]
   }
   ```

   （也可以在 WebUI 的「OneBot 11」页面里点着配。）

## 启动方式

### 1. 启动 QQ 协议层

```bat
start-protocol.bat
```

或者后台启动（无窗口）：

```powershell
powershell -ExecutionPolicy Bypass -File .\start-protocol-hidden.ps1
```

- WebUI 管理界面：<http://127.0.0.1:3080>
- OneBot 11 正向 WebSocket：`ws://127.0.0.1:3001`
- 日志：`protocol\luckylillia\bin\llbot\data\logs\`

### 2. 启动 AI 机器人

```bat
D:\AI_Projects\qq-ai-bot\start.bat
```

环境自检（检查模型、协议端是否就绪）：

```bat
D:\AI_Projects\qq-ai-bot\check.bat
```

### 3. 开机自启（可选）

```powershell
powershell -ExecutionPolicy Bypass -File D:\AI_Projects\qq-ai-bot\install-autostart.ps1
```

---

## 配置说明 `config.json`

所有可调项都在 `config.json`（已从 `config.example.json` 复制好）。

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

你机器上已有的模型（`ollama list`）：

| 模型 | 大小 | 说明 |
|---|---|---|
| `qwen2.5-ling:latest` | 4.7GB | 当前默认，7.6B，对话自然、速度快 |
| `qwen2.5:7b` | 4.7GB | 原版，中规中矩 |
| `qwen3:8b` | 5.2GB | 会「思考」，更强但更慢 |
| `xiaona-pet:latest` | 4.7GB | 桌宠用的那个 |
| `xiaona-vl:latest` / `qwen2.5vl:7b` | 6.0GB | 视觉模型，能看图（暂未接入图片） |

想换模型直接改 `model` 字段，或者临时用环境变量 `OLLAMA_MODEL=qwen3:8b`。

> 注意：Ollama 跑在 WSL 里。Windows 侧访问 `http://127.0.0.1:11434` 已验证可用
> （WSL2 自带 localhost 转发）。如果哪天连不上，检查 WSL 里的 Ollama 有没有在跑。

### 人设 / 人设卡

人设写在 **`persona/default.md`** 这个"人设卡"里，改它就行，不用碰代码：

```json
"persona": {
  "name": "小娜",
  "cardFile": "persona/default.md",
  "systemPrompt": "...（人设卡不存在时的兜底）",
  "maxHistoryTurns": 12,
  "maxHistoryChars": 4000
}
```

- **存在性优先**：`cardFile` 指向的文件存在就用它，否则回退 `systemPrompt`
- 人设卡里 `<!-- ... -->` 注释是写给你看的，**不会发给模型**
- 想换个人设：复制 `persona/default.md` 成 `persona/小夜.md`，把 `cardFile` 指过去
- 改完重启机器人生效

人设卡结构建议（照 `default.md` 抄）：

| 段落 | 内容 |
|---|---|
| 基本信息 | 名字、身份、年龄感、**不是**什么 |
| 性格 | 几个关键词 + 一句解释 |
| 说话风格 | 长度、口气、语气词、emoji 态度 |
| 规则（必须遵守） | 硬约束，编号列出来 |
| 示例对话 | 几组问答，最能定住语气 |

`maxHistoryTurns` 是记住最近多少轮对话（每轮 = 用户一句 + 机器人一句）。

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

- `groupWhitelist`：留空 = 所有群都生效；填群号就只在这些群工作
- `atSender`：群里回复时 @ 上提问的人
- `maxReplyChars`：回答截断长度（QQ 消息太长不好看）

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

直接调 Ollama 跑三条模拟消息，验证模型和人设是否正常。

### 用 Mock 协议端测整条链路

```bash
node tools/mock-onebot.mjs 3001     # 另一个终端里跑
node src/index.js
```

Mock 会模拟私聊消息、群聊 @ 消息、群聊无关消息，验证触发规则和收发。

### 常见问题

| 现象 | 原因 / 处理 |
|---|---|
| `协议端检查: 失败` | 协议层没启动，先跑 `protocol\start-protocol.bat` |
| OneBot 的 3001 端口没监听 | NTQQ 还没登录成功（Auth Token / 扫码），OneBot11 插件在等服务就绪 |
| `模型就绪` 显示未找到模型 | `config.json` 的 `model` 名字和 `ollama list` 对不上 |
| 连不上 Ollama | WSL 里的 Ollama 没跑；`curl http://127.0.0.1:11434/api/version` 验一下 |
| 回复很慢（十几秒） | 首次冷启动加载模型，之后就快了；或换小一点的模型 |
| 群里不回复 | 没 @ 也没提到关键词；或群号不在 `groupWhitelist` 里 |

---

## 目录结构

```
qq-ai-bot\
├─ config.json              ← 你的配置（改这个，不入库）
├─ config.example.json      ← 默认值参考
├─ start.bat                ← 启动 AI 机器人
├─ check.bat                ← 环境自检
├─ start-protocol.bat       ← 启动 QQ 协议层（LuckyLilliaBot）
├─ start-protocol-hidden.ps1  ← 同上，后台无窗口
├─ install-autostart.ps1    ← 加开机自启
├─ src/
│  ├─ index.js              入口
│  ├─ config.js             配置加载（递归合并默认值）
│  ├─ llm.js                Ollama / OpenAI 兼容客户端（流式）
│  ├─ memory.js             会话记忆（落盘 data/history.json）
│  ├─ trigger.js            触发规则
│  ├─ core.js               编排：触发→组装prompt→调模型→发消息
│  ├─ persona.js            加载人设卡
│  └─ bridge/onebot11.js    OneBot 11 正向 WebSocket 客户端
├─ persona/
│  └─ default.md            ← 人设卡（改这个换性格）
├─ tools/
│  ├─ selftest.mjs          只测 AI 核心
│  └─ mock-onebot.mjs       模拟协议端，测整条链路
├─ screenshots/
│  ├─ proof.png             功能自测截图（真实日志渲染）
│  └─ proof.html            同上，网页源文件
├─ protocol/                ← 第三方协议层，不入库
│  └─ luckylillia/          LuckyLilliaBot v9.0.13 + 插件
├─ data/history.json        聊天记忆（自动生成，不入库）
└─ logs/                    运行日志（不入库）
```

---

## 功能截图

![功能自测](screenshots/proof.png)

上面这张是真实运行日志渲染出来的自测结果：私聊必回、群聊 @ 才回、
群聊无触发时静默忽略，用的都是本地 Ollama 的真实推理输出。

---

## 为什么是这一套

2026 年底的 QQ 机器人生态发生了大变动：

| 方案 | 现状 |
|---|---|
| NapCatQQ | **已停更**，仓库只剩一句「到这里告一段落」，Releases 清空 |
| LiteLoaderQQNT | 仓库已 archived |
| LLOneBot | 已改名 **LuckyLilliaBot**，仍在活跃发版（本项目用的就是它） |
| Lagrange | V1 已终止；V2 只做 Milky 协议，没有 OneBot 11；签名走 GPG 白名单 |
| SnowLuma | 上游已下线（据存档 fork 说明是律师函），2026-11 之后停更 |

所以 **LuckyLilliaBot 是目前唯一同时满足「活跃维护 + 有现成 Windows 包 + 完整 OneBot 11 + 不依赖 QQ 客户端」的方案**。
另外它是 direct 纯协议实现，自带回 windows/linux/macos 设备指纹，不受你本地 QQ 版本（9.9.32/9.9.35）影响。

---

## 备选方案：官方 QQ 机器人

如果 Auth Token 拿不到，或者你不想碰社区协议端，可以走腾讯官方的 QQ 机器人开放平台：

- 入口：<https://q.qq.com> / 文档：<https://bot.q.qq.com/wiki/>
- 个人主体可用（身份证 + 手机号 + 人脸识别），能建 5 个机器人
- 官方明确支持 **WebSocket 长连接**，不需要公网服务器，适合单机自用
- 限制：**别人的普通群加不进去**；未认证只能加「自己是群主/管理员」的群；
  群里要「关键词触发」必须群主把「可获取群聊消息范围」设为全部消息
- 好处：零封号风险、合规，且腾讯官方也为 DSH 出了插件 `@tencent-connect/dsh-qqbot`

需要走这条路的话告诉我，我把机器人改写成官方 API 版（当前这套 OneBot 桥接层就换成官方 WebSocket 协议）。
