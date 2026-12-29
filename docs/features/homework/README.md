# 作业管理模块（homework）

## 1. 职责与边界

- 核心职责：面向教师端提供作业列表查询与筛选（班级、科目、归档状态）、服务端分页、发布作业、编辑作业、归档/取消归档、删除作业、查看作业详情，以及按后端 `due_status` 展示 5 种截止状态标签与 i18n 剩余时间副文本。
- 本模块只有一个教师端页面：`HomeworkPage`（路由 `/homework`）。表单弹窗 `HomeworkFormDialog` 同时承担“布置作业”（新建 POST）与“编辑作业”（编辑 PUT）两种模式；详情查看使用页面内 `Dialog`。
- 前端边界：
  - 所有 HTTP 请求只能经 `apps/web/src/features/homework/api.ts`（使用 `@web/app/apiClient`，`baseURL: '/api'`，返回解包数据）；禁止组件内裸 `axios`、`fetch` 或拼 `/api`。
  - 跨域字典接口 `/classes`、`/subjects` 也在本切片 `api.ts` 内直接请求，**绝不 import `classes`、`subjects`、`students` 等其他 feature 的文件**。
  - 默认筛选只看未归档：前端初始请求显式传 `archived=false`。注意后端 `GET /homeworks` 的 query 参数名是 **`archived`**（不是 `is_archived`），且后端参数默认 `None`（不传会返回全部含已归档），所以前端必须显式传 `false` 才能实现“默认只看未归档”。
  - 后端 `PUT /homeworks/{id}` 的 schema `HomeworkUpdate` **没有 `class_id` 字段**，且路由只更新 `is not None` 的字段；因此前端编辑弹窗锁定班级下拉，且无法在编辑时清空已有的科目或截止日期；作业正文 `content` 编辑时传 `''` 可以正常清空（详见第 5、10 节）。
  - 不负责后端截止时间计算口径的修改、科目/班级维护、家长端作业列表（家长端只读视图不在本模块）。本模块不修改后端任何文件。
- 与旧版的关键修复：
  - 旧版页面有新建/编辑两种对话框模式的标题分支，但表格只有“查看/归档/取消归档/删除”按钮，且 `submitForm` 只实现了新建分支（从未调用更新接口）。本实现补齐了行内 `编辑` 按钮（`setEditingHomework(item)` 直接用当前行数据预填）和真正的 `PUT /homeworks/{id}` 提交。
  - 旧版提交 `due_date` 使用 `new Date(...).toISOString()`（转 UTC 会导致本地时间偏移 8 小时，而后端用朴素本地 `datetime.now()` 比较）。本实现用 `toLocalIsoDateTime` 输出本地朴素时间 `'YYYY-MM-DDTHH:mm:ss'`，与后端无时区日期时间比较口径一致。
  - 旧版筛选变化与 `resetFilters` 不重置 `page`（停留在第 N 页筛选容易得到空白页）。本实现任何筛选变更及重置都先把 `page` 重置为 `1`。
  - 旧版自建 axios 且错误处理 `toast.error` 重复弹窗；本实现统一走 `apiClient` 并内联 `<Alert variant="error">` 展示后端字符串 `detail`。

## 2. 入口与角色

- 精确入口文件：`apps/web/src/features/homework/HomeworkPage.tsx`（[源码直达](../../../apps/web/src/features/homework/HomeworkPage.tsx)），`export default function HomeworkPage()`，对应 URL `/homework`。
  - 已在 `apps/web/src/app/router.tsx` 的 `ROUTE_MODULE_PATHS` 注册：`'/homework': '../features/homework/HomeworkPage.tsx'`。
  - 导航元数据（`apps/web/src/app/navigation.ts`）：`PAGE_REGISTRY` 中 `{ path: '/homework', inMenu: true, adminOnly: false, titleKey: 'layout:menuHomework' }`；`ROUTE_TITLES['/homework']` 为 `{ name: 'Homework', titleKey: 'layout:menuHomework' }`。
  - 在 `PROTECTED_ROUTE_PATHS` 中，不在 `ADMIN_REQUIRED_PATHS` 中；路由守卫 `routeAccessDecision` 要求已登录，并受 `page_access` 隐藏页配置约束（被隐藏时重定向 `/dashboard`）。
- 角色判定（前端 `isStaff` 与后端 `app/core/permissions.py` 的 `is_staff` 一致）：
  - `isStaff = isStaffUser({ isAdmin, isClassTeacher, isTeacher }) = isAdmin || isClassTeacher || isTeacher`（来自 `useAuthStore`；`isTeacher` 仅表示 `role === 'teacher'`，所以三者必须或运算，覆盖 `admin`、`class_teacher`、`teacher`）。
  - `isStaff === true`：显示页头“布置作业”按钮，以及每行 `编辑`、归档/取消归档、`删除` 按钮；`HomeworkPage` 的 `handleToggleArchive` / `handleDelete` 与 `HomeworkFormDialog` 的 `handleSubmit` 首行都有 `if (!isStaff) return` 守卫。
  - `isStaff === false`（例如 `student` 或其他非教职工角色）：只能看到筛选器、分页器和每行的 `查看`（`tc('view')`）按钮，不显示任何写按钮；直接调用 handler 也会被守卫拦截。
  - 后端硬约束：发布/修改/归档/删除在 `app/modules/homework/router.py` 全部要求 `is_staff(current_user)`（否则 403 `只有教师可以...`）；查看列表/详情任何登录用户可访问，但受班级范围限制。
- 班级数据范围（后端 `get_accessible_class_ids` 与 `_require_class_access`）：
  - `admin`：可访问所有班级；`class_teacher`/`teacher` 若 `user.class_id` 非空仅可访问本班；非 admin 且 `class_id` 为空可访问班级为 `[]`（列表直接返回 `{ total: 0, data: [] }`）。
  - 非 admin 显式传不在可访问范围内的 `class_id` 查询或操作作业返回 403 `无权访问该班级的作业`；`GET /classes` 本身也只返回当前用户可见班级，所以前端班级下拉不会列出越权班级（测试中为 admin 场景验证全部班级筛选，与后端行为一致）。

