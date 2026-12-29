# Teacher Desk 全栈领域化与 React/Tailwind 重构设计

- 状态：已获用户批准（2026-12-29）
- 版本目标：`2.0.0`（前端框架与工程结构发生重大不兼容变更，后端 HTTP API 保持向后兼容）
- 远程仓库：`https://github.com/mel12ancholy/Teacher-Desk.git`

## 1. 背景、意图与成功标准

当前仓库由 FastAPI 后端、Vue 3 + Element Plus 班主任端、Vue 3 + Element Plus 家长端组成。后端有 20 个扁平路由文件，ORM 模型和 Pydantic Schema 分别集中在 481 行和 669 行的单文件中；前端 22 个页面、17 个业务组件、5 个家长端视图大量直接调用未封装的 `axios` 和 Element Plus 命令式 API；文档只有两份大而全的说明；没有 Python 软件包元数据，也没有 GitHub Actions CI/CD。

本次重构的目标是让开发者与 AI 能按“功能领域”从一个入口文档直达对应的前端页面/组件、后端路由/业务/模型、测试与验收脚本，并将整个系统以可安装、可自动验收的软件包交付。成功标准：

1. 仓库源码中不再依赖 Vue、Vue Router、Pinia、Element Plus 或 `@vitejs/plugin-vue`；班主任端与家长端全部使用 React + TypeScript + Tailwind CSS 完整实现现有功能。
2. 后端实现按领域放入 `app/modules/<domain>/`，共享基础设施放入 `app/core/`；保留所有现有 `/api/...` 路径、请求/响应结构、权限、限流、满分口径、级联删除和数据库迁移语义。
3. 每个功能领域有独立中文介绍文档，并统一由 `docs/README.md` 按需求场景索引；根目录 README 更新为新架构与入口。
4. CI 在每次 push/PR 执行后端测试、前端类型检查与测试、构建、打包及干净环境软件包验收；打 `v*` 标签时将验收包、wheel、npm `.tgz` 和校验和发布到 GitHub Releases。
5. 本地已有未提交改动、`.env`、本地数据库、未跟踪根目录调试脚本和隐私 Excel 文件不被覆盖、删除或打入软件包。

## 2. 目标、非目标与反目标

### 目标

- 同域名贯通后端模块、前端 feature 与文档目录，降低 AI 检索成本。
- 前端迁移至 React 19、TypeScript strict、Vite、Tailwind CSS v4，以及适合 AI 编写和维护的本地组件源码。
- 统一前端网络层、错误提示、认证态和权限守卫，消除当前多份 `axios.create`、裸 `axios` 调用和拦截器返回层级不一致的问题。
- 软件包具备明确版本、可校验哈希、自包含数据库迁移和前端静态产物，可在不挂载源码目录的情况下安装验收。
- CI/CD 使用最小权限令牌、锁定依赖缓存和可复现构建步骤。

### 非目标

- 不新增课程表、年级排名、赋分、PDF/Word 报告等未存在功能。
- 不改变数据库表结构或编写新的业务迁移（仅迁移 Alembic 脚本存放位置）。
- 不向公共 PyPI 或 npm Registry 发布包（无需额外账号令牌；默认发布到 GitHub Releases）。
- 不引入 Kubernetes、微服务或消息队列。
- 不提交 git commit、tag 或主动 push 远程分支（除非用户之后明确要求）。

### 反目标（必须避免）

- 用占位页面、空按钮或“开发中”提示替代现有功能。
- 为绕过迁移保留 Vue 运行时或以 Web Component 内嵌旧 Vue 页面。
- 打包 `.env`、`*.db`、`七下期末.xlsx`、`.venv`、`node_modules` 或本地 `tools/cpolar`。
- 破坏现有 SQLite 默认库位置（从仓库根目录启动时仍默认使用根目录 `.env` 和 `ddclass.db`）。

## 3. Approaches（已评估方案与决策）

### 方案 1：全栈领域切片 Monorepo + 一体化可安装软件包（已选）

后端、前端和文档采用同名领域切片；React + Tailwind + 本地 Radix 组件；产出内嵌前端与迁移的 Python wheel、可独立运行的两套前端 npm `.tgz` 和一键验收 ZIP。用户已批准此方案。

- 优点：需求定位路径最短、技术栈单一、包验收可以在干净环境自动化闭环。
- 代价：迁移代码量大，需要重建基础 UI 组件并严格回归所有交互。

### 方案 2：保守目录迁移

保留 `frontend/`、`parent-portal/` 和后端扁平路由/模型文件，仅替换前端框架与文档。

- 放弃原因：后端跨领域耦合和扁平检索问题未解决，软件包仍需多进程手工拼装，不满足“整体重构功能结构”。

### 方案 3：领域 Monorepo + Ant Design React

结构同方案 1，但 UI 使用 Ant Design React，Tailwind 辅助布局。

- 放弃原因：保留组件库主题与 Tailwind 双套样式范式，不如本地 Tailwind 组件适合 vibe coding 和 AI 精确修改。

## 4. 约束与兼容基线

- 本地环境：Python 3.11、Node.js 22、npm 10；CI 使用 Python 3.11（并在 backend matrix 增加 3.12）和 Node 22。
- 运行时依赖锁：`bcrypt==4.0.1`、`httpx==0.26.0` 与 FastAPI 0.109 / passlib 1.7.4 的兼容性约束保持不变。
- 权限唯一入口：`app/core/permissions.py`；班级范围唯一入口：`app/core/dependencies.py`（或 `app/modules/classes/service.py` 被 core 引用，最终只保留一处实现，并从该处显式导入）。
- 满分计算唯一入口：`app/modules/scores/service.py`（纯计算函数与物化/查询服务内聚），其他模块只调用公开函数，不复制公式。
- 模型注册：SQLAlchemy 字符串 relationship 与跨域 ForeignKey 继续按表名解析；`app/models/__init__.py` 作为**模型聚合注册与导出模块**，显式导入所有领域 `models.py` 并 re-export 类名，不存放模型定义。Alembic、测试和 `create_all` 导入它确保 `Base.metadata` 完整。
- Schema 聚合：`app/schemas/__init__.py` 仅做跨模块兼容 re-export（如旧脚本使用），领域实现只从所属 `models.py` / `schemas.py` 显式导入；跨域 schema（例如 Dashboard 引用 ScoreResponse）显式从所属模块导入。
- 当前工作区未提交改动：`.env.example` 为 modified，`.trae/documents/...` 与 `.workbuddy-ai/...` 为 deleted。保留原状，不 `git checkout` 恢复也不擅自提交。若 `.env.example` 的既有修改与端口/密钥说明有关，在新文档中读取现状而不是覆盖该文件。

## 5. 总体目录结构

