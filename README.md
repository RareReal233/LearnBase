# LearnBase

LearnBase 是一个**本地运行**的学习工作台：把 PDF / PPT / DOCX / Markdown / 文本等零散资料，
逐步转化为「带原文位置依据的知识点 → 习题 → 刷题 → 错题 → 闪卡 → 间隔复习」的学习闭环。

当前已完成 P0 主线（资料导入 → 知识点 → 习题 → 刷题/错题 → 闪卡 → 间隔复习）：

> 导入资料 → 解析与阅读原文 → AI 抽取知识点 → 生成与审核习题 → 刷题与错题本 → 闪卡 → SM-2 间隔复习

## 项目文档

- [文档中心与编写规范](docs/README.md)
- [2026-11-29 项目交接（在新对话继续开发先读）](docs/handover/2026-11-29-项目交接.md)
- [2026-11-25 工作日报（补记于 11-26 00:44，00:45 更新）](docs/reports/2026-11-25.md)
- [2026-11-26 工作日报（含 22:59 补充）](docs/reports/2026-11-26.md)

## 技术栈

- Next.js 15（App Router）+ TypeScript 5
- Tailwind CSS 4
- better-sqlite3（本地 SQLite）
- 解析：`pdf-parse`（PDF，按页记录页码）、`mammoth`（DOCX）、内置按行解析（Markdown / TXT）
- Node.js ≥ 20

## 启动步骤

```bash
npm install
cp .env.example .env   # Windows: copy .env.example .env
npm run dev
```

打开 <http://localhost:3000>，会自动重定向到 <http://localhost:3000/documents>。

- 数据库文件：`data/learnbase.db`，首次访问时自动创建（含 `documents` 与 `raw_passages` 两张表），
  该目录已加入 `.gitignore`，不会进入版本库。
- 页面（左侧固定侧边栏导航）：
  - `/overview`：学习概览（今日复习、内容资产、未来 7 天到期预测）
  - `/documents`：上传入口 + 文档列表
  - `/documents/[id]`：文档详情（PDF/PPT 按页阅读、原件对照、跳转知识库/题库）
  - `/search`：全库搜索（原文 / 知识点 / 题目；搜索历史胶囊、按资料分组分批展开）
  - `/questions`：题库（默认「习题」tab，并列切换「刷题」；全部/已收藏筛选、统一生成表单、文档/题型筛选、分组折叠与审核）
  - `/wrong-answers`：错题本（固定按资料分组、题型二级标签、组内排序、收藏、移出错题本）
  - `/review`：复习（今日到期闪卡与题目、翻面/作答、四档评分、SM-2 调度与到期/新卡分项上限）
  - `/knowledge`：全库知识点（顶部统一抽取表单、按资料分组、分组重命名/折叠、关键词搜索与审核发布）
  - `/flashcards`：闪卡（知识 / 错题 / 记忆三类，按资料分组折叠，支持编辑、删除、手写与 AI 代写）
  - `/quiz`：旧路由，重定向到 `/questions?tab=quiz`
  - `/settings`：模型服务商与 API 配置（替代手工编辑 `.env`）

## 支持的导入类型

| 类型 | 扩展名 | 解析方式 | 位置依据 |
| --- | --- | --- | --- |
| PDF | `.pdf` | `pdf-parse` 按页提取文本；无文本层（扫描版）降级为「仅原文」 | `第 N 页` |
| Markdown | `.md` / `.markdown` | 按段落聚合，保留行号 | `第 X-Y 行` |
| 纯文本 | `.txt` | 按段落聚合，保留行号 | `第 X-Y 行` |
| Word | `.docx` | `mammoth` 抽取纯文本 | `段落 N` |
| PPTX | `.pptx` | `jszip` 读取 OpenXML：每页文本 + 页内图片 | `slide N` |
| 旧版 PPT | `.ppt` | 不支持，返回明确错误提示 | — |

单文件上限 20MB。解析在内存完成后才写库，解析失败不会产生残缺的文档记录。
导入时原文件会保存到 `data/files/<id><ext>`（PPTX 页内图片在 `data/files/<id>/slides/slide-N/`），
扫描版 PDF 不报错，`documents.status` 记为 `original_only`、段落数为 0。

## 原文阅读

`/documents/[id]` 顶部新增「原文」区：

- PDF：浏览器内嵌渲染原文件（扫描版同样可翻页查看）；
- MinerU 解析后的 PDF：按页阅读，一次只显示一页文字与插图（页内按原文顺序，插图宽度自适应容器）；顶部与正文末尾可翻页，页码框可跳页，阅读进度按文档记入 localStorage；「查看原件」会同步定位到当前页；
- PPTX：按 `slide N` 分页阅读，与 PDF 共用翻页、页码跳转与 localStorage 进度；「查看原件」使用 pptx-wasm 在浏览器本地渲染当前 slide 的原始版式（文件不上传，失败时降级提示，不影响解析件）；
- DOCX：`mammoth` 转 HTML 预览；
- MD / TXT：直接展示原文文本。
- 正文中的 `$$...$$` 块级公式与 `$...$` 行内公式使用 KaTeX 渲染，知识点与习题同样生效；非法 LaTeX 会降级显示原文，不影响页面。

