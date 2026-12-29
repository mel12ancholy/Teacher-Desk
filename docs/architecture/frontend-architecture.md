# 前端架构

本文说明 Teacher Desk 2.0 前端 Monorepo（教师端 `apps/web` 与家长端 `apps/parent`）的共享包契约、路由与守卫、会话与状态分层、HTTP 解包、图表/Excel/表单/拖拽实现、别名规则、i18n 与「讲台松石」视觉约束，以及原 Vue 业务子组件到 React 的落点对应。国际化细则见 [国际化架构](i18n.md)，权限与数据口径见 [数据与权限](data-and-permissions.md)。

## 1. Monorepo 结构与依赖方向

根 `package.json` 声明 npm workspaces：`apps/*` 与 `packages/*`。包之间依赖严格单向：

```mermaid
flowchart LR
    WEB["@teacher-desk/web<br/>apps/web（教师端）"] --> UI["@teacher-desk/ui"]
    WEB --> SH["@teacher-desk/shared"]
    WEB --> I18N["@teacher-desk/i18n"]
    PAR["@teacher-desk/parent<br/>apps/parent（家长端）"] --> UI
    PAR --> SH
    PAR --> I18N
    UI --> SH
```

| 包 | 名称 | 入口与消费方式 | 导出契约摘要 | 依赖边界 |
|---|---|---|---|---|
| `packages/shared` | `@teacher-desk/shared` | `main`/`types`/`exports` 均指向 `./src/index.ts`（源码直接消费，Vite/Vitest 即时编译，无需预构建步骤） | `createHttpClient`、`HttpClient`、`HttpClientOptions`、`PageResult`（来自 `http.ts`）；`readExcelRows`、`downloadExcel`（来自 `excel.ts`） | 依赖 `axios ^1.7`、`xlsx 0.18.5`；**不得导入 React 组件、`@web/*`、`@parent/*` 或任何业务 feature** |
| `packages/i18n` | `@teacher-desk/i18n` | `./src/index.ts` 源码入口 | `SUPPORTED_LOCALES`、`AppLocale`、`LOCALE_STORAGE_KEY`、`i18n`、`initI18n`、`ensureI18nInitialized`、`detectInitialLocale`、`changeAppLocale`、`buildIcuResources`、`I18nProvider`；`formatDate`、`formatDateTime`、`formatNumber`、`formatPercent`、`useFormatters` | 依赖 `i18next ^27`、`i18next-icu ^2.7`、`intl-messageformat ^11`、`react-i18next ^18`，peer `react ^19`；语言包集中在包内 `locales/`，业务代码不各自维护 JSON |
| `packages/ui` | `@teacher-desk/ui` | `./src/index.ts` 源码入口，`sideEffects: false` | `cn`；表单控件（`Button`、`Input`、`Textarea`、`Select`、`Checkbox`、`Switch`、`RadioGroup`、`InputNumber`、`Label`、`FormField` 等）；容器与数据展示（`Card`、`PageHeader`、`Badge`、`Alert`、`Table`/`THead`/`TBody`/`TR`/`TH`/`TD`、`Pagination`、`Empty`、`LoadingState`、`Progress`、`Descriptions`、`Statistic`、`Tabs`）；浮层（`Dialog`、`Drawer`、`Dropdown`、`Avatar`、`FileUpload`）；反馈（`FeedbackHost`、`toast`、`confirmDialog`、`alertDialog`、`promptDialog`）；图表（`EChart`、`EChartProps`、`EChartsOption` 类型） | Radix primitives + `cva` + `clsx`/`tailwind-merge` + `sonner` + `echarts` + `lucide-react`；只依赖通用 UI 能力，可依赖 `@teacher-desk/shared`，不含具体教务业务文案与接口 |

两端入口一致：`main.tsx` 先 `await initI18n()`（初始化 i18next + ICU 插件与资源包），再挂载 React 根节点，外层包裹 `<BrowserRouter basename={import.meta.env.BASE_URL}>`。`base` 由 Vite 环境变量 `VITE_APP_BASE` 控制（默认 `/`；内嵌进 wheel 的家长端构建时设为 `/parent/`），因此同一份路由代码同时支持独立部署与 `/parent/` 子路径部署。

应用内部壳目录职责（教师端位于 `apps/web/src/app/`）：

| 文件（均在 `apps/web/src/` 下） | 职责 |
|---|---|
| `apps/web/src/app/router.tsx` | 显式 `ROUTE_MODULE_PATHS`（22 URL → `../features/.../*Page.tsx`）、`import.meta.glob('../features/*/*Page.tsx')` + `lazy` 懒加载映射 `routeLoaders`、`Suspense` 回退 `<LoadingState />`、`ProtectedRoute`、布局路由（`/` 下 index 重定向 `/dashboard`、`*` 重定向 `/dashboard`） |
| `apps/web/src/app/guards.ts` | 纯函数守卫 `routeAccessDecision(pathname, state)` 与 `ADMIN_REQUIRED_PATHS` 引用，返回目标跳转路径或 `null`（不执行副作用，便于 Vitest 直接单测） |
| `apps/web/src/app/navigation.ts` | `PAGE_REGISTRY`（19 项菜单/页面元数据）、`PROTECTED_ROUTE_PATHS`（21 个受保护路径）、`ADMIN_REQUIRED_PATHS`（6 个仅 admin 路径）、`ALL_ROUTES`（22 个 `RouteDescriptor`）、`NON_HIDEABLE_PATHS`（`['/dashboard', '/profile']`）、`ADMIN_ALWAYS_ACCESSIBLE_PATHS`（`['/page-access']`）、`ROLE_LABEL_KEYS`；`titleKey` 统一使用带 namespace 的完整键（如 `layout:menuDashboard`） |
| `apps/web/src/app/Layout.tsx` | 侧栏（展开 232px / 折叠 64px）、顶部栏、菜单过滤 `isMenuItemVisible`、语言切换 Select（在 DEV 或 `VITE_ENABLE_PSEUDO_LOCALE=true` 时附加 `en-XA` 选项）、用户下拉（个人中心 `/profile`、系统设置入口、退出登录）；挂载后 `useEffect` 拉取公开/系统设置与页面可见性；**自身不做路由跳转**，跳转由订阅 store 变化的 `ProtectedRoute` 响应完成 |
| `apps/web/src/app/authStore.ts` | zustand 会话与全局壳状态：token、当前用户、`isAdmin` 等派生布尔、`pageAccessLoaded`、`hiddenPages`、`systemSettings`；localStorage 持久化与登录/登出原子更新；通过 `registerUnauthorizedSessionReset` 向 HTTP 层单向注册会话重置回调（避免 store ↔ apiClient 循环 import） |
| `apps/web/src/app/apiClient.ts` | 教师端 HTTP 实例（`baseURL: '/api'`、`timeout: 10000`）、token 注入、401 会话清理与跳 `/login`、错误 toast 国际化映射 |
| `apps/web/src/app/providers.tsx` | `QueryClientProvider` + `I18nProvider` + 单次挂载全局 `FeedbackHost`；QueryClient 默认 `queries: { retry: false, refetchOnWindowFocus: false, staleTime: 30_000 }`、`mutations: { retry: false }` |

