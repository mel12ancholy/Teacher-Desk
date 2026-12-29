# 家长端 React 应用（parent_portal）专题文档

本文件描述 Teacher Desk 家长端前端应用（npm workspace 包 @teacher-desk/parent，源码位于 apps/parent 目录）的实现：5 个页面、路由守卫与外壳布局、会话存储、HTTP 封装、原始分与统计口径、国际化与移动端交互状态流。它消费的后端接口定义、家长码生成/撤销与限流封禁规则见后端模块文档 [后端家长模块 API](../parent/README.md)。

## 1. 模块职责与边界（模块职责与不负责什么）

负责什么：

- 面向家长的移动端优先只读查询门户：绑定家长码登录、查看孩子信息与统计概览、按学期/科目/考试类型查看原始分成绩、查看班级作业与截止状态并查看详情、查看全校与班级通知（置顶/优先级标识）并查看详情。
- 在本地浏览器保存家长码会话（5 个固定 localStorage 键），配合 `ParentGuard` 做受保护页面的前端路由守卫与退出绑定清理。
- 提供完整中文（zh-CN）与英文（en-US）双语界面，并支持开发/QA 场景的 `en-XA` 伪语言选项；所有可见文案经 i18next + ICU 渲染。
- 同时支持独立运行根路径 base（/）与后端单包内嵌子路径 base（/parent/），应用内导航不写死 /parent/ 前缀。

不负责什么（边界）：

- 不负责教师、班主任、管理员账号的登录与家长码生成/重置/撤销界面：那些属于教师端 Web 应用的学生管理功能，后端接口归属 app/modules/parent/router.py 中的教职工端点（见 [后端家长模块 API](../parent/README.md)）。
- 不调用教师 JWT，也不把教师 Token 放进请求头；`apiClient` 显式配置 getToken: () => null。
- 不做成绩百分制折算、不计算优秀率/及格率/排名：后端不返回满分与排名，前端严格展示原始分与服务端统计值。
- 不提供通知已读上报或作业提交功能：家长端通知与作业均为只读浏览。
- 不在前端实现服务端限流计数或封禁计时：前端只识别 429 状态并给出本地化稍后重试提示。

## 2. 入口与角色（5 个 URL 入口、使用者/角色与入口 URL 鉴权与重定向）

使用者角色：家长/监护人（无独立账号密码，凭证为教师提供的 8 位家长码）。教师与管理员不通过本应用管理数据；若打开本应用 URL，同样只看到家长登录或已绑定会话的查询页面。

### 5 个页面 URL 入口

路由集中在 apps/parent/src/app/router.tsx 的 `AppRoutes`（同时以 `ParentRoutes` 别名导出），页面组件通过 import.meta.glob('../features/*/*Page.tsx') + `React.lazy` + `Suspense` 按需懒加载，文件与默认导出函数名受 `PARENT_ROUTE_MODULE_PATHS` 固定映射约束：

| 应用内路由路径（React Router 内部） | 独立 base / 时浏览器 URL | 内嵌 base /parent/ 时浏览器 URL | 页面组件与文件 | 是否需 `parent_code` | 是否在 `ParentLayout` 内 |
|---|---|---|---|---|---|
| /login | /login | /parent/login | `LoginPage`（apps/parent/src/features/auth/LoginPage.tsx） | 否（公开） | 否 |
| /home | /home | /parent/home | `HomePage`（apps/parent/src/features/overview/HomePage.tsx） | 是 | 是 |
| /scores | /scores | /parent/scores | `ScoresPage`（apps/parent/src/features/scores/ScoresPage.tsx） | 是 | 是 |
| /homework | /homework | /parent/homework | `HomeworkPage`（apps/parent/src/features/homework/HomeworkPage.tsx） | 是 | 是 |
| /notifications | /notifications | /parent/notifications | `NotificationsPage`（apps/parent/src/features/notifications/NotificationsPage.tsx） | 是 | 是 |

鉴权、入口与重定向规则（已核对 apps/parent/src/app/guards.ts、apps/parent/src/app/router.tsx）：

- main.tsx 在 `initI18n()` 完成后挂载 <BrowserRouter basename={import.meta.env.BASE_URL}>。`BASE_URL` 来自构建期 `VITE_APP_BASE`（apps/parent/vite.config.ts 中 base: process.env.VITE_APP_BASE || '/'）。React Router 的 `useLocation().pathname`、<Link to>、`navigate()` 参数均使用剥离 basename 后的应用内路径。
- / 与受保护路由守卫：
  - <Route path="/" element={<ParentGuard><ParentLayout /></ParentGuard>}> 包裹索引路由与子路由。索引路由为 <Navigate to="/login" replace />，因此访问 /（或内嵌模式的 /parent/）会重定向到 /login，即使本地已有 `parent_code` 也不例外（与旧版根路径重定向行为一致）。
  - `PARENT_PROTECTED_PATHS` 精确包含 /home、/scores、/homework、/notifications 四项。`ParentGuard` 调用纯函数 parentAccessDecision(location.pathname, Boolean(readParentCode()))：受保护路径且本地 `parent_code` 为空/不存在时返回 /login，渲染 <Navigate to="/login" replace />。
  - /login 路由在 `ParentLayout` 与 `ParentGuard` 之外：已绑定家长手动访问 /login 不会被强制重定向回 /home，可直接重新验证绑定。
  - 布局内通配子路由 <Route path="*" ...> 重定向到 /home，随后仍经过 `ParentGuard`：未登录访问未知子路径最终落在 /login，已登录落在 /home。
- 守卫只检查本地会话标记：`parentAccessDecision` 与旧版路由守卫一致，只看 localStorage 是否存在非空 `parent_code`，不主动向后端发校验请求。若家长码随后过期或被教师撤销，用户进入页面后由后端返回 403/404，页面内显示错误提示与重试按钮（`apiClient` 的 `onUnauthorized` 为空操作，不会因 401/403 全局强制跳登录）。
- 入口 URL：
  - 开发模式：`npm run dev:parent` 启动 Vite（apps/parent/vite.config.ts 中默认端口 `PARENT_PORT || 5174`，host `0.0.0.0`，/api 代理到后端 `BACKEND_TARGET` 或 http://127.0.0.1:${BACKEND_PORT || 8001} 且 `xfwd: true`），访问 http://localhost:5174/ → /login。
  - 后端单包模式：家长端以 VITE_APP_BASE=/parent/ 构建后放入包内静态目录，由后端在 /parent 挂载 SPA，浏览器访问 http://localhost:8001/parent/ → 重定向到 /parent/login，登录成功后前端 navigate('/home') 由 React Router 自动拼接为 /parent/home。单包细节见 [后端家长模块 API](../parent/README.md)。

## 3. 代码地图（精确到仓库相对路径与关键导出）

### 3.1 应用骨架（apps/parent/src/app/ 为 应用外壳层，本模块保持原样复用）

| 文件路径 | 关键导出 / 组件 | 职责说明 |
|---|---|---|
| `apps/parent/package.json` | 包名 @teacher-desk/parent，scripts：`dev`、`build`、`preview`、`typecheck` | workspace 定义；构建与预览命令入口 |
| `apps/parent/vite.config.ts` | `defineConfig`（base: process.env.VITE_APP_BASE \|\| '/'，别名 `@parent`、@teacher-desk/ui、@teacher-desk/shared、@teacher-desk/i18n，插件 react + tailwindcss） | 根 base / 内嵌 base 构建与开发代理（/api 代理 `xfwd: true` 保障后端限流获取真实客户端 IP） |
| `apps/parent/tsconfig.json` | 继承根 tsconfig，`include: ["src"]`，`noEmit: true` | 家长端独立严格类型检查范围（含全部 colocated 测试） |
| `apps/parent/index.html` 与 `apps/parent/src/vite-env.d.ts` | HTML 挂载点 `#root`；Vite 环境类型声明 | 页面 HTML 模板与 TS 类型环境 |
| `apps/parent/src/index.css` | `@import "tailwindcss"`、@source "../../../packages/ui/src" 与 `:root` 设计令牌 | 视觉令牌：主色松石绿 `--primary: #0F766E`，画布 `--background: #F3F6F5`，卡片 `--card: #FFFFFF`，边框 `--border: #D8E2E0`，文字 `--foreground: #1B2B2E`，焦点环 `--ring: #0F766E`；无蓝紫渐变 |
| `apps/parent/src/main.tsx` | 入口渲染逻辑 | `initI18n()` 后 `createRoot` 渲染 <StrictMode><BrowserRouter basename={import.meta.env.BASE_URL}><App /></BrowserRouter></StrictMode> |
| `apps/parent/src/app/App.tsx` | `App`（默认导出） | 组合 <AppProviders> 与 <AppRoutes> |
| `apps/parent/src/app/providers.tsx` | `AppProviders` | 提供 `I18nProvider`、`QueryClientProvider`（重试关闭）、`FeedbackHost`（toast 与对话框宿主，全局仅挂载一次） |
| `apps/parent/src/app/router.tsx` | `AppRoutes`（别名 `ParentRoutes`）、`ParentGuard`、`PARENT_ROUTE_MODULE_PATHS`、`parentRouteLoaders` | 懒加载路由表、`Suspense` 回退（`LoadingState`）、基于 `parentAccessDecision` 的守卫重定向 |
| `apps/parent/src/app/guards.ts` | `PARENT_AUTH_STORAGE_KEYS`、`PARENT_PROTECTED_PATHS`、`parentAccessDecision`、`readParentCode`、`clearParentSession`、`stripParentQueryAndHash` | 会话 5 键常量、受保护路由判定、清理 5 键而保留其他 localStorage 项（含 `app_locale`） |
| `apps/parent/src/app/ParentLayout.tsx` | `ParentLayout`（命名与默认导出），并 re-export `clearParentSession`、`PARENT_AUTH_STORAGE_KEYS` | 顶栏（标题链接 /home、语言切换 `Select`、退出绑定按钮）、孩子头像与姓名/班级条、底部固定移动端四栏导航（`sm:` 以上转为静态行内导航，当前项 `aria-current="page"`） |
| `apps/parent/src/app/apiClient.ts` | `apiClient`、`toParentApiError`、`ParentApiError` 类型 | baseURL: '/api'、`timeout: 10000`、getToken: () => null、`onError`/`onUnauthorized` 为空操作（不弹全局错误 toast、不 401 跳登录）；统一把错误包装为 `ParentApiError`（含 .message、.detail、可选 .status、.data、.cause），网络异常消息取本地化 `common:networkError` |
| `apps/parent/src/app/parentShell.test.tsx` | 外壳既有测试（5 个用例） | 守护路由守卫、5 键清理、布局与导航行为（未被修改，持续全绿） |