原文件与图片经 `GET /api/documents/[id]/file`（同源校验）提供，资源路径限制在该文档目录内。

原文阅读进一步增强：

- 非按页文档按 `ordinal` 顺序展示全部原文段落，每段带 `#passage-<ordinal>` 锚点（按页 PDF 只渲染当前页）；
- 原文搜索框即时过滤并高亮关键词，点击搜索结果平滑滚动到对应段落并短暂高亮；
- 原文区右上角「切换文档」可按文件名/格式筛选并跳转到其他文档，各文档阅读进度互不串扰；
- 知识点与习题的位置徽标可点击，跳转 `/documents/[id]?focus=slide-N`（或 `page-N` / `line-N` / `para-N`）回原文定位；
- 全库搜索见 `/search`：搜索历史存 localStorage（去重、上限 20 条、最近优先），结果按资料分组，每组默认 3 条并可逐组展开；原文结果通过 `?focus=passage-<ordinal>` 跳回对应段落并短暂高亮；
- PPTX 解析件仅展示每页文字；原排版由 pptx-wasm 在「查看原件」中渲染，`document_assets` 中的图片与 bbox 保留在库中但不再用于解析件版面。

## 云端解析（MinerU，扫描版 PDF）

扫描版 PDF 没有文本层，导入后 `documents.status` 为 `original_only`。可在 `/settings` 开启
「云端解析（MinerU）」并填写 Token，然后在文档详情页点击「云端解析」：

1. 本地文件经 `POST https://mineru.net/api/v4/file-urls/batch` 申请上传链接，再 `PUT` 直传
   （按官方要求不带 `Content-Type`），上传完成后 MinerU 自动提交解析任务；
2. 前端每 5 秒轮询任务状态，显示「第 x/y 页」，失败时展示 `err_msg`；
3. 任务完成后下载结果 zip，解出 `*_content_list.json`、`*_middle.json`（layout）与 `images/`；
   - 文本按 `page_idx` 合并，`raw_passages.location` 记为 `page N`；
   - 插图按 layout 的 `bbox` 排序后写入 `document_assets`，详情页按页插入阅读流（宽度自适应，不再按坐标绝对定位）；
   - 解析页数与原 PDF 页数不一致时整批放弃，不写库；
4. 落库成功后 `documents.status` 由 `original_only` 改为 `parsed`，可继续阅读、搜索与抽取知识点。

限制与说明：

- 仅支持扫描版 PDF；DOCX / PPTX 不走 MinerU。MinerU 限制单文件 ≤200MB、≤600 页，超限时按钮置灰并说明原因。
- 需在设置页显式开启并填写 Token；未开启或未填 Token 时按钮置灰。开启后扫描版 PDF 会上传至 MinerU 云端，
  解析期间文件会离开本机（页面上有明确提示）。
- Token 与 API Key 同等保密：AES-256-GCM 加密落库，接口只返回掩码，错误信息与日志不回显完整 Token。
- 批量任务查询端点为按官方「批量小节」整理的假设：`GET /api/v4/extract-results/batch/{batch_id}`（取 `extract_result[0]`）。
- 本阶段不做批量多文档解析、callback 回调（使用轮询），也不支持 docx / html / latex 结果导出。

## 模型配置（/settings）

打开 <http://localhost:3000/settings>，选择服务商、填写 Base URL / 模型名 / API Key 后保存，
再点「测试连接」验证连通性（发送固定合成文本 `ping`，`max_tokens ≤ 16`）。

预设服务商与默认模型：

| 服务商 | Base URL | 默认模型 | 协议 |
| --- | --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` | OpenAI 兼容 |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` | OpenAI 兼容 |
| Moonshot（Kimi） | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` | OpenAI 兼容 |
| 通义千问（DashScope） | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` | OpenAI 兼容 |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-flash` | OpenAI 兼容 |
| OpenRouter | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini` | OpenAI 兼容 |
| Anthropic Claude | `https://api.anthropic.com/v1` | `claude-3-5-haiku-latest` | 原生 `/messages` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | `gemini-2.0-flash` | 原生 `generateContent` |
| Ollama（本地） | `http://localhost:11434/v1` | `qwen2.5:7b` | OpenAI 兼容，Key 可留空 |
| 自定义 | 任意 OpenAI 兼容地址 | 自填 | OpenAI 兼容 |

