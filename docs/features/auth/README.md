# 认证与个人中心模块（auth）

## 1. 职责与边界

`auth` 领域负责教师端 Web 的身份认证入口与个人账号自助维护，覆盖两个前端路由页面：

- `/login` 登录页（`LoginPage`）：加载公开系统设置（系统名、Logo、简介、版权、登录背景开关）与 Bing 每日一图背景；账号密码表单校验、密码显隐切换、登录 loading 状态、失败内联提示，登录成功后跳转 `/`。
- `/profile` 个人中心页（`ProfilePage`）：展示当前用户基本信息（用户名、角色徽章、姓名、电话），修改本人姓名/电话并同步到全局用户状态，校验旧密码与两次新密码一致性后修改密码。

职责边界：

- 本模块不自行实现 token 签发、Bearer 注入、401 会话清理、页面访问守卫或全局错误 toast，统一复用 `@web/app/apiClient` 与 `@web/app/authStore`。
- 所有 HTTP 调用集中在 `apps/web/src/features/auth/api.ts`，通过 `@web/app/apiClient`（`baseURL = '/api'`）发起；组件内不直接使用 axios 或 fetch，也不拼接 `/api` 前缀。
- 创建新用户属于用户管理模块职责，本模块页面不提供注册入口；后端 `POST /api/auth/register` 仅管理员可用，本模块前端不调用。
- 登录后的页面访问配置拉取、侧边栏隐藏与路由重定向由应用壳层（`apps/web/src/app/`）负责；按角色勾选页面配置属于页面访问管理模块（见 [页面访问管理模块文档](../page_access/README.md)）。

## 2. 入口与角色

| 入口 | 文件与导出 | 允许角色 / 访问条件 | 路由守卫行为 |
|---|---|---|---|
| `/login` | `apps/web/src/features/auth/LoginPage.tsx`，`export default function LoginPage()` | 公开（未登录用户） | 未登录访问非 `/login` 页面被守卫重定向到 `/login`；已登录用户访问 `/login` 被 `routeAccessDecision` 重定向到 `/` |
| `/profile` | `apps/web/src/features/auth/ProfilePage.tsx`，`export default function ProfilePage()` | 所有已登录且账号启用（`is_active=true`）的教师角色：`admin`、`class_teacher`、`teacher` | 未登录重定向到 `/login`；属于 `NON_HIDEABLE_PATHS`（不可在页面访问配置中隐藏） |

补充说明：

- 路由在 `apps/web/src/app/router.tsx` 通过懒加载映射注册（`'/login': '../features/auth/LoginPage.tsx'`、`'/profile': '../features/auth/ProfilePage.tsx'`），守卫逻辑位于 `apps/web/src/app/guards.ts` 的 `routeAccessDecision`。
- 登录页与后端 `/api/auth/login` 不做角色区分；停用账号（`is_active=false`）由后端拒绝登录并返回 `400`（`Inactive user`）。
- 个人中心页不需要管理员权限；`PUT /api/auth/profile` 只能修改当前 Bearer token 对应的本人账号。

## 3. 代码地图

前端（全部位于 `apps/web/src/features/auth/`）：

| 文件 | 作用 |
|---|---|
| `apps/web/src/features/auth/LoginPage.tsx` | 登录页组件（默认导出 `LoginPage`）：公共设置与 Bing 背景并行加载、背景优先级合成、`document.title` 更新、表单状态与 blur/submit 校验、密码显隐、登录提交与内联错误 `Alert` |
| `apps/web/src/features/auth/ProfilePage.tsx` | 个人中心组件（默认导出 `ProfilePage`）：`getCurrentUser` 拉取并回填、基本信息卡（角色 `Badge` 映射）、资料保存表单、修改密码表单与校验 |
| `apps/web/src/features/auth/api.ts` | HTTP 封装与纯工具：`getCurrentUser`、`updateProfile`、`getPublicSettings`、`getBingBackground`、`getErrorDetail`、`DEFAULT_BING_BACKGROUND_URL`、`ProfileUpdatePayload`、`BingBackgroundResponse` |
| `apps/web/src/features/auth/LoginPage.test.tsx` | 登录页 Testing Library 测试（含真实 `authStore.login` 集成跳转） |
| `apps/web/src/features/auth/ProfilePage.test.tsx` | 个人中心 Testing Library 测试 |
| `apps/web/src/features/auth/api.test.ts` | `auth/api.ts` 参数与返回值、错误 detail 提取单测 |
| `apps/web/src/features/auth/locales.test.ts` | 本任务 4 个命名空间（`auth`、`users`、`page_access`、`logs`）的中英文 parity、ICU 结构/plural/tag 一致性、英文无中文与 smoke 格式化测试 |

