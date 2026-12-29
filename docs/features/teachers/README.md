# 任课教师管理模块（teachers）

## 1. 职责与边界

- 职责：维护任课教师字典（授课教师姓名、授课课程、联系电话、在职状态），供科目管理中的班级科目配置选择授课教师。
- 前端职责：展示教师列表与在职状态徽标，提供按在职状态与关键词（姓名/课程）查询、管理员新增/编辑/设为离职（或恢复在职）/删除操作；在职状态展示文案随界面语言切换，提交给后端的枚举值保持固定中文协议值。
- 后端职责：对全部登录用户开放读取；对写操作执行管理员权限校验与在职状态值校验；规范化字符串字段（姓名 trim、课程与电话去空白后为空则存 `NULL`）；在删除已被班级科目配置引用的教师时拒绝物理删除并返回引用条数。
- 不负责：登录账号（`User`）与权限角色管理（归 users 模块，注意 `teachers` 表与 `users` 表是两套独立数据，教师档案没有登录账号字段）、科目字典与班级科目关联维护（归 subjects 模块）、学生档案与任课教师分配（`Student.teacher_id` 指向 `users.id` 而非 `teachers.id`，归 students/users 模块）。本模块不新建关联表。

## 2. 入口与角色

- 前端路由：`/teachers`，在 `apps/web/src/app/router.tsx` 的 `ROUTE_MODULE_PATHS` 中映射到懒加载页面 `../features/teachers/TeachersPage.tsx`，默认导出组件为 `TeachersPage`。
- 菜单入口：`apps/web/src/app/navigation.ts` 的 `PAGE_REGISTRY` 中 `/teachers` 配置 `inMenu: true, adminOnly: false`（标题 key 为 `layout:menuTeachers`），并且 `/teachers` **不在** `ADMIN_REQUIRED_PATHS` 中（在 6 个管理员专属路径之外）。
- 路由守卫：属于 `PROTECTED_ROUTE_PATHS`。`apps/web/src/app/guards.ts` 的 `routeAccessDecision` 要求已登录（未登录跳 `/login`）；此外若页面访问配置加载完成且 `/teachers` 位于当前用户 `hiddenPages` 中，会重定向到 `/dashboard`（`/page-access` 的配置由 page_access 模块维护）。
- 角色差异（前端与后端一致）：

| 能力 | 管理员（`isAdmin`） | 非管理员（班主任 / 任课教师 / 其他已登录角色，且未被页面访问配置隐藏） |
|---|---|---|
| 查看教师列表、在职状态徽标、创建时间 | 允许 | 允许（后端登录即可） |
| 按在职状态筛选、姓名/课程关键词查询 | 允许 | 允许 |
| 新增教师按钮与弹窗 | 显示（`addTeacher`） | 隐藏（后端 `POST` 仍强制 403） |
| 行内「编辑」「设为离职 / 恢复在职」「删除」及「操作」列 | 显示 | 整列隐藏（后端 `PUT/DELETE` 强制 403） |
| 读取 `/api/subjects` 科目下拉选项 | 允许 | 允许 |

- 前端权限来源：`useAuthStore((state) => state.isAdmin)`（`apps/web/src/app/authStore.ts`），不读取角色字符串自行比较。后端权限来源：`app/core/permissions.py` 的 `is_admin`（大小写与空白容错比较 `User.role`）。

## 3. 代码地图

前端（均在 `apps/web/src/features/teachers/` 下）：

- `TeachersPage.tsx`：默认导出 `export default function TeachersPage()`；单文件包含页面列表、筛选栏与新增/编辑弹窗（弹窗内联在页面组件内，不拆独立子组件文件）；本地辅助函数 `extractErrorDetail`、`buildQueryParams` 与常量 `DEFAULT_FORM`。
- `api.ts`：导出 `listTeachers`、`getTeacher`、`createTeacher`、`updateTeacher`、`deleteTeacher`、`listSubjects`，全部基于 `@web/app/apiClient`。
- `types.ts`：导出常量 `EMPLOYMENT_STATUS`（`{ EMPLOYED: '在职', RESIGNED: '离职' } as const`）及类型 `EmploymentStatus`、`Teacher`、`TeacherPayload`、`TeacherQueryParams`、`SubjectOption`。
- `api.test.ts`：API 函数路径、方法、参数序列化与错误透传测试（7 个用例）。
- `TeachersPage.test.tsx`：列表与科目加载、状态/关键词筛选、角色按钮隐藏、增改、在职状态切换确认与 API 参数、删除确认与 400 引用提示内联展示测试（10 个用例）。

