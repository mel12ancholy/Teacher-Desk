# Teacher Desk 2.0 架构总览

本文是 Teacher Desk 2.0（原 DD-CLASS）重构后的架构入口，说明系统定位、Monorepo 拓扑、技术栈与固定版本、端口与部署形态、兼容性承诺与文档地图。深入规则请阅读各分篇与 ADR；业务模块细节见 [文档总索引](../README.md) 与各域功能 README。

## 1. 系统定位

Teacher Desk 面向班主任与学校教务日常场景，提供学生、成绩、考勤、座位、超行分、积分、作业、通知的一站式管理，深度成绩分析与考试报告，以及家长免登录（凭 8 位家长码）查询入口。系统强调本地 / 局域网 / 单机自托管、数据自主可控，基于开源项目 joyapple/DD-CLASS 二次开发（Apache-2.0，见 [LICENSE](../../LICENSE)）。

2.0 是一次**内部架构与交付形态重构**：对外 HTTP API、数据库表结构、页面路由数量保持兼容，对内完成后端领域模块化、前端 React 化与 npm workspaces 化、Python wheel 与 npm tgz 软件包交付。主要决策见：

- [ADR 0001：领域 Monorepo 与 React + Tailwind 重构](adr/0001-domain-monorepo-react-tailwind.md)
- [ADR 0002：软件包交付与黑盒验收](adr/0002-software-package-acceptance.md)
- [ADR 0003：国际化与版本化交付](adr/0003-i18n-and-versioned-delivery.md)

## 2. 2.0 架构总览

系统由三类交付物组成：Python wheel（含 FastAPI 后端、Alembic 迁移、内嵌双 SPA 静态资源与 `teacher-desk` 命令行入口）、两个独立的预构建 npm 包（教师端与家长端，各带零第三方运行时依赖的静态/反代服务器），以及自包含黑盒验收 zip。

```mermaid
flowchart LR
    subgraph Browser["浏览器"]
        TB["教师端 SPA<br/>React 19 + Tailwind v4<br/>22 条注册路由"]
        PB["家长端 SPA<br/>React 19 + Tailwind v4<br/>5 条路由 / 凭家长码"]
    end

    subgraph Dev["开发形态（npm run dev）"]
        VW["Vite dev server<br/>教师 :3000 / 家长 :5174<br/>/api 代理 + xfwd"]
    end

    subgraph Prod["软件包形态"]
        W["teacher-desk（FastAPI :8001）<br/>内嵌 SPA：/ 与 /parent/<br/>SPAStaticMount / SPAStaticFiles"]
        S1["teacher-desk-web<br/>serve.mjs :3000"]
        S2["teacher-desk-parent<br/>serve.mjs :5174"]
    end

    subgraph Backend["后端内核"]
        MW["中间件栈<br/>LoginRateLimit → ParentRateLimit → CORS"]
        RT["20 个领域模块<br/>app/modules/&lt;domain&gt;/router.py<br/>132 个模块路由对"]
        CORE["app/core<br/>config / security / permissions<br/>dependencies / database / ratelimit"]
        DB[("SQLAlchemy 2.0<br/>SQLite（默认）或 PostgreSQL<br/>26 张 ORM 表")]
    end

    TB --> VW
    PB --> VW
    TB --> W
    PB --> W
    S1 -->|API_TARGET 反代 /api、/health| MW
    S2 -->|API_TARGET 反代 /api、/health| MW
    VW -->|http://127.0.0.1:8001| MW
    W --> MW
    MW --> RT
    RT --> CORE
    RT --> DB
```

说明：

- **后端唯一入口**：`app/main.py` 的 `create_app()` 构造 FastAPI 应用；`app/cli.py`（console script `teacher-desk`）与根目录 `run.py` 共用同一 CLI 与初始化逻辑，见 [后端模块与分层](backend-modules.md)。
- **共享前端包**：教师端 `apps/web` 与家长端 `apps/parent` 共用 `@teacher-desk/ui`、`@teacher-desk/shared`、`@teacher-desk/i18n` 三个源码型 workspace 包，见 [前端架构](frontend-architecture.md)。
- **跨模块共享后端服务**：`app/core/` 提供配置、JWT/bcrypt、权限、班级范围依赖、限流与 SPA 托管；业务级共享服务落在所属域的 `service.py`（如满分口径在 `app/modules/scores/service.py`、操作日志在 `app/modules/logs/service.py`、系统设置种子在 `app/modules/settings/service.py`）。

