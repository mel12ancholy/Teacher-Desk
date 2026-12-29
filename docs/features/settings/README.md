# 系统设置（settings）领域文档

## 1. 职责与边界

本领域负责教师端「系统设置」页面，管理 6 个公开系统配置项：

- `system_name`（系统名称）
- `system_intro`（系统简介）
- `system_logo`（系统 Logo 图片地址或 base64 Data URL）
- `use_bing_background`（Bing 每日一图开关，前端 boolean、传输与存储为 `'true'`/`'false'` 字符串）
- `login_background`（自定义登录背景图地址或 base64 Data URL）
- `copyright`（版权信息）

核心职责：

1. 管理员加载全部设置行（`/api/settings/all`）并映射为表单状态；支持批量保存到 `/api/settings/batch-update`。
2. Logo / 背景图支持直接填 URL，也支持通过上传弹窗输入 URL 或选择本地图片文件，用 `FileReader.readAsDataURL` 读取为 base64 Data URL（保留原版的纯字符串落库方式，不走 multipart 文件上传），并提供类型/大小校验、预览、清除、重置。
3. **按后端实际写入结果（`res.updated`）分级处理保存响应**：只有 `updated` 解析出的合法 key 去重后数量等于 6（6/6 全部写入）时才 `toast.success(settingsSaved)`，并通过 `await useAuthStore.getState().fetchSystemSettings()` 立即同步全局 `systemSettings`、`localStorage['system_settings']` 与 `document.title`，侧边栏（`Layout.tsx` 订阅 store）Logo 与系统名立即更新，登录页下次加载（挂载时读 store 快照并拉 `/settings/public`）生效；部分写入（`0 < count < 6`）与 0 写入（或 `updated` 非数组/缺失/全为未知 key 的畸形响应）均**不弹成功 toast**，显示对应内联 `<Alert variant="warning">`，未写入字段保留用户输入。
4. Bing 壁纸开关与 `/api/bing-background` 预览联动：开启时获取 Bing 每日一图 URL 作为预览背景并禁用自定义背景输入，支持手动刷新 Bing 预览；关闭时恢复自定义背景输入与预览。
5. 非管理员防御式拦截：不渲染任何编辑/保存控件，也**完全不发起** `/api/settings/all` 或 `/api/bing-background` 请求。

**明确不负责**：

- 登录页本身的渲染与登录请求（归 `auth` 领域，见 `apps/web/src/features/auth/LoginPage.tsx`）；本领域只负责把设置写库并刷新共享 store/localStorage/title。
- 图片文件上传到对象存储或服务端文件系统：后端没有 multipart 上传接口，图片内容以 Data URL 字符串形式存入 `SystemSetting.setting_value` 列。
- 数据库设置行种子与 upsert 的服务端实现（已由后端/控制方完成：`app/modules/settings/service.py` 的 `DEFAULT_SYSTEM_SETTINGS` 6 个默认键、`seed_default_settings` 只补缺不覆盖、`upsert_system_settings` get-or-create；`app/bootstrap.py` `init_database` 与 `app/main.py` 启动流程均幂等执行种子；本任务不修改任何后端文件）。本页面只调用批量更新接口并对返回的 `updated` 做前端防御。
- 页面访问权限配置（`/page-access`，归 `page_access` 领域）与后端代码修改。

## 2. 入口与角色

| 项目 | 说明 |
|---|---|
| 页面路由 | `/settings`（懒加载注册见 `apps/web/src/app/router.tsx`：`../features/settings/SettingsPage.tsx`） |
| 页面导出 | `apps/web/src/features/settings/SettingsPage.tsx` 默认导出 `export default function SettingsPage()` |
| 路由级权限 | `'/settings'` 位于 `apps/web/src/app/navigation.ts` 的 `ADMIN_REQUIRED_PATHS` 中，`apps/web/src/app/guards.ts` 的 `routeAccessDecision` 会将非管理员重定向至 `/dashboard`；另受 `pageAccess.hiddenPages` 约束 |
| 管理员（`isAdmin === true`） | 加载并编辑全部 6 个字段，执行保存、重置、Logo/背景上传弹窗与本地文件读取、清除 Logo/背景、Bing 开关与 Bing 预览刷新 |
| 非管理员 | 正常导航下被路由守卫重定向；若组件被单独挂载（例如测试或直接渲染），所有 hooks 仍按固定顺序执行完后进入 `if (!isAdmin)` 分支，只渲染 `PageHeader` 与 `<Alert variant="info">{t('common:noPermission')}</Alert>`，无任何输入框、开关、保存/重置按钮，且两个数据拉取 effect 均因 `!isAdmin` 提前 return（`GET /settings/all` 调用次数严格为 0） |
| 公开读取接口的匿名访问 | `/api/settings/public` 后端允许未登录访问，供登录页初始化展示；该能力由 `authStore` / 登录页使用，本设置页不直接调用它（保存后通过 `fetchSystemSettings()` 间接触发） |

## 3. 代码地图

本领域源码、测试与文案文件：