## 3. 代码地图

- 页面与弹窗：
  - `apps/web/src/features/homework/HomeworkPage.tsx`：`HomeworkPage` 主页面。
    - 常量与类型：`PAGE_SIZE = 20`；`type ArchiveFilter = 'unarchived' | 'archived' | 'all'`；`archivedParamFromFilter(filter)`（`'unarchived' -> false`、`'archived' -> true`、`'all' -> null`）。
    - 核心函数：`queryList`（带 `listSeqRef` 单调序号与 `mountedRef` 守卫的列表请求，成功返回 `{ total, data }`、否则返回 `null`）、`reloadCurrentPage`（按 `pageRef.current` 与最新筛选 ref 重拉并按响应 `total` 收敛越界页码）、`handleResetFilters`、`handleView(item)`（`getHomework` 后开详情 Dialog）、`handleToggleArchive(item)`（归档与取消归档双向 `confirmDialog`）、`handleDelete(item)`。ref 包括 `listSeqRef`、`mountedRef`、`pageRef`、`classIdRef`、`subjectIdRef`、`archiveFilterRef`（渲染期同步最新 state）。
    - 主要 state：`items`、`total`、`page`（默认 1）、`classId`（默认 null）、`subjectId`（默认 null）、`archiveFilter`（默认 `'unarchived'`）、`classes`、`subjects`、`pageError`（页面唯一 `<Alert variant="error" data-testid="homework-page-error">`）、`formOpen`/`editingHomework`、`detailOpen`/`detailItem`。
  - `apps/web/src/features/homework/components/HomeworkFormDialog.tsx`：发布/编辑弹窗 `HomeworkFormDialog`。
    - Props：`{ open, homework: HomeworkItem | null, classes, subjects, isStaff, defaultClassId, onOpenChange, onSaved }`（`homework === null` 为新建；非 null 为编辑）。
    - 字段：`titleLabel`（`Input`）、`classLabel`（`Select`，编辑时 `disabled={Boolean(homework)}` 并显示 `editClassLockedHint`）、`subjectLabel`（`Select`）、`dueDateLabel`（`<Input type="datetime-local">`）、`contentLabel`（`Textarea`）；底部提示 `editOptionalFieldsHint`（只说明科目与截止日期在后端仅值非空时更新、清空不生效，**不含正文**——正文编辑传 `''` 可清空）。
    - 提交：通过 `Dialog` 的 `onSubmit={(event) => void handleSubmit(event)}`（内部阻止表单默认提交）；footer 为 `tc('cancel')`（`type="button"`）+ 提交按钮（`type="submit"`，新建文案 `publishSubmitButton`、编辑文案 `tc('save')`）。错误：字段错误走 `FormField error`，提交/后端错误走单一 `<Alert variant="error" data-testid="homework-form-error">`。
- 逻辑、HTTP、类型与错误解析：
  - `apps/web/src/features/homework/homeworkLogic.ts`：纯逻辑模块。导出 `DUE_STATUS_META`、`getDueStatusMeta`、`computeDueStatus`、`computeRemainingTime`、`getRemainingTimeMessage`、`validateHomeworkForm`、`toLocalIsoDateTime`、`isValidDateTimeLocalInput`、`toDateTimeLocalInput`、`isStaffUser`。
  - `apps/web/src/features/homework/api.ts`：唯一 HTTP 出口。导出 `listHomeworks`、`getHomework`、`createHomework`、`updateHomework`、`archiveHomework`、`deleteHomework`、`listClasses`、`listSubjects`。
  - `apps/web/src/features/homework/types.ts`：`ClassItem`、`SubjectItem`、`DueStatus`（5 值联合类型 `'archived' | 'overdue' | 'due_soon' | 'ongoing' | 'no_due'`）、`DueStatusMeta`、`HomeworkItem`、`HomeworkListResponse`、`HomeworkCreateBody`、`HomeworkUpdateBody`（无 `class_id`）、`RemainingDescriptor`、`RemainingMessage`。
  - `apps/web/src/features/homework/errorDetail.ts`：`extractErrorDetail`（只取 `response.data.detail` 非空字符串）、`extractHttpStatus`、`resolveErrorMessage`（422 数组 detail 或网络错误回退本地化文案，绝不渲染 `Network Error`）。