## 3. 技术栈与固定版本

Python 依赖以 `pyproject.toml` 为准，并同步锁定于 `requirements.txt`；前端版本约束见根 `package.json` 与各 workspace 的 `package.json`。

### 3.1 后端与测试依赖

| 类别 | 依赖 | 版本约束 / 锁定值 | 锁定原因或用途 |
|---|---|---|---|
| 运行时 | Python | `>=3.10` | 支持 `tomllib` 前向兼容（Python 3.10 使用 dev 依赖中的 `tomli`） |
| Web 框架 | `fastapi` | `==0.109.0` | 与 starlette 0.35 测试客户端、既有 OpenAPI 结构兼容 |
| ASGI 服务器 | `uvicorn` | `==0.27.0` | 单进程 ASGI 运行（内存限流与 SQLite 场景默认单 worker） |
| ORM | `sqlalchemy` | `==2.0.25` | 26 张表元数据、`Session` 事务 |
| PostgreSQL 驱动 | `psycopg2-binary` | `==2.9.9` | 生产可选 PostgreSQL 14+ |
| Schema 校验 | `pydantic` / `pydantic-settings` | `==2.5.3` / `==2.1.0` | 90 个原始 schema 类、环境变量 Settings |
| 数据库迁移 | `alembic` | `==1.20.1` | 内嵌迁移目录 `app/alembic/`，随 wheel 打包 |
| JWT | `python-jose[cryptography]` | `==3.3.0` | HS256 签发与校验，默认有效期 1440 分钟（24 小时） |
| 密码哈希 | `passlib[bcrypt]` / `bcrypt` | `==1.7.4` / `==4.0.1` | passlib 1.7.4 依赖 `bcrypt.__about__`，与 bcrypt ≥ 4.1 不兼容，故显式锁 `4.0.1` |
| 表单解析 | `python-multipart` | `==0.0.6` | OAuth2 密码模式登录表单与文件上传 |
| Excel | `openpyxl` | `==3.1.5` | 后端 Excel 模板/导入导出支持 |
| HTTP 客户端 | `httpx` | `==0.26.0` | httpx 0.28 移除 `app=` 参数，与 starlette 0.35 `TestClient` 不兼容；同时用于必应壁纸接口 |
| 测试与构建（dev） | `pytest` / `pytest-cov` / `build` / `setuptools` / `wheel` / `PyYAML` / `tomli` | `pytest==9.1.1`；`pytest-cov>=5,<7`；`build>=1.2,<2`；`setuptools>=69`；`wheel`；`PyYAML>=6,<7`；`tomli>=2; python_version < '3.11'` | 回归测试、覆盖率、wheel 无隔离构建（主环境需齐 `setuptools`/`wheel`）、workflow 结构测试（PyYAML 自定义 YAML 1.2 风格 `GitHubActionsLoader`） |

### 3.2 前端与共享包