```text
Teacher-Desk/
├── apps/
│   ├── web/                            # 班主任端（React + TS + Tailwind）
│   │   ├── bin/serve.mjs               # 仅依赖 Node 内置模块的静态服务 + /api 代理
│   │   ├── public/                     # 静态资源（如需）
│   │   └── src/
│   │       ├── app/                    # router.tsx、guards、providers、Layout、navigation.ts
│   │       ├── features/<domain>/      # api.ts、hooks.ts、components/、页面组件
│   │       ├── index.css               # Tailwind v4 + 主题 token + @source 扫描 workspace 包
│   │       ├── main.tsx
│   │       └── vite-env.d.ts
│   └── parent/                         # 家长端（同构，feature 按家长功能划分）
│       ├── bin/serve.mjs
│       └── src/{app,features/<domain>,index.css,main.tsx}
├── packages/
│   ├── ui/                             # 本地源码 UI 组件库（不引入运行时 Element Plus）
│   │   └── src/{components,charts,feedback,lib}/
│   ├── shared/                         # HTTP client、类型、常量、Excel/日期/分数工具
│   └── i18n/                           # i18next/ICU 初始化、语言检测、Intl 格式化、按领域语言包
├── app/
│   ├── core/                           # config、database、security、permissions、ratelimit、dependencies
│   ├── modules/<domain>/               # __init__.py、router.py、schemas.py、models.py（按需）、service.py（按需）
│   ├── models/__init__.py              # ORM 聚合注册与 re-export（无类定义）
│   ├── schemas/__init__.py             # Schema 聚合 re-export（无类定义）
│   ├── alembic/                        # env.py、script.py.mako、versions/*
│   ├── static/                         # 打包阶段生成并忽略 git（web/、parent/）
│   ├── bootstrap.py                    # Alembic upgrade/stamp、标准科目/账号/可选 xlsx 初始化
│   ├── cli.py                          # teacher-desk 命令行入口
│   └── main.py                         # create_app() 与模块级 app，注册 API/限流/CORS/SPA 托管
├── tests/                              # 后端 pytest（现有回归 + 架构/CLI/静态托管/打包测试）
├── tools/
│   ├── smoke_full_api.py               # 保留并适配环境变量/文档
│   ├── build_release.py                # 组装 wheel、tgz、验收 ZIP、manifest 与 SHA256SUMS
│   └── verify_package.py               # 在干净临时目录安装并运行验收包的黑盒验收
├── scripts/
│   ├── dev.py                          # 跨平台同时启动后端 reload + web 3000 + parent 5174 并回收子进程
│   ├── sync_or_check_version.py        # 校验 pyproject/package.json/前端包版本一致
│   └── check_doc_links.py              # 检查 docs 与 README 内部 Markdown 链接
├── docs/
│   ├── README.md                       # 唯一文档总入口、功能目录与需求定位矩阵
│   ├── architecture/                   # 系统架构、模块边界、数据模型/权限/满分口径、目录约定
│   │   ├── adr/                        # 架构决策记录
│   │   └── specs/                      # 本设计文档
│   ├── features/<domain>/README.md     # 每个功能模块独立介绍文档
│   ├── delivery/                       # 本地开发、配置与部署、软件包验收、CI/CD
│   └── assets/images/                  # 原 docs/images 截图移动至此
├── alembic.ini                         # 仓库开发用，script_location = app/alembic
├── pyproject.toml                      # Python 构建、依赖、package-data、console script、pytest 配置
├── package.json                        # npm workspaces 与统一脚本
├── package-lock.json                   # 根目录唯一 npm lockfile
├── run.py                              # 兼容入口，委托 app.cli（保留 --reload/--reset-db 等参数）
├── start-backend.bat
└── README.md
```

删除或替换：`app/routers/` 扁平实现文件、`app/models.py`、`app/schemas.py`（改为同名包）、旧的根级业务实现模块（由 `app/core/` 取代后更新内部引用；`app/config.py` 可保留极薄兼容重导出以满足外部导入习惯，但文档标明新位置）、`frontend/` 与 `parent-portal/` 旧目录、根目录嵌套的两份 `package-lock.json` 和 `.bat`（改为 `apps/*/start-*.bat` 或根统一脚本）、`docs/功能说明.md` 和 `docs/部署指南.md`（内容拆分迁移到模块与 delivery 文档后删除，所有引用同步更新）。

## 6. 后端领域划分与模块规则

后端保留 Python 导入包名 `app`，发行包名为 `teacher-desk`，console script 为 `teacher-desk = app.cli:main`。20 个领域模块与原路由/API 前缀对应：

| 领域目录 `<domain>` | 来源路由 | 主要职责与模型归属 |
|---|---|---|
| `auth` | `auth.py` | 登录、注册、当前用户、个人中心；JWT 密码逻辑在 core/security，profile schema |
| `users` | `users.py` | 用户管理、重置密码、删除级联；`User`、`UserRole` 模型归属此域，教师资料同步 |
| `classes` | `classes.py` | 班级 CRUD 与删除级联；`Class` 模型归属；班级范围函数移至 `core/dependencies.py` |
| `students` | `students.py` | 学生档案、导入、批量操作；`Student`、`Gender` 归属此域 |
| `subjects` | `subjects.py` | 标准科目、班级科目、考试类型满分；`Subject`、`ClassSubject`、`ExamTypeFullScore` |
| `teachers` | `teachers.py` | 任课教师档案与在职状态；`Teacher` |
| `semesters` | `semesters.py` | 学期 CRUD、默认学期初始化与删除约束；`Semester` |
| `scores` | `scores.py` + `scoring.py` | 成绩 CRUD/导入/导出支撑、年级均分、批次删除、满分解析与场次满分物化；`Score`、`ExamFullScore`、`GradeSubjectAverage` |
| `analytics` | `analytics.py` | 考试报告、学生分析、单科趋势、场次实例满分设置 |
| `dashboard` | `dashboard.py` | 仪表盘统计、排行、趋势概览 |
| `attendance` | `attendance.py` | 考勤 CRUD、班级批量、统计与导入支撑；`Attendance`、`AttendanceStatus` |
| `seating` | `seating.py` | 座位查询、保存、历史日期与历史只读保护；`SeatingChart` |
| `conduct` | `conduct.py` | 超行分/操行分汇总与明细、自动重算；`SummaryConductScore`、`DetailConductScore` |
| `points` | `points.py` | 积分规则、商品、加减、兑换、流水与排行；全部 Point 模型 |
| `homework` | `homework.py` | 作业 CRUD、截止状态、归档；`Homework` |
| `notifications` | `notifications.py` | 通知 CRUD、可见范围、已读状态；`Notification`、`NotificationRead` |
| `parent` | `parent.py` | 公开家长码查询接口与家长码生成/批量生成/吊销；复用 students/scores/homework/notifications 所属模型，不写重复查询口径 |
| `settings` | `settings.py` | 公开/私有系统设置；`SystemSetting` |
| `logs` | `logs.py` | 操作日志查询与统计、`LogService`；`OperationLog` |
| `page_access` | `page_access.py` | 角色页面可见性配置；`PageAccessConfig` |

模块规则：

- 单文件 `router.py` 保留端点函数和 HTTP 参数/权限依赖；较长可复用业务块、删除事务、统计/导入计算提取到本域 `service.py`（若拆分会降低可读性则不强制拆 service，避免过度设计）。纯工具函数直接归本域 `service.py`。
- 领域内部只依赖 `app.core.*` 和本域文件；跨领域读取模型或服务时显式导入所属模块（如 `from app.modules.students.models import Student`），禁止从其他模块 `router.py` 导入函数（消除当前的 classes router 被十几个模块反向依赖问题）。`get_accessible_class_ids` 唯一定义在 `app/core/dependencies.py`。
- `app/core/`：`config.py`、`database.py`、`security.py`（原 auth.py 的 JWT/bcrypt/当前用户依赖）、`permissions.py`、`ratelimit.py`、`dependencies.py`（分页/班级范围等共享 FastAPI 依赖）、`seed.py` 或初始化逻辑归入 `bootstrap.py`。
- `app/models/__init__.py` 显式 import 所有模型并定义 `__all__`，保证 `Base.metadata` 注册完整。表名、列名、约束名、relationship 参数一字不改。
- 端点顺序敏感问题（如 `/scores/batch-count` 在 `/scores/{score_id}` 之前、`/subjects/exam-type-full-scores` 在 `/{subject_id}` 之前）在移动时原样保持；新增 OpenAPI 路由快照测试（方法 + 路径集合）防止漏注册或改路径。
- `create_app()` 工厂保留模块级 `app = create_app()`，现有 `from app.main import app` 和 `uvicorn app.main:app` 继续可用。注意 `Base.metadata.create_all` 和启动种子在导入时的行为：为保证测试和开发零配置体验，默认启动仍执行幂等建表和标准科目种子；CLI 和测试可通过显式初始化函数调用，不因导入重复产生非幂等数据。
- `app.core.config` 保留 `SECRET_KEY` 弱密钥拒启；`.env` 路径由 `TEACHER_DESK_ENV_FILE` 指定（默认 cwd 下 `.env`，在仓库根启动即原根目录 `.env`）。`BASE_DIR` 默认 cwd（仓库启动 `python run.py` 时与旧根目录一致），SQLite 默认 `sqlite:///<cwd>/ddclass.db`，同时 `env_file` 使用绝对路径。安装 wheel 后任意 cwd 运行不会向 `site-packages` 写数据库。
- 本地时区与日期处理、分页返回字段、Pydantic v1 `class Config`（现有兼容警告可顺手改 `ConfigDict` 但不改响应字段）保持行为兼容。