- 语言文件与测试：
  - `packages/i18n/src/locales/zh-CN/homework.json` 与 `packages/i18n/src/locales/en-US/homework.json`：namespace `homework`，扁平 key（`keySeparator: false`），每种语言各 **66** 个 key（Review Fix Round 1 新增 `unarchiveConfirmTitle`、`unarchiveConfirmMessage`（含 `{title}`）、`unarchiveConfirmAction` 三个取消归档确认 key），zh/en key 集合与 ICU `{param}` 签名完全一致，英文无汉字无撇号；由 `packages/i18n/src/i18n.ts` 自动聚合注册。通用按钮用 `tc(...)`（`save/cancel/confirm/edit/view/delete/reset/actions` 等）。
  - 测试共 4 个文件、**36** 个用例：
    - `apps/web/src/features/homework/homeworkLogic.test.ts`（8 个）：`DUE_STATUS_META` 5 值与 5 种不同 variant 映射、未知/原型键回退、`computeDueStatus` 优先级与 24h 边界、`computeRemainingTime` 纯函数边界（archived 优先、无截止/非法日期、精确 0ms、逾期、23h59m59.999s -> 23 小时、`24h - 1ms` -> 23 小时、`24h` 整 -> 1 天、`48h` 整 -> 2 天等）、`getRemainingTimeMessage` ICU 变量映射、`validateHomeworkForm`、`toLocalIsoDateTime` / `toDateTimeLocalInput` 双向转换与非法输入。
    - `apps/web/src/features/homework/api.test.ts`（5 个）：源码静态检查（只用 `apiClient`、无 axios/裸 fetch/字符串 `'/homework'`）与 `listHomeworks` 参数序列化（`archived=false/true`、省略 nullish `archived/class_id/subject_id`）、详情 GET 单参、POST/PUT body 与路径、`archiveHomework` PUT body `{ is_archived }`、DELETE、跨域 `/classes` `/subjects` 调用参数。
    - `apps/web/src/features/homework/HomeworkPage.test.tsx`（19 个，与文件内 `it` 顺序一一对应）：① 默认 `archived=false` 请求 `/homeworks` 与分页参数；② 班级/科目/归档状态筛选及重置均重置 `page=1`（含慢初始响应不覆盖快筛选响应的 `listSeqRef` 竞态场景）；③ 5 种 `due_status` Badge variant 全部不同且未知状态安全回退 `'—'`；④ 剩余时间经 i18n 文案渲染覆盖 overdue/hours/days/no_due 分支；⑤ staff 显示写按钮、非 staff 隐藏；⑥ 发布校验标题与班级后 POST 精确 body 并刷新列表；⑦ 编辑预填并只 PUT `HomeworkUpdate` 字段（不含 `class_id`）；⑧ 归档仅在 `confirmDialog` 确认后执行，取消不发请求；⑨ 取消归档同样需 `confirmDialog` 确认（独立 `unarchiveConfirmTitle`/`unarchiveConfirmMessage` 文案，取消不发 PUT，确认后发 `is_archived=false`）；⑩ 删除经 `confirmDialog` 确认后 DELETE 并刷新列表；⑪ 查看时请求详情接口，列表含 `createdAtColumn` 发布时间列，详情弹窗展示 7 项（标题、班级、科目、截止日期、发布人、发布时间、换行保留正文 `whitespace-pre-wrap`）；⑫ 弹窗 400 字符串 `detail` 内联展示且不 `toast.error`，数组 detail（422 等）回退本地化文案；⑬ 列表 403 内联 `detail` 与网络错误本地化回退且不 `toast.error`、不显示 `Network Error`；⑭ 第 2 页归档最后一条（total 21→20）自动收敛回第 1 页；⑮ 第 2 页删除最后一条自动收敛；⑯ `total=41` 第 3 页删除最后一条后页码与数据同步收敛回第 2 页；⑰ 编辑清空正文 PUT 发送 `content: ''` 且重开正文为空（测试 PUT mock 与后端一致按 `!== undefined && !== null` 判断）；⑱ `vi.spyOn(Date, 'now')` 固定时钟下 `now+1h+30s` 显示 1 小时、`now+24h+30s` 显示 1 天（验证去掉 60s 回拨）；⑲ 慢归档 PUT 期间用户翻到第 2 页，PUT resolve 后按 `pageRef.current` 第 2 页重拉而不覆盖回第 1 页。
    - `apps/web/src/features/homework/locales.test.ts`（4 个）：双语 key parity 与 ICU 参数签名、英文质量（无中文/撇号/`$t`）、全量消息 smoke format、运行时 i18n 资源注册与动态状态/剩余时间 key 解析。

## 4. API 表

所有路径相对 `apiClient` 的 `baseURL: '/api'`（服务端完整前缀 `/api/homeworks` 定义在 `app/modules/homework/router.py`）。非 2xx 由全局 HTTP 拦截器 `toast.error` 一次；本模块所有 `catch` **不再调用 `toast.error`**，只把字符串 `detail`（经 `resolveErrorMessage`）写入内联 `Alert`。列表失败写入页面级 `homework-page-error`，弹窗失败写入 `homework-form-error`。

| 方法 | 路径（相对 baseURL `/api`） | 请求参数 / Body | 成功响应 | 前端使用与权限/错误处理 |
|---|---|---|---|---|
| GET | `/homeworks` | query：`page`（1-based，`≥1`）、`page_size`（固定 `20`）、`archived`（`false` 未归档 / `true` 已归档 / **省略该键** 表示全部；注意键名不是 `is_archived`）、`class_id`（可选正整数，null 省略）、`subject_id`（可选正整数，null 省略） | `{ total: number, data: HomeworkItem[] }` | 服务端分页与筛选；后端排序 `is_archived ASC, due_date ASC NULLS LAST, created_at DESC`；非 admin 限定在可访问班级，越权 `class_id` 返回 403 `无权访问该班级的作业` 内联展示 |
| GET | `/homeworks/{id}` | 仅 path `id`（`apiClient.get` 单参调用） | `HomeworkItem`（含 `class_name`、`subject_name`、`creator_name`、`created_at`、`is_archived`、`due_status`） | 点击 `查看`（`handleView`）拉详情后弹窗（渲染 7 项：标题、班级、科目、截止日期、发布人、发布时间、正文）；失败写入页面 `pageError`（`detailLoadFailed` 或后端 `detail`） |
| POST | `/homeworks` | body（`HomeworkCreateBody`）：`{ title: trim后字符串, content: trim后非空则字符串否则null, class_id: number, subject_id: number\|null, due_date: 'YYYY-MM-DDTHH:mm:ss'\|null }` | `HomeworkItem` | 仅 `isStaff`（后端 `is_staff` 否则 403 `只有教师可以布置作业`）；班级须存在（404 `班级不存在`）且可访问（403）；成功 `toast.success` + 关弹窗 + 重拉当前页列表 |
| PUT | `/homeworks/{id}` | body（`HomeworkUpdateBody`，**绝不包含 `class_id`**）：`{ title: string, content: string, subject_id: number\|null, due_date: string\|null }`（编辑空正文传 `''`） | `HomeworkItem` | 仅 `isStaff` 且班级可访问；后端只对非 `null` 字段更新（`if data.x is not None`）：`content` 传 `''` **会清空**正文，传 `null` 才跳过；`subject_id`/`due_date` 传 `null` 不会清空；成功 `toast.success` + 关弹窗 + `reloadCurrentPage`（含页码收敛） |
| PUT | `/homeworks/{id}/archive` | body 精确 1 键：`{ is_archived: true \| false }`（`archiveHomework(id, isArchived)`） | `HomeworkItem` | 仅 `isStaff` 且班级可访问；后端设 `is_archived` 并设 `archived_at = now`（取消归档则 `null`）。前端归档/取消归档均需 `confirmDialog` 确认（见第 6 节），成功后 `reloadCurrentPage` 重拉并收敛越界页码 |
| DELETE | `/homeworks/{id}` | 仅 path `id` | `{ message: string }`（`作业已删除`） | 仅 `isStaff` 且班级可访问；先 `confirmDialog`（`danger: true`）确认后调用；成功 `toast.success` + `reloadCurrentPage`（重拉最新 `pageRef.current` 并收敛越界页码） |
| GET | `/classes` | 无（`listClasses()` 单参） | `ClassItem[]` | 筛选下拉与弹窗班级下拉；后端按角色过滤可访问班级 |
| GET | `/subjects` | 无（`listSubjects()` 单参） | `SubjectItem[]` | 科目筛选与科目下拉；直接由本切片 `api.ts` 请求 `/subjects`，不引用 subjects feature |