| 路径 | 职责 |
|---|---|
| `apps/web/src/features/settings/SettingsPage.tsx` | 默认导出页面组件：权限分支、6 字段表单、Bing 预览与刷新、批量保存与 store 同步、重置、上传弹窗与 base64 读取、登录页预览卡片 |
| `apps/web/src/features/settings/api.ts` | `getAllSettings`、`getPublicSettings`、`getBingBackground`、`batchUpdateSettings`、`extractErrorDetail` 及 `SystemSettingRow`、`PublicSystemSettings`、`BatchUpdateSettingsResponse` 类型 |
| `apps/web/src/features/settings/validation.ts` | `MAX_IMAGE_SIZE_BYTES`（2 MiB）、`SettingsFormValues`、`DEFAULT_SETTINGS_FORM`、`validateImageFile`、`readFileAsDataUrl`、`parseUseBingSetting`、`settingsRowsToForm`、`toBatchSettingsPayload` |
| `apps/web/src/features/settings/SettingsPage.test.tsx` | 页面 Testing Library 测试（15 例） |
| `apps/web/src/features/settings/api.test.ts` | `apiClient` 请求路径/body/解包结果断言（3 例） |
| `apps/web/src/features/settings/validation.test.ts` | 图片校验、base64 读取、开关字符串序列化与表单映射测试（5 例） |
| `packages/i18n/src/locales/zh-CN/settings.json` | 简体中文文案（44 个扁平 key） |
| `packages/i18n/src/locales/en-US/settings.json` | 英文文案（44 个扁平 key） |

关联只读文件（本任务不修改）：

- 后端：`app/modules/settings/router.py`、`app/modules/settings/service.py`（`DEFAULT_SYSTEM_SETTINGS`、`serialize_setting_value`、`seed_default_settings`、`upsert_system_settings`）、`app/modules/settings/schemas.py`、`app/modules/settings/models.py`、`app/bootstrap.py`（`init_database` 中执行 `seed_default_settings`）、`app/main.py`（启动种子与 `/api/bing-background` 路由定义处）。
- 状态与界面消费方：`apps/web/src/app/authStore.ts`（`fetchSystemSettings`、`AUTH_STORAGE_KEYS.systemSettings = 'system_settings'`）、`apps/web/src/app/Layout.tsx`（侧边栏订阅 `systemSettings` 渲染系统名与 Logo）、`apps/web/src/features/auth/LoginPage.tsx`（挂载时读 store 快照并拉 `/settings/public`，公开设置与 Bing 背景消费口径）。
- 前端基础：`apps/web/src/app/apiClient.ts`、`apps/web/src/app/router.tsx`、`apps/web/src/app/guards.ts`、`apps/web/src/app/navigation.ts`、`packages/i18n/src/locales/zh-CN/common.json`、`packages/i18n/src/locales/en-US/common.json`、`tests/frontend/setup.tsx`。
- 跨领域 parity 测试：`apps/web/src/features/subjects/localeParity.test.ts`。

## 4. API 表

路径均含 `/api` 前缀并与后端装饰器核对（`app/modules/settings/router.py` 前缀为 `/api/settings`，`app/main.py` 定义 `/api/bing-background`）；前端 `api.ts` 调 `apiClient` 时省略 `/api`。

| 完整路径 | 方法 | 权限 | 参数 / 请求体 | 成功响应（已解包） | 典型错误与说明 |
|---|---|---|---|---|---|
| `/api/settings/public` | GET | **公开（无需登录）** | 无 | `SystemSettingsResponse`：`{ system_name, login_background, system_logo, system_intro, copyright, use_bing_background }` | 后端 `settings_dict.get(key, default)`：**仅当键不存在于 `settings_dict` 时取默认值**（默认分别为 `'DD-CLASS 班级管理系统'`、`'一个现代化的班级管理系统'`、`''`、`''`、`'© 2024 DD-CLASS'`、`'true'`）；**键存在但值为空串 `''` 时返回 `''`**（DB 为 NULL 时 `.get` 也返回 `None` 而非默认值），前端表单映射与保存回填因此对空串/非字符串做非空回退。`use_bing_background` 按 `.lower() == 'true'` 解析为 boolean（`'1'` 为 false）。本页自身不直接调用，由 `authStore.fetchSystemSettings()` 间接请求 |
| `/api/settings/all` | GET | 仅管理员（`is_admin` 检查） | 无 | `SystemSettingResponse[]`（数组，不是 `{ settings: ... }`）：每项 `{ id, setting_key, setting_value, description, created_at, updated_at }`，按 `id` 升序 | 非管理员 403 `只有管理员可以访问`。只返回 DB 中已存在的行；正常启动/初始化后 6 个默认 key 已由种子补齐 |
| `/api/settings/{setting_key}` | PUT | 仅管理员 | path `setting_key`；body `{ setting_value: string }` | `{ message: '设置更新成功', setting_key, value }` | 非管理员 403 `只有管理员可以修改设置`；**不存在仍返回 404 `设置项不存在`**（单项 PUT 保持非 upsert 行为）。本页不使用单项更新，统一走批量更新 |
| `/api/settings/batch-update` | POST | 仅管理员 | body 为字典 `{ [key: string]: string }`；本页固定提交恰好 6 个 key：`system_name, system_intro, system_logo, login_background, copyright`（string）及 `use_bing_background`（`'true'` 或 `'false'`） | `{ message: '成功更新 N 个设置项', updated: string[] }`（`updated` 为实际写入的 key 列表） | 非管理员 403（`只有管理员可以修改设置`）。**后端已改为 upsert**：调用 `upsert_system_settings(db, settings)`（get-or-create，存在则更新、不存在则插入）后 `db.commit()`，正常全部写入时 `updated` 含全部提交 key。前端仍按 `res.updated` 防御部分写入或畸形响应，绝不默认 6 |
| `/api/bing-background` | GET | **公开（无 `get_current_active_user` 依赖）** | 无 | `{ url: string }`（成功时 `https://www.bing.com` + 当日图片路径；后端请求 Bing 超时/异常时返回 `{ url: '' }` 而非 500） | 本页在 `isAdmin && form.use_bing_background` 时请求；返回空 `url` 时预览回退到 `login_background` |

