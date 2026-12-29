# 页面访问管理模块（page_access）

## 1. 职责与边界

`page_access` 领域负责“页面访问配置”管理页（`/page-access`）：以角色为列、页面为行，集中配置 `admin`（管理员）、`class_teacher`（班主任）、`teacher`（任课教师）三种角色在侧边栏中可见（且不被路由守卫重定向）的页面路径集合。

核心职责：

- 展示全部受控页面的名称（i18n 标签）、路径、类型（菜单页面/功能页面）与是否仅管理员可见。
- 按角色勾选/取消可见性；对防锁死保护项（`/dashboard`、`/profile` 全角色，`/page-access` 的 `admin`）强制勾选并禁用取消。
- 对 `adminOnly` 页面的非管理员列不渲染开关，而是显示“仅管理员可访问”的禁止图标与提示；保存批量配置时跳过这些非管理员组合。
- 保存成功后刷新本地提示，并立即重新拉取当前登录用户的页面访问配置（`useAuthStore` 的 `fetchPageAccess`），使侧边栏菜单与路由守卫在同一页面会话内即时生效。

职责边界：

- 本模块只负责“配置管理界面”的读取与提交；配置的消费（侧边栏过滤、路由重定向判定）在 `apps/web/src/app/`（壳层与守卫），不在本 feature 内实现。
- 页面注册表（`PAGE_REGISTRY`）、角色标签 key（`ROLE_LABEL_KEYS`）与保护路径常量（`NON_HIDEABLE_PATHS`、`ADMIN_ALWAYS_ACCESSIBLE_PATHS`、`ADMIN_REQUIRED_PATHS`）全部从 `@web/app/navigation` 只读导入，本 feature 不复制一份容易漂移的硬编码路径表。
- 控制的是“菜单可见性与前端路由可达性”，不是后端数据接口权限；后端各业务接口自身的角色权限（如 `/api/users` 仅 admin）仍然独立生效。
- 所有 HTTP 请求集中在 `apps/web/src/features/page_access/api.ts` 经 `@web/app/apiClient` 发出；不修改 `apps/web/src/app/**`、`packages/ui/**` 或 `packages/shared/**`。

## 2. 入口与角色

| 入口 | 文件与导出 | 允许角色 | 权限与守卫口径 |
|---|---|---|---|
| `/page-access` | `apps/web/src/features/page_access/PageAccessPage.tsx`，`export default function PageAccessPage()` | 管理员 `admin` | `/page-access` 在 `ADMIN_REQUIRED_PATHS`（6 个管理员专属路径之一）中，路由守卫 `routeAccessDecision` 对非 admin 重定向到 `/dashboard`；后端 `GET /api/page-access` 与 `PUT /api/page-access` 非 admin 返回 `403`。同时 `/page-access` 在 `ADMIN_ALWAYS_ACCESSIBLE_PATHS` 中，管理员本人不会被 `hidden_pages` 重定向锁死在配置页之外 |

组件内角色差异：

- `isAdmin = useAuthStore((s) => s.isAdmin)` 为 `true` 时页头渲染“保存配置”主按钮；非 admin 时不渲染保存按钮（“重置”按钮仍可见，点击后重新从服务端加载配置）。
- `handleSave` 内部同样有 `if (!isAdmin || saving) return` 守卫。
- 非 admin 若绕过壳层直接挂载页面，`GET /api/page-access` 会返回 `403`（`仅管理员可管理页面访问配置`），全局拦截器 toast 一次，表格按默认全部可见的行回退展示（与旧版读取失败回退口径一致）。

## 3. 代码地图

前端（全部位于 `apps/web/src/features/page_access/`）：

