# 成绩管理（scores）模块文档

## 1. 职责与边界

本模块负责教师端成绩管理页 `/scores` 及其 4 个配套业务弹窗，覆盖旧版成绩管理页面与全部子组件功能：

1. **成绩查询与展示**：分页列表、6 个筛选条件（班级、科目、学期、考试类型、学生/学号、考试日期）、按生效满分显示的分数徽标、本页平均分/最高分/最低分统计卡、选中科目时的年级均分参照卡（已录入值或待录入入口）。
2. **单条成绩维护**：新增与编辑成绩（按学生所在班级联动「成绩相关」科目，按生效满分上限做客户端预校验并在弹窗内展示后端错误详情）、二次确认后删除单条成绩。
3. **批量导入**：按所选班级的成绩相关科目动态生成导入模板；支持本地解析 CSV 与 Excel 文件、科目列匹配并忽略非成绩列、解析预览、提交批量导入接口、展示成功/失败计数与完整失败明细，并在说明中提示场次满分物化规则。
4. **批量删除**：班级必选，其余条件可选，300ms 防抖调用命中条数预览接口，输入 `DELETE` 二次确认且预览条数大于 0 才允许提交；删除后触发列表重查。
5. **导出与跳转**：按当前筛选导出成绩单 Excel（设置考试日期时先拉全量并过滤该日期）；跳转 `/analysis` 时按固定顺序携带非空筛选 query（原 4 键在前，`exam_date` 非空时作为第 5 键追加）。

**明确不负责**：

- 学生、班级、科目字典、班级科目配置、学期、考试类型默认满分的维护（归各自模块，本模块仅通过只读接口获取下拉与满分配置）。
- 场次满分实例（`ExamFullScore`）的手工设置/清除界面（归成绩分析/考试报告页面；本模块 `api.ts` 仅提供接口封装，页面不直接调用）。
- `/analysis` 成绩分析页内部的图表、雷达图、考试报告与统计分析（本模块只负责带 query 跳转过去）。
- 后端路由、模型、权限逻辑与共享 UI/i18n 包的修改。

## 2. 入口与角色

| 项目 | 说明 |
|---|---|
| 页面路由 | `/scores` |
| 路由注册 | `apps/web/src/app/router.tsx` 的 `ROUTE_MODULE_PATHS` 中 `'/scores'` 映射为 `'../features/scores/ScoresPage.tsx'`，经 `import.meta.glob('../features/*/*Page.tsx')` 懒加载；本模块不修改路由文件 |
| 页面导出 | `apps/web/src/features/scores/ScoresPage.tsx` 默认导出 `export default function ScoresPage()` |
| 菜单元数据 | `apps/web/src/app/navigation.ts` 的 `PAGE_REGISTRY`：`inMenu: true`、`adminOnly: false`、`titleKey: 'layout:menuScores'`；不在 `ADMIN_REQUIRED_PATHS` 中 |
| 路由守卫 | `apps/web/src/app/guards.ts` 的 `routeAccessDecision`：未登录跳 `/login`；不受管理员专属路径限制；`pageAccessLoaded` 为真且 `hiddenPages`（来自页面权限配置）包含 `/scores` 时跳 `/dashboard`（`page-access` 管理员例外规则不适用于 `/scores`） |
| 入站 URL query | 挂载时快照一次 URL 中的 `class_id` 与 `semester`（忽略其他键及后续 URL 变化）；等 5 个字典请求全部结束、置 `dictsReady = true` **之前**统一校验并落入初始筛选：`class_id` 须匹配正整数且在 `listClasses` 可访问班级内，`semester` 须在 `listSemesters` 学期名列表内；校验结果与 `dictsReady = true` 经 React 自动批处理同帧提交，首次 `GET /scores` 即带合法初始筛选（不先发无筛选全量请求）；`class_id=999`、非数字、未知学期等非法项忽略；合法 `class_id` 同时预热该班成绩相关科目缓存（失败不影响首屏）。出站跳 `/analysis` 见 §6.7 |

角色与权限口径（与旧版页面一致）：

- **按钮可见性**：页面内不按角色隐藏按钮。`admin`、`class_teacher`、`teacher` 等只要能进入本页面的角色，均可见并可点击全部 6 个顶部按钮（录入成绩、批量导入、成绩分析、年级均分、导出成绩、批量删除）与每行的编辑、删除按钮。该行为由 `apps/web/src/features/scores/ScoresPage.test.tsx` 的三角色循环用例显式断言。
- **数据范围与写权限**：后端 `app/modules/scores/router.py` 统一通过 `app/core/dependencies.py` 的 `get_accessible_class_ids` 限定班级范围：查询只返回可访问班级数据；指定不可访问 `class_id` 或操作越权班级的成绩时返回 403（如 `无权访问该班级`、`无权在该班级添加成绩`、`无权修改该成绩`、`无权删除该成绩`、`无权操作该班级`）。字典接口 `/api/classes`、`/api/students` 同样按可访问班级过滤。
- **成绩相关科目约束**：后端 `_check_subject_score_config` 要求班级科目配置中存在该科目且 `is_score_related=True`，否则单条录入、换科目与批量导入均以 400 拒绝。前端下拉只展示 `is_score_related=True` 的科目，后端仍做最终兜底。
- **错误呈现分工**：非 2xx 响应由 `apps/web/src/app/apiClient.ts` 底层拦截器统一弹一次错误 toast；本模块所有 catch 分支不再调用 `toast.error`，而是把后端 `detail`（取不到时用本地化兜底文案）显示在页面或弹窗内的内联 `<Alert variant="error">` 中，401 由拦截器清理会话并跳转 `/login`。

## 3. 代码地图

本模块自有文件（全部位于允许路径内）：

| 路径 | 职责 |
|---|---|
| `apps/web/src/features/scores/ScoresPage.tsx` | 页面入口与状态编排：字典并发加载、列表与分页查询、筛选联动、统计卡与年级均分卡、4 个弹窗挂载、CRUD 提交、删除确认、导出与 `/analysis` 跳转 |
| `apps/web/src/features/scores/api.ts` | 全部 HTTP 调用（20 个导出函数），统一经 `@web/app/apiClient` 的 `apiClient`，URL 不带 `/api` 前缀、返回值已解包，不再访问 `.data` |
| `apps/web/src/features/scores/types.ts` | 与后端响应对齐的 TypeScript 类型与表单/Payload 类型（`ScoreRecord`、`ScoreFormValues`、`ScoreCreatePayload`、`ScoreUpdatePayload`、`BatchImport*`、`GradeAverage*` 等） |
| `apps/web/src/features/scores/constants.ts` | 协议常量 `DEFAULT_EXAM_TYPE`、`COMMON_EXAM_TYPES`（5 个中文考试类型协议值）、`EXAM_TYPE_LABEL_KEYS`（协议值到 i18n key 映射）、`DEFAULT_FULL_SCORE = 100`、`BATCH_DELETE_CONFIRM_TOKEN = 'DELETE'`、分页与导出常量，以及按日期全量拉取的 `FULL_FETCH_PAGE_SIZE = 1000` 与 `MAX_FULL_FETCH_PAGES = 50` |
| `apps/web/src/features/scores/errorDetail.ts` | `extractErrorDetail`：仅提取非空白字符串 `error.response.data.detail`，其余情况返回 `null`（绝不返回原始 `Network Error` 等传输层字符串） |
| `apps/web/src/features/scores/logic.ts` | 纯函数层：生效满分四层解析与场次满分匹配、表单值初始化与校验、创建参数构造与增量更新 payload（`buildUpdateScorePayload(values, editingRow?)`）、批量/列表/导出参数构造、批量删除提交门槛、得分率徽标档位、本页统计、最近一场定位、年级均分挑选与提交项构造、考试日期过滤 `filterScoresByExamDate`、行级导入错误下标解析 `extractBatchRowErrorIndices`、年级均分上限判断 `hasOutOfRangeGradeAverage`、`/analysis` query 构造、班级成绩科目过滤与考试类型显示映射 |
| `apps/web/src/features/scores/excelSchema.ts` | Excel/CSV 协议中文常量（表头、sheet 名、文件名）与纯逻辑：模板行生成、导出行生成、对象行/AOA 行解析与列映射、CSV 严格 UTF-8（`fatal: true`）解码失败回退 GBK 与本地读取入口 |
| `apps/web/src/features/scores/hooks/useScoreSubjects.ts` | 实例级班级成绩相关科目缓存 hook（缓存成功结果、并发请求去重、HTTP 失败向调用方 reject 且不写空缓存以便重试、`allSubjects` 后到时自动重算缓存项 `name`/`full_score`、提供缓存失效方法） |
| `apps/web/src/features/scores/components/ScoreFormDialog.tsx` | 新增/编辑成绩弹窗（命名导出 + 默认导出） |
| `apps/web/src/features/scores/components/ScoreBatchImportDialog.tsx` | 批量导入弹窗（命名导出 + 默认导出） |
| `apps/web/src/features/scores/components/GradeAverageDialog.tsx` | 年级单科平均分录入弹窗（命名导出 + 默认导出） |
| `apps/web/src/features/scores/components/ScoreBatchDeleteDialog.tsx` | 按条件批量删除历史成绩弹窗（命名导出 + 默认导出） |
| `packages/i18n/src/locales/zh-CN/scores.json` | 简体中文语言文件（117 个扁平 key） |
| `packages/i18n/src/locales/en-US/scores.json` | 英文语言文件（117 个扁平 key） |
| `docs/features/scores/README.md` | 本模块文档 |

就近测试文件（10 个，均与对应源码同目录放置，共 129 例）：

| 路径 | 测试对象与规模 |
|---|---|
| `apps/web/src/features/scores/api.test.ts` | `api.ts` 全部函数的 HTTP 方法、URL、query/body 序列化断言（11 例） |
| `apps/web/src/features/scores/logic.test.ts` | `logic.ts` 纯函数、满分优先级、校验边界、参数构造、增量更新 payload、`/analysis` query 顺序等（21 例） |
| `apps/web/src/features/scores/excelSchema.test.ts` | 模板/导出列、列映射忽略非成绩列、三种解析失败原因、UTF-8 BOM 与 GBK CSV 解码保前导零、严格 UTF-8 回退边界（11 例） |
| `apps/web/src/features/scores/locales.test.ts` | 双语言键集合 parity、ICU 参数签名、英文质量、无复数后缀、运行时 i18n 渲染与 `IntlMessageFormat` 冒烟（5 例） |
| `apps/web/src/features/scores/hooks/useScoreSubjects.test.ts` | 班级科目 HTTP 失败 reject 原错误且不写缓存可重试、`allSubjects` 后到时刷新缓存满分且不额外发请求（2 例） |
| `apps/web/src/features/scores/components/ScoreFormDialog.test.tsx` | 录入/编辑弹窗默认值、学生联动科目、编辑回填与满分优先级、场次满分远程精确日期兜底、科目加载失败保留已选、范围校验与提交内联、重开重置（12 例） |
| `apps/web/src/features/scores/components/ScoreBatchImportDialog.test.tsx` | 模板下载条件与文件内容、CSV/Excel 解析、拦截与警告、精确导入 body、行级失败裁剪重试与相对新快照行号、回滚/非行错误清列表禁重发、科目加载失败提示、重开重置（16 例） |
| `apps/web/src/features/scores/components/GradeAverageDialog.test.tsx` | 预填条件与默认最近日期、回填含 0 均分、考试类型自由输入防抖、手动日期与单选日期切换、清空 DELETE 与串行执行、失败对齐、0-300 范围校验、重开重置（13 例） |
| `apps/web/src/features/scores/components/ScoreBatchDeleteDialog.test.tsx` | 未选班不发预览且禁用、300ms 防抖与参数、自定义考试类型输入、DELETE 与 count 门槛、删除成功与失败内联、重开重置（7 例） |
| `apps/web/src/features/scores/ScoresPage.test.tsx` | 页面列表参数、入站 URL query 初始筛选、年级均分卡、考试日期跨页全量本地分页/均分卡/导出、自定义考试类型、增量与两步 PUT、切班失败保护、删除末条回退页码、跳 `/analysis` query 等（31 例） |