补充：`authStore.fetchSystemSettings()`（`apps/web/src/app/authStore.ts`）内部通过 `apiClient.get<SystemSettings>('/settings/public')` 拉取公开配置，成功后执行：
- `set({ systemSettings: res })` 更新 Zustand store；
- `localStorage.setItem('system_settings', JSON.stringify(res))` 写入本地缓存；
- 当 `res.system_name` 为非空字符串时设置 `document.title = res.system_name`；
- 若该请求失败则内部 catch 吞错（保留缓存与旧 store，`apiClient` 拦截器已负责一次 toast）。

## 5. 数据模型与口径

- **`SystemSetting` 表结构**（`app/modules/settings/models.py`）：`id`、`setting_key`（唯一键）、`setting_value`（`Column(String, nullable=True)`）、`description`、`created_at`、`updated_at`。所有值包括布尔开关在数据库中都按字符串存（后端 `serialize_setting_value` 把 boolean 序列化为 `'true'/'false'`）。
- **表单模型 `SettingsFormValues`**（`apps/web/src/features/settings/validation.ts`）：
  - `system_name: string`、`system_intro: string`、`system_logo: string`、`login_background: string`、`copyright: string`
  - `use_bing_background: boolean`（仅前端内存态为 boolean）。
- **默认值 `DEFAULT_SETTINGS_FORM`**（与后端 `/settings/public` 默认值逐项一致）：
  - `system_name: 'DD-CLASS 班级管理系统'`
  - `system_intro: '一个现代化的班级管理系统'`
  - `copyright: '© 2024 DD-CLASS'`
  - `use_bing_background: true`
  - `system_logo: ''`、`login_background: ''`
- **行数组 → 表单映射 `settingsRowsToForm(rows)`**：
  - 将 `rows` 按 `setting_key` 收入 Map。
  - `system_name`、`system_intro`：缺失、非字符串或 trim 后为空串时回退到 `DEFAULT_SETTINGS_FORM` 对应默认值（保证系统名/简介不出现空白；注意后端 `/settings/public` 用的是 `settings_dict.get(key, default)` 而非 `or` 缺省——键存在为空串 `''` 时后端原样返回 `''`，因此前端的非空回退是在前端表单层完成的）。
  - `logo`、`login_background`：字符串原样保留（**允许为空串 `''`**，不清空用户设置的「无 Logo / 无自定义背景」状态）；非字符串（如 DB 存了 NULL）回退 `''`。
  - `copyright`：缺失或空串回退默认版权；`parseUseBingSetting` 兼容 boolean、`'true'/'TRUE'/'1'`（→ `true`）、`'false'/'0'`（→ `false`），无法识别时回退默认 `true`（前端表单映射比后端 `/settings/public` 的 `.lower() == 'true'` 更宽容，可兼容历史库中已被存成 `'1'` 的行；经本页保存后统一写为 `'true'/'false'`，两端即一致）。
- **表单 → 批量 payload `toBatchSettingsPayload(form)`**：
  - 固定输出恰好上述 6 个 key（`Record<string, string>`），不夹带其他临时字段。
  - **`use_bing_background` 必须序列化为 `'true'` 或 `'false'` 字符串**，原因：后端 `batch_update_settings` 的入参注解是 `dict`（值类型注解不做 `str` 强转校验，服务端 `upsert_system_settings` 内的 `serialize_setting_value` 会将 bool 转为 `'true'/'false'`，其他非字符串值按原样赋给 `String` 列；若历史后端直接收 JSON boolean 写入 VARCHAR 列会落为 `'1'`/`'0'`），而 `/settings/public` 用 `.lower() == 'true'` 判断，`'1'` 会被误判为 `false`（Bing 开关永远关不掉或开不了）。序列化为 `'true'/'false'` 后两端完全闭环。