| 文件 | 作用 |
|---|---|
| `apps/web/src/features/page_access/PageAccessPage.tsx` | 页面组件（默认导出 `PageAccessPage`）：加载与重置 `loadConfigs`、21 行 × 角色列的 `Table` 渲染、`Checkbox` 勾选/禁用/锁图标、`Ban` 仅管理员图标、保存 `handleSave`（成功后 `toast.success` + `fetchPageAccess`）、失败内联 `Alert` |
| `apps/web/src/features/page_access/model.ts` | 纯函数模型层：`APP_ROLES`、`isProtectedCheckbox(path, role)`、`buildPageAccessRows(configs)`、`toggleRowVisibility(rows, path, role, visible)`、`buildBatchConfigs(rows)`，以及内部 `EXTRA_PROTECTED_PAGE_META` / `ALL_PAGE_META` |
| `apps/web/src/features/page_access/api.ts` | HTTP 封装：`getPageAccessConfigs()`（GET `/page-access`）、`batchUpdatePageAccess(payload)`（PUT `/page-access`） |
| `apps/web/src/features/page_access/types.ts` | 类型定义：`AppRole`、`PageAccessItem`、`PageAccessConfigItem`、`PageAccessBatchUpdate`、`PageAccessRow` |
| `apps/web/src/features/page_access/model.test.ts` | 纯模型层单测（保护项强制可见、21 行构建、adminOnly 合并、切换不可改保护项、批量 payload 跳过规则） |
| `apps/web/src/features/page_access/api.test.ts` | `api.ts` URL、方法、payload 与返回值解包单测 |
| `apps/web/src/features/page_access/PageAccessPage.test.tsx` | 页面组件测试（21 行与保护 checkbox 禁用、保存 payload 形状与 `fetchPageAccess` 刷新、重置重新加载、保存失败内联 Alert 不双 toast） |

语言资源：

- `packages/i18n/src/locales/zh-CN/page_access.json`（14 个 key）
- `packages/i18n/src/locales/en-US/page_access.json`（14 个 key）

后端文件（只读参考，未修改）：

| 路径 | 作用 |
|---|---|
| `app/modules/page_access/router.py` | `APIRouter(prefix="/api/page-access", tags=["页面访问配置"])`：`get_my_page_access`、`get_all_page_access`、`batch_update_page_access`；常量 `VALID_ROLES = {"admin", "class_teacher", "teacher"}` |
| `app/modules/page_access/schemas.py` | `PageAccessItem`、`PageAccessBatchUpdate`、`PageAccessResponse`、`MyPageAccessResponse` |
| `app/modules/page_access/models.py` | `PageAccessConfig` ORM 模型（表 `page_access_configs`，唯一约束 `uq_page_access_role_path`） |

应用壳层共享文件（只读消费，严禁在本任务修改）：

- `apps/web/src/app/navigation.ts`：`PAGE_REGISTRY`（19 项 `PageMeta { path, title, inMenu, adminOnly, titleKey }`）、`NON_HIDEABLE_PATHS = ['/dashboard', '/profile']`、`ADMIN_ALWAYS_ACCESSIBLE_PATHS = ['/page-access']`、`ADMIN_REQUIRED_PATHS`（6 项）、`ROLE_LABEL_KEYS`。
- `apps/web/src/app/authStore.ts`：`useAuthStore` 的 `isAdmin`、`hiddenPages`、`pageAccessLoaded`、`fetchPageAccess()`（请求 `GET /page-access/my` 并更新 store/localStorage 的 `hidden_pages`；内部捕获异常、永不 reject）。
- `apps/web/src/app/guards.ts`：`routeAccessDecision` 消费 `hiddenPages`、`ADMIN_REQUIRED_PATHS` 并对 `/dashboard` 与 admin 的 `/page-access` 做硬编码放行。
- `apps/web/src/app/apiClient.ts`：`apiClient` 实例（`baseURL='/api'`、全局错误 toast 一次）。

## 4. API 表

以下路径已逐一核对 `app/modules/page_access/router.py` 的 `@router` 装饰器与 `APIRouter(prefix="/api/page-access")`，包含 `/api` 前缀。前端 `api.ts` 调用 `apiClient` 时路径写 `/page-access`（由 `baseURL` 补 `/api`）。

