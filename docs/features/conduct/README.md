# 操行分模块（conduct）

## 1. 职责与边界

- 核心职责：按班级与学期查询学生操行分汇总（后端自动按明细分值重算并补齐缺失的 0 分汇总行），支持按姓名或操行分汇总值排序；按班级、学期、学生、时间排序方向查询操行分明细；新增、编辑、删除明细记录；每次明细增删改成功后同时重拉后端明细列表与后端汇总，展示后端 `total_score`；删除最后一条明细时给出符合后端真实行为的提示。
- 前端职责：汇总页（`ConductScoresPage.tsx`）筛选、排序、汇总表展示与携带上下文跳转 `/conduct-details`；明细页（`ConductDetailsPage.tsx`）上下文回显与筛选、URL query 双向同步、明细列表、后端总分展示、删除二次确认与 CRUD 弹窗编排；表单弹窗与校验（`components/ConductDetailFormDialog.tsx` 与 `conductLogic.ts`）；HTTP 序列化（`api.ts`）。
- 后端职责：可访问班级与学生范围鉴权（`get_accessible_class_ids`、学生归属校验）、学期存在性校验（404 `学期不存在`）、非授权班级/学生返回 403；每次明细创建/更新/删除在事务内通过 `_recompute_summary` 重算汇总；查询汇总时自动补齐缺失的 0 分汇总行；按 `record_time` 升/降序返回明细。
- 不负责：学期字典的新建/删除（后端学期删除被超行分明细引用时返回 400，由学期模块负责提示与清理规则）、学生档案维护（本模块只读取班级、学期与学生列表）、首页排行卡片（`dashboard` 域只读聚合）。本模块不改动后端表结构与接口路径。

## 2. 入口与角色

- 两个路由页面（均在 `apps/web/src/app/router.tsx` 的懒加载映射表中注册）：
  - `/conduct-scores`：对应 `apps/web/src/features/conduct/ConductScoresPage.tsx`，导出 `export default function ConductScoresPage()`。
  - `/conduct-details`：对应 `apps/web/src/features/conduct/ConductDetailsPage.tsx`，导出 `export default function ConductDetailsPage()`。
- 菜单与导航注册（`apps/web/src/app/navigation.ts`）：
  - `/conduct-scores`：`PAGE_REGISTRY` 中 `inMenu: true, adminOnly: false`，菜单 key `layout:menuConductScores`（中文“操行分记录”，英文“Conduct Scores”），路由 name `ConductScores`。
  - `/conduct-details`：`PAGE_REGISTRY` 中 `inMenu: false, adminOnly: false`（不在侧边栏显示，从汇总页跳入），菜单/面包屑标题 key `layout:menuConductDetails`（中文“操行分明细”，英文“Conduct Details”），路由 name `ConductDetails`。
  - 路由标题表 `ROUTE_TITLES` 亦配置上述两个 `titleKey`。
- 路由守卫：两个路径都在 `PROTECTED_ROUTE_PATHS`（21 个教师端受保护路径）内，均不在 `ADMIN_REQUIRED_PATHS`（仅管理员 6 个路径）内。`apps/web/src/app/guards.ts` 的 `routeAccessDecision`：要求已登录；若页面访问配置已加载且对应路径在当前用户 `hiddenPages` 中，重定向到 `/dashboard`。
- 数据范围与角色（`app/core/dependencies.py` 的 `get_accessible_class_ids` 及 `app/modules/conduct/router.py`）：
  - 管理员：可访问全部班级与全部学生明细；`class_id` 传不在权限内的班级返回 403 `无权访问该班级`。
  - 非管理员且 `user.class_id` 非空：可访问班级仅本班。跨班查询 `class_id` 返回 403 `无权访问该班级`；查看或操作非本人可管理学生返回 403 `无权查看该学生` 或 `无权操作该学生`（明细路由中跨班查询 `class_id` 返回 403，指定不在可管理学生 ID 列表内的 `student_id` 返回 403 `无权查看该学生`）。
  - 非管理员且 `user.class_id` 为空：`get_accessible_class_ids` 为 `[]`，`/classes` 返回空数组，前端显示 `noClassesAvailable` 内联警告；即使打开新增弹窗，未选学生时前端校验 `errorStudentRequired` 拦截不发 POST，选不到学生也不会产生写入。
- 前端按钮不按角色隐藏：与旧版一致，能否读写完全由可访问数据范围与后端鉴权决定。新增按钮在页面常显；无班级、无学期或未选学生等缺失前置条件由页面提示和弹窗/提交校验拦截，失败错误内联展示后端 `detail`。

## 3. 代码地图

本域前端生产文件（共 7 个非测试源码文件）：

- `apps/web/src/features/conduct/ConductScoresPage.tsx`：默认导出汇总页 `ConductScoresPage`。挂载时并行拉 `/classes` 与 `/semesters` 初始化班级/学期（支持 URL `class_id`/`term_id`/`sort_by`/`order` 初始化，`initLoading || !filtersReady` 期间筛选下拉禁用），按筛选参数请求 `/conduct/summary` 渲染汇总表；筛选变化重查并用 `replace: true` 同步 URL；行点击与“查看明细”按钮跳 `/conduct-details` 带 `class_id`、`term_id`、`student_id`；顶部“查看全部学生明细”按钮跳 `/conduct-details` 带 `class_id`、`term_id`（不带 `student_id`）；`noClasses`/`noTerms`/错误且无汇总数据时只渲染对应内联 Alert，不渲染空白结果 Card。
- `apps/web/src/features/conduct/ConductDetailsPage.tsx`：默认导出明细页 `ConductDetailsPage`。用 `useSearchParams` 读取初始上下文并在基础数据与学生列表加载、校验完成后置 `filtersReady` 再发首个明细请求（保证首个请求参数精确且不含跨班无效 `student_id`）；切班先 `await listStudents` 再以 `classChangeSeqRef` 序号守卫一次性提交筛选/学生列表/学生筛选与 URL；筛选变化同步 URL 并重查明细；`refreshTick` 统一驱动明细列表与汇总重查；仅在选中具体学生时按后端 `total_score` 原值渲染总分卡（全班视图隐藏总分卡只显示明细条数）；新增改选学生后筛选与 URL 跟随落点学生；删除二次确认区分最后一条明细与非最后一条明细，删后提示带 `{name}`；挂载 `ConductDetailFormDialog`（打开时快照 `dialogDefaultStudentId`）。
- `apps/web/src/features/conduct/components/ConductDetailFormDialog.tsx`：默认导出 `ConductDetailFormDialog`。基于 `Dialog`（`onSubmit` 表单提交、`footer` 内显式 `type="submit"` 保存按钮与 `type="button"` 取消按钮）实现新增/编辑弹窗：学生 Select、`RadioGroup` 加分/减分辅助、`InputNumber` 分值、`datetime-local` 时间输入、`Textarea` 备注（`FormField` 自动注入 `id` 与 `Label htmlFor` 关联）；前端校验、提交 `api.ts` CRUD、失败保持弹窗打开并在弹窗内内联显示后端 `detail`，成功回调父页面关闭弹窗并刷新。
- `apps/web/src/features/conduct/conductLogic.ts`：纯逻辑与类型。导出 `formatScore`（详情表显示 `+5`/`-3`/`0`）、`scoreTone`（`positive`/`negative`/`zero`）、`validateConductDetailForm`（返回 i18n key 名）、`normalizeRecordTime`、`toDateTimeLocalValue`、`nowRecordTimeLocal`、`parsePositiveIntParam`、`readInitialDetailQuery`、`readInitialScoreQuery`、`buildConductDetailsUrl`、`buildConductScoresUrl`、`normalizeOwnClassId` 及相关类型。
- `apps/web/src/features/conduct/api.ts`：本域唯一 HTTP 出口（`apiClient` 来自 `@web/app/apiClient`）。导出 `listClasses`、`listSemesters`、`listStudents`、`getConductSummary`、`getConductDetails`、`createConductDetail`、`updateConductDetail`、`deleteConductDetail`。
- `apps/web/src/features/conduct/types.ts`：`ClassItem`、`SemesterItem`、`StudentItem`、`StudentListResponse`、`ConductSortBy`、`ConductOrder`、`ConductSummaryItem`、`ConductDetail`、`ConductSummaryQuery`、`ConductDetailsQuery`、`ConductDetailCreateRequest`、`ConductDetailUpdateRequest`、`DeleteConductDetailResponse`。
- `apps/web/src/features/conduct/errorDetail.ts`：`extractErrorDetail`、`extractHttpStatus`、`resolveErrorMessage`（只取 `response.data.detail` 非空字符串，不读 `error.message`，避免展示原始 `Network Error`）。

