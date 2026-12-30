# 目录与命名规范

本文规定 Teacher Desk 2.0 Monorepo 的目录职责、文件命名、导入别名、测试落位、文档归属、构建产物与 `.gitignore` 约定，以及新增功能/页面/API/迁移时的标准落位步骤。目标是让多人与多子代理并行开发时「文件放哪、叫什么、引用谁」都有唯一答案，避免并行编辑同一巨型文件产生合并冲突。

## 1. 顶层目录职责

| 目录 / 文件 | 职责与归属 | 允许放入 | 禁止放入 |
|---|---|---|---|
| `app/` | Python 后端包（wheel 唯一分发的 Python 代码，`pyproject.toml` 的 `packages.find` 只 include `app*`） | `main.py`、`cli.py`、`bootstrap.py`、`core/`、`modules/<domain>/`、`models/__init__.py`、`schemas/__init__.py`、`alembic/` | 前端源码、测试文件、`.env`、真实 SQLite 库文件（运行时库默认在 cwd 或数据目录，不入库） |
| `app/core/` | 横切基础设施：配置、DB session/Base、JWT/密码、角色判断、班级范围依赖、限流中间件、SPA 静态托管 | 跨域无业务倾向的基础设施模块 | 具体业务模型或具体域 CRUD；不得反向 import `app.modules.*` |
| `app/modules/<domain>/` | 20 个后端领域包（`domain` 固定为 `auth`、`users`、`classes`、`students`、`subjects`、`teachers`、`semesters`、`scores`、`analytics`、`dashboard`、`attendance`、`seating`、`conduct`、`points`、`homework`、`notifications`、`parent`、`settings`、`logs`、`page_access` 之一） | `__init__.py`、`router.py`、按归属需要的 `models.py` / `schemas.py` / `service.py` | 跨域 `router` 导入；私自定义重复角色判断；在此放 React 或迁移脚本 |
| `app/alembic/` | 内嵌 Alembic 环境（`env.py`、`script.py.mako`）与版本脚本（`versions/*.py`） | Alembic 迁移 revision 脚本 | 普通业务代码、种子 Excel 文件 |
| `apps/web/` | `@teacher-desk/web` 教师端应用（React 19 + Vite + Tailwind v4） | `index.html`、`vite.config.ts`、`bin/serve.mjs`、`src/` | 家长端专属页面、Python 文件 |
| `apps/parent/` | `@teacher-desk/parent` 家长端应用（React 19 + Vite + Tailwind v4，移动优先） | 同 `apps/web`（端口默认 5174） | 教师端后台页面、从 `@web/*` 导入代码 |
| `packages/ui/` | `@teacher-desk/ui` 通用组件库（源码分发，`main`/`exports` 指向 `src/index.ts`） | `components/*.tsx`、`charts/`、`feedback/`、`lib/`、`index.ts` 与对应测试 | 具体教务业务页面、直接调用业务 `/api/...` 的组件、中文硬编码可见文案 |
| `packages/shared/` | `@teacher-desk/shared` 无 UI 依赖的纯 TS 工具（HTTP 客户端封装、Excel 读写） | 纯 TS 模块 + 测试，`index.ts` 桶导出 | React JSX、业务路由状态、硬编码中文提示（错误默认文案可由调用方 messages 注入） |
| `packages/i18n/` | `@teacher-desk/i18n` i18next 单例、ICU 集成、格式化工具与全部 locale JSON | `i18n.ts`、`format.ts`、`index.ts`、`locales/<locale>/<ns>.json` 与测试 | 业务 API 请求、组件 DOM |
| `scripts/` | 仓库开发与质量脚本（`dev.py`、i18n 三脚本、`check_doc_links.py`、`sync_or_check_version.py` 等） | Node `.mjs` 或 Python 脚本，标准库优先；配套脚本测试可就近放 `.test.mjs`/`.test.ts` | 运行时后端业务模块（后端代码只能在 `app/`） |
| `tools/` | 打包与验收工具：`build_release.py`、`verify_package.py`、`smoke_full_api.py` | 纯标准库优先的构建/验收脚本（`build_release.py` 用已安装 `build` 等构建 wheel） | 不被 wheel 打包（`pyproject.toml` 的 `exclude` 已排除 `tools*`、`tests*`、`scripts*`）；`tools/cpolar/` 二进制不进 Git |
| `tests/` | pytest 测试（`test_*.py`、`conftest.py`）、共享测试 fixture（`fixtures/`）与前端测试环境支持（`frontend/`） | pytest 用例、`api_and_model_baseline.json`、`frontend/setup.tsx`、`frontend/echarts-mock.ts` 与测试 | 不清理的临时数据库/大产物（`_test.db` 用完由测试与开发者清理，不入库） |
| `docs/` | 全部项目文档（唯一文档根目录） | `README.md` 总索引、`architecture/`、`features/<domain>/README.md`（含 `parent_portal`）、`delivery/`、`assets/` | 根级散落大文档（旧版两份大说明已迁移拆解）、旧 `.vue` 代码副本 |
| 根目录文件 | 工程级清单与启动薄封装 | `pyproject.toml`、`requirements.txt`、`package.json`、`package-lock.json`、`tsconfig.json`、`vitest.config.ts`、`run.py`、`README.md`、`CHANGELOG.md`、`LICENSE`、`.gitignore`、`.env.example`、`start-*.bat` | 在根目录新增散落业务脚本或业务说明文档（统一进 `scripts/`、`tools/` 或 `docs/`） |

