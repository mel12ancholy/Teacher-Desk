# 数据仪表盘模块（dashboard）

## 1. 职责与边界

- 核心职责：教师端首页工作台，一屏汇总个人可访问范围内的整体规模、考勤率、最近一场考试概况、超行分榜、最近未归档作业、最近成绩记录与常用功能快捷入口。
  - 整体统计概览：学生总数、班级数量、成绩记录、考勤率 4 个统计卡。
  - 最近考试概况：学期下拉（含「全部」）与班级下拉切换；展示最近一场考试名称、考试日期、上一场对照标签、6 个小指标（参考人数、平均得分率、及格率、优秀率、进步/退步、临界生）以及各科得分率横向条形图；「查看完整报告」链接携带当前上下文跳转到 `/analysis`。
  - 班级自动回落：初始班级（用户本人 `class_id` 对应班级，不在可访问班级内时取首班）本学期无考试时，自动切换到第一个有考试的班级且不产生重复请求；用户手动切换到无考试班级时保持该班级并显示空态，不再自动切走。
  - 超行分榜：按当前学期（选「全部」时回落首学期）展示操行分汇总前 6 名及 `term_id`/`class_id` 明细跳转链接。
  - 最近作业：展示未归档作业前 5 条、截止状态 Badge、班级与科目、格式化截止时间，附作业管理链接。
  - 最近成绩记录：展示 `/dashboard/stats` 返回的最近成绩记录表（学生、科目、成绩、考试类型）。
  - 快捷入口：成绩管理、成绩分析、作业管理、操行分明细 4 个 `<Link>` 卡片，自动附带当前班级/学期等有效 query。
- 前端职责：并发首屏加载编排、学期与班级筛选状态、图表 option 纯函数构造、错误内联展示（不重复弹错）、快捷入口 URL 拼装与参数省略。
- 后端职责（不在本模块修改，仅通过 REST 消费）：按可访问班级统计学生/班级/成绩/考勤、折算平均分与最近成绩列表、聚合班级考试与考试报告、按 `term_id` 返回操行分汇总、计算作业 `due_status` 并排序。对应 `app/modules/dashboard/router.py`、`app/modules/analytics/router.py`、`app/modules/conduct/router.py`、`app/modules/homework/router.py`。
- 边界约定：所有 HTTP 调用集中在 `apps/web/src/features/dashboard/api.ts`，从 `@web/app/apiClient` 导入 `apiClient`；不 import 其他 feature（如 analytics、scores、homework、conduct）的内部源码文件；不修改后端路由、权限、表结构或共享包。

## 2. 入口与角色

- 路由入口：`/dashboard` 映射到 `apps/web/src/features/dashboard/DashboardPage.tsx`（`export default function DashboardPage()`），在 `apps/web/src/app/router.tsx` 的显式映射表（`'../features/dashboard/DashboardPage.tsx'`）中注册，经 `import.meta.glob('../features/*/*Page.tsx')` 懒加载。
- 默认首页地位：`apps/web/src/app/router.tsx` 中根路径 index `<Navigate to="/dashboard" replace />`，未匹配的 `*` 路径也 `<Navigate to="/dashboard" replace />`。
- 菜单与导航（`apps/web/src/app/navigation.ts`）：`PAGE_REGISTRY` 中 `/dashboard` 的 `inMenu: true, adminOnly: false`，`titleKey` 为 `layout:menuDashboard`（中文“数据仪表盘”），路由 name 为 `Dashboard`，列入 `PROTECTED_ROUTE_PATHS`（21 个教师端受保护路径）。`/dashboard` 还在 `NON_HIDEABLE_PATHS`（`['/dashboard', '/profile']`）中，对任何角色都不可被页面访问配置隐藏。
- 守卫规则（`apps/web/src/app/guards.ts`）：`/dashboard` 不在 `ADMIN_REQUIRED_PATHS`（仅管理员可访问的 6 个路径）内；`routeAccessDecision` 对未登录用户跳转登录；非管理员访问隐藏页时也会被重定向到 `/dashboard` 豁免页。因此所有已登录角色（`admin`、`class_teacher`、`teacher` 等）都能进入本页。
- 角色与数据范围（后端 `app/core/dependencies.py` 的 `get_accessible_class_ids`）：
  - `admin`：可访问全部班级，概览统计覆盖全校，`GET /classes` 返回全部班级。
  - 非管理员且 `user.class_id` 非空（如班主任或绑定了班级的科任老师）：可访问班级仅 `[user.class_id]`，`GET /classes` 只返回本班；本页最近考试班级初始选 `user.class_id`，下拉候选也只有本班。
  - 非管理员且 `user.class_id` 为空（如未绑定班级的科任老师 `teacher`）：`get_accessible_class_ids` 为 `[]`，`GET /classes` 返回 `[]`；本页班级下拉为空、最近考试显示「请选择班级」空态且不请求 `/analytics/exams`，`/dashboard/stats` 返回 0 值概览，`/conduct/summary` 返回空列表显示「暂无超行分数据」，`GET /api/homeworks`（前端封装相对路径 `/homeworks`）返回空分页 `{ total: 0, data: [] }` 时显示「暂无进行中的作业」（`noActiveHomework`）空态、无内联错误 Alert 且不弹 `toast.error`。
- 前端按钮与控件不按角色隐藏：与旧版一致，学期下拉、班级下拉、4 个快捷入口链接对所有教职工角色常显（本模块有专门测试验证 `teacher` 角色下控件与链接全部可见）。能否读到非空数据完全由后端可访问范围决定；后端返回 403/400 时前端内联展示后端 `detail`。

## 3. 代码地图

非测试生产源码共 6 个文件：