语言文件与测试文件：

- `packages/i18n/src/locales/zh-CN/conduct.json` 与 `packages/i18n/src/locales/en-US/conduct.json`：扁平 key（`keySeparator: false`），各 **66** 个 key，键集合完全一致，ICU 参数签名一致，英文无汉字。由 `packages/i18n/src/i18n.ts` 的 `import.meta.glob` 自动聚合。
- 测试共 5 个文件、**51** 个用例：
  - `apps/web/src/features/conduct/conductLogic.test.ts`（7 个）：分值格式化与色调、表单校验全部错误分支、`record_time` 规范化与截断、严格正整数参数解析、`semester` 别名与默认排序方向、跨页 URL 构建参数顺序与空值省略。
  - `apps/web/src/features/conduct/api.test.ts`（4 个）：班级/学期/学生接口参数、summary 与 details query 精确键集合（nullish 省略）、POST/PUT/DELETE 路径与 body。
  - `apps/web/src/features/conduct/ConductScoresPage.test.tsx`（10 个）：默认学期/班级与参数精确性、非管理员本班默认、筛选重查与“查看全部学生明细”跳转、行点击与行内按钮跳转参数、URL 初始化、空班级/空学期不发汇总请求、空汇总文案、403 与 `Network Error` 内联不双 toast、`noClasses`/`noTerms`/汇总错误且无数据时不渲染空白结果 Card（错误恢复后结果 Card 正常重现）。
  - `apps/web/src/features/conduct/ConductDetailsPage.test.tsx`（25 个）：URL 上下文回显与首请求精确参数、后端 `total_score` 原值展示（`fixedSummaryTotal=42` 防前端求和）、`semester` 别名与跨班 `student_id` 清除、筛选与查询按钮重查并同步 URL、返回汇总带参、新增正负号分支与 CRUD 双刷新、前端校验不发请求、全部学生筛选下弹窗选人校验、编辑 PUT 精确字段、非最后/最后一条删除确认与提示、400 失败保留弹窗与内联 detail、列表 403/`Network Error`、无班级权限安全处理，Review Fix Round 1 新增：deferred A→B→C 切班逆序返回（最终下拉/学生选项/`studentId`/URL 全对应 C、取最新 `term_id`/`order`、无新班+旧生明细请求）、切班 `/students` reject 保留原班/学生/URL 且独立 `studentsErrorMessage` Alert 不被后续明细重查清除（含 `detail` 与 `Network Error` fallback）、新增弹窗改选学生后 POST 用新学生且筛选/URL/总分卡跟随新学生后端汇总、未改选学生保持原筛选且不写 `semester`、全班视图删某生最后一条提示含姓名且无孤儿总分卡、`init` 期间 `listStudents` deferred 未完成时四个筛选下拉禁用，以及 Review Fix Round 2 新增（N-1）：切班 `listStudents` 在途禁用“新增记录”且 resolve 后弹窗只含新班学生、`init` `listStudents` 在途禁用“新增记录”与“查询”按钮且跨班 URL `student_id` 被清除、弹窗 `defaultStudentId` 不在 `students` 内或 `students` 在弹窗打开后被新班名单替换导致内部 `studentId` 不在选项内时提交被 `errorStudentRequired` 拦截不发 POST（直接渲染弹窗 + `rerender` 替换名单）。
  - `apps/web/src/features/conduct/locales.test.ts`（5 个）：双语 parity 与 ICU 签名、英文质量、全量消息 smoke format、运行时 i18n 注册与插值、中文术语与旧页面可见文案一致性断言。

## 4. API 表

所有请求经 `apps/web/src/features/conduct/api.ts` 走 `apiClient`（`baseURL: '/api'`，拦截器返回解包后的数据）。后端路由前缀在服务端为 `/api/conduct`，因此本模块 `api.ts` 写 `/conduct/summary`、`/conduct/details`。`apiClient` 失败拦截器已全局弹一次 `toast.error`，本模块 `catch` 只内联 `Alert`（优先后端 `detail` 字符串，否则本地化回退），不再调用 `toast.error`；弹窗 400 失败只显示在弹窗内，不额外弹错。