### 静态前端托管（安装 wheel 后）

- `app/static/web` 与 `app/static/parent` 仅在构建发行 wheel 前生成并加入 `package-data`；源码仓库不跟踪构建产物。`create_app(static_dir=...)` 允许测试传入临时目录。
- 仅当 `app/static/web/index.html` 存在时挂载单端口 UI：
  - 班主任端在根路径：`/login`、`/dashboard` 等深链回退到 web `index.html`，静态文件正常返回。
  - 家长端挂载在 `/parent`：Vite 构建时设置 `VITE_APP_BASE=/parent/`，产物资源 URL 为 `/parent/assets/...`，文件仍存放在 `app/static/parent/assets/`；React Router 使用 `basename={import.meta.env.BASE_URL}`（值 `/parent/`），深链 `/parent/scores` 回退到家长端 `index.html`。本地 dev 与普通 `npm run build` 的 base 均为 `/`。
- SPA `StaticFiles` 子类在 404 时：对非文件路径且不以 `api`、`assets`、`docs`、`redoc`、`openapi.json`、`health` 开头的请求回退 `index.html`；对缺失的静态资源或未知 `/api/*` 返回 404，绝不返回 HTML 200 掩盖 API 错误。
- 所有 API router、`/docs`、`/redoc`、`/openapi.json`、`/health` 和 `/api` 信息端点先于 `/` 的 SPA mount 注册。有内嵌前端时 `/` 返回班主任端页面，服务信息放 `/api`（无内嵌前端时 `/` 保持原 JSON 返回）。`/health` 返回 `{"status":"healthy"}` 不变。
- CORS 仍允许开发端口 `3000` 和 `5174`（以及配置的 `SERVER_IP`），单端口生产访问为同源。

## 7. 初始化、CLI 与开发启动

- 将 `run.py` 中的建库、Alembic 状态判断、迁移/stamp 和幂等种子数据迁移到 `app/bootstrap.py`；Alembic 目录通过 `Path(app.__file__).resolve().parent / "alembic"` 定位，程序化创建 `AlembicConfig()` 并设置 `script_location` 和数据库 URL，不依赖 cwd 或 `alembic.ini` 文件，因此 wheel 安装后依然可用。仓库开发继续使用根 `alembic.ini`（`script_location = app/alembic`）。`alembic/env.py` 导入 `app.core.config`、`app.core.database` 和 `app.models`。
- CLI `teacher-desk`（同时 `python run.py` 调用）：
  - 默认命令/`serve`：参数 `--host`、`--port`、`--data-dir`、`--env-file`、`--reload`、`--init-only`、`--reset-db`、`--no-xlsx`、`--no-seed`（或保持原参数风格同时支持子命令/直接选项，避免破坏旧调用）。
  - 在导入 `app.core.config` 之前解析 `--data-dir` / `--env-file`：若目标 env 文件不存在，自动创建包含随机 64 位 hex `SECRET_KEY`、默认 SQLite `DATABASE_URL`（绝对路径、正斜杠）和默认端口的 `.env`（文件权限尽量设为仅当前用户可读写），再设置 `TEACHER_DESK_ENV_FILE` 环境变量。这样 `pip install wheel` 后在全新目录执行 `teacher-desk` 能零配置启动，而直接 `import app.core.config` 或手动提供弱 `SECRET_KEY` 仍按安全测试预期拒启。
  - 种子 Excel 仅从显式 `--xlsx` 或 `<data-dir>/七下期末.xlsx`（仓库模式下 `<repo>/七下期末.xlsx`）读取；wheel 内绝不包含该文件。
  - `run.py` 保留根目录 `七下期末.xlsx` 的读取位置、原有 CLI 参数和可选 cpolar 隧道行为（cpolar 模式需要单独启动 dev 前端或静态 `serve.mjs`，文档说明）。仓库源码运行且未生成内嵌静态目录时，默认只启动后端，不隐式要求前端 dist 存在。
- 根目录统一 npm 脚本（npm workspaces，无需 pnpm）：
  - `npm run dev`：调用 `python scripts/dev.py`（无第三方依赖），使用当前 `sys.executable` 启动 `run.py --reload`，并使用 `npm.cmd`（Windows）或 `npm`（POSIX）启动 web（3000）与 parent（5174）；退出时终止整组子进程。
  - `npm run build`、`npm run typecheck`、`npm run test`、`npm run test:web`、`npm run test:parent`、`npm run pack:packages`、`npm run build:package`。
  - 两个前端的 Vite dev server 继续读取根目录 `.env`（`envDir` 显式设为仓库根），代理 `/api` 到 `http://127.0.0.1:${BACKEND_PORT}`，`xfwd: true`，保留 cpolar `allowedHosts` 后缀与端口环境变量。家长端开发 server 的 `host/port` 仍取 `PARENT_HOST`/`PARENT_PORT`。

## 8. 前端架构与技术栈

### 核心选型（构建者决策，已属用户批准方向）

- React `^19`、TypeScript `strict: true`、Vite（支持当前 Node 22 的稳定版本）、`@vitejs/plugin-react`。
- Tailwind CSS `^4` + `@tailwindcss/vite`，在两个 app 的 `index.css` 中 `@import "tailwindcss";`，并通过 `@source "../../../packages/ui/src";` 显式扫描共享包类名。主题使用 CSS 变量（背景、前景、主色、边框、危险色、成功色、警告色、圆角），同时支持深色侧边栏与浅色内容区。
- Radix UI primitives（仅 Dialog、AlertDialog、Tabs、DropdownMenu、Switch、Checkbox、RadioGroup、Label、Slot 等复杂交互件）+ 本地 `packages/ui/src/components/` 源码组件（shadcn/ui 风格，源码直接归仓库管理）+ Tailwind 类名。Select 默认使用样式化原生 `<select>`（保留原生键盘/表单/可访问性，避免复杂 portal 定位 bug），需要多选或搜索的简单场景使用 checkbox 列表或原生 multiple。
- `lucide-react` 替换 Element Plus 图标；不全局注册全部图标，只按页面显式 import，控制包体积。
- 路由：`react-router-dom` v7 的声明式 `<Routes>` / `<Route>` / `<Navigate>` / `useNavigate` / `useLocation` / `useSearchParams` API（不依赖框架模式，行为稳定且 AI 最熟悉）。
- 会话与全局 UI 状态：`zustand` 管理 token、userInfo、systemSettings、hiddenPages、pageAccessLoaded；继续沿用 `token`、`user`、`system_settings`、`hidden_pages` localStorage key，登出清理逻辑与旧版一致。服务器数据列表请求使用 TanStack Query（`@tanstack/react-query`）或在复杂联动页使用 feature hooks 内部受控查询；为保持筛选/分页/导入后刷新行为明确，统一提供轻量 feature hooks（`useQuery` + mutation invalidate 用于常规 CRUD，复杂页面内聚 hook 调 feature `api.ts`），禁止组件直接裸写 `axios`。
- HTTP 层：`packages/shared/src/http.ts` 导出 `createHttpClient({ getToken, onUnauthorized, onError })`，统一返回 `response.data`（所有方法类型 `Promise<T>`），401 清理会话并跳登录（家长端公开接口不使用 JWT 401 跳教师登录，由家长端传入自己的未授权处理或关闭 onUnauthorized），错误提示统一由 `packages/ui` toast 输出。修复原 `fetchSystemSettings` 把已解包的响应当 AxiosResponse 再取 `.data` 的隐患。
- 反馈：`sonner` 提供 toast（`toast.success/error/warning/info` + 全局 `<Toaster richColors position="top-center" />`）；`packages/ui` 提供 Promise 风格 `confirmDialog`、`alertDialog`、`promptDialog`（通过挂载一次的全局 host + 订阅队列实现），替代所有 `ElMessageBox.confirm/alert/prompt`，返回类型明确（confirm 返回 `Promise<boolean>`，prompt 返回 `Promise<string | null>`）。
- 图表：`packages/ui` 内自研轻量 `<EChart option={...} height={...} className={...} />`，内部 `echarts.init`、监听 option 更新（`notMerge` 可控）、`ResizeObserver` resize 和卸载 `dispose`，替代四份手写 init/dispose 逻辑；echarts 按需或全量引入均可，优先全量 `echarts` 确保所有 series 类型（bar、line、radar、pie）可用。
- Excel：保留 `xlsx`，将重复读取/模板下载/导出封装到 `packages/shared/src/excel.ts`（纯前端导入解析复用原列名映射，导出保留原文件名/列名行为）。
- 样式：页面样式以 Tailwind utility class 为主，少量复杂动画/滚动条/打印样式放 `index.css` 的 `@layer components`；禁止残留 `.el-*` 选择器或 scoped CSS 依赖。

