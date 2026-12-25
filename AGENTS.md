# LearnBase · Agent 常驻上下文

每个开发阶段开工前先读本文件；阶段提示词只写「本轮目标 / 范围边界 / 涉及的表与文件 / 验收标准」，不再重复本文件内容。

## 1. 产品定位
- 一句话定位：LearnBase 是把 PDF / PPT / DOCX / Markdown / 文本等零散学习资料，转化为「带原文位置依据的知识点 → 习题 → 刷题 → 错题 → 间隔复习」学习闭环的**本地**学习工作台。
- 目标用户：需要系统化消化自学资料的学习者（考研、考证、技术学习）。
- 差异点：知识点与习题均保留原文出处（文档名 + 页码/章节/行号），可溯源。
- 明确非目标：不做用户注册登录、云同步、多人协作、移动端。

## 2. 主线顺序与进度
P0 主线：资料导入 → 知识点 → 习题 → 刷题/错题 → 间隔复习/闪卡。

| 阶段 | 内容 | 状态 |
|---|---|---|
| Stage 0 | 项目骨架、导入解析落库、文档列表/详情 | 已完成 |
| Stage 0.5 | /settings 模型配置页（多服务商预设 + 测试连接） | 已完成 |
| Stage 0.5-s1 | API 写路由同源校验（Origin/Host） | 已完成 |
| Stage 1 | AI 抽取知识点（分批、校验、落库） | 已完成 |
| Stage 1.5 | UI 整改（设计令牌、删除 Stage 3 残留、列表层级）+ 导入补全（扫描版 PDF 降级导入、PPTX 解析）+ 原文阅读 | 已完成 |
| Stage 2 | 知识点审核发布 + 习题生成与审核 | 已完成 |
| Stage 3 | 刷题页 + 错题本 | 已完成 |
| Stage 1.6 | 布局重构：左侧边栏、知识库页、刷题聚合入口、空态导入按钮 | 已完成 |
| Stage 1.7 | 原文阅读器（搜索/高亮/跳转）、知识点与习题出处跳转、PPT 原排版预览 | 已完成 |
| Stage 1.8 | MinerU 云端解析接入（扫描版 PDF OCR） | 已完成 |
| Stage 1.9 | 阅读与搜索体验：公式渲染、版面流式重排、原件对照切换、全库搜索、PPT 预览简化 | 已完成 |
| Stage 1.10 | 按页翻页阅读器（进度记忆、原件页码对齐）、知识点与习题拆出详情页、跨文档阅读切换 | 已完成 |
| Stage 1.11 | PPT 翻页阅读器与 pptx-wasm 原件对照、生成功能归栏目、习题与刷题合并为「题库」 | 已完成 |
| Stage 1.12 | 知识库/题库生成表单化与分组折叠（题型筛选、分组别名）、搜索历史胶囊与分组结果 | 已完成 |
| Stage 1.13 | 错题本改造：分组维度切换（资料/题型）、组内排序（错得最多/最近错）、移出错题本 | 已完成 |
| Stage 1.14 | 错题本二级题型标签筛选、题目收藏（题库全集/错题子集共享收藏状态） | 已完成 |
| Stage 2.0 | 闪卡体系：三种类型（知识/错题/记忆）、AI 生成、手写与代写、管理页 | 已完成 |
| Stage 2.1 | 复习调度引擎：SM-2 基线、每日复习队列与进度统计 | 已完成 |
| Stage 2.2 | 复习页「会话 + 浏览」两层结构：逐卡会话、断点续接、今日总结、只读浏览区 | 已完成 |
| Stage 2.3 | 复习调度优化：掌握度全局排序、题目首答入队、新卡/到期卡分离、评分幂等防重复计 | 已完成 |
| Stage 4 | 间隔复习 + 闪卡（由 Stage 2.0/2.1/2.2 承接） | 已完成 |
| Stage 2.3-export | 闪卡导出（Obsidian Markdown / Anki CSV）与全量 JSON 备份 | 已完成 |
| Stage 2.4 | 错题重练：错题专项练习、随机顺序与断点续练 | 已完成 |
| Stage 2.5 | 学习概览：今日/累计统计与到期预测 | 已完成 |
| Stage 2.6 | 全量回归收尾：浏览器回归、构建与文档清理 | 已完成 |
| Stage 2.7 | 数据备份校验与覆盖恢复（预览、冲突提示、保留密钥） | 已完成 |
| Stage 2.8 | 错题重练完成历史与连续答对自动移出错题本 | 已完成 |
| Stage 2.9 | 学习概览连续学习天数与最近 7 天趋势 | 已完成 |
| Stage 2.10 | SM-2 → FSRS 迁移评估 | 已完成 |
| Stage 2.11 | 复习与刷题补强：review_logs、文档刷题会话化、浏览区筛选、到期/新卡分项上限 | 已完成 |
| Stage 2.12 | 复习数据补强：review_logs 纳入备份恢复、会话按配额内队列恢复、概览评分分布与保持率 | 已完成 |
| Stage 2.13 | 备份合并追加、恢复前自动快照、评分日志 CSV 导出、概览 7/30 天切换 | 已完成 |
| Stage 2.14 | 合并自然键补充已有资料、快照保留与清理、CSV 时间/资料过滤、合并逐资料明细 | 已完成 |
| Stage 3.0 | 删除与回收站（软删、分类恢复、清空二次确认）+ 认知标签（记忆/理解/应用，多选叠加筛选） | 已完成 |
| Stage 3.1 | 标签与回收站增强：AI 标签建议（显式触发预览）、回收站搜索与多选批量恢复、闪卡批量删除、概览标签分布 | 已完成 |
| Stage 3.2 | 标签与回收站补强：闪卡接入 AI 标签建议（批量上限提示/重试）、回收站类型筛选与删除时间排序、概览标签分布跳转筛选 | 已完成 |
| Stage 3.3 | 标签与回收站收尾：错题本标签筛选与 AI 建议、建议草稿恢复、回收站彻底删除选中（二次确认）、概览标签跳转返回路径 | 已完成 |
| Stage 4.0 | 学习地图：建图向导（学科判断→路线规划）、章/节/小节三段节点横版地图、资料之外区、手工自治 | 已完成 |
| Stage 4.1 | 联网检索（默认关）与外部资源保存、节点跳转原文 | 已完成 |
| Stage 4.2 | 地图进度联动（阅读/复习/习题）、AI 按章分批绑定知识点/题目/闪卡、下一步建议 | 已完成 |
| Stage 4.3 | 地图视觉重构（Turing Complete 式：分区虚线、垂直轨道、SVG 折线、锁引导、自由模式） | 已完成 |
| Stage 4.4 | 地图清单首页 + 思维导图自由画布（平移缩放、节点定位、画布备注） | 已完成 |
| Stage 4.5 | 全站 UI 打磨：控件尺寸/圆角令牌化、交互反馈（cursor/hover/focus）、链接与状态标签组件化、概览图表可读性、布局溢出修复（依据浏览器实测审查） | 已完成 |
| Stage 4.6 | 主题系统：蓝色主主题 + 多套可选配色（data-theme 切换）、三级阴影层次体系、CSS 动效规范、排版优化 | 已完成 |
| Stage 4.7 | 检索双通道：Tavily 优先，回退 DeepSeek Search API（复用 AI 配置的 DeepSeek Key） | 已完成 |
| Stage 4.8 | 外部资源修复与增强：软删/彻底删除与资源生命周期、手动添加资源（URL+标题+备注）、来源标签 | 已完成 |
| Stage 4.9 | 资源挑选制入库（检索/AI 挑资源 → 用户勾选改绑 → 确认写入）、AI 推荐资源（网课/书籍/网站）、资料之外按钮修复 | 已完成 |
| Stage 4.10 | 资源体验补强：资源标题/备注编辑与失效标记、候选来源筛选与批量改绑、资源列表分页、资料之外面板定位修复 | 已完成 |
| Stage 4.11 | 资源汇总与批量管理：资源置顶与批量失效标记、候选关键词/分组折叠/跨节点重复提示、地图资源汇总页与 CSV 导出 | 已完成 |
| Stage 4.12 | 资源汇总增强：按节点/层级/来源分组与排序、批量置顶/失效/删除、Markdown/JSON 导出、候选重复合并备注、地图定位打开节点 | 已完成 |
| Stage 4.13 | 汇总页交互增强：单条编辑/删除、导出仅选中与按分组拆分、URL 筛选持久化、表格视图与列排序、候选合并备注预览 | 已完成 |
| Stage 4.14 | 资源运营补强：拆分导出进度与重试、表格自定义列与列宽记忆、批量备注/来源、合并差异高亮、变更历史与撤销 | 已完成 |
| Stage 4.15 | 资源收尾：单文件多分组导出与拆分模式、变更历史筛选/一键撤销、列宽自适应与重置、合并标题/类型差异、批量备注追加/替换 | 已完成 |
| Stage 5.0 | 回收站体验修复：便签占位符数据 bug 修源头并清理存量、条目信息补全、空类型收纳、类型色点、恢复 toast 与失败兜底、全部恢复二次确认 | 已完成 |
| Stage 6.0 | 考试：组卷（手动/AI）、整卷作答与计时、客观题自动判分、待评题 AI 评分与改判、考试记录存档（不进错题本/复习调度） | 已完成 |
| Stage 6.1 | 资料笔记：阅读器页级便签、划选高亮、手写记录、汇总页与跳转定位 | 已完成 |
| Stage 6.2 | 待办：添加/完成/删除、倒计时天数、概览页接入 | 已完成 |
| Stage 6.3 | 概览学习热力图、刷题/考试/复习键盘快捷键与考试跳题面板、复习卡片 3D 翻转与自评配色 | 已完成 |
| Stage 6.4 | 出题题型配额、提问式复习、刷题答错三步展开、答错后 AI 详细讲解与缓存 | 已完成 |
| Stage 6.5 | 全局番茄钟（25+5、四段长休、时长记忆、标签标题倒计时、结束页内提示、专注记录与待办累计、概览今日专注） | 已完成 |