- 配置读取顺序：**SQLite（`settings` 表）→ `.env` → 报错**；界面保存的配置优先生效。
- Key 存储位置：本机 `data/learnbase.db` 的 `settings` 表，使用 **AES-256-GCM** 加密后写入；加密密钥在 `data/.secret-key`（同为 gitignore）。旧版明文 Key 会在首次读取时自动迁移为密文。`.env` 作为无 DB 配置时的回退（明文，由你自行管理）。
- 接口与页面只返回掩码（如 `sk-***abcd`），任何错误信息与日志都不包含完整 Key。
- 设置页「复习计划」可配置到期卡与新卡每日上限（`settings.review_due_limit` / `review_new_limit`，默认各 50，范围 1–500；旧 `review_daily_limit` 仅作回退）。
- 设置页「联网检索」保存 Tavily 搜索 Key（`settings.search_enabled` / `search_api_key`，默认关闭，Key 加密且只返回掩码）；检索 query 只包含科目名与章节标题等派生文本，不发送资料原文。
- API 路由校验同源来源，拒绝跨站与 DNS rebinding 请求：Host 仅限 `localhost` / `127.0.0.1` / `[::1]`，且 `Origin` 与 Host 不一致时返回 403。
- 出站地址拦截：拒绝云元数据与链路本地地址（如 `169.254.169.254`、`fe80::/10`、`fd00:ec2::254`），并对域名做 DNS 解析后复核，防止 SSRF；回环与私网地址保留放行，供 Ollama / 局域网模型服务使用。
- 「测试连接」接口有进程内限流（10 次/分钟），超限返回 429；重启服务后计数清零。
- Base URL 使用 `http://`（如本地 Ollama）时页面会显示明文传输警告，但允许继续测试。
- 知识点抽取与闪卡生成会把用户文档内容发送至用户配置的模型服务商（仅在页面显式点击对应按钮时触发）。

Ollama 本地示例：

1. 本机启动 Ollama 并拉取模型，例如 `ollama pull qwen2.5:7b`；
2. 在 `/settings` 选择「Ollama（本地）」，Base URL 保持 `http://localhost:11434/v1`，Key 留空；
3. 点击「保存配置」→「测试连接」，成功时返回延迟毫秒数与模型回复摘要。

### .env 回退

无数据库配置时，可继续用 `.env`（不进入版本库）：

| 变量 | 说明 |
| --- | --- |
| `AI_BASE_URL` | 接口基地址，例如 `https://api.openai.com/v1` |
| `AI_MODEL` | 模型名，例如 `gpt-4o-mini` |
| `AI_API_KEY` | API Key |

`.env` 回退固定按 OpenAI 兼容协议调用。

连通性冒烟（与页面测试使用同一套配置解析逻辑）：

```bash
npx tsx scripts/ai-smoke.ts
# 或
npm run ai:smoke
```

- 成功：打印配置来源、模型名与模型回复，退出码 `0`
- 未配置或调用失败：打印明确错误，退出码非 `0`

> 除测试/冒烟固定使用的合成文本外，LearnBase 不会把用户导入的资料发送到任何外部服务；知识点抽取、知识闪卡生成与记忆闪卡 AI 代写是例外，且必须由用户在页面上显式点击触发。

## 知识点与习题

知识点与习题已从详情页拆出为独立导航页：

1. **知识点**：在 `/knowledge` 顶部点击「AI 抽取知识点」，在下拉框选择文档后发起抽取；进度与结果在对应分组内展示。分组可重命名（仅改显示名，原文件名不变）与折叠；`draft` 知识点可编辑、发布或退回、删除，只有 `published` 会进入习题生成。编辑已发布知识点会自动退回 `draft`，需重新发布后才可继续用于出题。
2. **习题生成**：在 `/questions` 顶部点击「AI 生成习题」，选择文档后按已发布知识点分批（每批 ≤10 条）调用模型，支持单选、多选、判断、填空、简答、计算六种题型；题型筛选选项由常量与库中实际题型合并生成。
3. **习题审核**：在 `/questions` 按文档/题型筛选，生成结果为 `draft`，可发布或退回、删除，并可进入该文档答题；详情页只保留跳转到知识库/题库的入口。
4. **落库校验**：`kpIndex` 越界、题干为空/过长、选择题选项或答案不合法、重复题目会被跳过，不写库。
5. 生成/抽取均复用同源校验、出站地址拦截、60s 单批超时与进程内限流（各 60 次/分钟）。
6. **知识闪卡**：每个知识点旁可「生成闪卡」，AI 按 `{front, back, note}` 生成正面/背面；顶部「全部生成闪卡」只遍历尚未生成的知识点并显示 `x/y` 进度，已有关联卡的自动跳过，重复触发幂等。

## 刷题与错题本