| 类别 | 技术 / 包 | 版本约束 | 说明 |
|---|---|---|---|
| 运行时 | Node.js / npm | Node `>=20.19`（staging tgz `engines` 声明；CI 使用 Node 22） | npm workspaces 管理 `apps/*` 与 `packages/*` |
| UI 框架 | `react` / `react-dom` | `^19` | 两端均为 `<script setup>` 之外的 React 函数组件 + Hooks |
| 语言与构建 | `typescript` / `vite` | `^5.7`（`strict: true`） / `^6.0` | `@vitejs/plugin-react` `^4.3` |
| 样式 | `tailwindcss` / `@tailwindcss/vite` | `^4.0` | CSS-first 配置（`@import "tailwindcss"`、`@theme inline`），无 `tailwind.config.js` 旧式链 |
| 路由 | `react-router-dom` | `^7` | 两端均用 `BrowserRouter`，`basename={import.meta.env.BASE_URL}` |
| 服务端状态 | `@tanstack/react-query` | `^5` | 查询缓存、失效与变更刷新（`retry: false`、`refetchOnWindowFocus: false`） |
| 客户端状态 | `zustand` | `^5` | 仅教师端会话/全局壳状态（`authStore.ts`）；家长端用 localStorage + 轻量 hooks |
| HTTP | `axios`（封装于 `packages/shared/src/http.ts`） | `^1.7` | 业务代码统一经 `createHttpClient` / 模块 `api.ts` 调用，不直接散落裸 `axios` |
| 国际化 | `i18next` / `i18next-icu` / `intl-messageformat` / `react-i18next` | `^27` / `^2.7` / `^11` / `^18` | 扁平 key、ICU 复数/插值、`import.meta.glob` 聚合语言包 |
| 图表 | `echarts` | `^5.6` | 统一经 `packages/ui/src/charts/EChart.tsx` 封装挂载与 ResizeObserver |
| Excel | `xlsx` | `0.18.5`（精确锁定） | 统一经 `packages/shared/src/excel.ts` 读写 |
| 组件与反馈 | Radix UI primitives / `sonner` / `lucide-react` / `class-variance-authority` / `clsx` / `tailwind-merge` | 见 `packages/ui/package.json` | shadcn/ui 风格本地源码组件（`packages/ui/src/components/`）+ Promise 化弹窗队列 |
| 测试 | `vitest` / `@vitest/coverage-v8` / `jsdom` / `@testing-library/react` / `@testing-library/user-event` / `@testing-library/jest-dom` | `vitest` 与 coverage `^2.1`；`jsdom` `^25`；Testing Library `^16`/`^14`/`^6` | jsdom 环境、v8 覆盖率 |

## 4. 端口与部署形态

三种运行形态的入口、端口与 base path 不同，排障与验收时必须先区分当前形态：

| 形态 | 启动方式 | 监听地址与默认端口 | 前端访问路径 | `/api` 到达后端的路径 | 说明 |
|---|---|---|---|---|---|
| 开发三进程（教师 + 家长 + API） | `npm run dev`（调用 `scripts/dev.py`） | 后端 `0.0.0.0:8001`（`BACKEND_PORT`）；教师 Vite `0.0.0.0:3000`（`FRONTEND_PORT`）；家长 Vite `0.0.0.0:5174`（`PARENT_PORT`） | 教师 `http://localhost:3000/`；家长 `http://localhost:5174/` | Vite `server.proxy['/api']` 转发到 `BACKEND_TARGET`（默认 `http://127.0.0.1:8001`），`changeOrigin: true`、`xfwd: true` | `scripts/dev.py` 拉起 `python run.py --reload` 与两个 `npm -w ... run dev`；任一子进程退出或 Ctrl+C 会清理整棵进程树（Windows 用 `taskkill /PID ... /T /F`）。Vite `allowedHosts` 放行 `.cpolar.top/.cn/.io` |
| wheel 单端口内嵌双 SPA（默认生产形态） | `teacher-desk` 或 `python run.py` | 单一端口 `0.0.0.0:8001`（`--port` / `BACKEND_PORT` 可改） | 教师 `http://<host>:8001/`（如 `/login`、`/dashboard`）；家长 `http://<host>:8001/parent/`（如 `/parent/login`） | **同源**，无需跨端口代理或 CORS | wheel 内嵌 `app/static/web/index.html` 与 `app/static/parent/index.html`；教师包构建 base 为 `/`，内嵌家长包构建 base 为 `/parent/`（两端 `BrowserRouter` 均读取 `import.meta.env.BASE_URL`） |
| 两个独立 npm tgz（预构建前端包） | `npx teacher-desk-web` / `node bin/serve.mjs`（bin 名 `teacher-desk-web`、`teacher-desk-parent`） | 教师默认 `3000`、家长默认 `5174`（`PORT`/`HOST` 或 `--port`/`--host` 覆盖） | 均在各自服务根路径 `/` 下（教师 `/login`，家长 `/login`） | `serve.mjs` 将 `/api` 与 `/health` 反代到 `API_TARGET`（`--api-target` 参数或环境变量，默认 `http://127.0.0.1:8001`） | tgz 内打包的是按 base `/` 构建的独立 `dist/`（由构建脚本在生成 staging tgz 前缓存 base `/` 的 dist）；`serve.mjs` 只用 Node 内置模块、零第三方依赖 |