注意：闪卡字段为 `front/back/note`，`note` 承载解析或补充说明；已按 Obsidian `#flashcards` callout 三段式对齐，导出见 Stage 2.3-export。

## 3. 技术栈与结构
- Next.js 15（App Router）+ TypeScript 5 + Tailwind 4 + better-sqlite3，Node ≥ 20；默认不引入新依赖，**例外清单：jszip、katex（公式渲染）、pptx-wasm（浏览器内渲染 PPTX 原件，文件不上传）**；不引入 UI 组件库，原生协议用 `fetch` 手写。
- 阅读进度与搜索历史存 localStorage（按 documentId 记页码；搜索历史去重、上限 20 条），不入数据库。
- 题目收藏是题目属性（题库为全集、错题本为子集）：收藏状态存题目表，两处卡片共享同一标记。
- 复习调度（Stage 2.3 起）：题目复习项统一为 `item_type='question'`（引用 `questions.id`），错题本 `wrong_answers` 仅作标记；题目首次被作答（无论对错）即进入复习队列——答错按「忘记」评分（lapses+1）、答对按初始「记得」评分，两者均 `reps=0`、`due=次日`。新卡口径：`reps=0`；首答题当日计入「待明日新卡」，不计入今日「新卡」数。复习队列为掌握度低优先全局排序（lapses 多 → ease 低 → interval 短），新卡排在到期卡之后并按创建时间升序；评分接口用 `last_grade_key` 幂等，作答接口用 `attempts.idempotency_key` 幂等，客户端以落库成功为准标记已提交；移出错题本只删标记、不删复习调度。
- 复习日志与分项上限（Stage 2.11 起）：每次评分在同一事务写入 `review_logs`（评分前后 ease/interval/reps/lapses、grade、was_new、reviewed_at），幂等重放不重复写；每日上限拆为 `settings.review_due_limit` 与 `settings.review_new_limit`（旧 `review_daily_limit` 仅作回退），今日已复习按 `review_logs.was_new` 分项计数，队列分别按剩余配额截断。Stage 2.12 起 `review_logs` 随 JSON 备份导出/恢复（兼容无该字段的 v1/v2 备份）。
- 侧边栏结构（Stage 1.11 起）：概览（`/overview`）、专注（`/focus`，Stage 6.5 UI）、资料库、题库（默认「习题」tab，并列按钮切「刷题」）、错题本（`/wrong-answers`）、考试（`/exams`，Stage 6.0）、复习（`/review`）、知识库、闪卡、笔记（`/notes`，Stage 6.1）、待办（`/todos`，Stage 6.2）、学习地图（`/map`，Stage 4.0）、搜索、设置；Stage 3.0 起设置旁新增回收站（`/trash`）。
- 删除与回收站（Stage 3.0 起）：删除一律软删（相关表加 `deleted_at`，NULL 为未删），进回收站按类型分类，仅清空回收站时物理删除（含磁盘原文件与 slides 资产）；删除文档可选「仅删文档」或「一并删除关联内容」，恢复文档时后者成批恢复；被删项的复习调度暂停（不进今日队列），恢复后重新生效。
- 认知标签（Stage 3.0 起）：记忆/理解/应用三类型（常量数组，可扩展），绑定关系存 `item_tags(item_type, item_id, tag)`，知识点/题目/闪卡卡面展示、支持多选叠加筛选（同时含所有选中标签）。
- 主题系统（Stage 4.6 起）：语义令牌（brand/canvas/surface/shadow 等）与配色实现分离；每套主题是一组 CSS 变量覆盖，挂 `<html data-theme>`；默认蓝色主题，另提供 ≥4 套常见配色供用户选择；用户选择存 localStorage（`learnbase.theme`），内联脚本防 FOUC；阴影分三级（card/popover/overlay）；动效全部 CSS 实现（时长/缓动令牌化，尊重 prefers-reduced-motion），不引入 Motion 等动画库。
- 检索双通道（Stage 4.7 起）：优先级 Tavily（`settings.search_api_key` 已配置）→ DeepSeek Search API（AI 配置 provider=deepseek 且有 Key，端点 `POST {AI_BASE_URL 源}/v1/tools/search`，Bearer 用 DeepSeek Key）→ 均未配置则禁用；两通道返回统一归一化为 `{title,url,snippet}`；query 仅派生文本的红线不变，DeepSeek 通道错误回显 redact 用 DeepSeek Key。
- 外部资源（Stage 4.8 起）：`node_resources` 增加 `source('search'|'manual'|'ai_pick')` 与 `note`；节点软删时资源保留、恢复后立即可见，彻底删除（purge）时级联物理删除其资源，不留孤儿；「外部资源」检索按钮仅在无任何检索通道时禁用，手动添加资源不受检索配置影响。
- Stage 4.9 实现：资源候选生成与 AI 挑资源在 `src/lib/map/resource-ai.ts`（`groupTargetsByChapter` 按章分组、`chunkGroupNodes` 每批 ≤ `MAX_BATCH_NODES=12`、`buildResourcePrompt` / `parseResourceCandidates` 只接受网课/书籍/网站/文章并把非法 URL 置空、`suggestChapterResources` 复用 `requestCompletion`）；新增 `POST /api/map/[id]/resources/suggest`（guard + 20/min 限流，`mode:'search'|'ai_pick'`，search 逐节点 `searchWeb` 仅返回候选、ai_pick 按章分批请求，全部不落库）；`POST /api/map/[id]/resources` 改为确认写入 `{items:[...]}`（1–100 条，强制 `node.level==='subsection'`，URL 非空须 http/https，source 仅 `search`/`ai_pick`，按 nodeId+url 或标题去重后 `addNodeResourceEntries`）；`node_resources` 增加 `source='ai_pick'`，唯一索引改为 `WHERE url <> ''` 的部分索引以容纳多条空 URL 推荐；前端 `map-canvas.tsx` 新增候选草稿状态与分组预览弹层（默认全选、可改绑目标小节、来源徽标、空 URL 不渲染外链、固定提示「AI 推荐可能不准确，请挑选后再入库」），工具栏「AI 搜索 / AI 挑资源」按检索通道与模型配置分别禁用，「资料之外」按钮容器 `onPointerDown` 阻断画布拖拽、`z-50`，面板移出 transform/overflow 改 `fixed bottom-20 right-6 z-40` 并内嵌关闭按钮。未改检索通道逻辑、依赖与调度。
- Stage 4.10 实现：`node_resources` 增加 `broken INTEGER NOT NULL DEFAULT 0`（`migrateNodeResourceColumns` 自动补列），`NodeResource` 返回 `broken`；`updateNodeResource(mapId, resourceId, {title,note,broken})` 在 `src/lib/map/repository.ts`，`PATCH /api/map/[id]/resources` 负责编辑（同源校验、限流、标题非空且 ≤160、备注 ≤240、非本图资源 404）。候选弹层新增来源筛选（全部 / AI 搜索 / AI 推荐，含数量）、全选筛选结果 / 全不选、把已勾选候选批量改绑到指定小节，确认按钮显示已选数量；资源弹层每页 8 条分页，条目支持内联编辑标题/备注、「标记失效 / 恢复正常」（失效条目删除线 + 红色 Badge，空 URL 显示「无链接」Badge），删除后弹层保持打开。「资料之外」面板移入右下角按钮同一列，在按钮上方展开，面板内「关闭」按钮可普通点击关闭。未改检索通道、AI 调用与依赖。
- Stage 4.11 实现：`node_resources` 增加 `pinned INTEGER NOT NULL DEFAULT 0`（自动补列），`NodeResource.pinned`，资源查询按 `pinned DESC, id ASC` 排序；`updateNodeResource` 支持 `pinned`，新增 `setNodeResourcesBroken`，`PATCH /api/map/[id]/resources` 支持 `{resourceIds, broken}` 批量失效/恢复（1–100 个 ID，非本图资源 404）。资源弹层新增复选框选择、「全选本页 / 取消选择」、「批量标记失效 / 批量恢复」与每条「置顶 / 取消置顶」。候选弹层新增关键词过滤（标题/类型/备注/来源节点）、按目标节点分组折叠、跨节点重复 URL 提示（Badge）与「跳过跨节点重复」开关（默认开，确认时过滤并在提示中计数）。新增资源汇总页 `/map/[id]/resources`（`src/app/map/[id]/resources/page.tsx` + `map-resource-summary.tsx`）：统计卡、关键词/来源/状态筛选、按节点分组、CSV 导出（BOM、导出当前筛选结果）；地图工具栏新增「资源汇总」入口。未引入自动 URL 探测（避免新增出站通道与 SSRF），失效标记仍为手动/批量操作。
- Stage 4.12 实现：`setNodeResourcesBroken` 泛化为 `setNodeResourcesFlags`（支持 `broken`/`pinned`），新增 `deleteNodeResources`；`PATCH` 批量分支接受 `broken` 或 `pinned`，`DELETE` 支持 `{resourceIds}` 批量删除（1–100 个，均校验本图归属）。汇总页改为本地 rows 状态：新增按节点/层级/来源分组、节点顺序/标题/最近创建/失效置顶优先排序、行复选框与批量置顶/取消置顶/批量失效/恢复/删除，导出新增 Markdown（按节点分组）与 JSON（含 mapId/subject/exportedAt/items），原 CSV 保留；导出内容跟随当前筛选结果。候选弹层跨节点重复改为三档「跳过 / 合并备注到已有资源 / 仍然写入」，合并模式会对已有资源 `PATCH note` 追加候选备注（去重、≤240 字），不计入新增。汇总页节点的「在地图中打开」链接为 `/map/[id]?focus=<nodeId>`，`MapCanvas` 首次加载读取 `focus` 并自动打开对应节点聚焦面板。本轮未改表结构、检索通道与 AI 调用。
- 考试隔离（Stage 6.0 起）：考试作答不写 `attempts`、不进错题本、不动 `review_state`；客观题判分复用 `src/lib/practice/grading.ts`（单选/多选/判断按值比较、填空按 `normalizeTextAnswer`），问答/计算标「待评」；待评题提供 AI 评分（复用 AI 配置，显式触发）与用户「改判」；仅从 `status` 已发布的题目组卷；考试数据存独立表，历史列表可回看整卷。
- 键盘快捷键（Stage 6.3 起）：刷题/考试用 1-4 与 QWER 两套选择键 + Enter 提交/下一题；复习会话 Space/Enter 翻面、翻面后 1-4 四档评分；焦点在 input/textarea/contentEditable 时选择键必须让位（Enter 提交除外）；热力图数据源为 `review_logs.reviewed_at` + `attempts.created_at` + 考试表按天聚合，不新增出站。
- Stage 6.0 实现：新增 `exams`（title/scope_document_id/status(draft|ongoing|finished)/duration_seconds/started_at/submitted_at/auto_score/final_score）与 `exam_items`（exam_id/question_id/ordinal/user_answer/auto_result(correct|wrong|pending)/ai_score/ai_reason/final_result/final_score）两表，建表在 `src/lib/db.ts` 的 SCHEMA（旧库自动补建）。数据访问在 `src/lib/exam/repository.ts`：`listExams`（含题目数与待评数）、`listExamCandidates`（仅 published 且题/文档未删）、`createExam`（逐题校验范围与发布状态）、`startExam`（写 started_at，已结束返回 409）、`saveExamAnswers`（进行中自动保存）、`submitExam`（同一事务落答案 + 客观题 `gradeObjectiveAnswer` 判分 + 主观题 pending，计算 auto_score/final_score，重复交卷幂等）、`saveExamItemAiGrade` / `overruleExamItem` / `resetExamItemOverrule`（每次重算考试分数）；未结束时 `getExamDetail` 不返回参考答案与解析。AI 在 `src/lib/exam/ai.ts`：`pickQuestionsWithAI` 组卷（prompt 只含 ID/题型/题干，最多 150 题；失败或数量不足时随机抽题并返回 notice）、`gradeSubjectiveWithAI` 主观题评分（返回 0–1 分与理由，兼容 0–100 输出，错误经 `redactSecret`）。接口 `POST /api/exams`（manual/ai，guard + 20/min，AI 10/min）、`POST /api/exams/[id]/start`、`PATCH /api/exams/[id]`（保存作答）、`POST /api/exams/[id]/submit`、`POST /api/exams/[id]/grade`（action=ai/overrule/reset）。页面 `/exams`（`exams-view.tsx`：标题/范围/计时、手动勾选与 AI 组卷、历史列表）与 `/exams/[id]`（`exam-runner.tsx`：开始页、题号导航与前后翻看、剩余时间到点自动交卷（一次）、交卷二次确认弹层、出分与逐题评卷、AI 评分与改判）；侧栏「考试」在错题本与复习之间。分数口径：每题 1 分，客观题 1/0，主观题以 AI 分数或改判结果计入，`final_score` 为各题合计，`auto_score` 只累计客观题。
- Stage 6.1 实现：新表 `reader_notes(id, document_id, page, kind('text'|'highlight'|'draw'), payload, created_at, deleted_at)`（建表在 `db.ts` SCHEMA，旧库自动补建；索引 `(document_id, page, deleted_at)`）。数据层在 `src/lib/reader-notes/repository.ts`：payload 按 kind 校验（text ≤2000 字、highlight 引文 ≤500 字且 occurrence 1–200、draw ≤30 笔且坐标 0–1、单页总点数 ≤6000），`listReaderNotes` / `createReaderNote` / `updateReaderNote` / `deleteReaderNote`（软删）/ `listReaderNoteSummary`（按资料分组，`unitKind` 由 `.pptx` 推断）。接口 `src/app/api/documents/[id]/notes/route.ts`：GET（可选 `?page=`）、POST、PATCH、DELETE，写操作全部 `assertSameOrigin`。阅读器 `paged-reader.tsx` 增加笔记状态与 `PageNotes` 面板（`page-notes.tsx`）：页边「本页笔记（N）」展开多条文字便签（添加/编辑/删除确认）、划选正文弹出「保存高亮」（按选区字符偏移计算同页第 occurrence 处命中，渲染时 `mark` 包裹，匹配不到则存而不高亮）、页级手写画板（`draw-canvas.tsx`，pointer 事件绘制、清除/保存、按页回显）。`?page=N&note=ID` 从汇总页跳转：服务端把 page 映射为 `page-N`/`slide-N`，客户端按 note 类型滚动定位高亮片段或展开笔记卡片。新增 `/notes` 汇总页（按资料分组、资料/类型筛选、删除确认、软删进回收站）与侧栏「笔记」。回收站新增类型 `reader_note`：「笔记」分组、统计色点 `--color-trash-reader-note`、恢复前校验所属文档、彻底删除与清空覆盖，Document purge 由外键级联清理。本轮未引入新依赖，未改 AI 通道与复习调度。
- Stage 6.2 实现：新表 `todos(id, title, note TEXT DEFAULT '', due_date NULL, done INTEGER DEFAULT 0, created_at, completed_at NULL)`（建表在 `db.ts` SCHEMA，旧库自动补建，索引 `(done, due_date)`）。数据层在 `src/lib/todos/repository.ts`：`listTodos`（未完成在前、截止日期升序且无日期排后、已完成按完成时间倒序）、`createTodo`（标题必填 ≤200、备注 ≤2000、dueDate 校验 `YYYY-MM-DD` 且真实日期）、`setTodoDone`（记录 / 清空 `completed_at`）、`deleteTodo`（硬删除）、`getTodoSummary`（未完成总数 + 最近 3 条）。倒计时口径在 `src/lib/todos/due.ts` 的 `describeTodoDue`（逾期 N 天 / 今天 / 明天 / N 天后 / 无截止日期；逾期 danger、今天 warning、明天 accent）。接口 `src/app/api/todos/route.ts`：GET / POST / PATCH / DELETE，写操作全部 `assertSameOrigin`，错误 `{ok:false,error}` + `no-store`。页面 `/todos`（`todos-view.tsx`）：顶部添加表单（标题必填、备注/截止日期可选）、未完成 / 已完成两组、勾选与取消勾选、删除二次确认弹层。概览页顶部新增「待办」区块（未完成总数 + 最近 3 条 + 倒计时徽标 + 「查看全部待办」），侧栏新增「待办」。未引入提醒/子任务/重复待办/自定义排序，未新增依赖。
- Stage 6.3 实现：热力图聚合在 `src/lib/overview/repository.ts` 的 `buildHeatmap`（近 12 个月，周日对齐；`review_logs.reviewed_at` + `attempts.created_at` + `exams.submitted_at` 按本地日期聚合，权重各计 1，复习资料明细取 top 3；返回 `Overview.heatmap`），渲染在 `src/app/overview/learning-heatmap.tsx`（列=周、行=星期、月份轴、5 档 `heat-l0..l4`、当天 `heat-today` 描边、悬停浮层显示复习资料/刷题对错/考试场次/学习量）。快捷键共享 hook 在 `src/lib/hooks/use-hotkeys.ts`（window 监听、卸载清理、input/textarea/contentEditable 下仅放行 Enter、带 Ctrl/Meta/Alt 不拦截），键帽提示组件 `src/components/hotkey-hint.tsx`（默认一行摘要，`?` 展开完整表）。刷题 `practice-runner.tsx` 支持 1-4 / QWER 选择（多选切换）与 Enter 提交/下一题；考试 `exam-runner.tsx` 支持同样选择键与 Enter 下一题（最后一题弹交卷确认），新增 `exam-jump-panel.tsx` 学习通式跳题面板（按题型分区、圆圈题号 ①②③ 循环、已答/未答/当前题着色、宽屏右侧固定、窄屏折叠）。复习 `review-session.tsx` 支持 Space/Enter 翻面、翻面后 1-4 评分并推进；闪卡改为 `app-flip-card` 3D 翻转（perspective + rotateY + backface-hidden，走动效令牌），四档自评改为红/黄/绿/实心绿+ring，「轻松」触发一次性 `app-excellent` EXCELLENT 徽章；`prefers-reduced-motion` 下翻转为即时切换、徽章降级为静态标记。未新增依赖，未改表结构与出站通道。
- Stage 6.4 实现：出题入口（`questions-browser.tsx`）新增六种题型多选（默认全选）与每种题型数量（1–20，合计 ≤ 12 × 批次数）；`buildQuestionPrompt(knowledgePoints, quotas)` 删除「鼓励混合」，按配额列出允许题型与数量，未选题型不出现；生成接口接受 `types: [{type,count}]`（校验题型/数量/总上限，按批次均分配额，空配额批次跳过），`validateQuestionItems(..., { allowedTypes })` 过滤未选题型并按配额截断；`QUESTION_TYPE_LABELS.short_answer` 统一为「简答」。提问式复习：`/review` 新增模式切换 `review-workspace.tsx`，`quiz-review-session.tsx` 支持范围选择（全部/某资料）、错题优先 + 题库随机补齐 10 题、逐题即时判分与解析、简答/计算四档自评（2/3 计入错题，4/5 计入答对）、小结与一键确保入错题本；后端 `src/lib/review/quiz.ts` 复用 `getPracticeQuestion` / `gradeObjectiveAnswer` / `requiresSelfGrading` / `recordAttempt` / `gradeReview`，接口 `GET/POST /api/review/quiz` 与 `POST /api/review/quiz/wrong`（均同源校验、写接口限流），本轮作答写 `attempts` + `review_state` + `review_logs`，答错沿用错题本规则。刷题与提问式复习答错改为三步展开（答错了+提示 → 查看正确答案 → 查看解析），答对直接收起；考试不适用。AI 讲解：新表 `ai_explanations(question_id PK, content, created_at)`，`src/lib/questions/explain.ts` 复用 `requestCompletion`，输入题干/选项/你的答案/正确答案/题目解析/关联知识点与原文段落，输出 2–4 句错因与思路，按题缓存；`POST /api/questions/[id]/explain`（同源校验 + 20/min 限流）命中缓存不调用模型，未配置模型返回 400、失败返回 502；`AiExplanationButton` 显式触发并显示错误与缓存提示。未引入新依赖。
- Stage 6.5 实现：新表 `pomodoro_sessions(id, started_at, duration_seconds, todo_id NULL REFERENCES todos(id) ON DELETE SET NULL, ended_at, created_at)`，`todos` 增加 `focus_seconds`（`migrateTodosTable` 旧库补列）；数据层 `src/lib/pomodoro/repository.ts` 的 `recordPomodoroSession`（同事务写记录并累计待办专注秒数；待办已删则记录保留并置空关联）与 `getTodayFocusSummary`（本地日界统计段数与分钟），接口 `POST/GET /api/pomodoro/sessions`（写接口同源校验 + 限流）。全局组件 `src/components/pomodoro-dock.tsx` 挂在根布局（切页不中断）：默认 25/5/15 分钟、可调时长并记忆在 localStorage（`learnbase.pomodoro.settings.v1`）、状态持久化（`learnbase.pomodoro.state.v1`）、四段专注后自动长休、专注结束自动进休息并写记录、休息结束回到专注空闲、支持暂停/继续/结束/跳过休息/收起；开始专注前可选未完成待办；倒计时同步 `document.title`（切页仍保持），结束在页面顶部显示明显内联提示（不使用系统弹窗）；保存失败提供重试。概览页顶部新增「今日专注 X 段共 Y 分钟」，待办条目展示累计专注分钟。未引入新依赖。**UI 补充**：侧栏「专注」入口与 `/focus` 页（`src/app/focus/page.tsx` + `src/components/pomodoro-panel.tsx`：大倒计时、四段进度、关联待办、时长设置、今日统计、最近记录）；番茄钟改为 `PomodoroProvider` Context 挂 `layout.tsx`，其他页面右下角默认收起为小胶囊（可展开，`learnbase.pomodoro.collapsed.v1`），`/focus` 下不渲染浮层；概览「今日专注」行链接到 `/focus`；复习页模式切换改为两张卡片；出题题型勾选行补充激活态样式。

