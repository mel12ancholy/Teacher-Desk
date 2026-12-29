# Teacher Desk 全栈领域化与 React/Tailwind 重构实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Teacher Desk 整体迁移为后端领域模块 + React 19/Tailwind CSS 双前端的 Monorepo，建立按功能目录组织的完整中文文档、i18n 工程体系、测试/覆盖率门禁和可自动验收的 GitHub 软件包 CI/CD。

**Architecture:** 后端保持 Python 包名 `app` 和全部 HTTP/数据库契约，内部按 `app/core/` 与 `app/modules/<domain>/` 分层；前端采用 npm workspaces，两个应用共享 `ui`、`shared`、`i18n` 三个 workspace 源码包。Python wheel 内嵌前端构建产物与 Alembic 迁移并通过 `teacher-desk` 单端口运行；同时输出可独立运行的两个前端 npm `.tgz` 和一键验收 ZIP，由 GitHub Actions 验证并在 `v*` 标签发布到 GitHub Releases。

**Tech Stack:** Python 3.10+/3.11、FastAPI 0.109、SQLAlchemy 2.0、Alembic、pytest/pytest-cov；React 19、TypeScript strict、Vite 6、Tailwind CSS v4、Radix UI、lucide-react、react-router-dom v7、zustand、TanStack Query、axios、ECharts、xlsx、i18next/react-i18next/i18next-icu/intl-messageformat、Vitest/Testing Library/jsdom；npm workspaces、GitHub Actions。

**Spec:** `docs/architecture/specs/2026-12-29-domain-monorepo-react-refactor-design.md`

## Global Constraints

- 产品版本统一 `2.0.0`（从旧 manifest `1.0.0` 按 SemVer 升 MAJOR）。根 `pyproject.toml`、根及各 workspace `package.json` 的 `version` 与 `CHANGELOG.md` 的 `[2.0.0]` section 保持一致；根 `package-lock.json` 通过构建/安装同步。
- **严禁执行 `git add`、`git commit`、`git tag`、`git push`**（bump-version 技能第 12–13 步显式不执行，因为用户只要求考虑技能且工作区含他人未提交改动）。计划中每个任务的收尾用指定测试和 `git diff --check` / `git status --short` 检查替代 commit 步骤。
- 不触碰或恢复用户已有改动：`.env.example`（modified）、`.trae/documents/统一配置改造与部署指南.md`（deleted）、`.workbuddy-ai/memory/2026-10-14.md` 与 `MEMORY.md`（deleted）。不读取输出或打包本地 `.env` 内容；不打包 `*.db`、`七下期末.xlsx`、`.venv`、`node_modules`、`tools/cpolar/`。
- 后端所有现有 `(method, path)` 路由对（迁移前快照在 `tests/fixtures/api_and_model_baseline.json`）与 26 张 ORM 表名集合保持完全一致；API 路径、状态码、响应字段、权限、限流、满分、级联、纯日期口径不变。固定依赖 `bcrypt==4.0.1`、`httpx==0.26.0`、`fastapi==0.109.0`、`pytest==9.1.1`。
- 最终源码不得依赖 `vue`、`vue-router`、`pinia`、`element-plus`、`@element-plus/icons-vue`、`@vitejs/plugin-vue`，不得残留 `.vue` 源码文件或 `.el-` 样式选择器；不得用占位页面或空按钮代替现有功能。
- 前端路径别名固定：`@web/*` → `apps/web/src/*`，`@parent/*` → `apps/parent/src/*`，workspace 包名 → 对应 `packages/*/src/index.ts`。禁止两个 app 各自使用含义冲突的 `@/*` 跨目录导入（feature 内部同目录/子目录用相对导入）。
- 所有可见前端文案使用 i18next/ICU（`t('key', { ... })` 或 `Trans`），禁止新增硬编码中文 JSX/表单属性/toast/dialog 文案及 `t(...) +` 拼接；`common` 命名空间由基础任务维护，领域专属文案只写本领域语言文件。
- 测试数据与文件互相独立；临时 venv、临时 SQLite、随机端口和子进程必须在 `finally`/`teardown` 清理。所有验收结果基于真实命令输出，不虚报通过数或覆盖率。
- 所有架构/功能/交付文档放 `docs/` 对应目录；根目录仅保留标准项目入口 `README.md`（Teacher Desk 专属）、`CHANGELOG.md` 和原有 `LICENSE`。界面文档为中文，CHANGELOG 条目按 bump-version 技能用英文。

## Review Focus

1. **未知 API 或静态资源请求被 SPA fallback 伪装成 200 HTML**：期望未知 `/api/*` 与缺失的 `/assets/*`、`/parent/assets/*` 文件返回 404，仅合法页面路由回退 `index.html`（Task 4 `test_unknown_api_and_missing_assets_return_404`）。
2. **安装 wheel 后在任意目录运行污染源码配置或弱密钥绕过**：期望 `teacher-desk` 在指定临时 data-dir 生成强随机 SECRET_KEY 和本地 SQLite，不读写仓库 `.env`；直接以弱密钥导入配置仍非零退出（Task 4 `test_cli_bootstrap_isolates_env_and_database` 与既有 `test_config_guard.py`）。
3. **纯日期跨时区偏移一天与旧 localStorage 页面配置误拦截深链**：期望 `YYYY-MM-DD` 在 `Pacific/Honolulu` 等负时区格式化仍为原日期；`pageAccessLoaded=false` 时深链不弹回，admin 永远可进 `/page-access`（Task 2 `test_pure_date_does_not_shift_across_timezones`；Task 5 `routeAccessDecision` 参数化测试）。
4. **部分页面迁移或路由注册表手误造成空导出/404**：期望全部注册路由的 lazy loader 都能解析出默认导出组件，且现有 22 个教师端路径与 5 个家长端路径全部存在（Task 15 `route-modules.test.ts` 和 `test_openapi_routes_match_baseline`）。
5. **翻译缺 key、ICU 占位符不一致或伪本地化破坏插值**：期望 `zh-CN`/`en-US` 键与 ICU 参数完全一致，所有消息可被 `intl-messageformat` 解析，`en-XA` 展开后变量仍能代入渲染（Task 2 i18n ICU/pseudo 测试与 Task 15 `npm run i18n:check`）。

---

## 文件与接口总览（执行前约定）

### 后端模块清单（20 个）

`auth, users, classes, students, subjects, teachers, semesters, scores, analytics, dashboard, attendance, seating, conduct, points, homework, notifications, parent, settings, logs, page_access`。每个目录放 `__init__.py`、`router.py`、`schemas.py`（有该域 schema 时）、`models.py`（有该域 ORM 时）、`service.py`（抽取纯逻辑/共享逻辑时）。

模型唯一归属：

- `users`: `User`, `UserRole`；`classes`: `Class`；`students`: `Student`, `Gender`；`subjects`: `Subject`, `ClassSubject`, `ExamTypeFullScore`
- `scores`: `Score`, `ExamFullScore`, `GradeSubjectAverage`；`attendance`: `Attendance`, `AttendanceStatus`；`semesters`: `Semester`；`logs`: `OperationLog`
- `points`: `PointRule`, `StudentPoint`, `PointRecord`, `PointItem`, `PointExchange`；`settings`: `SystemSetting`；`homework`: `Homework`
- `notifications`: `Notification`, `NotificationRead`；`seating`: `SeatingChart`；`conduct`: `SummaryConductScore`, `DetailConductScore`；`teachers`: `Teacher`；`page_access`: `PageAccessConfig`

Schema 归属按原类名映射：`auth` 拥有 `Token, TokenData, LoginRequest, ProfileUpdate`；`users` 拥有 `UserBase/UserCreate/UserUpdate/UserResponse` 和 schema `UserRole`；`classes` 拥有 `ClassCreate/ClassUpdate/ClassResponse`；`students` 拥有 `Student*` 和 schema `Gender`；`subjects` 拥有 `Subject*`、`ClassSubject*`、`ExamTypeFullScore*`；`scores` 拥有 `ScoreBase/ScoreCreate/ScoreUpdate/ScoreResponse/ScoreListResponse/ExamFullScoreUpsert`；`attendance` 拥有 `Attendance*` 和 schema `AttendanceStatus`；`dashboard` 拥有 `ClassRanking, DashboardStats, StudentRanking`；其余 `Semester*/OperationLog*/Point*/SystemSetting*/Seating*/Conduct*/Teacher*/Homework*/Notification*/PageAccess*/MyPageAccessResponse` 归同名域。`DashboardStats` 所需的 `ScoreResponse` 从 `scores.schemas` 显式导入。

### `packages/shared` 导出契约（`packages/shared/src/index.ts`）

```ts
export interface HttpClientOptions {
  baseURL?: string; timeout?: number
  getToken?: () => string | null
  onUnauthorized?: (error: unknown) => void
  onError?: (message: string, error: unknown) => void
}
export interface HttpClient {
  get<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T>
  post<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T>
  put<T = unknown>(url: string, data?: unknown, config?: AxiosRequestConfig): Promise<T>
  delete<T = unknown>(url: string, config?: AxiosRequestConfig): Promise<T>
  instance: AxiosInstance
}
export function createHttpClient(options?: HttpClientOptions): HttpClient
export interface PageResult<T> { items?: T[]; data?: T[]; total: number; page?: number; page_size?: number; [key: string]: unknown }
export function readExcelRows(file: File): Promise<Record<string, unknown>[]>
export function downloadExcel(rows: unknown[][], filename: string, sheetName?: string): void
```

HTTP 拦截器必须返回 `response.data`（`HttpClient` 四个方法据此返回解包后的 `Promise<T>`）；`detail` 字符串作为错误提示优先项，非 2xx 调 `onError`，401 调 `onUnauthorized`，网络错误给出 `onError`。

### `packages/i18n` 导出契约

```ts
export const SUPPORTED_LOCALES = ['zh-CN', 'en-US'] as const
export type AppLocale = 'zh-CN' | 'en-US' | 'en-XA'
export function initI18n(initialLocale?: string): Promise<typeof i18n>
export function detectInitialLocale(search?: string, stored?: string | null, browser?: string): AppLocale
export async function changeAppLocale(locale: AppLocale): Promise<void>
export function buildIcuResources(): Record<string, Record<string, Record<string, string>>> // 使用 import.meta.glob 自动聚合 locales/*/*.json，避免并行冲突
export function formatDate(value: string | Date, locale?: string): string
export function formatDateTime(value: string | Date, locale?: string, timeZone?: string): string
export function formatNumber(value: number, locale?: string, options?: Intl.NumberFormatOptions): string
export function formatPercent(ratio: number, locale?: string, fractionDigits?: number): string
export function useFormatters(): { locale: string; formatDate: typeof formatDate; formatDateTime: typeof formatDateTime; formatNumber: typeof formatNumber; formatPercent: typeof formatPercent }
export { i18n }
```

- locale JSON 为扁平 key，`i18next` 配置 `keySeparator: false`、`nsSeparator: ':'`、ICU 插件接管消息格式化；`i18n.t('namespace:key', vars)` 或 `useTranslation('namespace')` 后 `t('key', vars)`。
- 语言检测 key：`app_locale`；URL 参数 `?lang=` 优先并写入 localStorage；切换后更新 `document.documentElement.lang`。

### `packages/ui` 导出契约（源码本地组件，Tailwind 类名 + 最少 Radix）

