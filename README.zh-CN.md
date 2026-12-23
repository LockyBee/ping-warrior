<div align="center">
  <img src="./public/art/ping-warrior.png" alt="PING WARRIOR" width="280" />

  <h1>PING WARRIOR · 高PING战士</h1>
  <p><strong>一款 45 秒一局、零安装即玩的 3D 电竞展台竞技场——把 <code>40ms → 520ms 丢包 → 999ms 火星延迟</code> 变成你的狂暴加分器。</strong></p>

  <p>
    <a href="./README.md">English</a> &nbsp;|&nbsp; <strong>简体中文</strong>
  </p>

  <p>
    <a href="https://lockybee.github.io/ping-warrior/"><strong>▶ 立即在线试玩（GitHub Pages）</strong></a>
    &nbsp;·&nbsp;
    <a href="./AI_SHOWCASE.md"><strong>AI 协作开发纪实（EN）</strong></a>
    &nbsp;·&nbsp;
    <a href="./ART.md"><strong>美术与素材说明</strong></a>
    &nbsp;·&nbsp;
    <a href="./LICENSE"><strong>MIT 开源协议</strong></a>
  </p>

  <p><em>为 <strong>Cloud9 × JetBrains: Sky's The Limit Hackathon 2026</strong> 打造 — 赛道 3：Event Mini-Game（同步角逐 Best AI-Powered Workflow Story 附加奖）</em></p>
</div>

---

## 实机画面一览

| 主菜单与无脚本实时 AI 互打（2 秒待机自动开战） | 999 ms 极限预判弹反（200 ms 顿帧 + 3D 镜头推近） |
| :---: | :---: |
| ![PING WARRIOR 主菜单](./docs/screenshots/lobby.png) | ![999ms 预判弹反](./docs/screenshots/parry-999ms.png) |

| 一键导出 1200×630 玩梗战绩卡（中英 36 句雷霆语录） | 展台本地双榜单（高分榜 / 胜场榜 · 支持一键中英切换） |
| :---: | :---: |
| ![999ms 预判之神战绩卡](./docs/screenshots/share-card.png) | ![中文展台双榜单](./docs/screenshots/leaderboard-zh.png) |

---

## 为什么专为线下电竞展台打造？

- **趁卡顿狂赚高分**：高延迟和丢包不是折磨，而是核心加分器！在延迟飙升期打出**回拉瞬移（Snapback）**、**贴边外突被拉回场内（Off the map）**、**隔空挥砍（Ghost slash）**、**半空凝滞剑气（Frozen wave）**与 **520–999 ms 极限预判弹反**，均可触发巨额网络异常奖励。
- **100% 纯前端、零服务器成本**：纯 TypeScript + Three.js + 本地 WebAudio 合成战斗音效 + 本地内置 `Cinzel 700` / `Noto Serif SC 700` 复古雕版字体 + CC0 真管弦菜单配乐；页面加载完成后即使展台断网也能 ~60 FPS 持续运行。
- **专为线下展台连续换人打造**：主菜单空闲 2 秒即启动真随机种子 AI 互打直到 KO；支持全屏模式、右上角 `EN / 中文` 一键热切换、开战前键位确认、防挂机污染榜单保护、结算页一键 **换下一位（Next Player）** 清空昵称、`高分榜 / 胜场榜` 本地双榜，以及一键保存 `1200×630` 24-bit 不透明 RGB 玩梗段位卡（9 大段位 × 4 句双语梗句）。
- **确定性引擎与严格测试**：1 ms 固定步长确定性物理与网络模拟，通过 **9 套 Vitest 单测（GitHub Actions CI 现为 237 项全绿；早期 WebStorm 演示片段展示 217 项）** 持续验证。完整多 Agent 与独立复审证据见 [`AI_SHOWCASE.md`](./AI_SHOWCASE.md) 与 [`docs/qa-evidence/`](./docs/qa-evidence/)。

---

## 本地运行