语言资源（扁平 key，`nsSeparator: ':'`、`keySeparator: false`）：

- `packages/i18n/src/locales/zh-CN/auth.json`（37 个 key）
- `packages/i18n/src/locales/en-US/auth.json`（37 个 key）

后端与后端关联文件（本任务只读，不修改）：

| 路径 | 作用 |
|---|---|
| `app/modules/auth/router.py` | `APIRouter(prefix="/api/auth", tags=["认证"])`：`login`、`register`、`get_me`、`update_profile` |
| `app/modules/auth/schemas.py` | `Token`、`TokenData`、`LoginRequest`、`ProfileUpdate`（`auth` 域拥有这些 schema） |
| `app/modules/users/models.py` | `User` ORM 模型与表 `users`（用户表唯一归属 `users` 域） |
| `app/modules/users/schemas.py` | `UserResponse`、`UserCreate`（`register` 请求体与 `me`/`profile` 响应模型） |
| `app/modules/teachers/models.py` | `Teacher` ORM 模型（表 `teachers`），`update_profile` 按原姓名匹配并同步 `teacher_name`、`phone` |
| `app/modules/settings/router.py` / `app/modules/settings/schemas.py` | `GET /api/settings/public` 与 `SystemSettingsResponse` |
| `app/main.py` | `GET /api/bing-background`（代理请求 Bing 每日一图接口，失败返回 `{"url": ""}`） |
| `app/modules/logs/service.py` | `LogService.log_login` / `LogService.log_update` 写入登录与资料变更审计日志 |

应用壳层共享文件（只读依赖）：

- `apps/web/src/app/apiClient.ts`：`apiClient` 实例、401 清理与跳登录、`onError` 全局 toast。
- `apps/web/src/app/authStore.ts`：Zustand store，`login`、`setUserInfo`、`logout`、`fetchSystemSettings`、`fetchPageAccess` 与 `UserInfo`、`SystemSettings` 类型。
- `apps/web/src/app/navigation.ts`：`ROLE_LABEL_KEYS`（角色展示文案 i18n key 映射）、`NON_HIDEABLE_PATHS`。

## 4. API 表

以下路径均已逐一核对后端 `router.py` 装饰器与 `APIRouter(prefix=...)`，并包含 `/api` 前缀。前端 `api.ts` 传入 `apiClient` 的路径省略 `/api`（由 `baseURL` 补齐）。