| 方法 | 路径（相对 baseURL `/api`） | 请求参数 / Body | 成功响应 | 前端使用与错误处理 |
|---|---|---|---|---|
| GET | /classes | 无 | `ClassItem[]`（`id`、`name`） | 两页挂载初始化下拉；失败内联错误提示，空数组提示 `noClassesAvailable` |
| GET | /semesters | 无 | `SemesterItem[]`（`id`、`name`、`year`、`is_active`），后端按 `year DESC, name DESC` 排序 | 取 `terms[0]` 作为默认最新学期（与旧版口径一致）；空列表时汇总页显示 `selectTermFirst` 且不请求汇总 |
| GET | /students | query：`page_size`（固定 `1000`）、`class_id`（选定班级时传，未选班级省略） | `{ total, data }`，取 `data[]` 的 `id/name/class_id` | 明细页筛选下拉与弹窗可选学生列表、URL `student_id` 合法性校验来源；后端内部限定在当前用户可管理班级内 |
| GET | /conduct/summary | query：`term_id`（必填整数）、`class_id`（可选整数）、`sort_by`（`name` 或 `score`，后端默认 `name`）、`order`（`asc` 或 `desc`，后端默认 `asc`） | `ConductSummaryItem[]`：`{ student_id, student_name, term_id, total_score }` | 汇总页按当前 `{ term_id, class_id, sort_by, order }` 精确请求；明细页请求 `{ term_id, class_id, sort_by: 'name', order: 'asc' }` 后按 `student_id` 找 `total_score`（不传 `student_id`，因为后端 summary 不支持该参数）。汇总页失败内联 `detail` 或 `summaryLoadFailed`；明细页 summary 失败由全局 toast 提示一次并将总分卡回退为 `—` |
| GET | /conduct/details | query：`term_id`（必填整数）、`order`（`asc`/`desc`）、`class_id`（可选，nullish 省略）、`student_id`（可选，nullish 省略） | `ConductDetail[]`：`{ id, student_id, student_name, term_id, score, remark, record_time, created_at, updated_at }` | 明细页按筛选请求；失败内联 `detail` 或 `detailsLoadFailed`，清空当次列表并保留筛选 |
| POST | /conduct/details | body：`{ student_id, term_id, score, remark, record_time }`，`score` 整数，`record_time` 为 `YYYY-MM-DDTHH:mm:ss` | `ConductDetail` | 新增弹窗提交；成功 `toast.success(createSuccess)`、关闭弹窗、递增 `refreshTick` 重拉明细与汇总（若弹窗内改选了非当前筛选的学生，同时把页面 `studentId` 筛选与 URL `student_id` 切到该落点学生）；失败弹窗保持打开并内联 `detail`（或 `saveFailed`），不重拉汇总 |
| PUT | /conduct/details/{id} | path：`id`；body：`{ score, remark, record_time }`（严格只含这 3 个字段，不含 `student_id`、`term_id`） | `ConductDetail` | 编辑弹窗提交；成功 `toast.success(updateSuccess)`、关闭弹窗、同时重拉明细与汇总；失败内联 `detail` 或 `saveFailed` |
| DELETE | /conduct/details/{id} | path：`id` | `{ message: string }`（后端返回 `{ message: '删除成功' }`） | 先 `confirmDialog`（`title` 为 `deleteConfirmTitle`“删除记录”、`danger: true`、确认/取消文案均来自 `t()`），确认后删除；成功 `toast.success(deleteSuccess)` 并重拉明细与汇总；失败内联 `detail` 或 `deleteFailed` |

## 5. 数据模型与口径

- 数据表与 ORM（`app/modules/conduct/models.py`）：
  - 汇总表 `summary_conduct_scores`（`SummaryConductScore`）：`id`、`student_id`（FK `students.id`）、`student_name`、`term_id`（FK `semesters.id`）、`total_score`（Integer，默认 0）、`created_at`、`updated_at`；唯一约束 `uq_conduct_summary_student_term (student_id, term_id)`。
  - 明细表 `detail_conduct_scores`（`DetailConductScore`）：`id`、`student_id`、`student_name`、`term_id`、`score`（Integer，必填，正为加分为减分）、`remark`（String，可空）、`record_time`（DateTime，非空）、`operator_id`（FK `users.id`，可空）、`created_at`、`updated_at`。
- 后端 Schema 字段口径（`app/modules/conduct/schemas.py`）：
  - `ConductDetailCreate`：`student_id: int`、`term_id: int`、`score: int` 必填；`remark: Optional[str] = None`、`record_time: Optional[datetime] = None`（不传 `record_time` 时后端用当前时间）。**Schema 没有加减分 `type` 字段，也没有 `subject` 或 `class_id` 字段**；前端加减分 `RadioGroup` 只是翻转 `score` 正负号的交互辅助（提交值 = 加分时 `abs(score)`、减分时 `-abs(score)`），绝不把 `scoreType` 发给后端。
  - `ConductDetailUpdate`：`score`、`remark`、`record_time` 均 `Optional`；本页面每次提交显式发送当前三项值（`score` 整数、`remark` trim 后字符串、`record_time` 规范化 `YYYY-MM-DDTHH:mm:ss`），不传 `student_id`/`term_id`（明细不能跨学生/跨学期移动）。
  - 分值校验：前端要求非空且为整数（`Number.isInteger`），非整数如 `2.5` 提示 `errorScoreInteger`，空值提示 `errorScoreRequired`；备注前端限制最多 200 字符（沿用旧界面 `maxlength="200"` 口径，超出提示 `errorRemarkTooLong`；后端 schema 本身未写 `max_length`，由前端约束）；`record_time` 必填且须为可解析日期时间（`errorTimeRequired` / `errorTimeInvalid`），时间输入框值为 `YYYY-MM-DDTHH:mm` 时提交前补 `:00`，带秒/毫秒时截取前 19 位。
  - 明细展示口径：分值列用 `formatScore` 显示 `+5` / `-3` / `0` 并按正负着色（正分松石色、负分 `text-destructive`）；时间列显示后端返回字符串去掉 `T` 后的前 19 位（`YYYY-MM-DD HH:mm:ss`），不做时区偏移换算（后端 datetime 字段不带时区偏移输出时按本地朴素时间理解，避免 UTC 换算导致日期跨天）。
- 汇总口径：
  - 汇总接口返回项字段：`student_id`、`student_name`、`term_id`、`total_score`（Integer，**后端字段名是 `total_score`**，不是 `score`）。汇总页“操行分”列直接显示 `row.total_score`（与旧版一致不加 `+` 号前缀），排序 `sort_by=score` 也是后端按 `total_score` 排序。
  - 后端排序细节（`app/modules/conduct/router.py`）：`sort_by='name'` 按 `student_name` Python 字符串排序、`sort_by='score'` 按 `total_score` 数值排序，`order='desc'` 反向；都在服务端完成。
  - `GET /conduct/summary` 会为学生自动补齐缺失的汇总行（`total_score=0`），并返回这些行；因此正常有学生的班级/学期下 summary 非空。旧版明细只读页面与汇总页均无前端分页和姓名搜索框（后端 summary/details 也无 `page`/`page_size`/`name` 参数），本实现同样不做分页器；旧明细页的学生下拉可输入过滤在原生 `Select` 中由下拉选项列表承担。