### 3.2 页面与功能内 API 封装（每个页面均为 export default function XxxPage()）

| 功能域 | 页面文件与导出 | 功能内 api.ts（供页面导入与测试 vi.mock('./api')） | 测试文件 |
|---|---|---|---|
| auth | `apps/parent/src/features/auth/LoginPage.tsx` → `LoginPage` | `apps/parent/src/features/auth/api.ts`（`verifyCode`、`getStudent`） | `apps/parent/src/features/auth/LoginPage.test.tsx`（10 个用例） |
| overview | `apps/parent/src/features/overview/HomePage.tsx` → `HomePage` | `apps/parent/src/features/overview/api.ts`（`getStudent`、`getStats`、`getScores`） | `apps/parent/src/features/overview/HomePage.test.tsx`（6 个用例） |
| scores | `apps/parent/src/features/scores/ScoresPage.tsx` → `ScoresPage` | `apps/parent/src/features/scores/api.ts`（`getScores`） | `apps/parent/src/features/scores/ScoresPage.test.tsx`（14 个用例） |
| homework | `apps/parent/src/features/homework/HomeworkPage.tsx` → `HomeworkPage` | `apps/parent/src/features/homework/api.ts`（`getHomework`） | `apps/parent/src/features/homework/HomeworkPage.test.tsx`（6 个用例） |
| notifications | `apps/parent/src/features/notifications/NotificationsPage.tsx` → `NotificationsPage` | `apps/parent/src/features/notifications/api.ts`（`getNotifications`） | `apps/parent/src/features/notifications/NotificationsPage.test.tsx`（6 个用例） |

### 3.3 跨功能共享层（apps/parent/src/shared/）与国际化资源

| 文件路径 | 关键导出 / 内容 | 说明 |
|---|---|---|
| `apps/parent/src/shared/types.ts` | `VerifyCodeResponse`、`ParentStudentInfo`、`ParentScoreItem`、`ParentScoresResponse`、`ParentHomeworkItem`、`ParentHomeworkResponse`、`ParentNotificationItem`、`ParentNotificationsResponse`、`ParentStatsResponse`、`ParentPageParams`、`ParentScoreListParams` | 与后端 6 个 GET 响应字段一一对应的 TypeScript 接口（只声明后端真实返回字段，不虚构 `full_score` 或 `rank`） |
| `apps/parent/src/shared/api.ts` | `verifyCode`、`getStudent`、`getScores`、`getHomework`、`getNotifications`、`getStats` | 全部 HTTP 请求唯一实现处；统一使用 `apiClient.get` 并把 `parent_code` 以 `encodeURIComponent` 编码进 URL 路径段；查询参数仅通过 { params } 传递 |
| `apps/parent/src/shared/domain.ts` | 常量 `PARENT_CODE_LENGTH`、`PARENT_PAGE_SIZE`、`HOME_RECENT_SCORES_PAGE_SIZE`、`DEFAULT_SEMESTER_OPTIONS`；纯函数 `normalizeParentCode`、`validateParentCode`、`mapVerifyInvalidReason`、`scoreBadgeVariant`、`examTypeMessageKey`、`formatRawScoreValue`、`computePageAverageScore`、`formatHomeAverageDisplay`、`formatHomeAttendanceDisplay`、`isHomeworkOverdue`、`homeworkDueStatusVariant`、`homeworkDueStatusMessageKey`、`notificationPriorityVariant`、`notificationPriorityMessageKey`、`filterScoresByCriteria`、`collectScoreSemesters`、`collectDistinctValues`、`readStorageItem` | 无 React/DOM 副作用（除安全读取 localStorage 的 `readStorageItem` 带 try/catch）的领域纯逻辑，便于参数化单测 |
| `apps/parent/src/shared/api.test.ts` | 8 个用例 | spy `apiClient.get`，验证 6 个端点的精确 URL、`encodeURIComponent` 编码、`params` 对象透传与错误向上抛出 |
| `apps/parent/src/shared/domain.test.ts` | 11 个用例 | 覆盖码校验各分支、无效原因分类、分数徽标阈值、原始分格式化、页面均分与首页统计边界、作业逾期、通知优先级、筛选与去重排序 |
| `apps/parent/src/shared/parentLocale.test.ts` | 3 个用例 | 通过 fs.readFileSync(path.join(process.cwd(), ...)) 读取两份语言 JSON，校验键集合一致、英文无汉字且非 key 回显、无 `_one`/`_other` 后缀键与 `$t(`、ICU 参数签名一致、ICU 消息可实际 format 不抛错，并扫描 features 下字面量 `t('...')` 键均存在 |
| `apps/parent/src/app/parentFlow.test.tsx` | 6 个用例 | 在完整 <App /> 上走真实懒加载与路由链路：守卫纯函数、未登录重定向、/ → /login、完整登录→首页→`ParentLayout` 退出清 5 键保留 `app_locale`、basename="/parent/" 下所有链接 href 带 /parent/ 前缀且无双重前缀、basename="/parent/" 下未登录重定向 |
| `packages/i18n/src/locales/zh-CN/parent.json` 与 `packages/i18n/src/locales/en-US/parent.json` | 各 58 个扁平 key | `parent` 命名空间全部领域文案（登录 16 个、通用与首页/统计/筛选等 42 个；其中首页成绩记录卡标题键 `statScoreRecords` 与成绩页 `statExamCount` 分离），中英键集合与 ICU 参数完全一致 |
| `packages/i18n/src/locales/zh-CN/parent_shell.json` 与对应 en-US 文件 | 外壳命名空间（只复用，未修改） | 通过 `t('parent_shell:appTitle')`、`navHome`、`navScores`、`navHomework`、`navNotifications`、`switchLanguage`、`exitBinding`、`studentFallback` 复用外壳文案 |
| `packages/i18n/src/locales/zh-CN/common.json` 与对应 en-US 文件；`packages/i18n/src/locales/zh-CN/layout.json` 与对应 en-US 文件 | `common` 与 `layout` 命名空间（只复用，未修改） | `common:retry`、`common:close`（Drawer 关闭按钮无障碍名）、`common:networkError`、`common:paginationTotal`（ICU plural，分页组件内部渲染总数）、`common:prev`/`next`（分页按钮内部）；`layout:zhCN`、`layout:enUS`、`layout:pseudoLocaleLabel` 作语言下拉标签 |

共享 UI 组件均来自 @teacher-desk/ui（源码位于 packages/ui/src）：`Button`、`Input`、`Select`、`Label`、`FormField`、`Card`、`Badge`、`Alert`、`Empty`、`LoadingState`、`Statistic`、`Pagination`、`Drawer`、`toast`。图标使用 `lucide-react`，日期格式化使用 @teacher-desk/i18n 的 `useFormatters()`。

## 4. API 表（API 清单：前端消费的接口、参数与响应）