| 方法 | 完整路径 | 权限要求 | 请求体 / 参数 | 成功响应 | 主要错误码与 detail | 本模块调用位置 |
|---|---|---|---|---|---|---|
| POST | `/api/auth/login` | 公开（有限流，见后端安全策略） | `application/x-www-form-urlencoded`（OAuth2PasswordRequestForm）：`username`、`password` | `{ access_token: string, token_type: 'bearer' }` | `401` `Incorrect username or password`；`400` `Inactive user`；`429` 登录限流（`detail` 为限流原因，详见下方登录错误码明细表） | 经 `useAuthStore.getState().login(username, password)` 内部调用（`LoginPage` 不直接重复请求） |
| GET | `/api/auth/me` | 已登录活跃用户（Bearer） | 无 | `UserResponse`（`id, username, real_name, role, class_id, is_active, created_at, phone`） | `401`（token 无效/过期或用户不存在）；`400`/停用相关拒绝（见 `app/core/security.py`） | `auth/api.ts` `getCurrentUser()`（`ProfilePage` 挂载调用；`authStore.login` 内部亦调用） |
| PUT | `/api/auth/profile` | 已登录活跃用户（仅本人） | JSON `ProfileUpdate`：`real_name?`、`phone?`、`old_password?`、`new_password?` | `UserResponse`（更新后的本人信息） | `400` `请提供旧密码` / `旧密码错误` / `新密码长度不能少于 6 位` / `姓名不能为空`；`401` | `auth/api.ts` `updateProfile(payload)`（资料保存传 `{ real_name, phone }`，改密传 `{ old_password, new_password }`） |
| POST | `/api/auth/register` | 仅管理员 | JSON `UserCreate`：`username, password, real_name, role='teacher', class_id?` | `UserResponse` | `403` `只有管理员可以创建用户，请使用「用户管理」页面`；`400` `Username already registered` | 本模块前端不调用（仅核对契约列出） |
| GET | `/api/settings/public` | 公开（无需登录） | 无 | `SystemSettingsResponse`：`system_name, login_background, system_logo, system_intro, copyright, use_bing_background` | 网络/服务端错误走 `apiClient` 全局错误处理 | `auth/api.ts` `getPublicSettings()`（`LoginPage` 挂载调用） |
| GET | `/api/bing-background` | 公开（无需登录） | 无 | `{ url: string }`（抓取成功为图片完整 URL；后端抓取异常返回 `{ "url": "" }`，HTTP 200） | 非 2xx 或前端 10s 超时时 reject | `auth/api.ts` `getBingBackground()`（`LoginPage` 挂载调用） |

`POST /api/auth/login` 主要错误码明细（核对 `app/modules/auth/router.py` 与 `app/core/ratelimit.py`）：

| 状态码 | 响应体 / 响应头 | 触发条件 | 前端表现 |
|---|---|---|---|
| `400` | `{"detail": "Inactive user"}` | 账号存在但 `is_active=false`（停用） | 全局拦截器 toast 该 `detail` 一次；内联 `Alert` 标题 `loginFailed` 并附 `detail` 文本 |
| `401` | `{"detail": "Incorrect username or password"}` | 用户名不存在或密码不匹配 | 全局拦截器 toast 该 `detail` 一次；`handleUnauthorized` 在 `/login` 路径只清理会话残留不跳转；内联 `Alert` 附 `detail` |
| `429` | `{"detail": "登录失败次数过多，请 15 分钟后再试"}` 或 `{"detail": "登录尝试过于频繁，请一分钟后再试"}`，带 `Retry-After` 秒数响应头 | `LoginRateLimitMiddleware`（只拦截 `POST /api/auth/login`）命中滑动窗口限流：账号维度连续失败过多或 IP 全局频率超限 | 全局拦截器 toast `detail` 一次；`LoginPage` 内联 `Alert` 展示同一 `detail`（`getErrorDetail` 提取字符串 `detail`），组件不重复 `toast.error` |

跨模块相关接口（由共享 store 在登录/保存流程中间接触发，列此便于联调）：

- `GET /api/page-access/my`：`authStore.login` 与 `authStore.fetchPageAccess` 内部调用，返回 `{ role, hidden_pages }`。
- 资料或密码变更成功后，后端 `update_profile` 在有实际字段变化时写入 `operation_logs`（`action='修改'`，`target_type='个人中心'`）。

## 5. 数据模型与口径

### 5.1 用户与凭证数据

- 数据表 `users`（模型归属 `app/modules/users/models.py`，`auth` 不新建表）：
  - `id`（主键）、`username`（唯一索引、非空）、`hashed_password`（非空，bcrypt 哈希）、`real_name`（非空）、`phone`（可空字符串）、`role`（默认 `'teacher'`）、`class_id`（外键 `classes.id`，可空）、`is_active`（默认 `True`）、`created_at`（服务端默认当前时间）。
  - 角色取值：`admin`（管理员）、`class_teacher`（班主任）、`teacher`（任课教师）。展示统一走 `ROLE_LABEL_KEYS` + `t('layout:...')`。