- 删除最后一条明细的真实后端行为（两段式，必须准确理解）：
  1. 删除明细时（以及创建/更新明细时）`_recompute_summary(db, student_id, term_id)` 在同一事务内先 `db.flush()`，统计该生该学期剩余明细数 `detail_count`：若 `detail_count == 0`，**直接从数据库删除该生该学期的汇总行（`db.delete(summary)`）**，注释说明“明细已全部删除：汇总行没有信息量，留着会变成孤儿数据（并阻塞学期删除），直接清掉”；若 `detail_count > 0` 则按 `SUM(score)` 更新或插入汇总行。随后事务 commit。
  2. 下一次调用 `GET /conduct/summary` 时，接口遍历该班级（或用户全部可访问班级）学生，发现该生在 `(student_id, term_id)` 下没有汇总行，会**自动新建一条 `total_score = 0` 的汇总记录**并提交，然后返回包含该生的汇总列表。
  - 综合结果：删除最后一条明细后，数据库先短暂没有汇总行；一旦前端按任务要求重新拉取汇总，该生仍出现在汇总列表里且总分为 `0`（而不是永久从汇总中消失，也不是保留旧总分）。因此本模块删除确认文案 `deleteLastConfirmMessage` 和删后内联提示 `lastDetailDeletedNotice`（带 `{name}` 参数传入被删学生 `student_name`）都明确写出了“后端先清除原汇总行、重新查询时自动重建总分为 0 的汇总记录、该生总分显示为 0、当前该生无明细记录”这一真实链路。非最后一条明细删除沿用旧版文案 `deleteConfirmMessage`（“确认删除该条操行分记录吗？删除后汇总将同步扣减。”）。
  - 注意边界：删除确认里“最后一条”的判定基于当前已拉取的该生明细列表中该生记录数 `<= 1`。当按 `student_id` 过滤（或全部学生过滤、明细全量加载）时即为该生该学期全量明细数；由于 `/conduct/details` 不分页，前端拉到的就是当前筛选范围内全部明细。若筛选了具体学生 `student_id`，`details` 就是该生该学期全部明细，判定精确。
- 术语口径核对（“超行分 / 操行分”并存的真实来源）：
  - 写“超行分”的位置：
    - 旧布局组件（`frontend/src/views/` 目录下 Layout 文件）菜单子标题（约第 54 行）写“超行分记录”，面包屑映射表（约第 224–225 行）写 `/conduct-scores: '超行分记录'`、`/conduct-details: '超行分明细'`。
    - `app/modules/conduct/models.py` 两个类 docstring 分别写“超行分汇总表（学生 + 学期 唯一）”和“超行分明细表（具体加减分记录）”。
    - `app/modules/semesters/router.py` 删除学期 400 报错文案写“该学期已有 N 条超行分明细记录，请先在「超行分管理」中删除该学期的记录后再删除学期”。
    - `packages/i18n/src/locales/zh-CN/dashboard.json` 中 `conductTopTitle` 为“超行分榜”（首页排行卡片口径），而同文件 `conductMore`/`quickLinkConduct` 又写“查看操行分明细”/“操行分明细”；学生删除确认（`packages/i18n/src/locales/zh-CN/students.json`）也写“超行分”。
  - 写“操行分”的位置：
    - 旧路由/页面注册表 `frontend/src/config/pages.js` 的 `title` 为“操行分记录”（`/conduct-scores`）与“操行分明细”（`/conduct-details`）。
    - 旧汇总与明细页面的**组件内可见文案**全部使用“操行分”：列头“操行分”、排序项“操行分汇总值”、抽屉标题“操行分明细 - 姓名”、弹窗标题“新增操行分记录”/“编辑操行分记录”、删除确认“确认删除该条操行分记录吗？删除后汇总将同步扣减。”、明细空态“该学期暂无操行分明细记录”。
    - 新前端 `apps/web/src/app/navigation.ts` 与 `packages/i18n/src/locales/zh-CN/layout.json` 的菜单文案 `menuConductScores` / `menuConductDetails` 已统一为“操行分记录” / “操行分明细”（英文 `Conduct Scores` / `Conduct Details`）。
  - 本域取舍：领域 namespace `conduct` 的中文文案与**页面内可见文案 + 新菜单**严格对齐：`scoresPageTitle` = `操行分记录`、`detailsPageTitle` = `操行分明细`、`conductScoreColumn` = `操行分`、`sortByScore` = `操行分汇总值`、`createDialogTitle` = `新增操行分记录`、`editDialogTitle` = `编辑操行分记录`、`detailsEmpty` = `该学期暂无操行分明细记录`、`deleteConfirmTitle` = `删除记录`。英文对齐 `layout.json` 英文菜单（`Conduct Scores` / `Conduct Details`）。后端透传的 `detail` 字符串（如个别含“超行分”的后端报错）原样展示不替换。

## 6. 前端交互与状态流

- 汇总页 `ConductScoresPage`：
  - 初始状态：挂载并行请求 `/classes`、`/semesters`（完成前 `filtersReady=false`，不发 summary 请求，避免先发出缺 `class_id`/`term_id` 的请求）。URL 含合法正整数 `class_id` 且在可访问班级中时优先使用，否则用 `authStore.classId`（若在可访问班级中），否则 `classes[0].id`；`term_id` 在学期列表中时优先用 URL 值，否则用 `semesters[0].id`（后端已按 `year/name` 倒序，第一个即最新学期）；`sort_by` 默认 `name`，`order` 默认 `asc`（可用 URL `sort_by`/`order` 初始化）。
  - 查询与筛选联动：`filtersReady` 后且 `classId`、`termId` 非空时请求 `/conduct/summary`，请求参数精确为 `{ term_id, class_id, sort_by, order }`；切换班级/学期/排序字段/排序方式即更新本地状态、同步 URL（`replace: true`，写入 `class_id`、`term_id`、`sort_by`、`order`）并重新请求。初始化未完成（`initLoading || !filtersReady`）时四个筛选下拉均 `disabled`。旧版无分页和关键词搜索输入框，本页亦不加分页。
  - 前置缺失提示：`classes` 为空时内联 `noClassesAvailable` 且不发 summary 请求；`semesters` 为空（或 `termId === null`）时内联 `selectTermFirst` 且不发 summary 请求；汇总返回 `[]` 且非上述两种前置缺失与错误时展示 `summaryEmpty`（“暂无学生数据，请先在学生管理中添加学生”）。错误（403 等）内联展示 `detail`（标题 `errorTitle`）或 `summaryLoadFailed`，不显示原始 `Network Error`，不重复 `toast.error`。当 `!initLoading && !summaryLoading && summary.length === 0` 且满足 `noClasses || noTerms || errorMessage !== null` 时，上方内联 Alert 保留显示、下方结果 `Card` 整体不渲染（不留空白边框卡片）；后续请求恢复有数据或回到普通空态时结果 `Card` 正常渲染。
  - 跳转明细（跨页参数保持）：
    - 顶部“查看全部学生明细”（`viewAllDetailsButton`）跳 `buildConductDetailsUrl({ class_id, term_id })` → `/conduct-details?class_id=...&term_id=...`（不含 `student_id`；参数顺序固定 `class_id, term_id, student_id, order`）。
    - 表格行点击或行内“查看明细”按钮（按钮 `stopPropagation` 后跳一次，行为一致）跳 `buildConductDetailsUrl({ class_id, term_id, student_id: row.student_id })` → `/conduct-details?class_id=...&term_id=...&student_id=...`。