前端 HTTP 调用只出现在 apps/parent/src/shared/api.ts（各功能 api.ts 仅做转发导出），组件内禁止直接出现 `fetch` 或裸 `axios`。`apiClient` 的 `baseURL` 为 /api，因此 apiClient.get('/parent/...') 实际请求后端 /api/parent/...；家长码一律放在 URL 路径参数 `{parent_code}` 中（经 `encodeURIComponent`），绝不放在 query 或自定义 header 里，也不携带教师 JWT。

| 功能函数 | 方法与实际完整 URL | 路径参数 | Query 参数（前端实际传值） | 响应字段 | 消费页面与调用时机 |
|---|---|---|---|---|---|
| `verifyCode(code)` | GET /api/parent/verify/{parent_code} | `code`（先经 `normalizeParentCode` 去空格并转大写） | 无（调用 `apiClient.get(url)` 单参数） | {valid, message, student_name?, class_name?} | `LoginPage` 表单提交验证（8 位校验通过后） |
| `getStudent(code)` | GET /api/parent/student/{parent_code} | `code` | 无（单参数调用） | `student_id, student_name, student_no, class_id, class_name, gender, parent_code` | `LoginPage` 在 `verify` 有效后调用，待其成功返回后才与 `verify` 结果一次性写入全部 5 个会话键（含 `student_id`/`class_id`）；`HomePage` 挂载时刷新孩子详情（失败静默回退会话缓存姓名/班级） |
| getStats(code, params?) | GET /api/parent/stats/{parent_code} | `code` | 可选 `semester`；`HomePage` 当前不传（全量学期口径），直接调 `getStats(parentCode)` | `student_name, class_name, semester, total_exams, average_score, total_attendance_days, attendance_rate` | `HomePage` 统计概览区挂载与点击“重试”时 |
| getScores(code, params?) | GET /api/parent/scores/{parent_code} | `code` | `semester`（空字符串表示全部学期，后端对空串不过滤）、`page`（1 起）、`page_size`（`ScoresPage` 全量拉取固定 100，首页最近成绩固定 5） | total, student_name, scores: [{id, subject_name, score, exam_type, exam_date, semester}] | `HomePage` 最近成绩（{page: 1, page_size: 5}）；`ScoresPage` 挂载、学期切换与重试时循环全量拉取（科目/考试筛选与翻页均在客户端完成，翻页不发请求） |
| getHomework(code, params?) | GET /api/parent/homework/{parent_code} | `code` | `page`（1 起）、`page_size=10` | total, homeworks: [{id, title, content, subject_name, due_date, created_at, creator_name}] | `HomeworkPage` 列表、翻页、重试；详情 Drawer 直接用列表项不另发请求 |
| getNotifications(code, params?) | GET /api/parent/notifications/{parent_code} | `code` | `page`（1 起）、`page_size=10` | total, notifications: [{id, title, content, priority, is_pinned, created_at, creator_name}] | `NotificationsPage` 列表、翻页、重试；详情 Drawer 直接用列表项 |

前端不消费的同前缀后端端点：

- POST /api/parent/students/{student_id}/generate-code、POST /api/parent/students/batch-generate-codes、DELETE /api/parent/students/{student_id}/revoke-code：这 3 个是教师 JWT 管理接口，供教师端学生管理页使用，本应用不调用。

参数与错误处理约定：

- 查询参数封装：`getScores` 传 { semester, page, page_size }（`semester` 为 `''` 时 axios 会序列化为空串参数，后端 `if semester:` 为假故返回全部学期）。`ScoresPage` 全量拉取时 `page_size` 固定为 100、`page` 从 1 递增循环请求，直到已收集条数达到响应 `total`、某页返回空 `scores` 或达到最大 100 页保护；首页最近成绩只请求一次 { page: 1, page_size: 5 }。`getHomework` 与 `getNotifications` 传 { page, page_size: 10 } 服务端分页参数。
- 错误对象：非 2xx 与网络错误统一由 `apiClient` reject 为 `ParentApiError`。`LoginPage` 读取 .status：429 → `rateLimitError`，其他有 HTTP 状态码的错误（如 500）→ `verifyRequestFailed`，无 .status（网络断开/超时）→ `common:networkError`；三者均与“家长码无效/已过期”（HTTP 200 `valid:false` 的业务结果）明确区分。其余四个受保护页面捕获错误后只设置页面内错误状态，展示 `Alert` 与“重试”按钮，不弹全局 toast。

## 5. 数据模型与口径（数据模型、数据口径、状态与核心业务规则）

### 5.1 本地会话存储（localStorage 5 键 + 语言键隔离）

| 键名 | 写入时机与值 | 清除时机 |
|---|---|---|
| `parent_code` | `LoginPage` 在 `verify` 返回 `valid:true` 且随后 `getStudent` 成功后，与其他 4 键一次性统一写入规范化后的 8 位大写码（`validation.code`） | 点击 `ParentLayout` “退出绑定”时由 `clearParentSession()` 删除 |
| `student_name` | 同一原子写入时机；值来自 `verifyResult.student_name ?? ''` | 同上（仅删这 5 个键） |
| `class_name` | 同一原子写入时机；值来自 `verifyResult.class_name ?? ''` | 同上 |
| `student_id` | 同一原子写入时机；值来自 `getStudent` 响应 String(student.student_id ?? '') | 同上 |
| `class_id` | 同一原子写入时机；值来自 `getStudent` 响应 String(student.class_id ?? '') | 同上 |

- 语言键 `app_locale`（由 `packages/i18n/src/i18n.ts` 的 `LOCALE_STORAGE_KEY` 维护）不在 `PARENT_AUTH_STORAGE_KEYS` 中。退出绑定只调用 `clearParentSession()`（逐个 `localStorage.removeItem` 5 个键），**绝不调用 `localStorage.clear()`**，因此退出后语言偏好、其他应用存储均保留。登录成功写入 5 键也不会触碰 `app_locale`。
- **5 键在 `getStudent` 成功后统一写入（原子会话，无半会话）**：`LoginPage` 先 `await verifyCode(code)` 且确认 `valid:true`，再 `const student = await getStudent(validation.code)`；两步全部成功后才连续写入 `parent_code`、`student_name`、`class_name`、`student_id`、`class_id` 这 5 个键，随后弹一次 `toast.success` 并 `navigate('/home', { replace: true })`。在此之前不执行任何会话 `localStorage.setItem`。
- 失败路径（含 `verify` 无效/过期、`verifyCode` reject、`getStudent` 因网络抖动/超时/403/429 等 reject）：只在页面内联 `Alert` 展示本地化错误并留在 /login，**不写任何会话键、也不删除或覆盖已有旧会话的 5 个键**——初始无会话时 5 键保持全为 `null`，已有完整旧会话时 5 个旧值逐一保留不被半覆盖。因此绝不会留下仅有非空 `parent_code` 却能通过 `ParentGuard` 的半会话。`apiClient` 的 `onError` 为 no-op（不弹全局错误 toast），`LoginPage` 也只在行内 `Alert` 报错，不会双 toast。相关行为由 `LoginPage.test.tsx` 两个专门用例守护。
- `ParentLayout` 顶栏孩子条读取 `student_name` 与 `class_name`（未取到时姓名回退 `parent_shell:studentFallback`），首页“孩子信息”卡片优先使用 `getStudent` 最新返回的 `student_name`/`class_name`/`student_no`，失败时回退 localStorage 中的姓名与班级，学号无数据时显示 `-`。

### 5.2 原始分与徽标口径（绝不折算百分制）

- 单项成绩展示：`formatRawScoreValue(score)` 对有限数值直接 `String(score)`（例如后端返回 `85` 就渲染 `85`，即使该科满分是 120 也**不会**换算成 `70.83` 或 85 / 120）；非数值/缺失时显示 `-`。
- 成绩徽标颜色（`scoreBadgeVariant`，沿用旧版阈值但基于原始分语义）：>= 90 → `success`，>= 80 → `default`，>= 60 → `warning`，其余 → `destructive`，非有限数值 → `secondary`。由于按固定分数线着色而各科满分可能不同，颜色仅是界面辅助标签，不代表按满分计算的及格线。
- 考试类型文案映射（`examTypeMessageKey`）：`midterm` → 期中/Midterm，`final` → 期末/Final，`quiz` → 测验/Quiz，`exam` → 考试/Exam；未知 `exam_type` 原样显示接口字符串（空则 `-`），不硬编码中文映射表在组件中。
- `ScoresPage` 全量拉取策略（先拉全学期全量，再客户端筛选与分页）：
  - 选定学期 `semester`（初始 `''` 表示全部学期）后，`ScoresPage` 在 `useEffect` 中循环调用 `getScores(parentCode, { semester, page: fetchPage, page_size: 100 })`（`SCORES_FETCH_PAGE_SIZE = 100`，`fetchPage` 从 1 递增）。请求依赖为 `[parentCode, semester, reloadToken]`，不再把客户端页码 `page` 放入依赖。
  - 停止条件（满足其一即终止循环）：已收集条数 `collected.length` 达到首页响应的 `total`（`total` 缺失/非有限数时仅按空页停止）、某页返回空数组 `scores`、或拉取页数达到最大页数保护 `SCORES_MAX_FETCH_PAGES = 100`（防服务端 `total` 异常导致死循环）。
  - 全部拉完后一次性 `setAllScores(collected)` 并结束 `loading`；循环中每次 `await` 返回后都检查 `cancelled` 标志（卸载、切换学期或点击重试触发 effect 清理时立即中止后续请求并丢弃过期结果）。任一页 reject 都进入 `error` 态，展示 `loadScoresError`（成绩加载失败，请检查网络后重试）与“重试”按钮，点击重试递增 `reloadToken` 从头重新全量拉取。
