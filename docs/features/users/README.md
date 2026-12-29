# 用户管理模块（users）

## 1. 职责与边界

`users` 领域负责教师端 Web 的用户账号管理页面（`/users`），为管理员提供用户列表查看、新增用户、编辑用户（姓名、角色、班级分配、启用/禁用状态、可选重置为新密码）、重置为随机临时密码（结果弹窗展示与一键复制）、删除用户的完整闭环。

职责边界：

- 本模块管理的是登录账号（`users` 表 `User`），**不是**任课教师档案（`teachers` 表 `Teacher`）；教师档案的人事/任教信息管理属于 `teachers` 领域。给用户分配 `class_id` 只是设置账号关联班级，不自动创建任课教师档案。
- 用户修改自己的姓名、电话或个人密码属于个人中心职责（见 [认证与个人中心模块文档](../auth/README.md)），本模块的“编辑用户”对话框与写操作按钮面向管理员场景。
- 所有 HTTP 调用集中在 `apps/web/src/features/users/api.ts`，统一通过 `@web/app/apiClient` 发起；组件内不裸用 axios/fetch、不拼 `/api` 前缀。
- 本模块不实现后端权限校验、临时密码生成或删除外键处理；这些由 `app/modules/users/router.py` 完成，前端负责入口权限显隐、表单预校验、确认弹窗与结果呈现。

## 2. 入口与角色

| 入口 | 文件与导出 | 允许角色 | 角色与权限口径 |
|---|---|---|---|
| `/users` | `apps/web/src/features/users/UsersPage.tsx`，`export default function UsersPage()` | 管理员 `admin` | 路径 `/users` 在 `apps/web/src/app/navigation.ts` 的 `ADMIN_REQUIRED_PATHS` 中；路由守卫 `routeAccessDecision` 对非 admin 直接重定向到 `/dashboard`。后端 `GET /api/users`、`POST /api/users`、`DELETE /api/users/{user_id}`、`PUT /api/users/{user_id}/reset-password` 也均要求 `is_admin`（非 admin 返回 `403`） |

组件内部权限守卫（双层保护，与 brief 要求一致）：

- `const isAdmin = useAuthStore((s) => s.isAdmin)`。
- 非 admin 时：页头“新增用户”按钮不渲染；表格每行“操作”列中的“编辑 / 重置密码 / 删除”按钮均不渲染（保留表格行、角色与状态徽章展示）。
- `handleAdd`、`handleEdit`、`handleSubmit`、`handleResetPassword`、`handleDelete` 函数首行均做 `if (!isAdmin) ... return` 守卫，即使通过非 UI 途径触发也不会发出写请求。
- 非 admin 若绕过守卫直接挂载组件，`GET /api/users` 会被后端拒绝（`403 只有管理员可以查看用户列表`），页面显示内联错误 `Alert` 与全局一次 toast。

角色枚举与标签：

- 后端存储与请求值固定为 `'admin'`、`'class_teacher'`、`'teacher'`。
- 界面标签统一用 `t(ROLE_LABEL_KEYS[role] ?? 'layout:roleUnknown')`（对应 `layout` 命名空间的“管理员 / 班主任 / 任课教师”），不在 JSX 硬编码中文角色名。

## 3. 代码地图

前端（全部位于 `apps/web/src/features/users/`）：