- 明细页 `ConductDetailsPage`：
  - 初始上下文读取（`useSearchParams` + `readInitialDetailQuery`）：读取 `class_id`（正整数）、`term_id`（正整数，若缺失或非法则回退读取别名 `semester`）、`student_id`（正整数）、`order`（仅接受 `asc`/`desc`，其他或缺省回退 `desc`）。
  - 初始化门控（`filtersReady`）：先并行拉班级与学期，确定 `classId`（URL 有效班级优先 → `ownClassId` → 首班；无班级为 `null`）与 `termId`（URL 有效学期优先 → `semesters[0]`），再拉该班 `/students`；用返回的学生列表校验初始 `studentId`：若 `studentId` 不属于当前班级学生列表（例如从外班链接跳入 `class_id=1&student_id=21`），将 `studentId` 置为 `null` 并同步清理 URL 中的 `student_id`（只在学生列表成功拉到时做此清除，学生接口失败写入独立 `studentsErrorMessage` 且不误清合法 URL 参数）。全部就绪后一次性写入状态、置 `filtersReady=true` 并 `replace` 同步 URL（`order` 取最新 `orderRef.current`）。初始化未完成（`initLoading || !filtersReady`）时班级/学期/学生/时间排序四个下拉与“查询”按钮全部 `disabled`，消除 `classes`/`semesters` 已渲染但 `listStudents` 未返回窗口期内改筛选被 `init` 回滚的可能；“新增记录”按钮在 `initLoading || !filtersReady || classChangeLoading` 期间 `disabled` 且 `openCreateDialog` 首行同条件早退（班级下拉保持 `disabled={initLoading || !filtersReady}` 以支持连续 A→B→C 切班，“查询”按钮保持 `disabled={initLoading || !filtersReady}`），杜绝在切班 `/students` 在途窗口内打开新增弹窗快照旧班 `studentId`。
  - 明细列表与查询：首个 `/conduct/details` 请求一定在 `filtersReady` 后发，参数为 `{ term_id, class_id?, student_id?, order }`（`api.ts` 对 nullish 的 `class_id`/`student_id` 省略键）。**切班串行提交与序号守卫**（`handleClassChange`）：进入时 `const seq = ++classChangeSeqRef.current`，先置 `classChangeLoading=true`（表格显示 `LoadingState`，班级下拉保持可用以支持连续 A→B→C 切班，期间不提前 `setClassId`）并 `await listStudents`；仅当响应返回时 `seq === classChangeSeqRef.current && mountedRef.current`（组件卸载时 cleanup 同时置 `mountedRef=false` 并递增序号）才一次性提交 `setClassId(nextClassId)`、`setStudents(nextStudents)`、`setStudentId(nextStudentId)` 与 `syncUrl`：`nextStudentId` 取最新 `studentIdRef.current`，仅当其不在 `nextStudents` 中时置 `null`，`syncUrl` 的 `term_id`/`order` 取 `termIdRef.current`/`orderRef.current`（`await` 期间改过学期/排序也不会被闭包旧值回写）。因 `classId` 与校验后的 `studentId` 同批提交，明细 effect 只发一次请求且绝不出现“新 `class_id` + 旧班 `student_id`”组合。`/students` reject（且 seq 最新）时不提交新 `classId`（原班、原学生选项、`studentId` 与 URL `student_id` 全部保留），写入独立的 `studentsErrorMessage` 内联 `Alert`（优先后端 `detail`，否则 `detailsLoadFailed`，`init` 与 `handleClassChange` 入口清除、成功切班清除），不与明细错误共用 `errorMessage`，因此不会被明细 effect 的 `setErrorMessage(null)` 清掉。修改学期/学生/时间排序立即重查明细并同步 URL；点击“查询”（`queryButton`）递增 `refreshTick` 重查明细与汇总，不改变参数对象键集合（不会多发重复请求）。
  - 总分展示：`data-testid="student-total-score"` **仅在选中具体学生（`studentId !== null`）时渲染**，且只展示 `summaryRows` 中匹配 `student_id` 的 `total_score` 原值（汇总暂无该生行或 summary 失败回退空数组时显示占位 `—`，绝不把明细列表 `reduce` 求和写进总分）。`studentId === null`（全班视图）时不渲染该总分卡（避免恒为 `—` 的孤儿卡片），只显示 `allStudentsSummaryTitle`（当前筛选明细 N 条）。
  - 新增/编辑弹窗（`ConductDetailFormDialog`）：
    - 打开时重置表单：编辑模式从 `detail` 填入 `student_id`、`score`（如 `-2`）、按正负初始化加减分 radio、`record_time` 截为 `datetime-local` 格式 `YYYY-MM-DDTHH:mm`、备注；新增模式学生默认 `openCreateDialog` 时快照进 `dialogDefaultStudentId` 的当前筛选 `studentId`（未筛选学生则为空）、`score` 默认 `0`、加分类型、时间默认本地当前时间（`YYYY-MM-DDTHH:mm`）、备注空。传给弹窗的 `defaultStudentId` 绑定 `dialogDefaultStudentId` 快照而非实时 `studentId`，避免弹窗打开期间背景筛选变化触发弹窗内 `useEffect` 重置已填表单；关闭弹窗后下次打开重新初始化。
    - 学生选择：新增模式弹窗内学生 Select 可选且含空值项（文案 `selectStudentPlaceholder` = “选择学生”），默认带入打开弹窗时快照的页面 `studentId` 筛选值；页面为“全部学生”（`studentId === null`）时用户必须在弹窗里选人，否则提交报 `errorStudentRequired` 不发 POST。编辑模式学生 Select 禁用（与旧版编辑弹窗学生只读输入框一致，后端 `PUT` 也不接受修改 `student_id`）。备注输入框 `maxLength={200}`（与校验上限 200 一致）。学生选项来自当前页面班级筛选对应的 `students` 列表。
    - 校验顺序：前端统一调用 `validateConductDetailForm` 与学生校验（`studentId === null || (mode === 'create' && !students.some((s) => s.id === studentId))` 时置 `errorStudentRequired`（名单归属校验仅限新增模式，编辑模式学生下拉本就禁用且 PUT 不改 `student_id`），提交前二次守卫同条件早退），任一失败在对应 `FormField` 下方显示本地化错误文字，不发 HTTP；即使弹窗打开期间 `students` 被替换而内部 `studentId` 残留旧班学生 id（下拉显示空白但 state 非 null），也绝不会 POST 跨班 `student_id`。
    - 提交载荷：新增 `POST /conduct/details` body `{ student_id, term_id, score: signedScore, remark: trim, record_time: normalizeRecordTime(...) }`；编辑 `PUT /conduct/details/{id}` body `{ score: signedScore, remark: trim, record_time: ... }`（精确三键）。时间输入值如 `2026-12-23T10:15` 提交为 `2026-12-23T10:15:00`。
    - 成功与失败：成功后父组件 `handleSaved(mode, savedStudentId)` 关闭弹窗、`toast.success`（新增 `createSuccess` / 编辑 `updateSuccess`），递增 `refreshTick` **同时重拉 `/conduct/details` 与 `/conduct/summary`**，页面总分卡片随后展示后端重算后的 `total_score`（测试用后端返回值 42 与 7/-1 证明非前端求和）。**新增落点学生跟随（方案 A）**：当 `mode === 'create' && savedStudentId != null && savedStudentId !== studentId` 时，`handleSaved` 同步 `setStudentId(savedStudentId)`、清除 `lastDetailNotice` 并用最新 `{ classId, termId, order }` 调 `syncUrl` 把 URL `student_id` 写为新学生（与 `refreshTick` 同批提交，列表与总分卡直接展示刚创建记录及该生后端汇总，不会“创建成功却停留在原学生视图看不到新记录”）；未改选学生时保持原 `studentId` 筛选与 URL，不多写 `semester`。失败时弹窗保持打开，弹窗内 `<Alert>` 显示后端 `detail`（如 400 校验错误）或 `saveFailed`，不递增 `refreshTick`（不重拉汇总）、不额外 `toast.error`。
  - 删除与二次确认：点击行内“删除”先按该生在当前 `details` 中的记录数是否 `<= 1` 选择确认文案（最后一条用 `deleteLastConfirmMessage`，否则 `deleteConfirmMessage`），`confirmDialog` 返回 `false` 不调用删除；确认后 `DELETE /conduct/details/{id}`，成功 `toast.success(deleteSuccess)`、递增 `refreshTick` 同时重拉明细与汇总；若删的是最后一条则把 `lastDetailNotice` 置为该生姓名 `row.student_name` 并渲染内联 `lastDetailDeletedNotice` 横幅（以 `{ name: lastDetailNotice }` 插值，文案明确是哪名学生、该生总分为 0 且该生无明细；全班视图同样含姓名可识别，切换筛选、新增、非最后删除会清为 `null` 隐藏横幅）。失败内联 `detail` 或 `deleteFailed`。
  - 返回汇总（`backToSummary`）：点击后导航到 `buildConductScoresUrl({ class_id, term_id })`，即 `/conduct-scores?class_id=...&term_id=...`（`null` 省略），汇总页能按 URL 参数恢复班级与学期上下文。