## 5. 数据模型与口径

- 后端 ORM 与 Schema（`app/modules/homework/models.py`、`app/modules/homework/schemas.py`）：
  - 表 `homeworks`（`Homework`）：`id`、`title`、`content`（可空）、`class_id`（FK `classes.id`）、`subject_id`（可空）、`due_date`（`DateTime` 可空，朴素本地时间）、`created_by`、`is_archived`（默认 `False`）、`archived_at`（可空）、`created_at`、`updated_at`。
  - `HomeworkItem.due_status`（`DueStatus`）由后端 `_due_status(h)` 在每次响应时实时计算，**不是数据库列**；`HomeworkCreate` 字段为 `title/content/class_id/subject_id/due_date`；`HomeworkUpdate` 只有 `title/content/subject_id/due_date` 四个可选字段（无 `class_id`、无 `is_archived`，归档只能走 `/archive`）。
- `due_status` 的 5 个值、判定优先级与 Badge 映射（`DUE_STATUS_META` + `getDueStatusMeta`）：

  | `due_status` 值 | 后端判定规则（`app/modules/homework/router.py` 的 `_due_status`） | i18n key（namespace `homework`） | zh-CN 文案 | `Badge` `variant` |
  |---|---|---|---|---|
  | `archived` | `h.is_archived == True`（**最高优先级**，即使已过期也算归档） | `dueStatusArchived` | 已归档 | `secondary` |
  | `overdue` | 未归档、有 `due_date`、且 `due < now`（严格小于） | `dueStatusOverdue` | 已截止 | `destructive` |
  | `due_soon` | 未归档、有 `due_date`、`due >= now` 且 `(due - now) <= 24h`（含恰好 24h 整、含恰好等于 now 的 0ms 边界） | `dueStatusDueSoon` | 即将截止 | `warning` |
  | `ongoing` | 未归档、有 `due_date`、且距截止 `> 24h` | `dueStatusOngoing` | 进行中 | `success` |
  | `no_due` | 未归档且 `due_date` 为空（null/None） | `dueStatusNoDue` | 未设截止 | `outline` |

  - 上述 5 个 variant `secondary` / `destructive` / `warning` / `success` / `outline` **互不相同**。
  - `getDueStatusMeta(value)` 用 `Object.prototype.hasOwnProperty.call` 防原型链键污染（如传入 `'constructor'` 不会命中原型属性）；遇到未知字符串、`null`、`undefined` 返回 `{ labelKey: null, variant: 'secondary' }`，页面渲染 `<Badge variant="secondary">—</Badge>`，**绝不把原始未知字符串泄露到界面**。
  - 前端纯函数 `computeDueStatus(item, now = new Date())` 镜像同一套规则（`archived` -> 无日期/非法日期 `no_due` -> `diff < 0` `overdue` -> `diff <= 24*3600*1000` `due_soon` -> `ongoing`），供纯逻辑测试与本地判断使用；列表 Badge 直接消费后端返回的 `item.due_status`。
- 剩余时间文案口径（`computeRemainingTime` + `getRemainingTimeMessage`）：
  - 纯函数 `computeRemainingTime(item, now)` 返回判别联合 `RemainingDescriptor`：
    - `item.is_archived` 为 true（**archived 优先于一切**，即使已过截止也不显示“已超时”）、`!item.due_date`、`due_date` 解析为 `Invalid Date` -> `{ kind: 'none' }`。
    - `ms = dueMs - nowMs` 满足 `ms < 0` -> `{ kind: 'overdue' }`（恰好 `ms === 0` 不算逾期，落入 0 小时分支）。
    - `hours = Math.floor(ms / 3600000)`：`hours < 24` -> `{ kind: 'hours', hours }`（注意 `24h - 1ms` 时 `hours = 23`，仍显示小时；恰好 `24h` 时 `hours = 24`，进入天数分支）。
    - 否则 `days = Math.floor(hours / 24)` -> `{ kind: 'days', days }`（恰好 `24h` -> `1` 天，恰好 `48h` -> `2` 天，`48h - 1ms` -> `Math.floor(23... /24)` 即 47 小时整除后 `1` 天）。
  - `getRemainingTimeMessage(desc)` 映射为 i18n 消息描述 `RemainingMessage`：
    - `overdue` -> `{ key: 'remainingOverdue' }`（文案“已超时”，无变量）
    - `hours` -> `{ key: 'remainingHours', vars: { hours } }`（文案 `剩 {hours} 小时`，ICU 普通变量 `{hours}`）
    - `days` -> `{ key: 'remainingDays', vars: { days } }`（文案 `剩 {days} 天`，ICU 普通变量 `{days}`）
    - `none` -> `null`
  - 组件渲染时：`remainingMsg` 非空则调 `t(msg.key, msg.vars)`（无 `vars` 时单参 `t(msg.key)`，**绝不写 `t(...) +` 拼接**）；`remainingMsg` 为 null 时有 `due_date`（如归档且有截止日）显示 `'—'`，无 `due_date` 显示 `t('noDueDate')`（“无”）。
  - 渲染参考时刻无偏移：`HomeworkPage` 传给 `computeRemainingTime` 的参考时刻是 `remainingReferenceNow = new Date(Date.now())`（真实当前时刻，**已去掉原先的 `-60_000` 回拨**），`computeRemainingTime` 自身 `Math.floor` 到整小时，毫秒流逝只会在真正跨过整小时/24h 边界时进位，不会在 `1h00m30s` 或 `24h00m30s` 处少算。注意页面没有定时刷新 `now` state，剩余文本只在组件重渲染时按当时 `Date.now()` 重算（与后端响应快照 `due_status` 一样不会随停留秒数自动走字）。测试若用未固定的 `Date.now() + 2h` 构造夹具，应给夹具留余量（如 `+60_000`）或用 `vi.spyOn(Date, 'now')` 固定时钟，切勿在产品代码回拨时间。