- `apps/web/src/features/dashboard/DashboardPage.tsx`：唯一页面组件（默认导出）。协调首屏并发加载（`Promise.allSettled` 分两阶段）、学期/班级下拉交互、手动切班与自动切班分流、4 张统计卡、最近考试卡片与得分率图、超行分榜、最近作业、最近成绩表、4 个快捷入口链接与全部内联错误提示。
- `apps/web/src/features/dashboard/api.ts`：本域唯一 HTTP 出口，导出 `listSemesters`、`listClasses`、`getDashboardStats`、`getClassExams`、`getExamReport`、`getConductSummary`、`listRecentHomeworks` 共 7 个封装函数。
- `apps/web/src/features/dashboard/types.ts`：TypeScript 类型定义：`ClassItem`、`SemesterItem`、`RecentScoreItem`、`DashboardStats`、`ClassExamItem`、`ExamSubjectRateItem`、`ExamRankingLiteItem`、`ExamReportSummaryData`、`ConductSummaryItem`、`HomeworkItem`、`HomeworkListResponse`。
- `apps/web/src/features/dashboard/logic.ts`：纯逻辑函数：`topConductRows`（降序取前 N，默认 6，不改原数组）、`formatSignedScore`（正数带 `+`）、`conductScoreClass`（正 `text-success`、负 `text-destructive`、其他 `text-foreground`）、`getHomeworkStatusMeta`（返回 `{ kind, variant }`）、`formatDueDateTime`（本地 `M/D HH:mm`）、`computeExamProgressCounts`、`buildQuerySearch`（跳过空值并 URL 编码）、`resolveInitialExamClassId`（本人班优先、首班兜底）、`HomeworkStatusKind` 类型。
- `apps/web/src/features/dashboard/chartOptions.ts`：纯函数 `CHART_COLORS`、`getScoreRateColor` 与 `buildSubjectScoreRateBarOption`（各科得分率横向条形图 option），仅 `import type { EChartsOption } from 'echarts'`，无运行时 echarts 依赖、无中文硬编码。
- `apps/web/src/features/dashboard/errorDetail.ts`：`extractErrorDetail(error)` 只提取 `err.response.data.detail` 非空字符串，不读取 `err.message`。

语言与文档：

- 语言文件：`packages/i18n/src/locales/zh-CN/dashboard.json` 与 `packages/i18n/src/locales/en-US/dashboard.json`，namespace 为 `dashboard`，各 **68** 个扁平 key（键集合与 ICU 参数签名完全一致，英文为完整翻译、无汉字；已删除未被引用的死 key `selectSemesterPlaceholder`）。由 `packages/i18n/src/i18n.ts` 自动聚合；页面组件统一 `const { t } = useTranslation('dashboard')`。
- 关联模块文档：考试报告与学生分析详情见 [analytics 模块 README](../analytics/README.md)。

## 4. API 表

所有请求经 `apiClient`（`apps/web/src/app/apiClient.ts`，`baseURL: '/api'`，响应拦截器返回解包后的 `response.data`）。请求失败时全局拦截器已弹一次 `toast.error`，因此本模块任何 `catch` **都不再调用 `toast.error`**，只内联 `<Alert variant="error">`（默认 `role="alert"`）展示 `extractErrorDetail(err)`（后端 `detail`）或本地化回退文案；绝不展示 `err.message` 原文（如 `Network Error`、`Request failed with status code 400`）。本模块没有写入类接口，因此无成功 toast。

| 前端封装函数 | 方法与路径（相对 `/api`） | 参数 | 成功响应关键字段 | 前端使用与失败回退 key |
|---|---|---|---|---|
| `listSemesters()` | GET `/semesters` | 无 | `SemesterItem[]`（`id, name, year, is_active`），后端按 `year DESC, name DESC` 排序 | 学期下拉选项；默认取 `list[0].name` 作为初始学期；失败 `loadSemestersFailed`（优先 `detail`）并置 `semestersLoaded=true` 继续加载 |
| `listClasses()` | GET `/classes` | 无（后端已按 `get_accessible_class_ids` 过滤） | `ClassItem[]`（`id, name, grade, student_count`） | 班级下拉与初始 `examClassId`；失败 `loadClassesFailed` 并置 `classesLoaded=true`，班级下拉为空 |
| `getDashboardStats({ semester })` | GET `/dashboard/stats` | query：`{ semester }`；选择「全部」时值为 `undefined`（axios 自动省略该 query 参数，测试断言收到 `{ semester: undefined }`） | `DashboardStats`：`total_students, total_classes, total_scores, avg_score`（折算得分率口径）、`attendance_rate`、`recent_scores`（后端最多 10 条）、`class_rankings` | 概览 4 卡与最近成绩表；失败重置 4 卡为初始 0 值、内联 `detail` 或 `loadStatsFailed` |
| `getClassExams({ class_id, semester })` | GET `/analytics/exams` | query：`{ class_id, semester: semester || undefined }` | `ClassExamItem[]`：`key, label, exam_type, date, student_count, record_count` | 判断某班当前学期是否有考试并取末场 `key`；失败 `loadExamFailed`（优先 `detail`） |
| `getExamReport({ class_id, semester, exam_key })` | GET `/analytics/exam-report` | query：`{ class_id, semester, exam_key }`（注意 `semester` 传原值字符串，「全部」学期时传 `''` 空串） | `ExamReportSummaryData`：`exam`（`key, label, exam_type, date`）、`prev_exam`（可空 `{ key, label }`）、`summary`（`student_count, avg, pass_rate, excellent_rate` 等）、`subjects[]`（`subject_id, subject_name, full_score, score_rate, avg, grade_avg, grade_avg_entered`）、`rankings[]`（`rank_change`）、`critical`（`excellence, pass`） | 最近考试概况、6 小指标与得分率图；失败内联 `detail` 或 `loadExamFailed` 并清空 `examReport` |
| `getConductSummary({ term_id })` | GET `/conduct/summary` | query：`{ term_id }`（必填整数；只传这 1 个键，不传 `class_id`/`sort_by`/`order`） | `ConductSummaryItem[]`：`student_id, student_name, term_id, total_score` | 超行分榜数据源，前端再降序取前 6；`term_id` 不存在时后端返回 404，前端内联 `detail` 或 `loadConductFailed` |
| `listRecentHomeworks({ archived: false, page: 1, page_size: 5 })` | GET `/homeworks`（完整后端路径 `/api/homeworks`） | query：`{ archived: false, page: 1, page_size: 5 }`（固定只查未归档前 5 条） | `HomeworkListResponse`：`{ total, data }`，`data[]` 含 `id, title, class_name, subject_name, due_date, due_status` | 最近作业列表；失败 `loadHomeworkFailed`（优先 `detail`） |

