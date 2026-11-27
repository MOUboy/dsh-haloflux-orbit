# dsh-haloflux-orbit — HALOFLUX × DSH 联动面板

把 **HALOFLUX 原版页面**（Ryder191 那套斜置数据环带 + 层叠光束 + 8 个数据面板）
原样放进 DeepSeek Harness 的左栏，作为可以随时切过去的独立页面，
并把画面上的读数、节拍、光束爆发接到当前 DSH 的真实事件上。

`haloflux/lab.html` 保留原作的布局、配色和主舞台。插件在同一页面接入会话数据、事件和控制台设置。

原作画面示意 · HALOFLUX by Ryder191 · https://github.com/Ryder191/haloflux

| 待机画面示意 | 光束画面示意 |
|---|---|
| ![待命](docs/01-idle.png) | ![爆发](docs/02-active.png) |

## 三层联动

### 1. 数字（500 ms 轮询 `__HF_DATA__`）

| 位置 | 原作用什么 | 现在读什么 |
|---|---|---|
| KPI `PAPERS` | 固定 64 | 会话总数 |
| KPI `AGENTS` | 固定 12 | 正在运行的会话数 |
| KPI `METHODS` | 固定 11 | 累计真实 `tool/call` 次数 |
| KPI `REF. SCENES` | 固定 28 | 累计真实 `text-delta` 字符数 |
| KPI `FURTHER REVIEW` | 固定 4 | 等你处理的会话数（`pendingInteraction`） |
| 右下状态行 | `7 / 11 METHODS · 4 PENDING` | `N RUNNING · M AWAITING · K SESSIONS` |
| 12 AGENTS 宫格 | 12 个随机进度 | 前 12 个真实会话，进度格按该会话本次观察到的工具数点亮 |
| 环带卡片表头 | `SCENE 12` / `PAPER 37` 等假标签 | 真实会话标题（大写截 13 字） |
| 环带卡片正文 | `dt` / `CFL` / `L2` + 随机浮点 | 该会话自己的 `st` / `age` / `tool` / `chr` / `err` |
| 环带卡片代码行 | `load()` / `proj(p)` 词表 | 该会话最近调用过的工具名 |
| 节拍速度 | 固定 `C.tempo` = 2.5 | `min(2.5, 1.9 + 运行中会话数 × 0.12)` —— 封顶原作速度，绝不更快 |

### 2. 事件（逐条，`__HF_FIRE__`）

订阅最多 8 个运行中或待确认会话的 `eventSource`。以下统计从面板打开后实际观察到的事件开始。

| 事件 | 触发 |
|---|---|
| `tool/call` | `spawnComet()` 发一道彗星，两次之间至少 420 ms |
| `assistant/live-chunk` → `tool-call-delta` | 等待持久化的 `tool/call` 统一触发 |
| `tool/result`（带 error） | 一拍，加双向脉冲 |
| `tool/result`（正常） | 单拍 |
| `turn/start` | 最多两拍 |
| `text-delta` | 每累计至少 40 个输出字符尝试轻拍一次，且要求 `env < 0.25` |

这些事件驱动原作的 `onBeat`、`spawnComet` 和 `pulses`。

### 3. 光束强度（待命 ↔ 干活）