### 共享包与依赖边界

- `@teacher-desk/shared`：纯 TS，无 React 依赖（除可独立测试的纯函数），导出 HTTP client factory、错误类型、教师端/家长端共享类型（User、Class、Student、Subject、Semester、Score、ExamReport、Homework、Notification 等）、日期/分数格式化、Excel helpers、角色标签常量。
- `@teacher-desk/ui`：依赖 React、`@teacher-desk/shared`（仅类型/`cn`）、Radix、lucide-react、sonner、clsx、tailwind-merge、class-variance-authority、echarts。不依赖具体业务 feature；导出基础控件（Button、Input、Textarea、Select、Checkbox、RadioGroup、Switch、Label、FormField、Card、Badge、Table 系列、Pagination、Dialog、Drawer、AlertDialog、Tabs、DropdownMenu、Tooltip（原生 title 或简单组件）、Alert、Empty、Progress、Skeleton、Descriptions、Statistic、Calendar、UploadDropzone）与反馈/图表组件。
- 两个 app 的 `package.json` 只把运行时需要的第三方包列为 dependencies，`@teacher-desk/ui` 与 `@teacher-desk/shared` 用 workspace `*` 引用。为了让 `npm pack` 产出的 app `.tgz` **完全脱离 workspace 可运行**，app 的 package tarball 采用：
  - `"files": ["dist", "bin"]`、`"bin": { "teacher-desk-web": "bin/serve.mjs" }`（家长端 `teacher-desk-parent`）。
  - 打包时通过脚本生成 staging 目录内的发布用 `package.json`（去除 `workspace:*` 依赖、只保留 `bin`/`files`/`engines`，版本与仓库一致），在 staging 目录执行 `npm pack`，避免 tar 包内残留 npm 无法解析的 `workspace:*` 依赖。源码中的 `apps/web/package.json` 仍保持正常 npm workspace 开发格式。发布 `.tgz` 内只含构建后的静态 `dist/`、零第三方依赖的 `bin/serve.mjs`、发布版 `package.json` 和简短运行说明。
  - `bin/serve.mjs` 使用 Node 内置 `http`/`https`/`fs`/`path` 实现静态文件 MIME、SPA fallback（未知非 assets 路径返回 index.html）、`/api` 反向代理到 `API_TARGET`（默认 `http://127.0.0.1:8001`，透传 method/headers/body 与 `X-Forwarded-For`）以及 `--port`、`--host` 参数，默认端口分别为 `3000` 和 `5174`。

### 路由、菜单与权限守卫

- 中央 `apps/web/src/app/navigation.ts` 保存单一页面注册表（保留现有 `PAGE_REGISTRY` 字段语义并补齐 `/page-access` 页面展示规则：注册表与旧逻辑核对，不意外改变灰度配置项；旧 `PAGE_REGISTRY` 有 19 项、路由有 22 个子页面——文档列出全量路由和菜单注册差异，保持原行为）：每项含 `path`、`title`、`inMenu`、`adminOnly`、`icon`、`element`（lazy import）。
- `apps/web/src/app/router.tsx` 懒加载所有页面；`<RequireAuth>` 检查 token，非登录访问跳 `/login`（可带 from，但默认 `/login` 保持原行为）；已登录访问 `/login` 跳 `/`；`adminOnly` 非 admin 跳 `/dashboard`；当 `pageAccessLoaded` 为真且路径在 `hiddenPages` 中且不是 `admin` 访问 `/page-access` 时跳 `/dashboard`。
- `<Layout>` 挂载后拉取 `/api/page-access/my` 和 `/api/settings/public`；若当前页配置为隐藏再跳转（保持旧版避免首屏旧 localStorage 误拦截深链的逻辑）。`/dashboard` 与 `/profile` 不可隐藏（服务端/管理 UI 同时约束）。侧边栏按角色 `adminOnly` 与 `hiddenPages` 过滤，显示当前用户信息、角色、修改密码入口、退出登录；折叠状态本地 state。
- 班主任端完整页面（22 个路由组件，一个不漏）：
  - `LoginPage`（`/login`）
  - `DashboardPage`（`/dashboard`）
  - `ClassesPage`（`/classes`）
  - `StudentsPage`（`/students`）
  - `SeatingPage`（`/seating`）
  - `ConductScoresPage`（`/conduct-scores`）
  - `ConductDetailsPage`（`/conduct-details`）
  - `ScoresPage`（`/scores`）
  - `AttendancePage`（`/attendance`）
  - `ScoreAnalysisPage`（`/analysis`，含 `ExamReport` 与 `StudentAnalysis` 两个子组件）
  - `UsersPage`（`/users`）
  - `TeachersPage`（`/teachers`）
  - `SubjectsPage`（`/subjects`）
  - `SemestersPage`（`/semesters`）
  - `LogsPage`（`/logs`）
  - `PointsPage`（`/points`）
  - `PointsDisplayPage`（`/points-display`）
  - `HomeworkPage`（`/homework`）
  - `NotificationsPage`（`/notifications`）
  - `SettingsPage`（`/settings`）
  - `PageAccessPage`（`/page-access`）
  - `ProfilePage`（`/profile`）
- 原 17 个业务子组件全部迁移到对应 feature `components/`：
  - analysis：`ExamReport.tsx`、`StudentAnalysis.tsx`
  - attendance：`AttendanceAnalysisDialog.tsx`、`AttendanceBatchDialog.tsx`、`AttendanceDayDialog.tsx`、`AttendanceFormDialog.tsx`
  - scores：`GradeAverageDialog.tsx`、`ScoreBatchDeleteDialog.tsx`、`ScoreBatchImportDialog.tsx`、`ScoreFormDialog.tsx`
  - students：`ImportResultDialog.tsx`、`StudentBatchEditDialog.tsx`、`StudentBatchImportDialog.tsx`、`StudentFormDialog.tsx`
- 原 `useClassSubjects.js` 改为 `useClassSubjects.ts` hook 放在 subjects feature 并复用原缓存/加载语义；原 `src/config/pages.js` 拆分为 navigation registry 和 page-access feature 常量。
- 家长端完整页面（5 个视图）：`LoginPage`（`/login`）、`HomePage`（`/home`）、`ScoresPage`（`/scores`）、`HomeworkPage`（`/homework`）、`NotificationsPage`（`/notifications`）；`/` 重定向 `/login`（已登录时可跳 `/home` 保持便利，但原行为无码跳 `/login` 不变）。鉴权检查 localStorage `parent_code` 并持久化；成绩始终显示原始分；移动端优先卡片/响应式表格；家长端独立视觉简洁清爽，底部/顶部导航显示当前孩子与退出入口。
- 不盲目追求像素级复制旧 Element Plus 外观，而是保持清晰专业的教务后台视觉层级、响应式表格横向滚动、状态色语义、空态/加载态/错误态与所有原有操作入口。