- `/questions?tab=quiz`：刷题聚合（原 `/quiz`，旧地址自动重定向），展示每份文档的题目数、已答/待刷与正确率。
- `/documents/[id]/practice`：只取已发布习题，逐题作答并即时反馈；单选/多选/判断/填空自动判分，简答/计算需对照参考答案自评。进入即开始，进度按文档写入 localStorage（`answeredIds`），刷新或退出后从断点继续且不会重复计已作答题。
- 每次作答写入 `attempts`；答错时同步累加 `wrong_answers`（同一题累加错误次数，不产生重复行）。
- `/wrong-answers`：错题本列表，展示题干、选项、你的答案、正确答案、解析、错误次数、最近答错时间与原文位置。
- 错题本固定按资料分组（复用 `documents.group_alias`）并支持折叠；题型为二级横排标签（全部/单选/多选/判断/填空/问答/计算，动态补充库中实际题型），可与组内「最近错的 / 错得最多」排序叠加。
- 错题本顶部有「错题 / 已收藏」并列标签；已收藏栏只显示收藏且在错题本中的题。题库「习题」tab 有「全部 / 已收藏」筛选，已收藏视图包含所有收藏题（含不在错题本中的题）。
- 收藏是题目属性（`questions.favorited`），题库与错题本共享同一状态；「移出错题本」只删除 `wrong_answers` 行，题目本身保留，之后答错会自动重新收录。
- **错题重练**：从 `/wrong-answers` 或题库「刷题」tab 进入 `/wrong-answers/practice`，只练错题本中的题；支持「随机顺序 / 按错题顺序」，进度写入 localStorage，可退出或刷新后继续，已作答题不会重复。页面显示最近 5 次完成记录（时间、题数、答对、正确率）。
- **自动移出**：同一道题自最近一次答错起连续答对 3 次，会自动移出错题本（只删错题标记，保留复习调度与作答历史），作答结果区会提示。
- 错题本移出校验：`npx tsx scripts/check-wrong.ts`（临时合成数据验证计数减少、题目仍在且可刷）。
- 知识点列表支持全选、批量发布、批量退回、批量删除；习题在 `/questions` 逐条发布/退回/删除。
- 抽取/生成任务进度写入 `ai_tasks`，页面刷新或中断后可从上次批次继续。

## 闪卡

`/flashcards` 汇总三类闪卡，三个 tab 可切换，列表复用知识库的分组折叠（按资料分组，记忆闪卡单独成组）：

- **知识闪卡**：在 `/knowledge` 每个知识点旁点击「生成闪卡」，AI 生成正面/背面并落库，按钮变为「已生成闪卡」；顶部「全部生成闪卡」批量处理未生成项并显示 `x/y`。同一知识点只保留一张卡。
- **错题闪卡**：在 `/wrong-answers` 每张错题卡旁点击「生成闪卡」，正面为题干、背面为正确答案、解析写入「解析/备注」（本地拼装，不调用 AI）；生成后按钮置为「已生成闪卡」。
- **记忆闪卡**：在 `/flashcards` 记忆 tab 手写正面/背面/解析备注保存；也可用「AI 代写」输入主题与要点生成草稿，预览可编辑后再保存，丢弃则不落库。
- 每张卡可编辑正面/背面/解析备注与删除；删除知识/错题闪卡后，对应页面按钮恢复为可生成态。
- 闪卡字段为 `front / back / note`；`note` 承载解析或补充说明，导出 Obsidian 时作为第三段。
- 去重由 `flashcards` 表的 `UNIQUE(source_kind, source_id)` 保证；记忆闪卡 `source_id` 为 `NULL`，允许重复创建。
- 写接口均经同源校验；AI 错误信息统一 redact。复习调度与到期队列见下一节。

## 删除与回收站 / 认知标签

- 删除一律软删：`documents / knowledge_points / questions / flashcards` 增加 `deleted_at`（NULL 为未删），旧库启动时自动补列；所有列表、详情、搜索、统计、导出与备份查询排除已删项（含来源文档已删除的内容）。
- 文档删除入口在资料库列表行与文档详情页；确认框先读取关联计数（知识点 / 习题 / 闪卡），可选「仅删除文档」（关联内容保留，知识库/题库/闪卡标注「文档已删除」，复习调度暂停）或「一并删除关联内容」（同一时间戳级联软删，恢复文档时成批恢复）。
- `/trash` 回收站（侧栏设置旁）按文档 / 知识点 / 题目 / 闪卡 / 学习地图节点 / 画布便签分组，显示名称与删除时间；支持单张恢复、按类型整批恢复与清空回收站。清空需二次确认，确认后物理删除记录、依赖数据（作答/错题/复习状态/评分日志/标签）以及 `data/files/<id>` 原文件与 slides 资产；恢复后复习调度自动重新生效。
- 认知标签：`item_tags(item_type, item_id, tag)` 绑定知识点 / 题目 / 闪卡，标签为「记忆 / 理解 / 应用」。卡面显示标签 chips，点击打开多选弹层即时保存；知识库、题库、错题本、闪卡页顶部提供标签筛选，多选为 AND（同时含所有选中标签），可与文档 / 题型 / 收藏筛选叠加。
- **AI 标签建议**：知识库 / 题库 / 错题本 / 闪卡页顶部「AI 建议标签」对当前筛选结果中未打标签的条目生成建议（显式触发；只发送标题/题干或正背面摘要与 200 字截断）；单次最多 20 条并在弹层提示总数，未返回的条目可「重试未返回项」；建议按「类型 + 批量 ID」存入 sessionStorage，刷新后重新打开可直接恢复（也可「重新生成」）；预览勾选后与已有标签合并，不覆盖手工标签。
- **回收站搜索与批量操作**：回收站支持按名称/来源搜索、类型筛选（全部/文档/知识点/题目/闪卡/学习地图节点/画布便签）、删除时间排序、分组全选、「恢复选中」批量恢复与「彻底删除选中」（二次确认后物理删除记录与磁盘文件）；闪卡页支持多选批量删除。
- **标签分布统计**：`/overview` 新增「认知标签分布」，按标签统计知识点/题目/闪卡数量、已掌握（reps ≥ 2 且间隔 ≥ 7 天）与今日到期；点击数量可跳转到对应页面并自动应用该标签筛选（`?tag=`），目标页顶部提供「返回概览 / 清除标签筛选」提示。
- 接口：`GET /api/trash`、`POST /api/trash/restore`、`POST /api/trash/purge`（清空需 `confirm: "purge"`）、`GET/PUT /api/tags`、`POST /api/tags/suggest`（AI 建议，限流 20 次/分钟）、`GET/DELETE /api/documents/[id]`，均经同源校验。

