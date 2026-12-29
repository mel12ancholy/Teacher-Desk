# 班级管理模块（classes）

## 1. 职责与边界

- 职责：维护教学班（班级）基础资料，提供班级列表查询（含学生人数与创建日期）以及班级的新增、编辑、删除入口。
- 前端职责：渲染列表与加载/空态，按管理员身份控制写操作入口，提供新增/编辑表单弹窗（名称必填、年级 1–12）与删除二次确认，失败时在页面或弹窗内联展示后端 `detail`。
- 后端职责：按当前登录用户的可访问班级范围过滤读取结果；校验管理员写权限；拒绝删除仍有学生的班级；在删除空班时清理依附于该班级的业务数据并解绑教师账号与通知。
- 不负责：学生档案维护（归 `docs/features/students/README.md`）、班级科目配置（归 subjects 模块）、任课教师档案维护（归 `docs/features/teachers/README.md`）、账号绑定班级关系维护（归 users 模块）。本模块不维护独立的班级成员关系表。

## 2. 入口与角色

- 前端路由：`/classes`，在 `apps/web/src/app/router.tsx` 的 `ROUTE_MODULE_PATHS` 中映射到懒加载页面 `../features/classes/ClassesPage.tsx`，默认导出组件为 `ClassesPage`。
- 菜单入口：`apps/web/src/app/navigation.ts` 的 `PAGE_REGISTRY` 中 `/classes` 配置 `inMenu: true, adminOnly: true`（标题 key 为 `layout:menuClasses`）。
- 路由守卫：`/classes` 属于 `apps/web/src/app/navigation.ts` 中 `ADMIN_REQUIRED_PATHS` 与 `PROTECTED_ROUTE_PATHS`。`apps/web/src/app/guards.ts` 的 `routeAccessDecision` 判定顺序为：未登录重定向 `/login`；非管理员访问 `/classes` 重定向 `/dashboard`；管理员还受 `hiddenPages`（页面访问配置）之外的放行规则保护（`/classes` 若被配置隐藏同样会被重定向到 `/dashboard`，仅 `/page-access` 对管理员特免）。
- 页面内角色控制：`ClassesPage` 通过 `useAuthStore((state) => state.isAdmin)` 订阅管理员标记。非管理员看不到「新增班级」按钮、「操作」表头列以及行内「编辑」「删除」按钮（防御性双保险，与后端写接口 `is_admin` 校验一致）。
- 数据范围角色口径：后端 `get_accessible_class_ids`（`app/core/dependencies.py`）对管理员返回全部班级 ID，对非管理员仅返回 `user.class_id`（若该用户绑定了班级），因此直接调用读取接口时非管理员也只能看到自己有权限的班级。

## 3. 代码地图

前端（均在 `apps/web/src/features/classes/` 下）：

- `ClassesPage.tsx`：默认导出 `export default function ClassesPage()`；页面状态（列表、加载、错误、弹窗开关、编辑目标、表单值、字段错误、提交中状态）全部使用 `useState`；内部包含 `loadClasses`、`handleAdd`、`handleEdit`、`handleDelete`、`handleSubmit` 与内联弹窗 JSX。
- `api.ts`：HTTP 封装，唯一出口为 `apiClient`（从 `@web/app/apiClient` 导入）。导出 `listClasses`、`getClass`、`createClass`、`updateClass`、`deleteClass`。
- `types.ts`：导出 `ClassItem`、`ClassPayload` 类型。
- `api.test.ts`：API 路径、参数与错误透传单测（6 个用例）。
- `ClassesPage.test.tsx`：页面角色权限、渲染、增删改、年级与名称校验、400 错误内联展示组件测试（12 个用例）。

后端与共享依赖：

- `app/modules/classes/router.py`：`/api/classes` 路由实现与删除级联清理逻辑。
- `app/modules/classes/schemas.py`：`ClassCreate`、`ClassUpdate`、`ClassResponse`。
- `app/modules/classes/models.py`：SQLAlchemy 模型 `Class`（表 `classes`）。
- `app/core/dependencies.py`：`get_accessible_class_ids`；`app/core/permissions.py`：`is_admin`；`app/core/security.py`：`get_current_active_user`。
- `packages/i18n/src/locales/zh-CN/classes.json`、`packages/i18n/src/locales/en-US/classes.json`：命名空间 `classes` 的双语扁平词条（各 18 个 key，含年级校验文案 `gradeInvalid`）。
- `packages/shared/src/http.ts`：`createHttpClient` 拦截器解包响应并处理 401/错误 toast；`packages/ui/src/components/` 下的 `Dialog`、`FormField`、`InputNumber`、`Input`、`Button`、`Table`、`Alert`、`PageHeader`、`LoadingState` 等基础组件。