### 前端 feature 目录命名

与后端同名优先：`auth`（Login/Profile）、`users`、`classes`、`students`、`subjects`、`teachers`、`semesters`、`scores`、`analytics`（ScoreAnalysis 页面及报表组件）、`dashboard`、`attendance`、`seating`、`conduct`（两个页面）、`points`（积分管理与投屏页）、`homework`、`notifications`、`page_access`（目录用下划线，与后端/docs 一致）、`settings`、`logs`、`parent`（家长端 code 管理 API 若需要，学生页直接调用 shared/student API 也可，但不在多个页面复制请求）。

## 9. 文档体系重构

`docs/` 内不放散落的旧大文件，全部按功能目录组织：

1. `docs/README.md`：
   - 文档地图与 AI 阅读顺序。
   - “我要修改什么”定位矩阵：至少覆盖登录/权限、用户、班级、学生/家长码、科目/满分、教师、学期、成绩录入/批量删除/年级均分、成绩分析/报告、仪表盘、考勤、座位、超行分、积分、作业、通知、家长端查询、页面可见性、系统设置/Logo、操作日志、数据库迁移、打包发布、CI/CD。每行列出功能文档、前端入口、后端入口、核心规则/口径、对应测试。
2. `docs/architecture/`：
   - `overview.md`：Monorepo 拓扑、请求链路、开发与软件包运行差异、技术栈与端口。
   - `backend-modules.md`：core/modules/models 聚合规则、跨域依赖规则、路由注册、事务/级联约定。
   - `frontend-architecture.md`：feature 边界、UI 包、shared 包、HTTP 契约、状态/缓存、路由守卫。
   - `data-and-permissions.md`：迁移自旧《功能说明》的全量角色权限、班级范围、数据口径、满分三层模型、年级均分、级联删除、限流、遗留边界（不再在各模块重复粘贴，模块文档链接至此并写本模块差异）。
   - `directory-conventions.md`：新增功能/新增页面/修改 API 时的标准落位规则与命名规范。
   - `adr/0001-domain-monorepo-react-tailwind.md`、`0002-software-package-acceptance.md`：按 ADR 模板记录上下文、决策、备选、后果。
   - 保留已批准的 `specs/2026-12-29-domain-monorepo-react-refactor-design.md`。
3. `docs/features/<domain>/README.md`：覆盖上述 20 个后端领域（`page_access` 目录名），每篇至少包含固定模板章节：
   - 模块职责与不负责什么（边界）
   - 使用者/角色与入口 URL（含家长端入口如有）
   - 代码地图（精确到仓库相对路径和关键导出/函数/组件）
   - API 清单（方法、路径、权限、特殊查询参数；从旧文档/代码核对）
   - 数据模型、状态与核心业务规则（本模块特有口径、校验、级联、异常码）
   - 前端交互与状态流（页面、弹窗、hooks、缓存刷新时机）
   - 与其他模块的依赖与契约
   - 测试与验收方法（pytest 文件、Vitest 文件、手工冒烟步骤）
   - 常见修改指南（“改列表字段 / 加筛选项 / 改校验 / 改权限分别动哪几处”）与已知边界
4. `docs/delivery/`：
   - `development.md`：环境、安装、统一启动、分端调试、测试命令、故障排查（吸收旧《部署指南》开发相关 FAQ）。
   - `configuration-and-deployment.md`：`.env` 全字段（注意保留当前 `.env.example` 的用户改动语义）、SQLite/PostgreSQL、Nginx 静态托管或单包模式、局域网防火墙、cpolar 安全边界与 FAQ（吸收旧部署文档）。
   - `packages-and-acceptance.md`：三类软件包内容、离线/在线安装、CLI 参数、验收脚本使用、验收报告字段、回滚。
   - `ci-cd.md`：CI 触发条件、job 依赖、缓存、产物保留、tag 发布规则、权限模型、失败排查与发布步骤。
5. `docs/assets/images/`：移动现有 6 张 PNG，README 与文档引用同步改为新相对路径。
6. 根 `README.md`：更新徽章（React、Tailwind、FastAPI）、功能概览（保留核心卖点）、快速开始（npm workspace）、软件包安装验收快速路径、目录树、文档链接。根目录不新建散落功能文档。

`scripts/check_doc_links.py`（纯 stdlib）检查仓库内 README/docs Markdown 的相对文件链接是否存在，并检查 `docs/features/` 下 20 个模块目录都有 `README.md` 且非空模板章节齐全（CI 执行，防文档漂移）。

## 10. Python 打包与软件包验收格式

### 版本与元数据

- 当前基线版本取旧前端 manifest 的 `1.0.0`（根目录无 Python manifest）。按用户要求执行 bump-version 技能：仓库当前**没有任何 git tag**，也无 `CHANGELOG.md`，因此技能中 `git log v1.0.0..HEAD` 无法执行，改为审查 `git log` 全量提交（历史标签为 DD-CLASS_V1..V6 非标准 SemVer 提交说明）。本次前端框架、运行入口、构建与部署形态、单包模式家长端路径均发生用户/部署者可感知的不兼容变更，按 SemVer 升 **MAJOR 到 `2.0.0`**。
- 全仓库产品版本统一 `2.0.0`：`pyproject.toml`、根 `package.json`、`apps/web/package.json`、`apps/parent/package.json`、`packages/ui/package.json`、`packages/shared/package.json`、`packages/i18n/package.json`（内部 workspace 包版本保持一致，简化脚本检查），并通过 `npm install` 同步根 `package-lock.json`。
- 新建根目录 `CHANGELOG.md`（作为标准发布元数据文件，与根 `README.md` 一起是 `docs/` 功能文档目录规则之外的两个顶层项目入口文件；README 与 delivery 文档都链接它）：遵循 Keep a Changelog 英文格式与 SemVer，结构严格为 `## [Unreleased]` → `## [2.0.0] - 2026-12-29` → 文件末尾引用链接块。2.0.0 条目从安装者、部署者与使用者视角撰写（前端构建与开发入口变更、单端口 wheel 与家长端 `/parent/` 路径、软件包验收命令、Node/Python 运行时要求、i18n 语言切换、部署迁移步骤、不打包隐私数据的安全说明），不罗列内部文件改名。历史提交版本可另在 `docs/delivery/versioning-and-releases.md` 说明演进背景，但不伪造旧 CHANGELOG 条目。
- `scripts/sync_or_check_version.py` 提供 `--check` 模式（CI 默认），同时校验 CHANGELOG 标题顺序（Unreleased 在最前、版本降序、链接引用块只在末尾且其后无任何标题）及当前版本存在对应 section，并在 tag 构建时校验 `${GITHUB_REF_NAME}` 等于 `v${version}`。
- 执行 bump-version 技能第 1–11 步（版本分析、changelog、manifest 更新、构建同步 lockfile、diff/历史完整性验证）。**不执行第 12–13 步自动 `git add`/`git commit`/annotated tag，也不 `git push`**：工作区含用户原有未提交改动，擅自暂存提交会污染用户工作；留待用户验收后手动发布。
- `pyproject.toml` 使用 setuptools：
  - `[build-system]` requires `["setuptools>=69", "wheel"]`
  - `requires-python = ">=3.10"`
  - dependencies 与 `requirements.txt` 运行时依赖一致（pytest 放 `[project.optional-dependencies].dev`；`requirements.txt` 保留原锁版本供习惯 pip install -r 的用户，其中可注明由 pyproject 同步）
  - `[project.scripts]` `teacher-desk = "app.cli:main"`
  - `[tool.setuptools.packages.find]` include `app*`；`[tool.setuptools.package-data]` 包含 `alembic/versions/*.py`、`alembic/*.mako`、`static/**/*`（确保 `.js`、`.css`、图片、字体、`index.html` 均进 wheel）。