- 角色徽章口径（`ProfilePage` `roleBadgeVariant`，与旧版一致）：
  - `admin` → `Badge variant="destructive"`
  - `class_teacher` → `Badge variant="warning"`
  - `teacher` → `Badge variant="success"`
  - 其他未知角色 → `secondary`，文案回退 `layout:roleUnknown`。
- 认证凭证口径：
  - 登录请求体必须是 `FormData`（OAuth2 表单），不是 JSON；由 `authStore.login` 构造。
  - 登录成功后后端返回 JWT `access_token`，前端存入 `token`（localStorage 与 zustand 同步），随后请求 `/auth/me` 写入 `userInfo`（localStorage `user` 同步），并依次拉取 `/settings/public` 与 `/page-access/my`；中途失败会回滚本次写入的 token（见 `apps/web/src/app/authStore.ts`）。
  - 修改密码成功后不主动登出、不刷新 token：当前已签发 token 在过期前仍有效，用户下次登录使用新密码（与后端和旧版一致）。

### 5.2 个人资料与教师档案同步口径

- `PUT /api/auth/profile` 仅在传入字段与当前值不同且非 `None` 时更新：
  - `real_name`：非空字符串，后端做 `.strip()` 后写入；若 `teachers` 表中存在 `teacher_name == 原 real_name` 的记录，则同步更新其 `teacher_name`。
  - `phone`：同步更新同名 `teachers.phone`（包括置为空字符串时按传入值写入）。
  - `new_password`：只有 `new_password is not None` 才进入改密分支，强制要求 `old_password` 非空且 `verify_password` 通过、`len(new_password) >= 6`；只传 `old_password` 而不传 `new_password` 不会改密也不报错。
- 左卡“基本信息”展示口径与旧版保持一致：`用户名` 取 `userInfo.username`，`姓名` 与 `电话` 绑定本地表单 `form.real_name` / `form.phone`（输入过程中实时反映未保存值），电话为空字符串时显示 `t('phoneNotFilled')`（中文“未填写”）。

### 5.3 登录页背景与公共设置口径

- `settings` 初始值：默认字段空值 + `use_bing_background: true`，并合并 `authStore.systemSettings` 缓存；`/api/settings/public` 返回后浅合并覆盖，且当 `system_name` 为非空字符串时更新 `document.title`。
- 默认文案回退：`system_name` / `system_intro` / `copyright` 为空字符串或缺失时，分别回退到 i18n 的 `defaultSystemName`、`defaultSystemIntro`、`defaultCopyright`（中文分别为 `DD-CLASS 班级管理系统`、`一个现代化的班级管理系统`、`© 2024 DD-CLASS`；英文为对应英文翻译）。
- 背景优先级：
  1. `settings.use_bing_background && bingBackground` 非空 → 使用 Bing 背景 URL；
  2. 否则 `settings.login_background` 非空 → 使用自定义 `login_background`；
  3. 两者皆空 → 不设置内联 `backgroundImage`，使用页面 Tailwind 主题渐变兜底（`from-primary/15 via-background to-accent/60`，非蓝紫渐变）。
- `bingBackground` 状态变化规则：接口 resolve 且 `res.url` 为非空字符串时设为该 URL；接口 resolve 但 `url` 为空字符串时保持 `''`（不设置 Bing 背景，回退到自定义背景/渐变）；接口 reject（网络失败、超时、非 2xx）时设为常量 `DEFAULT_BING_BACKGROUND_URL = 'https://www.bing.com/th?id=OHR.ZH-CN-8503073941_UHD.jpg'`。

## 6. 前端交互/状态流

### 6.1 登录页（`LoginPage`）