- 日期时间格式化口径：
  - 表格截止日期列 `item.due_date ? formatDateTime(item.due_date) : '—'`（`formatDateTime` 来自 `@teacher-desk/i18n`，按当前语言环境与 `Intl.DateTimeFormat` 格式化）；不再使用硬编码 `toLocaleString('zh-CN')`。
  - 表单 `datetime-local` 与接口 `due_date` 转换：
    - `toLocalIsoDateTime('2026-12-30T12:30')` -> `'2026-12-30T12:30:00'`（补 `:00` 秒；带秒则保留秒），空字符串 -> `null`。**不调用 `.toISOString()`**，避免 UTC 偏移。
    - `toDateTimeLocalInput('2027-01-10T12:00:00')` -> `'2027-01-10T12:00'`（朴素字符串直接截取前 16 位；带时区偏移或 `Z` 的字符串才用 `Date` 本地分量换算）。
    - `isValidDateTimeLocalInput` 校验非空输入是否符合 `YYYY-MM-DDTHH:mm`（可选 `:ss`）。
- 列表排序与分页口径：后端 `GET /homeworks` 固定按 `is_archived` 升序（未归档在前）、`due_date` 升序且 `NULLS LAST`、`created_at` 降序排列；前端不做本地重排，直接使用响应 `data` 顺序。`total` 来自服务端（`HomeworkListResponse.total`），`Pagination` 1-based，`pageSize=20`。

## 6. 前端交互与状态流

- 挂载与筛选/分页状态流：
  - 挂载时 `useEffect` 并发调用 `listClasses()` 和 `listSubjects()`（各自 `cancelled` 标志防卸载后 setState，失败由全局拦截器 toast，不阻塞列表），同时通过 `queryList` 请求初始列表（默认参数为 `page=1, page_size=20, archived=false`，`class_id`/`subject_id` 省略）。
  - 班级筛选 `classId`（`Select` 值 `''` -> `null`）、科目筛选 `subjectId`（`''` -> `null`）、归档状态 `archiveFilter`（`RadioGroup`，选项 `unarchived`/`archived`/`all`，label 分别为 `unarchivedOption`/`archivedOption`/`allArchiveOption`）：任一 `onChange`/`onValueChange` 都先 `setPage(1)` 再设新筛选值。之后由依赖 `[page, classId, subjectId, archivedParam]` 的 effect（用 `filterMountedRef` 跳过首次挂载，避免与挂载请求重复发两次）统一调 `queryList(page, classId, subjectId, archivedParam)`。
  - `handleResetFilters`（重置按钮 `tc('reset')`）：恢复 `classId=null`、`subjectId=null`、`archiveFilter='unarchived'`、`page=1`；若原本就全是默认值且 `page=1` 则 state 不变（React 不触发多余 effect），否则依赖变化触发一次带 `archived=false` 的请求。
  - 归档筛选 `archiveFilter='all'` 时 `archivedParamFromFilter` 返回 `null`，`api.ts` 的 `listHomeworks` 省略 `archived` 键（后端 `archived=None` 返回全部），而不是传 `archived=false`。
- 防过期响应覆盖（`listSeqRef` 单调递增序号守卫）：
  - `queryList` 内部每次执行先 `const seq = ++listSeqRef.current`，请求成功或失败回来后都检查 `if (seq !== listSeqRef.current || !mountedRef.current) return null` 再执行 `setItems` / `setTotal` / `setPageError`（或清空错误）；成功返回 `{ total, data }` 供调用方做页码收敛判定。列表表格含 `creatorColumn` 与 `createdAtColumn`（发布时间 `formatDateTime(item.created_at)`）列。
  - 这解决了真实竞态：挂载或慢筛选请求尚未返回时用户立即改了筛选，新的快响应先到达渲染新列表，随后较慢的旧响应到达会被序号守卫直接丢弃，不会把列表覆盖回旧筛选结果。组件也不会因列表失败产生未捕获 rejection（`queryList` 内部 try/catch 完整兜底）。