- 表单：`Button`（`variant?: 'default'|'secondary'|'outline'|'ghost'|'destructive'|'link'`, `size?: 'sm'|'default'|'lg'|'icon'`, `loading?: boolean` + 原生 button props）、`Input`、`Textarea`、`Select`（原生 select props + `placeholder?: string` 自动插入 value 为空的 option，调用方传 `<option>` children）、`Checkbox`（原生 input checkbox props）、`Switch`（`checked`, `onCheckedChange`, `disabled?`, `id?`, `'aria-label'?`）、`RadioGroup`（`value`, `onValueChange`, `options: {value,label,disabled?}[]`, `direction?`）、`InputNumber`（`value: number | null`, `onChange(v: number | null)`, `min?`, `max?`, `step?`, `disabled?`, `placeholder?`）、`Label`、`FormField`（`label?`, `required?`, `error?`, `hint?`, `children`）。
- 容器与数据：`Card`（`title?`, `extra?`, `children`, `className?`, `noPadding?`）、`PageHeader`（`title`, `description?`, `actions?`）、`Badge`（`variant?: 'default'|'secondary'|'success'|'warning'|'destructive'|'outline'`）、`Alert`（`variant?: 'info'|'success'|'warning'|'error'`, `title?`, `children`）、`Table`（自动包横向滚动容器）、`THead`、`TBody`、`TR`、`TH`、`TD`（全部原生 table 元素 props，支持 colSpan/rowSpan/className/onClick）、`Pagination`（1-based `page`, `pageSize`, `total`, `onPageChange`, 可选 `onPageSizeChange`, `pageSizeOptions`）、`Empty`（`description?`, `action?`）、`LoadingState`（`text?`）、`Progress`（`value`, `max?`）、`Descriptions`（`items: {label, children}[]`, `columns?: 1|2|3|4`）、`Statistic`（`title`, `value`, `prefix?`, `suffix?`）、`Tabs`（`value`, `onValueChange`, `items: {value,label,content}[]`）。
- 弹层与交互：`Dialog`（`open`, `onOpenChange`, `title`, `description?`, `children`, `footer?`, `className?`）、`Drawer`（`open`, `onOpenChange`, `title`, `children`, `footer?`, `side?`）、`Dropdown`（`trigger`, `items: {label,onSelect,icon?,danger?}[]`）、`Avatar`（`src?`, `fallback`）、`FileUpload`（`accept?`, `onFileSelect(file: File)`, `hint?`, `buttonText?`）。
- 反馈与图表：`FeedbackHost`（挂载一次，包含 sonner Toaster 与 Promise 对话框宿主）、`toast`（re-export sonner）、`confirmDialog(options: {title: string; message: ReactNode; confirmText?: string; cancelText?: string; danger?: boolean}): Promise<boolean>`、`alertDialog(options: {title: string; message: ReactNode; confirmText?: string}): Promise<void>`、`promptDialog(options: {title: string; message?: ReactNode; defaultValue?: string; placeholder?: string; confirmText?: string; cancelText?: string}): Promise<string | null>`、`EChart`（`option: EChartsOption`, `height?: number|string`, `className?`）。`packages/ui` 内默认按钮文案使用 `useTranslation('common')`，不硬编码中文。
- 测试辅助：`tests/frontend/setup.tsx` 导出 `renderWithProviders(ui, { route?, locale?, queryClient? }?)` 包装 MemoryRouter、QueryClientProvider、I18nextProvider（用 `initI18n` 初始化测试实例）与 `FeedbackHost`。若组件内部直接渲染原生 `<Link>`/`<a>`，调用方按路由需求传 wrapper。

### 路由与页面文件契约

`apps/web/src/app/router.tsx` 通过显式映射保存 `{ path, load: () => import('../features/.../XxxPage.tsx') }` 的 lazy 路由（使用 `lazy` + `<Suspense>`），并通过 `guards.ts` 纯函数 `routeAccessDecision(input)` 做守卫判定。页面文件路径固定：

| URL | 文件（相对 `apps/web/src/`）与默认导出 |
|---|---|
| `/login`, `/profile` | `features/auth/LoginPage.tsx`、`features/auth/ProfilePage.tsx`（或各自命名默认导出，统一每个页面 `export default function`） |
| `/dashboard` | `features/dashboard/DashboardPage.tsx` |
| `/classes` | `features/classes/ClassesPage.tsx` |
| `/students` | `features/students/StudentsPage.tsx` |
| `/seating` | `features/seating/SeatingPage.tsx` |
| `/conduct-scores`, `/conduct-details` | `features/conduct/ConductScoresPage.tsx`、`ConductDetailsPage.tsx` |
| `/scores` | `features/scores/ScoresPage.tsx` |
| `/attendance` | `features/attendance/AttendancePage.tsx` |
| `/analysis` | `features/analytics/ScoreAnalysisPage.tsx`（内部使用同目录 `components/ExamReport.tsx`、`StudentAnalysis.tsx`） |
| `/users` | `features/users/UsersPage.tsx` |
| `/teachers` | `features/teachers/TeachersPage.tsx` |
| `/subjects` | `features/subjects/SubjectsPage.tsx` |
| `/semesters` | `features/semesters/SemestersPage.tsx` |
| `/logs` | `features/logs/LogsPage.tsx` |
| `/points`, `/points-display` | `features/points/PointsPage.tsx`、`PointsDisplayPage.tsx` |
| `/homework`, `/notifications` | `features/homework/HomeworkPage.tsx`、`features/notifications/NotificationsPage.tsx` |
| `/settings`, `/page-access` | `features/settings/SettingsPage.tsx`、`features/page_access/PageAccessPage.tsx` |

家长端默认导出页面：`apps/parent/src/features/auth/LoginPage.tsx`、`overview/HomePage.tsx`、`scores/ScoresPage.tsx`、`homework/HomeworkPage.tsx`、`notifications/NotificationsPage.tsx`，URL 对应 `/login`、`/home`、`/scores`、`/homework`、`/notifications`。

---

### Task 1: Monorepo 清单、Python 包配置与依赖安装

**Files:**
- Create: `pyproject.toml`, `package.json`, `tsconfig.json`, `vitest.config.ts`, `.npmrc`（如需要），各 `packages/*/package.json` 与 `apps/*/package.json`（完整 dependencies/scripts）
- Modify: `.gitignore`（增加 `release-dist/`、`build/`、`.package-staging/`、`.package-cache/`、`app/static/`、`coverage/`、`*.egg-info/`、`.pytest_cache` 已有等，保留现有用户忽略规则；不动 `.env.example` 与 `.env`）
- Test: `tests/test_packaging_manifest.py`

**Interfaces:**
- Consumes: 现有 `requirements.txt` 运行时锁定版本。
- Produces: npm workspaces `apps/web` (`@teacher-desk/web`)、`apps/parent` (`@teacher-desk/parent`)、`packages/ui` (`@teacher-desk/ui`)、`packages/shared` (`@teacher-desk/shared`)、`packages/i18n` (`@teacher-desk/i18n`)，全部 version `2.0.0`；Python 包名 `teacher-desk`、版本 `2.0.0`、script `teacher-desk = "app.cli:main"`。根 npm scripts：`dev`、`dev:api`、`dev:web`、`dev:parent`、`build`、`typecheck`、`test`、`test:coverage`、`i18n:extract`、`i18n:check`、`i18n:pseudo`、`check:docs`、`check:versions`、`build:package`。根 TS paths 映射 `@web/*`、`@parent/*` 和三个 workspace 包名（或五个包名，包括三个）。

- [ ] **Step 1: 写失败的清单测试**
  - 在 `tests/test_packaging_manifest.py` 测试 `pyproject.toml` 的 `project.name == 'teacher-desk'`、`version == '2.0.0'`、console script、setuptools package-data 包含 alembic mako/versions 和 static，dependencies 含全部锁定运行时依赖且 pytest 在 dev extra。
  - 测试根与 5 个 workspace `package.json` 版本均为 `2.0.0`，`workspaces` 为 `["apps/*", "packages/*"]`，两个 app 的 dependencies 不含 `vue`/`element-plus`/`pinia`，包含 `react`、`react-dom`、`tailwindcss`（devDeps 可）。
- [ ] **Step 2: 运行确认失败**：`.venv/Scripts/python.exe -m pytest tests/test_packaging_manifest.py -q`，预期 `pyproject.toml` 不存在失败。
- [ ] **Step 3: 写入 manifest、TS/Vitest 基础配置并安装依赖**
  - Python dev extra：`pytest==9.1.1`、`pytest-cov>=5,<7`、`build>=1.2,<2`、`PyYAML>=6,<7`。
  - npm devDeps（根）：`typescript ^5.7`、`vite ^6.0`、`@vitejs/plugin-react ^4.3`、`tailwindcss ^4.0`、`@tailwindcss/vite ^4.0`、`vitest ^2.1`、`@vitest/coverage-v8 ^2.1`、`jsdom ^25`、`@testing-library/react ^16`、`@testing-library/jest-dom ^6`、`@testing-library/user-event ^14`、`@types/react ^19`、`@types/react-dom ^19`、`@types/node ^22`。
  - 运行时包：React/`react-dom ^19`、`react-router-dom ^7`、`zustand ^5`、`@tanstack/react-query ^5`、`axios ^1.7`、`echarts ^5.6`、`xlsx 0.18.5`、`lucide-react ^0.468`；UI 包：`sonner ^2`、`clsx ^2.1`、`tailwind-merge ^2.6`、`class-variance-authority ^0.7`、`@radix-ui/react-dialog ^1.1`、`@radix-ui/react-tabs ^1.1`、`@radix-ui/react-dropdown-menu ^2.1`、`@radix-ui/react-switch ^1.1`、`@radix-ui/react-slot ^1.1`；i18n 包：`i18next ^27`、`react-i18next ^18`、`i18next-icu ^2.7`、`intl-messageformat ^11`（若 peer 限制允许；否则用符合 peer 的最新 10/11）。各 workspace `package.json` 使用 `"type": "module"`、package `exports`/`main` 指向 `./src/index.ts`，依赖间以 `"*"` workspace 协议或 npm 可识别的 `"*"`（npm 10 对 `"workspace:*"` 在 pack staging 会剥离，但安装阶段 npm 支持 `"workspace:*"`；统一使用 `"*"` 最简单，npm workspaces 自动链接本地包）。
  - 更新 `requirements.txt` 注释指向 `pyproject.toml` 但保持锁定行不变。执行 `.venv/Scripts/python.exe -m pip install -e ".[dev]"` 与根目录 `npm install`（确认生成唯一根 `package-lock.json`，网络 TLS 环境警告不忽略命令退出码）。
- [ ] **Step 4: 运行确认通过**：清单测试 PASS；`npm ls --depth=0` 无 error。
- [ ] **Step 5: 范围检查**：`git diff --check -- .gitignore requirements.txt`，不执行 git commit。

### Task 2: 共享包 `shared`、`i18n`、`ui` 与基础测试

**Files:**
- Create: `packages/shared/src/{index.ts,http.ts,excel.ts}` + 测试
- Create: `packages/i18n/src/{index.ts,i18n.ts,format.ts}`、`packages/i18n/src/locales/zh-CN/{common,layout}.json`、`packages/i18n/src/locales/en-US/{common,layout}.json` + 测试
- Create: `packages/ui/src/index.ts`、`packages/ui/src/lib/utils.ts`、`packages/ui/src/components/*.tsx`（按组件职责分文件，不把全部组件塞入单文件）、`packages/ui/src/charts/EChart.tsx`、`packages/ui/src/feedback/*` + 测试
- Create: `tests/frontend/setup.tsx`、`tests/frontend/test-utils.ts`（仅确有需要时）
- Modify: `vitest.config.ts`（environment jsdom、setupFiles、alias、coverage v8 thresholds 初值）