- Stage 4.13 实现：汇总页 `page.tsx` 读取 `searchParams` 并把 `q/source/status/group/sort/dir/view` 传给客户端作为初始状态，客户端用 `history.replaceState` 同步筛选与视图到 URL（刷新/返回保持）；新增单条「幂等置顶 / 标记失效 / 编辑标题与备注 / 删除」，编辑复用行内表单，操作走单条 PATCH/DELETE。导出新增「当前筛选 / 仅选中」范围与「按分组拆分文件」（按当前分组模式逐组下载），CSV/Markdown/JSON 均支持。新增卡片/表格视图切换；表格表头支持节点、标题、来源、状态、创建时间点击排序与升降序切换。候选合并模式新增合并预览：逐条展示已有备注与候选备注，可选择「追加 / 保留原备注 / 用候选备注替换」，确认时按选择写回已有资源。本轮未改表结构、API 契约与依赖。
- Stage 4.14 实现：`updateNodeResource` 支持 `source`，`setNodeResourcesFlags` 演进为 `updateNodeResources`（支持 broken/pinned/source/note 批量），新增 `restoreNodeResources`（按原 id 与字段恢复，校验节点属于本图）；`PATCH /api/map/[id]/resources` 批量分支支持 `note`/`source`，`POST` 新增 `{restoreItems}` 恢复分支（URL 校验、来源白名单、1–100 条）。汇总页导出改为异步 `runExport`：逐文件更新「正在导出 n/N」、失败收集并可「重试失败项」；表格支持列显示开关（节点/标题/来源/类型/状态/创建时间/备注）与拖拽列宽，设置存 `localStorage['learnbase.map.resources.table']`；新增批量设置备注/来源；变更历史存 `localStorage['learnbase.map.resources.history.<mapId>']`（最多 20 条），记录置顶/失效/编辑/批量编辑与删除，撤销时逐条 PATCH 还原字段或用 `restoreItems` 恢复删除。候选合并预览增加字符级差异高亮与「将写入」结果预览。未改表结构、检索通道与依赖。
- Stage 4.15 实现：`updateNodeResources` 增加 `noteMode('replace'|'append')`，追加模式用 SQL `CASE` 去重并截断 240 字，`PATCH` 批量分支接受 `noteMode`。汇总页导出方式改为「单文件（含分组）/ 按分组拆分下载」：单文件 CSV 增加「分组」列、Markdown 按当前分组输出章节、JSON 增加 `group`/`groupMode`；拆分模式保留逐组下载与进度重试。变更历史新增类型筛选（全部/字段变更/删除恢复）与「一键全部撤销」（从旧到新顺序执行，失败即停止并保留未撤销记录）。表格列头拖拽手柄支持双击按内容自适应列宽，列设置内新增「恢复默认列宽 / 恢复默认显示列」。候选合并预览新增现有/候选标题字符级差异、类型对比及「标题不同 / 类型不同」徽标。未改表结构、检索通道与依赖。
- Stage 5.0 实现：便签占位符修复——`createNote` 默认落库 `text=''`，`createMapNote` 允许空文本，画布 textarea 以「（空白便签）」占位；`getDb` 启动时执行 `cleanupNotePlaceholders` 幂等清空存量占位文案。回收站查询补全节点「层级 + 地图名」、便签空文本显示「（空白便签）」并截断 40 字、题目/闪卡补题型/来源；`restoreItem` 改为返回 `{ok}`/`{ok:false,error}`，恢复前校验所属地图/文档/来源是否存在，失败经 `/api/trash/restore` 返回 409 文案。回收站 UI 新增六类统计行、空类型分组不渲染、标题 SVG 图标 + 色点（`--color-trash-*` 由主题令牌经 `color-mix` 派生）、单条恢复「已恢复：xxx（1 项）」notice、全部恢复改为页面内确认弹层。未改表结构，仅清理便签占位存量数据。
- Stage 3.0 实现：软删列与迁移在 `src/lib/db.ts`（`migrateSoftDeleteColumns`）；回收站读写与级联恢复在 `src/lib/trash/repository.ts`（级联删除用同一时间戳，恢复文档按时间戳成批恢复；清空回收站物理删除记录、依赖数据与 `data/files/<id>`）；接口 `src/app/api/trash/`、`src/app/api/documents/[id]`（GET 计数 / DELETE 两种模式）；页面 `/trash` 与 `src/components/delete-document-button.tsx`、`src/components/tag-controls.tsx`。标签常量和读写分别在 `src/lib/tags/constants.ts`、`repository.ts`，接口 `/api/tags`（GET 支持 `ids` 批量）。复习仓库/概览/搜索/刷题/备份统一通过 SQL 过滤「本项已删或来源文档已删」，`review_state` 不删除，恢复后自动重新生效。
- Stage 3.1 实现：AI 标签建议在 `src/lib/tags/ai.ts` + `POST /api/tags/suggest`（用户显式触发、限流 20 次/分钟、单次 ≤20 条，只发送标题/题干与 200 字摘要，只返回建议不写库；前端 `src/components/ai-tag-button.tsx` 预览勾选后与已有标签合并写入）；回收站页支持关键词搜索、分组全选/多选批量恢复；闪卡页支持多选批量删除；概览的标签分布与掌握度在 `src/lib/tags/stats.ts`（已掌握 = reps ≥ 2 且 interval ≥ 7 天）。
- Stage 3.2 实现：`/api/tags/suggest` 支持 `flashcard`（正/背面各取摘要，仅有效闪卡），弹层显示单次 20 条上限与「重试未返回项」；回收站支持类型筛选与删除时间排序（客户端）；知识库/题库/闪卡页支持 URL `tag` 参数初始化筛选（`parseTagsParam`），概览标签分布的数量链接到对应页面。
- Stage 3.3 实现：错题本接入 `?tag=` 初始筛选与 AI 建议标签；`AiTagButton` 用 sessionStorage 按「类型 + 批量 ID」保存建议草稿（刷新重开不重复调用模型，可「重新生成」）；`purgeTrashItems` + `POST /api/trash/purge {confirm:"purge",items:[...]}` 支持彻底删除选中（仅允许已删记录，逐条物理删除并清磁盘文件，前端二次点击确认）；概览标签跳转进入的页面显示「返回概览 / 清除标签筛选」提示条。
- Stage 4.0 实现：`maps`（document_id UNIQUE）、`map_nodes`（章/节/小节三段树，含 `deleted_at` 软删）、`map_node_bindings`（本轮仅建表）在 `src/lib/db.ts`；目录识别在 `src/lib/map/catalog.ts`（行级匹配章节标题，识别不到由用户填写学科）；建图 AI 在 `src/lib/map/ai.ts` + `POST /api/map/generate`（两步 detect/plan，有目录时根节点必须落在已识别章节内，超范围章节被丢弃，匹配不到时回退为「仅章」路线）；节点 CRUD/重排/软删在 `src/lib/map/repository.ts` + `src/app/api/map/[id]/nodes`；`/map` 页面横版章节列 + 纵向节/小节、难度徽标、下一步提示、资料之外区、HTML5 拖拽排序。地图节点软删进回收站类型 `map_node`（删除连同后代同一时间戳，恢复时连带恢复；彻底删除物理删除）。
- Stage 4.1 实现：设置页新增「联网检索」（`settings.search_enabled` / `search_api_key`，Key 加密、只回掩码）；检索客户端 `src/lib/search/client.ts` 直调 Tavily（`TAVILY_SEARCH_ENDPOINT` 仅供本地验收覆盖），query 只含科目/章节标题；规划页可选勾选 `useSearch`（默认关，未配置时置灰），失败降级为仅模型知识并在页面提示；`node_resources` 表 + `POST/DELETE /api/map/[id]/resources` 按章/节/小节分批搜索、保存标题/URL/来源并支持删除；节点可绑定 `document_id/location`（`PATCH /api/map/[id]/nodes` 校验 location 属于该文档），标题点击跳转 `/documents/[id]?focus=...`。
- Stage 4.2 实现：进度口径在 `src/lib/map/progress.ts` —— 阅读按「节点及后代 location 页码区间 vs `learnbase.reader.page.<docId>`」计算（无记录为 0，仅分页阅读器写入）；复习按绑定闪卡/题目掌握度均值（`interval/(interval+7) × (1 - min(lapses,5)/5)`）；习题按绑定题目的 attempts 正确率（无作答为 —）；总体取可得维度均值，章/节聚合整棵子树。AI 按章绑定在 `src/lib/map/bindings.ts` + `POST /api/map/[id]/bindings/suggest`（单次仅一章、只返回草稿）与 `POST /api/map/[id]/bindings`（确认写入，限本章小节）；前端 `map-workspace.tsx` 展示迷你进度条、绑定徽标/预览弹层；「下一步」按章寻找第一个未完成且总体 <100% 的节/小节，跳过 done_by_user。
- Stage 4.3 决策：地图视觉重构为 Turing Complete 式——章区块用横贯全宽虚线分隔（虚线旁标章号+章名），章内小节沿垂直轨道排列（轨道可并行、各自独立推进），资料根节点（资料名+科目）置顶，节点间用 SVG 正交折线连接（禁止力导向/自动布线）；节点卡高约 64px（序号+标题+难度徽标+完成状态），锁定灰红带锁图标、完成绿勾/主题色、进行中高亮描边；统计与编辑删除收进点开节点的聚焦面板（阅读/复习/习题任务+绑定资料+跳原文+编辑删除），地图上不常驻；解锁=章内按序（上一小节 done_by_user 勾选后解锁，章首默认解锁，章间互不锁），锁只引导不拦截（点锁节点弹确认框「前置小节 XX 还没完成，仍要进入？」后可进）；「自由模式」开关存 localStorage（隐藏全部锁）；「下一步学什么」= 每条轨道最上面的未完成且已解锁节点，地图与概览共用同一函数。
- Stage 4.3 实现：解锁/下一步口径抽到 `src/lib/map/next-step.ts`（`buildZones` 以「节」为轨道、`computeLocks` 章内按序、`nextStepForMap` 取每轨道最上未完成且未解锁节点、`chapterLabel` 输出「第 N 章 · 章名」）；`map-workspace.tsx` 改为分区关卡图（资料根节点置顶、章区块横贯虚线 + 章名按钮、轨道 `w-72` 多列横向滚动、相邻节点间 `TrackConnector` SVG 正交折线、64px 节点卡），地图上不再常驻迷你进度与编辑删除；点击节点（锁定时先 `window.confirm` 确认）打开聚焦面板，聚合三项进度、绑定资料、AI 绑定（章）、外部资源、跳原文、自判完成、上移/下移与编辑/删除；自由模式读写 `localStorage['learnbase.map.freeMode']`；`/overview` 新增「学习地图下一步」区块，服务端用同一 `nextStepForMap(nodes,false)` 计算，保证与地图页一致。
- Stage 4.3 补强：显示模式扩为「正常 / 自由模式 / 冲刺」三档（同一 localStorage 键，`1` = 自由、`2` = 冲刺；冲刺隐藏锁并淡化已完成节点）；轨道连接段任一端绑定原文位置时在折点显示小圆点，圆点可点击跳转来源原文；聚焦面板内联展示「本章 AI 绑定建议」（小节回溯到所属章，确认后原地写入，不再单独弹层），Esc / 「关闭」收起并把焦点还给原节点；新增「只看未完成」筛选（收起已完成节点、空轨道与空章）；节点卡支持方向键导航（上下同轨道、左右相邻轨道同序号，Enter/Space 打开面板）；概览页「学习地图下一步」改为客户端 `map-next-steps.tsx`，默认跟随 localStorage 显示模式，并可在正常/自由/冲刺间切换预览。
- Stage 4.4 决策：`/map` 改为清单首页（列全部未删文档：文档名、建图状态、地图总体进度、主按钮「查看地图 / 去建图」，有图排前）；地图本体迁至 `/map/[id]` 思维导图自由画布——去掉分区虚线与垂直轨道，资料根居左、章为一级分支向右展开、平滑贝塞尔曲线连接、根到叶整洁树自动布局（横向）；画布支持空白拖拽平移、滚轮缩放、「回到中心」，视口状态存 localStorage（键 `learnbase.map.canvas.<mapId>`）；节点可拖拽定位（`map_nodes` 加 `pos_x/pos_y`，NULL=自动布局）+「重排」按钮清空自定义坐标；新增画布备注 `map_notes(id, map_id, node_id NULL, x, y, text)`，空白自由书写或节点附近备注（随节点移动）；显示模式三档、锁引导、下一步函数与概览一致性、聚焦面板、资料之外区全部保留。Stage 4.3 的分区虚线/垂直轨道/方向键导航随画布形态移除。
- Stage 4.4 实现：`/map` 清单页在 `src/app/map/page.tsx` + `map-list.tsx`（全部未删文档、建图状态、章级聚合进度 + 阅读 localStorage 汇总、查看地图/去建图、建图向导迁入清单页）；画布页在 `src/app/map/[id]/page.tsx` + `map-canvas.tsx`；树布局在 `src/lib/map/layout.ts`（根居左、章/节/小节横向展开、父节点落在子节点包络中心、三次贝塞尔边与中点）；画布空白拖拽平移、滚轮以指针为中心缩放、「回到中心」适配，视口存 `learnbase.map.canvas.<mapId>`；节点拖拽写 `map_nodes.pos_x/pos_y`（NULL=自动），`PATCH /api/map/[id]/nodes` 支持 `posX/posY` 与 `{resetPositions:true}`（「重排」二次确认）；新表 `map_notes` + `/api/map/[id]/notes` CRUD（同源校验、软删、挂在已删节点上的备注不展示），空白双击/工具条新建便签，节点备注存相对偏移并随节点移动；资料之外改为画布右下悬浮面板；显示模式三档、锁引导、下一步、聚焦面板、AI 绑定与原文跳转（连线圆点）保留；方向键导航与分区/轨道布局一并移除。
- Stage 4.4 补强：清单页支持资料名搜索、建图状态筛选与「有图优先 / 最近更新 / 名称」排序；画布工具条新增「带动子树」（`localStorage['learnbase.map.dragSubtree']`，拖动时整棵子树跟随）与「框选」（拉框多选、组内拖动、`positions` 批量落库）；便签删除后 8 秒内可「撤销」（以原内容/位置重建）；节点 DOM/Tab 顺序按树深度优先，Enter/Space 打开聚焦面板；`PATCH nodes` 增加 `positions` 批量坐标写入（整批校验归属同一地图）。
- Stage 4.4 补强（二）：便签撤销改为 `PATCH /api/map/[id]/notes { restore: true }` 复用原 id 恢复，避免重复软删记录；框选后支持 Delete / 「删除选中」批量软删（`DELETE nodes { nodeIds }`，沿用回收站 `map_node`）；聚焦面板新增「子树重置位置」（`resetSubtreePositions`，只清该节点及后代坐标）；清单页新增按学科分组；画布工具条支持无依赖导出 SVG / PNG（自绘节点、连线、便签，PNG 经 canvas 2x 栅格化）。
- Stage 4.4 补强（三）：`map_notes` 接入回收站（新类型 `map_note`「画布便签」，支持搜索/筛选/恢复/彻底删除）；导出增加「资料之外 / 图例 / 整图或当前视口」选项，并新增打印 / 另存 PDF（隐藏 iframe + `@page landscape`，无新依赖）；框选支持 Shift 追加与「反选」；清单页分组开关与折叠状态存 `localStorage['learnbase.map.list.groups']`。
- Stage 4.5 实现：`globals.css` 新增控件高度（`--spacing-control-sm/md/lg` = 32/36/40px）、字号（`--text-stat` 32px、`--text-section` 16px）、圆角（`--radius-badge` 6px）、颜色（`--color-brand-hover`、`--color-danger-hover`、`--color-success-hover`、`--color-track`）令牌，并提供 `.control-sm/md/lg`、`.app-btn(-primary/-secondary/-danger/-success)`、`.app-link`、`.app-badge` 组件类；`@layer base` 统一可点击元素 `cursor: pointer`、禁用态与全站 `focus-visible` 焦点环。新增 `src/components/badge.tsx`（底色 + 边框 + 6px 圆角，tone 覆盖 neutral/accent/success/warning/danger/brand 与文档格式色）和 `src/components/app-link.tsx`（主题色文字 + hover 下划线淡入，按钮类不覆盖）。`/documents` 表格改 `w-full table-fixed` 消除横向滚动、行尾补底边框、操作列 `whitespace-nowrap`、删除按钮归档 32px；`/overview` 趋势改为手写 SVG 柱状图（`src/app/overview/trend-chart.tsx`，含坐标轴/网格线/数值标签），统计数字 32px/700，卡片内 H2 降为 16px；`/review` 开始/继续按钮与状态徽标统一组件，浏览区卡片 padding 12px 16px，进度轨道改用 `bg-track`；知识库/题库/闪卡/搜索/回收站同步替换链接、徽标、控件高度与分组间距。**补强**：设置页与五个设置表单、错题本、文档详情知识点审核（`knowledge-panel`）、刷题页（`practice-runner`）全部清除 slate/rounded-lg/旧式深色按钮，统一改用 `app-card`、`control-*`、`app-btn-*`、`Badge`、`AppLink`；练习页自评「我答对了」使用新增 `.app-btn-success`。未改业务逻辑、路由、数据结构，未引入新依赖。
- Stage 4.6 实现：`globals.css` 重构为「语义令牌 + `[data-theme]` 覆盖」——默认蓝色（`#2563eb`）、青绿、紫罗兰、暖橙、石墨暗色五套，每套覆盖 brand/accent/canvas/line/track/状态色与 canvas 光晕，石墨另设暗色三级阴影；阴影升级为 `--shadow-card` / `--shadow-popover` / `--shadow-overlay`，canvas 改为冷灰蓝并叠加随主题变化的径向光晕；动效新增 `--duration-fast/normal/slow`、`--ease-standard`、`.app-card-hover`（hover 上移 1px + 浮层阴影）、`.app-btn:active scale(0.98)`、`.app-stagger`（子项 50ms 阶梯入场）、`.app-pop` / `.app-fade`，并以 `prefers-reduced-motion` 关闭非必要动效；字号层级调整为 display 32 / stat 30 / title 18 / section 16 / body 14 / meta 12，统计数字与徽标启用 `tabular-nums`；字体栈优先 HarmonyOS Sans SC / MiSans / PingFang / 微软雅黑，构建环境无字体包时回退系统栈（未引入 next/font 下载）。主题清单与 localStorage 读写在新文件 `src/lib/theme.ts`（键 `learnbase.theme`），切换器 `src/components/theme-switcher.tsx` 挂在设置页「外观主题」；`layout.tsx` 在 `<head>` 内联脚本于首屏前写入 `data-theme` 防 FOUC。弹层统一 `shadow-overlay app-pop`（删除文档、AI 标签、标签编辑、地图各面板），下拉/浮层统一 `shadow-popover app-pop`；概览统计网格与复习页启用阶梯入场。
- Stage 4.7 实现：通道解析在 `src/lib/search/settings.ts`——`resolveDeepSeekSearchConfig()` 识别 DB `provider=deepseek` 或 `.env` Base URL 主机为 deepseek.com 且 Key 非空；`resolveSearchChannel()` 优先级 Tavily（`search_enabled` + Key）→ DeepSeek → 无；`getPublicSearchSettings()` 增加 `channel` / `tavilyConfigured` / `deepseekConfigured`。纯展示常量与文案在 `src/lib/search/channel.ts`。`client.ts` 通道化：Tavily 逻辑不变；DeepSeek 调 `POST {AI Base URL 源}/v1/tools/search`，body `{query(≤128), count, need_content:false}`，Bearer 复用 AI Key，支持 `DEEPSEEK_SEARCH_ENDPOINT` 本地覆盖；两通道统一过滤非法 URL，标题 160 / URL 500 / snippet 240 截断，错误分别用对应 Key 经 `redactSecret`。`/api/settings` 允许「仅 DeepSeek」时开启联网检索；建图向导、地图画布「外部资源」、建图/资源接口提示均显示当前通道（Tavily / DeepSeek / 未配置）；均未配置时勾选与按钮置灰并提示两条配置路径。未改表结构、路由结构与依赖。
- Stage 4.8 实现：`node_resources` 新增 `source('search'|'manual')` 与 `note` 列，`migrateNodeResourceColumns` 自动补列并把旧数据回填为 `search`；`NodeResource` 与 `getLearningMap` 返回 source/note，`addNodeResources` 写入 `source='search'`，新增 `addManualNodeResource`（`INSERT OR IGNORE` 去重并返回新行）。回收站彻底删除 `map_node` 前用递归 CTE 收集节点及全部后代并显式删除 `node_resources`，`purgeTrash` 与 `purgeTrashItems` 均覆盖，杜绝孤儿行。新增 `POST /api/map/[id]/resources/manual`（同源校验、限流、http/https 校验、标题缺省域名、标题 160 / URL 500 / 备注 240 截断、同节点同 URL 返回 409「该资源已存在」）。地图聚焦面板「外部资源」入口常驻，弹层内嵌 `ManualResourceForm`（不受检索通道配置影响），资源条目展示「AI 搜索 / 手动添加」Badge 与备注；「外部资源」AI 搜索按钮仍仅在无任何通道时禁用。未改检索通道逻辑、资源编辑与依赖。
- 数据库：`data/learnbase.db`（gitignore），建表集中在 `src/lib/db.ts`，新表沿用其启动建表方式，旧库自动补建。
- 关键文件：
  - `src/lib/ai/provider.ts` — AI 配置解析（DB → .env 回退）与请求（openai / anthropic / gemini 三种协议），所有 AI 调用必须复用 `requestCompletion`，不得另起实现。
  - `src/lib/ai/settings.ts` / `providers.ts` — 配置读写与 10 个服务商预设。
  - `src/lib/http/guard.ts` — 同源校验，所有写路由入口必须最先调用。
  - `src/lib/parse/` — PDF / DOCX / 文本解析管道（PPTX 于 Stage 1.5 加入；.ppt 旧格式明确报错不支持；Stage 1.9 决策：PPT 预览放弃排版还原，仅按页展示文字，供出题与知识点整理使用）。
  - `src/app/api/documents/`、`src/app/documents/` — 文档列表与详情。
  - `src/lib/exam/` — 考试组卷/判分仓库（`repository.ts`）与组卷、主观题评分 AI（`ai.ts`），页面在 `src/app/exams/`。
  - `scripts/ai-smoke.ts`、`scripts/check-kp.ts` — 验证脚本。
