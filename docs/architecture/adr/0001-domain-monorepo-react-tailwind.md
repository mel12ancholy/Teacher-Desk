# ADR 0001：采用领域 Monorepo、React 19 + Tailwind v4 与后端 20 领域模块化

- **状态（Status）**：Accepted（已接受）
- **日期（Date）**：2026-12-29
- **决策范围**：Teacher Desk 2.0 的前端框架与技术栈、Monorepo 工程拓扑、后端代码组织与 API/数据兼容边界、迁移落地纪律。

## 1. 上下文（Context）

重构前（1.x 时代）仓库由三部分松耦合的源码目录组成：

1. **FastAPI 后端**：20 个路由模块平铺在旧 `app/` 下的 `routers/` 目录（即旧 `app/routers/`），ORM 模型集中在单个 `models.py`（约 481 行），Pydantic 模型集中在单个 `schemas.py`（约 669 行）；满分计算、权限判断、配置、数据库、限流、JWT 与通用业务服务各自为 `app/` 根下的扁平文件（`scoring.py`、`permissions.py`、`config.py`、`database.py`、`ratelimit.py`、`auth.py`、`services.py`）。后端没有 Python 包元数据（无 `pyproject.toml`），只能靠源码目录运行；跨模块改动需要同时编辑多个巨型单文件，多人/多代理并行开发频繁冲突。
2. **教师端 Vue 3 + Element Plus**：独立目录 `frontend/`，使用 Vue 3 + Element Plus + Pinia + Vue Router + ECharts，22 个路由页面与 `components/` 下 14 个业务子组件大量直接调用未封装的 `axios` 和 Element Plus 命令式 API（`ElMessage`、`ElMessageBox`）；状态、请求解包、错误提示散落在各页面中；本地配置 `src/config/pages.js` 与菜单/权限逻辑重复维护。
3. **家长端 Vue 3 + Element Plus**：另一个独立目录 `parent-portal/`，自带一套独立的 `package.json`、`node_modules`、Vite 配置与 HTTP 封装，与教师端没有任何共享代码机制；连 HTTP 解包、Excel 工具、日期格式化都要两边各写一遍或互相复制粘贴。

由此产生的问题：

- **双前端工程孤岛**：两个独立 npm 目录需要分别 `npm install`、各自维护依赖版本（极易出现 axios、echarts、Vite 版本漂移），没有共享包边界，通用 UI 模式或工具函数无法安全复用。
- **样式与 UI 体系陈旧且重**：Element Plus 全量组件样式与 `.el-*` 类名耦合深，主题定制与响应式布局受制于组件库默认 DOM 结构；页面视觉风格不统一，且打包产物较重。
- **后端模型/Schema 上帝文件**：一个领域改动要碰公共 `models.py` 和 `schemas.py`，合并冲突高发；跨模块随意导入 `router` 或重复实现权限判断的风险随功能增加而上升。
- **路径别名冲突隐患**：两个前端若各自沿用 Vue CLI/Vite 习惯的 `@/*` 指向各自 `src/`，一旦纳入同一个 TypeScript 工程做 `tsc` 与同一个 Vitest 进程跑测试，`@/*` 只能映射到一个目录，必然解析错乱。
- **交付不可复现**：用户只能克隆源码现场安装依赖运行，缺乏版本锁定与可安装产物（软件包交付决策另见 [ADR 0002](0002-software-package-acceptance.md)，i18n 与版本策略见 [ADR 0003](0003-i18n-and-versioned-delivery.md)）。

同时，重构有一条**不可谈判的业务红线**：已在使用系统的学校与班主任不能因为升级丢失历史数据，已有前端功能、URL 与后端 API 调用契约不能因为内部换框架而破坏。

## 2. 决策（Decision）

### 2.1 前端：React 19 + TypeScript strict + Tailwind CSS v4，迁移到 npm workspaces Monorepo

1. **两个前端统一迁移到 React 19 + TypeScript（`strict: true`）**，替代 Vue 3 + Element Plus：
   - 教师端落到 `apps/web`（npm 包 `@teacher-desk/web`），家长端落到 `apps/parent`（npm 包 `@teacher-desk/parent`）；
   - 路由统一使用 `react-router-dom` v7（`BrowserRouter` 读取 `import.meta.env.BASE_URL`）；
   - 服务端数据缓存统一使用 TanStack Query v5；教师端客户端会话/壳状态使用 zustand v5（`authStore`），家长端使用 localStorage + 轻量 hooks；
   - 图表统一使用 ECharts 5（封装在共享包 `EChart.tsx` 中），Excel 统一使用精确锁定版本的 `xlsx 0.18.5`。