**Interfaces:**
- Consumes: Task 1 已安装依赖。
- Produces: 上方“文件与接口总览”列出的 `shared`、`i18n`、`ui` 全部导出签名；`common` 语言 key 至少含 `appName, save, cancel, confirm, delete, edit, create, add, search, reset, export, import, importExcel, exportExcel, actions, status, type, name, date, all, none, yes, no, close, loading, empty, pleaseSelect, pleaseInput, operationSuccess, operationFailed, deleteSuccess, saveSuccess, deleteConfirm, required, back, refresh, view, detail, submit, total, items, page, prev, next, language, zhCN, enUS, logout, profile, changePassword` 及必要错误文案（英文对应准确翻译）。`layout` key 含侧边栏/顶栏/角色标签/个人中心/系统设置/修改密码/退出登录等，由 Layout 使用。

- [ ] **Step 1: 写失败测试（先覆盖核心边界）**
  - `http.test.ts`：自定义 axios adapter 返回 `{ code: 0 }` 时 `client.get` resolve 为该对象本身而非 `{data:...}`；400 响应 `detail: '错误详情'` 触发 `onError('错误详情', ...)`；401 触发 `onUnauthorized`；网络异常触发网络错误提示且不泄露堆栈给 toast。
  - `i18n.test.ts`：ICU `{count, plural, one {# item} other {# items}}` 与 `{name}` 在 zh-CN/en-US 正确渲染；遍历所有 locale JSON 用 `IntlMessageFormat` parser 校验语法并比较两语言变量名/ICU 类型集合一致；`?lang=en-US` 优先于 localStorage；纯日期 `'2026-06-30'` 在模拟 `Pacific/Honolulu` 格式化不包含 29 日（测试直接断言格式化输出中年月日与原值一致且不调用 UTC 偏移构造）。
  - `ui.test.tsx`：Button loading/disabled、Input onChange、Select placeholder、Dialog open/footer 按钮、Pagination 页码回调、Switch 回调、confirmDialog 确认返回 true/取消 false、promptDialog 返回输入文本与取消 null、EChart mock `echarts.init` 后 unmount 调用 dispose（`vi.mock('echarts')` 或 spyOn）。
- [ ] **Step 2: 运行 `npx vitest run packages` 确认因模块缺失失败。**
- [ ] **Step 3: 实现三个共享包**
  - 纯 TS 代码不依赖 Vue。`FeedbackHost` 使用模块级事件队列/订阅分发 Promise resolver，组件卸载安全清理，禁用时按钮不可重复提交。
  - `Select` 原生元素样式统一 `h-9 rounded-md border border-input bg-background px-3 text-sm ...`；`Table` 支持 `whitespace-nowrap` 默认表头、行 hover；Dialog 使用 Radix Portal/Overlay/Content 并设置可访问标题。
  - `formatDate`：若字符串匹配 `^(\d{4})-(\d{2})-(\d{2})$`，用 `new Date(Number(y), Number(m)-1, Number(d))` 本地构造后 `Intl.DateTimeFormat`；若含时间/时区再按 Date 解析。
- [ ] **Step 4: 运行 `npx vitest run packages` 全部 PASS；`npx tsc -p tsconfig.json --noEmit` 对已有包源码无错。**
- [ ] **Step 5: 范围检查**：确认无 `.el-` 字符串和中文硬编码 UI 文案。

### Task 3: 后端按领域迁移 core/modules/models/schemas 并建立路由/表基线测试

**Files:**
- Create: `app/core/{__init__.py,config.py,database.py,security.py,permissions.py,ratelimit.py,dependencies.py}`
- Create: `app/modules/<20 domains>/{__init__.py,router.py,...}`（models/schemas/service 按归属拆分）
- Create: `app/models/__init__.py`, `app/schemas/__init__.py`（先删除同名 `.py` 文件再建同名目录）
- Modify: `tests/conftest.py` 与现有 tests 中的 `app.database/auth/permissions/ratelimit` 导入改到 `app.core.*`（`from app.models import ...` 继续通过聚合包可用）；`app/main.py` 暂时改从新模块路径导入 router（静态/CLI 在 Task 4 完成）
- Delete after verification: `app/routers/`、`app/auth.py`、`app/database.py`、`app/permissions.py`、`app/ratelimit.py`、`app/scoring.py`、`app/services.py`、`app/config.py` 旧单文件（先更新 `tests/test_config_guard.py` 为 `import app.core.config`）
- Test: `tests/test_architecture.py`（新建，读取已落盘 `tests/fixtures/api_and_model_baseline.json`）

**Interfaces:**
- Consumes: 旧后端行为与 `tests/fixtures/api_and_model_baseline.json`（139 个 method/path 对，26 张表）。
- Produces: `app.modules.<domain>.router.router` 共 20 个 `APIRouter`；`app.core.dependencies.get_accessible_class_ids(user: User, db: Session) -> list[int]`；`app.core.security` 暴露原 `auth.py` 全部函数；`app.modules.scores.service` 暴露原 `app/scoring.py` 全部函数（含 `_exam_date_key` 等原内部函数以免原 scores router 引用丢失）；`app.modules.logs.service.LogService`；`app.models` 导出全部原模型/枚举类；`app.schemas` 兼容导出全部原 Schema 类。应用内部禁止从 `.router` 跨域导入。

- [ ] **Step 1: 写失败架构测试 `tests/test_architecture.py`**
  - `test_openapi_routes_match_baseline`：导入 `app.main.app`，提取 routes 中有 `.methods` 且 method 非 HEAD/OPTIONS 的 `(method.lower() or upper 统一与 fixture 一致)` 集合，断言与 fixture 的 139 对完全相等（fixture 保存时用小写方法名或统一函数）。同时断言 `/api/` 路径集合完全相等。
  - `test_all_26_tables_registered`：`sorted(Base.metadata.tables) == fixture['tables']`。
  - `test_domain_directories_and_import_boundaries`：20 个模块目录均有 `router.py`；不存在 `app/routers`；扫描所有 `app/**/*.py` 源码，不允许出现 `from app.routers` 或从兄弟模块 `.router` 导入（正则 `app\.modules\.\w+\.router` 仅允许出现在 `app/main.py`）。
- [ ] **Step 2: 运行确认失败**（新路径不存在）。
- [ ] **Step 3: 机械迁移后精确改 imports，保持函数体不变**
  - 移动 core 文件；从旧 classes router 把 `get_accessible_class_ids` 函数移到 `app/core/dependencies.py`（classes router 通过 import 使用，避免函数重复定义）。
  - 用一次性 Python AST 脚本拆分旧 `models.py`/`schemas.py`：按上述归属映射用行偏移提取每个 ClassDef（含 decorator 起始行、排除跨类孤儿函数；若有模块级 `model_config` 或公共常量保留在必要文件），写入各域文件并生成聚合 `__init__.py`；`dashboard/schemas.py` 显式导入 `ScoreResponse`。执行前备份原文到内存/`.cache/backend-original/`（不入 git，完成后删除 `.cache` 临时物）。
  - 把 20 个旧 router 移到 `app/modules/<d>/router.py`，用 AST 位置重写全部 `ImportFrom`（含函数体内 import 和多行括号 import）：`app.database -> app.core.database`、`app.config -> app.core.config`、`app.auth -> app.core.security`、`app.permissions -> app.core.permissions`、`app.ratelimit -> app.core.ratelimit`、`app.scoring -> app.modules.scores.service`、`app.services -> app.modules.logs.service`、`app.models` 多名称按模型归属拆成多行 `from app.modules.<owner>.models import ...`、`app.schemas` 同理按 Schema 归属拆行、`app.routers.classes get_accessible_class_ids` → `app.core.dependencies`。
  - 更新 `main.py` 显式 `from app.modules.<d>.router import router as <d>_router` 并按原顺序 `include_router`，保留 `Base.metadata.create_all` 和 `seed_standard_subjects`（确保导入 `app.models` 聚合包后再 `create_all`）。测试 `import` 在旧缓存模块干扰时用新 Python 子进程验证。
- [ ] **Step 4: 运行 `.venv/Scripts/python.exe -m pytest tests -q`**：40 个原有测试 + 新增架构测试全部 PASS；若原 conftest 改 core 导入，额外跑 `python -c "import app.config"` 旧路径测试已改 canonical 后通过。
- [ ] **Step 5: 删除被替代旧实现文件并复跑 pytest 确认无残留引用**；扫描确认除 `app/main.py` 外无 `.router` 跨域 import。

### Task 4: 可安装后端配置、Alembic 内嵌、初始化 CLI 与单端口 SPA 托管

**Files:**
- Move: `alembic/` → `app/alembic/`（含 `env.py`、`script.py.mako`、`versions/*.py`）；修改根 `alembic.ini` `script_location = app/alembic`
- Create: `app/bootstrap.py`, `app/cli.py`, `app/core/spa.py`（或 `app/main.py` 内部小类，独立文件更清晰）
- Modify: `app/core/config.py`（env_file/data-dir 解析）、`app/main.py`（`create_app(static_dir=None)` + 条件静态挂载）、`run.py`（薄兼容入口，保留参数与可选 cpolar 逻辑或移 cpolar 辅助到 `app/cli.py`/`tools`）
- Modify: `alembic.ini`、`app/alembic/env.py`、`start-backend.bat`
- Test: `tests/test_cli_and_packaging.py`, `tests/test_config_guard.py`（路径核对）

**Interfaces:**
- Consumes: `app.models` 聚合注册、`app.modules.*`。
- Produces:
  - `app.bootstrap.init_database(reset: bool = False, with_xlsx: bool = True, xlsx_path: str | Path | None = None, seed_defaults: bool = True, data_dir: str | Path | None = None) -> None`
  - `ensure_runtime_env(data_dir: Path, env_file: Path | None = None, backend_port: int = 8001, frontend_port: int = 3000, parent_port: int = 5174) -> Path`（放在 `app/runtime.py` 或 `app/bootstrap.py` 但**不得 import `app.core.config` 顶层**，先写 env 再设 `os.environ['TEACHER_DESK_ENV_FILE']`，CLI 在调用它之后才 import config/main）
  - `app.main.create_app(static_dir: str | Path | None = None) -> FastAPI`；默认 static_dir 为 `Path(__file__).parent / 'static'`。返回模块级 `app`。
  - `app.cli:main(argv: list[str] | None = None) -> int | None`，支持旧参数 `--reload --host --port --init-only --reset-db --no-xlsx` 加 `--data-dir --env-file --xlsx --no-seed --no-ui`；`python run.py` 直接委托 `cli.main()` 且默认 `data_dir = 仓库根目录`（根 `python run.py` 行为兼容）。安装后的 `teacher-desk` 默认 `data_dir = Path.cwd()`。
  - 默认 uvicorn 工厂字符串用 `"app.main:app"`（reload 需 import string）或 programmatic `uvicorn.run(app, ...)`（非 reload 时传 app 实例以兼容参数化 static_dir；reload 时用 `"app.main:app"` 并通过环境变量 `TEACHER_DESK_DATA_DIR`/`TEACHER_DESK_ENV_FILE` 传递）。