| 文件 | 作用 |
|---|---|
| `apps/web/src/features/users/UsersPage.tsx` | 页面主组件（默认导出 `UsersPage`）：用户表格（6 列）、新增/编辑 `Dialog`（含表单、角色 `RadioGroup`、班级 `Select`、状态 `Switch`）、重置密码确认与结果 `Dialog`（含复制按钮）、删除 `confirmDialog` 确认、内联错误 `Alert` 与 `isAdmin` 守卫 |
| `apps/web/src/features/users/api.ts` | HTTP 封装：`listUsers`、`getUser`、`createUser`、`updateUser`、`deleteUser`、`resetUserPassword`、`listClasses` |
| `apps/web/src/features/users/types.ts` | TypeScript 类型：`UserRole`、`ManagedUser`、`UserCreatePayload`、`UserUpdatePayload`、`ClassOption`、`ResetPasswordResponse`、`UserFormValues`、`UserFormErrors` |
| `apps/web/src/features/users/validation.ts` | 纯函数 `validateUserForm(values, isEdit)`：返回以 `users` namespace i18n key 为值的 `UserFormErrors`（组件负责 `t(...)` 翻译） |
| `apps/web/src/features/users/utils.ts` | `readErrorDetail(error)`（只提取后端字符串 `detail`）与 `copyText(text)`（优先 `navigator.clipboard.writeText`，失败回退隐藏 `textarea` + `document.execCommand('copy')`） |
| `apps/web/src/features/users/UsersPage.test.tsx` | 页面组件测试（admin CRUD、非 admin 隐藏写入口、表单校验、重置密码确认/结果/复制、删除确认） |
| `apps/web/src/features/users/api.test.ts` | `api.ts` URL/方法/payload 序列化与 `copyText` 剪贴板及降级路径单测 |
| `apps/web/src/features/users/validation.test.ts` | `validateUserForm` 在新增/编辑模式下各分支校验单测 |

语言资源：

- `packages/i18n/src/locales/zh-CN/users.json`（27 个 key）
- `packages/i18n/src/locales/en-US/users.json`（27 个 key）

后端与关联文件（只读参考，未修改）：

| 路径 | 作用 |
|---|---|
| `app/modules/users/router.py` | `APIRouter(prefix="/api/users", tags=["用户管理"])`：列表、创建、详情、更新、重置密码、删除；`_generate_temp_password`（10 位） |
| `app/modules/users/schemas.py` | `UserBase`、`UserCreate`、`UserUpdate`、`UserResponse`、schema `UserRole` |
| `app/modules/users/models.py` | `User` ORM 模型（表 `users`）与 `UserRole` |
| `app/modules/classes/router.py` / `app/modules/classes/models.py` | `GET /api/classes` 返回 `ClassResponse` 列表；`Class` 模型（表 `classes`） |
| `app/modules/logs/service.py` | `LogService.log_create` / `log_update` / `log_delete` 记录用户管理审计日志 |

应用壳层与共享包（只读依赖）：

- `apps/web/src/app/apiClient.ts`（`apiClient`）、`apps/web/src/app/authStore.ts`（`useAuthStore`）、`apps/web/src/app/navigation.ts`（`ROLE_LABEL_KEYS`）、`apps/web/src/app/guards.ts` 与 `router.tsx`。
- `packages/ui/src/components/` 下的 `Button`、`Input`、`Select`、`RadioGroup`、`Switch`、`FormField`、`Dialog`、`Table`、`Badge`、`Alert`、`Card`、`PageHeader`、`Empty`、`LoadingState`、`Label`，以及 `packages/ui/src/feedback/feedback.tsx` 导出的 `confirmDialog`、`toast`。

## 4. API 表

以下路径均逐一核对 `app/modules/users/router.py`、`app/modules/classes/router.py` 装饰器与 `APIRouter(prefix=...)`，包含 `/api` 前缀。前端 `api.ts` 传给 `apiClient` 的 URL 不带 `/api`。