路径区分：本模块消费作业 REST 接口 `GET /homeworks`（后端完整挂载路径 `/api/homeworks`，见 `app/modules/homework/router.py` 的 `APIRouter` 前缀），`apiClient` 的 `baseURL` 已为 `/api` 故封装内调用 `apiClient.get('/homeworks', ...)`。而前端页面路由 `/homework`（作业管理页的 `<Link to="/homework">` 跳转地址）是 React Router 前端路由，**不是**后端接口路径；二者只差一个 `s` 但语义完全不同，切勿把前端路由当 REST 路径使用。

说明：本模块**不调用** `/dashboard` 下的 `/rankings/classes`、`/rankings/students`、`/rankings/subjects/{subject_id}`、`/analysis/trends`、`/analysis/subjects` 等后端端点（旧版首页也未调用，它们不在本首页 UI 职责内）。最近考试数据来自 analytics 域的两个只读端点 `/analytics/exams` 与 `/analytics/exam-report`。

## 5. 数据模型与口径

- 整体概览 4 卡（`<Statistic>`，全部来自 `/dashboard/stats`）：
  - `statTotalStudents`（学生总数）→ `stats.total_students`。
  - `statTotalClasses`（班级数量）→ `stats.total_classes`（注意：后端按当前用户可访问班级数计算，非 admin 通常显示其可访问班级个数而非全校班级数）。
  - `statTotalScores`（成绩记录）→ `stats.total_scores`（当前学期条件下成绩行数）。
  - `statAttendanceRate`（考勤率）→ `` `${stats.attendance_rate ?? 0}%` ``；后端 `attendance_rate` 按全部考勤记录中 `status == "present"` 的比例四舍五入到 2 位小数（**不按学期过滤考勤**，与旧版一致）。
  - 后端 `avg_score`（折算得分率）在返回类型中保留但页面 4 卡未展示（与旧版一致）。
- 学期参数三套传递口径（容易踩坑，改动时必须区分）：
  - `/dashboard/stats` 与 `/analytics/exams`：传 `semester || undefined`，即选「全部」（`semester === ''`）时传 `undefined`（不产生 `semester` query）。
  - `/analytics/exam-report`：传原样字符串 `semester`（选「全部」时传 `''`），与旧版 `tryLoadExamReport` 行为一致。
  - `/conduct/summary`：不直接收学期名，前端先取 `semesters.find(s => s.name === semester) || semesters[0]` 得到 `currentTerm`，再传 `term_id: currentTerm.id`；因此选「全部」学期或匹配不到名称时回落 `semesters[0].id`（学期列表首项，通常最新学期），无学期字典时不请求并显示空榜。超行分卡右上角徽标显示当前 `semester` 或 `全部`。
- 最近考试概况口径：
  - 场次选择：对目标班级调 `getClassExams`，取返回数组**末位** `list[list.length - 1]`（后端按日期与考试类型排序，末位即最近一场），用其 `key` 调 `getExamReport`。
  - 对照徽标：`prev_exam` 非空时显示 `comparePrevTag` = `对比 {label}`（Badge `variant="secondary"`），为空时显示 `noPrevExamTag`（`无上一场对照`，Badge `variant="outline"`）。与旧版不同，本实现显式给出「无上一场对照」标签并单独显示考试日期行（`考试日期：{date}`）。
  - 6 个小指标（全部在 `role="group"` 的 `miniMetricGroupLabel` 容器内）：
    - 参考人数 `miniStudentCount` → `summary.student_count`。
    - 平均得分率 `miniAvgRate` → `` `${summary.avg}%` ``（后端 `avg` 为个人折算平均分即得分率口径，0–100，不是原始总分均值）。
    - 及格率 `miniPassRate` → `` `${summary.pass_rate}%` ``。
    - 优秀率 `miniExcellentRate` → `` `${summary.excellent_rate}%` ``。
    - 进步/退步 `miniProgressLabel` → `miniProgressValue` = `{up}↑ {down}↓`；`up`/`down` 来自 `computeExamProgressCounts(rankings)`，按后端 `rank_change` 正数记进步（`up`）、负数记退步（`down`）、`0`/`null`/`NaN`/缺失均跳过，与旧版 `rank_change > 0` / `< 0` 过滤口径完全一致。
    - 临界生 `miniCriticalLabel` → `(critical.excellence?.length ?? 0) + (critical.pass?.length ?? 0)`（优秀临界生 + 及格临界生总人数）。
- 各科得分率横向条形图（`buildSubjectScoreRateBarOption`）：
  - 数据准备：将 `subjects` **浅拷贝后反转**（`[...list].reverse()`），使第一个科目显示在横向图上方，**不修改后端返回的原数组**。
  - 坐标轴：`xAxis` 为 `type: 'value'`、`max: 100`（得分率上限固定 100%）、`axisLabel.formatter: '{value}%'`；`yAxis` 为 `type: 'category'`、`data` 为反转后的 `subject_name`（`null` 兜底 `''`）。
  - 系列：`type: 'bar'`、`barWidth: '55%'`，`data` 为逐项 `{ value: score_rate, itemStyle: { color } }`，右侧标签 `label: { show: true, position: 'right', formatter: '{c}%' }`。
  - 颜色分档 `getScoreRateColor`（使用 `CHART_COLORS`）：`score_rate` 非有限数 → `neutral`（`#64748B`）；`>= 90` → `excellent`（`#15803D`）；`>= 80` → `good`（`#0F766E`）；`>= 60` → `pass`（`#B45309`）；`< 60` → `low`（`#DC2626`）。
  - tooltip（`trigger: 'axis'`，formatter 按 `dataIndex` 在反转后的数组中定位科目，多行用数组 `.join('<br/>')`，locale 文案内不含 HTML 标签）：科目名加粗行、`满分: {full_score}`（空显示 `-`）、`得分率: {score_rate}%`；仅当 `grade_avg_entered` 非 `null`/`undefined` 时追加一行 `年级均分(录入): {grade_avg_entered}`。
  - `subjects` 为空数组时显示 `emptyNoSubjectRate`（`暂无科目得分率数据`）`Empty` 且不挂载 `EChart`。