- **图片 URL 与 base64 Data URL 口径**：
  - `system_logo` 和 `login_background` 存的就是一个字符串：既可以是 `https://...` 外链 URL，也可以是 `data:image/png;base64,...` 形式的 Data URL（浏览器 `<img src>` 与 CSS `background-image: url(...)` 都能直接渲染）。
  - 前端额外增加上传前校验 `validateImageFile(file, maxBytes = MAX_IMAGE_SIZE_BYTES)`：`file.type`（转小写）必须以 `image/` 开头（否则返回 `{ ok: false, reason: 'type' }`），且 `file.size <= maxBytes`（默认 `2 * 1024 * 1024` = 2 MiB，等于边界值允许；超出返回 `{ ok: false, reason: 'size' }`）。
  - `readFileAsDataUrl(file)` 用 Promise 包装 `FileReader`：`onload` 且结果为 string 时 resolve Data URL，`onerror` 或非 string 结果 reject。
  - base64 会膨胀约 4/3 体积，2 MiB 原图约对应 2.7 MB 字符串；后端列定义为 `Column(String, nullable=True)`（未指定长度），在 SQLite（VARCHAR affinity 不强制长度）和 PostgreSQL（无长度 `VARCHAR`）下容量充裕；但在 **MySQL** 中 SQLAlchemy 无长度 `String` 映射为 **`VARCHAR(255)`**（MySQL 非 TEXT 类型默认长度 255），大 base64 Data URL 会有超长写入失败风险。为保持 ORM 基线一致本任务不修改后端列类型；建议用户优先使用外链 URL 或控制图片体积，超长存储需求留待后续数据库迁移（改 `Text`）评估（见第 10 节已知边界）。
- **登录背景与 Bing 优先级口径**：与登录页 `apps/web/src/features/auth/LoginPage.tsx` 完全一致：
  - 有效预览背景 = `form.use_bing_background && bingUrl ? bingUrl : form.login_background`；
  - 即只有「Bing 开关开启 **且** 成功拿到非空 Bing URL」时才用 Bing 图；Bing 开关关闭、或开关开启但 `/api/bing-background` 返回空 URL/失败时，回退到 `login_background`（若也为空则无 `backgroundImage`，只显示容器底色）。

## 6. 前端交互与状态流

### 6.1 加载与权限流

- 所有 `useState`、`useEffect` 都声明在 `if (!isAdmin)` return 之前，保证组件在角色切换时 hooks 调用顺序恒定。
- 设置加载 effect 依赖 `[isAdmin, t]`：仅 `isAdmin` 为 true 时执行；`cancelled` 防卸载后更新；`async` IIFE 内 `try/catch/finally` 同微任务批处理 `setForm`/`setOriginalForm`/`setLoading(false)`。成功用 `settingsRowsToForm(rows)` 同时初始化 `form` 和 `originalForm`（重置快照）；失败 `setPageError(extractErrorDetail(err, t('loadSettingsFailed')))`。
- Bing 拉取 effect 依赖 `[isAdmin, form.use_bing_background, bingRefreshNonce]`：仅 `isAdmin && form.use_bing_background` 时调 `getBingBackground()`，成功取 `res.url` 写入 `bingUrl`，失败置 `''`（不额外弹页面错误，因为预览会自动回退到自定义背景）。非管理员永不触发。

### 6.2 表单编辑、保存与重置

- 6 个字段控件：
  - `system_name`：`Input`；`system_intro`：`Textarea`（`rows=3`）；`copyright`：`Input`。
  - `system_logo`：URL `Input` + `上传` 按钮（`aria-label` 为 `uploadLogoLabel`）+ 有值时显示 `清除 Logo` 按钮（点击直接把 `system_logo` 设为 `''`，不立即请求后端，随下次保存生效）+ Logo 缩略图（有值时显示）。
  - Bing 每日一图：`Switch`（`aria-label` 为 `bingDailyImage`）+ 旁边的启用/禁用状态文字（`enableLabel`/`disableLabel`）+ `bingTip` 说明；开启时显示 `刷新 Bing 预览` 按钮（递增 `bingRefreshNonce` 触发重新拉取 `/bing-background`）。
  - `login_background`：URL `Input` 和 `上传` 按钮在 `use_bing_background` 为 true 时 `disabled`；`hint` 在 Bing 开启时显示 `bingOverrideTip`（单处渲染避免重复文本），关闭时显示 `backgroundTip`；自定义背景 `<img>` 仅在 `login_background` 非空且未启用 Bing 时渲染；非空且未启用 Bing 时也显示 `清除背景` 按钮。