`.github/workflows/` 只放 CI/CD 工作流（当前 `ci.yml` 与 `release.yml`），结构契约由 `tests/test_workflows.py` 测试锁定。

## 2. 后端命名与文件约定

### 2.1 领域目录与文件名

- 领域目录名（`app/modules/` 下、后端包名、测试 `DOMAINS`、文档目录 `docs/features/<domain>/`）统一用**蛇形小写**（snake_case）：例如 `page_access`（注意：URL 前缀用连字符 `/api/page-access`，但 Python 包目录与文档目录用下划线 `page_access`）。
- `homework` 是特例需要牢记：包目录名是 `homework`，但 URL 前缀为 `/api/homeworks`（复数）；文档目录为 `docs/features/homework/README.md`。
- 每个领域固定文件角色：
  - `__init__.py`：保持轻量，不 eager 导入 `router`（避免触发 AST 规则误判与循环导入）；测试通过 `app.modules.<d>.router` 导入 `router`。
  - `router.py`：定义 `router = APIRouter(prefix="/api/xxx", tags=[...])` 并导出符号名 `router`；只放路由处理函数、本路由私有的依赖/小辅助函数；被跨域复用的逻辑下沉 `service.py` 或 `app/core/`。
  - `models.py`：SQLAlchemy 模型类（PascalCase，表名 `__tablename__` 蛇形小写复数/约定名，如 `seating_chart` 沿用既有表名不改）；本域专属 Enum（如 `UserRole`）也放这里并登记 `MODEL_OWNERSHIP`。
  - `schemas.py`：Pydantic v2 `BaseModel` 类，命名沿用既有约定：`XxxBase`、`XxxCreate`、`XxxUpdate`、`XxxResponse`、`XxxListResponse` 及领域专用请求/响应名；定义后必须同步到 `app/schemas/__init__.py` 聚合导出与 `SCHEMA_OWNERSHIP` 映射（若属于基线 90 个类内新增归属则更新归属映射，新加非基线类也应明确归属域并从聚合包导出以保持一致性）。
  - `service.py`：仅放可被其他模块或 bootstrap 复用的业务服务/纯计算（现有三例：`logs` 的 `LogService` 类、`scores` 的满分解析函数组、`settings` 的默认设置种子与 upsert）。`service.py` **严禁导入任何 `router`**。

### 2.2 Python 导入与风格

- **绝对导入优先**：业务代码一律用 `from app.modules.scores.models import Score`、`from app.core.permissions import is_admin` 这样的绝对导入（`app/main.py` 导入 router 也必须是绝对导入，测试 AST 会检查 `node.level == 0`）。不用 `from ..models import ...` 跨层绕路，降低搬移目录时的歧义。
- **唯一函数归属**：
  - 角色判断只在 `app/core/permissions.py`；
  - 班级范围只在 `app/core/dependencies.py` 的 `get_accessible_class_ids`；
  - JWT 与 bcrypt 只在 `app/core/security.py`；
  - 满分/折算/三率只在 `app/modules/scores/service.py`；
  - 操作日志写库只通过 `app/modules/logs/service.py` 的 `LogService`；
  - 设置默认值与批量 upsert 只在 `app/modules/settings/service.py`。