- `ScoresPage` 两张 `Statistic` 卡：
  - 考试次数（`statExamCount`，文案保持“考试次数”/“Exam count”与旧版一致）：值为 `filteredScores.length`，即全量成绩经当前科目与考试类型筛选后的结果总条数，与客户端翻页无关；筛选结果为空时为 `0`。注意标签沿用旧版叫法，数值实质也是成绩记录条数口径。
  - 平均成绩：`computePageAverageScore(displayedScores)` 严格沿用旧版“当前页非零分均分”算法——对当前展示切片 `displayedScores` 过滤 typeof score === 'number' && Number.isFinite(score) && score !== 0 的记录，求和后 .toFixed(1)；无可计入记录时返回 `-`，不出现 `NaN`/`Infinity`。**注意口径边界**：这里“当前页”指当前展示切片（`filteredScores` 经每页 10 条 `slice` 后的一页），不是筛选全集或全学期总均分，翻页后均分会随当前展示切片变化；且 `0` 分与旧版一致被排除在均分样本外（若某切片仅有 `0` 分记录，均分卡显示 `-` 而卡片本身显示 `0`）。
- `ScoresPage` 筛选器与客户端分页：
  - 学期筛选（`semester`）：服务端筛选参数。学期下拉选项由预设 `DEFAULT_SEMESTER_OPTIONS`（`2025-2`、`2025-1`、`2024-2`、`2024-1`）与已拉取行出现的学期合并后降序排列；切换学期同时执行 `setSubjectFilter('')`、`setExamTypeFilter('')`、`setPage(1)`，重置科目与考试类型筛选及页码并按新学期重新全量拉取。
  - 科目筛选与考试类型筛选：作用于该学期已拉取的**全量数组** `allScores`（`filterScoresByCriteria`），不触发额外网络请求。后端 scores 接口不支持 `subject`/`exam_type` 查询参数。科目下拉选项来自全量 `allScores` 的 `subject_name` 经 `collectDistinctValues` 去重并按码点升序稳定排序（因此排在服务端后页、跨页才出现的科目也会完整出现在下拉中）；考试类型选项为基础四类 `['midterm', 'final', 'quiz', 'exam']` 加全量数据中出现的其他非空类型（去重且按码点升序稳定排列）。若科目选中值因重新加载暂不在列表中，`withSelectedOption` 会保留该项避免下拉显示跳变。
  - 客户端过滤与分页切片：`filteredScores = filterScoresByCriteria(allScores, { subjectName: subjectFilter, examType: examTypeFilter })`；列表渲染 `displayedScores = filteredScores.slice((page - 1) * PARENT_PAGE_SIZE, page * PARENT_PAGE_SIZE)`（每页 `PARENT_PAGE_SIZE = 10` 条）。
  - 计数与分页组件 `total`：`Pagination` 的 `total` 与列表上方“考试次数”统计值均使用 `filteredScores.length`（`Pagination` 内部据此渲染 `共 filteredScores.length 条`），不再使用服务端响应的未筛选 `total`。切换科目筛选或考试类型筛选时都会同时调用 `setPage(1)`，避免停留在超出筛选结果页数的高页码。
  - 空态无矛盾计数：仅当 `!loading && !error && filteredScores.length > 0` 时渲染 `Pagination`；当筛选结果为空（`filteredScores.length === 0`）时只展示 `Empty` 空态（`emptyScores`），既不渲染 `Pagination` 也不出现任何矛盾的“共 N 条”总数文本。

### 5.3 /stats 首页统计概览口径

后端 GET /api/parent/stats/{code} 返回真实统计字段，前端只做格式化，绝不编造优秀率、及格率或折算均分。首页概览仅展示后端真实指标：平均成绩、出勤率、正确标注的成绩记录数以及考勤天数：

| 前端卡片 | 后端字段 | 前端格式化（domain.ts 纯函数或直接展示） | 边界处理与口径说明 |
|---|---|---|---|
| 平均成绩 | `average_score`（原始分均分，后端已 round 到 2 位） | `formatHomeAverageDisplay`：用 Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false }) 格式化原值 | `stats` 为空、total_exams <= 0、或 `average_score` 非有限数时显示 `-`（不加 `%`）；若 total_exams > 0 且真实均分为 `0`，如实显示 `0` |
| 出勤率 | `attendance_rate`（**后端已乘 100**，范围 0–100，如 `95` 代表 95%） | `formatHomeAttendanceDisplay`：直接格式化该 0–100 数值，`Statistic` 另附 `suffix="%"`（值为 `-` 时不附 `%`） | **绝不**再乘 100，也**绝不**当作 0–1 小数调用 `formatPercent`；非有限数显示 `-`。无考勤记录时后端返回 `100` 且 `total_attendance_days=0`，前端如实展示 `100%` 与考勤天数 `0` |
| 成绩记录（i18n key `statScoreRecords`：zh“成绩记录”/ en“Score records”） | `total_exams` | 原值展示 `stats?.total_exams ?? '-'` | 后端该字段是非空 `score` 的成绩记录条数而非按考试场次去重的次数，因此首页卡片标题明确标为“成绩记录”而非“考试次数”，避免误解（见 [后端家长模块 API](../parent/README.md) §5.3） |
| 考勤天数 | `total_attendance_days` | 原值展示 `stats?.total_attendance_days ?? '-'` | 全量考勤天数（不受 `semester` 影响） |

- 为什么首页不把该卡叫“考试次数”而成绩页仍保留“考试次数”：`total_exams` 是成绩记录条数口径，首页新增概览卡改用独立键 `statScoreRecords` 如实命名；成绩页列表上方的 `statExamCount` 沿用旧版标签“考试次数”/“Exam count”，值为当前筛选结果条数 `filteredScores.length`，两者拆分键值互不干扰。
- 为什么不硬编码 60/85 伪造优秀率/及格率：旧版首页概览本就没有“优秀率/及格率”指标；后端 `/stats` 与 `/scores` 响应字段中都没有满分 `full_score`（也没有排名或分数线），且响应契约冻结；在数学、语文等科目满分可能分别为 150/100/120 的情况下硬编码固定 60 分及格、85 分优秀，会产出缺乏满分依据、看似精确实则虚构的比率。因此前端只展示后端真实指标与原始分，概览页也不出现“优秀率/及格率”字样。

数值使用 `tabular-nums`（卡片/徽标与列表中的分数、总数样式）减少数字跳动。首页最近成绩列表请求 { page: 1, page_size: 5 }，每项展示科目名、考试类型与原始分徽标，并提供“查看全部”链接到 /scores。

### 5.4 作业与通知口径

- 作业逾期判定：isHomeworkOverdue(dueDate, now) 在 `dueDate` 为空或日期解析非法（`NaN`）时返回 `false`；否则 new Date(dueDate).getTime() < now.getTime() 为已截止。状态徽标：已截止 → `homeworkOverdue` + `destructive`（红色系）；未到期/无截止日期 → `homeworkInProgress` + `success`。判定在渲染时执行（按当前浏览器本地时间比较 ISO 时间戳）。
- 作业与通知时间格式：`due_date`、`created_at` 都是带时间的 ISO 字符串，统一用 `useFormatters().formatDateTime` 格式化（年/月/日 时:分，跟随当前语言环境）；成绩 `exam_date` 是 `YYYY-MM-DD` 纯日期，统一用 `formatDate`（内部按本地年月日数值构造 Date，避免 UTC 午夜解析导致跨时区日期偏移一天，空值显示 `-`）。通知发布时间同样用 `formatDateTime`（精确到分钟，比只显示日期更明确）。
- 通知可见范围完全由后端过滤（全校 `class_id` 为 null + 本班 `class_id`），前端不自行过滤班级，避免越权或误过滤。
- 通知标签：当 `is_pinned` 为真时额外显示 `pinned`（置顶/Pinned）`warning` 徽标，且列表卡片左边框加琥珀色竖条；优先级徽标映射 `notificationPriorityVariant` / `notificationPriorityMessageKey`：`normal`（含未知优先级或空值，回退普通/Normal）→ `secondary` + `priorityNormal`，`important` → `warning` + `priorityImportant`，`urgent` → `destructive` + `priorityUrgent`。

## 6. 移动端交互与状态流（前端交互与状态流）