- [ ] **Step 1: 写失败测试 `tests/test_cli_and_packaging.py`**
  - `test_unknown_api_and_missing_assets_return_404`：创建临时 `static/web/{index.html,assets/a.js}` 与 `static/parent/{index.html,assets/p.js}`（index 引用对应 assets URL）；`TestClient(create_app(static_dir=tmp))` 断言 `/health` JSON 200、`/` 返回 web HTML、`/dashboard` 与 `/login` 返回 web HTML、`/assets/a.js` 200、`/parent/` 与 `/parent/scores` 返回 parent HTML、`/parent/assets/p.js` 200；`/api/definitely-missing` 为 404 且非 HTML，`/assets/missing.js` 与 `/parent/assets/missing.js` 为 404；`/docs` 为 200 HTML。同时路由 method/path 集合仍与 baseline 完全一致（使用 mount 而非新增 catch-all API 路由，`GET /` 原 handler 条件返回 FileResponse 或 JSON）。
  - `test_cli_bootstrap_isolates_env_and_database`：子进程以临时 cwd 调用 `python -m app.cli --init-only --data-dir <tmp> --no-xlsx`（PYTHONPATH 仅测试期间指向源码，模拟 cwd 外运行），断言 `<tmp>/.env` 生成且 SECRET_KEY 长度 ≥64、不在弱密钥集合、`DATABASE_URL` 指向 `<tmp>` 下 SQLite 文件；再次运行幂等成功；仓库根 `.env` 修改时间/内容哈希前后不变。另模拟生成的 env 用 `alembic current`（程序化 ScriptDirectory）断言为 head。
  - 测试默认有静态目录参数时不影响无内嵌静态目录时 `GET /` 返回 JSON。
- [ ] **Step 2: 运行确认失败。**
- [ ] **Step 3: 实现**
  - `app.core.config.Settings.model_config.env_file` 读取 `os.environ.get('TEACHER_DESK_ENV_FILE')` 或 `Path.cwd()/'.env'`；默认 SQLite URL 若 env 未给 DATABASE_URL 则为 `sqlite:///{Path.cwd()/'ddclass.db'}`（仓库根运行不变）。弱密钥守卫逻辑保留；测试设置环境变量优先于 `.env`。
  - `app/alembic/env.py` 不再硬编码 `parents[2]` 插入 `sys.path` 导致安装环境混淆；仅在仓库源码 `alembic.ini` 场景确保项目根可导入，脚本位置与 URL 由程序化 Config 或环境变量给出；保留 `ALEMBIC_DATABASE_URL` 优先、SQLite `render_as_batch`。
  - `bootstrap.py` 吸收旧 `run.py` 的 `_alembic_state`、`init_database` 和种子函数：程序化 `AlembicConfig()` + `set_main_option('script_location', str(Path(app.__file__).parent / 'alembic'))` + `set_main_option('sqlalchemy.url', database_url)`。种子账号/科目/学期/班级逻辑保持原值；Excel 路径由参数传入，不从 wheel 内读。
  - `ensure_runtime_env` 原子写 `.env`（临时文件 replace），权限 `chmod(0o600)`（Windows 忽略不支持异常），默认 `SERVER_IP` 可写 `127.0.0.1` 或沿用探测函数（写 localhost/127.0.0.1 更稳妥避免探测失败），默认密码种子不变并打印改密提示。
  - `SPAStaticFiles(StaticFiles)` 覆写 `get_response(path, scope)`：捕获/检查 404 响应，若请求相对路径属于 `assets/` 或含扩展名的静态文件、或首段为 `api`/`docs`/`redoc`/`openapi.json`/`health`，返回原 404；否则返回 `index.html` 的 `FileResponse`。在 `create_app` 末尾依次 `app.mount('/parent', SPAStaticFiles(directory=...), name='parent-spa')` 和 `app.mount('/', SPAStaticFiles(directory=web_dir), name='web-spa')`（仅对应 index.html 存在时）。根路由 handler 检查 `web_index.exists()` 返回 FileResponse，否则原 JSON（保证 `/` 路由 path/method 不增删）。`/openapi.json` 在 mount 之前由 FastAPI 路由处理，unknown `/api` 被 SPA 类拦截返回 JSONResponse(status_code=404)。
- [ ] **Step 4: 运行 `.venv/Scripts/python.exe -m pytest tests -q` 全部通过；另用临时 venv 构建/安装一次本地 wheel 或在 `python -m build --wheel` 后解包检查 package-data 脚本（正式 build_release 在 Task 15 端到端跑）。**
- [ ] **Step 5: 清理 `run.py` 旧文档路径引用为 `docs/delivery/...`，确保 `python run.py --help` 正常。**

### Task 5: 前端应用骨架、认证状态、导航守卫、Layout、i18n 工具与测试夹具

**Files:**
- Create: `tsconfig.json` 完善 app paths、`apps/web/{index.html,vite.config.ts,start-frontend.bat}`、`apps/web/src/{main.tsx,index.css,vite-env.d.ts}`、`apps/web/src/app/{App.tsx,providers.tsx,router.tsx,guards.ts,navigation.ts,authStore.ts,Layout.tsx,apiClient.ts}`
- Create: `apps/parent/{index.html,vite.config.ts,start-parent.bat}`、`apps/parent/src/{main.tsx,index.css,vite-env.d.ts}`、`apps/parent/src/app/{App.tsx,providers.tsx,router.tsx,apiClient.ts,ParentLayout.tsx}`（家长页面 lazy 映射按总览文件路径）
- Create: `scripts/dev.py`, `scripts/i18n_extract.mjs`, `scripts/i18n_check.mjs`, `scripts/build_pseudolocale.mjs`（生成 `packages/i18n/src/locales/en-XA/` 各 namespace JSON）
- Test: `apps/web/src/app/{guards.test.ts,authStore.test.ts,navigation.test.ts}`, `scripts/__tests__/` 或 `tests/frontend/scripts.test.ts`（i18n AST 检查器）

**Interfaces:**
- Consumes: Task 2 包契约。页面 lazy 映射与页面文件契约总览完全一致，不静态 import 尚未完成的页面文件（router 用 lazy loader 显式路径映射，TypeScript 对字符串字面量 dynamic import 在文件未齐时会报错，故本任务 router 使用 Vite `import.meta.glob('../features/*/*Page.tsx')` 映射表 key 解析 loader，最终 Task 15 测试逐个 await loader 验证模块存在且 default 为函数）。
- Produces:
  - `routeAccessDecision(input: { path: string; isLoggedIn: boolean; isAdmin: boolean; pageAccessLoaded: boolean; hiddenPages: string[] }): string | null`：返回应跳转的路径或 null（放行）。规则完全对应旧 `router.beforeEach`。
  - `useAuthStore`：state `token`, `userInfo`, `systemSettings`, `hiddenPages`, `pageAccessLoaded`, `isAdmin`, `isClassTeacher`, `isTeacher`；actions `login(username,password): Promise<UserInfo>`, `logout()`, `fetchPageAccess()`, `fetchSystemSettings()`, `setUserInfo(data)`, `isPageVisible(path): boolean`。login 使用 `FormData` 调 `/auth/login`，再取 `/auth/me`（或 profile）、设置 localStorage，拉 system settings + page access。`fetchSystemSettings` 用解包后的 `apiClient.get('/settings/public')` 直接赋值（不再取 `.data`）。
  - `PAGE_REGISTRY` 与 `ALL_ROUTES`：沿用旧 `PAGE_REGISTRY` 19 项 `inMenu/adminOnly` 语义（不在菜单的 `/page-access` 菜单展示与旧版核对：旧 Layout 菜单若含独立页面访问入口，读取旧 `Layout.vue` 1–250 行确保菜单可见性一致；`adminOnly` 仅 6 个旧管理员页面或核对旧 router `requiresAdmin` 6 个 `/classes,/users,/semesters,/logs,/settings,/page-access`，以旧 router 为准，禁止把 `/teachers` 等误标 adminOnly——旧 `PAGE_REGISTRY` 把 `/teachers` 标 adminOnly 但 router 未标，文档记录这一旧不一致并保持旧实际行为：router adminOnly 以旧 router 6 页为准，菜单过滤按旧 Layout 行为核对）。
  - `apiClient` 教师端：token getter 从 localStorage 或 authStore，401 清理会话 localStorage 并跳 `/login`（开发单端口同样路径），错误 toast 使用 i18n fallback。
  - 家长 `apiClient`：无 JWT 要求（若 localStorage 有 token 也不影响公开接口），错误拦截 reject `detail` 或 Error 并保持旧视图 catch 能读到错误信息。
  - `scripts/dev.py`：用 `sys.executable run.py --reload` 与 npm（Windows `npm.cmd`）`-w @teacher-desk/web run dev`、`-w @teacher-desk/parent run dev` 并行；任意子进程提前非零退出或 Ctrl+C 时终止全部子进程（Windows 用 `CREATE_NEW_PROCESS_GROUP`/Ctrl+C 或 taskkill 子进程树，POSIX 用 start_new_session + killpg）。支持 `--help`。

- [ ] **Step 1: 写失败测试**
  - `guards.test.ts` 参数化覆盖 Review Focus #3：未登录访问 `/students` → `/login`；已登录访问 `/login` → `/`；非 admin 访问 6 个 adminOnly 页 → `/dashboard`；`pageAccessLoaded=false` 且 hiddenPages 含 `/scores` 时访问 `/scores` → `null`（放行）；`pageAccessLoaded=true` 时 → `/dashboard`；admin 访问 hidden `/page-access` → `null`；admin 访问 hidden `/dashboard`（异常脏配置）行为明确：不可隐藏页面始终放行。
  - `authStore.test.ts`：mock `apiClient`，login 后 localStorage `token/user/system_settings/hidden_pages` 正确，`fetchSystemSettings` 设置 `document.title`，logout 清理全部四项且状态复位。
  - `navigation.test.ts`：路径唯一、22 个教师端受保护路由键齐全、`/dashboard` 与 `/profile` 在不可隐藏集合。
  - i18n 脚本测试：临时源码含 `<button>保存</button>`、`t('knownKey')`、`t('a') + t('b')` 时 check 返回非零并指出文件行号；纯 `t('knownKey', { name })` 无告警；extract 不覆盖已有 key。
- [ ] **Step 2: 运行 `npx vitest run apps/web/src/app tests/frontend/scripts.test.ts` 确认失败。**
- [ ] **Step 3: 实现骨架、脚本和 Layout**
  - Layout 迁移旧 `Layout.vue` 视觉与功能（深色可折叠侧边栏、logo/系统名、菜单图标、用户下拉：个人中心/退出、修改密码入口若旧版有 modal 则完整迁移、页面访问配置拉取与隐藏页二次跳转、breadcrumb/页面标题、背景图设置若有读取旧 `Login/Layout` 核对）。所有菜单标题走 `t` 或 translation key 映射：为菜单注册表增加 `titleKey`（同时保留 `title` 中文元数据供非 React 测试/兼容；渲染时必须用 `t(titleKey)`，避免 i18n lint 把静态注册表中文报错则注册表标记为协议白名单或只存 key 与英文调试名）。
  - `router.tsx` 每个 lazy 组件外层 `<Suspense fallback={<LoadingState/>}>`，守卫组件在渲染阶段用 `<Navigate to={redirect} replace />` 或 effect navigate；隐藏页跳转逻辑使用 `routeAccessDecision` 结果。
  - `scripts/i18n_check.mjs` 导出纯函数 `checkSources(files: {filePath, text}[], resources)` 便于测试，CLI 模式读取磁盘退出码；识别用户可见中文正则 `[\u4e00-\u9fff]` 检查 JSXText 与指定 JSXAttribute 字符串/模板、toast/dialog 调用第一参数。白名单：资源 JSON、`*.test.*`、`scripts/`、`docs/`、Excel 列名映射文件 `**/excelSchema.ts`（仅允许导出 Excel 中文列名协议映射，不允许组件通用 UI 文案借白名单绕过）。支持跨行参数 AST 位置准确行号。
  - 伪语言生成脚本从 `en-US/*.json` 扫描 ICU 文本段（大括号深度 0 的文本，保持 `{...}` 原样）重复/填充常见拉丁字符并包 `⟦...⟧`，保留 plural/select `#` 符号，输出可 JSON.parse 的语言文件。`packages/i18n/src/index.ts` 在 `VITE_ENABLE_PSEUDO_LOCALE` 或 DEV/TEST 时包含 `en-XA` 资源（`import.meta.env` 在 vitest 可用）。