- **保存（`handleSave`）**：
  1. **前置 `system_name` 非空校验**：若 `form.system_name.trim() === ''`，设置 `systemNameError = t('systemNameRequired')`（`FormField error` 渲染 `<p role="alert">` 内联错误）并立即 return——**不发 POST**、不弹成功 toast；用户在输入框改为非空白内容时自动清除该错误。校验通过后清空 `systemNameError`、`pageError`、`partialNotice`，`setSaving(true)`。
  2. `await batchUpdateSettings(toBatchSettingsPayload(form))`（POST `/settings/batch-update`）。
  3. **防御解析 `res.updated`**：仅当 `Array.isArray(res?.updated)` 为 true 时，过滤出 `typeof k === 'string'` 且属于 6 个合法 key 的元素并 `Set` **去重**，得到 `updatedKeys`；非数组（字符串、`null`、`undefined`、类数组对象等）一律视为 `[]`，**绝不默认 6 项**。`updatedCount = updatedKeys.length`（注意 `['unknown_key_only']` 去重过滤后也是 0）。
  4. **按需刷新全局状态**：`updatedCount > 0` 时执行 `await useAuthStore.getState().fetchSystemSettings()` 刷新 store / `localStorage['system_settings']` / `document.title`（`updatedCount === 0` 时服务端无写入，不调用刷新，保留当前全局标题）。
  5. **只回填已写入 key（`form` 与 `originalForm` 分别处理）**：读取 `refreshed = useAuthStore.getState().systemSettings`，遍历 6 个 key，**仅对 `updatedKeys` 中的 key** 用 `pickRefreshedValue`（来自 `refreshed` 的合法值，无效/空白回退当前 `form[key]`）同时更新 `nextForm[key]` 和 `nextOriginal[key]`；**不在 `updatedKeys` 中的 key**：`nextForm[key]` 保持用户当前输入（供重试），`nextOriginal[key]` 保持旧 `originalForm[key]`（保持保存前已生效基线）。6/6 全部写入时 `nextForm` 与 `nextOriginal` 相同（均等于 `refreshed` 有效合并值）。
  6. **按 `updatedCount` 提示（三档互斥，页面上同一时刻最多一个警告 Alert）**：
     - `updatedCount === 6`：清空 `partialNotice`，`toast.success(t('settingsSaved'))`（唯一弹全量成功 toast 的分支；全局标题与侧边栏 Logo 已通过 `fetchSystemSettings()` 立即同步，登录页下次加载生效）；
     - `updatedCount === 0`：设置 `<Alert variant="warning">` 文案 `saveFailedKeepInput`（zh：`0 项设置被服务器保存，您的输入已保留在表单中，请重试或联系管理员`），**不弹成功 toast**；
     - `0 < updatedCount < 6`：设置 `<Alert variant="warning">` 文案 `savePartialNotice`（带 ICU `{count}`、`{total}` 参数，如 `已写入 5/6 项`），说明未保存项保留输入，**不弹成功 toast**。
     - 所有提示均**不再引导用户去数据库表手动补键**（旧的部分保存提示文案键已随 DB 补行指引一并从两个 `settings.json` 中删除）。
  7. **重置语义（`handleReset`）**：`setForm({ ...originalForm })` 并清空 `pageError`、`partialNotice`、`systemNameError`，不发请求。因此 0 写入后点「重置」会回到保存前已生效基线（放弃未保存输入）；部分写入后点「重置」，已写入 key 保持刚生效的新值、未写入 key 回到旧基线；而在点「重置」之前，表单里未写入项一直保留用户输入可直接重试。
  8. **异常分支**：POST 非 2xx 或抛错时仅 `setPageError(extractErrorDetail(err, t('saveSettingsFailed')))` 页级内联展示，**不**调用 `fetchSystemSettings()`、不更新 `originalForm`、不弹成功 toast，也不重复 `toast.error`（拦截器已弹过一次后端 `detail`）。`finally` 重置 `saving`。

### 6.3 上传弹窗与本地文件读取

- 弹窗开关由 `uploadTarget: 'system_logo' | 'login_background' | null` 驱动（非 null 即打开）。
- `openUpload(target)`：把当前 `form[target]` 预填进临时状态 `uploadUrl`，清空 `uploadError`。因此取消后重新打开**不会保留**上次未确认的临时输入或 Data URL。
- 弹窗内部（`Dialog` 不传 `onSubmit`，footer 两个按钮均为 `type="button"`，避免与文件选择交互产生意外表单提交）：
  - `图片URL` `Input`：绑定 `uploadUrl`，手动编辑时清空 `uploadError`。
  - `或上传文件` `FileUpload`：`accept="image/*"`、`buttonText` 为本领域 `chooseImageFile`（内部 `<input type="file">` 以该文案为 accessible name）、`hint` 为 `fileUploadHint`（说明图片类型与 2 MB 上限）。`FileUpload` 每次选择后会清空内部 input value，因此同一文件可连续重选。
  - 选择文件后 `handleFileSelect`：先 `validateImageFile`——非图片 `image/*` 或超过 2 MiB 时在弹窗内 `<Alert variant="error">`（`role="alert"`）显示 `imageTypeInvalid` 或 `imageSizeExceeded`（含 `{sizeMb}`，用 `formatNumber` 最多保留两位小数），**不修改 `uploadUrl`**；通过校验则 `await readFileAsDataUrl(file)` 把 base64 Data URL 写入临时 `uploadUrl`（用户可在 URL 框里看到/覆盖它），读取失败显示 `imageReadFailed`。
  - 点击 `取消`（或关闭弹窗）：`closeUpload` 将 `uploadTarget = null`、`uploadUrl = ''`、`uploadError = null`，主表单 `form` 完全不变。
  - 点击 `确认`（`handleConfirmUpload`）：若 `uploadUrl.trim()` 为空则 `toast.warning(t('imageUrlOrFileRequired'))`（纯前端校验警告）并保持弹窗打开；否则把值写入 `form[uploadTarget]`（**只更新本地表单，仍需点「保存设置」才落库**），关闭弹窗并 `toast.success(t('imageAdded'))`。