| 方法 | 完整路径 | 权限要求 | 请求体 / 参数 | 成功响应（HTTP 200） | 主要错误码与 detail | 前端调用位置 |
|---|---|---|---|---|---|---|
| GET | `/api/page-access/my` | 已登录活跃用户（Bearer） | 无 | `MyPageAccessResponse`：`{ role: string, hidden_pages: string[] }`（仅返回该角色 `is_visible == False` 的路径列表） | `401`（未登录或 token 失效） | 不在页面 `api.ts` 重复封装，由共享 `useAuthStore.getState().fetchPageAccess()`（及 `login()`）内部调用 |
| GET | `/api/page-access` | 仅管理员（非 admin `403`） | 无 | `PageAccessResponse[]`：`[{ id, role, page_path, is_visible, updated_at }]`，按 `(role, page_path)` 排序 | `403` `仅管理员可管理页面访问配置` | `page_access/api.ts` `getPageAccessConfigs()`（挂载与点“重置”时调用） |
| PUT | `/api/page-access` | 仅管理员（非 admin `403`） | JSON `PageAccessBatchUpdate`：`{ configs: Array<{ role: string, page_path: string, is_visible: boolean }> }` | `PageAccessResponse[]`（更新后全量配置列表） | `400` `无效角色: ...`（role 不在 `VALID_ROLES`）/ `无效页面路径: ...`（`page_path` 为空或不以 `/` 开头）；`403` `仅管理员可管理页面访问配置`；`500` `保存失败: ...`（数据库异常回滚） | `page_access/api.ts` `batchUpdatePageAccess({ configs })`（`handleSave` 调用） |

后端接口行为口径：

- `GET /api/page-access/my` 只返回 `is_visible=False` 的记录路径；数据库没有配置记录的页面视为默认可见（不进入 `hidden_pages`）。
- `PUT /api/page-access` 是**幂等 upsert**：对每个 `configs` 项按 `(role, page_path)` 查已有记录，存在则更新 `is_visible`，不存在则插入；最后统一 `db.commit()`，返回全表排序后的列表。它不会删除前端本次未提交的旧配置行（但由于前端对非保护项总是全量下发，正常 UI 保存会覆盖所有适用组合）。

## 5. 数据模型与口径

### 5.1 数据库表与 Schema

- 表名 `page_access_configs`（`app/modules/page_access/models.py` `PageAccessConfig`）：
  - `id: int` 主键、自增索引；
  - `role: str` 非空（后端 router 层校验属于 `admin`/`class_teacher`/`teacher`；DB 列本身未加 CHECK 约束）；
  - `page_path: str` 非空（如 `'/scores'`、`'/dashboard'`）；
  - `is_visible: bool` 非空，默认 `True`；
  - `updated_at: datetime` 服务端默认 `now()`，`onupdate=func.now()`；
  - 表级唯一约束：`UniqueConstraint('role', 'page_path', name='uq_page_access_role_path')`，保证同一角色下同一页面路径最多一条配置。
- 响应类型 `PageAccessConfigItem`（前端 `types.ts`）比提交项 `PageAccessItem` 多 `id: number` 与 `updated_at: string`；提交体 `PageAccessBatchUpdate.configs` 的每个元素**只含** `{ role, page_path, is_visible }` 三个键（测试已断言 `Object.keys(item).sort()` 严格等于 `['is_visible', 'page_path', 'role']`）。

### 5.2 行集来源与 21 行口径

- `model.ts` 的 `ALL_PAGE_META` = `PAGE_REGISTRY` 的 19 项（`path`、`titleKey`、`inMenu`、`adminOnly` 原样映射） + `EXTRA_PROTECTED_PAGE_META` 的 2 项：
  - `/page-access`：`titleKey: 'layout:menuPageAccess'`，`inMenu: false`（显示为“功能页面”），`adminOnly: true`（因 `ADMIN_REQUIRED_PATHS.includes('/page-access')` 为 true）；
  - `/profile`：`titleKey: 'layout:profile'`，`inMenu: false`（显示为“功能页面”），`adminOnly: false`。