- 超行分榜口径：
  - 数据源 `getConductSummary({ term_id })`（后端内部按可访问班级范围过滤学生并自动补齐缺失 0 分汇总行）。
  - 前端 `topConductRows(rows, 6)` 拷贝后按 `total_score` 降序排序并 `slice(0, 6)`，不改原数组（后端默认按姓名排序返回，排序由前端保证，与旧版一致）。
  - 每行展示名次 `Badge`（`aria-label` 为 `第 {rank} 名`）、`student_name` 与 `formatSignedScore`：正分 `+50` 配 `text-success`，负分 `-3` 配 `text-destructive`，0 分显示 `0` 配 `text-foreground`，非有限数显示 `-`。
- 最近作业口径：
  - 请求固定 `{ archived: false, page: 1, page_size: 5 }`；后端排序为 `is_archived ASC, due_date ASC NULLS LAST, created_at DESC`（未归档在前、截止时间近的在前、无截止按创建时间倒序垫底），因此副标题「未归档，按截止时间排序」与后端真实排序一致。
  - `due_status` 由后端 `_due_status` 计算：已归档 → `archived`；无截止时间 → `no_due`；截止时间早于当前时间 → `overdue`；距离截止 ≤24 小时 → `due_soon`；其余 → `ongoing`。
  - 前端 `getHomeworkStatusMeta` 映射 Badge variant，`homeworkStatusLabel`（组件内 `switch` 写死字面量 `t()` key）映射文案：
    - `overdue` → `hwStatusOverdue`（`已截止`），variant `destructive`（类含 `text-red-700`）。
    - `due_soon` → `hwStatusDueSoon`（`即将截止`），variant `warning`（类含 `text-amber-700`）。
    - `ongoing` → `hwStatusOngoing`（`进行中`），variant `success`（类含 `bg-green-50`）。
    - `no_due` → `hwStatusNoDue`（`未设截止`），variant `secondary`。
    - `archived` → `hwStatusArchived`（`已归档`），variant `secondary`（正常查询 `archived: false` 不会返回，仅作防御映射）。
    - 其他未知值 → `kind: 'unknown'`、文案 `'—'`（破折号非中文）、variant `secondary`。
  - 截止时间 `formatDueDateTime`：用 `new Date(value)` 转本地时间输出 `M/D HH:mm`（月日不补零、时分补零，如 `12/20 08:05`）；`due_date` 为 null 或格式化失败（非法日期字符串）时显示 `hwNoDueDate`（`无截止`）。因此「未设截止」Badge 与「无截止」时间文本是两个独立文案。
  - 班级科目行：`${hw.class_name ?? ''}${hw.subject_name ? `·${hw.subject_name}` : ''}`（如 `高一(1)班·数学`）。
- 最近成绩表：直接渲染 `stats.recent_scores`（后端按 `created_at DESC` 取最多 10 条），4 列为「学生 / 科目 / 成绩 / 考试类型」（`colStudent`、`colSubject`、`colScore`、`colExamType`），字段空值显示 `-`；空数组显示 `emptyRecentScores`（`暂无成绩记录`）。
- URL query 读取与生成：
  - **本页面不读取任何 URL query 参数**（即使通过 `/dashboard?class_id=...` 访问也忽略，学期默认首项、班级默认本人班或首班，与旧版 `Dashboard` 一致）。
  - 本页面**生成**跳转到其他页面的 URL query，统一由 `buildQuerySearch` 序列化（跳过 `''`/`null`/`undefined`，`URLSearchParams` 自动编码，空参数对象返回 `''` 不带 `?`）：

    | 跳转位置 | 目标路径 | 携带 query 键（及取值规则） | 明确不带的键 |
    |---|---|---|---|
    | 快捷入口「成绩管理」 | `/scores` | `class_id`（当前 `examClassId`，为 null 省略）、`semester`（当前学期名，「全部」时省略） | 不带 `exam_type` |
    | 快捷入口「成绩分析」 | `/analysis` | `class_id`（同上）、`semester`（同上）、`exam_type`（`examReport.exam.exam_type`，无报告时省略）、`exam_date`（`examReport.exam.date`，无报告时省略） | 不带 `exam_key` |
    | 最近考试卡内「查看完整报告」 | `/analysis` | 与「成绩分析」完全相同（共用同一 `analysisTo` 字符串） | 不带 `exam_key` |
    | 快捷入口「作业管理」与作业卡底部「查看全部作业」 | `/homework` | 无任何 query（`search === ''`） | 全部不带 |
    | 快捷入口「操行分明细」与超行分卡底部「查看操行分明细」 | `/conduct-details` | `term_id`（`currentTerm.id`，通常为当前学期或首学期 id）、`class_id`（当前 `examClassId`，为 null 省略） | 不带 `semester` |

## 6. 前端交互与状态流

- 首屏协调加载（挂载一次，`bootReady` 门控）：
  - 为避免多个独立异步请求先后落地导致部分数据在测试中/真实切换时闪烁，首屏采用两阶段 `Promise.allSettled` 协调，完成后在**同一个 React 批处理提交**中写入全部初始状态并置 `bootReady = true`：
    1. 第一阶段并发：`listSemesters()`、`listClasses()`、`listRecentHomeworks({ archived: false, page: 1, page_size: 5 })`。
    2. 计算初始值：`initialSemester = semList[0]?.name ?? ''`；`initialClassId = resolveInitialExamClassId(clsList, useAuthStore.getState().classId)`（通过非订阅式 `getState()` 一次性读取本人 `classId`，避免 auth store 后续无关 setState 触发本页重渲染）；`initialTerm = semList[0] ?? null`。
    3. 第二阶段并发：`getDashboardStats({ semester: initialSemester || undefined })`、`loadExamChain(initialClassId, initialSemester, clsList, true)`、`getConductSummary({ term_id: initialTerm.id })`（无学期字典时直接 resolve 空数组）。
  - `bootReady` 为 `false` 期间页面只渲染 `<LoadingState text={t('loadingOverview')} />`，不提前渲染半成品卡片。
  - 首屏批次已经拉取了 stats、exam、conduct 数据，因此三个更新 effect（依赖 `semester` / `examClassId` / `currentTerm`）使用 `skip*FirstRunRef` 跳过 `bootReady` 后的首次运行，避免挂载后立刻重复请求一遍。