- 不在 `app/` 根目录新建扁平模块（`app/` 根下受控文件只有 `__init__.py`、`main.py`、`cli.py`、`bootstrap.py`）；`tests/test_architecture.py` 会拦截所有已删除旧扁平模块的导入残留（包括测试字符串里拼的 `import app.xxx`）。

## 3. 前端命名与文件约定

### 3.1 目录命名

- 教师端 feature 目录位于 `apps/web/src/features/<domain>/`，与后端领域同名优先（`page_access` 同样用下划线；`auth` 同时承载登录 `LoginPage` 与个人中心 `ProfilePage`；`parent` 在后端是家长码接口域，教师端管理家长码的 UI 落在 `students` 页面内而不单建空 feature 目录）。
- 教师端全局壳代码固定放 `apps/web/src/app/`（`router.tsx`、`guards.ts`、`navigation.ts`、`Layout.tsx`、`authStore.ts`、`apiClient.ts`、`providers.tsx`、`App.tsx`）。页面不得各自再建一套全局路由表或全局侧边栏。
- 家长端按业务视图组织：`apps/parent/src/features/auth/`（登录）、`overview/`（首页 `/home`，注意目录名是 `overview` 而非 `home`）、`scores/`、`homework/`、`notifications/`，全局壳在 `apps/parent/src/app/`，跨视图共享接口与工具在 `apps/parent/src/shared/`。

### 3.2 文件命名与导出契约

| 文件类别 | 命名格式 | 导出方式 | 真实示例 |
|---|---|---|---|
| 路由页面组件 | `<Name>Page.tsx`（PascalCase + `Page` 后缀，**文件名必须匹配 `*Page.tsx`** 才能被路由 glob 捕获） | **默认导出** `export default function <Name>Page()`（`React.lazy` 直接消费 default） | `apps/web/src/features/scores/ScoresPage.tsx`、`apps/parent/src/features/overview/HomePage.tsx` |
| 业务子组件 / 弹窗 / 面板 | PascalCase 名词短语，弹窗以 `Dialog.tsx` 结尾、面板以 `Panel.tsx` 结尾（如 `ScoreFormDialog.tsx`、`ClassSubjectsPanel.tsx`、`SeatGrid.tsx`） | 命名导出或默认导出保持文件内一致（优先命名导出便于精确导入与测试） | `apps/web/src/features/scores/components/ScoreFormDialog.tsx` |
| API 封装 | `api.ts`（每个 feature 一个，函数内部调用 `apiClient`） | 命名导出 async 函数（`fetchXxx`/`createXxx`/`updateXxx`/`deleteXxx`） | `apps/web/src/features/students/api.ts` |
| Hooks | `useXxx.ts` 或 `useXxx.tsx`（放 `hooks/` 子目录或 feature 根） | 命名导出 `export function useXxx(...)` | `apps/web/src/features/subjects/useClassSubjects.ts`、`apps/web/src/features/scores/hooks/useScoreSubjects.ts` |
| 纯业务逻辑 / 校验 / 常量 / 类型 | `logic.ts`（或 `<scope>Logic.ts`）、`validation.ts`、`constants.ts`、`types.ts`、`model.ts` | 命名导出纯函数、常量、`type`/`interface` | `apps/web/src/features/page_access/model.ts`、`apps/web/src/features/seating/seatMatrix.ts` |
| Excel 列映射 / ECharts 配置 | `excelSchema.ts` / `chartOptions.ts` | 命名导出纯函数与常量 | `apps/web/src/features/scores/excelSchema.ts`、`apps/web/src/features/analytics/chartOptions.ts` |
| 样式文件 | 全局仅 `src/index.css`（Tailwind v4 入口 + `@theme inline` 令牌），不为每个组件建零散 CSS 文件 | — | `apps/web/src/index.css` |
| 测试文件 | 与被测文件同名加 `.test.ts` / `.test.tsx`（就近同目录），跨模块流程测试可放 `app/*.test.tsx` 或 `tests/frontend/` | — | `logic.test.ts`、`LoginPage.test.tsx` |