- 跨页 URL query 参数契约（供 Task 15 与其他入口拼接使用）：
  - `/conduct-details` **读取**的键：`class_id`（正整数字符串）、`term_id`（正整数字符串，优先）、`semester`（正整数字符串，仅在 `term_id` 缺失/非法时作为回退别名读取）、`student_id`（正整数字符串，需属于所选班级学生列表，否则前端清除）、`order`（`asc` 或 `desc`，缺省/非法回退 `desc`）。
  - `/conduct-details` 页面**写出/规范化到 URL** 的键：`class_id`、`term_id`、`student_id`、`order`（`order` 始终写出，`class_id`/`term_id`/`student_id` 仅在非 `null` 时写出；不会写出 `semester` 别名）。
  - `/conduct-scores` 读取/写出的键：`class_id`、`term_id`、`sort_by`（`name`/`score`）、`order`（`asc`/`desc`）。

## 7. 跨模块依赖

- HTTP 与反馈：`apps/web/src/app/apiClient.ts`（`@web/app/apiClient`）+ `packages/shared/src/http.ts`（拦截器解包 `response.data`、401 清理跳转、失败全局 `toast.error` 一次）。本模块全部请求经 `apps/web/src/features/conduct/api.ts`（组件内仅从本目录 api 模块导入），不直接 import axios 或 fetch，也不 import 其他 feature 目录的接口模块或组件（`/classes`、`/semesters`、`/students` 都在本域 api 模块调用）。
- 认证与导航：`apps/web/src/app/authStore.ts`（`useAuthStore` 读 `s.classId`）、`react-router-dom`（`useNavigate`、`useSearchParams`）。路由映射 `apps/web/src/app/router.tsx` 与导航注册 `apps/web/src/app/navigation.ts` 已存在本域映射，本任务未修改它们。
- UI 与样式：`@teacher-desk/ui` 提供 `Alert`、`Button`、`Card`、`Dialog`、`Empty`、`FormField`、`Input`、`InputNumber`、`LoadingState`、`PageHeader`、`RadioGroup`、`Select`、`Table`/`THead`/`TBody`/`TR`/`TH`/`TD`、`Textarea`、`confirmDialog`、`toast`、`cn`（源码在 `packages/ui/src/` 下）。颜色遵循松石色主色体系（`border-teal-200 bg-teal-50 text-teal-900` 总分卡片、`text-teal-700` 正分强调）与语义色 `text-destructive`（负分），无紫蓝渐变；表格容器 `Table` 自带横向滚动。
- i18n：`react-i18next` 的 `useTranslation('conduct')`，资源由 `packages/i18n/src/i18n.ts` 的 `import.meta.glob` 自动聚合两个 JSON；ICU `{param}` 插值（如 `allStudentsSummaryTitle` 的 `{count}`），无 `t(...) +` 拼接。
- 后端跨模块数据关系：明细表 `student_id`/`term_id` 外键引用 `students.id` 与 `semesters.id`，`operator_id` 引用 `users.id`；删除学生会级联清理其明细与汇总（后端 students 域行为）；学期仍有关联明细时后端 `app/modules/semesters/router.py` 拒绝删除并返回 400（提示文案含“超行分明细记录”）。本模块前端只消费这些契约，不调用学生或学期的写接口。
- 相邻模块文档：座位模块说明见 [docs/features/seating/README.md](../seating/README.md)；学期删除限制与状态口径见 `packages/i18n/src/locales/zh-CN/semesters.json` 中的 `statusHint`。

## 8. 测试与验收

- TDD 与执行纪律：先写本域 5 个测试文件并运行严格参数 Vitest 确认 RED，再实现到 GREEN；不跑裸 `npx vitest run`，不跑 `packages/i18n` 测试，不跑 `i18n:extract` 和伪语言生成脚本，不执行 `check_doc_links.py`（文档链接用自写只读脚本校验）。
- RED 真实记录（日志 `.cache/task12-red.txt`，含 `VITEST_EXIT_CODE=1`）：
  - 两域合计 `Test Files 10 failed (10)`、`Failed Suites 8`、`Tests 10 failed (10)`。其中本域 5 个文件全部未通过：`conductLogic.test.ts`、`api.test.ts`、`ConductScoresPage.test.tsx`、`ConductDetailsPage.test.tsx` 4 个套件因对应实现模块不存在解析失败（0 用例计入）；`locales.test.ts` 成功收集 5 个用例并全部失败（locale JSON 文件 ENOENT / 资源包未注册）。