- 本地状态（`useState`）：`settings`、`bingBackground`、`username`、`password`、`showPassword`、`loading`、`fieldErrors`（`{ username?, password? }`，值为 i18n key）、`loginErrorDetail`、`loginFailedVisible`。
- 挂载副作用：`useEffect` 中通过 `Promise.all([loadPublicSettings(), loadBingBackground()])` 并行拉取两个公开接口；`active` 标志保证组件卸载后不再 `setState`，不修改 `document.title`。
- 表单交互：
  - 表单 `<form noValidate>`，避免浏览器原生 `required` 拦截自定义 React 校验流程；回车或点击提交按钮统一走 `handleSubmit`。
  - 用户名校验：`username.trim()` 为空 → `usernameRequired`；密码校验：`password` 为空 → `passwordRequired`。
  - `onBlur` 时对对应字段做空值必填校验并显示 `<p role="alert">`；`onChange` 输入非空后即时清除该字段错误。
  - 密码框右侧显隐按钮：`type="button"`，`aria-label` 在 `showPassword`/`hidePassword` 间切换，图标 `Eye`/`EyeOff`（`aria-hidden`），切换 `input.type` 在 `password` 与 `text` 间变化。
- 提交状态机：
  1. 校验不通过 → 设置 `fieldErrors` 并返回，不发起请求。
  2. 校验通过 → 清空旧登录错误 Alert，`setLoading(true)`，提交按钮 `loading`（`aria-busy`、禁用并显示 spinner）且文案切为 `t('signingIn')`。
  3. 调用 `await useAuthStore.getState().login(username, password)`（通过 `getState()` 读取 action，保证测试 spy 与运行时最新 action 一致）。
  4. 成功 → `toast.success(t('loginSuccess'))` + `navigate('/', { replace: true })`（使用 `replace` 避免登录页留在历史栈中后退即回）。
  5. 失败 → `setLoading(false)`，读取 `getErrorDetail(err)` 存入 `loginErrorDetail`，显示内联 `<Alert variant="error" title={t('loginFailed')}>` 并在 `loginErrorDetail` 非空时附 detail 文本。`getErrorDetail` **只返回非空字符串的 `response.data.detail`**，其余一律返回 `null`（不回退裸 `Error.message`），因此无 HTTP 响应的网络错误（`Network Error`）或超时（`timeout of 10000ms exceeded`）不会把英文技术原文直接塞进内联 Alert，而是只显示本地化的 `loginFailed` 标题（网络/超时提示仍由全局拦截器的本地化 `common:networkError`/`common:requestFailed` toast 负责一次）。
- 错误提示不重复弹窗原则：`apiClient` 的全局 `onError` 已经对非 2xx `detail`（或 `common:requestFailed`/`common:networkError`）弹过一次 `toast.error`；本页面 catch 中**绝不再次调用 `toast.error`**，避免旧版一次失败弹两条错误提示的问题。`401` 发生在 `/login` 路径时，`handleUnauthorized` 清理本地会话残留但不再跳转离开 `/login`。

### 6.2 个人中心页（`ProfilePage`）

- 挂载加载：`getCurrentUser()` → 成功后 `useAuthStore.getState().setUserInfo(me)`（同步更新 store 与 localStorage，其他页面顶栏/头像同步刷新），并用 `me.real_name ?? ''`、`me.phone ?? ''` 初始化 `form`；失败 → 全局拦截器 toast 一次 + 保留已有 `userInfo` 渲染左卡，并在资料卡顶部显示 `<Alert variant="warning">{t('profileLoadFailed')}</Alert>`。`active` 标志防止卸载后更新状态。
- 保存资料（`handleSaveProfile`）：
  - 校验 `form.real_name.trim()` 非空（blur 亦触发校验；输入非空后清除 `realNameError`），失败通过 `FormField` 的 `error` 渲染 `<p role="alert">`，不发请求。
  - 提交 `PUT /auth/profile` body 为 `{ real_name: form.real_name, phone: form.phone }`（电话 `maxLength={20}`）。
  - 成功 → `setUserInfo(updated)` 回写全局用户 → 回填 `form` → `toast.success(t('profileSaveSuccess'))`；卡片下方常驻 `<Alert variant="info">{t('profileSyncHint')}</Alert>` 说明任课教师信息联动。
  - 失败 → 不关闭页面、不清表单，错误提示完全交给全局拦截器的一次 toast。