### 6.4 登录页面预览卡

- 实时反映当前未保存的 `form` 编辑状态（改系统名/简介/版权/Logo 立即在预览中可见）。
- 容器 `data-testid="login-preview"`，`style.backgroundImage` 在 `previewBackground` 非空时为 `url(...)`。
- 内部卡片依次包含：Logo `<img>`（`form.system_logo` 非空时）、系统名 `<h2>`、简介 `<p>`、禁用的用户名/密码预览 `Input`（`tabIndex={-1}`）、禁用的登录预览 `Button`（`previewLoginButton`），底部显示 `copyright` 页脚。

## 7. 跨模块依赖

| 依赖项 | 路径 / 标识 | 关系与约束 |
|---|---|---|
| HTTP client | `apps/web/src/app/apiClient.ts`（`@web/app/apiClient`） | `apiClient.get/post` 已解包 `response.data`（因此 `getAllSettings` 拿到的是数组而非 `res.data`，不再使用裸 axios 实例）；非 2xx 的字符串 `detail` 由拦截器统一 `toast.error` 一次，页面只内联展示 `detail` |
| 认证与全局公开设置 store | `apps/web/src/app/authStore.ts`（`@web/app/authStore`） | 页面订阅 `isAdmin`；有设置写入时调用 `useAuthStore.getState().fetchSystemSettings()`（**只调用公开方法，不修改 `authStore.ts` 文件本身**）。`fetchSystemSettings` 维护 `state.systemSettings`、`localStorage['system_settings']` 和 `document.title`；登录流程 `login` 内部也会调用它 |
| 侧边栏与登录页消费方 | `apps/web/src/app/Layout.tsx`、`apps/web/src/features/auth/LoginPage.tsx`（只读参考） | 侧边栏 `Layout.tsx` 订阅 `useAuthStore((s) => s.systemSettings)` 的 `system_name` 与 `system_logo`：6/6 保存刷新 store 后**立即**更新。登录页 `LoginPage.tsx` 在挂载时用 `systemSettings` 初始化本地 state 并在 `useEffect` 中调用 `getPublicSettings()`（`/settings/public`）刷新本地 state 与标题，因此登录页**下次加载/进入**时拿到最新持久化设置，背景优先级 `use_bing_background && bingUrl ? bingUrl : login_background` 与本页预览一致 |
| UI 组件库 | `packages/ui`（`@teacher-desk/ui`） | `PageHeader, Card, FormField, Input, Textarea, Switch, Button, Alert, Dialog, FileUpload, toast`；`Switch` 为 Radix 按钮（`role="switch"`），`FileUpload` 的隐藏 file input 以 `buttonText` 作为 `aria-label` |
| 国际化 | `react-i18next`、`@teacher-desk/i18n`、`packages/i18n/src/locales/zh-CN/settings.json`、`packages/i18n/src/locales/en-US/settings.json` | `useTranslation('settings')` + `t('common:...')`（`common:upload`、`common:reset`、`common:cancel`、`common:confirm`、`common:noPermission`、`common:username`、`common:password` 等）；`useFormatters().formatNumber` 格式化超限时文件大小 `{sizeMb}` |
| 路由与守卫 | `apps/web/src/app/router.tsx`、`apps/web/src/app/guards.ts`、`apps/web/src/app/navigation.ts` | `/settings` 懒加载本页默认导出并做管理员守卫；本任务不修改这些文件 |

## 8. 测试与验收

本领域包含 3 个测试文件共 23 个测试用例（另有 `apps/web/src/features/subjects/localeParity.test.ts` 5 例覆盖其 JSON parity 与死 key 检查）：

| 测试文件 | 用例数 | 覆盖重点 |
|---|---|---|
| `apps/web/src/features/settings/SettingsPage.test.tsx` | 15 | admin 加载 6 字段映射与预览；非管理员显示无权限 Alert 且 `get` 零调用、无任何输入/开关/保存/重置控件；6/6 正常批量保存发恰好 6 字段且 `use_bing_background: 'false'` 字符串，真实 `fetchSystemSettings` 先 POST 后 GET `/settings/public` 并断言 `systemSettings`、`localStorage['system_settings']`、`document.title` 更新及成功 toast；保存抛错只内联展示 detail、不请求 `/settings/public`、不弹成功 toast；0 写入（`updated: []`）显示 `saveFailedKeepInput` 警告无成功 toast、6 项输入与 Logo 预览保留且 `document.title` 不变、点重置回到保存前基线；5/6 部分写入（缺 `copyright`）显示含 `5/6` 的部分警告无成功 toast、已写 `system_name` 更新、未写 `copyright` 保留用户输入、重置后已写项保持新值未写项回旧基线；`updated` 为非数组（字符串/`undefined`/`null`/`{length:6}`）或只含未知 key 时均按 0 写入处理；`system_name` 纯空格时内联 `systemNameRequired` 拦截不发 POST 且改正后错误消失；重置恢复 `originalForm`；上传弹窗预填 URL、取消重开不保留临时值、确认写回表单并提示 `imageAdded`、清除 Logo 清空；空 URL 确认触发 `toast.warning` 且弹窗保持；真实 PNG FileReader base64 解码后确认写入表单；非图片 MIME 与超过 2 MiB 文件在弹窗内 `role="alert"` 报错且不写 `imageUrl`；Bing 开关禁用自定义背景控件并隐藏其 `<img>`、预览背景随 `/bing-background` 与手动刷新更新；`en-US` smoke |
| `apps/web/src/features/settings/api.test.ts` | 3 | `getAllSettings`、`getPublicSettings`、`getBingBackground` 的 URL 与解包返回值；`batchUpdateSettings` POST body；`extractErrorDetail` 提取字符串 `detail` 与 fallback（如普通 `Error('network down')` 返回 fallback 而非 `error.message`） |
| `apps/web/src/features/settings/validation.test.ts` | 5 | `validateImageFile`（`image/*` 前缀、等于 maxBytes 边界通过、超出返回 `size`）；`readFileAsDataUrl` base64 往返一致；`toBatchSettingsPayload` 输出 `'true'/'false'` 且恰好 6 key；`parseUseBingSetting` 多格式解析；`settingsRowsToForm` 默认值回退与空 logo/bg 保留 |