2. **采用 npm workspaces 单一根工程**：根 `package.json` 声明 `workspaces: ["apps/*", "packages/*"]`，依赖在仓库根统一安装与锁定（单一 `package-lock.json`），消除两个前端各自维护 `node_modules` 与版本漂移。提供统一根脚本：`dev`（同时拉起后端与两个 Vite）、`build`、`typecheck`、`test`、`test:coverage`、`i18n:*`、`check:docs`、`check:versions`、`build:package`。
3. **抽出三个内部源码型共享包**（版本均与主版本 `2.0.0` 对齐，`private: true`，`main`/`types`/`exports` 直接指向 `./src/index.ts`，不引入额外的库打包构建步骤，由应用的 Vite 与 Vitest 直接编译 TS 源码）：
   - `@teacher-desk/shared`（`packages/shared`）：`createHttpClient`（axios 封装、统一 `response.data` 解包、`detail` 错误提取、`messages` 可注入错误文案、401 回调钩子）与 Excel 工具（`readExcelRows`/`downloadExcel`）；无 UI 依赖，不依赖 React。
   - `@teacher-desk/i18n`（`packages/i18n`）：i18next + `i18next-icu`（`intl-messageformat`）单例初始化、全部 namespace 的 locale JSON、`Intl` 格式化函数（详见 [ADR 0003](0003-i18n-and-versioned-delivery.md) 与 [国际化架构](../i18n.md)）。
   - `@teacher-desk/ui`（`packages/ui`）：shadcn/ui 风格、**源码直接归仓库管理**的基础组件（位于 `packages/ui/src/components/`，27 个组件文件）+ Radix UI primitives（仅用于 Dialog、DropdownMenu、Switch、Tabs、Checkbox、RadioGroup、Label、Slot 等复杂无障碍交互原语）+ `cva`/`clsx`/`tailwind-merge` 的 `cn()` 工具 + `sonner` 驱动的 Promise 化弹窗/toast（`confirmDialog`/`alertDialog`/`promptDialog`/`FeedbackHost`）+ `EChart` 封装。`Select` 默认用样式化原生 `<select>` 保证键盘与表单可访问性。
4. **样式全面采用 Tailwind CSS v4**：
   - 通过 `@tailwindcss/vite` 插件与 CSS-first 配置（`index.css` 中导入 Tailwind 并以 CSS 变量 / `@theme inline` 暴露设计令牌），不维护旧式 JS Tailwind 配置文件；
   - 采用「讲台松石 · 纸面工作台」视觉体系（色彩与布局令牌见 [视觉设计系统](../ui-design-system.md)，核心约束也汇总在 [前端架构](../frontend-architecture.md)）；
   - 彻底清除 Element Plus 与 Vue 遗留：**禁止新增 `.vue` 文件、禁止依赖 Element Plus、禁止 `.el-` CSS 类或外部字体 CDN**。

### 2.2 路由、守卫与状态边界的显式契约

- 教师端保留全部 **22 条注册 URL**（`/login` 公开 + 21 个受保护 URL），家长端保留 **5 条路由**（`/login`、`/home`、`/scores`、`/homework`、`/notifications`，`/` 重定向 `/login`）。
- 教师端页面统一 `export default function XxxPage()`，在 `apps/web/src/app/router.tsx` 中通过显式 `ROUTE_MODULE_PATHS`（URL → `'../features/.../*Page.tsx'` 字符串）配合 `import.meta.glob('../features/*/*Page.tsx')` + `React.lazy` 懒加载（不静态 import 22 个页面，控制首屏 bundle），`<Suspense>` 回退统一 `LoadingState`。
- 路由守卫抽成**纯函数** `routeAccessDecision`（教师端 `apps/web/src/app/guards.ts`）与 `parentAccessDecision`（家长端 `apps/parent/src/app/guards.ts`），由响应式订阅 zustand/localStorage 状态的组件执行 `<Navigate replace>`，保证守卫规则可用 Vitest 无 DOM 直接穷举测试。
- 页面元数据（`PAGE_REGISTRY`、`PROTECTED_ROUTE_PATHS`、`ADMIN_REQUIRED_PATHS` 6 项、`NON_HIDEABLE_PATHS`、`ADMIN_ALWAYS_ACCESSIBLE_PATHS`）集中定义在 `navigation.ts`，页面可见性矩阵模型独立在 `page_access/model.ts`。