| 方法 | 完整路径 | 权限要求 | 请求体 / Query 参数 | 成功响应 | 主要错误码与 detail | 前端调用情况 |
|---|---|---|---|---|---|---|
| GET | `/api/users` | 仅管理员（非 admin `403`） | Query（可选）：`role?: string`、`class_id?: number` | `UserResponse[]`（数组） | `403` `只有管理员可以查看用户列表` | `listUsers(params?)`：页面 `loadUsers()` 当前不带参数调用 `apiClient.get('/users')`；函数本身支持传 `role`/`class_id` 参数 |
| POST | `/api/users` | 仅管理员 | JSON `UserCreate`：`username`（必）、`password`（必）、`real_name`（必）、`role`（默认 `'teacher'`）、`class_id?`（可空 int） | `UserResponse`（201/200 由 FastAPI 默认 200 返回） | `400` `用户名已存在` / `班级不存在`；`403` `只有管理员可以创建用户`；`422` 字段类型缺失 | `createUser(payload)`，页面新增提交调用 |
| GET | `/api/users/{user_id}` | 管理员本人或用户本人（非 admin 且非本人 `403`） | 路径参数 `user_id: int` | `UserResponse` | `403` `无权查看该用户`；`404` `用户不存在` | `getUser(id)` 已在 `api.ts` 提供，页面当前直接用列表数据回填表单、未额外调用 |
| PUT | `/api/users/{user_id}` | 管理员可改全部字段；非 admin 仅本人且受限 | JSON `UserUpdate`（全部可选）：`username?`、`real_name?`、`password?`、`role?`、`class_id?`、`is_active?` | `UserResponse` | `400` `用户名已存在` / `密码长度不能少于 6 位`；`403` `无权修改该用户` / `无权修改权限或班级` / `修改密码请前往个人中心`；`404` `用户不存在` | `updateUser(id, payload)`：页面编辑提交 `{ real_name, role, class_id, is_active, ...(password ? { password } : {}) }` |
| PUT | `/api/users/{user_id}/reset-password` | 仅管理员 | 无 body（前端 `apiClient.put('/users/${id}/reset-password')` 单参数调用） | `{ message: '密码已重置', new_password: string }`（`new_password` 为 10 位随机串） | `403` `只有管理员可以重置密码`；`404` `用户不存在` | `resetUserPassword(id)`，确认弹窗确认后调用 |
| DELETE | `/api/users/{user_id}` | 仅管理员 | 路径参数 `user_id: int` | `{ message: '用户删除成功' }` | `400` `不能删除自己的账号`；`403` `只有管理员可以删除用户`；`404` `用户不存在`；`500` `删除用户失败: ...` | `deleteUser(id)`，确认弹窗确认后调用 |
| GET | `/api/classes` | 已登录活跃用户（按可访问班级范围过滤，见 `classes` 模块） | 无 | `ClassResponse[]`（元素含 `id, name, grade` 等） | `401` / `403`（未登录或被拒绝）；网络错误 | `listClasses()`：挂载时与 `listUsers()` 并行加载班级下拉选项 |

说明：

- 后端 `GET /api/users` 与 `POST /api/users` 成功默认状态码均为 `200`（装饰器未自定义 `status_code`）。
- 重置密码临时密码生成规则在后端：`_TEMP_PASSWORD_ALPHABET` 为大小写字母加数字并剔除易混淆字符 `0`、`O`、`1`、`l`、`I`（共 56 个字符），用 `secrets.choice` 生成 `length=10` 位字符串。新密码只在本次响应的 `new_password` 字段返回一次，后端不落库明文。
- 后端在创建/更新/重置密码/删除用户时调用 `LogService` 写入审计日志（`target_type='用户'`，`action` 分别为 `'创建'`/`'修改'`/`'删除'`）。

## 5. 数据模型与口径

### 5.1 表与 Schema 口径

- ORM 表 `users`（`app/modules/users/models.py` `User`，表归属 `users` 域）：
  - `id: int` 主键自增索引。
  - `username: str` 唯一、非空、带索引（**编辑时不可改用户名**：前端 `username` 输入框在 `isEdit` 时 `disabled`，且编辑 payload 不传 `username`；后端虽然支持改 `username` 并查重，但本页面保持旧版“用户名不可编辑”口径）。
  - `hashed_password: str` 非空（后端哈希存储；前端类型 `ManagedUser` 不包含该字段）。
  - `real_name: str` 非空（姓名）。
  - `phone: str | null` 可空（本页面表格与表单不编辑电话，电话在个人中心维护）。
  - `role: str` 非空，默认 `'teacher'`，合法值 `'admin' | 'class_teacher' | 'teacher'`。
  - `class_id: int | null` 外键 `classes.id`，可空；代表该账号绑定的班级（界面 placeholder 提示“选择班级(班主任专属)”，前端不按角色强制清空 `class_id`）。
  - `is_active: bool` 默认 `true`（`false` 时不能登录，`POST /api/auth/login` 返回 `400 Inactive user`）。
  - `created_at: datetime` 服务端默认 `now()`。