验收命令（仓库根目录执行）：

```bash
# GREEN（三个 Task 8 目录合并运行）
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/subjects apps/web/src/features/semesters apps/web/src/features/settings

# 本领域 i18n AST 检查
node scripts/i18n_check.mjs --scope apps/web/src/features/settings

# 根类型检查（输出保存 .cache/task8-tsc.txt）
npx tsc -p tsconfig.json --noEmit
```

最近实测（Review Fix Round 1 后）：合并 Vitest `11 passed (11)` 文件 / `72 passed (72)` 用例、exit 0、`stderr` 0、零 `act(...)` 警告；`i18n_check --scope apps/web/src/features/settings` 检查 3 个源文件 `0 violations`、exit 0；根 `npx tsc -p tsconfig.json --noEmit` exit 0（全仓 0 error，本目录 0 error，输出存 `.cache/task8-tsc.txt`）。测试使用 `tests/frontend/setup.tsx` 的 `renderWithProviders` 与 `userEvent.setup()`，通过 `vi.spyOn(apiClient, ...)` 注入**真实 `Map` 作为唯一 DB 真源**（`Map<setting_key, setting_value>`）与可控失败：默认 POST 模拟后端真实 upsert（写 `Map` 并返回写入 key），`/settings/public` 每次严格从同一 `Map` 按后端 `settings_dict.get(key, default)` 与 `.lower() === 'true'` 规则派生；部分/畸形响应通过 `customBatch` 只把 `writtenKeys` 写进 `Map` 并返回指定的 `updated`，从而真实验证部分写入后的刷新、保留输入与重置基线语义。

## 9. 常见修改指南

1. **新增第 7 个公开设置项**：需要同时改动：
   - 后端 `/settings/public` 的 `SystemSettingsResponse`（`app/modules/settings/schemas.py`）、`app/modules/settings/service.py` 的 `DEFAULT_SYSTEM_SETTINGS` 种子默认值（这部分归后端/控制方，本任务不改后端）；
   - `api.ts` 的 `PublicSystemSettings`、`validation.ts` 的 `SettingsFormValues` / `DEFAULT_SETTINGS_FORM` / `settingsRowsToForm` / `toBatchSettingsPayload`；
   - `SettingsPage.tsx` 的表单控件、`VALID_SETTING_KEYS`（`totalCount` 与 `VALID_SETTING_KEY_SET` 均由它派生）与 `pickRefreshedValue`；
   - 两个 `settings.json` 文案、`api.test.ts`、`validation.test.ts`、`SettingsPage.test.tsx` 与 `localeParity.test.ts`。
   只改前端而不在后端加公开响应字段与默认值，会导致 `fetchSystemSettings` 回填拿不到该字段，或 `updated` 计数口径不一致。