## 导出与备份

- **Obsidian**：`/flashcards` 顶部「导出 Obsidian」生成 `#flashcards` 标签 + `> [!tip] 闪卡 N` callout 的 Markdown，正面、`==答案：…==`、解析三段式，可直接放入 Obsidian Vault（兼容 obsidian-spaced-repetition 插件）。
- **Anki**：`/flashcards` 顶部「导出 Anki CSV」生成 UTF-8 BOM 的 `Front,Back,Tags` CSV，可直接用 Anki「基础」笔记类型导入；有解析时追加在 Back 末尾。
- **JSON 备份**：`/settings` 的「数据导出」可下载全量 JSON（文档元数据、原文、知识点、习题、闪卡、错题、复习状态、复习日志与安全配置项）；不包含 API Key、MinerU Token 与原文件二进制。
- **数据恢复**：`/settings` 的「数据恢复」支持两种模式，选择 JSON 后先校验并预览「备份内容 / 当前数据」计数与警告。
  - **覆盖恢复**：清空当前学习数据后按备份重建；恢复前自动写入 `data/backups/pre-restore-*.json` 快照（自动仅保留最近 10 份，可在设置页手动清理）。只替换学习数据，保留本机 API Key 与 MinerU Token。
  - **合并追加**：复用同名同大小资料，并按「资料 + 标题 + 位置」（知识点）、「资料 + 题型 + 题干 + 位置」（习题）补充缺失内容；记忆闪卡按 `front/back/note` 去重。预览会列出每份资料是新增、复用还是跳过，并给出知识点/习题/闪卡新增数。
  - 原文件二进制需自行保留在 `data/files/`；备份不含密钥。
- **评分日志 CSV**：`/overview` 评分区块的「导出 CSV」调用 `/api/export/review-logs`，导出逐次评分流水（UTF-8 BOM，含评分前后状态与来源摘要）；支持按当前 7/30 天范围与资料下拉过滤。
- 导出接口均经同源校验，只在本机使用。

## 复习调度（SM-2 基线）

`/review` 集中处理今天到期的闪卡与题目，页面自上而下为：统计条 →「开始复习」→「今日待复习」只读浏览区。