- `UserCreate` 入参**不含 `is_active`**（后端 `create_user` 用默认 `True` 创建），因此前端新增 payload 明确只传 `{ username, password, real_name, role, class_id }` 五个字段。
- `UserUpdate` 更新语义（后端 `update_user` 用 `if field is not None` 判断）：
  - `password`：非 `None` 时才更新并校验 `len >= 6`；前端留空时不把 `password` 键放进 payload。
  - `class_id`：后端写的是 `if user_data.class_id is not None and is_admin(...)`，所以若前端传 `class_id: null`（清空班级）**后端会忽略该次 `class_id` 变更**。为避免“界面提示修改成功但实际未解绑”的误导，前端编辑态对原本已分配班级（`originalClassId !== null`）的用户不提供空值解绑选项（详见 6.2 节与第 10 节）；原本 `class_id === null` 的用户选择空占位项提交的也是 `null`（本就未绑定，无状态落差）。
  - 非 admin 调用 `PUT /api/users/{user_id}` 改自己时，若传 `role`、非空 `class_id` 或 `password` 会直接 `403`；前端编辑入口本身仅对 admin 开放。

### 5.2 删除与审计数据口径

- 删除用户不能删除当前登录的管理员自己（后端 `user.id == current_user.id` → `400 不能删除自己的账号`）。
- 后端删除前会处理外键引用以避免 500：将 `students.teacher_id`、`operation_logs.user_id`、`point_records.operator_id`、`point_exchanges.operator_id`、`detail_conduct_scores.operator_id` 置空（保留业务数据）；将 `homeworks.created_by`、`notifications.created_by`、`seating_charts.user_id` 转移给执行删除的管理员；删除该用户的 `notification_reads` 已读记录。删除完成后写一条 `log_delete` 审计日志（操作人 `user_id` 为管理员自己）。

### 5.3 角色与状态徽章映射

- 角色 `Badge` variant：`admin` → `destructive`，`class_teacher` → `warning`，`teacher` → `success`，未知角色 → `secondary`。
- 状态 `Badge`：`is_active === true` → `variant="success"` + `t('activeStatus')`（启用）；否则 `variant="secondary"` + `t('inactiveStatus')`（禁用）。

## 6. 前端交互/状态流

### 6.1 页面加载与表格渲染

- 状态：`users`（`ManagedUser[]`）、`classes`（`ClassOption[]`）、`loading`、`listFailed`、`listError`；`mountedRef` 确保卸载后不更新 state。
- 挂载 `useEffect`：并行触发 `loadUsers()`（`listUsers()`）与 `listClasses()`；两者互不阻塞——班级下拉加载失败只保留全局一次 toast、下拉选项为空，不影响用户列表展示。
- `loadUsers` 流程：`setLoading(true)` → `listUsers()` → 成功 `setUsers(Array.isArray(data) ? data : [])`、清除 `listFailed/listError` → 失败 `setListFailed(true)`、`setListError(readErrorDetail(err))`（页面上方显示 `<Alert variant="error" title={t('loadUsersFailed')}>`）→ `finally` 中 `setLoading(false)`。
- 表格首次加载且无数据时显示 `LoadingState`；加载完成空数组时表格行内渲染 `<Empty />`（`colSpan={6}`）；表格列固定为 `ID / 用户名 / 姓名 / 角色 / 状态 / 操作` 6 列，无分页（一次性拉取全部用户，与旧版一致）。

### 6.2 新增 / 编辑用户对话框（CRUD Dialog）

- 状态：`dialogOpen`、`isEdit`、`editingId`、`originalClassId`（打开对话框时记录的原班级 ID）、`form`（`UserFormValues`：`username, password, real_name, role, class_id, is_active`）、`formErrors`、`submitting`、`submitError`。
- `handleAdd`：重置 `form` 为 `{ username:'', password:'', real_name:'', role:'teacher', class_id:null, is_active:true }`，`isEdit=false`、`originalClassId=null`，清空错误并打开对话框。
- `handleEdit(row)`：`isEdit=true`、`editingId=row.id`、`originalClassId=row.class_id ?? null`，`form` 回填行数据（`password` 始终置空，`class_id` 用 `row.class_id ?? null`），打开对话框。
- 表单字段控件：
  - 用户名：`Input`，`disabled={isEdit}`，`required`。
  - 密码：新增显示 `password` 标签 + 必填 `Input type="password"`；编辑显示 `newPassword` 标签 + placeholder `editPasswordPlaceholder`（留空表示不修改密码）。
  - 姓名：`Input` 必填。
  - 角色：`RadioGroup`（`value` + `onValueChange` + `options` 三项：`admin`/`class_teacher`/`teacher`）。
  - 班级：`FormField label={t('classLabel')}` 包 `Select`（`value` 为 `String(class_id)` 或 `''`），`onChange` 把 `''` 转 `null`、其余转 `Number(raw)`。令 `classClearLocked = isEdit && originalClassId !== null`：当 `classClearLocked` 为真时传 `placeholder={undefined}`（共享 `Select` 在 `placeholder === undefined` 时不渲染空值 `<option>`，因此无法通过 UI 清空已分配班级）并显示 `FormField` 的 `hint={t('classClearHint')}`（“已分配班级暂不支持在此清空解绑，可直接改选其他班级”），可直接改选其他班级；新增态或原本 `class_id === null` 时传 `placeholder={t('classPlaceholder')}` 保留空值占位项且不显示该 hint。
  - 状态开关：仅 `isEdit` 时渲染 `Switch`（`checked` + `onCheckedChange`）与关联 `Label`。