后端与相关共享/跨模块文件：

- `app/modules/teachers/router.py`：`/api/teachers` 路由与 `EMPLOYMENT_STATUSES = ("在职", "离职")`。
- `app/modules/teachers/schemas.py`：`TeacherCreate`、`TeacherUpdate`、`TeacherResponse`。
- `app/modules/teachers/models.py`：`Teacher` ORM 模型（表 `teachers`）。
- `app/modules/subjects/router.py`：`GET /api/subjects`（`listSubjects` 数据源）；`app/modules/subjects/models.py`：`ClassSubject.teacher_id` 外键引用 `teachers.id`。
- `app/core/permissions.py`：`is_admin`；`app/core/security.py`：`get_current_active_user`。
- `packages/i18n/src/locales/zh-CN/teachers.json`、`packages/i18n/src/locales/en-US/teachers.json`：命名空间 `teachers` 扁平词条（各 33 个 key）。

## 4. API 表

前端 `api.ts` 中路径均不带 `/api`（由 `apiClient` 的 `baseURL='/api'` 拼接），下表为完整后端路径。所有接口均要求有效登录令牌。

| 方法 | 完整路径 | 权限 | 参数 / 请求体 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/teachers` | 全部登录用户 | query：`employment_status?: string`（后端仅当值在 `'在职'/'离职'` 内才过滤）、`keyword?: string`（对 `teacher_name` 或 `course` 做 `%keyword.strip()%` 模糊匹配）；按 `Teacher.id` 升序返回 | `TeacherResponse[]` | 401 未认证 |
| POST | `/api/teachers` | 仅管理员 | JSON `TeacherCreate`：`{ teacher_name: string, course?: string \| null, phone?: string \| null, employment_status?: string }`（默认 `'在职'`） | `TeacherResponse`（HTTP 200） | 403 `只有管理员可以新增教师`；400 `在职状态必须为：在职/离职`；422 缺 `teacher_name`；500 写入异常 |
| GET | `/api/teachers/{teacher_id}` | 全部登录用户 | 路径 `teacher_id: int` | `TeacherResponse` | 404 `教师不存在` |
| PUT | `/api/teachers/{teacher_id}` | 仅管理员 | 路径 `teacher_id: int`；JSON `TeacherUpdate`：`{ teacher_name?, course?, phone?, employment_status? }`（均可选） | `TeacherResponse` | 403 `只有管理员可以修改教师`；404 `教师不存在`；400 `在职状态必须为：在职/离职`；500 写入异常 |
| DELETE | `/api/teachers/{teacher_id}` | 仅管理员 | 路径 `teacher_id: int` | `{ "message": "教师删除成功" }` | 403 `只有管理员可以删除教师`；404 `教师不存在`；400 `该教师已被 {referenced} 条班级科目配置引用，请先在科目管理中取消关联，或将教师改为离职状态`；500 删除异常 |
| GET | `/api/subjects` | 全部登录用户 | 无 query 参数（按 `Subject.id` 排序） | `SubjectResponse[]`，前端 `SubjectOption` 使用 `{ id, name }` | 401 未认证 |

前端 `api.ts` 函数对应关系与注意点：

- `listTeachers(params = {})` → `apiClient.get('/teachers', { params })`（即使 `{}` 也作为第二参 `{ params: {} }` 传入）。`TeachersPage` 内部 `buildQueryParams` 仅在 `status` / `keyword` 非空字符串时放入 `employment_status` / `keyword`，因此初始加载请求为 `apiClient.get('/teachers', { params: {} })`。
- `getTeacher(id)` → `GET /api/teachers/{id}`（页面未直接调用，`api.test.ts` 已覆盖）。
- `createTeacher(data)` → `POST /api/teachers`（body 为完整 `TeacherPayload`）。
- `updateTeacher(id, data)` → `PUT /api/teachers/{id}`（支持 `Partial<TeacherPayload>`：状态切换只传 `{ employment_status: target }`，表单编辑传完整 4 字段 `{ ...form }`）。
- `deleteTeacher(id)` → `DELETE /api/teachers/{id}`。
- `listSubjects()` → `apiClient.get('/subjects')`（1 参调用，不带 `params`）。

## 5. 数据模型与口径

- ORM 模型 `Teacher`（`app/modules/teachers/models.py`，表 `teachers`）：
  - `id`：整型主键。
  - `teacher_name`：字符串，非空。
  - `course`：字符串，可空；后端创建/更新时执行 `(course or '').strip() or None`，空白字符串落库为 `NULL`。
  - `phone`：字符串，可空；同样 trim 后空串转 `NULL`。
  - `employment_status`：字符串，非空，默认 `'在职'`；后端用 `EMPLOYMENT_STATUSES = ('在职', '离职')` 做白名单校验（**数据库列为普通 `String`，不是 SQL Enum**）。
  - `created_at` / `updated_at`：时间戳，`updated_at` 带 `onupdate=func.now()`。
- `TeacherResponse`：`{ id: number, teacher_name: string, course: string | null, phone: string | null, employment_status: string, created_at: string, updated_at: string }`（日期时间序列化为 ISO 字符串）。
- 前端类型（`types.ts`）：
  - `Teacher`：`{ id, teacher_name, course?, phone?, employment_status, created_at?, updated_at? }`（`course`/`phone` 兼容 `null`）。
  - `TeacherPayload`：`{ teacher_name: string, course: string, phone: string, employment_status: string }`（前端表单内 `course`/`phone` 用空字符串表示未填，后端落库前转为 `None`）。
- 协议值与界面文案分离（核心口径）：
  - 数据库值、`Select` 的 `<option value>`、筛选 query `employment_status`、PUT body `employment_status` 一律使用 `EMPLOYMENT_STATUS.EMPLOYED`（`'在职'`）或 `EMPLOYMENT_STATUS.RESIGNED`（`'离职'`）常量，**绝不使用翻译后的字符串**。
  - 页面显示（徽标、选项文字、按钮文字）分别通过 `t('statusEmployed')` / `t('statusResigned')` / `t('setResigned')` / `t('restoreEmployed')` 取值。英文环境下徽标显示 `Employed` / `Resigned`（具体值以 `en-US/teachers.json` 为准），筛选发送的仍是 `'在职'` / `'离职'`。
  - 状态判断：`row.employment_status === EMPLOYMENT_STATUS.EMPLOYED` 视为在职，徽标 `variant="success"`，否则 `variant="secondary"` 并显示离职文案。
- 教师引用保护口径：`DELETE /api/teachers/{id}` 统计 `ClassSubject` 表中 `teacher_id == teacher_id` 的行数，大于 0 即返回 400（detail 内嵌引用条数），建议改用离职而非物理删除。离职本身不会清除历史 `ClassSubject.teacher_id` 关联，只会影响新配置时的下拉可选范围（见第 6、7 节）。
- 日期展示口径：表格「创建时间」使用 `useFormatters().formatDateTime(row.created_at)`（含时间），`null`/空字符串显示 `'-'`。

## 6. 前端交互与状态流

- 初始化加载：挂载 `useEffect` 并行触发 `loadTeachers('', '')` 与 `loadSubjects()`。`loadSubjects` 失败不阻塞页面、不写 `pageError`（全局 `onError` 已弹一次 toast，仅保留空下拉选项）；`loadTeachers` 失败在表格上方显示 `<Alert variant="error">`（`detail` 或 `t('loadFailed')`）。表格无分页（后端一次返回全部匹配教师）。
- 筛选状态流：
  - `filterStatus`（字符串，初始 `''`）与 `filterKeyword`（字符串，初始 `''`）存于 `useState`。
  - 在职状态 `Select`（原生 `<select>`，`placeholder={t('statusFilterPlaceholder')}` 自动提供 `value=""` 的选项）：用户切换时 `handleStatusFilterChange(next)` 立即更新 `filterStatus` 并用新状态 + 当前 `filterKeyword` 调 `loadTeachers(next, filterKeyword)`（无需再点查询）。
  - 关键词 `Input`（`placeholder` 为 `keywordPlaceholder`，中文「搜索姓名/课程」）：输入时只更新本地 state，不自动发请求；按 Enter（`onKeyDown` 中 `e.preventDefault()` 防止表单默认行为）或点击「查询」按钮（`query`）触发 `handleQuery()`，按当前 `filterStatus` + `filterKeyword` 查询。
  - 清空方式：状态选回占位项（`''`）立即触发不带状态的全量查询；关键词清空文本后按 Enter 或点查询生效（无单独 `@clear` 事件）。
  - 无本地持久化与 URL 同步：筛选值不写 `localStorage`，不写入 URL query；增删改后调用 `loadTeachers(filterStatus, filterKeyword)` 时保留当前筛选条件重新加载。
- 新增与编辑弹窗（同一内联 `Dialog`）：
  - `handleAdd`：重置 `form` 为 `{ teacher_name: '', course: '', phone: '', employment_status: EMPLOYMENT_STATUS.EMPLOYED }`，清空 `errors`/`dialogError`，标题为 `addTeacher`（「新增教师」）。
  - `handleEdit(row)`：预填 `teacher_name`、`course: row.course || ''`、`phone: row.phone || ''`、`employment_status: row.employment_status || EMPLOYMENT_STATUS.EMPLOYED`，标题为 `editTeacher`（「编辑教师」）。
  - 表单字段：`teacher_name`（`FormField required`，`Input`）、`course`（原生 `Select` + `placeholder={t('coursePlaceholder')}`，选项来自 `subjects` 的 `<option value={s.name}>{s.name}</option>`，因此提交的是科目名称字符串而非 ID）、`phone`（`Input`）、`employment_status`（`Select` 两项，无空占位项，故正常操作下不会为空）。
  - 校验（`handleSubmit`）：`teacher_name.trim()` 非空（失败 key `teacherNameRequired`）；`employment_status` 非空（失败 key `employmentStatusRequired`）。失败通过 `FormField` 的 `error` 属性展示，不发请求。
  - 提交：设置 `saving=true`（确认按钮 `loading={saving}`），提交 `{ ...form }`（4 字段完整载荷）。编辑成功 `toast.success(t('updateSuccess'))`（「修改成功」），新增成功 `toast.success(t('createSuccess'))`（「新增成功」），随后关闭弹窗并 `await loadTeachers(filterStatus, filterKeyword)`。
- 在职状态切换（`handleToggleStatus`）：
  - 目标状态 `target` 与当前状态取反（在职→离职，其余→在职）。
  - `confirmDialog` 标题 `t('employmentStatus')`（「在职状态」），消息为 `t('confirmResignMessage', { name: row.teacher_name })`（中文「确认将「{name}」设为离职吗？离职后科目管理中将不能选择该教师。」）或 `t('confirmRestoreMessage', { name })`，按钮 `common:confirm` / `common:cancel`（非 `danger`）。
  - 取消不发请求；确认后调用 `updateTeacher(row.id, { employment_status: target })`（仅传 1 个字段）→ toast `statusUpdated`（「状态已更新」）→ 按当前筛选重载列表。失败内联 `pageError` 展示 `detail` 或 `statusUpdateFailed`。
- 删除流程（`handleDelete`）：
  - `confirmDialog`：`title` 为 `t('deleteTeacherTitle')`（「删除教师」），`message` 为 `t('deleteConfirmMessage', { name })`（提示若被班级科目配置引用将拒绝删除），`confirmText` 为 `t('common:delete')`，`danger: true`。
  - 确认后 `deleteTeacher(row.id)` → toast `deleteSuccess`（「删除成功」）并按当前筛选重载；若后端返回 400 引用错误，页面顶部内联 `<Alert variant="error">` 展示完整 `detail`（含引用条数）。
- 错误与 toast 契约：与 classes 模块一致，所有单次请求的 `catch` 都不调用 `toast.error`，由 `apiClient` 全局 `onError` 负责一次错误 toast（401 清会话跳 `/login`），组件只负责展示后端 `detail` 的内联 `Alert`（页面级 `pageError` 或弹窗级 `dialogError`），弹窗保存失败时不关闭弹窗。

## 7. 跨模块依赖

- 基础框架：`@web/app/apiClient`（`apps/web/src/app/apiClient.ts`）、`@web/app/authStore`（`isAdmin`）；路由守卫 `apps/web/src/app/router.tsx`、`navigation.ts`、`guards.ts`（由基础任务维护）。
- UI 与 i18n：`@teacher-desk/ui`（`PageHeader`、`Button`、`Input`、`Select`、`Badge`、`Table` 系列、`Dialog`、`FormField`、`Alert`、`LoadingState`、`confirmDialog`、`toast`）、`@teacher-desk/i18n` 的 `useFormatters().formatDateTime`、`react-i18next` 的 `useTranslation('teachers')`（并读取 `common` 命名空间）。
- 对 subjects 模块的依赖（只读消费 HTTP 接口，不跨 slice 导入源码）：
  - 表单「授课课程」下拉通过本模块 `api.ts` 的 `listSubjects()` 请求 `GET /api/subjects` 获取标准科目字典（`app/modules/subjects/router.py` 的 `get_subjects`），不导入 subjects slice 的 `api.ts` 或组件，避免并行 slice 文件耦合。
  - 教师离职对科目配置的影响：`apps/web/src/features/subjects/components/ClassSubjectsPanel.tsx` 使用 `employment_status === ACTIVE_TEACHER_STATUS`（`apps/web/src/features/subjects/constants.ts` 中 `ACTIVE_TEACHER_STATUS = '在职'`）过滤可选教师，因此设为离职后科目管理面板不再把该教师列入在职可选列表（历史已保存关联不清除）。
- 被后端其他模块引用：`app/modules/subjects/models.py` 的 `ClassSubject.teacher_id` 外键指向 `teachers.id`（可空，`ForeignKey("teachers.id")`）。`teachers` 表不引用 `users` 表；不要与 `User`（系统登录用户）混为一谈。
- 学生模块的关系区分：学生新增时的 `teacher_id` 在后端写入的是 `current_user.id`（`users.id`），与 `teachers.id` 无关；本模块变更教师档案不会改动学生记录。

## 8. 测试与验收

- 测试文件与覆盖点：
  - `apps/web/src/features/teachers/api.test.ts`（7 个用例）：① 无筛选时 `listTeachers` 传 `{ params: {} }`；② 传递 `employment_status` 协议值与 `keyword` query；③ `listSubjects` 请求 `/subjects`；④ `createTeacher` 精确 4 字段 body 与协议状态值；⑤ `updateTeacher` 更新状态时只传 `{ employment_status }`；⑥ `updateTeacher` 完整字段 `PUT /teachers/:id`；⑦ `getTeacher`/`deleteTeacher` 路径与 400 引用错误原样向上传播。
  - `apps/web/src/features/teachers/TeachersPage.test.tsx`（10 个用例）：① 挂载并行请求 `/teachers` 与 `/subjects` 并渲染本地化状态徽标；② 状态/关键词筛选携带 `employment_status` 与 `keyword` 参数查询；③ 关键词框按 Enter 触发查询；④ 确认后从在职切换为离职并发送精确 `PUT` body；⑤ 确认后从离职恢复在职、取消确认时不发 API；⑥ 删除被引用教师时 400 detail 内联展示且不重复 `toast.error`；⑦ 通过科目联动下拉新增教师且默认在职；⑧ `teacher_name` 必填校验与重开弹窗重置表单；⑨ 编辑教师提交全部 4 个表单字段；⑩ 非管理员隐藏新增按钮与操作列。
- 验收命令（仓库根目录执行）：

```bash
npx vitest run apps/web/src/features/teachers
node scripts/i18n_check.mjs --scope apps/web/src/features/teachers
npx tsc -p tsconfig.json --noEmit
git diff --cached --stat
git diff --check
```

- 本次实测结果：本目录 Vitest 2 个文件 17 个测试全部通过（在 3 个领域合并 scoped 运行中总计 13 文件 110 测试通过、0 stderr/act 警告）；`i18n_check.mjs --scope` 输出 `Checked 3 source files: OK (0 violations)`（exit 0）；`tsc --noEmit` 中 `apps/web/src/features/teachers` 0 错误（全量非零退出码来自并行进行中的 Task 6 目录测试文件，不属于本模块）；`scripts/check_doc_links.py` 尚未入库（计划由 Task 15 创建），本阶段未运行。
- 手工冒烟步骤：
  1. 以普通教师账号登录，进入 `/teachers`，确认可看到教师列表与筛选栏，但没有「新增教师」与「操作」列；直接调用 `POST /api/teachers` 返回 403。
  2. 切换在职状态筛选为「离职」，确认请求立即发出且 query 带 `employment_status=离职`；在关键词框输入课程名后按 Enter，确认列表按姓名/课程模糊过滤。
  3. 以管理员登录，点击「新增教师」，不填姓名直接提交出现姓名必填提示；选择标准科目、填写电话并保存，出现「新增成功」且新课程列显示科目名（清空课程保存后显示 `'-'`）。
  4. 点击某在职教师「设为离职」并确认，提示「状态已更新」，徽标变为离职；进入 `/subjects` 班级科目配置确认下拉中不再出现该教师。
  5. 对被 `ClassSubject` 引用的教师点击「删除」并确认，页面顶部出现含引用条数的内联错误提示；对未引用教师删除成功。

## 9. 常见修改指南

- 新增/修改在职状态值：属于后端协议变更，必须同步改后端 `app/modules/teachers/router.py` 的 `EMPLOYMENT_STATUSES`、前端 `types.ts` 的 `EMPLOYMENT_STATUS`、subjects 模块的教师可选过滤（`ACTIVE_TEACHER_STATUS` 口径，需与 Task 8/科目维护者协调）以及 `TeachersPage.tsx` 中所有 `=== EMPLOYMENT_STATUS.EMPLOYED` 判断和 `api.test.ts` / `TeachersPage.test.tsx`。不要直接改 `<option value>` 的协议字符串。
- 修改状态显示文案：只改 `locales/{zh-CN,en-US}/teachers.json` 的 `statusEmployed`/`statusResigned` 等 key（双语言 key 与 ICU 变量保持一致），不要改 `EMPLOYMENT_STATUS` 常量。
- 新增教师表单字段：同步扩展 `types.ts` 的 `TeacherPayload`、后端 `TeacherCreate/TeacherUpdate/TeacherResponse` 与 `Teacher` 模型（含迁移脚本，归后端/集成流程）、`TeachersPage.tsx` 的 `DEFAULT_FORM`/`handleEdit`/`handleSubmit`/`FormField` 以及两份 locale JSON。
- 调整课程选择方式（如改为多选或允许自由输入）：当前后端 `course` 是单值 `String` 列，页面存的是 `subject.name`；若要改为 `subject_id` 或自由文本需先改后端模型与 schema，不要只改前端。
- 调整被引用教师的处理策略：若希望前端提供「一键改为离职」快捷操作，可在 `handleDelete` 的 400 分支中识别状态码并提供引导，但不要绕过 confirm 流程，也不要前端过滤掉 400 错误。
- 将内联教师弹窗拆成独立文件：可放入 `apps/web/src/features/teachers/components/`（本 slice 所有），保持 `TeachersPage` 默认导出不变，并同步更新本 README 第 3 节与 i18n scope 检查。

## 10. 已知边界

- 教师列表不分页：一次返回全部匹配教师并按 `id` 排序；教师数量极大时无服务端分页保护。
- `keyword` 后端使用 `like` 通配符拼接（`%{keyword.strip()}%`）：若用户输入包含 SQL LIKE 通配符 `%` 或 `_`，会按通配符匹配而非纯字面量；前端传入前未对 `keyword` 做 trim（后端在拼 `like` 时才 trim）。
- `course` 下拉来自标准科目字典但存的是名称字符串（`value={s.name}`）：若后续在科目管理中重命名某科目，已保存的教师 `course` 字符串不会自动联动更新；同时 `Select` 是非搜索型原生 `<select>`（旧版支持输入过滤，当前共享 `Select` 为原生 select），科目很多时靠浏览器原生下拉查找。
- 编辑弹窗的「在职状态」`Select` 没有空值占位项，UI 上无法把它清空（`employmentStatusRequired` 校验仍保留以防御异常数据）。
- `EMPLOYMENT_STATUSES` 与协议值是中文常量 `'在职'/'离职'`，这是后端既有数据契约，国际化只作用于展示层；英文界面下网络面板中仍显示 `'在职'/'离职'` 属正常现象。
- 教师表与系统用户表解耦：修改教师姓名或删除教师档案不会重命名或删除登录账号；教师离职只影响新班级科目配置选择，不会自动解除已有的 `ClassSubject` 关联或停用其登录账号。
- 全局 `onError` 会弹出一次失败 toast，页面同时展示内联 `detail` Alert；两处文案来源一致（均优先 `detail`），不是重复代码 bug，但视觉上同时可见。
