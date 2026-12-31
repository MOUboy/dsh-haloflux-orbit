# HALOFLUX Orbit · 光环任务台

DeepSeek Harness（DSH）Web 插件。在侧栏打开「光环任务台」，就能看见正在运行、等待确认和刚完成的会话，并从面板直接切回对应会话。界面沿用 HALOFLUX 的环带、光束和八个数据面板，由 DSH 的实时状态和工具事件驱动画面。

[下载安装包](https://github.com/MOUboy/dsh-haloflux-orbit/releases/latest) · [安装指南](#安装) · [检查更新](#更新)

下图使用演示数据。 [HALOFLUX by Ryder191 (RYDER CODE / Ms MAIKEBAIs CAT)](https://github.com/Ryder191/haloflux)

| 待机 | 光束爆发 |
| --- | --- |
| ![HALOFLUX 待机时的环带与数据面板](docs/01-idle.png) | ![HALOFLUX 活跃时从环带升起的光束](docs/02-active.png) |

## 安装

从插件 `v0.2.2` 起，需要 DSH `0.4.0-rc.2` 或更高的兼容版本，并使用 Web profile。仍在使用 DSH `0.2.3` 至 `0.3.x` 正式版的用户可保留插件 [v0.2.1](https://github.com/MOUboy/dsh-haloflux-orbit/releases/tag/v0.2.1)。

1. 从 [GitHub Releases](https://github.com/MOUboy/dsh-haloflux-orbit/releases/latest) 下载 `dsh-haloflux-orbit-*.tgz`。发布页同时提供 `.sha256` 校验文件。
2. 解包后，把包含 `package.json` 的 `package` 目录放到长期保留的位置。下面以 `C:\DSH\plugins\haloflux-orbit` 为例，请换成你的实际目录。
3. 打开 DSH「插件」页面，安装 `file:C:\DSH\plugins\haloflux-orbit`。也可以在 DSH 中调用 `plugin_manager`：

   ```text
   plugin_manager install_bundle target=file:C:\DSH\plugins\haloflux-orbit
   ```

4. **完全退出 DSH 后重新启动**，再点击侧栏「光环任务台」。

## 更新

打开任务台右上角的 **CONSOLE → DSH 联动 → 检查更新**。发现新版时，面板会给出版本号和发布页链接。发布页有对应安装包时，面板也会显示下载链接。更新由你手动安装。

下载并解包新版到一个长期保留的目录，备份旧版目录，然后依次在 DSH 中执行以下操作。将安装目标替换为**新版**目录：

```text
plugin_manager remove_bundle target=dsh-haloflux-orbit
plugin_manager install_bundle target=file:C:\DSH\plugins\haloflux-orbit
```

完成后完全退出 DSH，再启动。需要回退时，按同样的顺序卸载当前版本，再安装备份中的旧版。

## 使用

- 顶部统计覆盖当前 profile 的各个工作区。**环带和右上任务卡**会显示会话状态。有任务时，工具调用和错误会驱动光束与脉冲；待机时环带缓慢漂移。
- 点击有会话的环带卡片、右上任务卡、底部派工行或会话状态矩阵行，即可**打开对应会话**。工作区列表中的 `inspect` 也可以跳转。
- 在 **CONSOLE → DSH 联动** 中可按任务量自动调节节拍。拖动「整体节拍速度」会切到手动模式。两种模式的节拍上限都是 `2.5`。
- 可在「DSH 联动」中**降低底部面板刷新频率**，主画面照常绘制。事件流水可切换为「全部」「工具与错误」或「仅错误」。
- `C` 开关控制台，`F` 或双击画面切换全屏，`M` 或右上角 `BGM` 开关背景音乐。音乐默认关闭，设置保存在当前浏览器。

事件流水、工具计数和错误曲线从打开任务台后接收到的实时事件开始累计。界面上的 `TOKENS` 统计输出字符数。

任务台在当前 DSH 界面里读取并显示会话信息。手动检查更新时，DSH 宿主向 GitHub 查询公开发布信息，请求不包含会话内容。原作页面通过 Google Fonts 请求 JetBrains Mono 字体。

## 从源码构建

在仓库根目录运行：

```sh
node build.mjs
node --check client.js
npm test
```

- [`haloflux/lab.html`](haloflux/lab.html) 保留原作布局、配色与主舞台，并接入会话数据和控制台设置。
- [`client.template.js`](client.template.js) 注册侧栏及面板，读取会话状态并订阅事件。`client.js` 是 DSH 客户端入口，由 `build.mjs` 根据模板和页面生成。
- [`index.js`](index.js) 提供页面、音频和更新检查路由。

修改 `haloflux/lab.html` 或 `client.template.js` 后，重新运行构建和语法检查。测试本地源码时，用 DSH 插件管理器安装仓库根目录，然后完全退出并重启 DSH。替换已安装版本时按上面的更新顺序操作。

## 许可与致谢

HALOFLUX 原作采用 **PolyForm Noncommercial 1.0.0，仅限非商业使用**。分发时请保留原作版权声明、Required Notice 和作者署名。 [完整许可](LICENSE)

- 视觉与页面来自 [HALOFLUX by Ryder191 (RYDER CODE / Ms MAIKEBAIs CAT)](https://github.com/Ryder191/haloflux)。
- 任务卡和动效强度渐变参考自 [ACyCar1o/dsh-hud-haloflux](https://github.com/ACyCar1o/dsh-hud-haloflux)。
- DSH 会话事件接入参考了 [Ke-wood/dsh-haloflux](https://github.com/Ke-wood/dsh-haloflux)。
- 背景音乐为 The Cynic Project 的 *Synthwave 421k*，选自 *Pixelsphere* 原声，以 CC0 发布。 [第三方署名](NOTICE.md)

分享截图或录屏时，请在正文、标题或说明中直接标注以下来源：

> 来源：HALOFLUX，作者 Ryder191 - https://github.com/Ryder191/haloflux