- [ ] **Step 4: 运行上述 Vitest、`node scripts/i18n_check.mjs`（当前已有包源码无新增违规）与 `python scripts/dev.py --help`。**
- [ ] **Step 5: `npx tsc -p tsconfig.json --noEmit` 当前文件无错（若 glob key 索引类型导致 PageProps 报错，为 `lazy` loader 写显式 `as Promise<{default: ComponentType}>` 转换）。**

### Tasks 6–13: 并行迁移教师端领域切片（React + Tailwind + i18n + 测试 + 模块文档）

**并行纪律（所有子任务强制）：**
- 只能创建/修改本任务列出的 `apps/web/src/features/<domain>/**`、本任务领域对应的 `packages/i18n/src/locales/{zh-CN,en-US}/<ns>.json`、`docs/features/<domain>/**` 和本任务列出的测试文件。**禁止修改** `packages/ui/**`、`packages/shared/**`、`packages/i18n/src/index.ts`（或 locale 聚合代码）、`apps/web/src/app/**`、根 manifests、其他领域文件。
- 若缺少通用 UI 控件，用已有 `packages/ui` 组件或在**本 feature `components/` 内**组合 Tailwind 元素实现，不私改共享包。若发现共享包 bug，记录到最终报告中由主代理统一修，不自行改共享文件。
- 所有页面组件必须 `export default function XxxPage()`，文件名严格按总览契约，路由集成无需再改 router。
- 每个 feature 的 HTTP 调用全部放本 feature `api.ts`（可分成 `api/` 目录按子资源拆分但导出入口统一），组件内只 import `./api` 或 feature hooks；禁止组件内裸 `axios`、禁止直接拼 `/api` fetch；HTTP client 从 `@web/app/apiClient` 导入教师 `apiClient`。
- 页面局部表单状态用 `useState`；服务端数据可用 TanStack Query `useQuery/useMutation` + queryClient.invalidateQueries，或显式 `useEffect` + async load 函数；搜索/分页/筛选参数与原 Vue 完全一致；组件卸载后异步 setState 安全；对话框关闭重置临时表单。
- 文案全部从本领域 namespace JSON 或 `common` key 读取：`const { t } = useTranslation('<domain>')`，跨域通用按钮 `useTranslation('common')` 或 `t('common:save')`。每个本领域 namespace 同时编写完整 `zh-CN/<ns>.json` 和 `en-US/<ns>.json`（完整英文翻译，非复制中文），ICU 参数一致；Excel 导入模板表头中文映射放 `excelSchema.ts`（协议不随界面语言变化），界面上的下载/导入提示走 i18n。
- 权限按钮显示/禁用、角色判断与旧版一致；保留 URL query 联动（如 `/scores` 跳 `/analysis` 带筛选参数用 `useSearchParams`）、localStorage 本地保存筛选项/列设置（若旧版有）、打印/全屏投屏行为、拖拽排座和历史只读、Excel 导出列名/文件名与导入模板行为、ECharts 全部图表（雷达/折线/柱状/饼图）与 ResizeObserver/dispose。
- 每个领域文档 `docs/features/<domain>/README.md` 使用统一中文模板（职责与边界、入口与角色、代码地图、API 表、数据模型与口径、前端交互/状态流、跨模块依赖、测试与验收、常见修改指南、已知边界），路径必须对应 Task 3/本任务真实文件，不写 Vue/Element Plus 旧路径。若某领域同时包含多个后端/前端子块（如 conduct 含 summary/details、points 含 display），在同一篇文档内分节清楚列出。

**每个并行任务统一 TDD 步骤模板（在各任务内实例化为具体测试）：**
1. 写 feature api 参数序列化测试、纯状态/校验逻辑测试与关键页面/组件 Testing Library 测试（happy、空数据、400 detail 错误展示、权限隐藏/禁用、分页或筛选参数、复杂分支如历史只读或临界生计算展示）。运行 `npx vitest run <本任务测试路径>` 确认未实现时失败。
2. 实现 `api.ts`、types、hooks/components、页面、两个语言 JSON 与模块 README。
3. 运行 `npx vitest run <本任务测试路径>`、`node scripts/i18n_check.mjs --scope <本任务目录>`（若脚本仅支持全量，运行全量但忽略其他并行目录未完成期间错误，最终全量必须通过；实现者至少保证本任务目录单独 AST 检查无违规）、`python scripts/check_doc_links.py`（脚本若 Task 15 才建，则在 Task 15 统一验证链接）。`npx tsc -p tsconfig.json --noEmit` 在本任务代码无新增错误（并行未完成模块由 glob 路由屏蔽）。
4. 检查页面清单与原 Vue `<script setup>` 中的每个函数/按钮/弹窗逐项对应，列出完成核对清单；不 commit。

具体任务切片与领域测试要点：

- [ ] **Task 6: `auth`（Login/Profile）、`users`、`page_access`、`logs`**
  - 参考旧 `frontend/src/views/{Login,Profile,Users,PageAccess,Logs}.vue` 与后端同名 router/schemas、旧 Login 的 Bing 背景/公共设置加载。
  - `auth` 含 `/login` 系统名/Logo/背景、账号密码登录错误与 loading、登录后跳 `/`；`/profile` 改姓名/电话/密码需旧密码，保存后同步 `setUserInfo`；`users` CRUD/角色班级分配/重置密码弹窗显示 10 位随机新密码可复制/删除确认；`page_access` 按角色勾选、保护 dashboard/profile 与管理员 page-access、保存后刷新当前页配置；`logs` 多维筛选/分页/统计卡。
  - 测试：`authStore` 集成登录页跳转、profile 旧密码校验提示、非 admin 重置密码接口不显示入口、PageAccess 保护项不可取消、Logs 日期筛选参数。
  - namespace：`auth, users, page_access, logs`；文档同名 4 个目录。

- [ ] **Task 7: `classes`、`students`、`teachers`**
  - 参考旧 `Classes.vue`、`Students.vue`（含大量裸 axios 改为本 feature api）、`Teachers.vue` 与 students 4 个子组件（StudentFormDialog、StudentBatchEditDialog、StudentBatchImportDialog、ImportResultDialog）+ `useClassSubjects`（若 students 用则放 students 或共享本 feature hooks，subjects 自己的 hook 由 Task 8 放 subjects，避免跨任务文件依赖：Task 7 在 students 内部写本页所需 hook）。
  - 保持班级内学号唯一提示、学生导入模板与解析、失败明细导出、批量编辑字段、家长码单个/批量生成、重置确认与吊销、导出学生名单、保存筛选条件 prompt（用 `promptDialog`）；教师被引用不可删提示与在职状态确认。
  - 测试：学生新增/编辑 payload、导入解析列映射与失败导出数据、家长码生成/吊销调用参数、班级删除确认、教师状态切换 API 参数；组件级弹窗表单测试至少覆盖学生表单校验和批量编辑。
  - namespace：`classes, students, teachers`；文档同名 3 个目录。子组件放 `features/students/components/` 与 `features/teachers/`（如有）。

- [ ] **Task 8: `subjects`、`semesters`、`settings`**
  - 参考旧 `Subjects.vue`、`Semesters.vue`、`Settings.vue`、`components/scores/GradeAverageDialog.vue`（注意 GradeAverageDialog 归 Task 9 scores；Task 8 只管 Subjects 内的考试类型满分 Tab）以及 `composables/useClassSubjects.js` → `features/subjects/useClassSubjects.ts`。
  - Subjects 三 Tab：标准科目 CRUD（改名同步提示、引用删除 400 提示）、班级科目配置（授课开关 `is_teaching` 与成绩相关 `is_score_related` 独立、选择教师）、考试类型满分配置（科目×类型、保存覆盖与删除回落说明）。Semesters CRUD + init + 有超行分明细删除 400 提示。Settings 公开设置/批量保存、Logo base64/文件读取（核对旧 Settings.vue 图片处理方式，保持一致）、登录页标题/Logo 同步更新 `system_settings` 与 document.title、Bing 壁纸开关/预览若存在完整保留。
  - 测试：`useClassSubjects` 过滤与加载、两类开关独立提交、满分设置 payload、学期初始化确认、设置表单批量保存并刷新 authStore settings。
  - namespace：`subjects, semesters, settings`；文档同名 3 个目录。

- [ ] **Task 9: `scores`**
  - 参考旧 `Scores.vue` 与 `components/scores/` 全部 4 个子组件（含 `GradeAverageDialog.tsx`）以及后端 `scores.py`、`scores/service.py` 满分口径。子组件放 `features/scores/components/`。
  - 保留筛选（班级必选联动、学期、科目、考试类型、考试日期、学生/学号关键词）、考试类型选项、年级均分卡（未选科目不显示；选中显示最近一场录入值或待录入及快捷入口；无匹配科目处理）、分页、CRUD 按生效满分上限校验并显示满分、批量导入解析与场次满分物化提示/模板下载、批量删除必须选班级 + `batchCount` 实时预览 + 二次确认 + 无变化禁用按钮、导出成绩单、跳成绩分析带筛选 query。
  - 测试：满分上限客户端校验边界、未选科目隐藏年级均分卡、选科目显示录入均分、批量删除未选班级禁用且 count 参数正确、改筛选重新查询、导入列映射与模板列、跳分析 URL search params 正确。
  - namespace：`scores`；文档 `docs/features/scores/README.md`。

- [ ] **Task 10: `analytics`、`dashboard`**
  - 参考旧 `ScoreAnalysis.vue`、`components/analysis/{ExamReport,StudentAnalysis}.vue`、`Dashboard.vue`；后端 `analytics.py`、`dashboard.py`。
  - 考试报告：考试选择 key、从 URL query 继承班级/考试类型/日期/科目、核心指标卡、各科表含满分/得分率/年级录入均分/单科名次弹窗、分数段柱状图、班级 vs 年级雷达图、名次与上一场进退步（只看变化切换、颜色）、临界生（优秀/及格 ±5 分折算口径完全按后端返回字段展示，不在前端另造公式）、本场满分设置弹窗（保存实例与清除回落）。学生分析：多选考试排名趋势、学生选择、单科分析/薄弱科目、科目对比、单科多人趋势对比图。
  - Dashboard：概览卡、最近考试概况与各科得分率图、超行分榜、最近未归档作业及截止状态标签、最近成绩记录、快捷入口与班级切换。
  - ECharts 全部使用共享 `EChart`（不要裸 init 不 dispose），空数据时显示 Empty 不报错。所有图表 option 构造函数抽成 `chartOptions.ts` 纯函数做测试（雷达 indicator max 来自生效满分、颜色/单位、空值处理）。
  - 测试：URL query 初始化筛选、报告字段渲染、满分修改调用参数、学生趋势多选参数、chartOptions 纯函数测试、Dashboard 加载与空态。
  - namespace：`analytics, dashboard`；文档同名 2 个目录。