跟 [ACyCar1o](https://github.com/ACyCar1o/dsh-hud-haloflux) 学的一张映射表：
空闲时把光束压到看不见，一有活就炸开。`t` 是活跃度，上限 0.7。

| 参数 | 待命 | 干活 |
|---|---|---|
| `beamBright` / `beamGlow` | 0 | `0.85t` / `1.6t` |
| `beamLen` | 0.2 | `0.2 + 0.7t` |
| `beamBounce` | 0 | `0.8t` |
| `burstRate` / `burstSize` / `burstBright` | 0 | `1.0t` / `1.1t` / `0.9t` |
| `flareRate` | 0 | `1.0t + min(0.4, errors × 0.08)` |
| `dashBright` / `hazeBright` | 0 | `0.9t` / `0.8t` |

运行中的基线为 `0.16 + 运行数 × 0.09`。最近 2.5 秒内有事件加 `0.22`，有待确认任务加 `0.05`。所有任务结束时进入待机，环带慢漂。

## 结构

```
haloflux/lab.html      原作副本 + kpiTick/agentsTick/updateBeat 钩子 + __HF_FIRE__
client.template.js     面板壳：同源 iframe + 事件订阅 + 参数斜坡
build.mjs              把 lab.html JSON 编码后内联进 client.js
client.js              构建产物
```

- iframe 优先通过 DSH 的同源页面路由挂载，内联页面作为回退。父面板写入 `contentWindow.__HF_DATA__` 并调用 `__HF_FIRE__`。
- 页面读不到钩子就退回原作行为 —— 把 DSH 拿掉，它还是那个原版 HALOFLUX
- 面板只读 `sessions.list` / `uiSession.sessionStatus` / `eventSource`，不写回任何会话

## 安装与更新

需要 DSH `0.2.2-rc.1` 或更高的兼容版本，使用 Web profile。下载 [GitHub Releases](https://github.com/MOUboy/dsh-haloflux-orbit/releases/latest) 的 `.tgz` 并解包，将 `package` 目录放在长期保留的位置。以 `G:\dsh\haloflux-orbit` 为例，目录内应直接包含 `package.json`。

首次安装通过 DSH「插件」页或 `plugin_manager install_bundle`，目标为 `file:G:\dsh\haloflux-orbit`。

升级时，先备份当前目录并准备好解包后的新版本，然后执行：

1. `plugin_manager remove_bundle target=dsh-haloflux-orbit`
2. `plugin_manager install_bundle target=file:G:\dsh\haloflux-orbit`
3. 完全退出 DSH，再启动并打开侧栏「光环任务台」。

在面板右上角打开 **CONSOLE → DSH 联动 → 检查更新**。有正式新版时，会显示版本号、发布说明与安装包。检查由 DSH 宿主向 GitHub 查询公开发布信息，GitHub 请求不包含会话内容。插件更新由用户通过上面的卸载和安装步骤完成。

从源码修改时运行 `node build.mjs` 和 `node --check client.js`，再按相同顺序重装。`npm test` 验证宿主路由和构建产物。

## 控制台设置

- **按任务量调节节拍**默认开启。拖动「整体节拍速度」后进入手动模式，手动值会保存。两种模式都封顶 `2.5`。
- **降低底部面板刷新频率**限制四个底部画布和派工列表的刷新，主舞台照常绘制。
- **事件流水**可显示全部、工具与错误或仅错误。筛选会立即应用到最近的事件。
- 点击带有会话的环带卡片、右上任务卡、路线 `inspect` 或派工行，可以打开对应会话。

## 音乐

`haloflux/audio.mp3`（原作 CC0 曲目，7.5 MB）由 host 半边挂了一条静态路由
`/haloflux-orbit/audio.mp3`，支持 Range 请求，流式读盘不进内存。页面里
`data-src` 指向同一宿主上的绝对路径。

默认 **BGM OFF**（不主动出声），点右上角 `BGM` 或按 `M` 开。

## 覆盖范围

KPI 与状态行统计**全部 workspace**（状态行末尾带 `N WS` 表示涉及几个 workspace）。
这是有意的：并行任务本来就跨目录，过滤反而会漏掉正在跑的那几个。

## 致谢与许可

- 视觉与页面：[Ryder191/haloflux](https://github.com/Ryder191/haloflux)，
  **PolyForm Noncommercial 1.0.0，仅限非商业使用**，版权归原作者
- 事件契约（`eventSource` 的条目结构、`tool/call` / `tool/result` 的字段）：
  [Ke-wood/dsh-haloflux](https://github.com/Ke-wood/dsh-haloflux) 的 `src/live.js` 注释与实现
- 待命/干活的参数映射与 `onBeat` 连击节奏：
  [ACyCar1o/dsh-hud-haloflux](https://github.com/ACyCar1o/dsh-hud-haloflux) 的 `bridge.js`
- 完整分发条款见 [LICENSE](./LICENSE)，第三方代码和音乐的署名见 [NOTICE.md](./NOTICE.md)。

分享画面或录像时请在正文、标题或说明标明 `来源：HALOFLUX，作者 Ryder191 - https://github.com/Ryder191/haloflux`。

## 动效强度

一次工具调用**只放一束彗星**，不触发节拍连打。

原来 `__HF_FIRE__('tool')` 走的是 `onBeat()` + 额外 `spawnComet()`：
`onBeat()` 自己按 `cometBurst`(=9) 一次生成九束，再加手动的 1-2 束，
一次工具调用就有十来束同时炸开，外加参数被 `fresh` 一把推到上限 —— 就是"亮瞎"的来源。

现在的规则：

| 事件 | 触发 |
|---|---|
| `tool/call` | 1 束彗星；两次之间至少隔 `BURST_FLOOR_MS = 420ms` |
| `tool-call-delta` | 不触发（同一次调用，durable 事件已经算过） |
| `turn/start` | 最多 2 拍，间隔 110ms |
| `tool/result` 报错 | 1 拍 + 双向脉冲 |
| `text-delta` | 每累计 40 字符才轻拍一次 |

参数斜坡的上限也压到页面自身默认值附近，`t` 封顶 `0.7`：

```js
beamBright: 0.85 * t      // 原 2.4
beamGlow:   1.6  * t      // 原 3.5
burstRate:  1.0  * t      // 原 3.5
burstBright:0.9  * t      // 原 2.4
flareRate:  1.0  * t      // 原 3.5
```

## 底部八格接了什么真实数据

原来的八格是"看着像那么回事"的假数据。现在除粒子求解器外全部接真：

| 面板 | 数据源 | 能做什么 |
|---|---|---|
| INVESTIGATION FEED | 每个被监听会话的 `tool/call`、`turn/start`、`tool/result(error)` | 滚动显示 `序号 工具名 参数首段`；`turn` 行带会话标题；报错行标红 |
| METHOD WORKSPACE | 最近 10 次工具调用的 `name(arg)` | 打字机逐字打真实调用，新调用进来时续写不清屏 |
| SOURCE / EXTRACTION ROUTES | 按 `cwd` 聚合 | 每行 `目录名 / 会话数 / 运行数`，点 `inspect` 直接跳到该工作区的会话 |
| 12 AGENTS / DISPATCH | 前 12 个会话 | 行内是会话标题（超 7 字省略）+ 状态；进度格按该会话累计工具数；**点一行跳到那个会话** |
| SHARED SCENE / REFERENCE | 会话状态 | 左格按会话状态着色、右格按工具进度着色，`waiting` 标粉；底部柱状是各会话进度 |
| VALIDATION / SAMPLE BUFFER | 每 500ms 采样 | `TOOLS` 工具速率 / `TOKENS` 字符速率 / `ERRORS` 报错数；报错有值时第三条线转粉 |
| METHOD / REFERENCE INDEX | 每 2s 一列的会话活跃历史（11×28） | 一行一个会话，`run`/`idle` 跟着实时状态；**点某行跳到该会话** |
| ADVECTION / PARTICLE SOLVER | 最近一次工具的类型 | `bash/exec` → ADVERT，`read/grep` → PROJECT，其余 → RENDER |

没有会话时这些面板会**停在那**而不是自己演：`feed` 不再追加、`agents` 行清成 `—`、
`routes` 只剩表头、光环沿用静默门控（零彗星、零脉冲、运镜归位）。

KPI 标签也换成了真名字：`SESSIONS / RUNNING / TOOLS / TOKENS / AWAITING`。