只读依赖的后端与共享契约文件（本任务不修改）：

- `app/modules/scores/router.py`、`app/modules/scores/schemas.py`、`app/modules/scores/models.py`、`app/modules/scores/service.py`：成绩接口、参数/响应 schema、三张表结构与满分解析/物化逻辑。
- `app/modules/analytics/router.py`：场次满分设置/清除接口 `/api/analytics/exam-full-score`。
- `app/modules/subjects/router.py`：标准科目、班级科目配置、考试类型默认满分只读接口。
- `app/modules/classes/router.py`、`app/modules/students/router.py`、`app/modules/semesters/router.py`：班级、学生、学期下拉数据源接口。
- `app/core/security.py`、`app/core/dependencies.py`：登录态校验与可访问班级范围。
- `apps/web/src/app/apiClient.ts`、`apps/web/src/app/router.tsx`、`apps/web/src/app/guards.ts`、`apps/web/src/app/navigation.ts`：HTTP client、懒加载路由与守卫契约。
- `packages/shared/src/http.ts`、`packages/shared/src/excel.ts`、`packages/i18n/src/index.ts`、`tests/frontend/setup.tsx`、`scripts/i18n_check.mjs`：HTTP 拦截器、Excel 读写、i18n 聚合与测试渲染/检查工具。

## 4. API 表

所有路径均为后端完整路径（含 `/api` 前缀）；前端 `api.ts` 传给 `apiClient` 的 URL 省略 `/api`，由 `baseURL: '/api'` 拼接。后端响应除特别说明外均经 `packages/shared/src/http.ts` 拦截器解包为响应体 JSON 本身。

### 4.1 页面与弹窗直接调用的接口

| 完整路径 | 方法 | 权限/范围约束 | 参数 / 请求体 | 成功响应 | 典型错误 | 前端封装与调用方 |
|---|---|---|---|---|---|---|
| `/api/scores` | GET | 登录；按 `get_accessible_class_ids` 过滤，指定越权 `class_id` 返回 403 | query：`class_id, student_id, subject_id, semester, exam_type`（可选）+ `page`（默认 1，`ge=1`）、`page_size`（默认 20，`1..1000`）。**不支持** `exam_date` 或 `keyword` | `{ total, data: ScoreResponse[] }`，按 `created_at` 倒序；每行含 `student_name, subject_name, full_score` | 403 `无权访问该班级`；422 分页越界 | `listScores` → 主列表（未设 `examDate` 服务端单页；设 `examDate` 循环拉全量后本地过滤分页）、导出、`ScoreFormDialog` 场次满分远程兜底查询 |
| `/api/scores` | POST | 登录 + `class_id` 在可访问班级内 + 学生属于该班 + 科目存在且 `is_score_related=True` | body `ScoreCreate`：`student_id, subject_id, class_id, score, exam_type, semester, exam_date?`（前端 `exam_date` 传 `YYYY-MM-DD` 或 `null`；后端把字符串日期解析为 `date` 入库，`None`/`''` 存 NULL） | `ScoreResponse`（含解析出的 `full_score`） | 403 `无权在该班级添加成绩`；400 `学生不存在或不在该班级`、`科目不存在`、班级未配置/未开启成绩相关、满分范围错误、`考试日期格式错误，应为 YYYY-MM-DD` | `createScore` → `ScoreFormDialog` 新增 |
| `/api/scores/{score_id}` | PUT | 登录 + 该成绩所属班级在可访问范围内；换科目时校验新科目配置 | body `ScoreUpdate`（后端各字段 Optional）：前端编辑按 `editingRow` diff 只发变更字段；场次键与 `score` 同时变更时拆成两次 PUT（先发非 `score` 变更字段、再发 `{ score }`）；非空 `exam_date` 被清空在前端拦截 | `ScoreResponse`（后端已补齐真实 `full_score` 返回值；前端保存后仍重拉列表刷新行） | 404 `成绩不存在`；403 `无权修改该成绩`；400 换科目校验、满分范围、`考试日期格式错误，应为 YYYY-MM-DD` | `updateScore` → `ScoreFormDialog` 编辑（保存后重拉列表） |
| `/api/scores/{score_id}` | DELETE | 登录 + 该成绩所属班级可访问 | path `score_id` | `{ message: "成绩删除成功" }` | 404 `成绩不存在`；403 `无权删除该成绩` | `deleteScore` → 页面单条删除 |
| `/api/scores/batch` | POST | 登录；逐行校验班级可访问、学号属于该班、科目存在且成绩相关、分数在生效满分内 | body `{ scores: [{ student_no, class_id, subject_id, score, exam_type, exam_date, semester }] }`（每行 `exam_date` 同样解析为 `date`，非法记行错误） | **HTTP 200** `{ success, failed, errors: string[] }`：正常 `success` 为真实入库数；commit 失败 rollback 后返回 `{ success: 0, failed: <提交行数>, errors: [..., '数据库错误，本次导入已回滚，未写入任何记录'] }`（不含 SQL 原文） | 非 2xx 主要见于未登录 401；行级错误（含 `第i行: 考试日期格式错误，应为 YYYY-MM-DD`）在 `errors` 数组 | `batchCreateScores` → `ScoreBatchImportDialog` |
| `/api/scores/batch-count` | GET | 登录 + `class_id` 可访问（`class_id` 必填） | query：`class_id` + 可选 `semester, subject_id, exam_type, exam_date` | `{ count: number }` | 403 `无权操作该班级`；422 缺 `class_id`；400 日期格式错误 | `batchCountScores` → 批量删除 300ms 防抖预览 |
| `/api/scores/batch-delete` | DELETE | 登录 + `class_id` 可访问 | query 与预览完全相同：`class_id` + 4 个可选条件 | `{ message, deleted: number }`；同时删除无剩余成绩引用的悬空 `ExamFullScore` 并写删除日志 | 403 `无权操作该班级`；500 批量删除失败（后端回滚） | `batchDeleteScores` → 批量删除确认 |
| `/api/scores/exam-dates` | GET | 登录（按可访问班级过滤成绩） | query：`semester?, exam_type?` | `string[]`：去重、非空的 ISO 日期，按日期倒序（`[0]` 为最近一场） | 401 | `listExamDates` → `GradeAverageDialog` |
| `/api/scores/grade-averages` | GET | 登录 | query：`semester, exam_type, exam_date`（三个均必填） | `[{ id, subject_id, avg_score }]` | 422 缺必填项；400 `考试日期格式错误，应为 YYYY-MM-DD` | `listGradeAverages` → 年级均分卡、录入弹窗回填 |
| `/api/scores/grade-averages` | POST | 仅要求登录（后端未限制角色，见 §10） | body `{ semester, exam_type, exam_date, items: [{ subject_id, avg_score }] }`；非空项 upsert（前端仅 `items.length > 0` 才发，被清空的已有记录改走 DELETE） | `{ message: "已保存 N 科年级平均分", saved }` | 400 `请提供学期、考试类型和考试日期`、`年级平均分不能为负`、日期格式错误 | `saveGradeAverages` → `GradeAverageDialog` |
| `/api/scores/grade-averages/{avg_id}` | DELETE | 仅要求登录（后端未限制角色，见 §10） | path `avg_id` | `{ message }` | 404 `记录不存在` | `deleteGradeAverage` → `GradeAverageDialog` 保存时串行删除被清空的既有均分（`id` 存在且 `avg_score === null`，`0` 不删） |
| `/api/classes` | GET | 登录（按可访问班级过滤） | 无 | 班级数组（含 `id, name, grade` 等） | 401 | `listClasses` → 页面字典 |
| `/api/subjects` | GET | 登录即可 | 无 | 科目数组（含 `id, name, full_score`） | 401 | `listSubjects` → 页面字典 |
| `/api/subjects/class/{class_id}` | GET | 登录 + 可访问该班级 | path `class_id` | `ClassSubjectResponse[]`（含 `subject_id, subject_name, is_score_related, is_teaching`） | 403 越权班级 | `listClassSubjects` → `useScoreSubjects`（前端过滤 `is_score_related`） |
| `/api/subjects/exam-type-full-scores` | GET | 登录即可 | 可选 query `subject_id`（前端不传拉全量） | `ExamTypeFullScoreResponse[]`：`{ id, subject_id, subject_name, exam_type, full_score }` | 401 | `listExamTypeFullScores` → 页面字典 |
| `/api/semesters` | GET | 登录 | 无 | 学期数组（前端使用 `id, name, year`） | 401 | `listSemesters` → 页面字典 |
| `/api/students` | GET | 登录（按可访问班级过滤学生） | query：`class_id?, name?, page`（默认 1）、`page_size`（默认 20，最大 1000）。前端传 `{ page: 1, page_size: 1000 }` | `{ total, data: [{ id, name, student_no, class_id, class_name? ... }] }` | 403（指定越权 `class_id` 时）、422 | `listStudents` → 页面学生字典与下拉 |

### 4.2 `api.ts` 已封装但当前页面/弹窗未直接调用的接口

以下 3 个函数在 `api.ts` 导出并由 `api.test.ts` 覆盖 URL/参数契约，当前页面与弹窗组件不直接调用，供领域内其他页面或后续集成复用（`deleteGradeAverage` 已在年级均分弹窗保存流程中接入，见 §4.1）：

| 封装函数 | 方法与完整路径 | 参数 / 请求体 | 响应与权限要点 |
|---|---|---|---|
| `getStudentScores` | GET `/api/scores/student/{student_id}` | path `student_id`；可选 query `semester` | 返回 `[{ id, subject_id, subject_name, score, exam_type, semester }]`；学生不存在 404 `学生不存在`，越权 403 `无权访问该学生成绩` |
| `upsertExamFullScore` | PUT `/api/analytics/exam-full-score` | body 传 `null`，全部走 query：`class_id, subject_id, exam_type, exam_date, full_score`（后端 `full_score` 要求 `gt=0`） | 场次实例满分设置/覆盖；归属 `app/modules/analytics/router.py` 而非成绩路由；越权 403 `无权访问该班级`、科目不存在 404、`full_score <= 0` 422、日期格式错 400 |
| `clearExamFullScore` | DELETE `/api/analytics/exam-full-score` | query：`class_id, subject_id, exam_type, exam_date` | 返回 `{ message: "已清除，回落到上层默认", full_score }`（`full_score` 为回落后的解析值） |

**单条查询路由不存在**：后端成绩路由只有 `GET /api/scores`（列表）、`GET /api/scores/exam-dates`、`GET /api/scores/batch-count`、`GET /api/scores/grade-averages`、`GET /api/scores/student/{student_id}`，**没有** `GET /api/scores/{score_id}`。旧版 API 聚合对象里的单条 `get` 属于残留死代码，本模块有意不迁移；编辑回填直接使用列表行数据。另外 `app/modules/scores/schemas.py` 中的 `ExamFullScoreUpsert` body 模型未被任何路由作为请求体使用，场次满分写接口实际只收 query 参数。

## 5. 数据模型与口径

### 5.1 前端核心类型

定义于 `apps/web/src/features/scores/types.ts`：