- [ ] **Task 11: `attendance`**
  - 参考旧 `Attendance.vue` 与 `components/attendance/` 4 个组件（Analysis/Batch/Day/Form Dialog）及后端 attendance router。
  - 列表/日历双视图切换、日历月份格子状态标记与点击某天查看详情、按日期/班级/学生/状态筛选、单条新增编辑删除、全班批量登记（默认状态/逐人调整）、CSV/xlsx 导入解析与导出、班级/学生统计与图表弹窗（3 个图表正确 dispose/option 更新）、分页。
  - 测试：日历某月天数与状态汇总纯函数、批量登记 payload、导入行映射、统计请求参数、对话框状态切换与删除确认。
  - namespace：`attendance`；文档 `docs/features/attendance/README.md`（4 个子组件列入代码地图）。

- [ ] **Task 12: `seating`、`conduct`**
  - 参考旧 `Seating.vue`（788 行）与 `ConductScores.vue`、`ConductDetails.vue`、后端 seating/conduct router。
  - Seating：班级选择、行列配置范围 4–12 / 4–16、未排学生池拖拽到格子、座位互换/拖回未排池、随机排座、保存（非历史）、清空确认、历史日期列表与历史查看只读（禁拖动、保存、清空、随机，UI 有清晰提示）、Excel 导入（按导出格式可原样还原）与导出文件名含日期。
  - Conduct：汇总按班级/学期筛选、进入某生明细 `/conduct-details?...` 参数保持、明细 CRUD 后汇总重算展示、删除最后一条明细后汇总行为提示；明确术语与旧 UI 一致（旧页面中文“超行分/操行分”并存核对原模板文字，翻译 key 对应原可见标题）。
  - 测试：座位矩阵变换纯函数（座位互换、拖入空格、未排池移除、越界忽略）、历史日期只读标志禁止所有写按钮与 drag 事件、Excel 行列转换往返测试、conduct 明细增删后刷新汇总。
  - namespace：`seating, conduct`；文档同名 2 个目录。座位纯矩阵函数放 `features/seating/seatMatrix.ts` 单测覆盖所有拖拽分支。

- [ ] **Task 13: `points`、`homework`、`notifications`**
  - 参考旧 `Points.vue`、`PointsDisplay.vue`、`Homework.vue`、`Notifications.vue`（后三个旧页面自建 axios，全部改走统一 `apiClient`）及后端三个 router。
  - Points：统计卡、排行、规则 CRUD（仅 admin 可写按钮）、商品 CRUD（仅 admin）、给学生加减积分、兑换与完成兑换、兑换记录/流水、my 遗留接口不在教师页调用；PointsDisplay 投屏大字榜单、班级选择/自动刷新间隔与全屏切换（核对原实现保留定时器清理）。
  - Homework：按班级/科目筛选、发布/编辑/删除（仅教职工权限或按后端约束显示）、归档/取消归档确认、四种截止状态标签（`archived/overdue/due_soon/ongoing/no_due`）与剩余时间文案（用 i18n 与 Intl 格式化，避免硬编码中文）、默认只看未归档。
  - Notifications：全校/班级类型（非 admin 只能发本班）、置顶、已读/未读样式、标记单条/全部已读、未读计数、只能改删自己创建的通知（admin 不限）、详情展开/弹窗。
  - 测试：权限规则（非 admin 看不到规则/商品写按钮，非 admin 只能选本班发通知、非创建者隐藏编辑删除）、作业 due_status 标签与归档参数、积分加减/兑换 payload、投屏定时器 cleanup（fake timers）。
  - namespace：`points, homework, notifications`；文档同名 3 个目录。

### Task 14: 家长端完整迁移（React + Tailwind + i18n + 测试 + 文档）

**Files:**
- Create/Complete: `apps/parent/src/app/*`（在 Task 5 骨架上完成）、`apps/parent/src/features/{auth,overview,scores,homework,notifications}/**`、共享家长类型/格式放本 app `src/shared/`（可创建目录）
- Create: `packages/i18n/src/locales/{zh-CN,en-US}/parent.json`（若不同视图要 namespace 全部归 `parent` 一个 namespace 即可，文档 4 个功能视角清晰组织）
- Create: `docs/features/parent_portal/README.md`（说明对应后端 `parent` 模块与家长端应用；后端 `docs/features/parent/README.md` 由 Task 15 或本任务一起写为后端模块文档，避免重复：`docs/features/parent/README.md` 写后端 API 与家长码管理，链接本家长端专题文档）
- Test: `apps/parent/src/**/*.test.tsx`

**Interfaces:**
- Consumes: 家长 `apiClient`（`@parent/app/apiClient`）、共享 UI/i18n 包。
- Produces: `/login`（8 位家长码校验、有效码写 `parent_code`、跳 `/home`；无效码显示提示）、`/home`（孩子信息卡、均分/优秀/及格统计概览）、`/scores`（历次成绩原始分与科目/考试筛选，绝不折算百分制）、`/homework`（作业截止信息）、`/notifications`（可见学校/班级通知）。`/` 重定向 `/login`（若已有 `parent_code` 可跳 `/home` 或按原 `/login` 重定向；保持未登录保护测试明确），受保护页无 `parent_code` 跳 `/login`，顶栏/底栏显示孩子姓名、语言切换与退出（清 `parent_code`）。家长端在 `/parent/` basename（package 模式）和 `/` basename（dev/独立 tgz）都正确，导航链接使用 `<Link to>` 不写死 `/parent/...` 字符串。

- [ ] **Step 1: 写失败测试**：伪 localStorage 无 `parent_code` 访问受保护路由跳登录；mock `verifyCode` 无效 `valid:false` 不进入 home；有效后保存 code 并跳 `/home`；成绩页显示原始分 `85` 且无折算值替代；空成绩/空作业/空通知显示本地化 Empty；网络错误提示；退出清除 code。
- [ ] **Step 2: 运行家长端 Vitest 确认失败。**
- [ ] **Step 3: 实现全部 5 视图、移动优先响应式布局、`parent` namespace 中英文 JSON、后端 `docs/features/parent/README.md` 与家长端专题 `docs/features/parent_portal/README.md`。**
- [ ] **Step 4: 运行 `npx vitest run apps/parent` 全 PASS；检查所有导航 `<Link>`/`navigate` 在 basename `/parent/` 下仍为应用内相对路由。**
- [ ] **Step 5: 确认家长端无 `vue`、`el-`、裸 axios 和未走 i18n 的中文 JSX 文案。**

---

### Task 15: 全局集成、文档体系收尾、专属 README、CHANGELOG、版本与打包验收、CI/CD

> 本任务在前述所有代码切片完成后由主代理顺序执行（不并行改同一集成文件）。其中文档撰写可让只读核对后的文档子代理按目录分工写文件，主代理负责交叉检查与链接验证。

**Files（分组列出）：**

A. 全局集成与质量门禁
- Create: `tests/fixtures/`（已有 baseline JSON）、`apps/web/src/app/route-modules.test.ts`、根 `vitest.config.ts` coverage thresholds 校准、`scripts/check_doc_links.py`、`scripts/sync_or_check_version.py`
- Modify: `README.md`（完整重写）、`requirements.txt` 注释（已完成核对）、`.gitignore` 核对、根 bat 脚本（`start-backend.bat` 保留兼容；删除已迁移旧目录后根目录可新增 `start-web.bat`、`start-parent.bat` 方便 Windows 用户）
- Delete: 旧 `frontend/` 与 `parent-portal/` 目录（确认 `apps/web`、`apps/parent` 已包含全部功能与脚本后 `git mv` 追踪到的未搬资源如 public 资产，再删除残留 `.vue`、`package.json`、`node_modules`、`dist` 目录——注意 `node_modules`/`dist` 为未跟踪构建产物，删除仅限已验证替代后的旧前端目录，不触碰根 `.venv` 与 `.env`）、`docs/功能说明.md`、`docs/部署指南.md`（内容已完整迁移拆分后删除）
- Move: `docs/images/*` → `docs/assets/images/*`

B. 文档目录与 ADR
- Create/Update:
  - `docs/README.md`（功能目录、AI 阅读顺序、“我要改什么”定位矩阵覆盖至少 28 个具体场景，列功能文档/前端路径/后端路径/测试路径）
  - 补齐 20 个后端领域 `docs/features/{auth,users,classes,students,subjects,teachers,semesters,scores,analytics,dashboard,attendance,seating,conduct,points,homework,notifications,parent,settings,logs,page_access}/README.md`，以及 `docs/features/parent_portal/README.md`；每篇含固定章节且检查代码路径存在（文档检查脚本额外校验反引号中的仓库代码路径存在，排除占位说明与通配描述或只允许显式相对链接做硬校验）
  - `docs/architecture/{overview.md,backend-modules.md,frontend-architecture.md,data-and-permissions.md,directory-conventions.md,i18n.md,testing.md}`
  - `docs/architecture/adr/{0001-domain-monorepo-react-tailwind.md,0002-software-package-acceptance.md,0003-i18n-and-versioned-delivery.md}`（记录权衡）
  - `docs/delivery/{development.md,configuration-and-deployment.md,packages-and-acceptance.md,ci-cd.md,versioning-and-releases.md}`
  - 保留 `docs/architecture/specs/...` 与 `docs/architecture/plans/...`
- 数据权限文档必须保留旧《功能说明》中的全部核心事实：三角色表、接口权限表、班级范围、页面可见性双重机制、22 页面清单更新 React 路径与文件、成绩分析口径、三层满分优先级与得分率公式、年级均分唯一键/不回写、纯日期/批量删除、六类删除级联表、20 路由模块 API 摘要（链接各域详情）、JWT/bcrypt/CORS/限流参数表、Alembic 迁移说明、已知遗留边界（`/points/my`、家长原始分、内存限流单进程、孤儿 page_access 行、种子隐私 Excel 跳过的提示更新为本地文件路径、cpolar 不分发、明确不做项）。
- 部署文档吸收旧《部署指南》所有有效环境变量、PostgreSQL 建库、端口/防火墙、局域网改 `SERVER_IP`、cpolar 使用/限制/Host 白名单/残留进程 FAQ、bcrypt 版本、PowerShell npm 执行策略、SECRET_KEY 守卫、默认密码修改、生产 Nginx 与单包部署说明，更新为 `apps/*` 与 Monorepo 命令。

C. 专属 README 与 bump-version 落地
- `README.md` 按 spec 14C 撰写，徽章包含 Python/FastAPI/React/Tailwind/License，项目名统一 **Teacher Desk（班主任工作台，原 DD-CLASS）**，包含 Mermaid 架构图、域名目录地图、快速开始（两种方式：开发者 Monorepo `npm run dev`、验收者安装 wheel 运行 `teacher-desk`）、默认账号安全提醒、家长入口（开发 `http://localhost:5174`，单包 wheel `http://localhost:8001/parent/`）、i18n 切换与 `?lang=`/`en-XA` QA、测试与覆盖率命令、软件包产物清单与验收命令、SemVer/CHANGELOG/手动 tag 发布步骤、隐私与 `.env` 安全、文档地图链接。
- `CHANGELOG.md`（英文 Keep a Changelog）：
  - 头部说明格式与 SemVer 链接；`## [Unreleased]`（空）→ `## [2.0.0] - 2026-12-29`（适用 Added/Changed/Removed/Security 非空分类，部署者行动项明确：旧 `cd frontend` / `cd parent-portal` 命令被根目录 npm workspace 命令替代；生产静态目录改为新构建目录；wheel 单端口模式家长 URL 为 `/parent/`；Node 22 与 Python 3.10+ 开发构建要求；数据表 schema 不变，升级无需改库但先备份；API 路径未变；隐私文件不进包）。
  - 链接块严格位于文件末尾（无任何后续 section/正文）：
    `[Unreleased]: https://github.com/mel12ancholy/Teacher-Desk/compare/v2.0.0...HEAD`
    `[2.0.0]: https://github.com/mel12ancholy/Teacher-Desk/releases/tag/v2.0.0`（或 compare 自 V6 commit 无 semver tag，用 release tag URL 最准确）。
  - `scripts/sync_or_check_version.py` 同时校验所有 manifest 版本相同、存在对应 CHANGELOG section、section 顺序为 Unreleased 后接严格降序版本、链接引用块是文件最后非空内容块、tag（若 CI 传入 `GITHUB_REF_TYPE=tag`）匹配 `v<version>`。测试对乱序、旧 section 在链接后、版本不一致等参数化用例断言失败。