家长端 `apps/parent/src/app/` 对应文件为 `router.tsx`、`guards.ts`、`ParentLayout.tsx`、`providers.tsx`、`apiClient.ts`；跨页共享 API/类型/纯函数放在 `apps/parent/src/shared/`（`api.ts`、`domain.ts`、`types.ts`）。

## 2. 教师端 22 路由与访问控制

### 2.1 路由全表

下表 22 条 URL 与 `ROUTE_MODULE_PATHS`、`ALL_ROUTES` 完全一致；所有页面文件均为 `export default function XxxPage()`，以支持 `React.lazy` 默认导出契约。路径相对仓库根，位于 `apps/web/src/` 下：

| URL | 页面文件（`apps/web/src/` 下） | 页面标题（`title` 元数据 / i18n `titleKey`） | 守卫角色限制 | 菜单可见性（`inMenu` / 默认） | 页面可见性（`hidden_pages`）规则 | 核心功能与入口备注 |
|---|---|---|---|---|---|---|
| `/login` | `features/auth/LoginPage.tsx` | 登录 / `layout:login` | 公开；已登录访问被重定向 `/` | 不在侧栏（未入 `PAGE_REGISTRY`） | 不受 `hidden_pages` 影响 | 登录表单 + 系统名称/Logo（`/api/settings/public`）；登录成功后拉取 `/auth/me` 与页面配置 |
| `/dashboard` | `features/dashboard/DashboardPage.tsx` | 数据仪表盘 / `layout:menuDashboard` | 登录即可（三类角色） | `inMenu: true`（菜单恒显） | `routeAccessDecision` 硬编码豁免，永不因隐藏被拦 | 统计卡片、最近考试得分率/三率/进退步/临界生、超行分榜、最近未归档作业、最近成绩 |
| `/classes` | `features/classes/ClassesPage.tsx` | 班级管理 / `layout:menuClasses` | **仅 admin**（`ADMIN_REQUIRED_PATHS`） | `inMenu: true`，`adminOnly: true` | 仅 admin 可见；非 admin 列表也不展示 | 班级 CRUD；仍有学生时禁止删除（后端 400） |
| `/students` | `features/students/StudentsPage.tsx` | 学生管理 / `layout:menuStudents` | 登录即可（数据受班级范围限制） | `inMenu: true` | 可被角色隐藏 | 学生 CRUD、Excel 导入、家长码生成/批量生成/吊销 |
| `/seating` | `features/seating/SeatingPage.tsx` | 换座位 / `layout:menuSeating` | 登录即可 + 班级范围 | `inMenu: true` | 可被角色隐藏 | 拖拽排座、随机排序、Excel 导入导出、历史座次只读查看 |
| `/conduct-scores` | `features/conduct/ConductScoresPage.tsx` | 超行分记录 / `layout:menuConductScores` | 登录即可 + 班级范围 | `inMenu: true` | 可被角色隐藏 | 超行分汇总视图（按班级/学期筛选），汇总恒等于明细和 |
| `/conduct-details` | `features/conduct/ConductDetailsPage.tsx` | 超行分明细 / `layout:menuConductDetails` | 登录即可 + 班级范围 | `inMenu: false`（从汇总页进入） | 可被角色隐藏（注意：可通过直链/内部跳转访问，守卫按 `hidden_pages` 拦截） | 明细增删改，后端自动重算汇总 |
| `/scores` | `features/scores/ScoresPage.tsx` | 成绩管理 / `layout:menuScores` | 登录即可 + 班级范围 | `inMenu: true` | 可被角色隐藏 | 成绩 CRUD、Excel 批量导入、考试类型筛选、年级均分录入、按条件批量删除（班级必选） |
| `/attendance` | `features/attendance/AttendancePage.tsx` | 考勤管理 / `layout:menuAttendance` | 登录即可 + 班级范围 | `inMenu: true` | 可被角色隐藏 | 考勤记录、全班批量登记、Excel 导入导出、班级/学生统计、日历视图 |
| `/analysis` | `features/analytics/ScoreAnalysisPage.tsx` | 成绩分析 / `layout:menuAnalysis` | 登录即可 + 班级范围 | `inMenu: true` | 可被角色隐藏 | 考试报告 + 学生分析双 Tab；从成绩管理跳入时继承筛选条件 |
| `/users` | `features/users/UsersPage.tsx` | 用户管理 / `layout:menuUsers` | **仅 admin** | `inMenu: true`，`adminOnly: true` | adminOnly；后端同步校验 | 用户 CRUD、角色与班级分配、重置 10 位随机临时密码 |
| `/teachers` | `features/teachers/TeachersPage.tsx` | 任课教师 / `layout:menuTeachers` | 登录即可（写接口仅 admin） | `inMenu: true`（`adminOnly: false`） | 可被角色隐藏（不在 `ADMIN_REQUIRED_PATHS`） | 教师列表与详情人人可读；新增/修改/删除仅 admin（UI 隐藏写入口，后端强制 403） |
| `/subjects` | `features/subjects/SubjectsPage.tsx` | 科目管理 / `layout:menuSubjects` | 登录即可（标准科目与考试类型满分写仅 admin） | `inMenu: true` | 可被角色隐藏 | 标准科目、班级科目配置（`is_teaching` 与 `is_score_related` 独立）、考试类型满分三个面板；非 admin 可读，配置班级科目需班级范围 |
| `/semesters` | `features/semesters/SemestersPage.tsx` | 学期管理 / `layout:menuSemesters` | **仅 admin**（`ADMIN_REQUIRED_PATHS`） | `inMenu: true`，`adminOnly: true` | adminOnly；后端写同步 403 | 学期 CRUD 与默认学期初始化（2024-1…2025-2）；普通页面读学期列表仅需登录 |
| `/logs` | `features/logs/LogsPage.tsx` | 操作日志 / `layout:menuLogs` | **仅 admin** | `inMenu: true`，`adminOnly: true` | adminOnly；后端 3 个接口全为 admin | 日志多条件查询、详情与统计（含 IP / UA） |
| `/points` | `features/points/PointsPage.tsx` | 积分系统 / `layout:menuPoints` | 登录即可（规则/商品写仅 admin；加减分/兑换为教职工） | `inMenu: true` | 可被角色隐藏 | 积分统计、排行、规则/商品/兑换/流水管理 |
| `/points-display` | `features/points/PointsDisplayPage.tsx` | 积分展示 / `layout:menuPointsDisplay` | 登录即可 + 班级范围 | `inMenu: false`（投屏直链） | 可被角色隐藏 | 积分排行投屏展示 |
| `/settings` | `features/settings/SettingsPage.tsx` | 系统设置 / `layout:menuSettings` | **仅 admin**（`ADMIN_REQUIRED_PATHS`） | `inMenu: true`，`adminOnly: true` | adminOnly；后端写同步 admin-only | 系统名称 / Logo / 简介 / 版权 / 必应壁纸开关 |
| `/homework` | `features/homework/HomeworkPage.tsx` | 作业管理 / `layout:menuHomework` | 登录即可（写为教职工 + 班级范围） | `inMenu: true` | 可被角色隐藏 | 发布/编辑/归档/删除作业，截止状态标签，默认仅看未归档（`archived=false`） |
| `/notifications` | `features/notifications/NotificationsPage.tsx` | 通知中心 / `layout:menuNotifications` | 登录即可（写为教职工 + 本班范围守卫） | `inMenu: true` | 可被角色隐藏 | 通知发布、置顶、已读管理、未读计数；非 admin 只见全校+本班且只能改删自己创建的 |
| `/page-access` | `features/page_access/PageAccessPage.tsx` | 页面访问管理 / `layout:menuPageAccess` | **仅 admin**（`ADMIN_REQUIRED_PATHS`） | 不在 `PAGE_REGISTRY`；`Layout` 在 `isAdmin` 时**额外追加**菜单项 | 对 admin **始终豁免**（`isAdmin && pathname === '/page-access'` 硬编码放行） | 21 行 × 3 角色可见性矩阵；受保护单元格复选框 `disabled` 并强制提交 `is_visible: true` |
| `/profile` | `features/auth/ProfilePage.tsx` | 个人中心 / `layout:profile` | 登录即可 | 不在 `PAGE_REGISTRY`；从用户下拉「个人中心」进入 | `NON_HIDEABLE_PATHS` 在管理 UI 禁选；**但 `routeAccessDecision` 未对 `/profile` 硬编码豁免**（详见下方精确说明） | 修改本人姓名/电话/密码（旧密码校验，新密码 ≥6 位） |