- 已有表：`documents`、`raw_passages`（location 存页码/行号依据）、`settings`、`knowledge_points`（Stage 1：title/content/location/status=draft）、`questions`、`attempts`、`wrong_answers`、`ai_tasks`、`document_assets`、`flashcards`（Stage 2.0：type/source_kind/source_id/front/back/note，`UNIQUE(source_kind, source_id)` 去重）、`item_tags`（Stage 3.0：item_type/item_id/tag，无外键）、`node_resources`（Stage 4.1：node_id/title/url/kind，节点外部资源）、`documents/knowledge_points/questions/flashcards` 于 Stage 3.0 增加 `deleted_at`（NULL 为未删）、`review_state`（Stage 2.1：item_type/item_id + ease/interval_days/reps/lapses/due_at/last_reviewed_at；Stage 2.3 增加 `last_grade_key`）、`review_logs`（Stage 2.11：逐次评分流水，含评分前后状态与 `was_new`）、`exams`（Stage 6.0：考试存档，成绩独立于 attempts/review_state）、`exam_items`（Stage 6.0：整卷题目、作答与判分）、`reader_notes`（Stage 6.1：阅读器页级文字便签 / 划选高亮 / 手写记录，payload 存 JSON，软删进回收站）、`todos`（Stage 6.2：标题 / 备注 / 截止日期 / done / completed_at，硬删除）。`attempts` 于 Stage 2.3 增加 `idempotency_key`，并建 `(question_id, idempotency_key)` 唯一部分索引。
- 复习调度：手写 SM-2 于 `src/lib/review/sm2.ts`；每日队列与统计在 `src/lib/review/repository.ts`；每日上限存 `settings.review_due_limit` / `review_new_limit`（默认各 50）。
- 复习会话：逐卡推送、全局掌握度排序与断点续接在 `src/lib/review/session.ts` + `use-review-session.ts`（无顺序选择控件；恢复时以服务端 `reviewedKeys` 与配额内 `remainingKeys` 剔除已评分、失效或超出配额的项），会话快照与当日忘记计数存 localStorage（键含日期，跨日失效）；只读浏览区在 `src/app/review/review-browse.tsx`（四态：到期/已复习/明天到期/新卡；按题干/来源筛选，每组默认展示 20 项并可加载更多）。
- 文档刷题会话化（Stage 2.11）：`PracticeRunner` 增加 `autoStart` / `defaultOrder` 等参数，文档刷题以 `learnbase:practice:document:<id>` 为会话键，进入即开始、快照记录 `answeredIds`，刷新或退出后跳过已作答题；错题重练沿用同一会话机制并保留顺序选择。
- 闪卡导出：Obsidian Markdown / Anki CSV 生成于 `src/lib/flashcards/export.ts`，JSON 备份在 `src/lib/export/backup.ts`（v3 起含 `review_logs`）；导出接口 `src/app/api/export/` 均做同源校验，JSON 备份不含 API Key / MinerU Token。
- 数据恢复：校验与覆盖导入在 `src/lib/export/restore.ts`，接口 `src/app/api/import/backup/route.ts`，设置页表单 `src/components/backup-restore-form.tsx`；覆盖模式只覆盖学习数据、保留本机密钥配置，并在写入前自动生成 `data/backups/pre-restore-*.json` 快照（自动仅保留最近 10 份，接口 `/api/import/snapshots` 可手动清理）；合并模式复用同名同大小资料，并按 `document + title + location`（知识点）、`document + type + stem + location`（习题）补充缺失内容，记忆闪卡按 `front/back/note` 去重，所有外键重映射后写入同一事务；预览返回逐资料的新增/复用/跳过计划。
- 错题重练：入口 `/wrong-answers/practice`，复用 `PracticeRunner` 的会话模式（`sessionKey` + localStorage 快照）；只取已发布状态的错题。
- 错题自动移出：自最近一次答错起连续答对 `WRONG_AUTO_REMOVE_STREAK`（3）次，只删除 `wrong_answers`，保留 `review_state`（Stage 2.3 起）；常量在 `src/lib/practice/constants.ts`，完成历史在 `src/lib/practice/history.ts`（localStorage，最多 5 条）。
- 学习概览：`/overview` 的聚合查询在 `src/lib/overview/repository.ts`，复用 `getReviewToday` 的统计与到期数据，不引入图表库；评分区块支持 7/30 天切换，展示最近 N 天评分分布（忘记/模糊/记得/简单）与保持率（grade ≥ 3 占比）；`/api/export/review-logs` 可导出评分流水 CSV（含 BOM，支持 `days=7|30` 与 `documentId` 过滤，概览页提供资料下拉）。
- FSRS 评估（Stage 2.10 / 2.11）：仍暂不迁移。Stage 2.11 已新增 `review_logs` 逐次评分流水，满足参数优化所需的数据基础；后续若迁移，先引入 FSRS 实现（需评估依赖许可）并与 SM-2 并行对比保持率与每日工作量后再切换。SM-2 仍为唯一调度实现。