## 4. API 表

前端统一通过 `apiClient` 调用（`baseURL` 为 `/api`，故 `api.ts` 中路径写作 `'/classes'`，下表给出完整 HTTP 路径）。所有接口均要求请求头携带有效 Bearer Token（`get_current_active_user`）。

| 方法 | 完整路径 | 权限 | 参数 / 请求体 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/classes` | 登录用户；按 `get_accessible_class_ids` 过滤 | 无 query 参数 | `ClassResponse[]`（数组），每项含 `id/name/grade/created_at/student_count` | 401 未认证 |
| POST | `/api/classes` | 仅管理员（`is_admin`） | JSON 体 `ClassCreate`：`{ name: string, grade: number }`（前端 `api.ts` 发送完整 `ClassPayload`） | `ClassResponse`（HTTP 200，FastAPI 默认状态码），`student_count: 0` | 403 `只有管理员可以创建班级`；422 字段类型不符 |
| GET | `/api/classes/{class_id}` | 登录用户，且 `class_id` 在可访问范围内 | 路径参数 `class_id: int` | `ClassResponse`（含实时统计的 `student_count`） | 403 `无权访问该班级`；404 `班级不存在`（注意路由先检查可访问范围再查库） |
| PUT | `/api/classes/{class_id}` | 仅管理员 | 路径参数 `class_id: int`；JSON 体 `ClassUpdate`：`{ name?: string \| null, grade?: number \| null }`（前端总是发送 `{ name, grade }`） | `ClassResponse`（含更新后的 `student_count`） | 403 `只有管理员可以修改班级`；404 `班级不存在` |
| DELETE | `/api/classes/{class_id}` | 仅管理员 | 路径参数 `class_id: int` | `{ "message": "班级删除成功" }` | 403 `只有管理员可以删除班级`；404 `班级不存在`；400 `该班级下还有学生，无法删除`；500 `删除班级失败：...` |

补充口径：

- 后端 FastAPI 默认状态码为 `200`（`POST` 未显式声明 `status_code=201`，以实际响应 `200` 为准）。
- 前端 `api.ts` 函数与后端映射：`listClasses()` → `GET /api/classes`；`createClass(data)` → `POST /api/classes`；`getClass(id)` → `GET /api/classes/{id}`；`updateClass(id, data)` → `PUT /api/classes/{id}`；`deleteClass(id)` → `DELETE /api/classes/{id}`。页面当前只调用 `listClasses/createClass/updateClass/deleteClass`，`getClass` 作为 API 层完整能力保留并由 `api.test.ts` 覆盖。

## 5. 数据模型与口径

- ORM 模型 `Class`（`app/modules/classes/models.py`，表 `classes`）：
  - `id`：整型主键，自增并带索引。
  - `name`：字符串，非空（数据库层未加唯一约束，班级重名由管理端自律）。
  - `grade`：整型，非空；前端 `InputNumber` 声明 `min={1} max={12} step={1}`（作为 ARIA/提示约束），新增默认值为 `1`，提交前由 `handleSubmit` 强制校验 `1–12` 整数。
  - `created_at`：带时区时间戳，服务端默认 `func.now()`。
- 关联关系（模型 `relationship`）：`teachers`（`User`，`back_populates="class_obj"`）、`students`（`Student`）、`scores`（`Score`）、`attendances`（`Attendance`）。这些关系本身不设数据库级 `ON DELETE CASCADE`，由后端路由显式清理。
- `student_count` 口径：不存表字段，由后端每次查询 `Student` 表中 `class_id == c.id` 的记录数实时计算并填充到 `ClassResponse.student_count`（默认 `0`）。列表页逐个班级查询一次计数（N+1 查询），前端直接展示 `row.student_count ?? 0`。
- `ClassResponse` 字段：`id: int`、`name: str`、`grade: int`、`created_at: datetime`（JSON 序列化为 ISO 字符串）、`student_count: int = 0`。
- 前端类型（`types.ts`）：
  - `ClassItem`：`{ id: number; name: string; grade: number; student_count?: number; created_at?: string }`。
  - `ClassPayload`：`{ name: string; grade: number }`。
- 表单与校验口径：
  - 表单草稿 state 类型为 `{ name: string; grade: number | null }`（区别于通信类型 `ClassPayload`）。新增默认 `{ name: '', grade: 1 }`；编辑预填 `{ name: row.name, grade: row.grade ?? 1 }`。
  - 名称校验：`form.name.trim()` 非空（纯空格视为空），失败显示本地化文案 `classNameRequired`（中文「请输入班级名称」）。
  - 年级校验（提交时，`handleSubmit` 内同步执行）：`form.grade !== null && Number.isInteger(form.grade) && form.grade >= 1 && form.grade <= 12`。不满足时设置 `gradeError = t('gradeInvalid')`（中文「年级必须为 1-12 的整数」，英文「Grade must be an integer between 1 and 12」），由 `<FormField label={t('grade')} error={gradeError}>` 内联展示并 `return`，**不发 HTTP 请求、不调用 `toast.error`、不关弹窗**。用户在年级输入框中重新输入时清除 `gradeError`。
  - `InputNumber` 清空回调 `value === null` 直接写入草稿 `grade: null`（输入框保持空字符串 `''`，**不再立即跳回 `1`**）；`0`、`13`、`1.5` 等越界或非整数值允许作为草稿输入显示，提交时被上述整数范围校验拦截。
  - 提交体：校验全部通过后构造 `const payload: ClassPayload = { name: form.name, grade: form.grade }`（此时 TypeScript 收窄 `grade` 为 `number`；`name` 不额外 trim 后提交，与后端直接保存 `name` 的行为一致）。
- 日期展示口径：列表「创建时间」使用 `useFormatters()` 的 `formatDate(row.created_at)`（按当前界面语言环境格式化日期），`created_at` 为空时显示 `'-'`；`TeachersPage` 同类字段使用 `formatDateTime`，注意两页精度不同。

## 6. 前端交互与状态流

- 初次加载：挂载 `useEffect` 调用 `loadClasses()`，内部调用 `listClasses()`（`GET /api/classes`）。加载期间若列表为空显示 `LoadingState`；成功后将数组写入 `classes` 并清空 `pageError`（非数组响应兜底为 `[]`）；失败设置 `pageError` 并结束 `loading`。
- 新增流程：点击「新增班级」（`addClass`）→ 重置 `isEdit=false`、`editingId=null`、`form={ name: '', grade: 1 }`、清空 `nameError`/`gradeError`/服务端错误 → 打开 `Dialog`（标题 `addClass`）。填写名称与年级后点击「确认」（`common:confirm`，`type="submit"`）→ 校验名称与年级（非空整数且 1–12，失败仅内联报错不发请求）→ 调 `createClass` → 成功 `toast.success(t('createSuccess'))`（「创建成功」）→ 关闭弹窗并重新拉取列表。
- 编辑流程：点击行内「编辑」→ `isEdit=true`、`editingId=row.id`、表单预填该行 `name/grade` → 打开 `Dialog`（标题 `editClass`）→ 提交调 `updateClass(editingId, payload)` → 成功 toast `updateSuccess`（「修改成功」）→ 关闭弹窗并刷新列表。
- 防重复提交：`saving` 为 `true` 时直接返回，`Button` 同时设置 `loading={saving}`。`Dialog` 通过 `onSubmit` 属性包裹原生 `<form>`，支持在输入框按 Enter 提交。
- 删除流程：点击行内「删除」→ 调 `confirmDialog({ title: t('common:info'), message: t('deleteConfirmMessage'), confirmText: t('common:confirm'), cancelText: t('common:cancel'), danger: true })`（中文消息「确定删除该班级吗?」）。返回 `false` 时不发请求；确认后调 `deleteClass(row.id)` → 成功 toast `deleteSuccess`（「删除成功」）、清空 `pageError` 并重新加载列表。
- 后端删除空班的副作用（`app/modules/classes/router.py` 单事务提交，异常回滚并返回 500）：
  - 删除引用该班的 `Score`、`Attendance`、`Homework`、`SeatingChart`、`ExamFullScore`、`ClassSubject` 记录。
  - 将 `Notification.class_id` 批量更新为 `NULL`（保留通知内容本身）。
  - 将绑定该班的教师账号 `User.class_id` 更新为 `NULL`（保留账号）。
  - 删除 `classes` 行本身。若班下仍有 `Student`，在清理前直接返回 400 `该班级下还有学生，无法删除`。
- 错误展示与 toast 去重契约：`apiClient`（`apps/web/src/app/apiClient.ts`）的全局 `onError` 已对非 2xx 请求弹出一次错误 toast，401 走 `handleUnauthorized` 清理会话并跳转 `/login`（不弹 toast）。因此页面 `catch` 分支**不再调用** `toast.error`，只把 `err.response.data.detail`（非空字符串时）或本地化兜底文案（`loadFailed` / `operationFailed` / `deleteFailed`）写入内联 `<Alert variant="error">`：列表/删除错误显示在表格上方 `pageError`，新增/编辑失败显示在弹窗内 `dialogError` 且弹窗保持打开。
- 本地持久化：本模块不写 `localStorage`/`sessionStorage`，不使用 URL query 保存筛选状态（页面本身无筛选条件）。语言切换只影响表头/按钮/日期格式，不影响提交给后端的字段值。

## 7. 跨模块依赖

- HTTP 与认证：`@web/app/apiClient`（`apps/web/src/app/apiClient.ts`，基于 `@teacher-desk/shared` 的 `createHttpClient`）；`@web/app/authStore`（`apps/web/src/app/authStore.ts` 的 zustand `isAdmin` 标记，由登录/会话恢复流程维护）。
- 路由与菜单：`apps/web/src/app/router.tsx`、`apps/web/src/app/navigation.ts`、`apps/web/src/app/guards.ts`（均由基础骨架维护，本任务不修改）。
- UI 与国际化：`@teacher-desk/ui`（`PageHeader`、`Button`、`Alert`、`Table/THead/TBody/TR/TH/TD`、`Dialog`、`FormField`、`Input`、`InputNumber`、`LoadingState`、`confirmDialog`、`toast`）；`@teacher-desk/i18n` 的 `useFormatters().formatDate`；`react-i18next` 的 `useTranslation('classes')`，并通过 `t('common:...')` 读取 `common` 命名空间通用文案（`common.json` 由基础任务维护）。
- 后端共享能力：`app/core/security.py`、`app/core/permissions.py`、`app/core/dependencies.py`、`app/core/database.py`。
- 被其他模块依赖：
  - 学生模块 `apps/web/src/features/students/api.ts` 的 `listClasses()` 也请求 `GET /api/classes`，作为学生表单、高级筛选、批量导入和批量修改的班级下拉数据源（非管理员仅获得自己有权限的班级）。
  - 后端 `Class` 被 `students`、`scores`、`attendance`、`seating`、`subjects`、`homework`、`notifications`、`users` 等外键引用；删除空班时路由直接 import 并清理 `ClassSubject`、`Score`、`ExamFullScore`、`Attendance`、`Homework`、`SeatingChart`、`Notification`、`User` 的相关字段。
  - 读取单个班级（`getClass`）当前无页面调用方，外部不得假定班级名称全局唯一。

## 8. 测试与验收

- 自动化测试文件与覆盖点：
  - `apps/web/src/features/classes/api.test.ts`（6 个用例）：验证 `listClasses/getClass/createClass/updateClass/deleteClass` 调用 `apiClient` 的路径不含 `/api` 前缀、HTTP 方法、参数与请求体正确，以及后端拒绝错误原样向上抛出。
  - `apps/web/src/features/classes/ClassesPage.test.tsx`（12 个用例）：覆盖管理员列表渲染（学生人数、格式化日期、`/classes` 请求）、默认年级 1 创建与精确 payload、编辑预填与 `PUT`、关闭重开重置表单、名称为空校验不发请求、清空年级不跳回 1 且提交内联报 `gradeInvalid` 不发请求也不 `toast.error`、`0`/`13`/`1.5` 越界或非整数在新增与编辑下均被拦截、边界年级 `1` 与 `12` 正常提交数字、删除需确认且取消不删、删除确认后 `DELETE` + toast + 刷新、400 错误内联展示且不重复 `toast.error`、非管理员隐藏新增按钮与操作列。
- 验收命令（在仓库根目录 `D:\DD-CLASS-main` 执行）：

```bash
npx vitest run apps/web/src/features/classes
node scripts/i18n_check.mjs --scope apps/web/src/features/classes
npx tsc -p tsconfig.json --noEmit
git diff --cached --stat
git diff --check
```

- 本次实测结果：
  - 初版迁移阶段：`classes` 与并行 slice 一起运行时 scoped Vitest 13 个文件 110 个测试全通过（其中 classes 目录 2 个文件 15 个测试全通过）；`node scripts/i18n_check.mjs --scope apps/web/src/features/classes` 输出 `Checked 3 source files: OK (0 violations)`（exit 0）；`tsc` 全量存在并行 slice（Task 6 等）错误，但 `apps/web/src/features/classes` 下 0 错误。
  - Review Fix Round 1 后（加入年级校验修复及 3 个新测试用例后）：严格单线程 Vitest 13 个测试文件 **119 个测试全通过**（其中 classes 目录 2 个文件 **18** 个测试全通过：`6 + 12`），0 stderr / 0 `act(...)` 警告（日志 `.cache/task7-r1-green.txt`）；`node scripts/i18n_check.mjs --scope apps/web/src/features/classes` 仍输出 `Checked 3 source files: OK (0 violations)`（exit 0）；`npx tsc -p tsconfig.json --noEmit` 本次全量 **exit 0（0 error）**，`classes` 下同样 0 错误（`.cache/task7-r1-tsc.txt`）；`classes.json` 双语各 18 keys，key 集合与 ICU 签名一致。
- `scripts/check_doc_links.py` 当前仓库尚未创建（按计划归 Task 15），链接检查留待集成阶段。
- 手工冒烟步骤：
  1. 管理员登录后进入 `/classes`，确认菜单可见、表格显示班级与学生人数，非管理员直接访问 `/classes` 被重定向到 `/dashboard`。
  2. 点击「新增班级」，留空名称提交出现「请输入班级名称」；填写名称、年级保持默认 1，提交后出现「创建成功」且列表出现新班级。
  3. 点击新班级「编辑」，修改名称或年级提交，出现「修改成功」且列表刷新。
  4. 对仍有学生的班级点击「删除」并确认，页面顶部出现内联错误提示「该班级下还有学生，无法删除」，列表人数不变；对无学生班级删除确认后提示「删除成功」并移除该行。

## 9. 常见修改指南

- 修改列表列或表头文案：改 `ClassesPage.tsx` 的 `<THead>` / `<TD>` 与 `packages/i18n/src/locales/{zh-CN,en-US}/classes.json` 对应 key（保持两份 JSON key 集合一致、ICU 变量一致；不得在 JSX 中硬编码中文）。
- 调整年级范围或默认值：同步修改 `ClassesPage.tsx` 中 `InputNumber` 的 `min/max` 属性、`handleSubmit` 中的整数范围判断（当前 `1` 与 `12`）、`handleAdd` 与 `useState` 初始值中的 `grade: 1`、`zh-CN/classes.json` 与 `en-US/classes.json` 的 `gradeInvalid` 文案，以及 `ClassesPage.test.tsx` 中的相关断言（含清空、越界、非整数与边界用例）。
- 修改名称校验或提交字段：先改 `types.ts` 的 `ClassPayload` 与 `api.ts`（如需要），再改 `handleSubmit` 校验/载荷构造和后端 `ClassCreate/ClassUpdate` 约束；同时更新 `api.test.ts` 与 `ClassesPage.test.tsx` 的 payload 断言。
- 新增后端接口：在后端 `app/modules/classes/router.py`（或对应模块）与 `schemas.py` 中实现，并在本模块 `api.ts` 中封装函数（路径不带 `/api`），组件只 import `./api`，不要直接引入 `axios` 或裸 `fetch`。
- 修改删除策略（例如允许强制删除有学生的班级）：必须同时修改后端 `delete_class` 的事务清理逻辑、`deleteConfirmMessage` 警告文案以及删除确认测试；不要只改前端确认文案。
- 修改日期格式：使用 `@teacher-desk/i18n` 的 `useFormatters()`（如改用 `formatDateTime`），不要自行调用 `new Date().toLocaleString()` 硬编码语言标签。
- 若需给非管理员开放只读入口，必须同时评估 `navigation.ts` 的 `adminOnly`/`ADMIN_REQUIRED_PATHS`、`guards.ts` 与页面内 `isAdmin` 判断，三处需一致设计（文件属基础骨架/集成任务所有权，需走集成变更流程）。

## 10. 已知边界

- 列表无分页、无搜索、无排序参数：`GET /api/classes` 一次性返回当前用户全部可访问班级，`Page` 未挂载 `Pagination`（与后端签名一致）。
- 班级名称不做全局唯一性约束：后端表结构与 schema 未限制 `name` 唯一，同名班级可同时存在，业务区分依赖 `id`。
- 非管理员虽然可通过 API 读取自己 `user.class_id` 对应的班级数据（及 `student_count`），但 `/classes` 路由与菜单仅对管理员开放。
- 删除班级只清理路由中显式列出的关联表与字段；新增关联到 `classes.id` 的表时，必须同步评估后端 `delete_class` 的外键清理清单，否则可能触发外键约束错误并返回 500。
- 错误提示同时存在「全局拦截器一次 toast + 页面/弹窗内联 Alert」两个视觉通道，这是全局架构契约（拦截器统一弹 toast，组件保留上下文内联详情），组件内不能再补 `toast.error`。
- 班级人数 `student_count` 由后端逐班 `COUNT` 查询产生，在班级数量很大时存在 N+1 查询开销，前端不做缓存或估算。