- 修改密码（`handleChangePassword`）：
  - 本地校验顺序：`old_password` 必填（`oldPasswordRequired`）→ `new_password` 必填（`newPasswordRequired`）且 `length >= 6`（`passwordTooShort`）→ `confirm_password` 必填（`confirmPasswordRequired`）且等于 `new_password`（`passwordMismatch`）。任一失败即返回，不请求后端。
  - 提交 `PUT /auth/profile` body 为 `{ old_password, new_password }`（**不传 `confirm_password`**）。
  - 成功 → `toast.success(t('passwordChangeSuccess'))` + 清空三个密码字段和 `pwdErrors`。
  - 失败（如后端 `400 旧密码错误`）→ 保留已输入字段不清空，由全局拦截器弹出后端 `detail` 一次。

## 7. 跨模块依赖

- `@web/app/apiClient`（`apps/web/src/app/apiClient.ts`）：
  - 底层来自 `packages/shared/src/http.ts` 的 `createHttpClient`，`baseURL='/api'`、`timeout=10000`，自动附带 `Authorization: Bearer <token>`，响应拦截器直接返回 `response.data`。
  - 非 2xx 通过 `onError` 调 `toast.error`（`detail` 优先，`Request failed`/`Network error` 哨兵映射为 i18n 文案）；`401` 调 `onUnauthorized` → `handleUnauthorized` 重置会话（在 `/login` 上不执行页面跳转）。
- `@web/app/authStore`（`apps/web/src/app/authStore.ts`）：提供 `userInfo`、`systemSettings`、`login`、`setUserInfo`。本模块只消费接口，不修改 store 实现。
- `@teacher-desk/ui`：`Button`、`Input`、`Card`、`Badge`、`Alert`、`FormField`、`toast`。未私改共享 UI 包；需要补充的视觉元素（密码框前缀图标、显隐按钮、页头）均在 feature 内部用 Tailwind + `lucide-react` 组合。
- `@teacher-desk/i18n` 与 `react-i18next`：`useTranslation('auth')` 读取本域 `auth` namespace，跨域复用 `t('common:username')`、`t('common:password')`、`t('common:oldPassword')`、`t('common:newPassword')`、`t('common:confirmPassword')`、`t('common:changePassword')` 以及 `t('layout:role')`、`t('layout:roleAdmin')` 等已存在的公共 key；未修改 `common.json`、`layout.json` 或 i18n 聚合代码。
- `lucide-react` 图标：`Eye`、`EyeOff`、`Info`、`Lock`、`User`。
- 后端跨域协作：
  - 依赖 `settings` 模块的 `GET /api/settings/public`（模型 `SystemSetting`）与 `main.py` 的 `/api/bing-background`。
  - 修改资料同步 `teachers` 表同名记录；审计日志写入 `logs` 模块的 `operation_logs` 表（日志查询见 [操作日志模块文档](../logs/README.md)）。

## 8. 测试与验收

测试文件与覆盖点：

