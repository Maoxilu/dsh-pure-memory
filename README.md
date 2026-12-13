# 纯粹记忆

**想让大肥鱼记住你，又不想它每次聊天都把旧事翻一遍？**

我给 DeepSeek Harness 做了这个轻量记忆插件。新会话带上你的偏好和最近在忙的事，具体细节等聊到时再查。

**[下载 v0.3.0 安装包](https://github.com/Maoxilu/dsh-pure-memory/releases/download/v0.3.0/dsh-pure-memory-0.3.0.zip)**　·　[怎么安装](#怎么安装)　·　[试一试](#试一试)　·　[高级视图](docs/advanced.png)

![纯粹记忆的简洁视图。点选工作区，就能查看、编辑记忆，也能看到改动会影响谁。](docs/settings-preview.png)

## 怎么安装

1. 下载 [dsh-pure-memory-0.3.0.zip](https://github.com/Maoxilu/dsh-pure-memory/releases/tag/v0.3.0)，解压到准备长期保留的位置。跳过 GitHub 自带的 `Source code`。
2. 打开能同时看到 `package.json`、`cordis.patch.yml` 和 `dist` 的那层文件夹，复制地址栏里的路径。
3. 在 DSH 点 **插件 → 添加插件 → 安装第三方插件**，粘贴路径，按提示安装。保留解压后的目录。

> **开聊前看一眼**　新安装默认只共享个人画像，各工作区的近期摘要和历史档案分开保存。自动记录会把新增用户消息交给当前会话模型整理，可能产生额外用量。多人共用或接入 QQ 时，建议先在「纯粹记忆」里选中对应工作区，把底部右侧改成「完全独立」。

## 试一试

在「近期摘要」里添加「我正在做一个叫星屿的桌面工具」，再在「历史档案」里添加「星屿的主题色是雾霾蓝」。

回到**同一个工作区，新建会话**，试着问两句。

> 我最近在做什么工具来着？
>
> 当时定的主题色呢？

第一句用得到开场背景，第二句看助手能不能主动翻到「雾霾蓝」。平时照常聊天就好，想检查或纠正时再打开面板。

## 想多了解一点？

<details>
<summary>为什么做这个插件？</summary>

我给 QQ 里的 AI 接上记忆后，发现它有点「废萌」了。语气还是很可爱，回答里有用的内容却变少了。后来我在桌面端也遇到了类似的事。

我停用了原来的记忆插件，又清理了额外注入的内容，体验有所改善。两处一起改了，很难说是哪一处起了作用。但这让我想试试，能不能只带一小段背景，等聊到具体的事再查档？

于是有了纯粹记忆。我的目标很简单，**安装时简单，使用时无感，想管理时一目了然。**

</details>

<details>
<summary>我开了好几个工作区，哪些记忆会同步？</summary>

| 我想要的效果 | 共享方式 |
| --- | --- |
| 记得我的偏好，项目进度分开 | 仅共享画像（默认） |
| 群聊和个人工作分开 | 完全独立 |
| 几个工作区一起做同一个项目 | 全部共享 |
| 这个工作区暂停记忆，原内容保留 | 关闭记忆 |

底部左侧的「全局默认」影响新工作区和所有「跟随默认」的工作区，右侧只改当前工作区。换共享方式不会搬走原有记忆。编辑前看列表上方的共享提示，就知道修改会影响谁。

想只在一个工作区试用？把全局默认设为「关闭记忆」，再给测试工作区选「完全独立」。已有单独设置的工作区请另外核对。

高级视图可以逐层选库和权限。切回简洁视图会保留设置。「只读」限制工作区自动写入，你仍能手动编辑。工作区隔离只约束本插件，DSH 的其他工具仍可能读取本地文件。

[查看高级视图](docs/advanced.png) · [12 个工作区和 132 条档案](docs/many-memories.png) · [窄屏效果](docs/narrow.png)

</details>

<details>
<summary>聊了几句，怎么还没记住？</summary>

默认在同一会话累计至少 4 条有效的新用户消息、空闲 45 秒后，插件才尝试整理。等模型处理完，重新打开面板看看。自动记录可能漏掉偏好，重要信息可以手动补上。

新会话才会读取更新后的画像和摘要。如果档案里明明有，助手却没想起来，可以问「请用 `recall_memory` 查一下星屿的主题色」。排查时建议在测试工作区只启用一个记忆插件。

</details>

<details>
<summary>记忆放在哪儿？怎么备份、纠正和删除？</summary>

Windows 下将 `%USERPROFILE%\.dsh\pure-memory` 粘贴到资源管理器地址栏即可打开默认目录。升级前请备份整个目录，避免同时运行两个版本。卸载插件后数据仍保留。

每条记忆旁都有「编辑」和「删除」。纠正档案后，旧版会退出正常检索。想连旧版也清理掉，点「含历史版本」逐条删除。删除记忆不会抹掉 DSH 既有聊天或已发给模型的内容。

</details>

<details>
<summary>开发者文档、源码构建与测试</summary>

[交互架构图](docs/architecture.html) · [完整设计](DESIGN.md) · [v0.4 待办与验收记录](docs/v0.4.md)

默认使用本机 BM25 查档，可选 Ollama。远程向量服务需要 HTTPS 和显式开启 `allowRemote`，会收到查询和待建索引的档案。后端可用 `dataDir` 覆盖默认数据目录 `~/.dsh/pure-memory/`。`workspace-matrix.json` 保存设置，`vaults` 存记忆，`state` 存快照和整理进度。

## 从源码构建与验收

Node.js 20+，本机验证版本为 24.21.0 和 26.13.1。运行时零第三方包，开发只需 TypeScript 与 Node 类型。PowerShell 在项目根目录运行以下命令。第一次从源码搭建先执行第一行，已安装开发依赖的目录可从第二行开始。

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd test
npm.cmd run test:dsh
npm.cmd run bundle
```

- test 编译宿主和网页脚本，再运行 56 项测试。覆盖权限、启发式过滤、原子写入、恢复、过期记录、搜索降级、面板和提取流程。最长的一个测试约 3 秒。
- test:dsh 需要本机安装 DSH。默认查找 Windows 桌面安装目录，其余环境将环境变量 DSH_MODULE_ROOT 指向内含 node_modules/@deepseek-ai 的 dsh 目录。测试使用真实 Cordis、AgentRegistry、提示词、工具及 LLM 运行模块，配合临时工作区、模拟会话、连接和离线模型适配器。不会安装插件或请求付费模型。
- bundle 生成 release/dsh-pure-memory-0.3.0。之后可用 `node scripts/check-dsh.mjs --release` 直接验收发布入口。更新已安装的本地版本时按 DSH 提示重新加载。
- 自动测试使用隔离环境。另在 Windows 桌面试用过自动记录、跨会话查档、修改和删除。尚未覆盖所有预设组合或第三方删楼插件。当前面板使用中文。设置图来自连接隔离测试数据的 React 页面，实际样式受宿主主题影响。

## 源码地图

| 位置 | 主要责任 |
| --- | --- |
| src/index.ts · src/host/protocol.ts | Cordis 生命周期和宿主接口 |
| src/host/runtime.ts · storage.ts | 按会话冻结、后台排队、归档和进度 |
| src/host/extract.ts | 有效用户消息、模型输出和来源检查 |
| src/client.ts · src/host/panel.ts | 原生设置页和后端管理请求 |
| src/core/path-norm.ts · matrix.ts | 精确路径匹配与按层权限 |
| src/core/gatekeeper.ts | 拦截行为要求、保留客观事实 |
| src/core/files.ts · store.ts | 单库串行、原子替换、五份备份、纠正和删除 |
| src/core/retrieval.ts | 中英文 BM25、可选语义排序、3 秒超时降级 |
| tests/ · scripts/ | 自动化测试、宿主验证与打包 |

</details>