- 学期切换：
  - 页头 `<Select aria-label="选择学期">` 显式渲染第一个 `<option value="">全部</option>`（不传 `placeholder`，避免重复空 option），其余为学期名 `s.name`。
  - `onChange` 先置 `manualClassSelectRef.current = false`（允许本学期切换后的考试自动回落），再 `setSemester`。
  - 随后触发三个更新 effect 并发刷新：`stats`（`semester: semester || undefined`）、`exam`（`loadExamChain`）、`conduct`（`currentTerm` 找不到同名学期时回落 `semesters[0]` 的 `term_id`）。作业列表与学期筛选无后端字段关联，切学期**不重拉**作业（旧版 `loadAll` 切学期会顺带重拉一次作业但返回数据不变，本实现省去这次冗余请求，见第 10 节说明）。
- 班级切换与自动回落机制（`loadExamChain` + 两个 ref）：
  - 初始 `examClassId`：`useAuthStore.getState().classId` 为正整数且在可访问 `classes` 内时取它，否则取 `classes[0]?.id ?? null`（`classes` 为空时 `null`）。
  - 自动回落（仅 `autoFallback = true` 时执行）：若 `examClassId` 为 `null` 直接清空报告不发请求；否则先请求该班 `exams` 与末场报告；若无报告且 `autoFallback` 为 true，则按 `classes` 顺序遍历其他班级，找到第一个有报告的班级 `c` 后，设置 `skipNextExamFetchRef.current = c.id`、同时更新 `examClassId = c.id` 与已拿到的 `examReport`。后续 effect 重跑时命中 `skipNextExamFetchRef` 即清空该 ref 并直接返回，因此目标班的 `/analytics/exams` 与 `/analytics/exam-report` **各只请求 1 次**，不重复拉取。
  - 手动切换班级下拉：`onChange` 先置 `manualClassSelectRef.current = true` 再更新 `examClassId`。exam effect 读取并复位该 ref（`autoFallback = !manualClassSelectRef.current`），因此手动切到无考试班级时不会去找其他班，直接显示「该班级本学期暂无成绩」（`emptyNoExamForClass`）并卸载得分率 `EChart`；手动切到有考试班级则正常加载该班最近一场报告。
  - 手动切班与切学期组合：手动切到无考试班级后再手动切学期，由于切学期重置 `manualClassSelectRef.current = false`，新学期的自动回落逻辑恢复启用（允许切到新学期有考试的其他班）。
- 超行分榜与最近成绩状态流：
  - 超行分 effect 依赖 `[bootReady, currentTerm, semestersLoaded, t]`（`currentTerm` 经 `useMemo` 缓存）：`getConductSummary` 成功更新前 6 行并清错；失败清空列表并内联 `loadConductFailed`（此时不重复渲染空态 `Empty` 以免与错误提示语义重叠）。
  - 最近成绩直接由 `stats` 派生（`Array.isArray(stats.recent_scores) ? stats.recent_scores : []`），stats 更新即自动刷新；stats 失败时 `stats` 重置为 `INITIAL_STATS`（4 项为 0、`recent_scores: []`），页面仍显示概览 4 卡与「暂无成绩记录」空态。
- 错误提示与 Alert 唯一性：
  - 页面错误全部用 `<Alert variant="error">`（默认 `role="alert"`），正常无错误时页面不存在任何 `role="alert"` 元素，因此 stats 400 失败时 `screen.findByRole('alert')` 精确命中唯一的统计数据错误提示。
  - 各区域错误独立：学期字典失败（`semestersError`）、班级字典失败（`classesError`）、统计失败（`statsError`）显示在页面顶部；考试、超行分、作业错误分别显示在各自 `Card` 内。
- 快捷链接可访问性：所有卡片底部文字链接与快捷入口 `<Link>` 都是真实 `<a>`（`react-router-dom` 的 `Link`）。4 个快捷入口 `<Link>` 显式设置 `aria-label={t('quickLink...')}`，保证可访问名称精确等于「成绩管理 / 成绩分析 / 作业管理 / 操行分明细」，不被卡片内的描述性副文案稀释；「查看完整报告」`<Link>` 同样设置 `aria-label={t('viewFullReport')}`。

## 7. 跨模块依赖

- 共享 UI（`packages/ui/src/index.ts`）：`PageHeader`、`Select`、`Statistic`、`Card`、`Badge`、`Alert`、`Empty`、`LoadingState`、`Table`/`THead`/`TBody`/`TR`/`TH`/`TD`、`EChart`。未使用 `packages/ui` 之外的第三方组件库；图标/颜色均通过 Tailwind 类与 `Badge` variant 实现。
- 应用层（只读依赖，未修改）：
  - `apps/web/src/app/apiClient.ts`：教师 `apiClient`（`@web/app/apiClient`），统一鉴权头、`/api` 前缀、`response.data` 解包、401 处理与失败 toast 去重前提（只弹一次由它负责）。
  - `apps/web/src/app/authStore.ts`：通过 `useAuthStore.getState().classId` 在挂载阶段一次性读取当前用户班级 id（测试与运行时 store 字段名均为 `classId`，同时 `userInfo.class_id` 由 store 同步维护）。
  - `apps/web/src/app/router.tsx`、`apps/web/src/app/navigation.ts`、`apps/web/src/app/guards.ts`：`/dashboard` 路由映射、菜单注册、默认跳转与守卫豁免。