2. **调整图片大小上限或类型范围**：改 `MAX_IMAGE_SIZE_BYTES`（`validation.ts`），同步修改 `zh-CN/settings.json` 与 `en-US/settings.json` 中 `fileUploadHint` / `imageSizeExceeded` 里的容量说明文字（当前写明了 `2 MB`）以及 `validation.test.ts`、`SettingsPage.test.tsx` 中基于 `MAX_IMAGE_SIZE_BYTES` 的断言；若调大上限，需同时评估 `Column(String)` 在 MySQL 上映射 `VARCHAR(255)` 的列宽风险（见第 10 节）。
3. **为什么不用 multipart 上传 / 不要改回传 boolean**：后端没有文件上传存储端点；保留 `FileReader.readAsDataURL` + 字符串落库是契约要求。`use_bing_background` 在 `toBatchSettingsPayload` 中必须保持 `'true'/'false'` 字符串，切勿「简化」为直接传 `form.use_bing_background` boolean。
4. **修改保存后的全局同步逻辑**：统一通过 `useAuthStore.getState().fetchSystemSettings()` 触发（或 `useAuthStore` hook 订阅方法），**禁止**在本页面手动 `localStorage.setItem('system_settings', ...)` 或手动改 `document.title` 造成多处真源不一致（`authStore` 内部校验 `system_name` 非空才改标题）。
5. **维护按 `updated` 回填与提示逻辑**：`SettingsPage.tsx` 用 `VALID_SETTING_KEYS` 派生合法 key 集合与总数 `totalCount`，不要硬编码魔法数字 `6` 或改回 `res.updated.length` 直接计数（重复 key、未知 key 或非数组都会算错）。后端已是 upsert + 种子，正常响应 `updated` 为全部 6 个提交 key（警告自然不触发）；前端保留防御只为应对部分写入或畸形响应——**0 写入与部分写入都不要弹 `settingsSaved` 成功 toast，也不要把未写入字段的 `originalForm` 基线覆盖成未落库的输入**（否则用户点重置会丢失回到真实已生效基线的能力）。
6. **新增 UI 文案与弹窗细节**：全部走 `t(...)`，双语 key 同步；上传弹窗保持 `type="button"` footer（不套表单 submit）以避免点文件按钮或回车时误触确认；表单 label 依赖 `FormField` 单个子元素 cloneElement 注入 `id`，不要在 `FormField` 与 `Input` 之间多套一层无 forwardRef 的包装组件。

## 10. 已知边界

1. **后端 upsert + 种子已根治空库缺行，前端仍防御 `updated`**：后端 `app/modules/settings/service.py` 定义 `DEFAULT_SYSTEM_SETTINGS`（6 键）、`seed_default_settings`（只补缺不覆盖）与 `upsert_system_settings`（get-or-create，返回写入 key 列表）；`POST /settings/batch-update` 调用 `upsert_system_settings`，`app/main.py` 启动钩子与 `app/bootstrap.py` 的 `init_database`（无论 `seed_defaults` 为 True 还是 False）都会幂等执行种子；`PUT /settings/{key}` 仍保持不存在返回 404。因此正常环境下 `updated` 恒为全部 6 个写入 key。前端不再展示旧的「部分未写入请去数据库表补键」指引（旧提示 key 已从 JSON 删除），但仍按 `res.updated` 防御：6/6 才弹成功 toast，0 写入显示 `saveFailedKeepInput`、部分写入显示 `savePartialNotice`（`{count}/{total}`），保留未写入项的用户输入且只把已写入 key 计入 `originalForm`。
2. **有写入但 `/settings/public` 刷新失败**：`authStore.fetchSystemSettings()` 内部吞错并保留旧 `systemSettings`（若 `localStorage` 有缓存则 store 仍为旧缓存值，否则为 null）。`handleSave` 在 `updatedCount === 6` 时仍会提示 `settingsSaved`（POST 本身已成功落库，`/settings/public` 失败已由拦截器弹过一次 toast），此时 `pickRefreshedValue` 回退到 `form[key]`（当前输入），故表单显示刚提交的值；侧边栏/全局标题若 `fetchSystemSettings` 未拉到新值则等下次成功拉取（如登录流程或重新进入设置页保存/加载）同步。
3. **base64 图片体积与数据库列宽限制（MySQL `VARCHAR(255)` 边界）**：`SystemSetting.setting_value` 是 `Column(String, nullable=True)`（无长度参数），前端虽限制单图 2 MiB，base64 后约 2.7 MB：在 SQLite / PostgreSQL 下容量充裕可正常存取，但在 MySQL 中无长度 `String` 映射为 `VARCHAR(255)`，2.7 MB Data URL 远超 255 字符限制会写入报错。为保持 ORM 模型基线一致本任务不改列类型；已知边界建议用户优先填外链 URL 或压缩小图，后续若需支持大图 Base64 落库应由后端负责人评估迁移到 `Text`/`LongText` 列类型。
4. **非管理员无法预览完整设置表单**：非管理员路由层直接被重定向到 `/dashboard`，页面内 `noPermission` 分支只在非标准挂载路径下出现；后端也不允许非管理员读取 `/settings/all`（含未公开键），这是有意安全设计。
5. **Bing URL 依赖外网实时抓取**：后端 `/api/bing-background` 每次调用都会实时请求 Bing 接口（超时 10 秒，失败返回 `{ url: '' }`），没有服务端缓存。Bing 开启时打开设置页会有一次外网拉取延迟；失败时预览静默回退到 `login_background`，用户可点「刷新 Bing 预览」重试。保存开关本身不请求 `/bing-background`，只把 `'true'/'false'` 写入设置表。
6. **Logo / 背景改动在点「保存设置」前仅本地生效**：上传弹窗确认、URL 输入、清除按钮都只改本地 `form`（`reset` 可撤销回 `originalForm`）；这与旧版交互一致（上传弹窗确认后 toast「图片已添加」指的是已放入表单而非已写库），用户需再点「保存设置」持久化并同步到登录页。
7. **`en-XA` 伪语言文件未随本切片生成**：遵循并行约束未运行伪语言生成脚本、未创建 `en-XA/settings.json`，留待控制方在所有切片合并后统一生成与校验。