视觉与布局规范遵循 docs/architecture/ui-design-system.md 提出的“讲台松石 · 纸面工作台”设计体系：

- 色彩：松石绿主色 `#0F766E`、浅灰绿画布 `#F3F6F5`、白色卡片 `#FFFFFF`、浅灰绿边框 `#D8E2E0`，不使用蓝紫渐变。
- 移动优先：页面最大内容宽度由外壳限制为 `max-w-3xl` 居中，左右留白 `px-4`；卡片纵向堆叠，统计卡在窄屏两列、宽屏四列；主操作按钮与输入框高度 `h-11`（44px）或按钮 `min-h-10`（40px）以上，满足触控目标尺寸；快捷入口 `min-h-20`。
- 导航可达性：移动端底部固定四栏导航（首页/成绩查询/班级作业/班级通知），当前路由 `aria-current="page"` 高亮；内容区底部预留 `pb-24` 防止固定底栏遮挡最后一项，桌面 `sm:pb-6` 且底栏变静态。所有表单控件都有可见 `Label`/`aria-label`，图标 `aria-hidden="true"`，错误提示用 `role="alert"`（`Alert`/`FormField` error），加载态用 `LoadingState`（`role="status"`）。动画过渡加 `motion-reduce:transition-none`。

### 6.1 登录页状态流（/login，独立于 `ParentLayout`）

1. 初始态：页面居中窄卡片（`max-w-sm`），右上角独立语言切换 `Select`（aria-label 为 `parent_shell:switchLanguage`，因为 /login 不渲染 `ParentLayout` 的语言切换器，必须自带角落切换器）。语言选项为简体中文（zh-CN）、English（en-US）；仅当 `import.meta.env.DEV` 为真或 VITE_ENABLE_PSEUDO_LOCALE === 'true' 时追加 `en-XA`。切换调用 `changeAppLocale` 并写入 `app_locale`，界面文案即时重渲染。
2. 输入与本地校验：输入框 `maxLength={8}`，`autoCapitalize="characters"`，placeholder 提示输入 8 位家长码。提交时先 `validateParentCode`（内部 `trim().toUpperCase()` 规范化）：空 → `codeRequired`；长度非 8 → `codeLengthInvalid`；8 位但含内部空格/标点/非字母数字 → `codeFormatInvalid`。校验失败不调用后端，在 `FormField` 的 `error` 中展示（页面同一时间最多一个 `role="alert"`：字段错误或提交错误 Alert 互斥）。
3. 验证中（loading）：`Button` 设 `loading={true}`（显示加载指示并禁用按钮），文案切为 `verifying`（验证中...），输入框 `disabled={loading}`，if (loading) return 防重复提交。
4. 业务无效（HTTP 200 且 `valid:false`）：`mapVerifyInvalidReason(message)` 若识别到“过期”或 `expired`（不区分大小写）→ 显示本地化 `codeExpired`；其余 → `codeInvalid`。不写任何 localStorage 会话键、不跳转，保持在 /login，按钮恢复可用。这样英文界面不会混入后端中文 `message`。
5. 网络/服务器/限流异常（`verifyCode` 或随后的 `getStudent` reject）：429 → `rateLimitError`；其他带 HTTP `status` 错误（如 403/500）→ `verifyRequestFailed`；无状态码网络异常 → `common:networkError`。均显示在 Alert variant="error" 中，**失败不写会话**（不写任何 5 键、不覆盖已有旧会话 5 键）、不跳转，`finally` 中复位 `loading` 使按钮恢复可用。由于 `apiClient` 的 `onError` 是空操作，全局不会弹错误 toast，页面只有这一个行内 `Alert`。
6. 成功路径（原子写入 5 键）：`verifyCode` 返回 `valid:true` → 先 `const student = await getStudent(validation.code)` → 确认两步全部成功后，一次性连续写入全部 5 个会话键 `parent_code`（`validation.code`）、`student_name`（`verifyResult.student_name ?? ''`）、`class_name`（`verifyResult.class_name ?? ''`）、`student_id`（`String(student.student_id ?? '')`）、`class_id`（`String(student.class_id ?? '')`）→ toast.success(t('bindSuccess', { name })) → navigate('/home', { replace: true })（`replace` 避免用户按浏览器后退又回到已绑定登录页）。若 `getStudent` 抛错则直接进入第 5 步 catch 分支：不写任何会话键、不污染或半覆盖已有旧会话，登录页展示对应错误，绝不留可通过 `ParentGuard` 的半会话。

### 6.2 首页与三个查询页状态流（加载、空态、错误与重试）

四个受保护页面都有统一的三态列表/区块处理，且请求 effect 均带 `cancelled` 清理标志，防止组件卸载或依赖变化后旧响应覆盖新状态（不会触发 React act/卸载更新告警）：

- 加载态：`loading`（首页统计与最近成绩各自独立的 `statsLoading` / `recentLoading`）为真时渲染 `LoadingState`；加载期间不显示旧数据也不闪空态。`ScoresPage` 的全量循环拉取在整个循环期间保持 `loading` 为真，全部页收集完毕后才切到列表。
- 错误与重试：请求 reject 时进入错误态（清空列表数据避免展示陈旧结果），渲染 Alert variant="error"（标题 `loadErrorTitle`，正文分别为 `loadStatsError`/`loadScoresError`/`loadHomeworkError`/`loadNotificationsError`）和“重试”按钮（`t('common:retry')`）。点击“重试”递增 reload token（`statsReload`/`recentReload`/`reloadToken`）触发 effect 重新请求，成功后恢复正常内容。
  - 首页三路请求相互独立：`getStudent` 失败只静默回退会话缓存姓名/班级（孩子卡仍可用）；`getStats` 失败只让统计区显示错误+重试；`getScores` 失败只让最近成绩区显示错误+重试，互不影响其他区块和三个快捷入口卡。
  - `ScoresPage` 循环拉取中任意一页失败都会中止循环进入整体错误态（重试从第 1 页 `page_size: 100` 重新拉全量）；切换学期立即取消旧循环并重新按新学期拉取。
- 空态：
  - 首页最近成绩为空 → `Empty` 描述 `emptyScores`（暂无成绩记录）。
  - 成绩页：当 `displayedScores.length === 0`（该学期全量数据为空，或全量数据经科目/考试类型筛选后 `filteredScores` 为空）→ 渲染 `Empty` 描述 `emptyScores`。筛选为空时 `filteredScores.length` 为 0，上方不渲染 `Pagination`，“考试次数”统计卡值为 `0`，页面上没有任何矛盾的“共 N 条”文本。
  - 作业页 homeworks.length === 0 → `Empty`（`emptyHomework`）。
  - 通知页 notifications.length === 0 → `Empty`（`emptyNotifications`）。
- 分页与导航：
  - 作业与通知页为服务端分页：`pageSize` 固定 PARENT_PAGE_SIZE = 10，服务端返回 `total > 0`（且非加载中、非错误态）时渲染 `Pagination` 组件，点击页码或下一页更新 `page` state 并重新请求对应服务器页。
  - 成绩页为客户端分页：全量拉取后用 `filteredScores.slice((page - 1) * 10, page * 10)` 切出当前页展示，仅 `filteredScores.length > 0`（且非加载中、非错误态）时渲染 `Pagination`，其 `total` 传 `filteredScores.length`。点击页码或下一页只更新本地 `page` state，不再请求后端。
  - 三个页面的 `Pagination` 内部都含总数文案 `common:paginationTotal`（即“共 X 条”）、上一页/下一页按钮与页码按钮；页面标题区不再重复放“共 X 条”文本，避免同屏出现两个相同总数。首页最近成绩不分页，通过“查看全部” <Link to="/scores"> 进入成绩页。
  - 成绩、作业、通知三个页面顶部都有 `h1` 标题（复用 `parent_shell` 导航名）和“返回首页”按钮（`ArrowLeft` 图标 + `backToHome` 文案，navigate('/home')）。外壳 `ParentLayout` 还持续提供顶栏标题链接、底部四栏导航、孩子姓名/班级展示、语言切换与“退出绑定”。
- 详情 Drawer（作业、通知）：
  - 点击卡片任意处（`Card onClick`）或卡片右下角“查看详情” <Button>（`event.stopPropagation()` 防止重复触发）设置 `detailItem`，打开 `Drawer`（右侧滑出，移动端 `w-full`、宽屏 `sm:max-w-lg`）。
  - 作业 Drawer 内容：标题为作业标题；标签行（科目 `secondary` Badge + 截止状态 Badge）、截止日期与发布人两行、`hr` 分隔线、`作业内容` 小标题与 content || t('noContent')（`whitespace-pre-wrap` 保留换行）。
  - 通知 Drawer 内容：标题为通知标题；标签行（置顶 Badge（若置顶）+ 优先级 Badge）、发布人与发布时间两行、分隔线、正文 content || t('noContent')（`whitespace-pre-wrap`）。
  - 关闭方式：Drawer 自带关闭按钮（无障碍名为 `common:close`）、遮罩点击或 Esc（Radix Dialog 行为）触发 `onOpenChange(false)` → `setDetailItem(null)`。详情完全读取已加载列表项内存数据，不额外请求后端。
