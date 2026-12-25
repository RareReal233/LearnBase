<div align="center">

<img src="assets/icon/learnbase-icon.png" width="128" alt="LearnBase 图标" />

# LearnBase

**把零散学习资料，变成能刷、能错、能复习的本地学习闭环**

[![License: MIT](https://img.shields.io/badge/License-MIT-2563eb.svg)](LICENSE)
[![Next.js 15](https://img.shields.io/badge/Next.js-15-0f172a.svg)](https://nextjs.org/)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-0f766e.svg)](https://nodejs.org/)
[![Platform: Windows](https://img.shields.io/badge/Platform-Windows-0284c7.svg)](#快速开始)

[快速开始](#快速开始) · [功能特性](#功能特性) · [技术架构](#技术架构) · [数据与隐私](#数据与隐私) · [参赛资料](docs/competition/项目介绍.md) · [作品提交帖](docs/competition/作品提交帖.md)

</div>

## 演示视频（本地）

演示视频不随 GitHub Release 公开分发，仅保留在本机 `dist/demo/`：

- **主演示（16:9，3 分 31 秒，含题型配额 / 提问式复习 / 分步提示与 AI 讲解 / 专注番茄钟）**：`dist/demo/LearnBase-demo-16x9.mp4`
- **抖音竖版（9:16，1 分 05 秒）**：`dist/demo/LearnBase-demo-9x16.mp4`
- **在线交互式体验**：[https://rarereal233.github.io/LearnBase/demo/](https://rarereal233.github.io/LearnBase/demo/)（源码：`docs/demo/index.html`）

> 视频使用全合成演示数据与自制界面截图制作，中文旁白由本地训练的 BertVITS2pp 模型合成（英文术语使用中文谐音朗读），并配字幕。

---

## 项目简介

LearnBase 是一个**本地优先**的学习工作台，面向考研、考证、技术自学等需要系统化消化资料的场景。

把 PDF / PPTX / DOCX / Markdown / TXT 导入后，它会带你走完一条完整的学习闭环：

```mermaid
flowchart LR
    A[导入资料] --> B[解析与原文阅读]
    B --> C[AI 抽取知识点]
    C --> D[AI 生成习题]
    D --> E[刷题 / 考试]
    E --> F[错题本 / 错题重练]
    E --> G[闪卡]
    F --> G
    G --> H[SM-2 间隔复习]
    H --> I[学习概览 / 热力图]
    E --> I
    H --> C
```

与通用笔记或题库工具相比，LearnBase 的差异点是**全链路可溯源**：每个知识点、每道题、每张闪卡、每次笔记都保留原文出处（资料名 + 页码 / 章节 / 行号），随时可以跳回原文定位；同时数据完全留在本机，不依赖云服务与账号体系。

## 界面预览

| 学习概览 | 专注与番茄钟 |
| --- | --- |
| ![学习概览](docs/competition/screenshots/01-overview.jpg) | ![专注页](docs/competition/screenshots/13-focus.jpg) |
| **提问式复习** | **题型配额出题** |
| ![提问式复习](docs/competition/screenshots/14-review-quiz.jpg) | ![题型配额](docs/competition/screenshots/15-questions-generator.jpg) |
| **刷题分步提示与 AI 讲解** | **学习地图** |
| ![刷题与 AI 讲解](docs/competition/screenshots/06-practice.jpg) | ![学习地图](docs/competition/screenshots/11-map.jpg) |

## 功能特性

### 资料导入与原文阅读
- 支持 PDF / PPTX / DOCX / Markdown / TXT，单文件上限 20MB；旧版 `.ppt` 会给出明确提示。
- 按页 / 按段落记录原文位置：PDF 页码、Markdown 行号、PPTX `slide N`、DOCX 段落序号。
- 阅读器支持按页翻页、阅读进度记忆、全库搜索、原文高亮定位、PPTX 原排版预览（`pptx-wasm` 浏览器本地渲染，不上传）、公式渲染（KaTeX）。
- 扫描版 PDF 可选接入 MinerU 云端 OCR（默认关闭，需在设置页显式开启并填写 Token；上传前有明确提示）。

### AI 知识点与习题
- 在知识库页显式触发 AI 抽取知识点，分批执行、断点续抽、越界与重复项自动丢弃。
- 按已发布知识点分批生成六种题型：单选、多选、判断、填空、简答、计算；可勾选题型并为每种题型设置数量（总题数按批次自动分配，未勾选的题型不会生成）；全部先进入草稿，审核发布后才进入刷题与考试。
- 支持「生成后由你审核」的节流工作流，避免 AI 内容未经确认就进入学习队列。
- 答错后的「AI 讲解」：结合题干、选项、你的答案、正确答案、题目解析与关联知识点/原文段落，生成 2–4 句错因与解题思路；按题缓存避免重复调用，未配置模型或调用失败会明确提示；讲解内容同步记入「答疑记录」。

### 刷题、错题本与考试
- 按资料进入刷题会话，刷新 / 退出可断点续练，已作答题不重复计数；客观题即时判分，主观题对照参考答案自评。
- 作答前两级提示：刷题与提问式复习在作答卡内提供「看提示（1/2）→ 看提示（2/2）」，由 AI 生成逐步逼近但不直接给出答案的提示（按题缓存两条）；提示用完仍可直接作答，生成失败会明确提示且不影响作答；每次成功使用提示的次数记入作答记录。
- 刷题与提问式复习答错后采用三步展开：先提示「答错了」引导思考，再查看正确答案，最后查看解析与 AI 讲解；答对直接收起进入下一题（考试不启用）。
- 解析区提供「没看懂？问 AI」：展开后可填写「哪里没懂」（可不填，最多 500 字）向 AI 追问，填写后针对该点解释、不填则把整道题讲透；回答展示在面板内并记入「答疑记录」，未配置模型或调用失败会明确报错、可重试。
- 错题自动收录，同一题连续答对 3 次自动移出错题本；支持错题专项重练、随机顺序与完成历史。
- 题目收藏状态在题库与错题本之间共享。
- 考试模块支持手动 / AI 组卷、整卷作答与计时、客观题自动判分、主观题 AI 评分与改判；考试记录独立存档，不污染错题本与复习调度。

### 专注与番茄钟
- 侧栏「专注」页（`/focus`）提供完整番茄钟面板：大倒计时、四段循环进度、开始 / 暂停 / 结束 / 跳过休息、关联待办、时长设置、今日专注统计与最近专注记录。
- 其他页面右下角常驻全局小胶囊（默认收起，可展开），切页计时不中断：默认专注 25 分钟 + 休息 5 分钟，可调时长并记住上次设置；每 4 段专注后自动进入 15 分钟长休。
- 倒计时同步浏览器标签标题；专注结束时页面内明显提示并自动进入休息，不使用系统弹窗。
- 每段专注写入 `pomodoro_sessions`（开始时间、时长、可选关联待办）；关联待办会累计专注时长并在待办列表展示；概览页显示「今日专注 X 段共 Y 分钟」并可直接进入专注页。

### 闪卡与间隔复习
- 三类闪卡：知识闪卡、错题闪卡、记忆闪卡；支持手写、AI 代写草稿、编辑与删除。
- 两种复习会话：闪卡翻卡按今日到期队列推进 SM-2；提问式复习可按资料范围组 10 题（错题本错题优先 + 已发布题库随机补齐），逐题即时判分并写入复习记录，答完出小结并一键确保错题进入错题本；简答 / 计算题由 AI 判答（给出掌握 / 部分掌握 / 未掌握判定、漏了什么或错在哪、2–4 句纠正讲解，并映射进复习记录与错题本），判答后可手动改判任意一档并以改判为准（回滚重算复习调度、错题本与评分流水）；未配置模型或判答失败时明确提示并回退四档自评。
- 每次评分写入 `review_logs`，支持复习评分分布、保持率统计与 CSV 导出。
- 3D 翻卡动画、四档自评配色与「轻松」微特效，尊重系统减弱动态效果设置。

### 学习地图
- 把一份资料规划成「章 / 节 / 小节」思维导图，支持自由画布平移缩放、节点拖拽、框选批量移动、画布便签与节点备注。
- 阅读 / 复习 / 习题进度与地图节点联动；「下一步学什么」在概览与地图页保持一致。
- 支持 AI 按章绑定知识点 / 题目 / 闪卡，以及外部资源检索、候选挑选入库、失效标注与资源汇总导出（CSV / Markdown / JSON）。
- 正常 / 自由 / 冲刺三种显示模式，锁只做引导不强制拦截。

### 笔记、待办与概览
- 阅读器内页级文字便签、划选高亮、手写画板；`/notes` 汇总全部笔记并支持跳回原文定位。
- 待办清单：标题 / 备注 / 截止日期、倒计时徽标、概览页顶部摘要。
- 学习概览：今日复习、内容资产、7/30 天评分分布、未来 7 天到期预测、连续学习天数与近 12 个月学习热力图。

### 其他体验
- 回收站：删除默认软删，按类型分类恢复或彻底删除；支持搜索、多选批量恢复与清空二次确认。
- 认知标签：记忆 / 理解 / 应用三类标签，支持 AI 建议标签、多选叠加筛选与概览标签分布跳转。
- 多套主题：经典蓝、青绿、紫罗兰、暖橙、石墨暗色，选择保存在本地。
- 键盘快捷键：刷题 / 考试支持 `1-4` 或 `QWER` 选择、`Enter` 提交 / 下一题；复习支持 `Space` / `Enter` 翻面、`1-4` 评分；按 `?` 查看键帽提示。
- 答疑记录：侧栏「答疑记录」（`/qa-records`）按时间倒序汇总刷题与提问式复习里的「AI 讲解」和「没看懂？问 AI」回答，支持按资料筛选，并可一键跳回原题继续作答。
- 数据备份与恢复：全量 JSON 导出 / 导入（覆盖或合并追加），恢复前自动生成快照，保留本机密钥配置；支持闪卡导出 Obsidian Markdown 与 Anki CSV。

## 快速开始

### 方式一：Windows 安装包（推荐）

前往 [Releases](https://github.com/RareReal233/LearnBase/releases) 下载最新版 `LearnBase-Setup-*.exe`，双击安装即可。

- 安装包已内置 Node.js 运行时与生产构建，**无需预装 Node.js 或执行 npm 命令**。
- 默认安装到当前用户目录：`%LOCALAPPDATA%\Programs\LearnBase`，无需管理员权限。
- 安装完成后会创建开始菜单与桌面快捷方式；启动后会打开一个控制台窗口并自动打开浏览器（默认 `http://127.0.0.1:3000`，端口被占用时自动尝试后续端口）。
- **保持控制台窗口开启**；关闭窗口或按 `Ctrl+C` 即停止服务。再次双击快捷方式会复用已运行的实例。
- 学习数据保存在 `%LOCALAPPDATA%\Programs\LearnBase\data\`（数据库、上传文件、恢复快照与密钥）；卸载程序默认**不会删除**该目录中的学习数据。

### 方式二：源码运行

要求：Node.js ≥ 20（Windows / macOS / Linux 均可）。

```bash
git clone https://github.com/RareReal233/LearnBase.git
cd LearnBase
npm install
npm run build
npm run start   # http://127.0.0.1:3000
```

Windows 也可以直接双击仓库根目录的 `LearnBase.cmd`：首次运行会自动安装依赖、构建并启动；之后直接启动。

开发模式：

```bash
npm run dev     # http://127.0.0.1:3000
```

### 配置 AI 与检索

启动后进入左侧「设置」页即可，不需要手工编辑 `.env`：

1. 选择模型服务商（OpenAI / DeepSeek / Moonshot / 通义千问 / 智谱 GLM / OpenRouter / Anthropic Claude / Google Gemini / Ollama 本地 / 自定义），填写 Base URL、模型名与 API Key，保存后点「测试连接」。
2. 如使用扫描版 PDF，可在设置页开启「云端解析（MinerU）」并填写 Token。
3. 如需要外部资源与建图检索，可在设置页配置 Tavily Search Key（或复用已配置的 DeepSeek Key）。

> 不配置 AI 也能使用资料导入、原文阅读、笔记、闪卡手写、刷题与复习等本地功能；AI 相关能力只在你点击对应按钮时才会调用你配置的模型服务商。

## 技术架构

- **框架**：Next.js 15（App Router）+ React 19 + TypeScript 5
- **样式**：Tailwind CSS 4 + 语义化 CSS 令牌（多主题通过 `[data-theme]` 覆盖变量）
- **存储**：better-sqlite3（本地 SQLite）+ 本地文件目录；无云数据库、无账号体系
- **文档解析**：`pdf-parse`、`mammoth`、`jszip`（PPTX OpenXML）、内置 Markdown / TXT 解析
- **浏览器端能力**：KaTeX 公式渲染、`pptx-wasm` 本地 PPTX 渲染、手写 Canvas、SVG 图表
- **AI 协议**：统一封装 OpenAI 兼容 / Anthropic / Gemini 三种协议，支持服务商预设与自定义 Base URL
- **复习调度**：手写 SM-2（`ease / interval / reps / lapses / due_at`），并记录逐次评分流水 `review_logs`
- **AI 辅导**：作答前两级渐进提示、提问式复习主观题 AI 判答与改判、答后 AI 讲解与「没看懂？问 AI」；提示与判答结果按题缓存，答疑内容统一沉淀到 `ai_qa_records`
- **安全**：API Key 使用 AES-256-GCM 加密落库；所有写接口做同源校验；错误回显与日志统一脱敏；出站地址做 SSRF 限制

### 目录结构（节选）

```text
src/
  app/                    # 页面与 API 路由（App Router）
    overview/             # 学习概览与热力图
    focus/                # 专注页（番茄钟大面板与今日专注统计）
    documents/            # 资料库、阅读器、笔记与刷题
    knowledge/ questions/ # 知识点与题库
    wrong-answers/        # 错题本与错题重练
    exams/                # 整卷考试
    review/ flashcards/   # 复习会话与闪卡
    notes/ todos/ map/    # 笔记汇总、待办、学习地图
    qa-records/           # 答疑记录（AI 讲解与「没看懂？问 AI」）
    trash/ settings/      # 回收站与设置
    api/                  # 同源校验后的 JSON API
  components/             # 侧栏、主题切换、全局动效等通用组件
  lib/                    # 数据访问、AI、解析、复习调度、备份恢复等领域逻辑
installer/                # Inno Setup 安装包脚本
scripts/                  # 图标生成、安装包构建与验证脚本
assets/icon/              # 应用图标（PNG / ICO）
docs/                     # 开发文档与参赛资料
```

## 数据与隐私

- **本地数据**：所有学习数据存放在本机 `data/`（安装版位于 `%LOCALAPPDATA%\Programs\LearnBase\data`），默认已被 `.gitignore` 排除，不会随代码提交。
- **密钥保护**：API Key / Token 只保存在本机数据库并加密；接口只返回掩码；日志不记录请求体与密钥。
- **出站通道**只有三类，且均由你在界面上显式触发：
  1. 你在设置页配置的模型服务商（知识点抽取、习题生成、闪卡 / 标签建议、AI 组卷、主观题评分、提问式复习 AI 判答、作答前两级提示、答错后的 AI 讲解与「没看懂？问 AI」、地图建图与绑定建议等）；
  2. MinerU 云端解析（仅扫描版 PDF，需显式开启并上传）；
  3. 联网检索 API（仅发送科目 / 章节标题等派生文本，不发送资料原文）。
- 不包含遥测、广告或用户行为上报。

## 开发命令

```bash
npm run dev         # 本地开发
npm run typecheck   # TypeScript 类型检查
npm run build       # 生产构建
npm run start       # 启动生产服务
npm run ai:smoke    # AI 连通性冒烟脚本
```

构建 Windows 安装包（需要 Node.js 与 Inno Setup 6）：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1
```

重新生成应用图标（需要 Python、Pillow、numpy）：

```bash
python scripts/make-icon.py
```

## 非目标与已知边界

- 不做用户注册登录、云同步、多人协作与移动端适配。
- 仅面向本地单用户使用；未做多用户权限隔离与公网部署加固。
- 限流为进程内内存；Key 明文存储的边界在 `.env` 回退模式中依然存在。
- 旧版 `.ppt` 不支持，请先转换为 `.pptx` 或 PDF。

## 文档

- [开发文档目录](docs/README.md)
- [参赛作品介绍](docs/competition/项目介绍.md)
- [参赛提交清单与发布文案](docs/competition/提交清单.md)
- [项目交接文档](docs/handover/2026-11-29-项目交接.md)

## License

[MIT](LICENSE) © 2026 RareReal233