D. 打包与黑盒验收脚本
- Create: `tools/build_release.py`, `tools/verify_package.py`
- Modify: `requirements.txt` 如需保持与 pyproject 一致测试通过；`app/__init__.py` 加 `__version__ = '2.0.0'`（测试校验与 pyproject 一致；FastAPI `version` 引用 `app.__version__`）。

`tools/build_release.py` 精确行为：
1. 读取 pyproject `version`（Python `tomllib`）并运行 `sync_or_check_version.py --check`；清理并创建 `release-dist/`（先只删本项目输出目录中旧 `teacher-desk*`、`teacher_desk*` 产物或整个 gitignored `release-dist/`，确认绝对路径在仓库内）。
2. 普通构建（root base）：在仓库根设置干净环境（移除 `VITE_APP_BASE` 或设 `/`）执行 `npm run build`（两个 workspace dist）。在临时 staging 目录生成 web/parent 发布包（不含源码 workspace package.json）：复制各 app 的 `dist/`、`bin/serve.mjs`，写发布版 `package.json`（name 分别为 `@teacher-desk/web`、`@teacher-desk/parent`，version `2.0.0`，type module，`bin` 映射 `teacher-desk-web` / `teacher-desk-parent`，`files: ["dist","bin"]`，`engines.node: ">=20.19"`，无 dependencies）与该包专属英文/中文 README，执行 `npm pack <staging-dir> --pack-destination release-dist/packages` 生成不带 scope 编码问题的 `.tgz`（npm 默认文件名 `teacher-desk-web-2.0.0.tgz`，验证真实文件名记录到 manifest）。
3. 内嵌构建：复制 `apps/web/dist` 到 `app/static/web`；用子进程 env `VITE_APP_BASE=/parent/` 执行 `npm run build --workspace=@teacher-desk/parent` 后复制 `apps/parent/dist` 到 `app/static/parent`。调用 `[sys.executable, '-m', 'build', '--wheel', '--outdir', str(wheel_dir)]`（构建在临时隔离或 `--no-isolation`：CI 已安装 build/setuptools，本地加 `--no-isolation` 避免离线 PEP517 下载失败，前提 build/setuptools/wheel 已装；脚本默认尝试标准 `--no-isolation` 并在文档说明先 `pip install -e ".[dev]"`）。`finally` 中删除 `app/static/web`、`app/static/parent` 与空 `app/static`（若由脚本创建），并再次用普通 root base 构建或直接确认源码工作树未留下改变默认构建模式的 dist（`dist/` 本来 ignored，但留 root base dist 便于开发；可最后重跑普通 build 或复制缓存 root dist 回 `apps/*/dist`）。
4. 检查 wheel 是有效 zip，包含 `app/static/web/index.html`、`app/static/parent/index.html`、`app/alembic/script.py.mako`、所有 `app/alembic/versions/*.py`、各 `app/modules/<d>/router.py` 与 dist-info entry_points.txt；检查 `.tgz` tar 成员以 `package/dist/index.html`、`package/bin/serve.mjs`、`package/package.json` 存在且 package.json 无 `workspace:`。
5. 组装 `teacher-desk-2.0.0-acceptance.zip`（先构建到临时目录）：
   - `packages/<wheel>`、3 个包 `.tgz`（2 个前端 + wheel 共 3 个包文件）
   - `verify.py`（复制 `tools/verify_package.py` 源码，确保脚本只依赖 stdlib + 外部 `node/npm`/`python` 子进程，因此解压后无需项目源码即可运行）
   - `README.md`（复制根专属 README）
   - `README-ACCEPTANCE.md`（由脚本内字符串常量写入中英步骤与入口 URL）
   - `docs/`（复制整个 docs 树，排除缓存，包含图片）
   - `manifest.json`（version、git_sha（`git rev-parse HEAD`）、build_time_utc、files 列表及 sha256/size）
   - 生成内部 `SHA256SUMS.txt`（覆盖包内除 `SHA256SUMS.txt` 自身以外的所有条目），再写 zip。解压到 `release-dist/acceptance/` 供 CI 直接验证，zip 顶层或固定外层再输出一份顶层 `SHA256SUMS.txt`（哈希最终 wheel、两个 tgz、zip 本身，注意 zip 内含 manifest 不可自哈希悖论：顶层 SHA256SUMS 覆盖 wheel、tgz 和 zip；zip 内部 SHA256SUMS 覆盖 zip 内部条目，两者分别清晰命名或说明作用域。采用：zip 内部 `SHA256SUMS.txt` 只哈希内部文件；release 顶层 `SHA256SUMS.txt` 只哈希 Release 上传的 5 个文件（zip、wheel、2 个 tgz）与 manifest/报告——不含自身即可）。
   - 把 `manifest.json`、根专属 `README.md` 也复制到 `release-dist/` 供 Release 附加下载；脚本 stdout 打印所有产物绝对路径和大小。

`tools/verify_package.py`（仅 Python 标准库）：
- CLI：`python verify_package.py [--zip path | --bundle-dir path] [--work-dir path] [--keep-work-dir] [--report path] [--skip-npm-packages]`。默认 `--zip` 或目录自动定位；未指定时找同目录/当前目录唯一 `teacher-desk-*-acceptance.zip`。
- 步骤严格按 spec 第 10 节 1–7 执行：哈希与 manifest 校验；stdlib `venv.EnvBuilder(with_pip=True)` 建隔离 venv；`pip install` wheel（环境变量 `PIP_DISABLE_PIP_VERSION_CHECK=1`，支持外部传 `PIP_INDEX_URL`/`PIP_FIND_LINKS`，不重写用户环境；超时 600s 并捕获完整 stdout/stderr 到日志文件供失败诊断）；用 venv 的 python/teacher-desk 可执行文件（Windows `Scripts/teacher-desk.exe`）在临时 cwd/data-dir 运行 `--init-only --no-xlsx`；检查生成 `.env` 的 SECRET_KEY 强随机和 SQLite 路径位于临时目录；选空闲端口（`socket.bind(('127.0.0.1',0))` 取端口后关闭）用 Popen 启动 server（stdout/stderr 重定向到临时日志文件，避免 PIPE 缓冲塞满死锁！关键细节），轮询 `/health` 最多 60s，失败时附日志尾部。
- HTTP 检查用 `urllib.request`（处理 HTTPError 读取状态码）：`/health`、`/openapi.json`、登录 form-urlencoded（`urllib.parse.urlencode`）admin/teacher1、Bearer token 请求 `/api/auth/me`、classes/students/subjects/scores/semesters/dashboard/stats 200，teacher 访问 `/api/users` 403；`/`、`/login`、`/dashboard`、`/students` HTML，解析 `<script type="module" crossorigin src="...">` 与 CSS href 断言请求 200；`/parent/`、`/parent/login`、`/parent/scores` HTML，解析其中 `/parent/assets/...` 资源 200；未知 `/api/...` 404 且非 HTML。
- Node `.tgz` 检查：临时 npm 前缀目录写空 `package.json` 后运行 `npm install --ignore-scripts --no-audit --no-fund <web tgz>`（`npm` 在 Windows 用 `npm.cmd`，通过 `shutil.which` 定位）；同样安装 parent tgz；启动 `node node_modules/@teacher-desk/web/bin/serve.mjs --host 127.0.0.1 --port <free> ` 环境变量 `API_TARGET=http://127.0.0.1:<backend_port>`（也测试 `--api-target` 若支持，文档固定环境变量 `API_TARGET`）；请求 `/`、`/students`、HTML 中 assets URL 200，请求 `/health` 和 `/api/settings/public` 代理成功；关闭 node 进程。
- 写 JSON 报告（checks 数组每项 `{name, status, duration_ms, detail}`，绝不写 Authorization token 或密码；失败项记录错误摘要与日志尾 40 行）并返回退出码；`finally` 终止所有 Popen（先 terminate，等 10s 后 kill；Windows 用 `creationflags=subprocess.CREATE_NEW_PROCESS_GROUP` 或结束时 `taskkill /PID /T /F` 确保 uvicorn 子进程无残留）。如果失败保留临时目录到打印的临时路径以便排查，除非用户未指定 keep（默认失败保留日志副本到 report 同目录 `acceptance-failure-logs/`，成功后清理临时 venv/db）。

CI/CD（Create）：
- `.github/workflows/ci.yml`：
  - `name: CI`，`on`: `push` branches `['main']`、`pull_request`、`workflow_dispatch`；`permissions: { contents: read }`；`concurrency: { group: 'ci-${{ github.ref }}', cancel-in-progress: true }`；`env`: `PYTHONUTF8: '1'`, `FORCE_COLOR: '0'`。
  - `backend` job（ubuntu-latest, Python `'3.11'`，矩阵可包含 `'3.10'` 验证声明下限；运行 `pip install -e ".[dev]"`，运行 `pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-report=xml:coverage-backend.xml --cov-report=term-missing`，纯核心测试/分支门槛若设置必须实际达标）：上传 test/coverage artifacts `if: always()`。
  - `frontend` job：checkout、setup-node@v4 node-version 22 cache npm、`npm ci`、Python 安装 `.[dev]`（文档与版本脚本需要 Python）、`npm run check:versions`、`npm run check:docs`、`npm run i18n:check`、`npm run typecheck`、`npm run test:coverage`（Vitest 配置生成 junit XML `reporters: ['default', 'junit']` 输出 `junit-frontend.xml`，配置 `outputFile` 仅 test 配置不影响命令）、`npm run build`；上传测试与 coverage 报告 `if: always()`。
  - `package` job（needs backend/frontend）：setup Python 3.11 + Node 22、`npm ci`、`pip install -e ".[dev]"`、运行 `python tools/build_release.py`、用仓库 `python tools/verify_package.py --zip release-dist/teacher-desk-2.0.0-acceptance.zip --report release-dist/acceptance-report.json` 在干净临时 venv 黑盒验收（脚本自身 cwd 切到临时目录防 import 源码），上传 `release-dist` 全部产物（含 acceptance 解压目录或 zip；actions/upload-artifact@v4 打包 zip 时避免把已经叫 `.zip` 的文件再造成双层解压困扰可在 Release job 直接下载 `release-dist` artifact 目录后取原始文件，`upload-artifact` 内部 zip 是传输机制下载后原始 zip 文件仍在，正常）`if: always()` 上传报告与失败日志，产物本体可放单独步骤仅 `if: success()`。