- `ScoreRecord`：必填 `id, student_id, subject_id, class_id, score(number), exam_type, semester`；可选可空 `exam_date, created_at, student_name, subject_name, class_name, full_score`。后端 `exam_date` 序列化为 `YYYY-MM-DD` 字符串，`full_score` 为数值。
- `ScoreFormValues`：表单草稿，`student_id / subject_id / class_id / score` 均为 `number | null`（清空分数时保持 `null`，`InputNumber` 草稿保持空串 `''` 而不跳回 1 或 0），`exam_date` 为字符串（空串表示未选），`exam_type` 与 `semester` 为字符串。
- `ScoreCreatePayload`：`{ student_id, subject_id, class_id, score, exam_type, exam_date: string | null, semester }`；`class_id` 由 `buildCreateScorePayload` 优先取所选学生的 `class_id`，其次取表单 `class_id`；`exam_date` 空串归一为 `null`；`exam_type` 空串回退 `DEFAULT_EXAM_TYPE`。
- `ScoreUpdatePayload`：全部字段可选（`subject_id?`, `score?`, `exam_type?`, `exam_date?`, `semester?`，不含 `student_id`、`class_id`、`id`）。`buildUpdateScorePayload(values)` 不传 `editingRow` 时保持原 5 键全量构造；传入 `editingRow` 时按 diff 只输出相对原行变化的字段（`score` 非空且变化才输出；`exam_date` 按前 10 位比较且仅在新值非空时输出；`exam_type` 空串回退 `DEFAULT_EXAM_TYPE` 后比较）。
- 批量删除参数 `BatchCountParams`：`class_id` 必有，其余 `semester, subject_id, exam_type, exam_date` 为空时序列化为 `undefined`（axios 不拼进 query）。

### 5.2 后端表模型与约束（`app/modules/scores/models.py`）

- `Score`（表 `scores`）：`id` 主键；`student_id, subject_id, class_id` 外键非空；`score` Float 非空；`exam_type` String（模型默认值 `'midterm'`，但接口层始终由前端显式传入中文考试类型）；`exam_date` Date 可空；`semester` String 非空；`created_at` DateTime。**没有** `(student_id, subject_id, exam_type, exam_date)` 唯一约束，重复新增/重复导入同一学生同科同场会插入多行而不是覆盖。
- `ExamFullScore`（表 `exam_full_scores`）：唯一约束 `uq_exam_full_score(class_id, subject_id, exam_type, exam_date)`，`full_score` Float 非空。按班级隔离。
- `GradeSubjectAverage`（表 `grade_subject_averages`）：唯一约束 `uq_grade_avg(semester, exam_type, exam_date, subject_id)`，`avg_score` Float 非空。作为跨班/联考参照值，只被读取展示，不回写 `Score` 行。

### 5.3 生效满分四层优先级与分数口径

权威口径在 `app/modules/scores/service.py` 的 `resolve_full_score`（与前端 `resolveEffectiveFullScore` 一一对应），优先级从高到低：

1. **场次实例满分** `ExamFullScore(class_id, subject_id, exam_type, exam_date)`：要求 `class_id` 非空且考试日期可解析为有效日期，精确匹配四元组。
2. **考试类型默认满分** `ExamTypeFullScore(subject_id, exam_type)`：全校按「科目 × 考试类型」生效，不区分班级和考试日期；记录存在即采用。
3. **科目默认满分** `Subject.full_score`：仅当其值 truthy（非 `null`、`0`）时采用。
4. **兜底满分** `DEFAULT_FULL_SCORE = 100`。

相关前端口径：

- 表单弹窗的场次满分：先由 `findSessionFullScore` 在传入的 `sessionScores`（页面传过滤后的 `filteredAllScores`）中查找「同班级、同科目、同考试类型、`exam_date` 前 10 位相同且行 `full_score` 非空」的行；本地未命中且 `classId + subject_id + exam_type + exam_date` 齐备时，`ScoreFormDialog` 自动调 `listScores({ class_id, subject_id, exam_type, page: 1, page_size: 1000 })`（不带 `exam_date`），对返回行再次用 `findSessionFullScore` 按目标 `exam_date` 前 10 位精确过滤（带 `sessionQuerySeqRef` 序号与 `cancelled` 双重守卫，过期响应丢弃），取到该日期行的 `full_score` 即采用；只有该日期确实无成绩行或查询失败时才回落 `resolveEffectiveFullScore` 的后三层（考试类型默认 → 科目默认 → 100）。
- 表单提示 `fullScoreHint` 显示「本场生效满分：{fullScore}」，`InputNumber` 的 `min={0}`、`max={fullScore}`、`step={0.5}` 仅作属性提示，组件不自动钳制输入；提交时 `validateScoreForm` 统一判定：`score == null` → `scoreRequired`；非有限数（`NaN`、`Infinity`、`-Infinity`）或 `< 0` 或 `> fullScore` → `scoreRangeError`（显示 0 与当前满分的范围文案）。因此 **0 分、恰好等于满分、任意小数均合法**。
- 列表分数徽标：显示 `score`，当 `row.full_score` 非空且不等于 `100` 时追加 `/{full_score}`；徽标配色按得分率 `score / (fullScore || 100) * 100`：`>= 90` 用 `success`，`>= 60` 用 `warning`，其余用 `destructive`。
- 考试类型显示：数据库存储中文协议值（`期中考试`、`期末考试`、`月考`、`测验`、`模拟考试`），常量集中在 `constants.ts`；界面展示经 `examTypeDisplayLabel` 映射到 `examTypeMidterm / examTypeFinal / examTypeMonthly / examTypeQuiz / examTypeMock` 5 个语言 key，未列入映射的自定义历史考试类型原样显示。因此英文界面下 5 个常见考试类型可显示英文标签，提交给后端的值始终是中文协议字符串。

### 5.4 统计卡与年级均分卡口径

- **本页统计卡**（`calculatePageStatistics`）：统计对象是当前展示页的行 `displayedScores`（未设 `examDate` 时为服务端返回的当前页行；设 `examDate` 时为按日期过滤后全量集合按本地页码与 `pageSize` 切片出的当前页），不是全部筛选结果的总和。行数为 0 或无数值型 `score` 时返回 `null`（不渲染统计数值卡）；`average` 用 `toFixed(1)` 显示，`max`、`min` 原样显示。
- **年级均分卡**：
  - 未选科目（`subjectId` 为空）时整张卡隐藏。
  - 选中科目后，`findLatestExamForSubject` 在 `filteredAllScores`（未设 `examDate` 时等于当前页 `scores`；设了 `examDate` 时为按该日期过滤后的全量集合）中筛选该科目且有 `exam_date` 的行，按日期字符串（前 10 位）取最大日期（同日期并列时取遍历靠后一条）作为「最近一场」`(semester, exam_type, exam_date)`，调 `listGradeAverages` 并用 `pickGradeAverageForSubject` 找该科目记录（保留 `avg_score = 0`）。因此设置了考试日期筛选时，年级均分卡只定位并查询该 `examDate` 场次，绝不查询其他日期。
  - 有匹配均分（含 `0`）时显示数值；无匹配记录、查询失败或该科目当前集合内无成绩行/无有效日期时显示「待录入（点击录入）」（`latestExam` 为 `null` 时不发起 `/scores/grade-averages` 查询）。卡片底部始终提供「录入年级均分」快捷按钮，二者都打开 `GradeAverageDialog`。

### 5.5 年级均分录入规则

- 行来源：传入弹窗的 `scoreSubjects`（未选班级时回退全部科目；选了班级且该班成绩相关科目非空时用该班成绩相关科目；否则回退全部科目），`normalizeGradeSubjectRows` 兼容 `{ id, name }` 与 `{ subject_id, subject_name }` 两种字段形态，默认满分列显示 `full_score ?? '-'`。编辑行模型 `GradeAvgEditRow` 额外携带 `id?: number`：`loadExistingFor` 回填时把 `listGradeAverages` 返回项的 `id` 一并写入行（保留脏值模式下同步更新 `id`、保留用户输入的 `avg_score`），无对应后端记录的行 `id` 为 `undefined`。
- 考试类型为 `<Input list>` + `<datalist>`（5 个常用候选 `COMMON_EXAM_TYPES` + 可输入任意考试类型如「折算考试」，placeholder 取 `selectExamTypePlaceholder`）：输入时不逐字请求，300ms 防抖结束后若与已应用条件不同才执行 `runConditionChange`；blur 或 Enter 立即 flush 未触发的防抖；关闭弹窗与组件卸载清理定时器。切换学期或打开弹窗带入 preset 仍立即执行 `runConditionChange`。
- `ready = Boolean(semester && examType && examDate)`；`filledCount` 统计 `avg_score != null` 的行数（含 `0`），保存按钮文案显示「保存（N 科）」并在 `!ready || saving` 时禁用。
- `InputNumber` 的 `min={0}`、`max={300}`、`step={1}`（与旧版年级均分步长一致），不自动钳制；清空时 `avg_score` 变为 `null`。
- 保存前置校验（均不发任何请求）：先 `hasNegativeGradeAverage` 查负数（内联 warning + `toast.warning` `gradeAvgNegative`「年级平均分不能为负」），再 `hasOutOfRangeGradeAverage(rows, 300)` 查上限与非有限数（`avg_score !== null` 时必须 `Number.isFinite` 且 `0 <= avg_score <= 300`，允许 `0` 与 `300`，拦截 `301`/`999`/`NaN`/`Infinity`），越界时内联 warning + `toast.warning` `gradeAvgRangeError`（「年级平均分必须在 0-300 之间」）。
- 保存执行与失败回滚对齐：
  - `items = buildGradeAverageItems(rows)` 只收集非空项（含 `0`）；仅当 `items.length > 0` 才调 `saveGradeAverages`（两行全清空时跳过 POST，绝不发送空 `items`）。
  - 随后对所有「`id` 存在且 `avg_score === null`」的行用 `for...of` + `await` **逐个串行**调 `deleteGradeAverage(r.id)`（`avg_score === 0` 的行绝不删除，保留在 POST `items` 中）。
  - 全部成功后只弹一次 `toast.success(saveMessage || t('common:saveSuccess'))`（全删未发 POST 时用 `t('common:saveSuccess')`），调一次 `onSaved()` 并 `onOpenChange(false)`。
  - 任一步（POST 或任一 DELETE）失败：立即重新调 `listGradeAverages` 拉取服务端真实记录并用 `mergeExistingRows` 对齐本地行 `avg_score` 与 `id`（清脏标记、递增 `loadSeqRef` 防旧请求覆盖；若重拉本身也失败则忽略重拉异常），随后在弹窗内联显示原错误的后端 `detail`（无 detail 用 `saveGradeAvgFailed`），**不弹成功 toast、不调 `onSaved`、不关闭弹窗、不 `toast.error`**。

### 5.6 Excel / CSV 协议口径（`apps/web/src/features/scores/excelSchema.ts`）

协议字符串固定为中文，不随界面语言切换：