需要支持 WebGL 2 的桌面端浏览器。本地开发服务器监听 [127.0.0.1:4180](http://127.0.0.1:4180/)：

```sh
pnpm install --frozen-lockfile
pnpm dev
```

- `pnpm test` — 运行全部 **237 项确定性仿真、音频、双语与 UI 测试**（9 个 Vitest 套件）。
- `pnpm build` — 执行 `tsc --noEmit` 类型检查并将静态站点打包至 `dist/`。
- `pnpm preview` — 本地预览 `dist/` 生产包（运行前请先停止 `pnpm dev`）。

---

## 操作方式

支持 **单人对战 AI（1P vs AI）** 与 **本地同屏双人（Local 2P）**。单人默认 **鼠标 + QWER**（也可一键切换 **WASD + HJKL**）。开局前可自定义 `0–999 ms` 延迟上限（设为 `0` 即关闭延迟与丢包）与玩家昵称；点击 **开始对决**（或按 `Enter`）会先进入键位确认界面，确认或微调后再进入竞技场。

### 默认键位

| 动作 | P1 纯键盘 | P1 键鼠模式 | P2 本地同屏（共用键盘） |
| --- | --- | --- | --- |
| 移动 | `W A S D` | 鼠标右键点击或按住，`S` 急停 | 方向键 `↑ ↓ ← →` |
| 剑气（远程） | `H` | `Q` | `,` 或 小键盘 `1` |
| 横斩（近战） | `J` | `W` | `.` 或 小键盘 `2` |
| 突进（位移） | `K` | `E` | `/` 或 小键盘 `3` |
| 弹反（格挡） | `L` 或 `Space` | `R` | `右 Shift` 或 小键盘 `0` |
| 方向微调 | `U` / `I` | 跟随光标 | `N` / `M` |

- **键鼠防误触**：全局拦截浏览器原生右键菜单（仅昵称框放行），实战中右键走位穿透 HUD 零死角；按住 `Q` 可瞄准路径，松开发射，右键取消；按住 `Shift` + 技能键可预览范围。
- **攻防机制**：横斩可前冲并斩断来袭剑气，三连击第三刀双倍伤害；弹反有 `330 ms` 生效窗口，可弹回剑气或震退近战对手；单人场内置 4 片隐身草丛，双人场为全开放圆形竞技场。

---

## 计分规则

**击倒即胜**：将对手生命值清零立即获胜并额外获得 `+2,000` 击倒奖励（即便此前总分落后也能翻盘）。若双方撑过 45 秒，则按总分判胜（每点剩余生命值计 `50` 分）。

**网络异常加分**是最高收益来源（网络恢复同步时，留意比分下方的金色闪电加分播报）：

| 异常事件 | 触发条件与表现 | 分数奖励 |
| --- | --- | --- |
| **Snapback / Teleport（回拉/瞬移）** | 同步修正位移 ≥ `1.15` 单位（≥ `3.2` 单位升级为瞬移） | `350 + 350 / 单位` |
| **Twin Blink（双人同闪）** | 双方在同一帧更新同时发生回拉 | 双方各 `+500` |
| **Off the Map（场外拉回）** | 延迟 ≥ `400 ms` 时贴边向外突进冲出石台再被拉回场内 | `+1,050 + 300 / 单位` |
| **Ghost Slash（隔空斩）** | 画面显示超出刀距 `0.8+` 单位却完成近战命中 | `1,500 + 250 / 单位` |
| **Lag Burst（延迟连发）** | 追帧 ≥ `80 ms` 时同时触发 2 个及以上不同技能 | `1,400 + 500 / 额外技能` |
| **Warp Shot（跃迁命中）** | 剑气跳过 ≥ `160 ms` 轨迹直接命中对手 | `900 + 跳过毫秒数` |
| **Frozen Wave（悬停剑气）** | 剑气在半空卡停 ≥ `160 ms` 后恢复推进 | `500 + 2 / 卡停毫秒` |

- **基础战斗**：剑气命中 `50` 分（每次反弹额外 `+30`）、横斩 `60` 分（第三刀 `110` 分）、斩断剑气 `40` 分、弹反 `70–120` 分，连击最高 `4×` 倍率。
- **高光操作**：反复对弹同一道剑气每次 `+250`；延迟 ≥ `450 ms` 且在弹反生效前 `80 ms` 内精准弹反额外 `+450`（`520 ms` 起触发 200 ms 慢动作特写）；残血 ≤ `2 HP` 极限击倒额外 `+900`。

---

## 模拟网络与原创 / 开源素材声明

- **共享随机网络通道**：双方共享同一条带相关抖动、更新断层与 `400 ms+` 丢包判定的模拟连接（急停指令永不丢包，且不会连续丢失同一玩家的指令）。
- **100% 原创 / 清晰开源协议素材**：
  - 3D 竞技场、角色模型、切角锻金 UI 与故障重影 `PING WARRIOR` Logo 均为本项目原创，详见 [`ART.md`](./ART.md)。
  - 离线内置字体：`Cinzel 700` 与 `Noto Serif SC 700` 中文子集（SIL OFL 1.1 协议）。
  - 主菜单配乐：Juhani Junkala《*Epic Boss Battle*》（[OpenGameArt](https://opengameart.org/content/boss-battle-music)，**CC0 1.0 公有领域**），详见 [`public/audio/CREDITS.txt`](./public/audio/CREDITS.txt)；战斗与故障音效全部由本地 Web Audio 实时合成。
  - 完整第三方开源协议声明（含 **Three.js MIT License**）随静态站点一同发布于 [`public/THIRD_PARTY_LICENSES.txt`](./public/THIRD_PARTY_LICENSES.txt)。