- `apps/web/src/features/auth/api.test.ts`（7 个用例）：`getCurrentUser` 调 GET `/auth/me` 并返回解包数据；`updateProfile` 分别对资料 payload 与密码 payload 发送原样键的 PUT `/auth/profile`；`getPublicSettings` 调 GET `/settings/public`；`getBingBackground` 调 GET `/bing-background`；400 Axios-like rejection 原样透传不吞错；`getErrorDetail` 只返回非空字符串 `response.data.detail`，对无 `response` 的 `Error('Network Error')` / `Error('timeout of 10000ms exceeded')`、数组或纯空白 `detail` 及无效结构均返回 `null`。
- `apps/web/src/features/auth/LoginPage.test.tsx`（9 个用例）：① 加载公共设置与 Bing 背景并渲染系统名、Logo、简介与版权；② Bing 请求失败且 `use_bing_background=true` 时回退内置默认 Bing 壁纸 URL；③ `use_bing_background=false` 时不用 Bing 背景而使用自定义 `login_background`；④ 用户名/密码必填校验拦截提交且不调用登录；⑤ 真实 `authStore.login` 集成：提交 OAuth2 表单（`FormData`）、请求 `/auth/me` 等完成会话水合并跳转 `/`；⑥ 登录 pending 期间按钮进入 loading 禁用状态；⑦ 无 response 的网络错误（`Error('Network Error')`）时显示内联 `loginFailed` Alert，文本不含 `Network Error` 或 `timeout of` 原文、组件不额外调用 `toast.error`、不跳转且不留 token；⑧ 凭据被拒时显示内联错误 Alert（`role="alert"`）且不额外弹 `toast.error`、不跳转离开登录页；⑨ 登录过程中 `/auth/me` 失败时停留在 `/login` 并清理会话（不留半登录 token）。
- `apps/web/src/features/auth/ProfilePage.test.tsx`（7 个用例）：① 挂载拉取 `/auth/me`、同步 `setUserInfo` 并渲染含角色徽章的基本信息；② 保存姓名/电话经 PUT `/auth/profile` 提交并同步 `setUserInfo`；③ `real_name` 必填校验拦截保存；④ 修改密码缺旧密码时拦截且不发 PUT；⑤ 新密码最少 6 位与确认密码一致性校验；⑥ 提交精确 `{ old_password, new_password }` payload、成功后清空密码字段并显示成功 toast；⑦ 旧密码错误（400）时不双弹 toast 且不清空已输入内容。
- `apps/web/src/features/auth/locales.test.ts`（4 个用例，覆盖本任务全部 4 个命名空间 `auth`/`users`/`page_access`/`logs`）：① zh-CN 与 en-US key 排序后集合完全相等且各 >10 个，key 不含 `.`、不以 `_zero|_one|_two|_few|_many|_other` 复数后缀结尾，值为非空字符串；② en-US 不含汉字（`[\u4e00-\u9fff]`）、zh/en 均不含 `$t(`、不存在把 key 名直接当翻译值的未翻译占位（白名单短词除外）；③ 每条 zh/en 消息均能被 `IntlMessageFormat`（`ignoreTag: true`）成功解析，且经 `@formatjs/icu-messageformat-parser` AST 生成的 `arg/type/optionKeys/tag` 签名完全一致（涵盖 `plural` 的 category option keys、`select` 分支与 tag 递归子节点）；④ 用 AST 自动收集全部参数并填充 dummy 值，在 `count=1` 与 `count=2` 下格式化所有消息均不抛错、输出非空，且带参数消息不原样返回未渲染模板。

验收命令（在仓库根目录 `D:\DD-CLASS-main` 执行）：

```bash
# 1. 本任务四个 feature 的 Vitest（严格串行单线程）
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/auth apps/web/src/features/users apps/web/src/features/page_access apps/web/src/features/logs

# 2. auth 目录 i18n AST 硬编码检查
node scripts/i18n_check.mjs --scope apps/web/src/features/auth

# 3. 根 TypeScript 类型检查
npx tsc -p tsconfig.json --noEmit

# 4. 只读 dry-run 提取检查（验证无缺失 key；绝不运行非 dry-run 提取）
node scripts/i18n_extract.mjs --dry-run --scope apps/web/src/features/auth --scope apps/web/src/features/users --scope apps/web/src/features/page_access --scope apps/web/src/features/logs
```

实测结果：
- 首轮交付时：Vitest 12 个测试文件 67 个用例全部通过、根 `tsc --noEmit` exit 0、4 个 feature `i18n_check` 均 exit 0、`--dry-run` 0 added / 0 updated。
- 审查后 Minor 清理轮复核实测：Vitest（12 个测试文件显式路径 + 严格单线程 flags）12 文件全部通过、共 **70** 个用例通过（`auth` 27、`users` 19、`page_access` 12、`logs` 12），`stderr` 为 **0 字节**、无 `act(...)` 警告；4 个 feature 目录 `i18n_check` 均 exit 0（0 violations；`auth` 3、`users` 5、`page_access` 4、`logs` 5 个源文件）；`--dry-run` 输出 `added zh-CN=0, en-US=0; updated 0 file(s)`；根 `npx tsc -p tsconfig.json --noEmit` 对本模块 4 个 feature 文件 **0 错误**（当时全仓仅并行 `settings` 切片的 `SettingsPage.test.tsx` 有 4 个 `TS2339` 缺 key 瞬时错误，与本模块无关，详见 `task-6-report.md` 的 Review Follow-up）。