补充规则：

- **SPA 回退与保留前缀**：后端 `app/core/spa.py` 的 `SPAStaticFiles` 对非保留前缀、非 `assets`、末段无扩展名的路径回退到对应 `index.html`；保留首段为 `api`、`docs`、`redoc`、`openapi.json`、`health`（教师端额外保留 `parent`），未知 `/api/*` 永远返回 JSON 404 而非 HTML。`SPAStaticMount` 处理无尾斜杠挂载路径且不产生新的 `(method, path)` 路由对。
- **关闭内嵌 UI**：设置环境变量 `TEACHER_DESK_NO_UI=1`（或调用 `create_app(static_dir=False)` / CLI `--no-ui`）后仅提供 API，`GET /` 返回 JSON `{"message": "班级管理系统 API", "status": "running"}`。
- **CORS**：开发跨端口时由 `app/main.py` 自动放行 `SERVER_IP`、`localhost`、`127.0.0.1` 在 `FRONTEND_PORT` 与 `PARENT_PORT` 上的 `http://` 来源，并追加 `CORS_ORIGINS`（逗号分隔）。单端口同源部署不依赖 CORS。
- **公网临时隧道（cpolar）**：`PUBLIC_ACCESS=true` 或 CLI `--public` 时，CLI 在 PATH、`tools/cpolar/` 及常见安装目录查找 cpolar 可执行文件；未找到或 `CPOLAR_AUTHTOKEN` 为空则告警并跳过隧道、仅启动本地服务。隧道只映射单一后端端口（单端口形态下同时承载教师、家长与 API）。二进制不入库、不打入安装包。

## 5. 配置、启动初始化与密钥守卫

- **dotenv 解析优先级**：`TEACHER_DESK_ENV_FILE` 指向的文件 > `TEACHER_DESK_DATA_DIR/.env` > 当前工作目录 `.env`；进程环境变量值优先于 dotenv，dotenv 优先于 `Settings` 默认值。`Settings` 每次实例化重新解析路径，不在模块导入时冻结路径。
- **默认数据库 URL**：未指定 `DATABASE_URL` 时为 `sqlite:///<TEACHER_DESK_DATA_DIR 或 cwd>/ddclass.db`（POSIX 路径形式）。
- **弱密钥拒绝启动**：`app/core/config.py` 对 `SECRET_KEY` 做 `.strip().lower()` 后检查弱密钥集合（空串、`your-super-secret-key-change-in-production`、`change-me-to-a-long-random-string`、`change-me`、`secret`）；命中即在 stderr 打印当前加载的 dotenv 路径与本机刚生成的 `secrets.token_hex(32)` 随机密钥，并 `raise SystemExit(1)`。
- **运行时引导（`app/bootstrap.py`）**：顶层只导入标准库，避免在参数解析前触发配置或建库副作用；缺失或空的 `.env` 会被原子写入随机 `SECRET_KEY`（64 位十六进制）、`ACCESS_TOKEN_EXPIRE_MINUTES=1440` 等并 `chmod 0o600`，**已存在且非空的 `.env` 绝不覆盖**。`--init-only` 只完成初始化后退出；`--reset-db` 会删表并删除 `alembic_version` 后重建（仅限显式运维操作）。
- **建表与迁移策略**：`app/main.py` 工厂内执行 `Base.metadata.create_all` 并幂等补齐 13 个标准科目与默认系统设置；`bootstrap.init_database` 对受管 Alembic 版本库执行 `alembic upgrade head`，对未接入 Alembic 的旧库执行 `create_all` + `stamp head`（无法识别的 `alembic_version` 版本号先清空再纳管）。`script_location` 直接指向包内 `app/alembic`，不依赖外部 `alembic.ini`。
- **初始化种子账号**：`seed_defaults=True`（默认）且无用户时创建 `admin`/`admin123`（admin）、`teacher1`/`123456`（class_teacher）、默认学期 `2026-2`、班级「管理班级」（grade 7）与班级科目配置（8 个计分科目 + 5 个等级科目）。生产部署登录后必须立即改密。
- **示例成绩文件**：`七下期末.xlsx` 含真实学生信息，**不进入仓库、不打包进 wheel**。`bootstrap` 仅从显式 `--xlsx`、`<data_dir>/七下期末.xlsx`（未传 `data_dir` 时再看 cwd）或源码仓库根查找；缺失时打印跳过，不报错，`--no-xlsx` 可显式禁用导入。