- 对话框提交：`Dialog` 传 `onSubmit={handleSubmit}` 与 footer 内的 `<Button type="submit">`，由 `Dialog` 内部统一 `<form>` 接管 submit（内部不再嵌套 `<form>`）。
- `validateUserForm(form, isEdit)` 纯函数返回 i18n key 错误对象：
  - `username.trim()` 空 → `'usernameRequired'`；
  - 新增时 `password` 空 → `'passwordRequired'`（非空即可，**不**在新增时限制 `< 6` 位，与旧版新增规则及后端 `UserCreate` 一致）；仅编辑模式下非空 `password` 长度 `< 6` → `'passwordTooShort'`；
  - `real_name.trim()` 空 → `'realNameRequired'`；
  - `role` 空 → `'roleRequired'`。
- 提交分支：
  - 编辑：`PUT /users/{editingId}` body `{ real_name, role, class_id, is_active }`，仅当 `form.password` 非空时附加 `password`；成功 `toast.success(t('updateSuccess'))`。
  - 新增：`POST /users` body `{ username, password, real_name, role, class_id }`（不带 `is_active`）；成功 `toast.success(t('createSuccess'))`。
  - 成功后统一 `setDialogOpen(false)` 并重新 `loadUsers()`。
  - 失败（如 `400 用户名已存在`）：对话框保持打开，全局拦截器 toast 一次后端 `detail`，对话框内部同时显示 `<Alert variant="error">{readErrorDetail(err) ?? t('common:operationFailed')}</Alert>` 内联错误；**不再额外调用 `toast.error`**。关闭对话框时清空 `formErrors` 和 `submitError`。

### 6.3 重置密码与复制

1. 点击行内“重置密码”→ `handleResetPassword(row)`：先 `await confirmDialog({ title: t('resetPassword'), message: t('resetPasswordConfirm', { name: row.real_name, username: row.username }), confirmText: t('common:reset'), cancelText: t('common:cancel') })`（ICU 插值生成“确定将用户「张三(zhangsan)」的密码重置为随机密码吗？”）。
2. 用户在 Promise 确认弹窗中取消 → 返回 `false`，直接 return，**不发请求、不弹错误提示**（不存在旧版用异常 `'cancel'` 分支判断的问题）。
3. 确认 → `resetUserPassword(row.id)`（`PUT /users/{id}/reset-password`，无 body）→ 成功把 `res.new_password` 存入 `resetPasswordValue`，重置 `copied=false`、`copyFailed=false`，打开结果 `Dialog`（标题 `resetSuccessTitle`“重置成功”）。
4. 结果对话框内容：提示文案 `resetSuccessHint`、`<code>` 等宽字体块展示完整 10 位新密码（`select-all` 便于手动全选）、“复制/已复制”按钮、底部单个主按钮 `notedButton`（“我已记录”）关闭弹窗；关闭时重置 `copied`/`copyFailed` 临时状态。结果弹窗不使用自动消失提示代替，确保管理员有时间抄录或复制一次性密码。
5. `handleCopyPassword`：调用 `utils.copyText(resetPasswordValue)`。优先 `navigator.clipboard.writeText`（在非安全上下文或被拒绝抛错时继续降级）；降级路径创建离屏只读 `textarea`、选中并执行 `document.execCommand('copy')`，`finally` 移除节点。成功 `setCopied(true)` 并 `toast.success(t('common:copied'))`；失败 `setCopyFailed(true)` 显示内联红字 `copyFailed`（不弹全局 toast）。
6. 重置接口失败：由全局拦截器 toast 后端 `detail` 一次，不打开结果弹窗。