### 2.3 导入别名：`@web/*` 与 `@parent/*` 替代冲突的 `@/*`

- 明确**废弃并禁用 `@/*` 别名**：因为教师与家长两个 `src` 根共存于同一个根 `tsconfig.json`、同一个 `vitest.config.ts` 与同一个 `npm run typecheck` 进程中，单一路径别名 `@/*` 无法无歧义地映射到两个目录；按环境动态切 tsconfig 又会导致 IDE 跳转与测试运行结果不一致。
- 改用带应用前缀的显式别名：
  - `@web/*` → `apps/web/src/*`（仅教师端使用）；
  - `@parent/*` → `apps/parent/src/*`（仅家长端使用）；
  - `@teacher-desk/ui`、`@teacher-desk/shared`、`@teacher-desk/i18n` → 对应共享包源码入口 `packages/*/src/index.ts`。
- 别名同步维护四处：根 `tsconfig.json`、根 `vitest.config.ts`、`apps/web/vite.config.ts`（只配 `@web` + 共享包）、`apps/parent/vite.config.ts`（只配 `@parent` + 共享包）。各 app 的 Vite 构建只注入本端别名，进一步在物理上防止 `apps/web` 代码误 import `@parent/*` 后被打包通过。

### 2.4 后端：从扁平单文件迁移到 20 个领域模块 + 轻量 `core` + 聚合兼容层

1. **20 个领域包**：统一放在 `app/modules/<domain>/` 下（域名列表与 `tests/test_architecture.py` 的 `DOMAINS` 完全一致：`auth`、`users`、`classes`、`students`、`subjects`、`teachers`、`semesters`、`scores`、`analytics`、`dashboard`、`attendance`、`seating`、`conduct`、`points`、`homework`、`notifications`、`parent`、`settings`、`logs`、`page_access`）。每域必有 `__init__.py` 和导出 `APIRouter` 实例 `router` 的 `router.py`；按真实归属拥有 `models.py`（16 个域，共 **26 张表**）、`schemas.py`（18 个域，共 **90 个 Schema 类**）；需要跨模块复用的业务逻辑下沉到本域 `service.py`（目前 `logs`、`scores`、`settings` 三个域有 `service.py`）。
2. **`app/core/` 收敛横切能力**：`config.py`（Settings 与弱密钥守卫）、`database.py`（engine/SessionLocal/Base/get_db，`autoflush=False`）、`security.py`（JWT/bcrypt 与 `get_current_user`/`get_current_active_user`）、`permissions.py`（统一角色判断，大小写容错）、`dependencies.py`（班级数据范围唯一入口 `get_accessible_class_ids`）、`ratelimit.py`（登录与家长端内存限流中间件）、`spa.py`（`SPAStaticFiles`/`SPAStaticMount` 与保留前缀）。
3. **聚合包保留旧导入兼容**：`app/models/__init__.py` 重导出全部 **29 个原始 model 符号**（26 个 ORM 类 + `UserRole`、`Gender`、`AttendanceStatus` 3 个 Enum），`app/schemas/__init__.py` 重导出全部 **90 个原始 schema 符号**。测试强制要求聚合导出与领域模块内定义是同一类对象（`is` 相等）且 `cls.__module__` 指向归属领域模块——即聚合包只是 re-export 薄壳，**真实定义唯一在领域模块里**，既不破坏旧 `from app.models import X` 习惯，又不产生双份模型元数据。`Base.metadata.create_all` 与 Alembic `env.py` 前必须 `import app.models` 确保 26 表全部注册。
4. **应用入口模块化组装**：`app/main.py` 提供 `create_app(static_dir=None)` 工厂，以绝对导入显式导入并 `include_router` 注册全部 20 个领域 `router`，外加 3 个根级自定义端点（`GET /`、`GET /health`、`GET /api/bing-background`）与 FastAPI 默认 4 个文档路由，形成 **139 个非 HEAD/OPTIONS `(method, path)` 对**的精确基线（详见 [后端模块与分层](../backend-modules.md) 与 [数据与权限](../data-and-permissions.md)）。