### 三种包产物（统一输出到 gitignored 的 `release-dist/`）

由 `python tools/build_release.py` 在 CI 或本地执行（支持 `--skip-web-build` 用于已构建场景，但 CI 默认完整执行）：

1. **Python wheel**（`teacher_desk-2.0.0-py3-none-any.whl`）：
   - 构建脚本先用 package base 构建家长端（`VITE_APP_BASE=/parent/ npm run build -w @teacher-desk/parent`，Vite config 通过 `loadEnv`/`process.env` 解析），将产物复制到 `app/static/parent`；班主任端 root base 构建产物复制到 `app/static/web`；完成后默认清理 `app/static` 临时复制目录或保留在 ignored 目录（推荐构建后清理，避免本地 source 测试行为受残留 dist 干扰——`build_release.py` 用 try/finally 清理自己复制的目录）。
   - 调用 `python -m build --wheel --outdir release-dist/packages`；验证 wheel zip 内包含 `app/modules/*/router.py`（或 Python 模块）、`app/alembic/versions/*.py`、`app/alembic/script.py.mako`、`app/static/web/index.html`、`app/static/parent/index.html`。
2. **两个前端 npm `.tgz`**（如 `teacher-desk-web-2.0.0.tgz`、`teacher-desk-parent-2.0.0.tgz`）：
   - 以标准 root base 构建产物生成到 `.package-staging/<name>/`，写入发布版 `package.json` 和运行 README，执行 `npm pack --pack-destination <abs path>`。
   - 验证 tar 包只含预期文件且不含 `workspace:`、`node_modules`、`.env`。
3. **一体化验收 ZIP**（`teacher-desk-2.0.0-acceptance.zip`）：
   - 包含：
     - `packages/teacher_desk-2.0.0-py3-none-any.whl`
     - `packages/teacher-desk-web-2.0.0.tgz`
     - `packages/teacher-desk-parent-2.0.0.tgz`
     - `SHA256SUMS.txt`（覆盖 zip 内所有二进制/脚本/文档产物）
     - `manifest.json`（产品名、版本、git commit SHA、构建 UTC 时间、Python/Node 版本、包文件名与 sha256、入口说明）
     - `verify.py`（可直接独立运行的验收脚本，与仓库 `tools/verify_package.py` 同源复制）
     - `README-ACCEPTANCE.md`（验收步骤、默认账号、入口地址、清理方式）
     - `docs/`（上述离线文档与截图，便于验收方离线查阅）

`build/`、`release-dist/`、`.package-staging/` 和 `app/static/` 加入 `.gitignore`。

### 干净环境黑盒验收（`verify.py` / `tools/verify_package.py`）

验收脚本接收验收 ZIP 路径（或解压目录）及可选 `--work-dir`，不得从当前源码 checkout import `app`（运行时设置 `cwd` 为临时目录，并从 `sys.path` 移除仓库根路径）：

1. 校验 `SHA256SUMS.txt` 中每个文件存在且 SHA256 匹配，校验 `manifest.json` 版本和包哈希。
2. 创建全新 Python `venv`（优先 `uv` 存在则可用，默认 stdlib `venv`），`pip install --disable-pip-version-check <wheel>`（若网络受限可传 `--find-links`/`PIP_INDEX_URL`，CI 可访问 PyPI；脚本不静默跳过失败）。断言 `.dist-info` 和 `teacher-desk` entry point 存在。
3. 在临时数据目录运行 `teacher-desk --init-only --data-dir <tmp> --no-xlsx`（或 subprocess 调用 `<venv>/bin/teacher-desk`），断言自动生成的 `.env` 含强随机 `SECRET_KEY` 和指向临时目录的 SQLite URL，不触碰仓库 `.env`/数据库。
4. 用 `teacher-desk` 在随机空闲端口启动服务（临时 cwd、隔离环境变量），轮询 `/health` 就绪（超时 60s）。使用 stdlib `urllib` 或干净 venv 内 httpx 执行：
   - `/health` 返回 `healthy`；`/openapi.json` 可访问且核心 `/api/auth/login`、学生、成绩、分析路径存在。
   - 管理员登录成功获取 JWT，`/api/auth/me` 返回 admin；教师 `teacher1` 登录成功，越权访问用户列表返回 403；错误 SECRET_KEY 拒启测试由 pytest 覆盖。
   - 核心只读接口（classes、students、subjects、scores、semesters、dashboard/stats）返回 200 且结构符合预期。
   - `/` 返回 HTML 且引用构建后的 JS/CSS；请求返回的 JS/CSS 资源为 200；深链 `/login`、`/dashboard`、`/students` 返回 SPA HTML；`/parent/`、`/parent/login`、`/parent/home` 返回家长端 HTML（且其资源路径 `/parent/assets/...` 为 200）；不存在的 `/api/not-a-real-endpoint` 返回 404 而不是 HTML。
5. 使用干净 Node 环境解压并 `npm install --ignore-scripts <web tgz>` / `<parent tgz>` 到两个临时目录（tarball 无第三方依赖，安装很快且离线可完成），启动其 `bin`（随机端口 + `API_TARGET=http://127.0.0.1:<backend_port>`），断言 `/` HTML、`/dashboard` SPA fallback、构建资源 200 和 `/health`/`/api/...` 代理响应正确，结束后关闭全部子进程。
6. 输出机器可读 `acceptance-report.json`（状态、各项检查耗时、版本、包哈希、服务端 URL、错误摘要；不记录密码明文或完整 token）到指定位置，退出码非 0 即失败。CI 将该报告一并上传 artifact / Release。
7. 整个过程在 `finally` 中终止后端和 Node 子进程，删除临时 venv/数据库（除非 `--keep-work-dir` 指定保留以便排查）。

## 11. 测试策略

- **后端现有回归**：`tests/` 下 40 个用例继续全部通过。更新 conftest 导入路径为新的 core 路径（或保留兼容导出），测试仍使用独立 `tests/_test.db` 和强测试 `SECRET_KEY`。避免测试间状态污染。
- **新增后端测试**（Vitest/pytest，先写测试或随实现同步补齐）：
  - `tests/test_architecture.py`：OpenAPI 方法+路径集合包含全部迁移前的路由快照；不存在 `app/routers` 目录；所有 20 个模块目录存在且可导入；`app.models` 注册的表数量与迁移前一致（迁移前记录表名集合基线）；没有跨模块从 `.router` 导入。
  - `tests/test_cli_and_packaging.py`：临时目录 env 自动生成与权限、迁移幂等、无 `七下期末.xlsx` 可初始化；静态托管开启时 SPA fallback、资源命中、`/api/*` 未知路径仍 404、`/health` 正确；`pyproject.toml` 包配置包含静态与 alembic package-data。
- **前端 Vitest + Testing Library + jsdom**：
  - `packages/shared`：HTTP client 解包 `response.data`、401/错误回调、Excel/格式化工具单测。
  - `packages/ui`：Button/Input/Select/Dialog 基本交互、confirm/prompt Promise 行为、Pagination 回调、EChart 组件 mock echarts 后的 mount/resize/dispose（jsdom 不跑真实 canvas 渲染）。
  - `apps/web`：auth store localStorage 读写与登出清理；路由守卫矩阵（未登录、adminOnly、hiddenPages 未加载/已加载、admin 访问 `/page-access`）；navigation 注册表路径唯一且关键路径齐全；核心 hooks/api 参数序列化测试。每个 feature 至少一个可执行测试或 smoke render 测试（外部 API 用 MSW 或 mock feature api 层隔离），确保不是只有“能编译”。
  - `apps/parent`：家长码 localStorage 守卫、登录校验流程、成绩原始分展示与空态/错误态测试。
- **构建与端到端冒烟**：`npm run typecheck`（所有 workspace `tsc --noEmit`）、`npm run test`（Vitest run）、`npm run build`、后端 `pytest`、构建产物 `verify.py` 黑盒验收。
- 现有根目录未跟踪 `test_*.py` 不被 CI 收集：`pytest.ini` / `pyproject.toml` 明确 `testpaths = ["tests"]`（已有 pytest.ini 配置需核对并保留 testpaths）。