补充约定：

- **新增一个教师端页面必须同时改三处（由测试或路由完整性检查兜底的约定）**：
  1. 在 `features/<domain>/XxxPage.tsx` 创建默认导出页面；
  2. 在 `apps/web/src/app/router.tsx` 的 `ROUTE_MODULE_PATHS` 显式登记 URL → `'../features/<domain>/XxxPage.tsx'`（`import.meta.glob` 的 key 必须与该字符串精确一致，开发模式写错会抛 `Feature page is missing` 错误）；
  3. 在 `apps/web/src/app/navigation.ts` 同步 `PROTECTED_ROUTE_PATHS` / `ALL_ROUTES`（公开页如 `/login` 走公开分支）以及需要展示在侧栏时的 `PAGE_REGISTRY`（含 `titleKey: 'layout:...'`、`inMenu`、`adminOnly`）；若属于仅 admin 页面，还要加入 `ADMIN_REQUIRED_PATHS`。若新页面纳入页面可见性管理，再检查 `page_access/model.ts` 行生成（`ALL_PAGE_META` 基于 `PAGE_REGISTRY` 加额外项，因此需要纳入矩阵的新非菜单页要同步确认 `EXTRA_PROTECTED_PAGE_META` 是否应覆盖——同时注意 139 API 基线不允许随意改后端路由，页面 URL 属前端范畴）。
- 共享包只在 `index.ts` 做公共 API 桶导出；业务代码从 `@teacher-desk/ui`、`@teacher-desk/shared`、`@teacher-desk/i18n` 包根导入，不深路径引用包内部文件（`packages/ui/src/index.ts` 本身可按需从 `./components/...` 子文件聚合）。
- 禁止跨 feature 深度耦合导入对方私有组件/内部 state（例如 `scores` 不应 import `students/components/StudentFormDialog.tsx`）；确需复用时提升到通用 hook/`packages/`，或通过路由跳转 + 共享 `api.ts` 接口协作。

## 4. 导入别名与模块解析规范

- 别名唯一来源：
  - TypeScript 类型检查：根 `tsconfig.json` 的 `compilerOptions.paths`（`strict: true`、`moduleResolution: "bundler"`、`target: "ES2022"`、`jsx: "react-jsx"`、`noEmit: true`）。
  - 运行时打包/开发：`apps/web/vite.config.ts` 与 `apps/parent/vite.config.ts` 的 `resolve.alias`（各配本端别名 + 三个共享包指向 `packages/*/src/index.ts`）。
  - 测试运行：`vitest.config.ts` 的 `resolve.alias`（与根 `tsconfig.json` 完全一致）。
- 新增别名规则：优先不新增别名；若确需新增共享包，必须**同步修改根 `tsconfig.json`、`vitest.config.ts` 以及两个 app 的 `vite.config.ts`** 四处，并跑 `npm run typecheck` 与 `npm run test` 验证。
- 禁止 `@/*`；禁止 `apps/web` 引入 `@parent/*` 或反之；`packages/*` 不得反向引用 `apps/*`。
- Python 侧不用 `sys.path` hack 解决常规导入（`app/alembic/env.py` 中针对源码仓库布局的 `sys.path` 兼容是唯一特批例外，且 wheel 安装后不生效）。

## 5. 测试文件位置与命名约定