### 2.5 跨模块与依赖方向的硬边界（AST 强制，不靠口头约定）

用 `tests/test_architecture.py` 把架构规则写成自动化 AST 测试，每次 pytest 强制执行：

- **router 只能由 `app/main.py` 导入**：除 `app/main.py` 外，`app/` 下任何 `.py` 禁止导入 `app.modules.<d>.router`（包括 `from app.modules.<d> import router` 和相对导入解析命中）。这从机制上保证 `service.py` 与 `models.py` 不会反向依赖 HTTP 路由层，杜绝路由间互相调用造成的循环依赖网。
- **彻底禁用旧路径**：禁止 `app.routers`、旧扁平 `app.auth`/`database`/`permissions`/`ratelimit`/`config`/`scoring`/`services` 导入（连测试字符串常量与子进程 `-c` 脚本内的旧 import 也扫描拦截）。旧单文件 `models.py`/`schemas.py` 由包目录 `app/models/`、`app/schemas/` 取代。
- **允许的跨域依赖**：业务上确需跨域查询时，允许显式导入**他域的 `models.py`（ORM 模型）、`schemas.py`（如 `dashboard` 导入 `scores.schemas.ScoreResponse`）与共享 `service.py`（如各域调用 `scores.service` 满分函数、调用 `logs.service.LogService` 写日志）**——即数据模型与服务可共享，但 HTTP 路由处理器绝不跨域调用（需要内部能力时提取到 service，而不是在一个路由函数里直接调另一个 router 的处理函数，后者会绕过依赖注入语义与参数校验并产生循环引用）。

### 2.6 兼容承诺与迁移落地纪律（不执行 `git mv`，由工作区文件操作与主线程合并收口）

- **兼容承诺冻结**：
  - API：139 个非 HEAD/OPTIONS `(method, path)` 对和 `/api/` 路径集合严格等于基线 `tests/fixtures/api_and_model_baseline.json`；请求/响应字段、Bearer JWT 认证方式、错误码语义不变；OpenAPI 路径与方法集合保持 parity（SPA `Mount` 不进 OpenAPI、不进 139 对）。
  - 数据库：26 张 ORM 表名集合不变；旧库数据通过内嵌 Alembic 迁移或「旧库 `create_all` + `stamp head`」无损升级纳管，不丢数据；旧业务数据口径（三层满分、折算三率、年级均分、级联删除等）原样保留并修正明确的历史 bug（详见 [数据与权限](../data-and-permissions.md)）。
  - 页面：教师端 22 个 URL 与家长端 5 个视图全部保留，家长端原始分口径、页面可见性配置、作业/通知/积分权限规则保持兼容。
- **迁移执行纪律——不执行 `git mv`、子代理不执行任何 git 写命令**：
  - 本次重构采用 Subagent-Driven Development（多个子代理共享同一工作目录并行迁移不同切片）。若每个子代理自行运行 `git mv` / `git add` / `git commit`，多个进程会争抢 `.git/index.lock` 导致锁冲突与命令失败，且会把其他代理尚未完成的半成品改动混入暂存区/提交，破坏各自独立的测试边界与审查。
  - 因此规定：**所有迁移通过普通文件系统操作完成**（在新路径创建模块文件、旧路径文件在确认迁移完成后由集成收口步骤统一删除），子代理**严禁执行任何 git 写命令**（甚至不依赖 `git status`/`git log` 做完成判断）；由各切片的契约测试（路由基线、模型归属、页面存在性、导入边界 AST 测试）保证「新位置已正确落地、旧引用已清零」，最后由主线程/集成者在确认旧实现无残留后统一移除旧 `frontend/`、`parent-portal/`、旧扁平后端文件与旧文档，并由 `tests/test_docs_and_versions.py` 中的遗留目录清理测试锁定结果。
  - 由此带来的取舍：Git 在查看这些文件的历史时，可能把大规模新建识别为 rename 阈值边界上的删除+新增（`git log --follow` 追溯不如原地修改连续）。我们接受这一点代价，换取并行迁移期间零 git 锁冲突、零误提交、以及可机器验证的原子切片边界；原设计决策与历史脉络通过本文、ADR 与 `docs/architecture/specs/` 设计文档完整保留。