- GREEN 真实记录（日志 `.cache/task12-green.txt`，末尾 `VITEST_EXIT_CODE=0`）：
  - 两域合计 `Test Files 10 passed (10)`、`Tests 103 passed (103)`；本域 **5 个测试文件、39 个用例全部通过**（`ConductScoresPage.test.tsx` 8、`ConductDetailsPage.test.tsx` 15、`conductLogic.test.ts` 7、`api.test.ts` 4、`locales.test.ts` 5）。
  - 日志无 `act(...)` 警告、无未处理 Promise 拒绝或真实网络请求 stderr。测试 `beforeEach` 先 `await ensureI18nInitialized('zh-CN')` 再切语言；`afterEach` 先 `cleanup()` 卸载组件、等待异步 Promise 收尾（10ms）再 `vi.restoreAllMocks()`，杜绝卸载前恢复真实 axios 引发的 XHR 请求与跨测试污染。
- i18n AST 检查（日志 `.cache/task12-i18n.txt`）：`node scripts/i18n_check.mjs --scope apps/web/src/features/conduct` 输出 `Checked 7 source files: OK (0 violations)`，退出码 0（本域 7 个非测试生产文件全部检查通过，无测试文件混入）。双语 key 集合 parity、ICU 参数签名一致、英文无汉字、非裸 key、运行时插值均由 `locales.test.ts` 5 个用例覆盖通过。
- 类型检查（日志 `.cache/task12-tsc.txt`）：`npx tsc -p tsconfig.json --noEmit` 中 `apps/web/src/features/conduct` **0 错误**（本域类型检查完全干净；全量 tsc 非零退出码来自其他并行 slice 的瞬时错误，详情见实现报告）。
- Review Fix Round 1 最新真实结果（覆盖审查 I-1/I-2/M-1/M-2/M-5/M-6；上方为初轮历史记录）：
  - RED（日志 `.cache/task12-fix1-red.txt`，`VITEST_EXIT_CODE=1`）：先写新增测试再改实现，`Test Files 4 failed | 6 passed (10)`、`Tests 11 failed | 104 passed (115)`（12 个新增用例中 11 个按预期失败，1 个“未改选学生不写 `semester`”回归用例按预期在 RED 即通过）。GREEN（日志 `.cache/task12-fix1-green.txt`，`VITEST_EXIT_CODE=0`）：`Test Files 10 passed (10)`、`Tests 115 passed (115)`，两域合计 10 文件 115 用例全绿，其中本域 **5 文件 47 用例**（`ConductScoresPage.test.tsx` 10、`ConductDetailsPage.test.tsx` 21、`conductLogic.test.ts` 7、`api.test.ts` 4、`locales.test.ts` 5）；RED/GREEN 复现命令（仓库根执行）：

```bash
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/seating/seatMatrix.test.ts apps/web/src/features/seating/excelSchema.test.ts apps/web/src/features/seating/api.test.ts apps/web/src/features/seating/SeatingPage.test.tsx apps/web/src/features/seating/locales.test.ts apps/web/src/features/conduct/conductLogic.test.ts apps/web/src/features/conduct/api.test.ts apps/web/src/features/conduct/ConductScoresPage.test.tsx apps/web/src/features/conduct/ConductDetailsPage.test.tsx apps/web/src/features/conduct/locales.test.ts
```

  GREEN 日志 `act(` 出现次数为 0，根目录未生成 `junit-frontend.xml`。
  - 本域 key 数保持 **66**（仅给 `lastDetailDeletedNotice` 增加 `{name}` ICU 参数，双语签名一致、英文无汉字、无死 key）；`npx tsc -p tsconfig.json --noEmit` 退出码 0（本域 0 错误，日志 `.cache/task12-fix1-tsc.txt`）；`node scripts/i18n_check.mjs` 对 seating/conduct 合并与分 scope 均 `OK (0 violations)` 退出码 0（日志 `.cache/task12-fix1-i18n.txt`）。
- Review Fix Round 2 真实结果（仅修 N-1，未改其他已关闭逻辑与 locale）：
  - RED（日志 `.cache/task12-fix2-red.txt`，`VITEST_EXIT_CODE=1`）：仅给 `ConductDetailsPage.test.tsx` 新增 4 个回归/防御用例、未改生产代码时单跑该文件，`Tests 4 failed | 21 passed (25)`，4 个新用例全部按预期失败。
  - GREEN（日志 `.cache/task12-fix2-green.txt`，`VITEST_EXIT_CODE=0`）：跑整个 `apps/web/src/features/conduct` 目录（严格单线程、`--reporter=default`），`Test Files 5 passed (5)`、`Tests 51 passed (51)`（本域 5 文件：明细页 25、汇总页 10、logic 7、api 4、locales 5），`act(` 计数 0，未生成 junit。
  - `node scripts/i18n_check.mjs --scope apps/web/src/features/conduct` 退出码 0（`Checked 7 source files: OK (0 violations)`，key 数保持 **66** 未变）；`npx tsc -p tsconfig.json --noEmit` 本域 `conduct` 0 错误（退出码与并行 slice 瞬时错误记录见 `task-12-report.md` 的 `Review Fix Round 2` 与 `.cache/task12-fix2-tsc.txt`）。
- 验收核对点：汇总筛选 query 名（`term_id`/`class_id`/`sort_by`/`order`）与后端一致；进入 `/conduct-details` 携带并回显上下文、用 `useSearchParams` 读取；明细 CRUD body 精确匹配后端 schema（无 `type` 字段）；增删改同时重拉明细与汇总并用后端 `total_score` 原值；删除最后一条明细提示基于后端“先删汇总行、查询汇总重建 0 分行”的真实行为；中文术语与旧页面可见文案一致；错误内联不双 toast、不泄露 `Network Error`。

## 9. 常见修改指南