- **导入模板**：首行 `[学号, ...班级成绩相关科目名]`，第 2、3 行示例学号分别为字符串 `'1'`、`'2'`，其余单元格空字符串；工作表名 `成绩信息`；文件名 `成绩导入模板_<班级名>.xlsx`。未选班级（警告提示先选班）或该班无成绩相关科目（警告提示先去科目管理配置）时不下载。模板不含总分、总等、综、等级列。
- **列映射与忽略规则**：只取表头 `trim` 后等于 `学号` 的列，以及表头精确匹配班级「成绩相关」科目名的列（匹配到的科目列按文件表头出现顺序排列）；其他列（学生姓名、等级列如「语等」、总分、总等、综等）自动忽略。
- **行解析**：整行所有单元格均为空白时该行不计入行数；学号 `String(...).trim()` 为空的行跳过；某科目单元格为空白则跳过该科；非空白单元格 `parseFloat` 后为 `NaN` 时跳过该科，否则生成一条 `{ student_no, subject_id, subject_name, score }`。`parseSuccess` 提示中的 `{rows}` 是非空白原始行数，`{subjects}` 是匹配科目名去重后用 `t('listSeparator')`（中文 `、`、英文 `, `）连接的字符串，`{count}` 是展开后的成绩条数。预览文本框显示非空白原始行按全部原始表头顺序以逗号连接的多行文本。
- **解析失败原因**：`missing_no_column`（缺少 `学号` 列）、`no_matched_subjects`（未匹配到任何成绩相关科目列）、`no_data`（除表头外没有非空数据行、空工作簿或无法识别的扩展名）。弹窗分别映射到本地化警告文案（`missingStudentNoColumn`、`noMatchedSubjectColumns`、`noDataInFile`），不调用后端。
- **本地文件解码**：`.csv` 通过 `file.arrayBuffer()`（不可用时回退 `FileReader`）读取字节，在 `try/catch` 中用真正的 `new TextDecoder('utf-8', { fatal: true })` 严格解码：成功则剥离开头 `\uFEFF` BOM 后返回 UTF-8 文本（因此 UTF-8 文件即使含有字面 U+FFFD 替换符 `EF BF BD` 也不会误判回退）；严格 UTF-8 抛错（如 GBK 字节 `BA C5` 等非合法 UTF-8 续字节序列）则在 `catch` 中回退 `new TextDecoder('gbk')` 解码并剥离 `\uFEFF`。解码文本再经 `XLSX.read(text, { type: 'string', raw: true })` 与 `sheet_to_json` 读取，因此 `'001'` 等前导零学号保持字符串不被转成数字 `1`；`.xlsx` / `.xls` 走共享 `readExcelRows`（`packages/shared/src/excel.ts`）后按对象行解析；其他扩展名直接警告不支持。`.xlsx` 读取与 CSV 读取共用首行表头校验，均支持 UTF-8 BOM CSV。
- **导出**：未设 `examDate` 时请求 `GET /api/scores` 参数为 `page: 1, page_size: 1000` 加后端支持的筛选键（不带 `exam_date`）；设了 `examDate` 时用 `fetchAllScoresPages` 按其余筛选循环拉全量（每页 `page_size: 1000`、同样不带 `exam_date`），先经 `filterScoresByExamDate` 过滤出所选日期的记录再生成导出行；过滤后无数据时 `toast.warning('没有成绩数据可导出')` 且不下载。导出行首行为 `['学生姓名', '科目', '成绩', '考试类型', '考试日期', '学期']`，工作表名 `成绩单`，文件名 `成绩单_YYYY-MM-DD.xlsx`（取 `new Date().toISOString().slice(0, 10)`），文件名与 sheet 名经共享 `downloadExcel` 输出。成绩列使用 `s.score ?? ''`，因此 **0 分会导出为 0 而不是空字符串**（修正旧版 `s.score || ''` 把 0 分导成空白的缺陷）；考试日期截前 10 位，空值导出空串。

## 6. 前端交互与状态流

### 6.1 挂载与主列表流

1. 挂载时先用 `useSearchParams` 快照一次入站 `class_id`、`semester` 到 `initialQueryRef`（后续渲染不再改写）。挂载 effect 并发请求 5 个字典：`listClasses`、`listSubjects`、`listSemesters`、`listStudents({ page: 1, page_size: 1000 })`、`listExamTypeFullScores`。每个请求用 `track` 独立 `.catch` 吞掉已弹 toast 的异常并记录已加载的班级/学期局部快照，单个字典失败不影响其他字典落盘，也不触发本模块 `toast.error`。`Promise.all` 结束后若未取消，先按 §2 规则校验入站 query 并调用 `setClassId`/`setSemester`，再 `setDictsReady(true)`——React 18 在 Promise 回调中自动批处理这些 state 更新，合并为一次渲染，主列表首次请求即携带合法初始筛选。
2. 主列表拆为两个互斥 effect（都检查 `dictsReady`）：
   - **服务端分页 effect（`examDate` 为空时运行）**：依赖含 `page`、`pageSize` 与全部筛选条件、`reloadToken`；用 `listSeqRef` 序号 + `cancelled` 守卫请求 `listScores(buildScoreListParams(...))`，写入当前页 `scores`、服务端 `total` 并维护 `loading`/`pageError`。
   - **按日期全量拉取 effect（`examDate` 非空时运行）**：依赖只含 `[dictsReady, classId, subjectId, semester, examType, studentId, examDate, reloadToken, t]`（**不含 `page` 与 `pageSize`**），用独立计数器 `fullListSeqRef` + `cancelled` 守卫调用 `fetchAllScoresPages` 拉取全部页并写入 `scores`，因此本地翻页或改 `pageSize` **不会**重新发起 HTTP 请求。
3. 派生数据：`filteredAllScores = filterScoresByExamDate(scores, examDate)`；`displayedScores` 在未设 `examDate` 时等于 `scores`，设了 `examDate` 时为 `filteredAllScores.slice((page - 1) * pageSize, page * pageSize)`；传给 `<Pagination total={...}>` 的是 `displayTotal`（有 `examDate` 取 `filteredAllScores.length`，否则取服务端 `total`），从而日期无匹配时 `<Empty>` 与「共 0 条」严格一致。所有写入 `scores` 的行都先经 `enrichScoreNames` 补齐缺失姓名/科目名。加载中渲染 `<LoadingState>`，非加载且 `displayedScores.length === 0` 时渲染 `<Empty description={t('emptyScores')} />`（统计卡仅在 `statisticsData` 非空或选中科目显示年级均分卡时渲染）。

### 6.2 筛选联动、考试日期与分页

- **筛选控件**：班级（下拉全部可访问班级 + 「全部」）、科目（跟随班级：未选班级为全部科目，选班级为该班已缓存成绩相关科目）、学期（下拉学期名）、考试类型（`<Input list>` + `<datalist>` 自由输入框，提供 5 个常用考试类型候选且可输入任意考试类型如「折算考试」，清空输入框即回到全部考试类型）、学生/学号（下拉显示 `姓名（学号）`，值为学生 `id`）、考试日期（原生日期输入）。所有筛选 label 走 `FormField` 自动注入 `id` 与 `<label htmlFor>` 关联（`<datalist>` 放在 `<FormField>` 外的包裹 `<div>` 内）。
- **分页联动**：修改任一筛选（含班级、考试日期）或修改 `pageSize` 都同步 `setPage(1)`；点击翻页只改 `page`。分页器使用共享 `Pagination`，`pageSizeOptions` 为 `[10, 20, 50]`，`total` 取 `displayTotal`（无日期筛选为接口 `total`，有日期筛选为过滤后总条数）。所有列表请求的参数都由不含 `exam_date` 键的 7 键结构构造（`class_id, subject_id, student_id, semester, exam_type, page, page_size`，空值为 `undefined`），绝不把 `exam_date` 发给后端。
- **班级切换联动**：`handleClassFilterChange` 先 `await ensureClassScoreSubjects(nextClassId)`，成功后再在同一批处理中更新裁剪后的 `subjectId`、新 `classId` 与 `page = 1`——因此绝不会发出「新 `class_id` + 旧失效 `subject_id`」组合的 `GET /scores`；用 `classSwitchSeqRef` 保证快速连续切班只有最后一次选择生效。若班级科目接口 HTTP 失败则**中止切换**（保留原 `classId`、`subjectId` 与列表查询条件不变，不发新 `GET /scores`），在页面内联 `pageError` 与 `toast.warning` 同时提示 `extractErrorDetail(err) ?? t('loadClassSubjectsFailed')`，绝不把接口失败当成「该班无成绩相关科目」。`useScoreSubjects` 对同班并发请求去重、成功结果写实例缓存、HTTP 失败 reject 原错误且不写缓存以便后续重试；`allSubjects` 字典晚到时通过 effect 重算已缓存项的 `name` 与 `full_score`（修复缓存满分固定为 `null` 的边界，不额外发 HTTP）。
- **考试日期筛选**：因后端列表接口不支持 `exam_date` 参数，设置非空 `examDate` 时页面用 `fetchAllScoresPages`（`page_size: 1000`、最大 50 页保护；已知有限 `total` 时以 `collected.length >= total` 或空页为终止条件，不因单页返回少于 1000 行而提前停止；`total` 缺失时按短页终止）循环拉取符合其余 5 个筛选的全部记录，按 `exam_date` 前 10 位精确等于所选日期过滤后做本地分页切片。翻页、`pageSize` 调整、年级均分卡「最近一场」定位、统计卡与导出都基于该过滤后口径（详见 §5.4、§5.6 与 §10.1）。

### 6.3 录入/编辑弹窗状态流（`ScoreFormDialog`）

- **打开初始化**：`[open]` effect 在打开时通过 `latestPropsRef` 读取最新 props 初始化表单（避免父组件普通重渲染清空用户脏表单），清空字段错误、错误详情与提交中标志。新增默认值：`student_id: null`、`subject_id: null`、`class_id: defaultClassId || classes[0]?.id || null`、`score: 0`、`exam_type: DEFAULT_EXAM_TYPE`、`exam_date: ''`、`semester: semesters[0]?.name || ''`；编辑回填 `editingRow` 全部字段，`exam_date` 截前 10 位以适配日期输入框。
- **科目联动**：表单科目加载目标班级 `subjectClassId` 为「已选学生的 `class_id`」（未选学生时为 `null`，不后台预拉班级科目，避免无谓请求与闪烁）。科目下拉禁用条件为 `!values.student_id || loadingSubjects`。加载成功时：新建模式下若当前已选科目不在新班级成绩相关科目内则清空 `subject_id`；编辑模式下绝不清空回填科目（与旧版只在非编辑态监听学生变化清科目的行为一致），若回填科目不在当前选项列表中则额外渲染一个显示科目名称的 `<option>` 保证下拉显示正确名称。若 `ensureClassScoreSubjects` HTTP 失败（reject）则进入 `.catch`：保留当前已选的 `values.subject_id` **不清空**、`setSubjectOptions([])`（已选科目仍由 fallback `<option>` 显示）、`loadingSubjects` 复位，并内联显示 `extractErrorDetail(err) ?? t('loadClassSubjectsFailed')`，不 `toast.error`。
- **字段校验与提交**：学生、科目、学期必填与分数范围错误以 i18n key 存于 `fieldErrors`，经 `FormField error` 显示在对应字段下方（不发 toast）。提交按钮 `type="submit"` 配合 `Dialog` 的 `onSubmit` 表单提交，防重复提交（`submitting` 守卫）。
- **API 执行与错误归属**：弹窗的 `onSubmit` prop 指向页面的 `handleSubmitScore`：
  - **编辑**：先检查原 `editingRow.exam_date` 非空而表单 `exam_date` 被清空的情况——后端 `update_score` 对 `None` 日期跳过更新、无法把非空日期清空为 NULL，前端明确 `toast.warning(t('examDateClearUnsupported'))`（「后端不支持清空考试日期，请重新选择具体日期后再保存」）并抛出携带该 `detail` 的错误，使弹窗内联展示同一文案、阻止静默假成功（不发 PUT）。否则用 `buildUpdateScorePayload(formData, editingRow)` 计算增量 diff：未改字段不发；若场次键（`subject_id`/`exam_type`/`exam_date`）有变更且 `score` 也变更，因后端在更新场次字段前按旧场次满分校验分数，前端**顺序执行两次 PUT**——第一次 `updateScore(id, 去掉score后的diff)`，第二次 `updateScore(id, { score })`，两次都 resolve 才执行一次 `toast.success(t('updateScoreSuccess'))`；若第二次 PUT 失败，错误直接抛回弹窗内联显示后端 detail（不弹第一次的成功 toast、不关弹窗）。其余情况（如仅改分数、仅改学期）diff 非空时单次 PUT diff；diff 为空时不发 PUT，直接按成功处理。编辑成功后递增 `reloadToken` 重拉列表（后端 PUT 响应现已带真实 `full_score`，前端仍统一重拉对齐列表行）。
  - **新增**：调 `createScore(buildCreateScorePayload(...))` 后 `toast.success('创建成功')` 并递增 `reloadToken`。
  - **统一错误归属**：页面函数不 catch API 错误，直接把 rejected promise 抛回弹窗：弹窗 `try/catch` 统一设置内联 `errorDetail`（`extractErrorDetail(err) ?? t('saveFailedFallback')`）并保持弹窗打开，成功后才 `onOpenChange(false)`。后端 400/403 详情只在弹窗内联持久展示一次，不产生双份错误，也不重复 `toast.error`。