- 发布与编辑流（`HomeworkFormDialog`）：
  - 打开发布：页头按钮（文案 `t('createButton')`）仅 `isStaff` 渲染；点击时先 `if (!isStaff) return`，`setEditingHomework(null)` 并 `setFormOpen(true)`；弹窗 `useEffect` 在打开时执行 `setClassId(homework?.class_id ?? defaultClassId)`，其中 `defaultClassId={classId}`（页面当前班级筛选值，若已选筛选班级则自动预选该班，否则 `null`）。
  - 打开编辑：行内 `tc('edit')` 按钮（仅 `isStaff`）直接执行 `setEditingHomework(item)` 与 `setFormOpen(true)`（用当前行数据预填，不额外发 GET）；`useEffect` 在 `open/homework/defaultClassId` 变化时预填 `title/classId/subjectId/dueDateLocal/content`（日期经 `toDateTimeLocalInput(homework.due_date)`）并清空上次错误状态。班级 Select `disabled` 且附提示 `editClassLockedHint`。
  - JS 校验（不使用原生 `required` 属性）：`validateHomeworkForm` 返回 `fieldErrors`（`title` trim 非空否则 `errorTitleRequired`、`class_id` 非 null 否则 `errorClassRequired`），写回 `setFieldErrors` 后由各 `FormField error` 展示；日期非空但 `isValidDateTimeLocalInput` 不通过时写 `dueDateError`（`t('errorDueDateInvalid')`）走日期 `FormField error`。存在任一字段错误即 `return` 不发请求（不会把字段错误同时写进底部 `Alert`，避免文案重复）。
  - 提交 body：新建 `createHomework`（POST `/homeworks`）发 5 个精确键 `{ title, content, class_id, subject_id, due_date }`（新建空 content -> `null`，空 `subject_id` -> `null`，空 `due_date` -> `null`）；编辑 `updateHomework`（PUT `/homeworks/{id}`）只发 4 个键 `{ title, content, subject_id, due_date }`（**不含 `class_id`**），其中编辑空 content 序列化为 **`''`** 而非 `null`（后端 `if data.content is not None` 对 `''` 成立从而写入空串清空；`subject_id`/`due_date` 空值仍为 `null` 且不生效）。
  - 结果处理：成功 -> 编辑 `toast.success(t('updateSuccess'))` / 新建 `toast.success(t('createSuccess'))` -> `onOpenChange(false)` 关闭弹窗 -> `await onSaved()`（父组件 `reloadCurrentPage` 按 `pageRef.current` 与最新筛选 ref 重拉并收敛越界页码，`onSaved` 外层有 try/catch 兜底）；失败 -> `setSubmitError(resolveErrorMessage(error, t('saveFailed')))` 在 `homework-form-error` 内联展示，弹窗保持打开，已输入内容不丢失，不调用 `toast.error`。
- 查看详情流（`handleView`）：
  - 行内 `tc('view')` 对所有登录角色可见，点击调 `getHomework(item.id)`（`GET /homeworks/{id}`）拿到最新详情后打开 `Dialog`（`title={t('detailDialogTitle')}`，**不传 footer**，关闭用头部固定的 `common:close` X 按钮，避免重名按钮）。详情弹窗渲染 **7 项**：作业标题（`titleLabel` -> `title`）、所属班级（`classLabel` -> `detailItem.class_name ?? classes.find(...)?.name ?? '—'`）、所属科目（`subjectLabel` -> `subject_name ?? subjects 查找 ?? '—'`）、截止日期（`dueDateLabel` -> `formatDateTime` 或 `noDueDate`）、发布人（`creatorColumn` -> `creator_name ?? '—'`）、发布时间（`createdAtColumn` -> `formatDateTime(created_at)` 或 `'—'`）、作业内容（`contentLabel` -> 带 `whitespace-pre-wrap` 的容器保留换行，`detailItem.content ?? ''`）。失败统一写入页面 `homework-page-error` 内联 Alert（页面已删除原先永不显示的死 state `detailError` 及弹窗内不可达 Alert）。
- 归档 / 取消归档双向确认规则（`handleToggleArchive`，按 brief“归档/取消归档确认”裁决统一）：
  - 首行守卫 `if (!isStaff) return`；进入函数先捕获 `const wasArchived = item.is_archived`（避免后续 `await` 期间引用对象被外部原地改写导致分支反转）。
  - **归档（`wasArchived === false`）**：调用 `await confirmDialog({ title: t('archiveConfirmTitle'), message: t('archiveConfirmMessage', { title: item.title }), confirmText: tc('confirm'), cancelText: tc('cancel') })`；若用户取消（resolve `false`）直接 `return`，不发 PUT。确认后调 `archiveHomework(item.id, true)`（body `{ is_archived: true }`）。
  - **取消归档（`wasArchived === true`）**：**同样调用 `confirmDialog`**（这是相对旧版“取消归档免确认”的有意行为变更，遵循 brief 字面规格）：参数为 `{ title: t('unarchiveConfirmTitle'), message: t('unarchiveConfirmMessage', { title: item.title }), confirmText: t('unarchiveConfirmAction'), cancelText: tc('cancel') }`（独立文案不与归档确认混淆）；取消不发 PUT，确认后调 `archiveHomework(item.id, false)`（body `{ is_archived: false }`）。
  - 成功后 `toast.success(wasArchived ? t('unarchiveSuccess') : t('archiveSuccess'))` 并 `reloadCurrentPage()`（默认 `archived=false` 下刚归档的项从当前筛选结果移除，`total` 减少时自动收敛页码）；失败写入 `homework-page-error`（`resolveErrorMessage(error, t('archiveFailed'))`），不二次 toast。
- 删除流（`handleDelete`）：
  - 首行守卫 `if (!isStaff) return`；`await confirmDialog({ title: t('deleteConfirmTitle'), message: t('deleteConfirmMessage', { title: item.title }), confirmText: tc('confirm'), cancelText: tc('cancel'), danger: true })`；用户取消直接返回；确认后 `deleteHomework(item.id)` -> `toast.success(t('deleteSuccess'))`（`homework` namespace 自身的 `deleteSuccess`）-> `reloadCurrentPage()`；失败写入 `homework-page-error`（`resolveErrorMessage(error, t('deleteFailed'))`）。`reloadCurrentPage` 会自动按最新 `total` 收敛越界 `page`（详见下方“页码收敛”）。
- 页码收敛与 mutation 后重拉（`reloadCurrentPage`）：
  - 读取最新 `targetPage = pageRef.current` 及当前 `classIdRef`/`subjectIdRef`/`archiveFilterRef` 快照调 `queryList`；`await` 返回后再次确认组件仍挂载且 `pageRef` 与各筛选 ref 未变（若期间用户又翻页/改筛选则直接放弃本次收敛，交由最新筛选 effect 的结果）。
  - 计算 `maxPage = Math.max(1, Math.ceil(res.total / PAGE_SIZE))`：若 `targetPage > maxPage` 则 `setPage(maxPage)`；否则若 `targetPage > 1 && res.data.length === 0 && res.total > 0` 则 `setPage(Math.max(1, targetPage - 1))`。**只调 `setPage` 不手动再调一次 `queryList`**，由已有 `[page, classId, subjectId, archivedParam]` effect 恰好拉取一次有效页，因此不会出现 `totalPages` 缩小后分页器内部钳制显示页与表格数据错页或“上一页/下一页全禁用”的空页死锁。
  - 归档/删除 `await` 期间若用户已手动翻到新页，`pageRef.current` 保证重拉的是用户当前所在的新页而非闭包旧页（`listSeqRef` 序号守卫同时保证它覆盖更早发出的旧列表请求）。