根路径与兜底：`/` 下的布局 index 路由 `<Navigate to="/dashboard" replace />`，未匹配路径 `*` 同样重定向 `/dashboard`（若未登录则先被 `ProtectedRoute` 送到 `/login`）。

### 2.2 `routeAccessDecision` 精确判定顺序

`apps/web/src/app/guards.ts` 中 `routeAccessDecision` 按以下短路顺序返回跳转目标或 `null`：

1. 非 `/login` 路径且未登录（无 token）→ `/login`；
2. 请求 `/login` 且已登录 → `/`（再由 index 重定向到 `/dashboard`）；
3. 路径属于 `ADMIN_REQUIRED_PATHS`（`/classes`、`/users`、`/semesters`、`/logs`、`/settings`、`/page-access` 共 6 个）且非 admin → `/dashboard`；
4. `pathname !== '/dashboard'` 且 `pageAccessLoaded` 为真且 `hiddenPages.includes(pathname)` 且不满足 `isAdmin && pathname === '/page-access'` → `/dashboard`；
5. 否则返回 `null`（放行）。

`ProtectedRoute` 从 zustand 订阅 `token`、`isAdmin`、`pageAccessLoaded`、`hiddenPages`，用 `useMemo`/响应式计算决策并在非 `null` 时渲染 `<Navigate to={...} replace />`。

**页面可见性的精确边界（与旧 Vue 文档差异已按 2.0 源码核实）**：

- **硬限制 vs 软配置**：第 3 步是角色硬限制（前端守卫 + 后端接口双重校验）；第 4 步是 `page_access_configs` 驱动的软性隐藏，前端 `hidden_pages` 只是 UX 控制，**真正的数据安全边界在后端接口权限**，隐藏页面不等于授权控制。
- **`/profile` 不可隐藏的真实机制**：`NON_HIDEABLE_PATHS = ['/dashboard', '/profile']` 与 `isProtectedCheckbox`（`page_access/model.ts`）使管理页面上 `/profile` 和 `/dashboard` 对所有角色复选框禁用，`buildBatchConfigs` 恒为其提交 `is_visible: true`；但后端 `PUT /api/page-access` **不校验**非隐藏名单，`routeAccessDecision` 也只硬编码豁免 `/dashboard` 与 admin 的 `/page-access`。因此若绕过 UI 直接调用 API 把 `/profile` 设为 `is_visible=False` 并写入当前角色的 `hidden_pages`，守卫第 4 步会拦截 `/profile`。文档与后续维护者不得误以为前端守卫对 `/profile` 也有硬编码豁免。
- **`pageAccessLoaded` 初值与防闪烁**：`authStore` 初始化时 `pageAccessLoaded` 取决于 `localStorage.getItem('hidden_pages') !== null`（本地已有缓存时初始即为 `true`）；`fetchPageAccess()` 的 `finally` 会将其置为 `true`；登出 `logout()` 清除 4 个 localStorage 键并把 `pageAccessLoaded` 复位为 `false`。旧文档「本地配置未初始化前守卫绝不拦截」的说法在 2.0 中应理解为「`pageAccessLoaded` 为真才检查第 4 步，而本地缓存存在或首次请求结束都会使之为真」。
- **角色大小写差异**：后端 `app/core/permissions.py` 对 `role` 做 `.strip().lower()` 容错；前端 `authStore` 派生的 `isAdmin` 使用精确比较 `user?.role === 'admin'`（正常后端返回小写标准角色值，脏数据场景后端鉴权为准）。
- **`Layout` 菜单过滤 `isMenuItemVisible`**：`!inMenu` 不显示；`/dashboard` 恒显；`adminOnly` 需 `isAdmin && !hiddenPages.includes(path)`；其余需 `!hiddenPages.includes(path)`。`/page-access` 由 `Layout` 在 `isAdmin` 时无条件追加到菜单尾部，不受 `hidden_pages` 影响。