### 6.4 批量导入弹窗状态流（`ScoreBatchImportDialog`）

- **表单字段与初始值**：班级（`null`，placeholder 选择班级）、考试类型（默认 `DEFAULT_EXAM_TYPE` 即期中考试，5 项原生下拉）、考试日期（`''`）、学期（`''`，必填）、文件输入（原生 `<input type="file">`，`accept=".csv,.xlsx,.xls"`）。说明区为 6 条有序列表，除旧版 5 条提示外补充第 6 条场次满分物化说明（`importTipMaterialize`），其中第 3 条提示为「成绩须在 0 到本场生效满分之间（默认满分 100）」，与动态满分口径一致。
- **重置与切班**：打开时 `[open]` effect 重置全部表单、解析结果、错误提示、文件输入值并递增 `parseSeqRef`。切换班级时清空已解析 `scoreList`、预览文本 `scoreData`、解析摘要和导入结果，原地清空文件输入 `value`（不通过改 `key` 重挂载节点，保持 DOM 引用稳定）并预拉新班级成绩相关科目；预拉失败时 `.catch` 内联 error 显示 `extractErrorDetail(err) ?? t('loadClassSubjectsFailed')`（不产生未处理 rejection）。
- **文件解析**：`handleFileChange` 先用 `parseSeqRef` 防乱序覆盖，依次检查：未选班级 → `showWarning`（同时 `toast.warning` 与内联 warning Alert）并清空文件输入；扩展名非 `.csv/.xlsx/.xls`（大小写不敏感）→ 不支持文件类型警告。随后把 `ensureClassScoreSubjects(classId)` 放在**独立的 try/catch** 中：HTTP 失败时内联 error 显示 `extractErrorDetail(err) ?? t('loadClassSubjectsFailed')` 并清空文件输入，绝不误报为「无成绩相关科目」；仅请求成功且返回空数组时才走 `showWarning(t('noScoreSubjects'))`。再调用 `readScoreImportFile` 解析：解析返回 `!parsed.ok` 时按三种 `reason` 映射本地化警告；解析抛异常时内联 error Alert（`extractErrorDetail(err) ?? t('parseFailed')`）。成功则写入 `scoreList`、只读 `Textarea` 预览（label 为「数据预览」）、`data-testid="parse-summary"` 摘要行并 `toast.success` 该摘要。
- **提交导入**：`handleImport` 首行 `if (loading) return` 防重入，依次校验班级、学期、`scoreList` 非空（未满足时 `showWarning` 警告且不发请求）。通过后先快照 `const submitted = scoreList`，用 `buildBatchImportPayload` 把 `submitted` 映射为 `{ scores: [...] }` 调 `batchCreateScores`（统一走 `apiClient`）。
- **结果反馈（区分行级可重试错误与整批/回滚/解析错误）**：HTTP 200 后计算 `failedCount = result.failed > 0 ? result.failed : errors.length`（避免明细 Alert 标题出现「导入失败 0 条」而正文有错误），并调用 `onImported(result)` 刷新底层列表：
  1. **纯行级失败**（`failed > 0 || errors.length > 0`，且 `errors` 非空、每条都匹配 `/^第(\d+)行[:：]/`）：用 `extractBatchRowErrorIndices` 得到 `n - 1` 下标（去重并只保留落在 `submitted` 有效范围内的下标），把 `scoreList` 裁剪为 `submitted.filter((_, idx) => failedSet.has(idx))` 的失败行子集（**已成功的行从待重试列表移除，绝不会被重复 POST 入库**），保留弹窗不关闭；内联 warning Alert 显示 `importPartialRetrySummary`（「已成功导入 {success} 条，剩余 {failed} 条失败；再次点击导入仅重试失败行」），同时 `toast.warning(importFailedCount)`（**绝不弹 `toast.success`**），并在 `<ul><li>` 中完整列出全部 `errors` 原文。用户修正源文件问题或保留当前错误行再次点击「导入」时，POST body 只含剩余失败行，新一轮返回的行号再相对新的 `submitted` 快照计算。若返回行号全部越界导致剩余列表为空，后续点击导入只触发「请先上传文件」前置警告而不再 POST。
  2. **含非行级错误 / 回滚 / 解析汇总错误**（任一 error 不匹配行号前缀，如 `数据库错误，本次导入已回滚，未写入任何记录` 或 `JSON 解析失败: ...`；或 `failed > 0` 但 `errors` 为空）：即使 `result.success` 非零也**绝不调用 `toast.success`**；立即 `clearParsed()` 清空 `scoreList`、预览 `scoreData` 与 `parse-summary` 并清空文件输入 `value`，要求重新选择文件；`setImportResult({ ...result, failed: failedCount, errors })` 保留全部错误明细 `<li>`，内联 warning 显示 `importReselectFileRequired`（提示已清空待导入列表、需重选文件），`toast.warning(importFailedCount)`。清空后再点「导入」因 `scoreList` 为空只走前置警告而不发 POST，杜绝把已回滚或状态不明的批次盲目重发造成重复数据。
  3. **完全成功**（`failed === 0` 且 `errors.length === 0`）：`result.success > 0` 时弹一次 `toast.success(importSuccessCount)` 并 `onOpenChange(false)` 关窗；`result.success === 0` 时只 `toast.warning(importNoValidRows)` 并关窗。
  HTTP 非 2xx（如 400/403）或网络异常进入 `catch`：内联 error Alert 显示后端 `detail`（无 detail 或网络错误时显示本地化 `importFailedGeneric`「批量导入失败，请稍后重试」），保留弹窗，绝不显示原始 `Network Error`，也绝不调用 `toast.error`。本弹窗「考试类型」保持 5 项固定 `<Select>` 下拉不变（默认期中考试）。

### 6.5 年级均分录入弹窗状态流（`GradeAverageDialog`）

- **打开预填**：`semester` 初值为 `presetSemester || semesters[0]?.name || ''`（页面传入当前筛选学期），`examType` 初值为 `presetExamType || ''`（页面传入当前筛选考试类型，未筛选为空串）。打开时重置 `examDate`、手动日期、已有日期列表、行数据、错误与警告状态，并执行 `runConditionChange`。
- **条件变化与日期选择**：学期变化（立即）或考试类型变化（输入防抖 300ms / blur / Enter flush，或打开 preset 立即）触发 `runConditionChange` 时清空日期与行输入、递增 `condSeqRef` 并使在途 `loadSeqRef` 失效；两个值均非空时调 `listExamDates`，返回非空列表则默认选第一个日期（最近一场）并触发 `loadExistingFor` 拉取已录年级均分回填；返回空数组时显示「该学期+考试类型下暂无成绩记录」。若有已有日期则渲染 `RadioGroup` 供点选换日期（切换后清空旧行并重新拉该日均分），同时始终提供 `aria-label` 为「或手动选择其他日期」的日期输入框支持手选其他日期（选中非空值时更新 `examDate` 并重新拉取均分）。所有异步回调均校验序号或 `open` 状态，防止关闭后或过期的响应写入 state。
- **回填竞态保护**：`loadExistingFor` 支持保留脏值模式——弹窗初次自动选中最近日期触发的加载不会清空 `dirtyIdsRef` 或重置当前 `rows`，若用户在接口返回前已经手动改过某科分数，`dirtyIdsRef` 记录该科目并在合并时保留用户输入；而用户主动切换单选日期或手动输入新日期时会清空脏标记并重置行再回填新场次的已存均分。
- **空态分支**：`rows.length === 0` 时，`ready` 为假显示「请先选择学期、考试类型和考试日期」，`ready` 为真（条件齐但科目列表为空）显示「该班级暂无成绩相关科目」。条件齐但有科目行时展示科目、默认满分、年级平均分三列表格，加载中显示 `<LoadingState>`。
- **保存后联动与删除**：保存按 §5.5 的非空 upsert + 清空行串行 DELETE 执行，全部成功后只弹一次成功 toast、调用一次页面传入的 `onSaved`（递增 `gradeAvgReloadToken`）并关闭弹窗；页面的年级均分卡 effect 监听 `gradeAvgReloadToken` 重新查询最近一场均分并更新卡片显示。任一步失败重新拉 `listGradeAverages` 对齐行与 `id`、内联展示错误并保持弹窗打开。

### 6.6 批量删除弹窗状态流（`ScoreBatchDeleteDialog`）

- **初始与预览**：打开时重置为 `class_id: null, semester: '', exam_type: '', exam_date: '', subject_id: null`、`previewCount = null`、`confirmText = ''`。预览 effect 在 `[open, classId, semester, subjectId, examType, examDate, t]` 变化时立即把 `previewCount` 和 `confirmText` 清空（与旧版 `preview` 函数一致，防止拿旧条件的确认串删新条件的数据）；无 `classId` 直接 return 不发请求；有班级则设置 300ms `setTimeout` 调 `batchCountScores(buildBatchConditionParams(...))`，清理函数同时 `clearTimeout` 并置 `cancelled` 防止过期响应覆盖。
- **显示与禁用门槛**：有班级时显示预览区，统计中显示「正在统计命中条数...」，拿到结果后单行文本显示「当前条件将删除 {count} 条成绩记录」。仅当 `previewCount !== null && previewCount > 0` 时渲染「确认输入」输入框（placeholder 提示输入 `DELETE`）。`canSubmitBatchDelete` 要求 `classId` 真值、`previewCount > 0`、`confirmText === 'DELETE'`（常量 `BATCH_DELETE_CONFIRM_TOKEN`）且 `!deleting` 才启用确认按钮，因此预览为 0 条或统计失败时确认输入隐藏、按钮保持禁用。确认按钮文案为 `确认删除 {count} 条`（`previewCount` 为 `null` 时按 `0` 显示）。
- **执行删除**：点击确认再次用当前 state 校验门槛后调 `batchDeleteScores`（与预览完全相同的一组参数），成功 `toast.success(res.message)`、调用 `onDeleted`（页面重拉列表）、关闭弹窗；失败在弹窗内联 error Alert 显示 `detail`（兜底 `batchDeleteFailed`），不关闭弹窗、不 `toast.error`。

### 6.7 跳成绩分析 `/analysis` 的 query 契约

`handleOpenAnalysis` 调用 `navigate(buildAnalysisUrl({ classId, semester, examType, subjectId, examDate }))`，纯函数 `buildAnalysisSearchParams` 严格按以下顺序、**仅在该值非空/真值时**附加参数：

1. `class_id`（`classId` 为真值数字时 `String(classId)`）
2. `semester`（非空字符串）
3. `exam_type`（非空字符串，中文协议值原样放入）
4. `subject_id`（`subjectId` 为真值数字时 `String(subjectId)`）
5. `exam_date`（仅当 `examDate` 非空时追加在第 5 位；未设日期时**不输出**该键，保证与原 4 键 `URLSearchParams.toString()` 结果字节级一致）

前 4 个筛选键与 `examDate` 全部为空时跳转 `/analysis`（不带 `?`）；部分非空时只带非空键。**绝不携带** `student_id`、`page`、`page_size`。在原 4 键顺序完全不变的基础上补上考试日期维度，由 `apps/web/src/features/scores/logic.test.ts` 与 `apps/web/src/features/scores/ScoresPage.test.tsx` 用键数组顺序和值双重断言。

## 7. 跨模块依赖