- 因此表格固定 21 行（与 21 个受保护教师端路由路径一一对应），其中 `adminOnly === true` 共 6 行：`/classes`、`/users`、`/semesters`、`/logs`、`/settings`、`/page-access`。
- `PAGE_REGISTRY` 中 `inMenu: false` 的页面（如 `/conduct-details`、`/points-display`）标记为“功能页面”（`Badge variant="secondary"`），其余标记为“菜单页面”（`Badge variant="default"`）；注意 `/page-access` 本身不在 `PAGE_REGISTRY` 里（它是后补的元数据），因此类型列为“功能页面”，这是按 `inMenu` 字段客观计算的口径。
- 默认合并规则（`buildPageAccessRows(configs)`）：
  - 先用 `Map<'${role}|${page_path}', boolean>` 索引后端配置；
  - 每行初始 `admin/class_teacher/teacher` 均为 `true`；若 map 中存在对应 key 则取后端 `Boolean(is_visible)`，不存在保持默认 `true`；
  - 最后对满足 `isProtectedCheckbox(path, role)` 的格子强制写回 `visible = true`（即便数据库被直接改坏存了 `false`，UI 也显示勾选）。

### 5.3 防锁死保护与提交过滤规则

- `isProtectedCheckbox(path, role)` 判定（组合自壳层常量）：
  - `NON_HIDEABLE_PATHS.includes(path)`（即 `/dashboard` 或 `/profile`）→ **所有 3 个角色**均保护：checkbox 强制 `checked=true`、`disabled=true`，且 `toggleRowVisibility` 和 `buildBatchConfigs` 都会强制输出/保持 `is_visible: true`。
  - `role === 'admin' && ADMIN_ALWAYS_ACCESSIBLE_PATHS.includes(path)`（即 `/page-access` 的管理员列）→ 同样强制 `true` 且 `disabled=true`。
- 非管理员 `adminOnly` 单元格：
  - UI 不渲染 `Checkbox`，渲染 `Ban` 图标 + `title={t('adminOnlyTooltip')}` + `<span className="sr-only">` 屏幕阅读器文案。
  - `toggleRowVisibility` 对这些格子直接返回原 row（不可改）。
  - `buildBatchConfigs` 用 `if (row.adminOnly && role !== 'admin') continue` 跳过，**不向后端发送**非管理员角色的 `adminOnly` 配置（与旧版保存口径一致，避免无意义配置项堆积）。
- 保存批量数组长度：21 行中 6 行是 `adminOnly`，非 `adminOnly` 行是 15 行。因此全量保存时 `configs` 共 `21（admin 全量） + 15（class_teacher） + 15（teacher） = 51` 个元素；其中 7 个受保护组合（`/dashboard` 3 个角色、`/profile` 3 个角色、`/page-access` 的 `admin`）恒为 `is_visible: true`。

### 5.4 与路由守卫和侧边栏的生效关系

- 保存成功后调用 `useAuthStore.getState().fetchPageAccess()` 尝试重新请求 `GET /api/page-access/my`：成功时更新 `authStore.hiddenPages`、持久化 localStorage `hidden_pages` 并设 `pageAccessLoaded=true`（其 `finally` 保证即使失败也会设 `pageAccessLoaded=true`；内部 `catch` 保留旧 `hiddenPages`，永不向调用方 reject）：
  - 侧边栏菜单根据 `hiddenPages` 隐藏对应路径（壳层组件订阅 store）；
  - 路由守卫 `routeAccessDecision` 在 `pathname !== '/dashboard' && pageAccessLoaded && hiddenPages.includes(pathname) && !(isAdmin && pathname === '/page-access')` 时重定向到 `/dashboard`。

## 6. 前端交互/状态流

### 6.1 加载与重置（`loadConfigs`）