## 3. 家长端 5 路由与家长码机制

### 3.1 路由表

家长端使用独立的 `BrowserRouter`（`basename` 同样取 `import.meta.env.BASE_URL`，故内嵌模式下路由 pathname 为相对 `/parent/` 的子路径）：

| URL（独立开发端口下） | 内嵌单端口完整路径 | 页面文件 | 受保护（`ParentGuard`） | 功能与数据来源 |
|---|---|---|---|---|
| `/login` | `/parent/login` | `apps/parent/src/features/auth/LoginPage.tsx` | 否（公开路由，位于 `ParentGuard` 之外） | 输入 8 位家长码 → 校验并拉取学生信息 → 原子写入会话 → 跳 `/home` |
| `/home` | `/parent/home` | `apps/parent/src/features/overview/HomePage.tsx` | 是 | 学生与班级信息、统计概览（`/api/parent/student/{code}`、`/api/parent/stats/{code}`） |
| `/scores` | `/parent/scores` | `apps/parent/src/features/scores/ScoresPage.tsx` | 是 | 历次成绩列表与详情，**始终展示原始分**（`/api/parent/scores/{code}`） |
| `/homework` | `/parent/homework` | `apps/parent/src/features/homework/HomeworkPage.tsx` | 是 | 作业安排、科目与截止时间（`/api/parent/homework/{code}`） |
| `/notifications` | `/parent/notifications` | `apps/parent/src/features/notifications/NotificationsPage.tsx` | 是 | 学校 / 本班相关通知（`/api/parent/notifications/{code}`） |

路由兜底行为：

- `/` index 路由重定向到 `/login`（保持「无码先登录」的原语义）；
- 受保护的 4 条路径（`/home`、`/scores`、`/homework`、`/notifications`，见 `PARENT_PROTECTED_PATHS`）包在 `ParentGuard` + `ParentLayout` 下；`ParentLayout` 内的 `*` 兜底重定向到 `/home`；
- `parentAccessDecision(pathname, hasCode)`：非受保护路径（即 `/login`）**即使已有家长码也不强制跳 `/home`**，家长可停留在登录页换码；受保护路径无 localStorage `parent_code` 时跳 `/login`。

### 3.2 家长码凭证与 `?parent_code=` 核查结论

- **持久化键**：localStorage 键为 `parent_code`（以及会话资料 `student_name`、`class_name`、`student_id`、`class_id` 共 5 个键），语言键 `app_locale` 独立于会话。
- **登出清理范围**：`clearParentSession()` **只清除上述 5 个会话键**，刻意保留 `app_locale`，退出后界面语言不变；同时清除页面内存中的学生信息。
- **`?parent_code=` URL 参数核查结论（按 2.0 React 源码）**：对 `apps/parent/src/` 检索 `URLSearchParams`、`location.search`、`parent_code=` 均为零匹配——**当前 React 家长端不解析 URL `?parent_code=` 查询参数自动登录**。真实登录路径只有两条：
  1. 家长在登录页手动输入 8 位码（`normalizeParentCode` 去空白并转大写，`validateParentCode` 要求匹配 `^[A-Z0-9]{8}$`）；
  2. 已登录会话从 localStorage 读取 `parent_code` 自动恢复（`readParentCode()`）。
  凭证随后作为**路径参数**拼入 `/api/parent/verify/{code}` 等 6 个公开接口。若后续要支持扫码链接免输入直达，需要新增 `URLSearchParams` 解析逻辑并补充测试，不能假设现有代码已经支持。
- **防半会话原子写入**：登录流程先 `verifyCode(code)`（若返回 `valid: false`，按 message 是否含「过期」/expired 区分 expired 与 invalid 文案），再 `getStudent(code)` 成功确认学生存在后，一次性写入 5 个 localStorage 键并更新内存状态，避免「码已存但学生信息拉取失败」的半登录状态。
- **移动端优先与视觉**：`ParentLayout` 使用移动优先布局（内容最大宽度 `max-w-3xl`、底部固定 4 格导航、顶部展示当前孩子姓名与退出按钮），色彩沿用「讲台松石」令牌但更轻量清爽；家长端 URL 语言切换同样受 `@teacher-desk/i18n` 的 `?lang=` 检测支持（注意 `?lang=` 与 `?parent_code=` 是两回事，`?lang=` 由 i18n 模块统一处理）。

## 4. HTTP、状态分层与缓存

### 4.1 共享 HTTP 契约（`packages/shared/src/http.ts`）

`createHttpClient(options)` 基于 axios 创建实例，所有 feature `api.ts` 只能通过它或在其之上封装业务方法，不直接 import `axios` 发裸请求。契约要点：

- **请求拦截**：若 `options.getToken()` 返回非空 token，注入请求头 `Authorization: Bearer <token>`。
- **成功解包**：响应拦截器对 2xx 直接返回 `response.data`（即业务调用方 `await api.listX()` 拿到的已经是后端 JSON 本体，不再是 axios `AxiosResponse` 包装）。因此 feature 的 `api.ts` 用类型断言/泛型标注解包后的业务类型（如 `User`、`ScoreListResponse`）。
- **错误归一化**：非 2xx 时优先取 `response.data.detail`（非空字符串，FastAPI 标准错误格式），否则回退 `options.messages?.requestFailed`（默认 `'Request failed'`）作为 Error message；完全无 `response`（断网、超时、CORS 失败）使用 `options.messages?.networkError`（默认 `'Network error'`）。
- **401 处理顺序**：状态码 401 时先调用 `options.onUnauthorized?.()`，随后仍调用 `options.onError?.(err)`，最后 `Promise.reject` 原 axios error。调用方必须知道这个顺序：教师端 401 既会触发会话重置与跳登录，也会进入 `onError`（由会话跳转与去重标记兜底体验）。