## 7. 跨模块依赖

- HTTP 与状态：`apps/web/src/app/apiClient.ts`（`apiClient`）；`apps/web/src/app/authStore.ts`（`useAuthStore` 的 `isAdmin`、`isClassTeacher`、`isTeacher`）。不修改这些文件。
- 路由与守卫：`react-router-dom`（页面本身不使用 `useSearchParams`，URL query 不参与本模块筛选同步）；`apps/web/src/app/router.tsx`（`ROUTE_MODULE_PATHS` 懒加载）、`apps/web/src/app/navigation.ts`（`PAGE_REGISTRY`、`PROTECTED_ROUTE_PATHS`）、`apps/web/src/app/guards.ts`（`routeAccessDecision` 与 `page_access` 隐藏页）。
- UI 组件库：`@teacher-desk/ui`（`packages/ui/src/`）的 `PageHeader`、`Button`、`Select`、`RadioGroup`、`Badge`、`Table`/`THead`/`TBody`/`TR`/`TH`/`TD`、`Pagination`、`Dialog`、`FormField`、`Input`、`Textarea`、`Alert`、`Empty`（空态）、`confirmDialog`、`toast`。不修改 `packages/ui`。
- i18n 与日期格式化：`react-i18next` 的 `useTranslation('homework')` 与 `useTranslation('common')`；`@teacher-desk/i18n` 的 `formatDateTime`（实现在 `packages/i18n/src/format.ts`）；namespace `homework` 由 `packages/i18n/src/i18n.ts` 的 `import.meta.glob` 自动从 `packages/i18n/src/locales/zh-CN/homework.json` 与 `en-US/homework.json` 聚合。
- 跨域后端接口（只读，经本切片 `api.ts`）：`/classes`（后端 `app/modules/classes/router.py`）与 `/subjects`（后端 `app/modules/subjects/router.py`）。严禁跨目录 import `features/classes/**` 或 `features/subjects/**` 的代码。
- 测试基础设施：`tests/frontend/setup.tsx` 的 `renderWithProviders`。

## 8. 测试与验收

- 严格 Vitest 命令（单线程、关闭文件并行，**禁止裸 `vitest run`**）：
  ```bash
  npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/homework/locales.test.ts apps/web/src/features/homework/homeworkLogic.test.ts apps/web/src/features/homework/api.test.ts apps/web/src/features/homework/HomeworkPage.test.tsx
  ```
  本切片实际结果（Review Fix Round 1 后复跑实测）：**4 个测试文件全部通过，36 个用例通过**（`HomeworkPage.test.tsx` 19、`homeworkLogic.test.ts` 8、`api.test.ts` 5、`locales.test.ts` 4）。全 Task 13 合并 GREEN 为 **13 文件 / 123 用例全部通过、exit 0、0 `act(...)` 警告、0 unhandled rejection**（日志见 `.cache/task13-fix1-green.txt`）。
- i18n 静态检查：`node scripts/i18n_check.mjs --scope apps/web/src/features/homework` -> `[i18n:check] Checked 6 source files: OK (0 violations)`（检查 `HomeworkPage.tsx`、`HomeworkFormDialog.tsx`、`api.ts`、`homeworkLogic.ts`、`types.ts`、`errorDetail.ts` 共 6 个非测试源文件）。
- 类型检查：`npx tsc -p tsconfig.json --noEmit` 退出码 0。
- 测试编写与排错要点（后续改测试或组件时参考）：
  - 测试里的 `t` helper 签名必须转发变量：`const t = (key: string, vars?: Record<string, string | number>) => String(vars ? i18n.t(\`homework:${key}\`, vars) : i18n.t(\`homework:${key}\`))`，否则断言 `remainingHours`/`remainingDays` 时拿到的还是 `{hours}`/`{days}` 未插值模板，也会触发 TS2345。
  - `i18n.t(key, vars)` 第二参显式传 `undefined` 不满足 i18next 类型重载，所以要写成三元按有无 `vars` 分别调用。
  - 多条作业 mock 可能共享同一个 `due_status`（如两条 `ongoing`），断言 Badge 文本要用 `within(row)` 限定行作用域，避免 `getByText` 匹配多个元素；断言筛选后出现的特定行文本时，等待锚点要选只有新筛选响应才有的行文本（不要用首屏已存在的文本当 `findByText` 锚点，否则会提前返回看到旧数据）。
  - 非 admin 角色下 mock `/classes` 只返回本班选项，测跨班 `class_id` 筛选参数时应先把 auth 种子设为 `admin`（与后端 `/classes` 对 admin 返回全部班级一致），否则 `<select>` 找不到对应 `option` 会把 value 退化为 `''`。

## 9. 常见修改指南