### 6.4 删除用户

- `handleDelete(row)`：`confirmDialog({ title: t('common:info'), message: t('deleteUserConfirm'), confirmText: t('common:confirm'), cancelText: t('common:cancel'), danger: true })`（危险红色确认按钮）。
- 确认后 `deleteUser(row.id)`：成功 `toast.success(t('common:deleteSuccess'))` 并重新 `loadUsers()`。
- 失败（如删除自己 `400`）：全局拦截器已 toast detail 一次，组件 catch 不弹 toast，但仍调用 `loadUsers()` 刷新列表保证前后端一致；取消确认则静默返回。

## 7. 跨模块依赖

- `@web/app/apiClient` 与 `packages/shared/src/http.ts`：`HttpClient.get/post/put/delete` 直接 resolve `response.data`（已解包），因此 `api.ts` 直接 `return apiClient.get<ManagedUser[]>('/users')`，绝不写 `res.data`；`put` 无 body 接口直接单参数调用 `apiClient.put(url)`。
- `@web/app/authStore`：仅订阅 `isAdmin` 布尔值，不调用登录/登出 action。
- `@web/app/navigation`：复用 `ROLE_LABEL_KEYS` 渲染角色名称，避免硬编码角色中文。
- `@teacher-desk/ui`：
  - `Dialog` 传 `onSubmit` 后自动用 `<form>` 包裹 children 与 footer，表单内不再嵌套 `<form>`。
  - `FormField`（`packages/ui/src/components/FormField.tsx`）通过 `cloneElement` 给直接子元素注入 `id`、`aria-invalid`、`aria-describedby`（合并子元素原有 `aria-describedby` 及 `hint`/`error` 元素 id），并自动关联 `<label htmlFor>` 与错误 `<p role="alert">`；`required` 为真时**始终**注入 `aria-required: true`，且**仅当直接子元素是原生 HTML 标签（`typeof children.type === 'string'`）时才注入原生 `required`**。由于本页传入的是封装组件 `Input`（非原生字符串标签），原生 `required` 拦截不由 `FormField` 注入完成，必填校验由 `validateUserForm` 统一执行。`hint` 非空时渲染普通 `<p>` 提示（无 `role="alert"`，其 id 并入 `aria-describedby`）。
  - `RadioGroup` 的受控接口为 `value` / `onValueChange` / `options`；`Switch` 为 `checked` / `onCheckedChange`；`Select` 仅在 `placeholder !== undefined` 时自动插入空值 `<option value="">`（该自动 option 不支持 `disabled`），传 `placeholder={undefined}` 则完全不渲染空 option；调用方只渲染班级 `<option>`，不重复手写空 option。
  - `confirmDialog` 来自 `packages/ui/src/feedback/feedback.tsx`（FIFO Promise 队列，依赖应用根部挂载的 `FeedbackHost` 渲染）。
- 跨领域后端/数据依赖：
  - 依赖 `classes` 模块提供班级下拉 `GET /api/classes` 与 `classes` 表外键目标。
  - 用户增删改、重置密码由后端写入 `logs` 模块的 `operation_logs`（可在 [操作日志模块文档](../logs/README.md) 页面按“用户”筛选查看）。
  - 账号的 `is_active` 直接影响 `auth` 模块登录可用性；密码重置后用户需用临时密码登录再到个人中心改密。
- 语言文件隔离：本域文案只在 `packages/i18n/src/locales/{zh-CN,en-US}/users.json`（27 个 key，含本轮新增 `classClearHint`），跨域通用词复用 `common` 与 `layout`；页面引用的 `common:operationFailed`、`common:deleteSuccess`、`common:copied`、`common:copy`、`common:info` 等均已确认在现有 `common.json` 中存在。

## 8. 测试与验收

测试文件与覆盖场景：