### 4.2 教师端会话与 401 闭环

- `apiClient.ts` 创建实例：`baseURL: '/api'`、`timeout: 10000`（10 秒）、`getToken` 从 `localStorage.getItem('token')` 读取。
- `handleUnauthorized` 执行 session reset（触发 `authStore` 的 `logout` 清理 `token`、`user`、`system_settings`、`hidden_pages` 并复位 `pageAccessLoaded=false`），并跳转 `/login`；已在 `/login` 时不重复跳转，使用 `unauthorizedRedirectInFlight` 标志防止并发请求同时 401 造成多次跳转/toast。
- `authStore` 登录顺序：先写 `localStorage.token`（使紧接着的 `/auth/me` 请求能携带 token）→ 请求 `/auth/me` 获取完整用户 → 失败则恢复原 token 并抛错 → 成功后原子更新 zustand 状态并拉取系统设置与页面可见性。`logout` 同时复位所有派生布尔值。
- `onError` 将 `'Request failed'` 与 `'Network error'` 映射为 i18n 文案 `common:requestFailed`、`common:networkError` 后调用 `toast.error`，其他后端 `detail` 原样提示。

### 4.3 家长端 HTTP 差异

`apps/parent/src/app/apiClient.ts` 配置 `getToken: () => null`（家长端不使用 JWT），禁用全局错误 toast 与 401 自动跳登录，把异常包装为 `ParentApiError`（保留 `detail`、`status`、`data`）抛给页面：登录页据此区分无效码/过期码（HTTP 404/403 或 `valid:false`）、限流（HTTP 429 显示「请求过于频繁，请稍后再试」）与网络错误；已登录内页据此做内联错误态或清空会话回登录页。

### 4.4 三层状态划分

| 状态类型 | 存放位置 | 示例 | 规则 |
|---|---|---|---|
| 服务端状态（远端数据缓存） | TanStack Query v5（`useQuery` / `useMutation` / `queryClient.invalidateQueries`） | 学生列表、成绩列表、考试报告、字典数据（科目/班级/学期） | 查询键包含所有影响结果的筛选参数（class_id、semester、exam_type、分页等）；mutation 成功后精确失效相关 queryKey；全局默认 `retry:false`、`staleTime:30_000`、切回窗口不自动重拉 |
| 客户端会话/壳状态 | zustand（教师 `authStore`） / localStorage + hooks（家长） | token、当前用户角色、`hiddenPages`、`pageAccessLoaded`、侧栏折叠、当前 locale | 可持久化到 localStorage 的最小集合（token、user、system_settings、hidden_pages、app_locale、parent_code 会话 5 键）；不把所有列表数据塞进 zustand/localStorage |
| 局部 UI/表单状态 | 组件 `useState` / `useReducer` 或 feature 自定义 hook | 弹窗开关、表单草稿、选中的行、拖拽悬停坐标 | 弹窗表单草稿在打开时初始化、关闭即销毁；跨页筛选条件通过 URL 或页面 state 传递（如 `/scores` → `/analysis` 继承筛选） |

## 5. ECharts、Excel、表单与拖拽实现要点

### 5.1 ECharts（`packages/ui/src/charts/EChart.tsx`）

- 业务侧只传 `option`（`EChartsOption` 类型，在各 feature 的 `chartOptions.ts` 中纯函数构造），不直接调用 `echarts.init` 散落 DOM 生命周期代码。
- 容器宽度为 0 时（如未激活的 Tab、`display:none` 容器）延迟初始化，避免 echarts 以 0 宽画布初始化告警或渲染空白；监听 `ResizeObserver` 与 `window` resize 触发 `chart.resize()`。
- `option` 更新使用 `setOption(option, { notMerge: true })`（全量替换，防止切换考试/Tab 时残留旧系列）；组件卸载时 `dispose()` 释放实例与监听器。
- 无障碍与主题：图表配色取「讲台松石」调色板，折线/柱状系列避免只靠红绿区分语义（配合图例与标签）。

### 5.2 Excel（`packages/shared/src/excel.ts` + feature `excelSchema.ts`）

- `readExcelRows(file)` 用浏览器 `FileReader` 读取文件并 `XLSX.read` 解析，取**第一个 sheet**，`sheet_to_json({ defval: '' })` 返回对象数组（缺单元格补空串）。注意 SheetJS 对日期单元格可能返回序列号数字（如 `45658`），调用方必须在字段归一化阶段转换为 `YYYY-MM-DD` 或业务文本。
- `downloadExcel(rows, filename, sheetName)` 用 `XLSX.utils.aoa_to_sheet` 生成工作表并触发浏览器下载；工作表名非法字符 `[:\\/?*[\]]` 替换为 `_` 并截断到 31 字符；下载用 Blob/Object URL 并在 1000ms 后 `URL.revokeObjectURL`。
- 各 feature 的 `excelSchema.ts` 集中定义列映射（中文/英文表头别名）、类型解析与行级错误收集（返回可展示的行号+原因列表），页面只负责上传触发与结果弹窗（如 `ImportResultDialog.tsx`），不在 JSX 里写列映射逻辑。
- 座位表导出格式与导入模板保持往返兼容：导出的 Excel 可原样导入还原座位（`seating/excelSchema.ts`）。

### 5.3 表单与弹窗