- **HTTP 客户端**：`apps/web/src/app/apiClient.ts` 导出 `apiClient`（底层由 `packages/shared/src/http.ts` 的 `createHttpClient` 创建，`baseURL: '/api'`、超时 10000ms、请求拦截器注入 `Authorization: Bearer <token>`）。响应拦截器直接返回 `response.data`；错误分支规则：
  - 有 HTTP `response` 时：取非空字符串 `response.data.detail` 作为错误文案，否则用 `'Request failed'` 哨兵；401 额外触发 `onUnauthorized`（`apiClient.ts` 中清理 localStorage 会话键与内存态并跳 `/login`）；随后调用 `onError` 一次。
  - 无 `response`（网络失败/超时）时：以 `'Network error'` 哨兵调用 `onError`。
  - `apiClient.ts` 的 `onError` 把 `'Request failed'` 映射为 `common:requestFailed`、`'Network error'` 映射为 `common:networkError` 后执行 `toast.error` **一次**。
  - 因此本 feature 的规则是：`api.ts` 不做 try/catch 包装、所有组件/页面禁裸 `axios` 或 `fetch`、feature catch 内不再 `toast.error`（避免双 toast），只用 `extractErrorDetail` 提取 `response.data.detail` 做内联 `<Alert>`；取不到 `detail`（例如 `detail` 是 FastAPI 校验错误数组或网络错误）时用本模块语言文件里的本地化兜底 key。
- **UI 组件与反馈**：全部来自 `@teacher-desk/ui`（`Alert, Badge, Button, Card, Dialog, Empty, FormField, Input, InputNumber, LoadingState, PageHeader, Pagination, RadioGroup, Select, Table, TBody, TD, TH, THead, TR, Textarea, confirmDialog, toast`），图标来自 `lucide-react`。样式仅使用 Tailwind 语义 token（`bg-card`、`text-foreground`、`text-muted-foreground`、`border-border`、`bg-primary`、`text-primary`、`text-destructive` 等），分数数值使用 `tabular-nums`，不使用渐变色或旧版样式选择器。
  - `FormField` 仅在 `children` 为单个非 Fragment React element 时通过克隆注入 `id`：`ScoresPage` 主筛选、`ScoreFormDialog`、`GradeAverageDialog`（外层容器用 `<div className="w-44">`）、`ScoreBatchDeleteDialog` 的「考试类型」均为 `<Input list={...}>` 加 `<datalist>`，统一将 `<datalist>` 放到 `<FormField>` 外的包裹 `<div>` 中，保证 `<label htmlFor>` 正确关联输入框且 `id` 稳定（`useId()`）。
  - `Dialog` 传 `onSubmit` 时内部用 `<form onSubmit>` 包裹内容与 footer，提交按钮需 `type="submit"`，其余按钮显式 `type="button"` 避免误触提交。
- **Excel 与 i18n**：
  - `downloadExcel` 与 `readExcelRows` 来自 `@teacher-desk/shared`（实现位于 `packages/shared/src/excel.ts`）。导出与模板下载统一走 `downloadExcel`（不直接调 `XLSX.writeFile`），便于统一列宽/下载实现与测试 mock；CSV 字符串解析用 `xlsx` 的 `XLSX.read` 保留 `raw` 字符串。
  - 文案使用 `useTranslation('scores')`，跨域通用按钮与提示使用 `t('common:...')`（共引用 11 个 key：`actions, batchDelete, cancel, confirm, delete, deleteSuccess, edit, import, info, loading, saveSuccess`，均已核对存在于 `packages/i18n/src/locales/zh-CN/common.json` 与英文对应文件）。日期时间显示用 `@teacher-desk/i18n` 的 `useFormatters().formatDateTime`，格式化结果为空时显示 `-`。
  - `scores` 命名空间 JSON 由 `packages/i18n/src/i18n.ts` 的 `import.meta.glob('./locales/*/*.json', { eager: true })` 自动聚合，无需修改 i18n 入口代码；ICU 消息格式化由 `i18next-icu` 处理，参数统一用简单占位符（如 `{count}`、`{fullScore}`、`{subjects}`），不用 `_one` / `_other` 复数后缀。
- **与兄弟切片的关系**：
  - 科目模块在其目录内提供了一个模块级共享的班级科目 hook（参见 [科目管理模块文档](../subjects/README.md)）。本模块严格遵守「不 import 兄弟 feature 内部模块」纪律，未跨目录 import 该 hook，而是自带实例级 `apps/web/src/features/scores/hooks/useScoreSubjects.ts`（同样请求 `GET /api/subjects/class/{class_id}` 并过滤 `is_score_related`）。这避免了模块级可变缓存在测试间或并行弹窗间互相污染。
  - 本模块与成绩分析切片（`/analysis`）仅通过 URL query 耦合（原 4 键 `class_id, semester, exam_type, subject_id` 及非空时的 `exam_date`，出站携带 `exam_date` 对分析页已有筛选逻辑向后兼容、多一个精确日期条件），不 import 其组件或纯函数；与批量导入/考试类型满分配置页通过后端共享数据（`ExamTypeFullScore`、`ClassSubject.is_score_related`）协同，无代码级耦合。

## 8. 测试与验收

### 8.1 严格 TDD 命令与真实结果

所有测试均在仓库根目录用同一条严格 vitest 命令执行（不跑裸 `npx vitest run`，不跑 `packages/i18n` 测试，单线程串行，`--reporter=default` 覆盖默认 junit reporter 以免在仓库根生成 `junit-frontend.xml`）。当前 Review Fix Round 1 的 10 文件命令为：

```bash
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/scores/api.test.ts apps/web/src/features/scores/logic.test.ts apps/web/src/features/scores/excelSchema.test.ts apps/web/src/features/scores/locales.test.ts apps/web/src/features/scores/hooks/useScoreSubjects.test.ts apps/web/src/features/scores/components/ScoreFormDialog.test.tsx apps/web/src/features/scores/components/ScoreBatchDeleteDialog.test.tsx apps/web/src/features/scores/components/ScoreBatchImportDialog.test.tsx apps/web/src/features/scores/components/GradeAverageDialog.test.tsx apps/web/src/features/scores/ScoresPage.test.tsx
```

#### 首轮实现记录（9 文件 98 例，历史快照）

- **RED（首轮实现与语言 JSON 落盘前运行）**：退出码 `1`，日志保存在 gitignored 本地文件 `.cache/task9-red.txt`。真实输出统计：`Test Files  9 failed (9)`、`Tests  5 failed (5)`、`Duration  17.97s`。其中 8 个测试文件因实现模块尚不存在报 `Failed to resolve import`，只有 `locales.test.ts` 完成收集且 5 个用例全部失败。
- **GREEN（首轮实现完成后运行）**：退出码 `0`，日志 `.cache/task9-green.txt`，`Test Files  9 passed (9)`、`Tests  98 passed (98)`、`Duration  44.08s`，`act(` 出现次数为 `0`（首轮 GREEN 中间过程曾修复 6 例失败与 8 处 `act(...)` 警告，属首轮过程记录）。

#### Review Fix Round 1 记录（10 文件 129 例，当前真实状态）

- **修复前基线**：同一严格命令（9 文件）复跑退出码 `0`，`Test Files  9 passed (9)`、`Tests  98 passed (98)`，日志 `.cache/task9-fix1-baseline.txt`，无 `junit-frontend.xml`。
- **RED（实现代码与语言 JSON 修改前运行）**：
  - 首轮全量 RED（10 文件，共 128 例，当时 `excelSchema.test.ts` 尚未追加含字面 U+FFFD 的 UTF-8 用例）：退出码 `1`，`Test Files  7 failed | 3 passed (10)`、`Tests  32 failed | 96 passed (128)`、`Duration  288.69s`，日志 `.cache/task9-fix1-red.txt`。32 个失败全部为 `AssertionError` 或 `TestingLibraryElementError` 业务断言失败（如参数缺 `exam_date`、PUT body 仍为 5 键、考试类型 tagName 仍为 `SELECT`、切班发出新旧组合请求、失败未 reject、无串行 DELETE 等），无语法错误或模块导入失败；`act(` 计数为 `0`，根目录无 `junit-frontend.xml`。
  - M-5 补充 RED（新增「UTF-8 CSV 含合法字面 U+FFFD 不得误判回退 GBK」用例后单跑 `excelSchema.test.ts`）：退出码 `1`，`Test Files  1 failed (1)`、`Tests  1 failed | 10 passed (11)`、`Duration  23.84s`，日志 `.cache/task9-fix1-red-m5.txt`，失败为 `expect(result.ok).toBe(true)` 收到 `false` 的业务断言（旧启发式把含 U+FFFD 的 UTF-8 误判回退 GBK 产生乱码表头）。该用例另对 GBK 混淆短字节片段 `[0xD1, 0xA7]` 断言非 fatal UTF-8 无 `\ufffd`，并如实断言含 `BA C5` 的完整 GBK CSV 在 `fatal: true` 下抛错、导入回退 GBK 成功。
  - 两轮失败用例按测试标题去重后对应最终 129 例测试集的 RED 账目为 **33 failed / 96 passed（合计 129 例）**。
  - RED 后唯一改动的测试内容是自写 mock 夹具笔误自洽修正：`ScoreBatchImportDialog.test.tsx` 行号重试用例第 2 轮返回的 `submitted` 为 `['002', '004']`，若要表达第 2 行 `'004'` 仍失败（对应第 3 次 POST 只提交 `['004']`），mock 错误文案应为 `'第2行: 错误B仍未通过'` 而非 `'第1行'`；该修正未放宽任何预期请求次数或 payload 断言。I-2 中旧断言 `expect(raw).not.toContain('exam_date')` 按任务裁决改写成有日期时精确含 `exam_date=2026-10-10`、无日期时严格不含 `exam_date` 键（无日期中间步骤仍断言键数组严格等于 `['semester', 'exam_type']`），且已先经 RED 验证失败。
- **GREEN（实现完成后运行）**：同一严格 10 文件命令退出码 `0`，最终结果 `Test Files  10 passed (10)`、`Tests  129 passed (129)`、`Duration  70.35s`（首次实现后全绿一轮为 `Duration 97.29s`，随后 placeholder key 复用与失败标题计数微调后复跑仍 `129 passed (129)`），日志 `.cache/task9-fix1-green.txt`；`act(` 出现次数为 `0`，无 `stderr` 警告块，仓库根目录不存在 `junit-frontend.xml`。

### 8.2 用例分布与覆盖点