- i18n（`packages/i18n/src/i18n.ts`）：`useTranslation('dashboard')`，读取 `packages/i18n/src/locales/zh-CN/dashboard.json` 与 `packages/i18n/src/locales/en-US/dashboard.json`（各 68 键）；`miniProgressValue`（`{up}↑ {down}↓`）、`comparePrevTag`（`对比 {label}`）、`examDateLabel`（`考试日期：{date}`）、`rankPositionAria`（`第 {rank} 名`）使用简单 ICU 变量插值。本模块源码未使用 `common:` key。
- 图表（`packages/ui/src/charts/EChart.tsx`）：共享 `EChart` 内部 `echarts.init`、option 更新 `setOption(..., { notMerge: true })`、ResizeObserver 自适应与卸载 `dispose()`；本模块只传 `option` 与 `height={220}`，不裸调 `echarts.init`。
- 后端路由（只读消费，未修改）：
  - `app/modules/dashboard/router.py`：`GET /dashboard/stats`。
  - `app/modules/analytics/router.py`：`GET /analytics/exams`、`GET /analytics/exam-report`。
  - `app/modules/conduct/router.py`：`GET /conduct/summary`。
  - `app/modules/homework/router.py`：`GET /api/homeworks`（前端 `apiClient` 相对路径 `/homeworks`；前端页面路由 `/homework` 仅用于 `<Link>` 跳转，二者不同）。
  - `app/modules/classes/router.py`、`app/modules/semesters/router.py`：`GET /classes`、`GET /semesters`。
- 目标跳转页面所属切片（仅 URL query 契约关联，无源码 import）：
  - `/scores`（成绩管理切片）：消费 `class_id`、`semester`——挂载初始化时读取 URL 中的 `class_id` 与 `semester` 并校验（`class_id` 须为可访问班级列表内的正整数，`semester` 须为学期字典内的学期名），校验通过后再首次拉取成绩列表；非法或越权参数不采纳。本模块链接参数表（第 5 节）生成规则不变。
  - `/analysis`（本任务的 analytics 切片）：消费 `class_id`、`semester`、`exam_type`、`exam_date`，见 [analytics 模块 README](../analytics/README.md) 的 URL query 表。
  - `/homework`（前端页面路由，作业管理页）：不带 query 直接打开作业管理默认视图（注意与 REST 接口 `/homeworks` 区分）。
  - `/conduct-details`（操行分明细切片）：消费 `term_id`、`class_id`（与 `ConductDetailsPage` 的 query 键名一致，因此这里传 `term_id` 而非 `semester`）。

## 8. 测试与验收

本域测试文件共 4 个（均在 `apps/web/src/features/dashboard/` 下），合计 **30** 个 `it` 用例。语言文件与源码 `t()` key 合法性由 `apps/web/src/features/analytics/locales.test.ts` 统一覆盖（5 个用例，跨 analytics 与 dashboard 两域共享，因此不计入下面 30 个用例数中）。本任务全部 11 个测试文件总计 **108** 个用例（Review Fix Round 1 新增 10 例：本域 +2、analytics 域 +8）。

| 测试文件 | 用例数 | 覆盖点 |
|---|---:|---|
| `apps/web/src/features/dashboard/api.test.ts` | 6 | `listSemesters`/`listClasses` 无参 GET、`getDashboardStats` 正常学期与 `{ semester: undefined }`、考试列表/报告精确 params（含 `semester: ''` 原样传给报告）、`getConductSummary` 仅传 `{ term_id }`、`listRecentHomeworks` 请求路径 `/homeworks` 且传 `{ archived: false, page: 1, page_size: 5 }`、对照 `tests/fixtures/api_and_model_baseline.json` 断言实际请求拼 `/api` 后存在于后端 GET `/api/...` 路由集合（`/api/homeworks` 契约防回归） |
| `apps/web/src/features/dashboard/logic.test.ts` | 7 | `topConductRows` 降序前 6 不改原数组、`formatSignedScore`/`conductScoreClass` 正负零与颜色、`getHomeworkStatusMeta` 精确返回 `{ kind, variant }` 覆盖全部枚举与未知值、`formatDueDateTime` 本地时间与无效/null 处理、`computeExamProgressCounts` 跳过 null/0/NaN/缺失、`buildQuerySearch` 空值省略/`%26` 编码/空对象 `''`/`{ class_id: 0 }` 保留、`resolveInitialExamClassId` 本人班与首班回落 |
| `apps/web/src/features/dashboard/chartOptions.test.ts` | 4 | `CHART_COLORS`/`getScoreRateColor` 分档与空值、横向 bar option 反转 `yAxis.data` 不改原数组、`xAxis.max=100` 与百分比 formatter、右侧 `label.formatter` 为 `'{c}%'`、per-datum 颜色、tooltip 满分/得分率/录入年级均分行（null 时省略该行）与空数组安全 |
| `apps/web/src/features/dashboard/DashboardPage.test.tsx` | 13 | 全部接口精确请求参数（含作业接口 `/homeworks` mock 与断言，前端路由链接 `pathname === '/homework'` 断言不变）、概览 4 值与标签、最近考试 6 小指标与对照标签/考试名、bar option 值与轴配置、超行分前 6 顺序与 `+50`/`-3` 颜色 testid、作业 4 种状态文案与颜色类及截止时间/两处「无截止」/「班级·科目」文本、最近成绩表、本人班不在列表回落首班、初始班无考试自动切到有考试班且不重复请求（`exams`/`exam-report` 对目标班各仅 1 次）、手动切无考试班显示空态不循环找别班且 bar 卸载、手动切有考试班加载报告、切「全部」学期三种 `semester`/`term_id` 传递口径、全空数据各 Empty 且 0 个 `echartsMockInstances` 且不请求 exams/report、5 个链接精确 URL query 键与省略规则、stats 400 detail 唯一 `role="alert"` 内联且概览保留不双 toast 不显原始 message、网络错误本地化 `加载统计数据失败` 不显 `Network Error`、非 admin `teacher` 角色控件与链接全可见、非 admin 无 `class_id` 用户首屏 `/homeworks` 返回 `{ total: 0, data: [] }` 时展示 `noActiveHomework` 空态、无内联错误 Alert 且不调用 `toast.error`、unmount 时活跃 EChart 实例全部 dispose |

验收命令与真实输出：