- `.github/workflows/release.yml`：
  - `on`: `push: tags: ['v*']`, `workflow_dispatch` with input `tag` required。
  - job `build`：checkout ref（dispatch 时 input tag 或 `github.ref`），permissions `contents: read`；确认 tag 格式 `vX.Y.Z` 并运行 `python scripts/sync_or_check_version.py --check --tag <tag>`；执行与 CI 相同的后端 pytest、前端 i18n/typecheck/coverage/build 验证、`build_release.py`、`verify_package.py`；上传名为 `release-assets` 的 artifact（仅 `release-dist` 顶层产物文件，不含 staging 目录多余内容——把 wheel、2 tgz、zip、顶层 `SHA256SUMS.txt`、`manifest.json`、`acceptance-report.json` 单独复制进 `release-dist/upload/` 后上传该目录，release job 下载后文件平铺）。
  - job `publish`：needs build，`permissions: contents: write`，checkout（获取 README/release notes 上下文可选）、setup node/python 不必重复构建，只下载 artifact 校验文件齐全与 sha256sum（ubuntu `sha256sum -c SHA256SUMS.txt`），env `GH_TOKEN: ${{ github.token }}` 使用 `gh release view "$TAG"` 判断存在，否则 `gh release create "$TAG" --title "Teacher Desk $TAG" --generate-notes`，随后 `gh release upload "$TAG" upload/* --clobber`。支持 tag 重跑幂等。
- 用 `tests/test_workflows.py` 在 CI backend 测试前即可本地验证：用 `yaml.load(text, Loader=yaml.BaseLoader)` 解析两个 workflow 文件，断言关键触发器、permissions、jobs、needs 依赖、tag 发布与 upload-artifact 路径正确；Windows 本地没有 bash 也能跑 YAML 结构断言。

**执行步骤（TDD + 验收）：**

- [ ] **Step 1: 集成路由与代码清理**
  - 写 `route-modules.test.ts` 遍历 `ALL_ROUTE_LOADERS`（教师 22 + 家长 5）逐个 `await loader()`，断言模块有 `default` 且为 function/object component；写扫描测试断言仓库源码（排除 `docs/`、`tests/` 历史引用说明、`.cache`、`scripts/` 迁移 codemod）不存在 `from 'vue'`、`from "vue"`、`element-plus`、`.vue` import。先跑确认当前集成问题清单，逐项修复。
  - 把后端 OpenAPI/表 parity、所有 pytest 测试运行到全 PASS。
  - 迁移 `docs/images` 到 `docs/assets/images`，删除已确认完整迁移后的 `frontend/`、`parent-portal/`、`docs/功能说明.md`、`docs/部署指南.md`（删除前用 Python 脚本核对 22 个教师路由、17 个业务组件名与 5 个家长视图在 React 新树中全部存在同名/对应实现，且旧源码中非测试公共函数没有遗漏未迁）。更新根 bat（新增 `start-web.bat`/`start-parent.bat` 调 `npm run dev:web`/`dev:parent`），更新 `.gitignore` 移除仅旧路径的特殊规则或补充新路径（保留通用 `dist/` 已覆盖）。
- [ ] **Step 2: 全局 i18n 与类型/测试门禁**
  - 运行 `node scripts/i18n_extract.mjs` 仅补齐遗漏字面量 key 骨架后，**人工/子代理补齐所有新增 key 的中英文真实翻译**（禁止把英文 JSON 填中文或 key 字符串）。CI `i18n_check.mjs` 增加对 `en-US` 值包含汉字（除极个别专有名词如中文软件名白名单外为 0）和值等于 key 的检查，确保英文包不是未翻译占位。
  - 为 `packages/shared` 与 `packages/i18n` 补齐测试并实测覆盖率；设置 vitest coverage thresholds：这两个包目录对应路径满足 spec（lines/functions/statements ≥80、branches ≥75，可按文件 glob threshold 配置 Vitest 2 支持 per-path thresholds 或用独立 coverage config 脚本；若 Vitest 全局 threshold 无法按目录设置，用 `scripts/check_coverage_thresholds.mjs` 读取 `coverage/coverage-summary.json` 按路径汇总并强制断言，简单可靠且可单测）。教师端与家长端全局 threshold 取本地实测结果向下取整到 5 的倍数（例如实测 42.7% → 40），写入 vitest 配置并在 `docs/architecture/testing.md` 记录实测数值和后续只升不降规则；后端同样实测当前覆盖率并把基线门槛写入文档/CI（不低于原核心测试覆盖水平，新增核心权限/满分测试必须提升或保持）。
  - 修复全部 `tsc`、Vitest、pytest 失败。注意 React 测试 act() 警告、异步 query 清理、ECharts mock、Radix portal pointer events 在 jsdom 的 polyfill（在 `tests/frontend/setup.tsx` 添加 `ResizeObserver`、`window.matchMedia`、`HTMLElement.prototype.scrollIntoView`、pointer capture stubs 与 `afterEach(cleanup)`，并 mock `window.confirm` 不被调用而使用自有对话框）。
- [ ] **Step 3: 文档、专属 README 与 CHANGELOG**
  - 按上述清单写完所有 `docs/` 文件。`scripts/check_doc_links.py` 用正则解析 Markdown `[text](target)`（忽略 http/https/mailto/# anchor 与纯站内 URL），对相对文件路径 URL decode 后检查存在；同时检查 20+1 个 feature README 包含固定章节标题关键词、所有 20 个域在 `docs/README.md` 定位矩阵中出现。写脚本自测或把它纳入 pytest `tests/test_docs_and_versions.py` 调用 subprocess 验证。
  - 写 `tests/test_docs_and_versions.py`（版本一致性、CHANGELOG 结构/历史顺序/引用块末尾、docs 链接存在、20 域文档齐全、README 包含关键 Teacher Desk 专属章节与快速命令且无旧 `frontend/src/views` 主路径引用）。
  - 执行 `.venv/Scripts/python.exe -m pip install -e ".[dev]"` 与 `npm install`（若 manifest 版本/lock 需刷新），运行 `sync_or_check_version.py --check` 通过；`git diff CHANGELOG.md`（新文件 untracked 时直接读取校验文件结构并确认没有已发布历史段落被改写）。明确不执行 git commit/tag。
- [ ] **Step 4: 编写并本地执行软件包构建与黑盒验收**
  - 写 `tests/test_packaging_tools.py` 单元测试：`build_release.py` 的 staging package.json 生成函数（纯函数抽取）剥离 workspace 依赖与私有字段正确、内部/外部 SHA256SUMS 格式正确且不自引用；`verify_package.py` 的 SHA256 校验函数对篡改字节报非零/抛异常、报告 JSON 不含 token。先跑失败再实现脚本。
  - 本地完整运行 `.venv/Scripts/python.exe tools/build_release.py`（耗时较长设 timeout ≥600000ms 或后台任务等通知），随后 `.venv/Scripts/python.exe tools/verify_package.py --zip release-dist/teacher-desk-2.0.0-acceptance.zip --report release-dist/acceptance-report.json --keep-work-dir` 首次运行以便排错。检查报告所有检查通过、临时外部源码导入未发生、端口进程全部关闭。排错后去掉 `--keep-work-dir` 再跑一次确认自动清理成功。本地验收若网络 pip 较慢可利用 pip cache（脚本默认复用 pip cache，不加 `--no-cache-dir`）。
- [ ] **Step 5: 编写 GitHub Actions workflows 与 workflow 测试并全量回归**
  - 写 `tests/test_workflows.py`（YAML BaseLoader 解析、`ci.yml` 三个核心 job 与 artifact upload、release 仅 tags/manual tag 发布、`contents: write` 只在 publish job、不引用不存在的 PyPI/npm secrets）。确认 PyYAML dev 依赖已装。
  - 在本地模拟运行 release 脚本的版本检查 `python scripts/sync_or_check_version.py --check --tag v2.0.0` PASS，`--tag v9.9.9` 失败。
- [ ] **Step 6: 最终全量验证与 git diff 审查（不 commit）**
  - 运行：
    1. `.venv/Scripts/python.exe -m pytest tests -q`
    2. `npm run typecheck`
    3. `npm run test:coverage`（记录真实覆盖率数字）
    4. `npm run i18n:check`、`npm run check:versions`、`npm run check:docs`
    5. `npm run build`
    6. `git diff --check`、`git status --short`
  - 对照用户工作区初始状态确认 `.env.example` modified 与 4 个原有删除条目仍保持原状态（未被覆盖或恢复）；确认 `.env` 未被修改/提交；检查 git status 不含 `node_modules`、`release-dist`、`app/static`、`.cache`、根 `*.db` 或 `七下期末.xlsx`。
- [ ] **Step 7: 请求代码审查与验证技能**
  - 调用 `requesting-code-review` 技能做整体审查；对发现的关键/重要问题修复并重跑受影响测试。
  - 调用 `verification-before-completion` 技能，核对每项验收声明都有刚运行的命令证据，最终向用户汇报真实测试/覆盖率/黑盒包验收结果、目录变化、未执行 commit/tag 的原因和手动发布命令。

---

## Self-Review 记录

- **Spec 覆盖核对**：
  - 后端 core + 20 domain modules、models/schemas 聚合注册与无跨 router 依赖：Task 3。
  - Alembic 随 wheel、零配置 env 生成、弱密钥守卫保留、单端口双 SPA + API 404：Task 4。
  - React/Tailwind/Vite/TS strict/Radix/zustand/router/HTTP 解包/ECharts/Excel/原生拖拽与全部 22+17+5 视图：Task 2、5–14、15 路由完整性测试。
  - i18n 六阶段（试点语言、AST 提取+禁硬编码 CI、ICU 参数校验、Intl 与时区策略、弹性布局、切换器与 en-XA QA）：Task 2、5、6–14、15。
  - Testing 技能（风险场景、AAA/参数化、隔离、mock 外部边界、pytest/Vitest coverage、CI 报告与实测门槛）：Task 2–15。
  - bump-version 1–11 步（无 tag 仓库回退查 git log、2.0.0 SemVer、英文 Keep a Changelog 用户/部署者视角、Unreleased/倒序/引用块末尾、lockfile 同步、diff 核查，跳过 12–13 commit/tag）：Global Constraints、Task 15。
  - 专属 `README.md`（Teacher Desk 品牌化、pyproject readme、ZIP 内置、npm staging 专属 README）与 `docs/` 20 域独立文档、定位矩阵、旧两份文档内容无损拆分、旧 images 迁移：Task 6–15。
  - wheel + 两个独立 npm tgz + 验收 ZIP、SHA256SUMS、manifest、独立 `verify.py` 干净 venv/npm 安装黑盒验收：Task 15。
  - GitHub Actions CI（push/PR、测试/覆盖率/类型/i18n/文档、打包验收、always 上传报告）与 CD（`v*` tag 验证、最小权限 contents write、gh CLI 幂等发布 GitHub Releases）：Task 15。
- **接口一致性核对**：`@web/*`、`@parent/*` 替代冲突的 `@/*`；页面 lazy 文件路径和 default export 在总览表固定；`packages/i18n` locale 使用 `import.meta.glob` 聚合避免并行写同一 registry；npm workspace 包内依赖统一 `"*"`，发布 staging package.json 只含 `dist`/`bin` 无运行时依赖。
- **Review Focus 5 项落点**：SPA fallback 404（Task 4 测试）、外部 wheel env/弱密钥（Task 4 测试 + test_config_guard）、纯日期与旧 hidden_pages（Task 2/Task 5 测试）、路由 lazy 模块完整性（Task 15 `route-modules.test.ts`）、ICU/pseudo/英文未翻译检查（Task 2 + Task 15 i18n check）。
- **执行节奏**：Tasks 1–5 强耦合基础接口，主代理直接顺序实现；Tasks 6–14 文件所有权互不重叠，适合并行 subagent 实现（每个任务包含 TDD 与本域文档），主代理做集成与审查；Task 15 强耦合全局产物，主代理顺序收尾。全程不做 git commit（覆盖 writing-plans 默认 commit 步骤）。