| 测试文件（完整路径见 §3 表） | 用例数 | 覆盖重点 |
|---|---|---|
| `apps/web/src/features/scores/api.test.ts` | 11 | 20 个 API 函数的精确 method/URL/query/body（含 PUT 场次满分为 `null` body + query） |
| `apps/web/src/features/scores/logic.test.ts` | 21 | 满分四层优先级与校验边界、创建与增量更新 diff payload、列表/导出/批量条件参数、DELETE 门槛、得分率分档、统计、最近一场、均分提交项与负数判断、科目过滤、`/analysis` query 原 4 键顺序加非空 `exam_date`（含无日期字节一致与部分键用例）、考试类型 label 映射、姓名补全 |
| `apps/web/src/features/scores/excelSchema.test.ts` | 11 | 模板/导出/列映射与忽略列、三种失败 reason、`.xlsx` 与 UTF-8 BOM CSV 保 `'001'`、GBK CSV 解码、GBK 混淆短字节非 fatal 无 `\ufffd` 事实与完整 GBK `fatal` 抛错回退、含字面 U+FFFD 的 UTF-8 CSV 严格解码不误回退 GBK、正常无 BOM UTF-8 中文 CSV 不误回退 |
| `apps/web/src/features/scores/locales.test.ts` | 5 | 扁平 key 100% parity 与非空字符串、ICU 参数名与类型一致、无 `_one`/`_other`、英文无汉字非裸 key、全 key ICU 编译与格式化冒烟、运行时 `i18n.t('scores:...')` 双语插值、`listSeparator` |
| `apps/web/src/features/scores/hooks/useScoreSubjects.test.ts` | 2 | 班级科目 HTTP 失败 `ensureClassScoreSubjects` reject 原错误对象且不写缓存、允许后续重试成功；`allSubjects` 字典晚到时缓存项 `full_score` 由 `null` 刷新为字典值且不额外发 HTTP |
| `apps/web/src/features/scores/components/ScoreFormDialog.test.tsx` | 12 | 默认值与科目禁用、只列成绩相关科目、换班清失效科目、编辑回填与满分优先级、`sessionScores` 未命中时远程查 `/scores` 精确过滤目标日期满分 160 放行 130 分（参数不含 `exam_date`）、仅他日期行不误用而回落类型默认 150 拦截 155、科目接口 reject 保留已选 `subject_id` 并内联 detail、范围校验/提交/400 内联/重开重置 |
| `apps/web/src/features/scores/components/ScoreBatchImportDialog.test.tsx` | 16 | 模板与解析各分支、导入前置校验、部分失败保留明细、首次 3 行成功 2 失败 1 后第二次 POST 仅含原失败行且第二次才弹成功 toast 关窗、多轮重试行号相对每轮新 `submitted` 计算、含回滚文案与 JSON 解析错误的非行错误不弹成功 toast/清空待导入列表与预览/再点导入不再 POST、科目加载失败显示 `loadClassSubjectsFailed` 而非无成绩科目、HTTP 错误内联与重开重置 |
| `apps/web/src/features/scores/components/GradeAverageDialog.test.tsx` | 13 | preset 回填、条件与日期交互、考试类型 `<Input list>` 自定义「折算考试」连续输入不逐字请求且防抖后仅查 1 次、清空有 `id` 的行触发对应 `DELETE` 而 `0` 保留在 POST `items`、全清空跳过 POST 且两 DELETE 严格串行、DELETE 失败重拉均分对齐行与 `id` 且不报成功不关窗、上限 300 通过而 301/999 拦截不发 POST、负数与 400 分支、重开重置 |
| `apps/web/src/features/scores/components/ScoreBatchDeleteDialog.test.tsx` | 7 | 未选班禁用、300ms 防抖与参数、考试类型 `<Input list>` 带 5 候选与自定义「折算考试」传入 `batch-count`、`DELETE` 门槛、执行与失败内联、重开重置 |
| `apps/web/src/features/scores/ScoresPage.test.tsx` | 31 | 首屏字典与参数、入站合法 `class_id`/`semester` query 首次请求即生效且只发 1 次列表请求、非法 `999`/未知学期/`abc` 忽略、主筛选自定义「折算考试」与清空、切班不产生「新班级+旧科目」组合请求且科目接口失败中止切班保留科目并提示、仅改学期单 PUT diff、类型+分数两次有序 PUT 均成功后才弹 1 次 toast、第二次 PUT 失败内联 detail 无成功 toast、清空非空考试日期拦截不发 PUT、编辑仅改分数只发 `{ score }`、考试日期跨页全量 `page_size:1000` 拉取本地切片与 `total=12`、翻页零额外 HTTP、无匹配日期 `<Empty>` 与「共 0 条」一致、均分卡只查 `examDate` 场次、导出含日期时全量过滤导出且不带 `exam_date`、第 2 页删唯一一行回退第 1 页、跳 `/analysis` 含 `exam_date` 键顺序等 |

测试基建约定：页面与弹窗测试统一使用 `tests/frontend/setup.tsx` 的 `renderWithProviders`（内置 MemoryRouter、QueryClientProvider、I18nextProvider、FeedbackHost）；`apiClient.get/post/put/delete` 用 `vi.spyOn` 替换后绕过真实 axios 拦截器，`@teacher-desk/ui` 的 `toast`（及页面测试的 `confirmDialog`）替换为 `vi.hoisted` mock，因此 `expect(toastMock.error).not.toHaveBeenCalled()` 可直接证明本模块未额外弹错误 toast；`@teacher-desk/shared` 只 mock `downloadExcel`、保留真实 `readExcelRows`。`afterEach` 均执行 `vi.restoreAllMocks()` 并清理 mock 状态与登录态。

### 8.3 i18n 与类型检查真实结果

- **i18n 静态检查**：运行 `node scripts/i18n_check.mjs --scope apps/web/src/features/scores`，输出 `[i18n:check] Checked 11 source files: OK (0 violations)`，退出码 `0`。（目录内共 12 个非测试源码文件，脚本对 `excelSchema.ts` 协议白名单等按其内置规则豁免计数，实际以脚本输出 11 个检查文件为准。）
- **语言文件规模与质量**：`zh-CN/scores.json` 与 `en-US/scores.json` 各 **117** 个扁平 key，键名集合完全一致（首轮 112 个 + Review Fix Round 1 双向同步新增 5 个：`examDateClearUnsupported`、`gradeAvgRangeError`、`importPartialRetrySummary`、`importReselectFileRequired`、`loadClassSubjectsFailed`，均为字面 `t(...)` 调用、ICU 参数一致）。用 Node 只读脚本扫描全部 12 个非测试源码文件实测：字面 `t('...')` 直接引用去重为 **105** 个 key，另有 **12** 个 key 仅作为映射表值或函数返回的错误/reason 字符串经变量传入 `t(...)`（4 个表单必填错误 key `studentRequired/subjectRequired/scoreRequired/semesterRequired` + 3 个导入解析原因 key `missingStudentNoColumn/noMatchedSubjectColumns/noDataInFile` + 5 个考试类型 label key `examTypeMidterm/examTypeFinal/examTypeMonthly/examTypeQuiz/examTypeMock`）；`scoreRangeError` 同时有字面与动态返回路径（故含动态传参路径的 key 共 13 个，`105 + 12 = 117`）。并集核对 **117 个 key 全部被引用（`unused: []`）且全部存在（`missing: []`）**，无死 key（原仅用于旧考试类型下拉的 `selectExamTypePlaceholder` 已复用为年级均分考试类型输入框 placeholder）、无缺失 key；英文文案不含汉字、不等于 key 名、ICU 参数名与两侧一致；无 `_one` / `_other` 后缀。`common:*` 引用仍为 `actions, batchDelete, cancel, confirm, delete, deleteSuccess, edit, import, info, loading, saveSuccess` 共 11 个 key，均存在于中英文 `common.json`。按纪律未运行 `i18n:extract` 与伪语言构建脚本，留待 Task 15 统一执行。
- **TypeScript 检查**：`apps/web/src/features/scores` 自有文件在 `npx tsc -p tsconfig.json --noEmit` 下的错误数恒为 **0**（日志见 `.cache/task9-fix1-tsc-pre.txt` 与 `.cache/task9-fix1-tsc.txt`）。首轮文档曾写「全仓命令退出码为 `2`（`dashboard/chartOptions.ts` 1 处）」，那只是首轮实现并行开发期的历史快照——该处后续已由对应切片修复，controller 在本修复轮前也核实过全仓 `tsc` 为 `exit 0`（见 `progress.md` 记录）。本修复轮执行期间全仓 `tsc` 处于多代理并行写入状态，多次复跑的全仓退出码 `2` 均来自**其他正在并行编辑的切片**（如 `homework` 编辑中途的瞬时未定义符号、`notifications`/`points` 测试文件的 `AxiosRequestConfig` 类型收窄在途错误），中间复跑曾见 `notifications`/`points` 测试共 3 处并行在途错误（日志曾写入 `.cache/task9-fix1-tsc.txt`），随后全部重跑记录见 `.cache/task9-fix1-tsc-pre.txt`；本模块未改动也不代为修改其他切片文件。全部实现与文档完成后最终复跑 `npx tsc -p tsconfig.json --noEmit` 已覆盖写入 `.cache/task9-fix1-tsc.txt`：**全仓退出码 `0`、输出为空（0 错误，含本模块 0 错误）**。
- **文档自检与未运行项**：按任务约束未运行后端 pytest、未运行 Python 文档链接检查脚本（仓库 `scripts` 目录当前也不存在该脚本，由 Task 15 统一处理）。本 README 所有 Markdown 相对链接与反引号标注的仓库文件/目录路径均用 Node 只读脚本逐项验证真实存在，结果记录于任务报告 `.superpowers/sdd/2026-12-29-domain-monorepo-react-refactor/task-9-report.md`。

## 9. 常见修改指南

- **增删常用考试类型或改默认考试类型**：改 `apps/web/src/features/scores/constants.ts` 的 `COMMON_EXAM_TYPES` / `DEFAULT_EXAM_TYPE`（中文协议值必须与后端 `app/modules/scores/service.py` 的约定一致，不能翻译），同步维护 `EXAM_TYPE_LABEL_KEYS` 与两个 `scores.json` 的 `examType*` 文案，并在 `logic.test.ts` / `locales.test.ts` 更新对应断言。
- **新增或修改界面文案**：只改 `packages/i18n/src/locales/zh-CN/scores.json` 与 `packages/i18n/src/locales/en-US/scores.json`（保持字母序和扁平 key），中英文同时加同名 key、ICU 占位符同名同类型，不加 `_one`/`_other`。禁止在组件里写硬编码中文、`t(...) +` 拼接或写死顿号（列表连接统一用 `.join(t('listSeparator'))`）。改完跑 `locales.test.ts` 与 `node scripts/i18n_check.mjs --scope apps/web/src/features/scores`。
- **后端列表接口新增筛选参数（例如原生支持 `exam_date` 或关键词）**：修改 `ScoreListParams`（`types.ts`）与 `buildScoreListParams`（`logic.ts`）支持对应参数，将 `ScoresPage.tsx` 的 `examDate` 分支改回服务端单页查询（移除 `examDate` 非空时的 `fetchAllScoresPages` 全量拉取与本地 `slice` 分页，合并回服务端分页 effect 并恢复分页器 `total` 取接口 `total`），导出也改为直接传 `exam_date`，同步更新 `api.test.ts`、`logic.test.ts`、`ScoresPage.test.tsx` 的参数断言，并修订 §6.2 与 §10。
- **接入场次满分精确预填**：目前采用「`sessionScores` 本地精确匹配优先，未命中用 `listScores` 按班/科/类型拉取再按 `exam_date` 精确过滤」的方式推断场次满分（见 §5.3）。若后端将来提供 `ExamFullScore` 场次满分只读列表接口，在 `api.ts` 增加封装并直接查询该场次实例满分传给 `ScoreFormDialog`（或扩展 `resolveEffectiveFullScore` 入参），替换基于成绩行反推满分的方式。任何情况下都不要放宽后端权威校验的假设：前端校验只是体验层预检，后端 400 `detail` 始终要在弹窗内联展示。
- **调整导入模板或列映射规则**：协议中文常量与解析映射只改 `excelSchema.ts`，同步更新 `excelSchema.test.ts`；界面提示语（说明列表、警告与成功摘要）改 `scores.json`。弹窗中的 `inputRef.current.value = ''` 原地清空方式不要改成修改 React `key` 重挂载，以免外部或辅助函数持有旧 input 引用失效。
- **调整批量删除安全门槛**：改 `canSubmitBatchDelete`（`logic.ts`）与 `BATCH_DELETE_CONFIRM_TOKEN`（`constants.ts`）；300ms 防抖、切换条件即清空 `confirmText` 的逻辑位于 `ScoreBatchDeleteDialog.tsx`，这两项都属于防误删保护，改动需同步补测试。
- **维护 `ScoreFormDialog` 的提交契约**：页面 `handleSubmitScore` 必须让 API 错误继续 reject（不要 catch 后吞掉），由弹窗统一负责内联错误展示与决定何时关闭；若未来改用 TanStack Query mutation，同样应让 mutation promise reject 回弹窗的 `onSubmit`，避免「弹窗以为成功而关闭、实际请求失败」。
- **验收复跑**：只运行 §8.1 给出的 10 个测试文件严格命令，另加 `tsc`（先看本模块 `features/scores` 是否 0 错误，并区分并行目录瞬时错误）与 `i18n_check --scope`；不要单独运行全量裸 vitest 或 `i18n:extract`，也不要去掉 `--reporter=default` 而在根目录生成 `junit-frontend.xml`。

## 10. 已知边界