- `apps/web/src/features/users/api.test.ts`（6 个用例）：① `listUsers()` 无参单参数调用 GET `/users`、带 `role`/`class_id` 参数时传 `{ params }`；② `getUser`/`createUser`/`updateUser`/`deleteUser` 使用精确 REST 路径、方法与 body；③ `resetUserPassword` 发送 `PUT /users/:id/reset-password`（无 body）并返回 `{ new_password }` 解包结果；④ `listClasses` 请求 `/classes`；⑤ 400/403 rejection 原样透传不吞错；⑥ `copyText` 优先用 `navigator.clipboard.writeText`，剪贴板不可用时回退 `document.execCommand('copy')`（文件内保存并在 `afterEach` 恢复 `navigator.clipboard` 与 `document.execCommand` 的原始 property descriptor）。
- `apps/web/src/features/users/validation.test.ts`（4 个用例）：① 新增时空 username、空 password、纯空格 `real_name` 分别返回 `usernameRequired`、`passwordRequired`、`realNameRequired`；② 默认 `role: 'teacher'` 的合法新增表单返回 `{}`；③ 编辑模式密码留空合法（`{}`）、非空 `'123'` 返回 `passwordTooShort`、`'123456'` 通过；④ 新增模式非空短密码 `'123'` 返回 `{}` 不拦截（与旧版新增只校验 `required`、后端 `UserCreate` 无 `min_length` 一致）。
- `apps/web/src/features/users/UsersPage.test.tsx`（9 个用例）：① admin 渲染用户行、角色/状态徽章及编辑/重置密码/删除各 3 个写按钮，并请求 `/classes`；② 非 admin 角色不渲染新增/编辑/重置密码/删除入口；③ 新增填写角色（`class_teacher`）与班级（`class_id: 1`）后 `POST /users` payload 精确（五键、不含 `is_active`），成功 toast、关闭对话框并重新拉取列表；④ 空表单提交显示用户名/密码/姓名必填提示且不发 `POST`，随后 `POST` 返回 400（`detail: '用户名已存在'`）时对话框保持打开、提交按钮恢复可用且不额外弹 `toast.error`；⑤ 编辑回填（用户名 disabled、姓名正确）、切换 `is_active` `Switch` 后提交 `PUT` payload 精确为 `{ real_name, role, class_id, is_active: false }`（留空密码键省略）并弹修改成功 toast；⑥ 编辑已分配班级用户（`class_id: 1`）时班级 `Select` 内不存在 `option[value=""]` 且显示 `classClearHint` 提示，提交 payload 带 `class_id: 1` 而非 `null`；再编辑原本 `class_id: null` 的 `admin` 时仍保留空值 option 且不显示该提示；⑦ 重置密码确认后调用重置接口，在结果 Dialog 展示 10 位新密码且复制按钮实际写入剪贴板（`afterEach` 恢复改写过的 `navigator.clipboard` 原 descriptor）；⑧ 取消重置密码确认弹窗时不调用重置接口；⑨ 删除经 `danger` 确认弹窗确认后调用 `DELETE`、显示删除成功 toast 并刷新列表。

验收命令（仓库根目录执行）：

```bash
# 1. 本任务四个 feature 的 Vitest（精确 flags）
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/auth apps/web/src/features/users apps/web/src/features/page_access apps/web/src/features/logs

# 2. users 目录 i18n AST 检查
node scripts/i18n_check.mjs --scope apps/web/src/features/users

# 3. 根 TypeScript 类型检查
npx tsc -p tsconfig.json --noEmit

# 4. locale parity 测试（在 auth/locales.test.ts 中覆盖 users 命名空间）
npx vitest run --no-file-parallelism --poolOptions.threads.maxThreads=1 apps/web/src/features/auth/locales.test.ts
```

实测结果：首轮交付时 `users` 目录 3 个测试文件共 18 个用例通过、合并 4 个 feature 12 文件 67 用例全绿。审查后 Minor 清理轮复核实测：`users` 目录 3 个测试文件共 **19** 个用例全部通过（`api.test.ts` 6 + `validation.test.ts` 4 + `UsersPage.test.tsx` 9）；合并运行 4 个 feature 12 个测试文件共 **70** 个用例全部通过、`stderr` 为 0 字节（无 `act(...)` 警告）；`i18n_check --scope apps/web/src/features/users` 输出 `Checked 5 source files: OK (0 violations)`、exit 0；`users.json` 的 zh-CN 与 en-US 均为 **27** 个 key，key 集合一致，en-US 中文汉字数为 0（`locales.test.ts` 4 个 parity/ICU 用例同步通过）；根 `npx tsc -p tsconfig.json --noEmit` 对本模块文件 0 错误。