## 6. API、数据库与 OpenAPI 兼容承诺

2.0 重构将「不改变外部契约」作为硬约束，由 `tests/test_architecture.py` 和基线文件 `tests/fixtures/api_and_model_baseline.json` 锁定：

| 契约项 | 基线值 | 精确口径 |
|---|---|---|
| 非 HEAD/OPTIONS `(method, path)` 路由对 | **139** | 20 个领域 router 装饰器定义的 `/api/*` 路由对 **132** 个 + 根级自定义端点 3 个（`GET /`、`GET /health`、`GET /api/bing-background`）+ FastAPI 默认文档与 Schema 路由 4 个（`GET /openapi.json`、`GET /docs`、`GET /docs/oauth2-redirect`、`GET /redoc`）= 139。其中 `/api/` 前缀共 **133** 对，非 `/api/` 前缀共 6 对 |
| ORM 表数量与表名集合 | **26** 张表 | 在全新 Python 子进程（内存 SQLite）中复核 `Base.metadata.tables` 与基线完全一致 |
| 原始 Pydantic Schema 类 | **90** 个类 | 分布在 18 个领域 `schemas.py` 中，由 `app/schemas/__init__.py` 聚合重导出，且 `cls.__module__` 必须属于归属领域模块 |
| 原始 Model 符号 | **29** 个类符号 | 其中 26 个 ORM 表模型 + 3 个 Python Enum（`UserRole`、`Gender`、`AttendanceStatus`），由 `app/models/__init__.py` 聚合重导出 |
| SPA `Mount` | 不计入 139 对 | `Mount` 对象没有 `methods` 集合，挂载 `/` 与 `/parent` 不会改变基线路由对 |

兼容承诺含义：

1. 前端迁移（Vue → React）与后端文件搬迁不改变任何既有 API 的路径、方法、认证方式（`Authorization: Bearer <token>` 或家长码路径参数）、请求/响应字段与主要错误码语义。
2. 旧版 `from app.models import ...` 与 `from app.schemas import ...` 仍然可用；新代码推荐直接从归属领域模块导入（如 `from app.modules.scores.models import Score`）。
3. 旧版口径中「135 个业务端点 + 3 个根级端点 = 138」是按功能手工归类的约数表述；2.0 以可机器校验的 **139 个 `(method, path)` 对** 为准（拆解见上表与 [数据与权限](data-and-permissions.md) 的接口清单）。

## 7. 目录地图与文档导航

### 7.1 代码目录速览

```text
.
├── app/                        # Python 包（wheel 唯一打入的后端包）
│   ├── main.py                 # create_app、根级 3 端点、20 router 注册、SPA 挂载、CORS/限流中间件
│   ├── bootstrap.py            # 运行时 .env 原子生成、数据库 upgrade/stamp 初始化、种子与示例导入
│   ├── cli.py                  # argparse、uvicorn 启动、cpolar 公网隧道生命周期
│   ├── core/                   # config / database / security / permissions / dependencies / ratelimit / spa
│   ├── models/__init__.py      # 29 个原始 model 符号聚合重导出
│   ├── schemas/__init__.py     # 90 个原始 schema 符号聚合重导出
│   ├── alembic/                # 内嵌 Alembic env 与 4 个迁移版本（随 wheel 分发）
│   └── modules/<domain>/       # 20 个后端领域包（router 必有；models/schemas/service 按归属存在）
├── apps/
│   ├── web/                    # @teacher-desk/web：教师端 React 应用（22 路由）
│   └── parent/                 # @teacher-desk/parent：家长端 React 应用（5 路由）
├── packages/
│   ├── ui/                     # @teacher-desk/ui：基础组件、EChart、Promise 化弹窗/toast 反馈
│   ├── shared/                 # @teacher-desk/shared：createHttpClient、Excel 读写
│   └── i18n/                   # @teacher-desk/i18n：i18next+ICU 实例、23 个 namespace、Intl 格式化
├── scripts/                    # dev.py、i18n 三脚本、文档/版本检查脚本
├── tools/                      # build_release.py、verify_package.py、smoke_full_api.py
├── tests/                      # pytest 回归、前端 Vitest setup 与基线 fixture
├── pyproject.toml              # Python 包元数据、固定依赖、teacher-desk 入口
├── package.json                # npm workspaces 根脚本与前端工具链 devDependencies
└── run.py                      # 源码一键启动薄封装（委托 app.cli.main）
```