- 初始 state：`rows = []`、`loading = true`、`saving = false`、`saveError = false`。
- `loadConfigs`（`useCallback`，挂载 `useEffect` 执行一次）：
  1. `setLoading(true)`；`rows` 初始为空，因此在数据返回前页面显示 `LoadingState`（不会先渲染一版未合并服务端配置的表格导致用户误点保存）。
  2. `try` 请求 `getPageAccessConfigs()`，非数组返回按 `[]` 处理；`catch` 静默回退 `configs = []`（全局拦截器已 toast 一次，不重复 `toast.error`）。
  3. `finally` 中（检查 `mountedRef.current` 防止卸载后 setState）统一 `setRows(buildPageAccessRows(configs))` 并 `setLoading(false)`。
- 点击“重置”按钮（`handleReset`）：若 `saving` 中则忽略；否则清除 `saveError` 并重新执行 `loadConfigs()`，把用户在本地未保存的勾选改动丢弃、恢复为服务端最新配置。注意“重置”只是重新加载配置，**不会立即向服务端写入**。

### 6.2 勾选交互（`handleToggle`）

- 每个可编辑单元格渲染受控 `Checkbox`：`checked={Boolean(row[role])}`、`disabled={protectedCell}`、`onChange` 读取 `event.target.checked` 调 `handleToggle(row.path, role, checked)`。
- `Checkbox` 的 `aria-label` 使用 ICU 消息 `t('checkboxLabel', { page: t(row.titleKey), role: t(ROLE_LABEL_KEYS[role]) })`（中文形如“任课教师可见：成绩管理”，英文形如“Visible to teacher: Score Management”），保证 3 个角色列下每一行复选框都有唯一且可访问的名称。
- `protectedCell` 为 true 时：checkbox 外层包裹 `div` 带 `title={t('protectedTooltip')}`，右侧追加一个 `Lock` 小图标（`aria-hidden`）提示防锁死锁定状态。
- 状态更新统一走纯函数 `setRows((prev) => toggleRowVisibility(prev, path, role, visible))`，返回新数组（不可变更新），保护格与 `adminOnly` 非 admin 格在纯函数层也被强制拦截，不依赖 UI `disabled` 单点防护。

### 6.3 保存流程（`handleSave`）

1. 前置守卫：`!isAdmin || saving` 直接返回；否则 `setSaving(true)`、`setSaveError(false)`。
2. 调用 `await batchUpdatePageAccess({ configs: buildBatchConfigs(rows) })`；保存按钮传 `loading={saving}`，自动禁用防重复提交并显示 spinner；同时“重置”按钮在 `saving || loading` 时也禁用。
3. 成功分支（且组件仍挂载）：
   - `toast.success(t('saveSuccessMessage'))`（“页面访问配置已保存”）；
   - `await useAuthStore.getState().fetchPageAccess()` 刷新当前用户隐藏页面集合，让侧边栏与路由守卫立即使用新配置。
   - 注意：`fetchPageAccess()`（`apps/web/src/app/authStore.ts`）内部自行 `try/catch/finally`——`try` 成功才更新 `hiddenPages` 与 localStorage，`catch` 保留现有 `hiddenPages` 且不向外抛错，`finally` 设置 `pageAccessLoaded=true`，因此它**永不 reject**。当 `PUT` 成功而随后的 `GET /page-access/my` 失败时，不会进入外层 `catch`：页面**仍显示 `toast.success(saveSuccessMessage)`、不触发 `saveError`（不显示内联 `saveFailed`）**，仅由全局拦截器对失败的 `/page-access/my` toast 一次错误原因；本地 `hiddenPages` 暂时保留旧值（详见第 10 节）。
4. 失败分支（`PUT` 非 2xx，如 400 无效路径或 403）：全局拦截器已弹一次 `detail` toast，页面内同时显示内联 `<Alert variant="error">{t('saveFailed')}</Alert>`（组件不调用 `toast.error`、不调用 `toast.success`，也不调用 `fetchPageAccess`）。
5. `finally`：若仍挂载则 `setSaving(false)`，恢复保存与重置按钮可点。

## 7. 跨模块依赖