| 测试类型 | 位置与命名 | 运行器与发现规则 |
|---|---|---|
| 后端 pytest 单元/集成/回归测试 | `tests/test_<主题>.py`（平铺在 `tests/` 下，文件以 `test_` 开头，用例函数 `test_<行为>`） | `python -m pytest tests -q`；共享 fixture 在 `tests/conftest.py`，跨用例基线在 `tests/fixtures/` |
| 共享包单元测试 | 与被测源码同目录：`packages/shared/src/http.test.ts`、`packages/i18n/src/i18n.test.ts`、`packages/ui/src/ui.test.tsx` | Vitest（jsdom），include `packages/**/*.{test,spec}.{ts,tsx}` |
| 教师/家长端单元与组件测试 | 就近放被测 feature/app 目录：`apps/web/src/features/<domain>/Xxx.test.tsx`、`apps/web/src/app/*.test.tsx`、`apps/parent/src/**/*.test.ts(x)` | Vitest，include `apps/**/*.{test,spec}.{ts,tsx}` |
| 前端测试环境支持 | `tests/frontend/setup.tsx`（全局 setupFiles，非测试文件本身需匹配 setup 命名）、`tests/frontend/echarts-mock.ts`；`tests/frontend/` 下也可放 `*.test.tsx` 环境自测 | `vitest.config.ts` 的 `setupFiles` 与 include `tests/frontend/**/*.{test,spec}.{ts,tsx}` |
| 脚本与 workflow/配置测试 | 前端/Node 脚本测试可放 `scripts/*.test.ts`（Vitest include `scripts/**/*.{test,spec}.{ts,tsx}`）；Python 侧脚本/打包/workflow 测试放 `tests/test_workflows.py`、`tests/test_packaging_tools.py` 等 | Vitest 或 pytest 按语言归属 |

前端组件测试统一通过 `tests/frontend/setup.tsx` 导出的 `renderWithProviders(ui, ...)` 渲染（自带 i18n 同步初始化、`I18nextProvider`、独立 retry=false 的 `QueryClientProvider`、`MemoryRouter` 与 `FeedbackHost`），不要在每个测试里手写一套 Provider 树。详细说明见 [测试与验收策略](testing.md)。

## 6. 文档归属与链接约定

### 6.1 文档目录结构（根目录只保留 README / CHANGELOG / LICENSE）

根目录文档白名单：**`README.md`**（项目门面、快速上手、架构图与命令总览）、**`CHANGELOG.md`**（Keep a Changelog 格式）、**`LICENSE`**（Apache-2.0）。其余一切文档一律进 `docs/`，根目录不得再散落《功能说明》《部署指南》之类大文件（这两份旧文档的核心内容已分别并入 [数据与权限](data-and-permissions.md) 与交付文档组，主索引在 [文档总索引](../README.md)）。

`docs/` 内分工固定：

| 位置 | 内容与写作责任 | 结构约束 |
|---|---|---|
| `docs/README.md` | 全库文档地图、AI/开发者阅读顺序、「我要修改什么」定位矩阵（≥28 个场景行，覆盖 20 个后端域名与部署/打包/CI 等场景） | 必须含「定位矩阵」章节字样并提到全部 20 个域名（`scripts/check_doc_links.py` 与 `tests/test_docs_and_versions.py` 强制检查） |
| `docs/architecture/` | 跨域架构决策与全局口径（本组 7 篇：`overview.md`、`backend-modules.md`、`frontend-architecture.md`、`data-and-permissions.md`、`directory-conventions.md`、`i18n.md`、`testing.md`）+ 视觉规范 `ui-design-system.md` | 全局共享口径只在一处写（如满分与权限只详写在 `data-and-permissions.md`），其他文档用相对链接引用而非整段复制 |
| `docs/architecture/adr/` | 架构决策记录（ADR），文件名 `NNNN-kebab-case-title.md`，四位编号递增（当前 `0001`、`0002`、`0003`） | 含状态（Status）、日期、上下文（Context）、决策（Decision）、备选方案（Alternatives Considered）、后果（Consequences）结构；已 Accepted 的 ADR 不改写结论，后续变更新写新 ADR 取代 |
| `docs/architecture/specs/` 与 `docs/architecture/plans/` | 重构批准设计稿（spec）与实施计划（plan）历史快照 | 作为历史决策存档保留；链接检查器显式跳过这两个目录，新写现行架构规则不要只写在历史 spec/plan 里 |
| `docs/features/<domain>/README.md` | 21 篇功能域文档：20 个后端域（目录名 snake_case）+ 家长门户前端 `parent_portal` | **固定 10 个二级标题（`## `）且顺序固定**，每个 H2 必须包含规定关键词（顺序：① 职责+边界；② 入口/使用者+角色；③ 代码地图；④ API；⑤ 数据模型/规则；⑥ 状态流/前端交互；⑦ 跨模块依赖契约；⑧ 测试；⑨ 修改指南/如何扩展；⑩ 已知边界）——由 `scripts/check_doc_links.py` 精确数 `H2_RE` 为 10 并逐个核对关键词，多写第 11 个 `##` 或把 `###` 误写成 `##` 都会导致测试失败（子主题请用 `###`） |
| `docs/delivery/` | 交付与运维五篇（文件名固定）：`development.md`、`configuration-and-deployment.md`、`packages-and-acceptance.md`、`ci-cd.md`、`versioning-and-releases.md` | 分别承载本地开发、环境变量与生产部署、打包与验收、CI 流水线、版本号与发布流程；`configuration-and-deployment.md` 被测试要求保留全部环境变量与部署工具关键词 |
| `docs/assets/` | 静态图片等二进制文档资产（截图放 `docs/assets/images/`，保留 6 张核心截图 `login.png`、`dashboard.png`、`students.png`、`exam-report.png`、`exam-report-charts.png`、`student-analysis.png`） | 文档中引用图片用相对路径（如 `../assets/images/dashboard.png`），并在链接检查前确认真实文件名存在 |