1. Vitest（本域 4 个测试 + analytics 7 个测试一起执行，命令严格带 `--reporter=default` 防止 junit 文件生成）：
   ```bash
   npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/analytics/api.test.ts apps/web/src/features/analytics/logic.test.ts apps/web/src/features/analytics/chartOptions.test.ts apps/web/src/features/analytics/locales.test.ts apps/web/src/features/analytics/components/ExamReport.test.tsx apps/web/src/features/analytics/components/StudentAnalysis.test.tsx apps/web/src/features/analytics/ScoreAnalysisPage.test.tsx apps/web/src/features/dashboard/api.test.ts apps/web/src/features/dashboard/logic.test.ts apps/web/src/features/dashboard/chartOptions.test.ts apps/web/src/features/dashboard/DashboardPage.test.tsx
   ```
   - 初版实现前 RED（原始 Task 10）：退出码 `1`，`Test Files 11 failed (11)`，日志 `.cache/task10-red.txt`。
   - Review Fix Round 1 TDD RED（只改测试不改源码）：退出码 `1`，`Test Files 5 failed | 6 passed (11)`、`Tests 12 failed | 96 passed (108)`，12 个失败精确覆盖 C1（`/homework` 错误路径、缺契约测试、非 admin 空作业错误分支）与 I1、M1–M4 各缺陷，无 `act(...)` 警告、无 `junit-frontend.xml`，日志 `.cache/task10-fix1-red.txt`。
   - Review Fix Round 1 GREEN（实现修复后最终代码）：退出码 `0`，`Test Files 11 passed (11)`、`Tests 108 passed (108)`（dashboard 30 + analytics 78 全过），stderr 无 `act(...)` 警告、无 stderr 段、未生成根目录 `junit-frontend.xml`，日志 `.cache/task10-fix1-green.txt`。
2. i18n 检查：`node scripts/i18n_check.mjs --scope apps/web/src/features/dashboard` → `[i18n:check] Checked 6 source files: OK (0 violations)`，退出码 0；合并执行 `node scripts/i18n_check.mjs --scope apps/web/src/features/analytics --scope apps/web/src/features/dashboard` 输出 `Checked 16 source files: OK (0 violations)`（退出码 0，日志 `.cache/task10-fix1-i18n.txt`）。删除 `dashboard` 死 key `selectSemesterPlaceholder` 后两语言各 68 键 parity 与 `locales.test.ts` 5/5 通过。
3. 类型检查：`npx tsc -p tsconfig.json --noEmit`，本切片 `analytics` 与 `dashboard` 自有文件 0 错误（跨切片并行修复期间其他目录的瞬时错误经重试核对，详见 `task-10-report.md` 的 Review Fix Round 1 记录）。
4. 链接自检：两篇 README 的 Markdown 相对链接与反引号仓库路径经脚本只读自检 100% 存在。

## 9. 常见修改指南

- 修改卡片文案或新增标签：
  - 编辑 `packages/i18n/src/locales/zh-CN/dashboard.json` 与 `packages/i18n/src/locales/en-US/dashboard.json`（当前各 **68** 键），保持扁平 key、中英一致与 ICU 参数签名一致（仅使用 `{var}` 简单参数，字符串内不放 ASCII 单引号 `'`）。
  - 组件 `t()` 必须写字面量 key（`locales.test.ts` 静态扫描）；像 `homeworkStatusLabel` 一样用 `switch (kind)` 分支返回 `t('hwStatusOverdue')` 等固定 key，不要写 `t(`hwStatus${kind}`)`。
  - 不要在 JSX 文本、`aria-label`、`placeholder`、toast 参数中直接写中文，也不要写 `t('a') + t('b')` 字符串拼接（`scripts/i18n_check.mjs` 会报违规）。多字段拼接使用单一模板字符串或 `t('key', { ... })` ICU 变量插值。
- 调整概览卡指标或增删统计项：
  - 修改 `DashboardPage.tsx` 中 `overviewGroupLabel` 网格内的 `<Statistic>`（当前 4 列布局 `sm:grid-cols-2 lg:grid-cols-4`）与 `INITIAL_STATS`；若接口新增字段需同步 `types.ts` 的 `DashboardStats`。注意 `avg_score` 后端已是得分率口径，若展示需加 `%` 或明确标签。
- 调整最近考试小指标或图表配色/分档：
  - 6 个小指标位于 `miniMetricGroupLabel` 容器；进步/退步计数逻辑在 `logic.ts` 的 `computeExamProgressCounts`（对应旧版 `rank_change > 0` / `< 0`），修改口径需同步改 `logic.test.ts` 与 `DashboardPage.test.tsx`。
  - 得分率图只改 `chartOptions.ts` 的 `buildSubjectScoreRateBarOption` 与 `getScoreRateColor`（纯函数，不要在函数内写中文 label，新文案通过 `labels` 参数从 `DashboardPage.tsx` 的 `t(...)` 传入）。注意 `yAxis.data` 元素需为 `string`（`subject_name` 可空时用 `?? ''`），否则 TypeScript 会报 ECharts `YAXisOption` 类型错误。空 `subjects` 必须走组件内 `Empty` 分支不挂载 `EChart`。
- 调整自动切班逻辑或首屏请求：
  - 首屏数据统一在 `DashboardPage.tsx` 挂载 effect 的两阶段 `Promise.allSettled` 中组织；新增首屏必加载的数据源时，建议并入首阶段或第二阶段批次一次性 `setState` 并 `setBootReady(true)`，不要新增独立的 `useEffect` 无门控并发 setState（容易产生加载闪烁和 `act(...)` 未包裹警告）。
  - 若新增依赖 `semester` 或 `examClassId` 的更新 effect，记得同样用 `skip*FirstRunRef` 跳过首屏后的第一次运行（因为首屏批次已拉过初始数据），避免首次渲染重复请求。
  - 区分 `manualClassSelectRef`（手动切班不自动找别班）与 `manualClassSelectRef.current = false`（学期变化恢复自动回落）以及 `skipNextExamFetchRef`（自动切班后防止二次重拉），三者配合是「自动切班零重复请求」的关键。