### 7.2 架构与 ADR 文档地图

| 文档 | 覆盖内容 |
|---|---|
| [后端模块与分层](backend-modules.md) | 20 领域与 26 表/90 schema 归属、`core` 职责、导入边界 AST 规则、路由注册、服务层、CLI/bootstrap、单端口 SPA 回退 |
| [前端架构](frontend-architecture.md) | npm workspaces 与三个共享包契约、教师 22 路由与守卫、家长 5 路由与家长码机制、HTTP/状态分层、图表/Excel/拖拽、别名、视觉规范、业务子组件对应 |
| [数据与权限](data-and-permissions.md) | 角色、班级范围、接口权限、页面可见性双重机制、成绩满分/折算/年级均分/日期口径、删除级联、家长端口径、全部 20 域 API 摘要、安全限流、迁移与遗留边界 |
| [目录与命名规范](directory-conventions.md) | Monorepo 目录职责、命名与导入别名、测试落位、文档归属、构建产物与 gitignore 约定、新增功能标准步骤 |
| [国际化架构](i18n.md) | 语言契约、namespace 与扁平 key/ICU、语言检测与回退、`en-XA` 伪本地化、Intl 与时区、AST 检查/提取/伪本地化三脚本、弹性布局 QA |
| [测试与验收策略](testing.md) | pytest 分层与 `conftest.py` 独占纪律、Vitest/jsdom 与覆盖率阈值、基线/打包/文档版本/workflow 测试、CI 三 job 与 release、黑盒验收与冒烟区别 |
| [视觉设计系统](ui-design-system.md) | 「讲台松石 · 纸面工作台」色彩令牌、字体、密度、布局与组件视觉约束 |
| [ADR 0001](adr/0001-domain-monorepo-react-tailwind.md) | 为什么转向 React 19 / Tailwind v4 / npm workspaces / 后端领域模块，以及 `@web`/`@parent` 别名决策 |
| [ADR 0002](adr/0002-software-package-acceptance.md) | 为什么交付 wheel + 两个独立 tgz + 自包含验收 zip，以及校验和、干净环境黑盒验收与进程管理设计 |
| [ADR 0003](adr/0003-i18n-and-versioned-delivery.md) | 为什么选 i18next+ICU 扁平 key、AST 门禁、`en-XA`、SemVer 2.0.0、Keep a Changelog 与最小权限 CI 发布 |

### 7.3 功能域与交付文档

- 20 个后端领域功能 README：`auth`、`users`、`classes`、`students`、`subjects`、`teachers`、`semesters`、`scores`、`analytics`、`dashboard`、`attendance`、`seating`、`conduct`、`points`、`homework`、`notifications`、`parent`、`settings`、`logs`、`page_access`，统一入口见 [文档总索引](../README.md)，例如 [认证与账户](../features/auth/README.md)、[成绩](../features/scores/README.md)、[成绩分析](../features/analytics/README.md)、[家长端口后端](../features/parent/README.md)、[页面访问配置](../features/page_access/README.md)。家长门户前端专篇见 [家长端门户](../features/parent_portal/README.md)。
- 交付与运维文档（由交付文档组维护）：
  - [本地开发与日常命令](../delivery/development.md)
  - [配置项与部署运维](../delivery/configuration-and-deployment.md)
  - [软件包、构建与黑盒验收](../delivery/packages-and-acceptance.md)
  - [持续集成流水线](../delivery/ci-cd.md)
  - [版本号、CHANGELOG 与发布流程](../delivery/versioning-and-releases.md)
- 项目主说明与变更记录：[根 README](../../README.md)、[CHANGELOG](../../CHANGELOG.md)。