## 12. CI/CD 设计

### `.github/workflows/ci.yml`

- 触发：`push`（所有分支或 main + 功能分支；采用所有分支 push 加 `pull_request` 时通过 concurrency 取消同 ref 旧运行，避免重复：push 仅 `main`，PR 全分支，`workflow_dispatch` 手动），permissions `contents: read`，`timeout-minutes` 合理设置。
- Jobs：
  1. `backend-tests`（matrix Python `3.11`、`3.12`，`fail-fast: false`）：checkout、setup-python + pip cache、安装 `.[dev]`、运行 `pytest tests -q`。确认 FastAPI 0.109 在 Python 3.12 兼容；若有兼容风险则 matrix 先固定 3.11（当前验证环境），在文档注明 Python 3.10–3.11 支持，避免 CI 为未验证运行时背书。设计最终采用 Python `3.10` 与 `3.11` matrix 或 `3.11` 单版本（优先 3.11 单版本稳定交付，pyproject 声明 `>=3.10,<3.13` 前须验证；稳妥 `>=3.10` 且 CI 跑 3.10 和 3.11）。
  2. `frontend-checks`：Node 22、`npm ci`、版本一致性脚本、文档链接检查、`npm run typecheck`、`npm run test`、`npm run build`。
  3. `package-acceptance`（needs: backend-tests, frontend-checks）：Node 22 + Python 3.11、`npm ci`、安装 `.[dev]`（含 build），运行 `python tools/build_release.py`，再用独立临时目录运行 `python release-dist/unpacked/.../verify.py`（或仓库 `tools/verify_package.py` 指向生成的 ZIP，验证脚本与 ZIP 内一致）执行完整黑盒验收，上传 `actions/upload-artifact@v4`（`release-dist/` 全部产物与 `acceptance-report.json`，`if-no-files-found: error`，retention-days 14）。

### `.github/workflows/release.yml`（或 ci.yml 独立 release job，拆文件职责更清晰）

- 触发：`push` tags `v*`、`workflow_dispatch`（手动发布仅限已有 tag 输入或明确拒绝非 tag 发布，推荐只在 tag push 自动发布，`workflow_dispatch` 输入 `tag` 并 checkout 对应 tag）。
- `build-and-verify` job 与 CI 相同步骤完成测试和打包验收（release 必须独立验证，不能只信 branch CI 状态），计算校验和。
- `publish` job：needs 成功，`permissions: contents: write`，下载 artifacts，校验 tag 版本与 manifest 一致，使用 runner 预装 `gh release` CLI（先 `gh release view` 判断 release 是否存在，不存在则 `gh release create "$TAG" --generate-notes --title "..."`，再 `gh release upload "$TAG" ... --clobber` 保证幂等重跑），上传：
  - `teacher-desk-<version>-acceptance.zip`
  - `teacher_desk-<version>-py3-none-any.whl`
  - `teacher-desk-web-<version>.tgz`、`teacher-desk-parent-<version>.tgz`
  - `SHA256SUMS.txt`（Release 顶层哈希清单）、`manifest.json`、`acceptance-report.json`
- 不配置任何 npm/PyPI token，因此不会意外要求不存在的外部 registry secret。文档说明未来若发布到 PyPI/npm 可用 GitHub Environments 和 Trusted Publishing/OIDC 扩展。

## 13. 迁移顺序与回滚

1. 固定基线：记录当前 OpenAPI 路由方法/路径集合、ORM 表名集合和 pytest 结果（40 passed）。保存基线到临时文件（不提交垃圾文件）或测试断言。
2. 创建 monorepo 骨架、`pyproject.toml`、根 `package.json`、TS/Tailwind/Vitest 配置与 `packages/shared`、`packages/ui`；先跑通基础组件单测。
3. 后端迁移到 core/modules（先机械移动保持实现不变，再改 imports，补 bootstrap/cli/config/static SPA 与 wheel 打包），每步跑 pytest，确保 API 与模型行为不变。
4. 迁移家长端（页面较少、范围封闭）验证 shared HTTP/auth/Radix 组件模式；再按业务依赖顺序迁移班主任端：auth/layout/navigation → classes/students/subjects/teachers/semesters/users/settings/page_access/logs → scores/analysis/dashboard/attendance → seating/conduct/points/homework/notifications/profile。
5. 整体 `tsc --noEmit`、Vitest、Vite build、后端 pytest 通过后，构建 wheel/tgz/ZIP 并在本地干净临时 venv 运行黑盒验收脚本。
6. 重组 `docs/`（移动截图、编写 20 个模块文档与架构/delivery/ADR/验收文档）、更新 README、启动脚本和注释中的旧路径链接；运行链接检查。
7. 增加 `.github/workflows/ci.yml` 和 `release.yml`；本地 YAML 语法与配置静态检查（若 actionlint 可用则运行，否则 Python yaml 解析/结构断言）。

回滚策略：整个重构在工作树完成、不执行 git commit/push；如需回滚由用户选择恢复提交版本。后端数据库结构未变，新版本继续使用旧库表和 Alembic 版本号，回滚代码不会留下不兼容 schema。

## 14A. i18n 国际化工程设计（六阶段工作流）

采用 `i18next` + `react-i18next` + `i18next-icu` + `intl-messageformat`，所有语言资源集中在 `@teacher-desk/i18n`（`packages/i18n/`），两端共用同一初始化与格式化规范。

1. **Stage 1 · 范围与试点语言**：首发工程就绪语言为 `zh-CN`（默认、完整源语言）和 `en-US`（完整键翻译；CI 强制键集合与占位符集合一致，不留半成品回退）。UI chrome、导航、表单 label/placeholder、按钮、空态/加载/错误态、toast/确认弹窗文案纳入范围；用户内容（姓名、作业标题、通知正文）、数据库科目名、Excel 表头协议不翻译；后端 `detail` 错误文本首版按服务端原文透传（无 detail 时用本地语言回退文案），在边界文档中明确。日期/数字显示与按钮文案同步跟随语言。
2. **Stage 2 · 提取流水线与 CI 禁硬编码**：语言文件放 `packages/i18n/src/locales/<locale>/<namespace>.json`，命名空间按领域划分（`common`、`layout` 及 20 个领域同名命名空间），JSON 使用扁平 key，i18next 配置 `keySeparator: false`、`nsSeparator: ':'`。`scripts/i18n_extract.mjs` 用 TypeScript Compiler API 扫描 `apps/*/src` 与 `packages/ui/src` 中字面量 `t('key')`（结合 `useTranslation('ns')` 或 `'ns:key'` 解析命名空间），增量补齐缺失 key（默认值为 key 或显式 `defaultValue`，绝不删除已有翻译）；`scripts/i18n_check.mjs` 在 CI 执行并失败退出当：
   - JSX 文本节点、`placeholder`/`title`/`label`/`aria-label` 属性、toast/dialog helper 参数出现硬编码中文字符（白名单仅限语言资源、测试、注释和 Excel 中文协议映射常量文件）；
   - `t(...)` 返回值直接参与字符串 `+` 拼接（要求改用命名参数或完整句 ICU 消息）；
   - `t('literalKey')` 在对应语言包中不存在，或 `zh-CN`/`en-US` 键集合不对称、为空值。