- **会话模式**：点「开始复习」后一次只推送一张；无顺序选择控件，全局按掌握度低优先排序（`lapses` 多 → `ease` 低 → `interval_days` 短 → 固定队列顺序），新卡（`reps=0`）全部排在到期卡之后并按创建时间升序。会话队列是今日到期项的快照，评分落库成功后立即推进调度并推送下一张。
- **断点续接**：会话队列与当前位置存 localStorage（键含日期，跨日自动失效）；中途退出或关闭页面后再次点「开始复习」从断点继续，已评分项不会重复推送。恢复时会以服务端配额内队列剔除已评分、失效或超出配额的项。
- **今日总结**：全部完成后显示今日已复习 N 卡 / M 题、忘记次数与明日预计 K 张/题卡。
- **今日待复习（只读）**：按「题目 / 闪卡」两组展示今日到期与今日已评分的项，分组默认收起、可逐组展开；支持按题干或来源筛选，每组默认展示 20 项并可「显示更多」。每张卡显示摘要与四态标签：`到期`（今日未评分且已有掌握度）、`新卡`（今日未评分且 `reps=0`）、`已复习`（今日已评分且新到期日晚于明天）、`明天到期`（今日已评分且新到期日为明天）。会话评分后标签即时更新，浏览区不提供作答入口，但可点「查看原文」跳回来源文档（按位置定位）。
- **今日队列**：`due_at` 早于明天 00:00 的项进入队列；闪卡先显示正面、点击「翻面看答案」后显示背面与备注；错题先显示题干，可先写下自己的作答再「对照答案」，随后显示正确答案与解析。
- **四档评分**：忘记 = 2（reps 重置、lapses +1，次日重来）、模糊 = 3、记得 = 4、简单 = 5。`ease` 按 SM-2 公式更新（下限 1.3）；成功复习的间隔依次为 1 天、6 天，之后按 `interval × ease` 推进。错题连续两次成功（reps ≥ 2）时间隔至少 7 天，达到掌握阈值后不再进入错题复习队列。
- **进度统计**：顶部固定展示「今日已复习 N 卡/题 · 还剩 M 卡/题需要复习」、「今日队列：N 张到期 · M 张新卡」与「明日预计复习 K 张/题卡」，题目与闪卡分开计数（错题为题目子集），并配有进度条。
- **每日上限**：设置页「复习计划」将上限拆为「到期卡 / 新卡」两项（默认各 50，范围 1–500，配置键 `review_due_limit` / `review_new_limit`）；今日已复习按评分流水 `was_new` 分项计数，任一类配额用尽后只暂停该类别，另一类别继续出题并提示。
- **评分流水**：每次评分在同一事务写入 `review_logs`（评分前后 ease/interval/reps/lapses、`grade`、`was_new`、`reviewed_at`），为后续 FSRS 参数评估与分项配额统计提供数据；幂等重放不重复写日志。该表随 JSON 备份导出/恢复（备份 v3 起），旧备份缺少该字段时按空日志恢复。
- **状态生命周期**：新建闪卡即时建立复习状态并当日到期；题目首次作答（无论对错）即建立 `question` 复习状态并次日到期，答错同时进入错题本；首答题归属「待明日新卡」，不计入今日「新卡」数。移出错题本只删错题标记，保留复习调度；删除闪卡时同步删除对应 `review_state`。
- **幂等与防重**：评分请求携带 `idempotencyKey`，同一 `review_state` 重放返回 `alreadyProcessed=true` 且不再推进调度（键存 `review_state.last_grade_key`）；作答请求同键重放不重复写 `attempts`（`attempts.idempotency_key` + 唯一部分索引）；会话从 localStorage 恢复时以服务端 `reviewedKeys` / `remainingKeys` 剔除已评分项；客户端仅在落库成功后推进。

### FSRS 迁移评估（暂不迁移）

- 当前 `review_state` 只有 `ease / interval_days / reps / lapses / due_at / last_reviewed_at / last_grade_key`，可近似映射 FSRS 的 stability/difficulty；Stage 2.11 已新增 `review_logs` 逐次评分流水，参数优化所需的数据基础已具备。
- 直接替换为 `ts-fsrs` 需要新增依赖，并把现有状态冷启动近似迁移，首轮间隔可能跳变，收益不确定。
- 结论：暂保留 SM-2 基线。后续若迁移，先引入 FSRS 实现并与 SM-2 并行运行一段时间，用 `review_logs` 对比保持率与每日工作量，再决定切换；现有字段继续作为展示与回退依据。

## 学习概览

`/overview` 汇总学习状态，不引入图表库：

- **今日复习**：今日已复习/还剩/明日预计（闪卡与题目分开计数，错题为题目子集）、连续学习天数与每日上限状态；
- **内容资产**：资料与原文段落、知识点（发布/草稿）、习题（发布/草稿）、三类闪卡、错题、累计作答与正确率；
- **最近 7 天趋势**：按日统计作答次数与复习项数（CSS 条形，无图表库）；
- **复习评分（最近 7/30 天）**：按 `review_logs` 统计忘记/模糊/记得/简单的评分分布与保持率（grade ≥ 3 视为记住），使用 CSS 堆叠条形；支持 7/30 天切换，CSV 可按当前范围与资料下拉过滤导出；
- **未来 7 天到期预测**：按到期日统计闪卡与题目，使用 CSS 条形展示，已掌握错题不计入；
- 提供开始复习、错题重练、去刷题、导入资料的快捷入口。

## 学习地图

`/map` 是地图清单首页（列出资料库全部未删文档的建图状态与总体进度）；`/map/[id]` 是思维导图自由画布（纯 CSS/Tailwind + 手写 SVG，不引入布局/图库）。