## 3. 备选方案（Alternatives Considered）

### 方案 A：保留 Vue 3 + Element Plus，只做目录整理与后端模块化

- **优点**：前端页面不用重写框架层，迁移风险与工作量较小；Vue 团队上手快。
- **不选原因**：仍然无法根治 Element Plus 样式/主题耦合与双独立 npm 工程孤岛问题；Element Plus 命令式弹窗与 `axios` 直调模式已在 22+5 个页面扩散，仅换目录无法统一 UI 质量与 i18n 门禁（Vue SFC 模板编译对现有 AST 工具链与 React 测试生态的复用也不一致）；决策方希望在 2.0 一次性完成前端技术栈现代化并建立强类型 React 工程体系。

### 方案 B：前端用 React，但保持 `frontend-react/` 与 `parent-react/` 两个独立 npm 目录（不进 workspaces）

- **优点**：npm 目录结构与旧版一致，概念简单。
- **不选原因**：仍需复制两份 `package.json`/`node_modules` 与依赖版本管理；共享 `http.ts`、Excel、i18n 语言包与基础组件只能靠跨目录相对路径硬引用（破坏包边界、构建外部文件监听受限）或复制代码（必然漂移）；统一 `typecheck` 与 Vitest 多项目运行配置繁琐。npm workspaces 原生受 npm 与 Node 支持，无需引入 pnpm/turborepo 额外工具链成本即可获得单 lockfile 与本地包链接。

### 方案 C：后端保留 20 个扁平 router 文件，只拆 `models.py`/`schemas.py`

- **优点**：文件移动最少。
- **不选原因**：领域规则、Schema、模型与 HTTP 处理分离在不相干的目录树里，改一个功能仍要在三处目录跳转；且 `models.py`/`schemas.py` 依然是并行修改冲突热点。按 `app/modules/<domain>/` 高内聚组织后，每个域自包含 `router/models/schemas/service`，不同代理并行负责不同域时几乎零文件重叠。

### 方案 D：前后端共享代码用单包内 `@/*` + 每个应用独立 tsconfig/project references

- **优点**：`@/` 写法短，接近旧 Vue 习惯。
- **不选原因**：仓库根的 `npm run typecheck`（单一 `tsc -p tsconfig.json --noEmit`）与根 `vitest.config.ts`（单一 Vitest 进程同时跑两个 app 测试）都需要无歧义解析两个 `src` 根；`@web/*`/`@parent/*` 自解释性强、看到 import 路径立刻知道属于哪一端，且彻底杜绝跨端误引用。

### 方案 E：把全部 UI 组件/业务组件都塞进 `@teacher-desk/ui` 共享包

- **不选原因**：教师端后台与家长端移动门户的交互密度、信息架构差异很大（桌面侧栏表格工作台 vs 移动优先卡片查询），强行共享业务组件会让 props 充满 `if (isParent)` 分支。决策为：共享包只放**通用无业务 UI 原语、HTTP/Excel 工具与 i18n**；具体业务组件（如成绩导入弹窗）留在所属端的 feature `components/` 内。

## 4. 后果（Consequences）

### 4.1 正面影响

1. **并行开发与维护效率大幅提升**：后端按 20 域分包、语言包按 23 个 namespace 分 JSON、前端按 feature 分目录，多个开发者/子代理同时修改不同业务域时几乎不触碰同一个文件；全局共享口径（满分、权限、限流）各自只有唯一实现文件。
2. **兼容性可机器证明**：139 个路由对、26 张表、29 个 model 符号、90 个 schema 符号都有基线/归属测试锁定，且在新子进程隔离复核；前端 22+5 路由与页面文件路径显式映射并由契约测试核对。重构不会悄悄弄丢接口或改坏表结构。
3. **依赖与类型统一**：单一根 `package-lock.json`、单一 `tsc --noEmit` strict 类型检查、统一 Vitest 配置；Python 侧有正式 `pyproject.toml` 与锁定依赖（含 `bcrypt==4.0.1`、`httpx==0.26.0` 等关键兼容锁版），为 wheel 交付铺平道路。
4. **测试友好**：路由守卫、页面可见性模型、Excel 映射、座次矩阵、图表 option 等被抽成纯 TS 函数；后端 `create_app` 工厂 + 共享 `service.py` 便于单测；统一 `renderWithProviders` 让组件测试摆脱重复 Provider 样板。
5. **视觉与交互一致性**：Tailwind v4 + 自有源码组件 + 「讲台松石」令牌取代黑盒组件库默认外观，无障碍原语（Radix）与弹窗 Promise 队列集中管理，离线环境零外部字体/CDN 依赖。