3. **Stage 3 · ICU 与占位符**：复数用 `{count, plural, one {...} other {...}}`（零值有业务含义时加 `=0`），性别/角色/状态选择用 `{kind, select, ...}`，变量统一命名 `{studentName}` 等；禁止跨句拼接。单测遍历所有 locale/namespace 消息，用 `intl-messageformat` 的 parser 做语法解析，并比较 `zh-CN` 与 `en-US` 同一 key 的变量名集合与 plural/select 类型，确保翻译不丢参数。
4. **Stage 4 · Intl 格式化 API**：`packages/i18n/src/format.ts` 提供 `formatDate`、`formatDateTime`、`formatNumber`、`formatPercent` 和 `useFormatters()`。时区策略明确：带时区/UTC 的 ISO 服务端时间戳用 `Intl.DateTimeFormat(locale, { ..., timeZone: 用户指定或浏览器本地时区 })`；纯日期 `YYYY-MM-DD` 按年月日本地构造（禁止 `new Date('YYYY-MM-DD')` 导致 UTC 西时区日期偏移），尤其保证考勤日历和家长端日期不受时区影响；分数与比例用 `Intl.NumberFormat` 设置小数位（Excel 导出仍写数值本身而非格式化字符串）。
5. **Stage 5 · 布局与溢出**：按钮与标签使用 flex 自适应、`min-w-0`、可横向滚动表格与文本截断/换行策略，避免按中文字符长度写死按钮宽度；伪本地化文本变长 30–40% 后关键页面仍不出现遮挡式固定宽度。`packages/i18n` 单测渲染伪语言关键 layout/登录/表单文案并检查占位符原样保留。
6. **Stage 6 · QA 钩子**：
   - 教师登录页、教师顶栏和家长端登录/顶栏都放置语言切换器，支持 `zh-CN` / `en-US`。
   - localStorage key 统一为 `app_locale`；自定义轻量 detector 优先级：URL `?lang=`（同时持久化）> localStorage > `navigator.language`（`zh*` 归一到 `zh-CN`、`en*` 归一到 `en-US`）。切换时更新 `i18n.changeLanguage`、`document.documentElement.lang` 与标题。
   - 伪语言 `en-XA` 由 `scripts/build_pseudolocale.mjs` 从 `en-US` 生成，保留 ICU `{...}` 块不动，仅扩展/包裹字面文本；仅在 `import.meta.env.DEV` 或 `VITE_ENABLE_PSEUDO_LOCALE=true` 时在下拉框显示，也可通过 `?lang=en-XA` 在测试环境直接加载。CI 单测启用伪语言快照/渲染检查；截图式视觉测试作为可选 QA 步骤记录于文档，不阻塞 CI（避免重型浏览器下载引入不稳定）。

## 14B. Testing 技能落地与覆盖率策略

1. **依赖图与风险优先级**：覆盖公开 API、权限/班级隔离、满分解析与三率边界（60%、90%、40% 临界值、满分 0/自定义满分）、批量删除条件与预览一致性、删除级联、家长码限流/有效期/时区、座位历史只读、作业截止状态、HTTP 401/403 处理、前端路由守卫与 localStorage 状态迁移。纯函数与领域边界优先，其次 feature hooks 与关键表单弹窗，再 UI 基础控件交互。
2. **测试分层与标记**：
   - Python：pytest 配置 `markers = unit, integration, slow`（`pyproject.toml` / `pytest.ini`），日常快速单测可用 `-m "not slow"`，CI backend job 跑全部 `tests/`（不含独立黑盒 ZIP 验收，后者在 package job 单独运行并上传报告）。后端集成测试继续使用真实 SQLite + `TestClient`，不 mock 内部 service/SQLAlchemy 查询；外部网络调用（Bing 壁纸）在测试中 stub HTTP 边界。
   - TypeScript：Vitest + Testing Library + jsdom + MSW（或 mock feature api 边界）覆盖单元与集成组件测试；每个测试独立设置/清理 localStorage、zustand 状态、QueryClient、i18n 单例语言与 timers，测试名描述场景与预期结果，同类边界用 `test.each` / `it.each` 参数化。
3. **覆盖率测量与门槛**：Python dev 依赖加入 `pytest-cov`，前端根 dev 依赖加入 `@vitest/coverage-v8`（版本与 Vitest 对齐）。
   - 后端 CI 生成 XML 覆盖率报告；对高风险核心模块（`app/core/permissions.py`、`app/core/dependencies.py`、`app/modules/scores/service.py` 中纯满分解析函数、`app/core/ratelimit.py`）用单独参数化边界测试覆盖关键分支，并设全局后端基线门槛（实施时先实测当前 40 用例覆盖率，门槛取不超过当前实测值的整数向下取整，再对新增核心测试只升不降，避免拍脑袋数字）。
   - 前端 `packages/shared` 和 `packages/i18n` 设置严格覆盖门槛（lines/statements/functions ≥ 80%，branches ≥ 75%）；`apps/web` 与 `apps/parent` 首版启用全局基线门槛（同样先实测、取保守基线并在文档公开），核心业务 helper 和 auth/router 守卫要求独立高覆盖。Vitest 配置在 `vitest.config.ts` 的 `coverage.thresholds` 中落地，`npm run test:coverage` 本地和 CI 可复现。
   - CI 无论成败（`if: always()`）上传 JUnit XML、coverage XML/JSON/HTML summary 到 workflow artifacts，并在 job summary 输出汇总；最终总结只报告实际运行得到的测试数、失败数和覆盖率，不虚报百分比。
4. **改进闭环**：覆盖率报告用于识别未覆盖错误分支（401 清理、限流拒绝、无效家长码、批量删除缺班级参数、历史座位写入拒绝、弱密钥拒启、ICU 缺失变量处理），发现缺口优先补参数化测试而不是通过排除文件刷数字。新增 `app/modules` 文件不得加入 coverage omit。

## 14C. 专属 README.md 与顶层文件约定

- 根 `README.md` 完全重写为 **Teacher Desk（班主任工作台）专属项目说明**，明确本项目基于 DD-CLASS 深度二开并保留 Apache-2.0 归属，不写成泛泛的开源模板。内容包括：项目定位与适用对象、截图（链接 `docs/assets/images/`）、功能矩阵、架构图（Mermaid）与技术栈徽章、前后端同域模块地图、5 分钟本地开发（统一 `npm run dev` 或分端命令）、从 wheel/验收 ZIP 安装运行、默认账号与改密安全提示、国际化语言切换/QA 伪语言、测试与覆盖率命令、软件包验收与 `v2.0.0` 发布步骤（含手动 tag 命令，注明 CI 才会真正发布 Release）、`.env` 与隐私 Excel 安全边界、目录规范与“从需求定位代码”链接、文档总目录和 CHANGELOG 链接。
- `pyproject.toml` 设置 `readme = "README.md"`，让 wheel 包元数据包含这份专属 README；`tools/build_release.py` 给两个 npm `.tgz` staging 目录分别生成该包专属 README（包名、安装后 `npx teacher-desk-web` / `npx teacher-desk-parent` 命令、`--port`/`--host`、`API_TARGET`、生产 `/api` 说明）并将专属根 README 放进验收 ZIP 顶层。
- 顶层仅保留社区/包生态约定的 `README.md`、`CHANGELOG.md`、`LICENSE`，其余架构、功能、部署、CI/CD、版本与发布指南全部放进 `docs/` 对应子目录；新增 `docs/delivery/versioning-and-releases.md` 专门说明 SemVer、bump-version 流程（无 tag 仓库的历史处理、禁止自动 stage 无关文件、手动审查与打 tag 步骤、CHANGELOG 不可删改规则与 CI 结构校验）。

## 15. 留给构建者的细节（不需再次询问用户）

- 具体 npm 依赖的小版本由 npm 在编写 `package.json` 后 `npm install` 解析并锁定到根 `package-lock.json`，以实际安装后的类型和 build/test 结果为准。
- 在保持后端接口和核心业务逻辑不变的前提下，可在单个领域内把超长函数提取到本域 `service.py` 辅助函数，但不进行无关业务重写。
- 页面视觉细节（间距、圆角、配色 token、移动断点、空态插图使用 lucide 图标）由实现者按统一、克制、清晰的教务后台风格决定，优先保证功能等价、可用性与 Tailwind 可读性。
- 若子代理并行迁移前端 feature，必须约定统一的 `packages/ui` 与 `packages/shared` 导出契约，由主实现者先冻结接口再并行，最后统一集成、类型检查和修复。