- `@web/app/navigation`（`apps/web/src/app/navigation.ts`）：强依赖冻结导出的 `PAGE_REGISTRY`、`NON_HIDEABLE_PATHS`、`ADMIN_ALWAYS_ACCESSIBLE_PATHS`、`ADMIN_REQUIRED_PATHS`、`ROLE_LABEL_KEYS`。本模块的 21 行元数据与保护规则直接派生自这些常量，保证与路由表、守卫配置单一事实源一致。渲染标题时一律用 `t(row.titleKey)`（值为 `'layout:...'` 完整命名空间 key），绝不渲染 `PAGE_REGISTRY` 里的中文 `title` 字段。
- `@web/app/authStore` 与 `@web/app/guards.ts`（只读消费）：保存后通过 `fetchPageAccess` 更新壳层状态；守卫按 `hiddenPages` 做访问重定向。页面权限配置不直接修改后端用户表或角色表。
- `@web/app/apiClient`：`api.ts` 使用 `apiClient.get`/`apiClient.put`；返回值已是解包后的数据（数组或对象），无 `res.data` 二次解包。
- `@teacher-desk/ui`：`PageHeader`、`Card`、`Table`/`THead`/`TBody`/`TR`/`TH`/`TD`、`Checkbox`、`Badge`、`Button`、`Alert`、`LoadingState`、`toast`。全部使用现有共享组件 props（`Checkbox` 用原生 `checked`/`disabled`/`onChange`/`aria-label`），未给共享包增加任何新属性或文件。
- `lucide-react`：`Ban`（`adminOnly` 非 admin 列禁止图标）、`Lock`（保护格小锁图标）。
- `react-i18next`：`useTranslation('page_access')`，跨 namespace 通过 `t('common:reset')`、`t('common:type')`、`t('common:yes')`、`t('common:no')` 以及 `t('layout:...')` 读取公共文案（这些 key 均已确认在现有 `common.json`、`layout.json` 中存在，本切片未修改公共 JSON）。
- 后端跨模块关系：权限配置的生效结果会影响用户能否通过前端路由进入 `users`、`logs`、`settings`、`classes` 等页面，但不改变这些页面对应后端 API 的独立角色鉴权。

## 8. 测试与验收

测试文件与覆盖场景：

- `apps/web/src/features/page_access/model.test.ts`（5 个用例）：① `buildPageAccessRows` 构建覆盖 `PAGE_REGISTRY` 外加 `/profile` 与 `/page-access` 的行集（21 行）；② 按 `role + page_path` 合并后端配置、未出现的组合默认 `true` 可见；③ 保护判定覆盖 `/dashboard` 与 `/profile` 的全角色以及 `/page-access` 的 `admin`（`isProtectedCheckbox`）；④ 即便旧配置里保护项为 `false` 也强制构建为可见 `true`，且 `toggleRowVisibility` 忽略对保护项的取消勾选；⑤ `toggleRowVisibility` 更新普通非 admin 页面可见性，`buildBatchConfigs` 跳过 `adminOnly` 非 admin 单元格且每项只含 `{ role, page_path, is_visible }`。
- `apps/web/src/features/page_access/api.test.ts`（3 个用例）：`getPageAccessConfigs` 调用 `apiClient.get('/page-access')` 并返回解包数组；`batchUpdatePageAccess` 调用 `apiClient.put('/page-access', payload)` 透传精确 `{ configs }` 并返回响应；非 2xx 错误原样 reject 交由上层处理。
- `apps/web/src/features/page_access/PageAccessPage.test.tsx`（4 个用例）：
  1. 加载合并服务端配置后渲染表格：`/dashboard`、`/profile`、`/page-access` 的相应保护 checkbox `disabled` 且 checked；`/users` 对非 admin 不渲染 checkbox；`/scores` 对 `teacher` 反映服务端 `is_visible: false`（未勾选且可点击），点击后变为勾选。
  2. 点击保存发送 `PUT /page-access`，body 为 `{ configs: [...] }` 且每项恰好 `{ role, page_path, is_visible }` 三个键；包含 `{ role: 'teacher', page_path: '/scores', is_visible: false }`；不包含非 admin 的 `/users` 配置；包含 `{ role: 'teacher', page_path: '/profile', is_visible: true }` 和 `{ role: 'admin', page_path: '/dashboard', is_visible: true }`；保存后调用 `fetchPageAccess` 并弹 `toast.success(saveSuccessMessage)`。
  3. 本地把 `/scores` 的 `teacher` 勾选改亮后点击“重置”，重新请求 `/page-access` 并恢复服务端保存的未勾选状态（测试在 `waitFor` 外预计算可访问名称，避免 `ensureI18nInitialized` 改 `<html lang>` 触发 `MutationObserver` 循环）。
  4. `PUT` reject（400 detail）时显示内联 `saveFailed` Alert，`toast.error` 未被组件额外调用、`toast.success` 未调用、`fetchPageAccess` 未调用，保存按钮恢复可点击。