- 修改快捷入口跳转参数：
  - 统一使用 `logic.ts` 的 `buildQuerySearch`（自动跳过 `''`/`null`/`undefined` 并编码），不要手写 `?class_id=${...}&semester=${...}`（学期名含中文或 `&` 时必须编码）。
  - 目标页消费的键名要对齐：去 `/analysis` 用 `class_id, semester, exam_type, exam_date`（不要传 `exam_key`）；去 `/conduct-details` 用 `term_id, class_id`（不要传 `semester`）。修改后跑 `DashboardPage.test.tsx` 中链接断言用例。
  - 快捷入口 `<Link>` 若内部包含多行描述文字，务必保留显式 `aria-label`（值等于链接标题），否则 `getByRole('link', { name })` 与屏幕阅读器读到的名称会混入描述文案。
- 接入 TanStack Query 重构注意事项：当前使用显式 `useEffect` + `useState`（任务允许两种方式之一）。若改为 `useQuery`，需保持测试中断言的 `apiClient.get` 精确参数形状（尤其是 `getDashboardStats` 的 `{ params: { semester: undefined } }` 与报告的 `semester: ''`）与卸载清理行为，并保证组件继续复用 `api.ts` 导出入口。

## 10. 已知边界

1. 后端 `/dashboard/stats` 的统计口径边界（`app/modules/dashboard/router.py`，未修改）：
   - `attendance_rate` 不接收 `semester` 过滤（SQL 只按 `class_id in class_ids` 统计全部考勤记录），切换学期时考勤率不变，与旧版行为一致。
   - `total_classes` 是当前用户可访问班级数量（非 admin 通常等于 1，未绑定班级的 `teacher` 等于 0），标签虽叫「班级数量」但并非全校班级总数。
   - `recent_scores` 后端固定取 `created_at DESC` 的前 10 条（受 `semester` 过滤，无「全部」时也只显示最近录入的 10 条），本模块表格全部展示，无分页控件。
2. 学期切换不重拉最近作业：作业卡片数据来自 `listRecentHomeworks({ archived: false, page: 1, page_size: 5 })`（作业本身无 `semester` 字段），仅在挂载首屏拉取一次；切换学期只刷新统计、最近考试与超行分榜，作业列表保持初始 5 条（若需要切学期也重拉作业，可在挂载 effect 的依赖中处理，但需注意与首屏批次去重）。
3. 超行分学期回落：选「全部」学期时超行分榜**不是跨学期汇总**，而是回落到 `semesters[0]`（学期列表第一个，通常为最新学期）的 `term_id` 查询单学期榜；右上角徽标显示「全部」是学期下拉当前值的直接反映，阅读者可能误以为展示跨学期总榜。这与旧版 `sem = list.find(...) || list[0]` 的口径一致。
4. `exam-report` 在「全部」学期下传 `semester: ''`（真实后端行为已对照源码核实，**不会 404**）：后端 `app/modules/analytics/router.py` 的 `get_exam_report` 把空串 `semester=''` 传给 `_load_class_scores(db, class_id, semester)`，后者在 `if semester:` 处因空串为 falsy 而**跳过学期过滤**，因此只要该 `exam_key` 在跨学期考试中存在就正常返回 **HTTP 200**（不返回 404）；此时考试列表与报告取跨学期序列的最近一场，`prev_exam` 也是跨学期序列的前一场。真实的副作用在后端该接口内部两处无条件相等过滤：`Score.semester == semester` 与 `GradeSubjectAverage.semester == semester`（`semester` 为空串时匹配不到任何非空学期名），导致返回的 `subjects[].grade_avg` 与 `grade_avg_entered` 均为 `None`（前端 `null`）。Dashboard 最近考试卡只使用 `summary`、`subjects[].score_rate`、`rankings[].rank_change` 与 `critical`，**不使用也不展示 `grade_avg` / `grade_avg_entered`**，因此手动选「全部」时卡片正常展示、不报错（超行分卡回落首学期见第 3 条）；且首屏默认学期取 `semesters[0]?.name ?? ''`（有学期字典时恒为非空最新学期名），默认状态根本不会进入 `semester=''` 分支。
5. `exam_date` 为空的历史成绩记录：`exam.key` 可能回退用 `created_at` 日期，报告内 `exam.date` 也可能为 null；此时「考试日期」显示 `考试日期：-`，快捷链接省略 `exam_date`（只带 `exam_type` 跳入 `/analysis` 后按该类型最新场预选）。
6. 年级均分与得分的量纲差异：得分率条形图 x 轴固定 `max: 100`，展示 `score_rate`（百分比）；tooltip 中的 `grade_avg_entered` 是人工录入的原始分（例如 140 分），单位与得分率不同（因此 label 明确写「满分」「得分率」「年级均分(录入)」区分）。录入均分本身不在条形图中画成柱条，仅在 tooltip 与成绩分析页展示。
7. 年级均分录入入口不在本页：本页只读展示得分率与报告摘要，录入/清空年级均分与设置本场满分均在成绩分析页完成；本页「成绩分析」快捷链接已携带 `exam_type` 与 `exam_date` 精确定位该场考试。
8. 首屏加载期间无部分卡片渐进展示：为换取状态原子一致与无重复请求，`bootReady` 置 true 前只显示全页 `LoadingState`。若某一个后端接口极慢（如 `/homeworks` 接口响应缓慢），首屏所有卡片都会等该批 `Promise.allSettled` 全部 settle 后才显示（单个接口 reject 不会卡住，只有 pending 极慢才会延迟首屏渲染）。
9. 未消费 URL query 与手动班级清空：本页不读取 `location.search`，用户在地址栏改 `?class_id=1` 不会生效；班级下拉虽带「选择班级」空 option（`Select` 的 `placeholder` 生成），若用户手动选回空 option，`examClassId` 变为 `null`，考试卡显示「请选择班级」且快捷链接省略 `class_id`。
10. 超行分榜未传 `class_id` 给后端：后端 `/conduct/summary` 内部已按 `get_accessible_class_ids` 限定学生范围（非 admin 仅本人可管理班级），因此非 admin 看到的就是本班超行分前 6；但快捷链接与卡内链接跳 `/conduct-details` 时携带的是当前考试概况选中的 `examClassId`（自动回落后可能是其他有考试班 id，仅 admin 会出现这种情况）。非 admin 的 `examClassId` 不会超出其可访问班级集合，因此不会因此产生跨班越权链接。