- 退出绑定：`ParentLayout` 顶栏退出按钮（`LogOut` 图标 + `parent_shell:exitBinding` 文案“退出绑定”）点击后执行 `handleExit` → `clearParentSession()` → navigate('/login', { replace: true })。5 个会话键立即清空，`app_locale` 保留，回到无会话的登录页（登录页右上角语言切换保持当前语言）。首页内部不再放第二个退出按钮，避免与外壳重复。

### 6.3 basename / 与 /parent/ 双模式

- 所有 <Link to> 均写应用内绝对路径（如 to="/scores"、to="/home"），所有 `navigate` 也写应用内路径（navigate('/home', ...)、navigate('/login', ...)），源码中没有任何硬编码 /parent/ 前缀的导航字符串。API 封装里的 /parent/... 是后端接口路径（拼到 baseURL: '/api' 后得到 /api/parent/...），与前端路由 basename 无关。
- 在 MemoryRouter basename="/parent/" 下的集成测试已断言：外壳与页面里所有 <Link> 渲染出的 `href` 都以 /parent/ 开头（如 /parent/home、/parent/scores），且不出现 /parent/parent/ 双重前缀；未登录访问 basename="/parent/" 下的 /parent/scores 会重定向到 /parent/login 并显示登录表单。
- 生产构建产物 index.html 中的 JS/CSS 资源 URL 随 `VITE_APP_BASE` 变化：根 base 构建为 /assets/...，内嵌 /parent/ base 构建为 /parent/assets/...，与后端 SPAStaticMount("/parent", ...) 静态资源路径匹配（构建验证见下节）。

## 7. 跨模块依赖与契约（与其他模块的依赖与契约）

| 依赖对象 | 契约内容 | 本应用如何遵守 |
|---|---|---|
| 后端 `parent` 模块（`app/modules/parent/router.py`） | 6 个 GET 查询端点路径、`{parent_code}` 路径参数、`semester`/`page`/`page_size` 查询参数、响应字段名、`verify` 的 200+`valid:false` 语义、其他接口 404/403 与 429 限流 | 只在 `apps/parent/src/shared/api.ts` 集中封装；端点路径与字段名由 `apps/parent/src/shared/api.test.ts` 与后端 `tests/fixtures/api_and_model_baseline.json` 双重锁定；接口细节见 [后端家长模块 API](../parent/README.md) |
| `apiClient`（`apps/parent/src/app/apiClient.ts`） | baseURL: '/api'、`timeout: 10000`、无 Token、reject `ParentApiError`（含 .status、.detail、.message）、无全局错误 toast、无 401 自动跳转 | 所有页面/功能 API 只从 @parent/app/apiClient 间接经 shared/api.ts 使用它；页面自己决定行内错误展示，登录页自行读取 .status 区分 429/服务器错误/网络错误 |
| `ParentGuard` / guards.ts / `ParentLayout`（应用外壳契约） | 5 个会话键名、受保护路径 4 项、`clearParentSession` 保留 `app_locale`、外壳顶栏/导航/退出行为、路由懒加载 glob 匹配 ../features/*/*Page.tsx | 未修改这些外壳实现文件；5 个页面严格按 `PARENT_ROUTE_MODULE_PATHS` 的路径与命名默认导出创建；退出复用外壳按钮；测试 parentShell.test.tsx 原样通过 |
| `packages/i18n`（@teacher-desk/i18n） | `buildIcuResources` 用 import.meta.glob('./locales/*/*.json') 自动聚合语言包为 ns: { flatKey: message }，`keySeparator: false`、`nsSeparator: ':'`、`i18next-icu`、`app_locale` 持久化、`changeAppLocale`、`useFormatters`、`I18nProvider`/`initI18n` | 只新增 parent.json 两份语言文件即被自动发现为 `parent` 命名空间，无需修改 packages/i18n/src 下任何 TS 文件；组件用 `useTranslation('parent')` 与 `t('common:...')`/`t('parent_shell:...')`；复用 `useFormatters` 格式化日期与 `formatNumber`/`Intl.NumberFormat` 格式化数值 |
| `packages/ui`（@teacher-desk/ui）与 `lucide-react` | Button/Input/Select/Label/FormField/Card/Badge/Alert/Empty/LoadingState/Statistic/Pagination/Drawer/toast 的 props 与变体集合 | `Badge` 只使用其支持的变体（`default`、`secondary`、`success`、`warning`、`destructive`），不使用不存在的变体；`Select` 传原生 <option> 子项（含手动 <option value=""> 时不再传 `placeholder` prop，避免空选项重复）；`Pagination` 用受控 `page`/`pageSize`/`total`/`onPageChange` |
| `packages/shared`（`HttpClient` 契约） | get<T>(url, config?) 直接 resolve `response.data`（已解包） | `apiClient` 返回解包后的 JSON，因此 `verifyCode` 等函数返回类型直接是响应体 Promise<T> 而非 AxiosResponse 包装 |
| React Router v7 | <BrowserRouter basename> 自动处理 basename 与 `useLocation` 剥离前缀，<Link>/`navigate` 使用应用内路径 | 测试同时覆盖默认 basename（/）与 basename="/parent/"，不写死 /parent/... 路由链接 |
| 设计规范文档 | docs/architecture/ui-design-system.md 中的色彩、圆角、触控尺寸、表格数字规范 | 通过 `apps/parent/src/index.css` 令牌与 Tailwind 工具类落实（上文已说明令牌值） |

## 8. 测试与验收（测试与验收方法）

### 8.1 前端自动化测试（Vitest + Testing Library + userEvent）

测试环境：根 vitest.config.ts 配置 `environment: 'jsdom'`、`globals: true`、setupFiles: ['./tests/frontend/setup.tsx']。测试命令**必须限定作用域 `apps/parent` 并覆盖 reporter**，避免误生成根目录 junit XML 或触发全仓其他并行开发中的测试：

```bash
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/parent
```

本应用当前共有 10 个测试文件、75 个测试用例（全部通过，stderr 为空、无 act 警告）：

- 既有外壳测试（外壳层自带，未改动）：`apps/parent/src/app/parentShell.test.tsx`（5 个用例）。
- 页面测试（42 个用例）：
  - LoginPage.test.tsx（10）：渲染标签/placeholder/8 位 maxLength/语言下拉/提示语；7 位长度拦截且不发 API；`valid:false` 显示无效提示且不写 `parent_code`、停留 /login、按钮恢复可用；过期码显示过期提示；网络拒绝显示 `common:networkError` 而非无效码文案；429 显示限流提示；小写输入规范化为 8 位大写后绑定成功、在 `verify` + `getStudent` 全部成功后统一写入全部 5 键（`student_id`/`class_id` 转字符串）、保留 `app_locale` 并跳转 /home；`getStudent` 返回 403 reject 时停留登录页并提示且 **5 个会话键全部为 `null`**；预置完整旧会话时 `getStudent` 先后因网络错误与 429 reject，5 个旧会话键全部保持旧值不被半覆盖、不跳转且展示对应错误；右上角切换英文后标题变 `Parent Portal`、按钮变 `Link child` 且 `app_locale` 更新，再切回中文。
  - HomePage.test.tsx（6）：孩子信息卡与学号、均分 `85.25` 原值、出勤率 `95` 加 `%`、成绩记录数卡片标签为“成绩记录”（断言无“考试次数”“优秀率”“及格率”文案）；英文模式下该卡标签为 `Score records`（且无 `Exam count`）；`getStats` 单参数调用、`getScores` 以 { page: 1, page_size: 5 } 调用；三个快捷链接 href（/scores、/notifications、/homework）与“查看全部”链接；最近成绩列表科目/考试类型/原始分与空态；零考试与零均分边界无 `NaN`/`Infinity` 且真实均分 `0` 正常显示；统计错误 `Alert` 点击“重试”恢复。
  - ScoresPage.test.tsx（14）：原始分 `85` 原样显示且页面不存在按 120 满分折算出的 `70.83` 或 `70.8`、也不显示 85 / 120，初始请求精确为 { semester: '', page: 1, page_size: 100 }；当前展示切片均分 `82.5`（85 与 80）；切换学期重新按 { semester: '2025-1', page: 1, page_size: 100 } 拉取；科目与考试类型客户端筛选只保留匹配项；25 条单响应数据按每页 10 条客户端 `slice` 分页，点击“下一页”显示第 11–20 条且**不增加 `getScores` 调用次数**；**25 条跨服务端分块（模拟后端每页只返回 10 条、第 1 块无目标科目“物理”）**测试：组件以 `page_size: 100` 依次请求第 1/2/3 页拉满 25 条后停止（共 3 次调用，不发第 4 页），科目下拉包含仅在第 2/3 块出现的“物理”且选项稳定排序为 `['', '物理', '语文']`；过滤“物理”后显示 `共 15 条`、统计卡值为 15（不受服务端总 `total` 25 干扰），第 1 页切片为 10 条 `80`（切片均分 `80.0`），第 2 页切片为 2 条 `90` + 3 条 `60`（当前切片均分 `(90*2+60*3)/5 = 72.0` 而非全部 15 条均分）；切换考试类型筛选重置 `page=1`（12 条结果回到第 1 页切片），切到无匹配组合（“语文”+“期末”）时显示 `暂无成绩记录` 且页面无 `共 N 条`；切换学期自动清空科目/考试类型筛选并重置页码；服务端在 `total` 未达前返回空页时停止循环并以实际收集条数显示 `共 10 条`；`total` 永远达不到时触发 100 页最大页数保护（恰好 100 次调用后停止）；中英空态 `暂无成绩记录` / `No score records`；网络错误 `Alert` 精确包含“成绩加载失败，请检查网络后重试”（非空占位断言已收紧），点击“重试”恢复显示 `85`（共 2 次调用）；返回首页按钮跳转 /home。
  - HomeworkPage.test.tsx（6）：已截止/进行中徽标、科目、发布人、分页总数 `共 2 条`（来自 `Pagination`）与请求参数；点击标题打开 Drawer 查看完整内容与作业内容标题并关闭；查看详情按钮打开 Drawer 且空内容回退 `暂无内容`；中英空态 `暂无作业` / `No homework`；网络错误 `Alert` 断言包含本地化失败文案“作业加载失败，请检查网络后重试”+点击“重试”恢复（共 2 次调用）；分页第 2 页请求。
  - NotificationsPage.test.tsx（6）：置顶、紧急、重要、普通四种徽标与总数 `共 3 条`、发布人、精确请求参数；点击标题打开 Drawer 显示正文并关闭；未知优先级回退“普通”且空正文回退“暂无内容”；中英空态 `暂无通知` / `No notifications`；网络错误 `Alert` 断言包含本地化失败文案“通知加载失败，请检查网络后重试”+重试恢复；分页第 2 页请求。