- locale parity：`apps/web/src/features/auth/locales.test.ts` 对 `page_access` 命名空间验证 zh/en 14 个 key 完全一致、`checkboxLabel` 的 `{page}`/`{role}` ICU 参数集合一致、en-US 无汉字、无遗留占位拼接。

验收命令（仓库根目录执行）：

```bash
# 1. 本任务四个 feature 的 Vitest（精确 flags）
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/auth apps/web/src/features/users apps/web/src/features/page_access apps/web/src/features/logs

# 2. page_access 目录 i18n AST 检查
node scripts/i18n_check.mjs --scope apps/web/src/features/page_access

# 3. 根 TypeScript 类型检查
npx tsc -p tsconfig.json --noEmit
```

实测结果：首轮交付时 `page_access` 3 个测试文件 12 个用例全部通过、合并 4 个 feature 12 文件 67 用例全绿、根 `tsc --noEmit` exit 0。审查后 Minor 清理轮（本轮仅修正文档表述，代码与用例数不变）复核实测：`page_access` 3 个测试文件 12 个用例全部通过；合并 4 个 feature 12 文件 70 用例全绿、`stderr` 为 0 字节；`node scripts/i18n_check.mjs --scope apps/web/src/features/page_access` 输出 `Checked 4 source files: OK (0 violations)`、exit 0；根 `npx tsc -p tsconfig.json --noEmit` 对本模块文件 0 错误（当时全仓仅并行 `settings` 切片的 `SettingsPage.test.tsx` 有 4 个 `TS2339` 瞬时错误，与本模块无关）。

## 9. 常见修改指南

- 新增一个可配置页面：
  1. 在应用壳层 `PAGE_REGISTRY`（归应用负责人维护）或本模块 `model.ts` 的 `EXTRA_PROTECTED_PAGE_META` 中补充 `{ path, titleKey, inMenu, adminOnly }`（若属于正式菜单/受保护路由，优先更新壳层 `navigation.ts` 并确保 `router.tsx`、`PROTECTED_ROUTE_PATHS` 同步，壳层文件不在本切片所有权内）；
  2. 确保 `titleKey` 指向 `layout.json` 已有的翻译 key（`t(row.titleKey)` 依赖 `:` 命名空间分隔符解析）；
  3. 检查 `model.test.ts` 中的行数断言（当前默认基于 21 行口径）并同步更新 README 中的行数与 `configs` 条数说明。