- **地图清单**：`/map` 列出全部未删文档，显示文档名、建图状态、地图总体进度（章级 `progress` 聚合 + 阅读页 localStorage 当前页汇总）与主按钮——已有地图「查看地图」跳 `/map/[id]`，未建图「去建图」打开建图向导；有地图的资料排在前面。支持按资料名搜索、按建图状态筛选、按学科分组（分组与折叠状态存 `localStorage['learnbase.map.list.groups']`），以及「有图优先 / 最近更新 / 名称 A→Z」排序。
- **建图向导**（显式触发）：在清单页选择资料 → 识别目录 → 确认学科/版本 → 生成路线。能从前 15 段原文识别出章节标题时标记「已识别目录」，并由 AI 判断学科；识别不到目录时表单询问科目（与版本）。规划只允许出现已识别的章，AI 返回的超范围章节会被丢弃；完全匹配不到时回退为「仅章」安全路线。
- **资料之外**：AI 单独输出按学科常规应有、但本资料未覆盖的后续主题（含一句说明），存 `maps.out_of_scope`；画布右下角「资料之外」悬浮面板展示，不生成节点。
- **思维导图画布**：资料根节点居左，章为一级分支向右展开，节/小节依次向右；自动布局为根到叶的整洁树（父节点落在子节点包络中心），节点间用三次贝塞尔曲线连接（不做力导向/自动布线）。空白拖拽平移、滚轮以指针为中心缩放、「回到中心」适配视口；视口存 `localStorage['learnbase.map.canvas.<mapId>']`，刷新恢复。节点 DOM/Tab 顺序按树深度优先，Enter / Space 打开聚焦面板。
- **节点定位与便签**：节点可拖拽调整位置，自定义坐标写 `map_nodes.pos_x/pos_y`（NULL = 自动布局），不改变树序；「重排」二次确认后清空全部自定义坐标，聚焦面板另提供「子树重置位置」只清空该节点及其后代。工具条「带动子树」开启后拖动节点会带着整棵子树一起移动（开关存 `localStorage['learnbase.map.dragSubtree']`）；「框选」模式下拖拽空白拉出选区（按住 Shift 追加、工具条可反选），选中节点可整体拖动，批量坐标经 `positions` 一次写入；选中后按 Delete 或点「删除选中」可批量软删进回收站。画布空白双击或工具条「+ 便签」新建便签，节点聚焦面板「+ 节点备注」添加跟随节点的备注；便签可拖动、编辑与删除（`map_notes`，软删），删除后 8 秒内可「撤销」按原 id 恢复，同时删除记录会进入回收站的「画布便签」分组，可长期恢复。工具条「导出」可选是否包含资料之外/图例、整图或当前视口，支持 SVG、PNG 与打印/另存 PDF（无新增依赖）。
- **节点聚焦面板**：点击节点打开，聚合阅读/复习/习题三项进度、已绑定资料、本章 AI 绑定建议（小节会回溯到所属章）、外部资源、跳转原文、节点备注、自判完成、上移/下移与编辑/删除入口；锁定节点会先弹确认「前置小节 XX 还没完成，仍要进入？」，确认后仍可进入（锁只引导不拦截）。按 Esc 或「关闭」收起面板，并把焦点还给打开它的节点。画布上不常驻进度条与编辑/删除按钮。
- **解锁与下一步**：章内按序解锁——每条轨道第一个节点默认解锁，上一节点勾选 `done_by_user` 后下一节点解锁；章间互不锁。下一步 = 按章、按轨道取最上面的「未完成且已解锁」节点；`/map/[id]` 与 `/overview` 共用 `src/lib/map/next-step.ts` 的 `nextStepForMap`，两处提示一致。
- **显示模式**：画布顶部三档——「正常」「自由模式」（隐藏全部锁）「冲刺」（隐藏锁并淡化已完成节点）。状态存 `localStorage['learnbase.map.freeMode']`（`1` = 自由模式，`2` = 冲刺），刷新后保持。概览页「学习地图下一步」默认跟随该模式，也可在区块内切换正常/自由/冲刺预览。
- **手工自治**：节点支持新增（任意合法层级）、重命名、删除（软删进回收站 `map_node`），树序调整在聚焦面板内用「上移 / 下移」完成（同父级 `ordinal` 落库）；勾选 `done_by_user` 表示已完成。
- **进度联动**：在节点聚焦面板展示阅读 / 复习 / 习题三条迷你进度条与总体百分比（地图上不常驻）。
  - 阅读：节点及后代 location 的页码区间与阅读页 `learnbase.reader.page.<docId>` 当前页比较（当前页 ≥ 起始页即 > 0；清空记录按 0 计；仅 PDF/PPTX 分页阅读器会写入该键）。
  - 复习：绑定闪卡/题目的掌握度均值，掌握度 = `interval/(interval+7) × (1 - min(lapses,5)/5)`；无绑定显示「—」。
  - 习题：绑定题目的 `attempts` 正确率；无作答显示「—」。
  - 总体 = 可得维度均值；章/节聚合其整棵子树。