### 6.2 链接与反引号路径自检纪律

仓库文档质量由 `scripts/check_doc_links.py`（`npm run check:docs`）与 `tests/test_docs_and_versions.py` 双重强制：

1. **相对链接必须指向真实存在的文件**：包括 `[文字]` 加 `(相对路径)` 的普通链接与 `[图片alt]` 加 `(相对路径)` 的图片链接；按 Markdown 文件所在目录解析，`#anchor` 与 `?query` 会被剥离后检查文件存在；`http(s)://`、`mailto:`、`tel:`、`data:`、`#` 锚点、`/` 开头的站点绝对路径与 fenced code block（围栏代码块）内的链接会被跳过。**注意：提取器只剥离围栏代码块，不剥离行内反引号代码段**——因此若想举例展示「链接语法长什么样」，请放在围栏代码块里，或写成 `[文字]` 加 `(相对路径)` 这样拆开的形式，不要把 `[文字]` 与 `(相对路径)` 不加间隔地连写成 `](` 形式放在行内反引号里（括号内若是占位中文词会被当成真实相对路径去检查并报不存在）。因此不要链接已被删除的旧文档或尚未创建的随意文件名；目录地图中的目录引用不要写成相对链接指向目录名当文件（链接到具体 `.md`）。
2. **反引号路径存在性检查（`--check-backticks`）**：非围栏代码块内、由单个反引号包裹的 token，如果以 `app/`、`apps/`、`packages/`、`scripts/`、`tools/`、`tests/`、`docs/` 开头，且不含空格、制表符、`*`、`{}`、`<>`、`$`、`\`、`...`，且末尾不是 `/`，剥离可选 `:123` 或 `:12-20` 行号后缀和尾部中文/英文标点后，**必须在仓库根下真实存在**（目录文件皆可）。**严禁依赖“双重反引号嵌套”或“一行反引号个数奇偶错位”来躲避正则匹配**（例如在双反引号里再套一层单反引号包住一个虚构的 `docs/` 路径，或在同一行塞入多反引号围栏示例）——一旦后续编辑改动该行任意一个反引号，配对关系改变就会立刻暴露内部路径导致 pytest 失败。正确写法是直接用符合规则的表达：
   - 写占位路径时用 `app/modules/<domain>/router.py`（含 `<>` 尖括号自动豁免，正常用单个反引号包住即可）；
   - 提已删除的旧目录用带尾斜杠形式 `app/routers/`（尾 `/` 豁免）；提已删除的旧文档或旧单文件（如旧《功能说明》、旧《部署指南》、旧扁平 `models.py`）用《》书名号或**不带 `app/`、`docs/` 前缀的裸文件名**，绝不把带 `docs/` 或 `app/` 前缀的已删除/待删除完整路径写进反引号；
   - 不要写形如 tests/test_architecture.py::test_xxx 的 pytest `::` 节点 ID（`:digits` 正则只剥离数字行号，不剥离 `::`，会把整串当字面路径检查失败；举例时也不加反引号）——应写 `tests/test_architecture.py` 中的 `test_xxx` 函数名（函数名不以目录前缀开头，不触发路径检查）；
   - 跳过前缀 `.cache/`、`.superpowers/`、`node_modules/`、`release-dist/`、`app/static/`、`apps/web/dist`、`apps/parent/dist`、`tools/cpolar/`，以及运行时才生成、被 gitignore 忽略的 `.db` SQLite 文件和 `tools/cpolar` 目录本身均豁免检查，因此干净 checkout（未跑过 pytest、未下载 cpolar）上运行 `--check-backticks` 也不会误报。
3. 修改任何文档后运行 `python scripts/check_doc_links.py --check-backticks`（只查链接/反引号/结构，不碰数据库，可在任何时候安全运行）。

## 7. 构建产物、缓存与 `.gitignore` 约定

以下产物**绝不提交进 Git**（已在根 `.gitignore` 中忽略），文档与代码引用这些目录时也应视为可再生临时产物：

| 产物 / 缓存路径模式 | 由什么生成 | 清理与处置约定 |
|---|---|---|
| `dist/`（含 `apps/web/dist/`、`apps/parent/dist/`） | `vite build`（`npm run build`）及各包构建 | 纯构建输出，可随时重建；不要手工编辑 `dist/` 内文件 |
| `app/static/` | `python tools/build_release.py` 在内嵌 wheel 构建阶段把双端 dist 拷入 `app/static/web` 与 `app/static/parent`，构建结束 `finally` 恢复原状（原本不存在则移除） | 源码 checkout 正常运行时不应残留 `app/static/`；若调试 wheel 内容时手动放入，记得清理以免污染源码启动时的静态目录优先级（`create_app` 优先找包内 `app/static/`） |
| `release-dist/` | `tools/build_release.py` 生成的 wheel、两个 `.tgz`、`*-acceptance.zip`、解包后的 `acceptance/`、外层 `SHA256SUMS.txt`、`manifest.json`、`acceptance-report.json`、失败日志目录及 CI 的 `upload/` | 构建脚本开头调用 `safe_clean_release_dir` 安全清理重建；可随时删除重建，不入库 |
| `coverage/`、`coverage-backend.xml`、`junit-frontend.xml`、`junit-backend.xml` | Vitest `--coverage` / JUnit reporter，pytest `--cov-report=xml` / `--junitxml` | CI 上传为 artifact 用，本地运行后不入库 |
| `.cache/` | 测试/工具缓存 | 可再生缓存，不入库 |
| `.package-staging/`、`.package-cache/` | 打包过程中的 staging 目录与缓存 | Vitest exclude 已排除这两个目录下的测试匹配；不入库 |
| `.venv/`、`venv/`、`__pycache__/`、`*.pyc`、`*.egg-info/`、`build/` | Python 虚拟环境、字节码、`pip install -e` / wheel 构建元数据 | 构建脚本会清理自己新建的 `build/` 与 `.egg-info`；虚拟环境目录不入库 |
| `.env` | `app/bootstrap.py` 首次运行自动生成或用户手工配置 | **绝不提交 `.env`**（含真实 `SECRET_KEY` 与数据库地址）；只提交 `.env.example` 模板。也不要在文档或测试中把真实 `.env` 内容打印出来（验收脚本 `redact_secrets` 专门防泄密） |
| `七下期末.xlsx` | 教师自备的示例成绩 Excel（含真实学生信息） | `.gitignore` 已忽略根级 `七下期末.xlsx`；`bootstrap.py` 只从本地路径查找，绝不打进 wheel |
| `tools/cpolar/` | 用户自行下载的 cpolar 二进制（如 `cpolar.exe`） | 不随仓库分发、不入库；文档引用目录写 `` `tools/cpolar/` `` |
| 根目录 `ddclass.db` / `tests/_test.db` | 本地启动默认 SQLite 库 / pytest 测试库 | 数据文件不入库；`tests/_test.db` 由 `tests/conftest.py` 在导入时删除重建（并发跑两个 pytest 会互相破坏，严禁并行） |

## 8. 常见修改场景的标准落位步骤

### 8.1 新增后端业务字段（不改 API 路径）

1. 修改归属域 `app/modules/<domain>/models.py` 的 ORM 字段（不要新建第二个模型类定义同名表）。
2. 在 `app/alembic/versions/` 新增一个 revision 文件（新 `revision` id、`down_revision` 指向当前 head，SQLite 兼容写法使用 `batch_alter_table` 或确保在 batch 模式下生成），确保链尾唯一 head。
3. 修改归属域 `app/modules/<domain>/schemas.py` 的请求/响应模型（注意 Optional 与默认值对旧客户端的向后兼容；若希望支持显式清空字段，用 `model_fields_set` 判断字段是否显式传入，而不是只判断 `is not None`）。
4. 更新 `app/modules/<domain>/router.py` 或 `service.py` 的读写逻辑；涉及跨域只读模型可直接 import 对方 `models.py`，但禁止 import 对方 `router.py`。
5. 在 `tests/test_<domain>_<topic>.py` 新增回归测试（先 RED 后 GREEN），确认 139 路由对与 26 表名集合**未变**（若只是加列，表集合不变、路由不变；若加新表则属于需要显式更新基线与 ADR 评审的重大变更，2.0 重构基线冻结期内禁止）。
6. 更新 `docs/features/<domain>/README.md`（保持 10 个 H2 不变，只改各节内容与 `###` 子节）以及本模块相关的口径说明。