## 4. 安全红线（每轮必须遵守）
- API Key 明文只存本机 SQLite 与 `.env`；任何 API 响应、日志、错误信息只允许出现掩码（如 `sk-***abcd`），文本回显前必须过 `redactSecret`。
- Key 与用户文档内容只允许发往用户在 `/settings` 配置的 Base URL；不接任何遥测；服务端日志不记录请求体。
- 用户文档出站通道仅限三条：① 用户配置的模型服务商；② MinerU 云端解析（须用户在设置页显式开启并填写 Token，上传前 UI 明确提示文件将上传至 MinerU）；③ 联网检索 API（Stage 4.1，设置页默认关、Key 掩码；**仅允许发送科目名/章节标题等派生文本，禁止发送资料原文**）。所有 Key 同等保密：掩码返回、回显前 redact、不入日志。
- 所有写路由必须经 `src/lib/http/guard.ts` 同源校验，不得绕过或削弱；错误响应沿用 `{ ok: false, error }` + `no-store`。
- 连通性/测试请求固定发送合成文本 `ping`；知识点抽取、知识闪卡生成、记忆闪卡 AI 代写、认知标签建议（Stage 3.1 起）、学习地图建图（Stage 4.0 起）、地图绑定建议（Stage 4.2 起）、考试 AI 组卷（Stage 6.0 起，只发送题型与题干等派生文本）、考试主观题 AI 评分（Stage 6.0 起，只发送题干、参考答案与考生作答）、答错后 AI 详细讲解（Stage 6.4 起，只发送题干、选项、用户答案、正确答案、题目解析与关联知识点/原文段落，按题缓存且未配置模型时明确报错）是仅有的可发送用户文档/输入内容的通道，且必须由用户在页面上显式触发。标签建议只发送标题/题干与 200 字摘要，需在弹层预览确认后才写库；建图只发送目录/章节标题与最多 6000 字原文摘录；绑定建议只发送章节标题与知识点标题/题目题干/闪卡正背面摘要，且单次仅一章。联网检索（Stage 4.1）只发送科目名/章节标题等派生文本，禁止发送资料原文；检索失败必须降级而不阻塞建图。错题闪卡本地拼装，不调用 AI。
- `.gitignore` 覆盖 `.env*`（`!.env.example`）与 `data/`；任何验收里 `git status` 不得出现这两者下的文件。
- 示例/种子数据一律为合成内容并注释声明。
- 已知遗留（不主动修）：出站 DNS 校验 TOCTOU（单机场景接受）；Key 明文存储；限流为进程内内存；私网段放行以兼容本地模型服务。

## 5. 汇报格式（每轮结束按此顺序）
1. 改动/新建文件清单；
2. 验收标准逐条的真实命令与输出（禁止虚构）；
3. 已知问题与上一轮遗留项的状态；
4. 下一阶段建议 ≤ 5 条；
完成后停止，不进入下一阶段功能。

## 6. 工作纪律
1. 施工开始前必须保证工作区干净：先执行 `git status`，上一轮改动若未 commit，必须先 commit 再动工；不得带着未提交改动开始新一轮开发。
2. 上一轮报告中列为「下一阶段建议」且用户已确认的项，本轮不得跳过；确需放弃时，先向用户说明理由并取得同意。
3. 做好代码管理：每完成一个阶段或一组相关改动后及时 commit；提交前检查 `git status` 与 `git diff --stat`，确认不包含 `.env`、`data/`、临时测试脚本或测试数据；提交信息注明阶段与改动范围，不把无关改动混入同一提交。