- **AI 按章绑定**：在任一节点聚焦面板点「本章 AI 绑定建议」（小节自动使用所属章），建议在面板内直接预览，仅处理当前章、只建议绑定到本章小节；建议仅为草稿，可逐条取消勾选后再确认写入。已删除或已绑定的条目不会出现在草稿中。
- **联网检索（默认关）**：设置页「联网检索」保存 Tavily Key（加密、只返回掩码）。规划向导第二步可勾选「网上检索」，按科目/章节标题搜索，只取标题与摘要拼入规划提示词；未开启或未配置 Key 时勾选框置灰并说明原因。检索失败会自动降级为仅使用模型知识并在页面提示，不阻塞建图。
- **外部资源**：画布页可选择层级（章/节/小节，默认章）点击「外部资源」，按章分批检索网课/资料；结果（标题、URL、来源）保存在 `node_resources`，节点聚焦面板显示「外部资源 N」入口，弹层可查看链接并删除单条；检索失败不产生记录也不影响地图。
- **节点跳转原文**：节点已绑定 `document_id/location` 时，聚焦面板提供「跳转到原文位置」，画布贝塞尔连线上的圆点也可直接跳转（`/documents/[id]?focus=...`）；未绑定的节点在「编辑」弹层中可选择当前资料下任一 location 完成绑定。
- 接口：`POST /api/map/generate`（detect / plan，同源校验 + 限流 10 次/分钟）、`POST/PATCH/DELETE /api/map/[id]/nodes`（新建、重命名/完成/重排/绑定位置/坐标 `posX,posY`/批量 `positions`/`resetPositions`/`resetSubtreePositions`、单个或批量 `nodeIds` 软删）、`POST /api/map/[id]/notes` 与 `PATCH/DELETE /api/map/[id]/notes`（便签新建、编辑/移动/撤销删除 `restore`、软删）、`POST/DELETE /api/map/[id]/resources`（外部资源检索与删除）、`POST /api/map/[id]/bindings/suggest`（单章建议，限流 10 次/分钟）与 `POST /api/map/[id]/bindings`（确认写入）。
- 节点会尝试用章节标题匹配原文 passage，匹配到则写入 `document_id` / `location`，对不上留空（可在编辑弹层手工绑定）。

## 目录结构

```
src/
  app/
    page.tsx                  # / → /documents
    documents/page.tsx        # 资料库：上传 + 列表
    documents/[id]/page.tsx   # 文档详情占位页
    settings/page.tsx         # 模型配置页
    api/documents/route.ts    # 上传与解析接口
    api/settings/route.ts     # GET 掩码配置 / PUT 保存
    api/settings/test/route.ts# POST 连接测试
    api/documents/[id]/mineru/# POST 提交云端解析 / GET 轮询状态
  components/upload-form.tsx  # 上传表单（客户端组件）
  components/settings-form.tsx# 模型配置表单（客户端组件）
  lib/
    db.ts                     # SQLite 连接与建表
    documents.ts              # 文档查询 / 事务写入
    parse/                    # 解析管道（按类型分发）
    ai/types.ts               # 共享类型
    ai/providers.ts           # 服务商预设
    ai/settings.ts            # settings 表读写、掩码与校验
    ai/provider.ts            # 配置解析 + 三种协议调用
    mineru/                   # MinerU 客户端、结果落库、任务状态与配置
scripts/ai-smoke.ts           # AI 连通性冒烟
data/learnbase.db             # 运行时生成，已 gitignore
```

## 数据库表

```sql
documents(id, filename, mime, size, file_path, status, group_alias, deleted_at, created_at)
raw_passages(id, document_id, ordinal, content, location)
settings(key, value)          -- AI 配置：provider/base_url/model/api_key/updated_at
knowledge_points(id, document_id, ordinal, title, content, location, status, deleted_at, created_at)
questions(id, document_id, knowledge_point_id, type, stem, options, answer, explanation, location, status, favorited, deleted_at, created_at)
attempts(id, question_id, document_id, answer, is_correct, graded_by, idempotency_key, created_at)
wrong_answers(id, question_id, document_id, wrong_count, last_answer, first_wrong_at, last_wrong_at)
flashcards(id, type, source_kind, source_id, front, back, note, deleted_at, created_at)
item_tags(item_type, item_id, tag) -- 认知标签：记忆/理解/应用（多态，无外键）
review_state(id, item_type, item_id, ease, interval_days, reps, lapses, due_at, last_reviewed_at, last_grade_key)
review_logs(id, item_type, item_id, grade, was_new, ease_before, interval_before, reps_before, lapses_before, ease_after, interval_after, reps_after, lapses_after, due_after, reviewed_at)
ai_tasks(id, document_id, kind, total_batches, next_batch, status, inserted, skipped, error, created_at, updated_at)
document_assets(id, document_id, slide, name, file_path, bbox, created_at)
maps(id, document_id UNIQUE, subject, edition, has_catalog, out_of_scope, created_at, updated_at)
map_nodes(id, map_id, parent_id, level, ordinal, title, difficulty, difficulty_source, document_id, location, done_by_user, pos_x, pos_y, deleted_at, created_at)
map_node_bindings(id, node_id, item_type, item_id) -- UNIQUE(node_id, item_type, item_id)，Stage 4.2 起生效
map_notes(id, map_id, node_id NULL, x, y, text, created_at, deleted_at) -- 画布便签；node_id 非空表示跟随节点
node_resources(id, node_id, title, url, kind, created_at) -- 外部资源（kind 存来源域名），UNIQUE(node_id,url)
```

## 其他命令

```bash
npm run typecheck   # TypeScript 类型检查
npm run build       # 生产构建
```

## 非目标

不做用户登录、云同步、多人协作、移动端适配；MinerU 仅用于扫描版 PDF，不处理 DOCX / PPTX 的云端转换。

## 示例数据声明

仓库内不包含真实学习资料；测试使用的内容均为本地生成的 synthetic sample data（合成样例数据）。