- 集成流程测试（1 个文件，6 个用例）：`apps/parent/src/app/parentFlow.test.tsx`。使用自定义 wrapper（`I18nextProvider` + 单个 `MemoryRouter` 包裹 <App />，避免与 <App /> 内部 `AppProviders` 重复挂载 `FeedbackHost`）配合 vi.spyOn(apiClient, 'get') 按 URL 返回真实结构的 mock 响应，覆盖完整登录→懒加载首页→外壳退出清 5 键留语言、未登录深层链接重定向、basename="/parent/" 链接前缀。
- 共享层与 i18n 测试（3 个文件，22 个用例）：api.test.ts（8）、domain.test.ts（11）、parentLocale.test.ts（3，从仓库根 cwd 读取两份 parent.json 做键集合、ICU 签名与 format 实测、英文无汉字、无 `_one`/`_other`/`$t(` 等检查）。

测试清理约定：语言相关测试的 `afterEach` 先执行 Testing Library `cleanup()` 卸载组件，再 await changeAppLocale('zh-CN') 恢复默认语言，避免在已挂载组件上触发 locale 更新造成 act 警告；随后清理 localStorage 与 mocks。

### 8.2 i18n 静态检查与类型检查

```bash
node scripts/i18n_check.mjs --scope apps/parent/src
npx tsc -p apps/parent/tsconfig.json --noEmit
```

验收标准：

- node scripts/i18n_check.mjs --scope apps/parent/src 扫描 `apps/parent/src` 下 20 个非测试源文件（脚本默认排除测试文件），实测输出 `[i18n:check] Checked 20 source files: OK (0 violations)`、退出码 0：JSX 文本、JSX 字符串表达式、可见属性、`toast`/`dialog` 参数无硬编码中文，无 t(...) + 拼接。组件内中文逻辑匹配只允许出现在非 JSX 的 .ts 纯函数内部（如 domain.ts 的 `mapVerifyInvalidReason` 识别后端中文“过期”关键词并映射到语言 key），不会作为 UI 文案直接渲染。
- `apps/parent/tsconfig.json` 严格类型检查退出码 0、0 错误（覆盖 src 下所有页面与测试）。根目录全量 `tsc -p tsconfig.json --noEmit` 在多任务并行开发期可能包含教师端其他目录的瞬时错误，验收本应用时应过滤 `apps/parent` 路径确认其 0 错误，并以 tsc -p apps/parent/tsconfig.json 独立验证。

### 8.3 两种 base 构建验证与产物清理

通过 Node 子进程显式传 `env` 对象设置 `VITE_APP_BASE`（避免 Windows Git Bash MSYS 把 /parent/ 自动转换成 Windows 盘符路径）：

```bash
# 独立根 base 构建（VITE_APP_BASE 删除或设为 '/'）
node -e "const{spawnSync}=require('child_process');const env={...process.env};delete env.VITE_APP_BASE;const r=spawnSync(process.execPath,['node_modules/vite/bin/vite.js','build','apps/parent'],{env,stdio:'inherit'});process.exit(r.status||0)"

# 内嵌家长路径 base 构建（node 脚本中直接传字符串 '/parent/'，不经 shell 路径转换）
node -e "const{spawnSync}=require('child_process');const env={...process.env,VITE_APP_BASE:'/parent/'};const r=spawnSync(process.execPath,['node_modules/vite/bin/vite.js','build','apps/parent'],{env,stdio:'inherit'});process.exit(r.status||0)"
```

验证与清理步骤：

1. 根 base 构建成功后读取 apps/parent/dist/index.html，确认 <script> 的 `src` 与 <link rel="stylesheet"> 的 `href` 以 /assets/ 开头。
2. 内嵌 base 构建成功后读取 apps/parent/dist/index.html，确认所有 assets/ 引用都以 /parent/assets/ 开头（且不存在 /parent/parent/assets/）。
3. 两种验证完成后都删除构建产物目录 apps/parent/dist（可执行 node -e "require('fs').rmSync('apps/parent/dist',{recursive:true,force:true})"），确保工作树不遗留构建产物；确认未生成 junit-frontend.xml。
4. 构建输出可观察到 5 个页面各自拆成独立的懒加载 JS chunk（Round 1 实测未压缩体积约 3.65–5.96 kB/页，其中成绩页 chunk 因含全量循环拉取逻辑约 4.55 kB），主入口 chunk 因 React/Radix/i18next 库合并会触发 Vite 默认 500 kB 提示，属常规提示而非构建错误。

### 8.4 手工冒烟清单

1. 启动后端与前端开发服务器（根目录 `npm run dev:parent` 与后端 API），浏览器打开 http://localhost:5174/，确认自动跳到 /login 且地址栏无多余 /parent。
2. 分别输入空、7 位、含符号的 8 位码点“绑定孩子”，确认不发起网络请求且输入框下方出现对应中文提示；切到右上角 English 后提示与按钮即时变英文，localStorage.app_locale === 'en-US'。
3. 输入一个错误但格式合法的 8 位码，确认显示“家长码无效”且不跳页、`localStorage.parent_code` 为 null；连续多次错误后确认出现 429 对应的限流提示。
4. 输入教师端生成的有效家长码（如小写形式），确认提交中转圈禁用、成功后 toast 欢迎语并跳 /home，顶栏与孩子卡显示姓名/班级/学号，统计与最近 5 条成绩出现。
5. 在 /scores 切换学期（确认科目/考试筛选与页码被重置、以 `page_size: 100` 循环拉取新学期全量）、切换科目与考试类型并翻页，确认跨页科目也能在下拉中出现并被筛出、列表上方与 `Pagination` 总数都等于筛选结果条数、翻页不再发起 `/scores` 网络请求、均分为当前页切片非零分均分；在 /homework 与 /notifications 点击卡片与“查看详情”打开 Drawer 并按 Esc/关闭按钮关闭。
6. 点击右上角“退出绑定”，确认回到 /login，5 个会话键全部清空而 `app_locale` 保持退出前的值。
7. 单包模式验证（或 `vite preview` 配合 base 预览）：以 VITE_APP_BASE=/parent/ 构建后由后端 /parent/ 提供服务，访问 http://localhost:8001/parent/ → /parent/login → 登录进入 /parent/home，刷新 /parent/scores 仍返回 SPA HTML 而不是 404，静态 JS/CSS 从 /parent/assets/... 返回 200。

## 9. 常见修改指南