## 9. 常见修改指南

- 新增/修改登录页或资料页文案：
  - 只改 `packages/i18n/src/locales/zh-CN/auth.json` 与 `packages/i18n/src/locales/en-US/auth.json`，两边 key 必须同步新增/删除；扁平 key，不要嵌套对象；插值用 ICU `{name}` 形式，不要写 `t('a') + t('b')` 拼接。
  - 通用按钮（取消、确认、复制等）优先复用 `common` 已有 key，角色文案复用 `layout` 的 `ROLE_LABEL_KEYS`，不要复制进 `auth.json`。
- 调整登录背景策略或默认壁纸：修改 `LoginPage.tsx` 中 `useBing`/`activeBackgroundUrl` 计算，或 `api.ts` 的 `DEFAULT_BING_BACKGROUND_URL`；修改后同步更新 `LoginPage.test.tsx` 的背景优先级用例。
- 调整密码强度规则（如最小长度 8 位）：前端改 `ProfilePage.tsx` 中 `passwordTooShort` 判断条件及对应 locale 文案，并同步确认后端 `app/modules/auth/router.py` 的最小长度校验一致（后端不在本切片所有权内，需由后端负责人同步）。
- 新增本模块 HTTP 接口：只在 `apps/web/src/features/auth/api.ts` 中添加函数，路径写 `/auth/...` 或 `/settings/...`（不带 `/api`），组件通过 `import { ... } from './api'` 调用；错误提示默认交给全局拦截器，不在组件 catch 里重复 `toast.error`。
- 新增登录后跳转目标（例如支持 `?redirect=`）：需先确认产品口径变更，并同时检查 `apps/web/src/app/guards.ts`（已登录访问 `/login` 的跳转）与 `LoginPage.tsx` 的 `navigate` 目标，使用白名单防开放重定向，补充对应测试。

## 10. 已知边界

- 不支持 `?redirect=` 回跳：与旧版一致，登录成功固定跳转 `/`；已登录用户访问 `/login` 由 `guards.ts` 重定向到 `/`。
- 公开接口失败的 toast 行为变化：`LoginPage` 的 `/settings/public` 与 `/bing-background` 现统一走 `apiClient`（旧版页面使用独立 axios 实例只在控制台记录错误）。当这两个公开接口出现网络超时/5xx 时，`apiClient` 的全局 `onError` 会弹一次错误 toast（页面本身仍回退默认设置/内置 Bing 壁纸）；后端 Bing 抓取失败若正常返回 HTTP 200 `{"url": ""}`，则不会触发 toast，而是回退自定义背景或主题渐变。
- 后端 `update_profile` 只同步 `teachers` 表中**第一条** `teacher_name == 原 real_name` 的同名记录（`db.query(Teacher).filter(...).first()`）；若存在同名多条任课教师档案，非首条不会被联动改名（后端逻辑，前端不感知）。此外 `real_name` 改为纯空白会被后端 `400 姓名不能为空` 拒绝。
- 修改资料时 `phone` 传空字符串会把电话更新为空字符串（显示回“未填写”），与旧版传值一致；`phone` 未填格式校验（仅 `maxLength=20`），不做手机号正则限制。
- 密码输入框显隐：登录页提供显隐切换按钮；个人中心三个密码框为 `<Input type="password">`（共享 `Input` 无内置 `show-password` 属性，本切片未在资料页额外加显隐按钮）。
- 改密成功后不强制重新登录，旧 token 在 JWT 过期前仍可用；若产品要求改密即吊销会话，需要后端 token 版本/黑名单机制配合，不在纯前端范围内。
- 登录页无 `clearable` 一键清空小叉图标（共享 `Input` 不支持该属性，可键盘全选删除）；登录页默认账号提示 `默认账号：admin / admin123` 仅作为静态提示展示，不会自动填入表单，与旧版一致。