### 8.2 修改或扩展既有 API 行为

1. 优先在不改变 `(method, path)` 的前提下演进可选查询参数或可选响应字段；严禁在 2.0 兼容承诺期内删除/改名既有响应字段或改变默认行为语义（如满分口径、权限范围）。
2. 检查是否触达跨模块共享口径（满分改 `scores/service.py`、权限改 `core/permissions.py`、范围改 `core/dependencies.py`），不要在单个路由里写分叉实现。
3. 同步补 pytest 回归（权限边界 403、班级范围、边界值、删除级联、日期解析等），并在 `docs/features/<domain>/README.md` 的 API 节记录特殊参数与错误码。

### 8.3 新增教师端页面或修改页面交互

1. 按 §3.2 创建 `features/<domain>/XxxPage.tsx`（默认导出）与必要的 `api.ts` / `logic.ts` / `components/` / `types.ts`。
2. 在 `router.tsx`（`ROUTE_MODULE_PATHS`）与 `navigation.ts`（路径常量与菜单元数据）登记；仅 admin 页面加 `ADMIN_REQUIRED_PATHS` 并确认后端接口本身也有 admin 校验。
3. 所有可见文案使用 `t('ns:key')` 并在 `packages/i18n/src/locales/zh-CN/<ns>.json` 与 `en-US/<ns>.json` 同步补齐自然中英文（扁平 key、ICU 参数）；UI 组件只用 `@teacher-desk/ui` 或 Tailwind 组合，禁用 `.el-`、Element Plus 与外部 CDN 字体。
4. 数据请求用 TanStack Query 管理，mutation 成功后 `invalidateQueries` 对应 queryKey；弹窗确认用 `confirmDialog`，提示用 `toast`。
5. 就近新增 `logic.test.ts` 或 `XxxPage.test.tsx`（用 `renderWithProviders`），跑 `npm run i18n:check`、`npm run typecheck`、`npm run test` 与 `python scripts/check_doc_links.py --check-backticks`。
6. 更新对应 `docs/features/<domain>/README.md` 的前端入口/代码地图/状态流三节（保持 10 个 H2 固定）。

### 8.4 新增一条文案或一个共享组件

- 文案：见 [国际化架构 §新增文案 Checklist](i18n.md)（不要先跑 extract 后直接提交占位译文）。
- 共享 UI 组件：只有当**两个以上端或同一端多个 feature 确实复用、且不依赖具体业务接口**时才放进 `packages/ui/src/components/` 并从 `packages/ui/src/index.ts` 导出，配 `ui` 测试与 Story 式用法注释；只被一个业务域使用的弹窗/卡片留在该 feature 的 `components/` 内。

## 9. 相关文档

- [架构总览](overview.md)、[后端模块与分层](backend-modules.md)、[前端架构](frontend-architecture.md)、[国际化架构](i18n.md)、[测试与验收策略](testing.md)
- [文档总索引](../README.md)、[根 README](../../README.md)、[CHANGELOG](../../CHANGELOG.md)
- 日常本地开发命令见 [开发指南](../delivery/development.md)。