- 改页面字段或卡片布局：
  - 页面组件位于 apps/parent/src/features/<domain>/ 下对应 *Page.tsx，共享展示/计算逻辑放 `apps/parent/src/shared/domain.ts`（保持纯函数并补参数化测试）。
  - 若调整首页统计卡数量或字段，先确认后端 /stats 真实返回字段（`app/modules/parent/router.py` 的 `get_student_stats_by_parent_code`），在 `apps/parent/src/shared/types.ts` 更新 `ParentStatsResponse`，同步改 HomePage.tsx 与 HomePage.test.tsx。不要在没有满分依据时添加优秀率/及格率卡片。
- 加筛选项或改分页大小：
  - 若后端已有 query 参数：在 `ParentScoreListParams`（`apps/parent/src/shared/types.ts`）加字段，在 shared/api.ts 透传，在页面 state 与 `useEffect` 依赖中加入新筛选并重置 `page=1`；同时更新对应页面测试里对 `getXxx` 的精确参数断言（`toHaveBeenCalledWith` / `toHaveBeenLastCalledWith` 断言了完整对象，新增键会导致旧断言失败，需同步更新）。
  - 成绩页筛选与分页架构（不要退回只筛当前服务端切片）：`ScoresPage.tsx` 顶部常量 `SCORES_FETCH_PAGE_SIZE = 100`、`SCORES_MAX_FETCH_PAGES = 100` 控制全量拉取；`useEffect` 只依赖 `[parentCode, semester, reloadToken]` 把该学期全量拉进 `allScores`，科目/考试筛选直接用 `filterScoresByCriteria` 过滤全量 `allScores` 得到 `filteredScores`，再用 `PARENT_PAGE_SIZE` 做 `slice` 客户端分页，筛选项变化一律同时 `setPage(1)`。若调整后端全量拉取页大小或最大页数保护，需同步 `ScoresPage.test.tsx` 中 `{ page_size: 100 }` 调用参数与循环次数断言（含 100 页保护用例）。
  - 作业与通知页仍是服务端分页：若在作业/通知加服务端筛选参数，同样要进请求 `useEffect` 依赖并重置 `page=1`。修改 `PARENT_PAGE_SIZE`（当前 10）会同时影响成绩（客户端切片大小）与作业/通知（服务端 `page_size`）三页；作业/通知测试断言了服务端请求 `page_size: 10` 字面量，成绩测试断言了每页 10 条切片，改常量时需同步这些测试；首页最近 5 条由 `HOME_RECENT_SCORES_PAGE_SIZE` 独立控制。
- 改文案或新增文案：
  - 只编辑 `packages/i18n/src/locales/zh-CN/parent.json` 与 `packages/i18n/src/locales/en-US/parent.json`：保持扁平 key、两文件键集合完全一致、英文值不含汉字、插值统一用 `{var}`（复数需求直接用 ICU plural 写在同一 key 值里，不要新建 `_one`/`_other` 键，不要用 `$t(`，不要 t('a') + '...' 拼接）。
  - 组件中用 const { t } = useTranslation('parent') 后 t('camelCaseKey', { var: value }) 调用；若字面量 `t('newKey')` 少加了 JSON，parentLocale.test.ts 会直接失败。外壳标题/导航/语言/退出文案优先复用 `t('parent_shell:...')`，重试/关闭复用 `t('common:...')`，不要重复造键。修改 parent.json 不需要改 `packages/i18n/src/` 下任何代码。
  - 不要编辑 parent_shell.json、common.json、layout.json 或 `en-XA` 目录文件（跨域共享或伪语言由专门流程统一生成）。
- 改登录校验规则或会话键：
  - 校验规则改 domain.ts 的 `validateParentCode` 与 `PARENT_CODE_LENGTH`（以及 LoginPage.tsx 的 `maxLength`），同步 domain.test.ts 与 LoginPage.test.tsx。
  - 会话键名属于跨模块冻结契约（定义在 `apps/parent/src/app/guards.ts` 的 `PARENT_AUTH_STORAGE_KEYS`），必须与 `ParentGuard`、`ParentLayout` 同步改，不能只改页面，否则守卫读不到 code 或退出清不干净。
- 改路由或页面文件位置：
  - 页面文件路径与默认导出函数名受 `apps/parent/src/app/router.tsx` 的 `PARENT_ROUTE_MODULE_PATHS` 固定映射约束，移动文件会导致懒加载 glob 找不到模块。改 URL 路径需同时改 `PARENT_ROUTE_MODULE_PATHS`、`PARENT_PROTECTED_PATHS`（guards.ts）及对应测试。
- 改 API 地址或请求参数：
  - 只改 `apps/parent/src/shared/api.ts`，不要在组件里直接调 `apiClient` 或引入 axios。后端 URL 变更还需先确认后端 `app/modules/parent/router.py` 与基线快照 `tests/fixtures/api_and_model_baseline.json` 已同步更新。

## 10. 已知边界

1. 守卫是本地弱守卫：`ParentGuard` 只检查 localStorage 是否有 `parent_code`，不验证服务端有效性；已过期/被撤销的码进入受保护页后靠接口 403/404 错误卡片提示，不会自动清空会话跳回登录页（用户可手动点“退出绑定”或回登录页重新验证）。真正数据安全由后端按码过滤和限流保证。
2. 成绩拉取规模上限与均分口径边界：科目与考试类型筛选已改为对选定学期**全量成绩**的客户端筛选——`ScoresPage` 先按 `semester`、`page_size: 100` 递增 `page` 循环拉取全量（学期筛选为服务端筛选参数），因此跨页科目/考试类型都能完整出现在下拉选项与筛选结果中，`Pagination` 的 `total` 与列表计数也准确等于筛选结果条数；其已知边界在于全量拉取成本与上限保护：后端 scores 接口仅支持 `semester`、`page`、`page_size` 而不支持科目/考试类型服务端筛选，故首次进入、切换学期或点击重试时需串行请求完该学期所有服务端分页后才结束加载态（数据量很大时首屏等待与请求数随之增加），且受最大页数保护 `SCORES_MAX_FETCH_PAGES = 100` 限制（按 `page_size: 100` 理论最多收集 100 × 100 = 10,000 条，超过上限的极端记录量会被截断在已拉取部分）。此外，`ScoresPage` 的“平均成绩”卡沿用旧版口径，只对当前展示切片 `displayedScores`（当前这一页最多 10 条）的非零分求均分（`0` 分不计入均分样本），既不是当前筛选全集的均分，也不是全学期总均分。
3. 统计概览受后端口径约束：`total_exams` 是非空成绩记录条数而非去重考试场次；`attendance_rate` 只把 `present` 计为出勤（`late` 不计入分子）且无考勤记录时后端默认给 `100`；`stats` 当前不传 `semester`，统计为全量口径；后端不返回各科满分，所以无法展示得分率、优秀率或及格率，分数徽标颜色只是按固定分数线的视觉标签。
4. 作业归档未在后端查询排除：后端 homework 接口当前未过滤 `is_archived`，已归档作业仍可能出现在家长端列表中；前端只能依据 `due_date` 标“已截止/进行中”，不知道也不展示归档状态。
5. 通知只读且无未读状态：家长端不写 `notification_reads`，列表无“未读圆点/已读置灰”状态，打开 Drawer 查看详情不会通知后端。通知时间显示为 `formatDateTime`（含时分），比纯日期更细，但受浏览器本地时区影响。
6. 会话中途失效处理：登录后如果教师在另一处撤销或重置了家长码，当前已打开页面不会收到推送；已加载的数据在内存 state 中仍可看到，直到用户翻页/重试触发新请求失败或退出。敏感场景下教师撤销码只能阻止后续 API 读取，不能远程擦除家长浏览器已渲染的屏幕内容。
7. 家长码安全与共享设备：家长码等价于查询凭证，保存在 localStorage（非 HttpOnly Cookie），同源 XSS 或共用电脑未及时退出可能被他人读取；公共设备使用后应点击“退出绑定”。前端未做自动超时登出（会话可跨浏览器重启保留，直到手动退出或存储被清）。
8. 构建 chunk 体积：主入口 JS chunk 未做 `manualChunks` 拆分（超过 Vite 默认 500 kB 警告线），但 5 个业务页面已按需懒加载拆包；内网/常规宽带下加载影响可控，如需进一步优化属于全局构建配置议题（`apps/parent/vite.config.ts` 为共享骨架配置，不宜在本领域单独改动基础构建策略）。
9. 后端提示与国际化边界：后端 `detail`（如 404 `"家长码无效"`、403 `"家长码已过期"`、429 限流文案）目前是中文常量；本应用在登录页主动把 `valid:false` 的 `message` 映射为本地化 key、把 429 映射为 `rateLimitError`，从而保证英文模式不出现中文 toast/错误文案。受保护查询页的错误提示统一用本地化 `loadXxxError` 而不直接渲染 `error.detail`，因此英文界面也不会泄露后端中文 detail；代价是页面上看到的是概括性“加载失败/请重试”提示而非服务端具体原因字符串。

---

相关文档：[后端家长模块 API](../parent/README.md)