- **组件选型**：复杂交互原语（Dialog、DropdownMenu、Switch、Tabs、RadioGroup、Checkbox、Label、Slot）用 Radix primitives 保证焦点圈定、Esc 关闭与键盘可达；`Select` 默认使用**样式化原生 `<select>`**（保留原生键盘/表单/可访问性，规避复杂 portal 定位与滚动裁剪 bug）；需要多选或搜索的简单场景用 checkbox 列表或原生 multiple（如 `MultiSelectDropdown.tsx`）。
- **校验分层**：前端 `validation.ts` / `logic.ts` 做必填、范围、格式即时校验（纯 TS 函数、同步返回错误消息 key 或文本），后端 FastAPI 校验为最终裁决（如成绩上限按后端 `resolve_full_score` 判定、学号班内唯一后端兜底）。
- **命令式反馈统一走 Promise API**（来自 `@teacher-desk/ui` 的 `feedback.tsx`，替代 Element Plus 的 `ElMessageBox` / `ElMessage`）：
  - `toast.success/error/warning/info(...)` 走 sonner；
  - `confirmDialog(options)` → `Promise<boolean>`（确认 `true`，取消 `false`）；
  - `alertDialog(options)` → `Promise<void>`；
  - `promptDialog(options)` → `Promise<string | null>`（确认返回输入串，取消返回 `null`）；
  - 由全局唯一的 `<FeedbackHost />` 渲染队列，页面卸载后仍能正常关闭；所有按钮/标题/消息文案必须传 i18n `t(...)` 结果，禁止硬编码汉字（CI `i18n:check` 的 `feedback-chinese` 规则强制）。

### 5.4 座位拖拽（原生 HTML5 DnD + 键盘等价操作）

- 位置：`features/seating/components/SeatGrid.tsx`、`UnseatedPool.tsx` 与纯逻辑 `seatMatrix.ts`。
- 实现：使用浏览器原生 HTML5 Drag and Drop（`draggable`、`onDragStart`、`onDragOver`（`preventDefault` 允许放置）、`onDrop`），**不引入第三方拖拽库**。
- 数据与纯函数分离：座次矩阵坐标换算、学生-座位映射、随机排座、行列合法性由 `seatMatrix.ts` 纯函数处理；组件只派发事件与调用 API。
- 可访问性：除拖拽外提供键盘/点击选中两个位置进行换位的等价交互，避免只能鼠标操作。
- 只读保护：历史日期（非今天）前端禁用拖动、保存与清空按钮；后端 `POST /api/seating/save` 与 `DELETE /api/seating` 同样强制只写 `date.today()`，双保险防篡改历史座次。

## 6. 导入别名规则

TypeScript 与构建/测试工具的别名配置分布如下：

| 配置位置 | 定义的别名 |
|---|---|
| 根 `tsconfig.json`（`npm run typecheck` 用） | `@web/* → apps/web/src/*`、`@parent/* → apps/parent/src/*`、`@teacher-desk/ui` / `@teacher-desk/shared` / `@teacher-desk/i18n` → 对应 `packages/*/src/index.ts` |
| `vitest.config.ts` | 与根 `tsconfig.json` 相同的 5 组别名（保证 Vitest 解析与 tsc 一致） |
| `apps/web/vite.config.ts` | 仅 `@web → ./src` 加三个 `@teacher-desk/*` 包别名（**不含 `@parent`**） |
| `apps/parent/vite.config.ts` | 仅 `@parent → ./src` 加三个 `@teacher-desk/*` 包别名（**不含 `@web`**） |

硬性规则：

1. **禁止使用模糊的 `@/*`**：两个 app 同处一个根 `tsconfig.json` 与同一个 Vitest 实例中，`@/*` 无法同时指向两个 `src`，会造成跨应用解析冲突。这也是 2.0 不沿用 Vue 单工程 `@/*` 习惯的直接原因（见 [ADR 0001](adr/0001-domain-monorepo-react-tailwind.md)）。
2. **跨目录引用本 app 代码用 `@web/...` 或 `@parent/...`**（如 `import { routeAccessDecision } from '@web/app/guards'`）；同 feature 内部近邻文件可用相对路径 `./logic`、`./components/XxxDialog`。
3. **严禁跨 app 引用**：`apps/parent` 不得 import `@web/...`，`apps/web` 不得 import `@parent/...`；两端复用代码的唯一合法位置是 `packages/`（通用 HTTP/Excel 放 `shared`，i18n/格式化放 `i18n`，通用 UI/图表/弹窗反馈放 `ui`）。注意业务组件不进共享包——各端业务差异大时宁可各自实现，也不把带具体接口的组件塞进 `ui`。
4. **共享包只通过包名引用**：应用代码写 `from '@teacher-desk/ui'`、`from '@teacher-desk/shared'`、`from '@teacher-desk/i18n'`，不写相对路径穿透 `../../../packages/ui/src/components/...`（包内跨子模块测试除外）。

## 7. i18n 与 Tailwind「讲台松石」视觉约束

### 7.1 样式与组件技术约束

- 全部样式使用 **Tailwind CSS v4 utility classes**（配合 `packages/ui/src/lib/utils.ts` 的 `cn()` 合并类名与变体），主题令牌通过 `index.css` 中的 CSS 变量与 `@theme inline` 暴露，不维护旧式 JS theme 配置文件。
- **零容忍遗留技术**：代码库不得新增任何 `.vue` 单文件组件、不得依赖 Element Plus 或其图标库、不得出现 `.el-` 开头的 CSS 类选择器或针对 `.el-` DOM 的覆盖样式、不得通过 CDN 引入外部字体或 CSS。测试/评审与全局 grep 均以此为准。
- 字体栈使用系统字体（中文无衬线回退到系统黑体/PingFang/微软雅黑等），保证离线内网可用、无外部网络请求阻塞渲染。

### 7.2 讲台松石 · 纸面工作台令牌

完整规范见 [视觉设计系统](ui-design-system.md)，核心令牌摘要（新页面必须沿用，不随意发明紫色渐变/玻璃拟态等通用模板风格）：

| 语义角色 | 色值 | 用途 |
|---|---|---|
| 侧栏底色 | `#17323A` | 教师端深色侧栏、品牌区 |
| 主色（松石绿） | `#0F766E` | 主按钮、选中态、重点强调、链接高亮 |
| 页面背景 | `#F3F6F5` | 工作台纸面底色 |
| 卡片/面板面 | `#FFFFFF` | 内容卡片、表格容器、弹窗 |
| 主文字 | `#1B2B2E` | 标题、正文 |
| 次文字 | `#5B6B70` | 说明、表头次要信息、占位辅助 |
| 边框/分隔线 | `#D8E2E0` | 卡片边框、表格分隔线、输入框默认边框 |
| 状态色 | success `#15803D`、warning `#B45309`、danger `#DC2626`、info `#2563EB` | 考试进步/退步、考勤状态、临界生、错误提示；配合浅底色 badge/alert |