### 4.2 负面代价与风险

1. **重写工作量与行为细节回归风险**：Vue 模板与 Element Plus 表单/表格重写为 React 受控组件，交互细节（如弹窗重置时机、表格多选、批量导入预览、拖拽排序）容易出现行为偏差或死循环依赖。
   - *缓解*：以旧后端 router 与旧页面行为为准逐条核对业务规则（如作业 PUT 非 None 才更新、`hidden_pages` 各守卫分支、考勤 upsert 差异），先写失败测试（RED）再实现到 GREEN；纯逻辑下沉到 `logic.ts` 用大量 Vitest 覆盖，组件测试覆盖关键用户流。
2. **学习曲线与思维转换**：开发者需适应 React Hooks 闭包与依赖数组、TanStack Query 缓存失效模型，而不是 Vue 响应式 ref/reactive 自动追踪；zustand 与 Query 职责若混淆会导致服务端数据存进全局 store 不同步。
   - *缓解*：在 [前端架构](../frontend-architecture.md) 明确三层状态划分（服务端状态归 Query、会话壳归 store、局部表单归 `useState`）与 feature 文件约定。
3. **包体与源码分发取舍**：`packages/*` 直接以 TS 源码作为入口（`exports: "./src/index.ts"`），要求消费方构建工具（Vite/Vitest）编译这些包，外部纯 Node 环境不能直接 `require('@teacher-desk/ui')`。由于它们都是 `private: true` 仅在本仓库内消费，且发布给最终用户的是**预构建好的 `dist/`（打进 tgz 与 wheel）**，最终用户从不直接运行 TS 源码，因此该代价在交付形态下完全不可见（与 [ADR 0002](0002-software-package-acceptance.md) 的预构建 tgz 决策自洽）。
4. **Git 文件重命名追踪断点**：不用 `git mv` 且新旧路径跨度大（如 `views/Scores.vue` → `features/scores/ScoresPage.tsx` 本身连扩展名和框架都变了，git 本来也无法追踪为纯 rename），历史追溯主要靠 ADR 与组件对应表（已在 [前端架构 §8](../frontend-architecture.md) 给出完整对照）。
5. **后端仍有部分逻辑保留在 `router.py`**：2.0 为了控制重构风险与保持行为不变，没有强行把所有业务逻辑抽成 service 层（20 个域中只有 3 个有 `service.py`），部分 `router.py` 仍较长。
   - *缓解*：以硬边界（禁跨域导入 router、禁重复权限实现、共享逻辑必须进 `core` 或本域 `service`）防止腐化；后续新增跨域复用逻辑时按规则逐步下沉 `service.py`，不要求一次性大改写引入回归。

## 5. 相关链接与验证依据

- 实施设计稿（历史快照）：[重构设计规格](../specs/2026-12-29-domain-monorepo-react-refactor-design.md)（位于 `docs/architecture/specs/`，属历史批准稿，现行规则以本 ADR 与 architecture 各篇为准）
- 现行架构文档：[架构总览](../overview.md)、[后端模块与分层](../backend-modules.md)、[前端架构](../frontend-architecture.md)、[数据与权限](../data-and-permissions.md)、[目录与命名规范](../directory-conventions.md)
- 验证测试：`tests/test_architecture.py`、`tests/test_cli_and_packaging.py`、`tests/test_docs_and_versions.py`（均可在仓库根通过 pytest 运行，注意串行独占）
- 相关决策：[ADR 0002：软件包交付与黑盒验收](0002-software-package-acceptance.md)、[ADR 0003：国际化与版本化交付](0003-i18n-and-versioned-delivery.md)