- 修改防锁死保护范围：优先在壳层 `navigation.ts` 调整 `NON_HIDEABLE_PATHS` 或 `ADMIN_ALWAYS_ACCESSIBLE_PATHS`（需应用负责人审批，因为壳层与守卫共用这些常量）；`model.ts` 的 `isProtectedCheckbox` 会自动继承。若新增保护常量，需同步更新 `model.test.ts` 与页面测试的 disabled 断言。
- 新增角色类型：属于后端模型与权限体系变更，需要后端 `VALID_ROLES`、`users` 角色校验、`app/core/permissions.py` 以及壳层 `ROLE_LABEL_KEYS` 一起扩展；本模块 `APP_ROLES`（`['admin', 'class_teacher', 'teacher']`）也需要同步扩展并改表格列定义与测试。
- 调整保存提示或表格列文案：只改 `page_access.json`（zh-CN 与 en-US 同步 key）或 `PageAccessPage.tsx` 的 `t(...)` 引用；`Checkbox` 的可访问名 `aria-label` 必须继续包含页面名与角色名参数（`checkboxLabel`），否则表格内大量同名 checkbox 会让键盘/读屏用户与测试无法区分。
- 修改保存后联动逻辑：若壳层未来提供 queryClient 缓存失效机制替代 `fetchPageAccess()`，只改 `PageAccessPage.tsx` 的 `handleSave` 成功分支并更新 `PageAccessPage.test.tsx` 对 `fetchPageAccessSpy` 的断言；不要直接改 `authStore.ts`。

## 10. 已知边界

- 后端不强制防锁死保护项（重要安全/数据边界）：`PUT /api/page-access` 只校验 `role ∈ VALID_ROLES` 和 `page_path` 以 `/` 开头，**不拒绝**把 `/dashboard`、`/profile` 写成 `is_visible=False`。
  - 对 `/dashboard` 和 `admin` 的 `/page-access`，前端路由守卫 `guards.ts` 有硬编码豁免（`pathname !== '/dashboard'`、`!(isAdmin && pathname === '/page-access')`），即使数据库被写入 `false` 也不会锁死跳转。
  - 对 `/profile`，保护完全依赖本页面的 `Checkbox disabled` 与 `buildBatchConfigs` 强制写 `true`；若管理员绕过 UI 直接用 API 工具提交 `/profile` 为 `false`，`guards.ts` 并未对 `/profile` 特判豁免，对应角色直接访问 `/profile` 会被重定向到 `/dashboard`（管理员仍可进入 `/page-access` 改回，不会全局锁死，但存在体验缺口）。
- `PUT` 成功但 `fetchPageAccess()` 内部请求失败的复合边界（按 `authStore.ts` 现有契约如实说明）：`fetchPageAccess` 内部 `catch` 吞掉异常、保留旧 `hiddenPages`，并在 `finally` 设 `pageAccessLoaded=true`，永不 reject。因此若 `PUT` 已落库成功而随后的 `GET /page-access/my` 网络失败，页面会显示保存成功 `toast.success`、不显示内联 `saveFailed`；同时全局拦截器会针对 `/page-access/my` 的失败弹出一次错误 toast（用户会同时看到一条成功 toast 和一条接口失败 toast）。此时服务端配置其实已保存成功，但当前会话的 `hiddenPages` 仍是旧值，侧边栏/守卫暂未应用最新配置；点击“重置”（重新拉取管理端配置）或刷新页面（重新执行 `/page-access/my`）即可核对并同步到真实生效状态。
- 非管理员“重置”按钮：非 admin 时页头仍显示重置按钮（用于重新拉取），但因为非 admin 调用 `GET /api/page-access` 会被后端 `403` 拒绝，非 admin 实际加载到的是回退默认全可见行。由于路由守卫本就不允许非 admin 进入该页，此按钮对非 admin 无实际业务意义，仅保留旧版页头结构。
- 配置只控制前端可见性，不等于后端鉴权：隐藏某角色的菜单/页面只影响该角色在前端访问对应 URL 的跳转与侧边栏展示；有权限风险的后端接口必须像 `users`/`logs` 一样在服务端做 `is_admin` 校验（后端目前已这样做），不能依赖 `page_access_configs` 防止接口越权。
- 无未保存变更离开提示与搜索框：21 行固定长度一页展示，勾选后需手动点“保存配置”生效，点“重置”或离开页面会丢弃未保存勾选，没有 dirty 标记拦截确认（与旧版一致）。后端无配置的页面组合默认全部可见（`true`），首次保存会把全部 51 个适用组合显式写入 `page_access_configs` 表。