布局与排版约束：

- 教师端侧栏展开宽度 232px、折叠 64px；内容区表格统一支持横向滚动（`overflow-x-auto`），列多时**不压缩换行破坏数值可读性**；数值、分数、排名列加 `tabular-nums` 等宽数字。
- 保留加载态（`LoadingState` / 骨架）、空态（`Empty`）、错误态（内联提示 + 重试）与成功/失败反馈，不只做「happy path」。
- 文案一律走 `t()`（带 namespace 前缀如 `scores:...` 或 `useTranslation('scores')` 下的局部 key），组件 props 中的标签（如 `PageMeta.title`）仅存 `titleKey` 用于渲染，中文 `title` 仅作为非渲染遗留元数据保留；具体规则与 AST 门禁见 [国际化架构](i18n.md)。

## 8. 原业务子组件对应表与模块内组件结构

### 8.1 关于「17 个业务子组件」的事实核对与 14 个组件落点

设计规格在标题中写「原 17 个业务子组件全部迁移到对应 feature `components/`」，但其下方逐名列出的清单与旧 `frontend/src/components/` 目录真实文件一致，均为 **14 个 `.vue` 子组件**（analysis 2 + attendance 4 + scores 4 + students 4）。本次迁移已将这 **14 个真实存在的旧组件全部落位为同名 `.tsx`**，同时把规格配套点名的 `useClassSubjects.js` 组合式函数与旧 `src/config/pages.js` 页面配置一并迁移（合计 16 个具名迁移单元；若将页面/布局壳统计口径并入旧说明中的「17」，本表不做无法核实的第 15–17 个虚构文件名，而以源码真实文件为准）。下表每个 React 目标文件均在 `apps/web/src/` 下且真实存在：

| 原 Vue 组件（旧 `frontend/src/components/` 下） | React 目标文件（`apps/web/src/` 下） | 归属 feature | 说明 |
|---|---|---|---|
| `analysis/ExamReport.vue` | `features/analytics/components/ExamReport.tsx` | `analytics` | 考试报告 Tab 主内容（核心指标、各科指标、分数段、雷达、名次进退步、临界生、本场满分设置入口） |
| `analysis/StudentAnalysis.vue` | `features/analytics/components/StudentAnalysis.tsx` | `analytics` | 学生分析 Tab 主内容（排名趋势、单科分析、薄弱科目、单科多人趋势入口） |
| `attendance/AttendanceAnalysisDialog.vue` | `features/attendance/components/AttendanceAnalysisDialog.tsx` | `attendance` | 班级/学生考勤统计与图表弹窗 |
| `attendance/AttendanceBatchDialog.vue` | `features/attendance/components/AttendanceBatchDialog.tsx` | `attendance` | 考勤批量登记/批量处理弹窗 |
| `attendance/AttendanceDayDialog.vue` | `features/attendance/components/AttendanceDayDialog.tsx` | `attendance` | 日历某日考勤明细查看与操作弹窗 |
| `attendance/AttendanceFormDialog.vue` | `features/attendance/components/AttendanceFormDialog.tsx` | `attendance` | 单条考勤新增/编辑表单弹窗 |
| `scores/GradeAverageDialog.vue` | `features/scores/components/GradeAverageDialog.tsx` | `scores`（不是 `subjects`） | 年级单科均分录入与查询弹窗（后端 `/api/scores/grade-averages`） |
| `scores/ScoreBatchDeleteDialog.vue` | `features/scores/components/ScoreBatchDeleteDialog.tsx` | `scores` | 按条件批量删除：条数预览（`/batch-count`）+ 二次确认 + 执行（`/batch-delete`），班级必选 |
| `scores/ScoreBatchImportDialog.vue` | `features/scores/components/ScoreBatchImportDialog.tsx` | `scores` | 成绩 Excel 导入预览、校验与批量提交 |
| `scores/ScoreFormDialog.vue` | `features/scores/components/ScoreFormDialog.tsx` | `scores` | 单条成绩录入/编辑（按科目与考试类型解析满分上限提示） |
| `students/ImportResultDialog.vue` | `features/students/components/ImportResultDialog.tsx` | `students` | Excel 导入结果明细（成功数、失败行号与原因列表） |
| `students/StudentBatchEditDialog.vue` | `features/students/components/StudentBatchEditDialog.tsx` | `students` | 学生批量编辑（配合 `batchEdit.ts` 纯逻辑） |
| `students/StudentBatchImportDialog.vue` | `features/students/components/StudentBatchImportDialog.tsx` | `students` | 学生 Excel 批量导入（模板下载、文件解析预览与提交） |
| `students/StudentFormDialog.vue` | `features/students/components/StudentFormDialog.tsx` | `students` | 学生新增/编辑表单（含班级、性别、任课教师等字段联动） |

配套非组件迁移物对应：

| 原 Vue 工程模块 | 2.0 React 落点 | 契约说明 |
|---|---|---|
| `useClassSubjects.js` composable | `apps/web/src/features/subjects/useClassSubjects.ts` | 保留班级科目缓存/加载与失效语义，以 TS hook 形式供科目管理与成绩科目筛选复用；另有成绩域专用 `features/scores/hooks/useScoreSubjects.ts` 处理 `is_score_related` 过滤 |
| `src/config/pages.js` 页面配置 | `apps/web/src/app/navigation.ts`（菜单/守卫元数据）+ `apps/web/src/features/page_access/model.ts`（可见性矩阵行模型与保护规则） | 元数据与页面访问业务模型分离，避免单一配置对象职责膨胀 |

### 8.2 其他 feature 内业务组件与 feature 标准结构概览

迁移过程中除上述 14 个原名迁移组件外，各 feature 还按交互内聚拆出了新的业务子组件（均位于所属 feature 的 `components/` 或本 feature 根下，不跨域乱放）：