1. **考试日期筛选采用前端全量拉取+本地分页（规模上限与性能边界）**：`GET /api/scores` 仍不支持 `exam_date` 查询参数，前端请求参数绝不发送 `exam_date`。当 `examDate` 非空时，页面以 `page_size: 1000` 循环拉取符合其余筛选的全部页（`total` 为有限数字时按 `collected.length >= total` 终止或空页终止，未知 `total` 时按短页终止；最大页数保护 `MAX_FULL_FETCH_PAGES = 50`，即最多拉取 50,000 行），然后按 `exam_date` 前 10 位过滤并在前端切片分页。因此分页器 `total` 与总页数按过滤后的真实条数显示（无匹配时显示 `<Empty>` 与「共 0 条」），本地翻页和改 `pageSize` 不再发 HTTP，均分卡最近一场与导出也都基于该日期过滤后的集合。残留边界：若符合筛选的总数据量超过 50,000 行，超出 50 页的数据不会被拉入过滤与导出；全量拉取首次加载比单页请求慢且请求数随总页数增长。彻底消除该限制需后端原生支持 `exam_date` 查询参数。
2. **未设考试日期时导出上限为前 1000 条**：未设置 `examDate` 时导出参数仍为 `page: 1, page_size: 1000` 单页拉取（与后端 `page_size` 最大 1000 及旧版一致），符合筛选的记录超过 1000 条时只导出按 `created_at` 倒序的前 1000 条；设置了 `examDate` 时导出按第 1 条的全量分页循环拉取（受 50 页保护上限约束）并按日期过滤，不受单页 1000 条截断。
3. **录入弹窗场次满分提示的数据来源仍有边界**：后端只提供场次满分的写接口（`PUT`/`DELETE /api/analytics/exam-full-score`），没有直接列出 `ExamFullScore` 的只读接口，满分实例值只能从 `ScoreResponse.full_score` 反推。`ScoreFormDialog` 现在先查传入的 `sessionScores`，未命中再调 `listScores`（`page: 1, page_size: 1000`）拉该班/科/类型前 1000 行并精确过滤目标 `exam_date`（因此跨分页但排在列表前 1000 条内的场次满分已能正确命中）；但若目标场次设置过手工满分实例却**尚无任何学生成绩行**，或该班科类型总记录超过 1000 条且目标日期行落在第 1000 条之后，远程查询仍查不到该日期行，满分提示与客户端预检回落「考试类型默认 → 科目默认 → 100」。远程兜底请求失败时静默回落默认链（不额外弹错误）。最终拦截始终以后端写入校验为准，不一致时后端 400 `detail` 内联显示在弹窗内。
4. **后端编辑成绩的日期清空与两步更新边界**：后端 `update_score` 对 `exam_date` 为 `None` 的处理是跳过更新（非 SQL 置 NULL），因此不支持把原本非空的考试日期清空为 NULL；前端对「原非空日期被清空」明确拦截并提示 `examDateClearUnsupported`（内联 + `toast.warning`，不发 PUT），用户如需改场次必须选择新的具体日期（`YYYY-MM-DD`），新日期变更本身后端支持正常更新。`PUT` 成功响应已由后端补齐真实 `full_score`（不再是 `null`），前端保存后仍重拉列表统一刷新行。`update_score` 先在旧场次上下文做分数范围校验、后更新 `exam_type`/`exam_date` 的顺序仍在后端存在，前端通过「场次键与分数同时变更时拆成先 PUT 场次/学期变更字段、再 PUT `{ score }`」两次请求规避旧满分误拦；若两次 PUT 中第二次失败，第一次场次变更可能已在后端落库而分数未改，弹窗会内联显示第二次失败 detail 且不提示成功，重拉列表后可见该部分变更（非原子事务边界如实披露）。
5. **考试类型自由输入的防抖与原生 `datalist` 交互细节**：顶部主筛选、年级均分弹窗、批量删除弹窗和录入成绩弹窗的「考试类型」均已使用 `<Input list>` + `<datalist>`（5 个常用协议候选 + 任意自定义文本，前三个筛选/批量条件处可清空为空表示全部/不限），不再用固定 `<Select>` 限制自定义考试类型。仅**批量导入弹窗**的考试类型保持固定 5 项 `<Select>` 下拉（导入模板场次条件固定常用类型，避免手误造出非预期类型名）。注意原生 `<datalist>` 候选项在不同浏览器/测试环境下以下拉面板展示，自动化测试与用户键入均走输入值本身；`GradeAverageDialog` 考试类型输入有 300ms 防抖，若用户输入自定义类型后立刻点击保存，而防抖尚未触发或 `listExamDates` 尚未返回新场次的 `examDate`，保存按钮因 `ready` 为假保持禁用直到条件就绪（`preset` 初始打开不防抖、立即加载）。学生/学号筛选仍用 `student_id` 下拉（选项文本为姓名加学号）而非自由文本模糊搜索——因为 `GET /api/students` 只支持 `name` 参数而不支持学号关键词参数，下拉直接复用后端原生支持的 `student_id` 参数；学生字典一次拉取上限 1000 人（`STUDENT_DICT_PAGE_SIZE`），可访问学生超过 1000 人时超出部分不出现在下拉中（录入弹窗学生下拉同受此限）。
6. **年级均分卡「最近一场」的作用域**：未选科目时卡片隐藏。选中科目后，未设考试日期筛选时「最近一场」从服务端当前页 `scores` 计算（与旧版基于当前列表行计算一致），若当前页恰好不含该科目成绩行则显示待录入且不请求 `/api/scores/grade-averages`；设置了 `examDate` 筛选时，由于前端已拉取符合其余筛选的全量行，「最近一场」在按该日期过滤后的 `filteredAllScores` 中定位，严格落在所选日期场次内查询均分。选中科目但当前展示集合内无本科成绩行时仍显示卡片与待录入入口（与旧版统计区显隐规则存在已披露差异）。
7. **批量导入与旧版的行为差异（有意改进与已知细节）**：
   - 补齐了 CSV 真实支持：旧版文件选择器声称支持 `.csv` 但代码分支拒绝 `.csv`（只解析 `.xlsx/.xls`）；本版真正支持 `.csv`（UTF-8/GBK 自动嗅探、保留前导零学号）以及 `.xlsx` / `.xls`。
   - 提示语口径更新：旧版说明第 3 条写死「成绩必须在0-100之间」，在满分非 100 时误导用户；本版改为「成绩须在 0 到本场生效满分之间（默认满分 100）」，并新增第 6 条满分物化说明。解析失败（缺学号列、无匹配科目列、文件无数据、格式不支持、读取出错）统一用 `toast.warning` + 内联提示而非部分用 `toast.error`，保证不在本模块内触发额外 `toast.error`。
   - 科目列匹配顺序：旧版按班级成绩科目配置顺序遍历列，本版按导入文件表头列出现顺序匹配科目列；每条成绩独立展开为 `(student_no, subject_id, score)`，最终入库数据集合与预览 CSV 文本内容一致，仅 `scoreList` 数组内不同科目元素的先后顺序与旧版不同（若多行多列同时报错，后端 `errors` 中不同科目报错行的相对顺序可能随之变化）。
   - 部分失败的裁剪重试与非行错误防重发（替代旧版一律关窗或盲目重发）：旧版收到 HTTP 200 后无论失败多少都立即关窗；本版按错误形态分流——纯行级错误保留弹窗、列出全部 `errors`、内联提示已成功 X 条/剩余 Y 条失败且只把 `scoreList` 保留为失败行（重试只 POST 剩余失败行，成功行不会重复入库，期间 `onImported` 已刷新底层列表）；含非行级错误（如数据库错误回滚、JSON 解析失败或行号格式异常）时**清空待导入列表与预览并要求重选文件**，避免用户直接再点导入把已回滚或部分落库的行重复提交。明细 `<Alert>` 标题使用 `failedCount = result.failed > 0 ? result.failed : errors.length`，即使后端返回 `failed: 0` 但 `errors` 非空也不会再出现「导入失败 0 条」。行号裁剪按 `第n行` 的 `n - 1` 与 `submitted` 取交集：若后端返回了超出本次提交行数的异常行号导致交集为空，剩余列表变空后需重新选文件（再点导入不会发空 POST）。后端按 `scores` 数组下标（而非文件物理行号）编号——本模块解析时已跳过空白行与无学号行并展开多科目列，故后端 `第i行` 对应的是展开后 `submitted` 的第 `i` 条成绩记录（含同学号多科目展开项），前端按该展开数组下标裁剪与之一致。
   - 后端批量接口契约（与本轮后端并行修复对齐）：`POST /api/scores/batch` 仍用 HTTP 200 表达业务行失败；每行 `exam_date` 解析为 `date`（非法格式记行错误 `第i行: 考试日期格式错误，应为 YYYY-MM-DD`）；正常入库时 `success` 为真实入库条数；数据库 commit 失败 rollback 后返回 `{ success: 0, failed: <提交行数>, errors: [..., '数据库错误，本次导入已回滚，未写入任何记录'] }`（不泄露 SQL 原文）。前端只在 `failed === 0 && errors.length === 0` 时才弹 `toast.success`，从不单独依赖 `success` 字段判断成功。
8. **筛选变化重置页码与旧版不同**：旧版筛选下拉 `@change` 直接调 `loadScores` 不重置 `page`（可能停留在超出新结果页数的页码导致空白页）；本版按任务要求在任何筛选与 `page_size` 变化时统一重置 `page = 1`。
9. **后端权限与数据模型现状（前端未改 `app/**`，按当前后端契约对齐披露）**：
   - `POST /api/scores/grade-averages` 与 `DELETE /api/scores/grade-averages/{avg_id}` 后端仅要求 `get_current_active_user`，未做管理员或班级权限限制；本页面对所有可进入角色开放年级均分录入入口，与旧版一致，若需收紧需后端改权限。`GradeAverageDialog` 现已支持通过「清空某科已有均分输入框后保存」触发对应 `DELETE`（`id` 存在且 `avg_score === null` 才删，`0` 不删，串行执行；POST 与 DELETE 非同一事务，部分失败时前端重拉服务端均分对齐本地行与 `id` 并内联报错，用户需在最新对齐结果上确认后再次保存）。
   - `scores` 表没有同学同科同场唯一约束，单条录入与批量导入均为纯 `INSERT` 不做查重或覆盖；用户重复提交会产生重复成绩行（前端已通过导入行级裁剪与回滚清列表避免导入重试造成的非预期重复，但同一文件手动重选再导仍会新增记录）。
   - 后端 `create_score` 与 `/scores/batch` 的日期字符串入库 500、batch rollback 假 `success` 计数与 SQL 泄露、`PUT` 响应 `full_score` 为 `null` 等问题已在本轮后端并行修复中按契约解决（日期字符串解析为 `date`、非法格式明确报错、rollback 返回 `success: 0` 与固定中文错误说明、PUT 返回真实 `full_score`）；本前端按该契约实现并披露，不再把旧后端缺陷当作现状保留。
10. **班级科目缓存失效粒度与实例隔离**：`useScoreSubjects` 是组件实例级缓存（页面实例与每个弹窗实例各自一份缓存 Map，刻意不做模块级共享以避免测试与跨弹窗污染），同一次挂载期间不会自动感知其他用户在科目管理页修改的 `is_score_related` 配置（提供 `invalidateClassScoreSubjects` 方法但未绑定跨页事件）。切换班级首次会拉取最新配置；关闭页面重进创建新实例重新拉取。`allSubjects` 字典晚到时已缓存项的 `name/full_score` 会自动刷新（不再永久缓存 `full_score: null`）；HTTP 失败不写空缓存并向调用方 reject，页面与弹窗均已显式捕获处理。另外，若某历史成绩行的科目后来被取消「成绩相关」，编辑弹窗会保留其原 `subject_id` 并补显示选项，改选其他科目后不再可选（与后端换科目 `_check_subject_score_config` 一致）。