## 9. 常见修改指南

- 修改表单校验规则：优先改纯函数 `validation.ts` 的 `validateUserForm` 和 `validation.test.ts`，再同步 `UsersPage.tsx` 的 label/required 提示与 `users.json` 错误文案（注意 `validation.ts` 只返回 key 字符串，不直接调 `t()`，保持纯函数可测性）。
- 给编辑对话框新增字段：
  1. 在 `types.ts` 的 `UserFormValues`、`UserCreatePayload`/`UserUpdatePayload` 加字段；
  2. 在 `UsersPage.tsx` 的 `EMPTY_FORM`、`handleEdit` 回填、`handleSubmit` 两个 payload 构造和 JSX 中补齐；
  3. 核对后端 `UserCreate`/`UserUpdate` schema 是否支持该字段（例如 `phone` 不在 `UserCreate`/`UserUpdate` 中，不能直接塞进 payload）；
  4. 补充 `UsersPage.test.tsx` 的 payload 断言。
- 新增“按角色筛选用户”功能：后端 `GET /api/users` 已支持 `role` 与 `class_id` query，`listUsers(params)` 也已支持；只需在 `UsersPage.tsx` 加筛选 state 并把它加入 `useEffect` 依赖（或筛选回调中重新调用 `listUsers`），不要在前端对全量列表做字符串模糊匹配来冒充后端筛选。
- 修改重置密码确认文案或插值：改 `users.json` 的 `resetPasswordConfirm`，保留 `{name}` 与 `{username}` 两个 ICU 参数名（`locales.test.ts` 会校验中英文参数一致）。切勿把后端返回的 `new_password` 用 `toast` 短暂展示代替结果弹窗。
- 权限口径调整：若未来允许班主任管理本班任课教师，需要**同时**修改路由 `ADMIN_REQUIRED_PATHS`（壳层文件，归应用负责人）、组件 `isAdmin` 守卫以及后端 `users/router.py` 的 `is_admin` 检查；只改前端会导致后端 403。

## 10. 已知边界

- 已分配班级暂不支持在本页解绑（后端口径限制 + 前端防误导处理）：后端 `app/modules/users/router.py` `update_user` 写的是 `if user_data.class_id is not None`，收到 `class_id: null` 会静默忽略、保留原班级绑定。因此编辑原本 `class_id !== null` 的用户时，本页不提供空值 `<option>`（`placeholder={undefined}`）并显示 `classClearHint` 提示，用户只能改选其他班级或保持不变；若未来需要真正解绑，需后端改用 `model_fields_set`/`exclude_unset` 判断后再开放空值选项（本切片不修改后端）。
- 新增用户密码长度不做 `>= 6` 前端限制：与旧版新增规则（仅 `required`）和后端 `UserCreate`（无 `min_length`）完全一致；`min: 6` 仅作用于编辑时非空新密码的前端预校验与后端 `PUT` 更新/个人中心改密。
- 列表无服务端分页、无前端筛选条与“班级”列：与旧版页面一致，一次性展示 `GET /api/users` 返回的全部用户（后端支持 `role`/`class_id` 参数和 `GET /api/users/{user_id}`，但页面默认不使用）。用户量极大时需后端分页接口配合。
- 删除确认弹窗不显示具体用户姓名：文案保持旧版的 `deleteUserConfirm`（“确定删除该用户吗?”），未把姓名塞进确认句（重置密码确认文案则包含 `name` 和 `username`）。后端对“删除自己”有兜底 `400`。
- 密码框无“眼睛”显隐按钮：共享 `Input` 无内置 `show-password` 属性，本页新增/编辑密码输入框保持 `<Input type="password">`，通过密码管理器或重新输入保证准确性。
- 非管理员访问行为：路由守卫已把非 admin 挡在 `/dashboard`，组件内的 `isAdmin` 按钮隐藏属于防御性兜底；若测试或非标准入口直接挂载，非 admin 列表请求会得到后端 `403` 并显示加载失败 `Alert`，这是符合后端安全口径的预期表现。