| feature 目录（`apps/web/src/features/` 下） | 页面文件 | 主要子组件 / hooks / 纯逻辑文件 | 职责划分亮点 |
|---|---|---|---|
| `analytics` | `ScoreAnalysisPage.tsx` | `components/ExamReport.tsx`、`StudentAnalysis.tsx`、`MetricCard.tsx`、`MultiSelectDropdown.tsx`；`chartOptions.ts`、`logic.ts`、`errorDetail.ts`、`api.ts`、`types.ts` | 指标卡与多选下拉独立复用；ECharts option 集中纯函数构造；错误 detail 归一化提取 |
| `attendance` | `AttendancePage.tsx` | 4 个原 Dialog（见上表）；`calendar.ts`、`analysis.ts`、`chartOptions.ts`、`excelSchema.ts`、`logic.ts` | 日历矩阵、统计分析、Excel 列规则各自纯函数化 |
| `scores` | `ScoresPage.tsx` | 4 个原 Dialog（见上表）；`hooks/useScoreSubjects.ts`、`constants.ts`、`excelSchema.ts`、`logic.ts`、`errorDetail.ts` | 满分常量与后端常量对齐说明；科目过滤 hook 只取 `is_score_related` 科目 |
| `students` | `StudentsPage.tsx` | 4 个原 Dialog（见上表）；`batchEdit.ts`、`savedSearches.ts`、`validation.ts`、`excelSchema.ts` | 批量编辑差异提取、已存查询条件、表单校验均不塞在 JSX 中 |
| `subjects` | `SubjectsPage.tsx` | `components/StandardSubjectsPanel.tsx`、`ClassSubjectsPanel.tsx`、`ExamTypeFullScoresPanel.tsx`；`useClassSubjects.ts`、`constants.ts`、`validation.ts` | 一个页面三个职责面板拆开；`useClassSubjects` 复用加载与缓存 |
| `seating` | `SeatingPage.tsx` | `components/SeatGrid.tsx`、`UnseatedPool.tsx`；`seatMatrix.ts`、`excelSchema.ts` | 网格渲染、未入座池、矩阵纯运算、Excel 往返分离 |
| `conduct` | `ConductScoresPage.tsx`、`ConductDetailsPage.tsx` | `components/ConductDetailFormDialog.tsx`；`conductLogic.ts` | 一个域两个路由页面共享 `api.ts`/`types.ts`/`conductLogic.ts` |
| `points` | `PointsPage.tsx`、`PointsDisplayPage.tsx` | `components/AddPointsDialog.tsx`、`ExchangeDialog.tsx`、`ItemFormDialog.tsx`、`RuleFormDialog.tsx`；`pointsLogic.ts` | 积分管理四个弹窗独立，投屏页与管理页共享 API/类型 |
| `homework` | `HomeworkPage.tsx` | `components/HomeworkFormDialog.tsx`；`homeworkLogic.ts` | 截止状态与归档筛选逻辑集中在纯函数 |
| `notifications` | `NotificationsPage.tsx` | `components/NotificationFormDialog.tsx`；`notificationsLogic.ts` | 置顶/范围/已读展示逻辑集中，表单弹窗隔离 |
| `auth`、`classes`、`dashboard`、`logs`、`page_access`、`semesters`、`settings`、`teachers`、`users` | 各域 `*Page.tsx`（`auth` 含 `LoginPage.tsx` 与 `ProfilePage.tsx`） | 视规模含 `api.ts`、`types.ts`、`validation.ts` 或 `model.ts`、`utils.ts`、`format.ts`、`labels.ts`、`chartOptions.ts` 等 | 简单 CRUD 页不强行拆空目录；复杂矩阵（`page_access/model.ts`）与格式化（`logs/format.ts`）独立成纯模块 |

标准 feature 内部文件命名约定：

- `XxxPage.tsx`：**默认导出** `export default function XxxPage()`（`import.meta.glob` + `React.lazy` 依赖 default 导出）；一个文件一个页面组件。
- `api.ts`：只封装本域 HTTP 调用，函数命名为 `fetchXxx` / `listXxx` / `createXxx` / `updateXxx` / `deleteXxx` 等，返回解包后的 Promise 业务数据；不写 JSX、不弹 toast（toast 由页面/mutation 层决定或交给全局 `onError`）。
- `hooks/useXxx.ts`（或 feature 根下 `useXxx.ts`）：命名导出 `useXxx` hook，封装可复用的数据加载/本地状态组合（如 `useClassSubjects`）。
- `logic.ts` / `xxxLogic.ts` / `validation.ts` / `seatMatrix.ts` / `model.ts`：**零 React、零 DOM 副作用**的纯函数模块（Node/jsdom 均可直接单测），承载业务规则与数据变换。
- `components/XxxDialog.tsx`、`XxxPanel.tsx` 等：PascalCase 命名，承载局部交互与展示子组件。
- `types.ts`：本 feature 的 TypeScript 类型（尽量与后端 Schema 字段对齐，不重复定义后端已有的通用响应包装）。
- `errorDetail.ts`：将后端非 200 响应体（可能是字符串 detail、422 校验错误数组或嵌套对象）提取为可读字符串的纯函数。
- 测试文件就近放置：与源文件同目录，命名 `XxxPage.test.tsx`、`logic.test.ts`、`api.test.ts`（Vitest include 匹配 `packages/**`、`apps/**` 下的 `*.{test,spec}.{ts,tsx}`）。

## 9. 相关文档与功能链接

- [架构总览](overview.md)、[数据与权限](data-and-permissions.md)、[目录与命名规范](directory-conventions.md)、[国际化架构](i18n.md)、[测试与验收策略](testing.md)、[视觉设计系统](ui-design-system.md)
- 重点前端域 README：[认证与个人中心](../features/auth/README.md)、[用户](../features/users/README.md)、[学生](../features/students/README.md)、[成绩](../features/scores/README.md)、[成绩分析](../features/analytics/README.md)、[座位](../features/seating/README.md)、[页面访问配置](../features/page_access/README.md)、[家长端门户](../features/parent_portal/README.md)；完整 21 篇索引见 [文档总索引](../README.md)。
- 决策背景：[ADR 0001](adr/0001-domain-monorepo-react-tailwind.md)、[ADR 0003](adr/0003-i18n-and-versioned-delivery.md)。