- 修改截止状态映射（文案/variant）：只改 `apps/web/src/features/homework/homeworkLogic.ts` 的 `DUE_STATUS_META` 和对应 locale JSON 的 `dueStatus*` key；注意 5 个状态必须保持 5 种不同 `BadgeVariant`，未知值回退 `{ labelKey: null, variant: 'secondary' }` 渲染 `'—'` 的契约不要破坏。若改 `due_status` 取值集合本身，必须先改后端 `_due_status` 与 schema 注释（不在本切片前端单独改）。
- 调整剩余时间档位规则（例如把“即将截止”阈值从 24h 改成 48h）：同步修改 `homeworkLogic.ts` 的 `computeDueStatus` 与 `computeRemainingTime` 中的 `DAY_HOURS` / 阈值比较，以及后端 `_due_status`（需后端任务配合）和 `homeworkLogic.test.ts` 中的 `24h-1ms`、`24h`、`48h` 边界断言。页面里的 `remainingReferenceNow` 在 `HomeworkPage.tsx` 一处定义为 `new Date(Date.now())`（无偏移）。
- 新增表单字段：先确认后端 `HomeworkCreate` / `HomeworkUpdate` 支持该字段；在 `types.ts` 增加请求字段、`homeworkLogic.ts` 增加校验/序列化纯函数、`HomeworkFormDialog.tsx` 增加 `FormField`（JS 校验写 `error` prop）并在 POST/PUT 分开组装精确 body（PUT 不要混入 `class_id`）。补充 `api.test.ts` 和 `HomeworkPage.test.tsx` 的精确 body 断言。
- 新增 i18n 文案 key：在 `packages/i18n/src/locales/zh-CN/homework.json` 和 `en-US/homework.json` 同时添加扁平 key（当前各 **66** 个），保持 ICU 参数一致、英文无撇号无汉字；不要运行全量 extract 或伪本地化脚本；用 `locales.test.ts` 和 `i18n_check.mjs` 验证。
- 若后端以后修复了“编辑时无法清空科目/截止日期”的问题（支持显式 null 或 `exclude_unset` 语义区分未传与 null）：需要同步改 `HomeworkFormDialog` 的提交逻辑、`editOptionalFieldsHint` 提示文案（zh/en）以及 `HomeworkPage.test.tsx` 中关于 PUT body 的断言。

## 10. 已知边界

- **编辑只有科目与截止日期无法清空（真正的后端口径限制）；正文可清空**：后端 `PUT /homeworks/{id}` 对 `content`、`subject_id`、`due_date` 都用 `if data.x is not None:` 判断是否更新。前端编辑时正文 `content` 传 `''`（空串不是 `None`），后端会真实写入空串清空正文；只有 `subject_id`（int）与 `due_date`（datetime）不能靠空串清空（传 `''` 会 422），传 `null` 又被 `is not None` 跳过，所以这两项清空不生效——弹窗底部 `editOptionalFieldsHint` 文案也只提示科目与截止日期两项（正文无 hint 拦截，用户可正常清空）。新建时正文留空仍传 `null`。把标题清空则被前端 `validateHomeworkForm` 拦截。
- **编辑不能改班级**：后端 `HomeworkUpdate` 没有 `class_id`，前端编辑弹窗将班级 `Select` 设为 `disabled` 并在 PUT body 中省略 `class_id`（显示 `editClassLockedHint`）。要换班级只能删除后在新班级重新发布。
- `due_date` 时区假设：后端以朴素本地时间 `datetime.now()` 比较 `due_date`，本模块 `toLocalIsoDateTime` 输出无时区后缀的本地时间与之匹配；若数据库中已有带时区偏移或 UTC ISO 字符串的历史数据，`toDateTimeLocalInput` 对带 `Z`/`+08:00` 的字符串会按本地时区换算成 `datetime-local` 值，展示层 `formatDateTime` 也按浏览器本地时区显示。
- 前端 `computeDueStatus` 与后端 `due_status` 在边界瞬间的一致性：后端 `overdue` 用严格 `due < now`，`due_soon` 用 `<= 24h`；前端 `computeDueStatus` 同口径，而 `computeRemainingTime` 在 `ms === 0` 时返回 `{ kind: 'hours', hours: 0 }`（显示“剩 0 小时”而非“已超时”），页面参考时刻为真实 `new Date(Date.now())`（无 60 秒回拨），因此 `<1h`（含距截止不足 1 小时的任意秒数）按 `Math.floor` 显示“剩 0 小时”（与旧版 `Math.floor` 口径一致），整小时首分钟不再少算。剩余文本与 `due_status` Badge 都是最近一次响应/渲染的快照，页面无定时器自动刷新剩余文本；Badge 始终以后端返回的 `item.due_status` 为准，前端不重算覆盖。
- 写操作后页码自动收敛的边界：删除、归档（在当前筛选下移除记录）或编辑保存后统一走 `reloadCurrentPage` 自动收敛 `page` 到 `maxPage`（见第 6 节），**不再存在 `totalPages` 缩小后“点上一页即可恢复”的问题**（旧描述已更正：`totalPages=1` 时共享 `Pagination` 的上一页按钮本身是禁用的）。剩余极端边界：若其他客户端在本页数据返回与用户操作之间并发大量增删，或用户在收敛触发的 `setPage` 提交前瞬间又手动点了页码，依赖 `listSeqRef` 与 `[page, ...]` effect 最终一致，不会把过期闭包页强写回 state；共享 `Pagination.tsx` 本身未做修改（其内部 `currentPage` 钳制仍只在组件内生效，由页面侧保证 `page` 收敛到有效范围）。
- 写按钮的权限依赖 `useAuthStore` 三个布尔 flag：若测试或调用方只手动 set 了 `userInfo.role = 'teacher'` 而忘记同步 `isTeacher: true`，`isStaff` 会为 false。组件遵循项目 `useAuthStore` 既有契约（登录时 store 负责同步这些 flag）。
- 页面筛选条件不写入 URL query：`/homework` 刷新浏览器后回到默认 `archived=false`、`class_id=null`、`subject_id=null`、`page=1`。这是当前实现的有意口径（旧版同样未同步 URL）。
- 分页 `pageSize` 固定 20：`PAGE_SIZE = 20` 写死且 `Pagination` 不开放每页条数切换下拉（后端支持 `page_size` 1–100，如需恢复旧版 `[10,20,50,100]` 切换能力，可在 `Pagination` 增加 `onPageSizeChange` 并让筛选变化一样重置 `page=1`）。
- 归档接口 body 是后端未强类型化的 `dict`：后端 `bool(data.get("is_archived", True))` 在缺键时默认 true，因此前端必须始终显式传布尔值 `{ is_archived: ... }`（`archiveHomework` 已保证这一点）。