- 新增/修改 `conduct` 文案 key：同时编辑 `packages/i18n/src/locales/zh-CN/conduct.json` 与 `packages/i18n/src/locales/en-US/conduct.json`，保持扁平 key（不建子对象）、集合一致、ICU `{param}` 名称与类型一致；英文不写汉字、避免在值中写与 key 相同的长字符串。页面通过 `useTranslation('conduct')` 的 `t` 引用，校验函数返回 key 名再 `t(key)`，错误展示统一走 `FormField error` 或内联 `Alert`（`Alert` 可带 `title={t('errorTitle')}`）。改完更新两个 JSON 后把本文第 3 节 key 数量改为最新实际数，并跑 `i18n_check` 和 `locales.test.ts`。
- 改跨页 query 参数（例如新增筛选键）：同步改 `conductLogic.ts` 的 `InitialDetailQuery`/`InitialScoreQuery`、`readInitialDetailQuery`/`readInitialScoreQuery`、`buildConductDetailsUrl`/`buildConductScoresUrl`（参数顺序与省略规则），以及 `ConductDetailsPage.tsx` / `ConductScoresPage.tsx` 内的 `syncUrl`（手写 `URLSearchParams` 的两处函数），并补 `conductLogic.test.ts` 与页面跳转测试。注意若新增查询参数，也要通知跳转入口（如首页排行卡片）维护者，避免键名不一致。
- 改明细表单字段或校验规则：先核对 `app/modules/conduct/schemas.py` 真实 schema（当前无 `type` 字段），再改 `ConductDetailFormDialog.tsx` 的表单控件与提交 body、`conductLogic.ts` 的 `validateConductDetailForm` 与对应错误 key（两份 JSON 同步加 key），并更新 `ConductDetailsPage.test.tsx` 的 `postSpy`/`putSpy` 精确 `toHaveBeenCalledWith` 断言。切勿在 PUT body 里加 `student_id`/`term_id` 或把 `scoreType` 放进 body。
- 改汇总展示或排序：后端排序在 `app/modules/conduct/router.py`，前端汇总页只传 `sort_by`/`order` 参数；如果要加按分值颜色样式，改 `scoreTone` 返回值与页面类名映射即可，不要把总分列改成前端 `reduce` 明细求和（明细页总分必须来自 `/conduct/summary` 的 `total_score`）。
- 改删除提示逻辑：若后端 `_recompute_summary` 或 `get_conduct_summary` 行为未来调整（例如不再自动补建 0 分汇总行，或返回不同的 `message`），必须先读 `app/modules/conduct/router.py` 最新实现，再同步修改 `deleteLastConfirmMessage` / `lastDetailDeletedNotice` 两份翻译与 `ConductDetailsPage.test.tsx` 有状态 mock 的模拟规则，保证提示文案永远描述真实后端行为。
- 加搜索或分页：当前后端 `/conduct/summary` 与 `/conduct/details` 不支持 `page`/`page_size` 或姓名模糊查询参数，旧页面也没有分页；如需分页必须先在 backend 增加参数或用明确的前端切片分页（会涉及 `/conduct/details` 全量口径下“最后一条明细”判定的调整，见第 10 节），不能直接把前端分页后的当前页长度当全量明细数判断删除确认文案。

## 10. 已知边界

- 与旧版交互载体的有意差异（按任务要求落地）：
  - 旧汇总页点击行打开内嵌明细抽屉（Drawer），“查看明细”按钮自身未绑点击、依赖行点击冒泡；只有顶部“查看全部学生明细”跳 `/conduct-details`。本实现按任务要求让**行点击与“查看明细”按钮都直接跳 `/conduct-details`** 并携带 `class_id`、`term_id`、`student_id`；旧抽屉里的 CRUD 功能（新增、编辑、删除、新增/编辑弹窗、明细列表）完整迁移到明细页实现，不再单独保留抽屉视图。
  - 旧明细页是只读列表（无操作列、无 CRUD），且不读取 URL 的 `student_id`（`loadStudents` 还会把 `filterStudentId` 清空），`返回汇总` 也不带参数。本实现按任务要求新增明细 CRUD、总分卡片、`student_id` query 回显与合法性校验（不属于该班学生的 `student_id` 自动清除），`返回汇总` 保留 `class_id` 与 `term_id`。明细列的学生表头使用 `studentNameColumn`（“学生姓名”，与汇总页一致），比旧明细页的“学生”两字更明确；时间列显示到秒（`YYYY-MM-DD HH:mm:ss`），旧明细页只显示日期（`slice(0,10)`），而时间排序按 `record_time` 排序，显示时分秒更合理。
- 删除最后一条明细的汇总行闪烁：由于后端在删除最后明细时物理删除汇总行、在下次 `GET /conduct/summary` 时又自动补建 `total_score=0` 行，若有其他并发查询在两次调用之间读到数据库，会短暂查不到该生汇总行；前端在删除成功后先同时发出明细与汇总请求，最终稳定态是该生汇总 `total_score = 0`。这属于后端现有契约，本任务不改后端。
- “最后一条明细”判定范围：当前用已加载的 `details` 中该学生记录数 `<= 1` 判断。`GET /conduct/details` 无分页返回全部匹配行，因此按 `student_id` 筛选时严格准确；在“全部学生”筛选下 `details` 包含当前 `term_id` 与 `class_id` 范围内全部明细，同样准确。唯一理论偏差是调用者手动并发修改其他会话数据导致拉取后瞬间新增明细，这属于竞态而非本地逻辑错误。
- 后端 schema 对备注长度不设 `max_length`：前端限制 200 字并给出 `errorRemarkTooLong`；若通过其他客户端直接调后端 API 写入超长备注，前端编辑弹窗打开该记录后再保存会被前端 200 字校验拦截（用户需先删减备注）。
- 时间与日期序列化：`record_time` 提交格式为无时区后缀的 `YYYY-MM-DDTHH:mm:ss`（后端 Pydantic 解析为 naive datetime 存储）；`InputNumber` 用文本草稿允许 `-` 或 `8.` 等中间态，失焦时非法草稿会回退到最近有效 `value`（`packages/ui` 组件既有行为），提交校验以 `value`（`number | null`）为准。
- 角色与可访问班级：非管理员无绑定班级（`class_id` 为 `null`）时 `/classes` 返回 `[]`，页面不显示学生下拉选项且新增必须选人（选不到人即被 `errorStudentRequired` 拦截）；后端 summary/details 在这类用户下也直接返回 `[]`，双保险。
- 术语并存未做全局统一：本域中文文案统一采用旧页面可见的“操行分”口径，但首页“超行分榜”（`dashboard` 命名空间）、后端学期删除 400 文案（“超行分明细记录”）以及学生删除提示中的“超行分”属于其他域或后端固定字符串，本任务边界外未改动。若产品后续要求全站统一为“操行分”或“超行分”，需由对应域负责人统一修改，不应由本域单方面改后端返回文案。
- `initialQuery` 仅在挂载时读取一次：两个页面的 `initialQuery` 都用 `useState(() => readInitial...(searchParams))` 只在组件挂载时读一次；若组件不卸载、停留在同一路由仅 `location.search` 变化（外部导航 push/replace 新 query），页面不会重新初始化筛选。当前壳内入口（跨路由 `<Link>`、侧边栏菜单、纯 `<span>` 面包屑当前项）都会跨路由或触发卸载重挂，不存在同路由仅改 search 的入口；因此刻意**不**添加监听 `searchParams` 再调用 `syncUrl` 的 effect（会与自身 `setSearchParams(..., { replace: true })` 互相触发死循环）。若未来新增“停留在当前页仅通过链接改 query”的入口，需先区分外部导航 search 变化与自身 replace 再做同步。
- 明细页 `/conduct/summary` 失败不另设内联错误 state（M-5 采用文档对齐方案）：summary 接口 reject 时全局拦截器弹一次 `toast.error`，明细页 catch 仅 `setSummaryRows([])` 使总分卡回退为 `—`（明细列表查询与 CRUD 不受影响）；不复用会被明细 effect 清除的 `errorMessage` 伪造持久内联 summary 错误，如需持久内联提示须新增独立 `summaryErrorMessage` state（留作后续视觉走查可选增强）。
