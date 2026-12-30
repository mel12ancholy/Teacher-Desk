# Teacher Desk（班主任工作台，原 DD-CLASS）

[![Python](https://img.shields.io/badge/Python-3.10+-3776AB.svg)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.109.0-009688.svg)](https://fastapi.tiangolo.com/)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4.svg)](https://tailwindcss.com/)
[![License](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Release](https://img.shields.io/github/v/release/mel12ancholy/Teacher-Desk)](https://github.com/mel12ancholy/Teacher-Desk/releases/latest)
[![CI](https://github.com/mel12ancholy/Teacher-Desk/actions/workflows/ci.yml/badge.svg)](https://github.com/mel12ancholy/Teacher-Desk/actions/workflows/ci.yml)

**Teacher Desk（班主任工作台）** 面向班主任与任课教师的日常班级管理：学生、成绩、考勤、座位、操行（德育）、积分一站式管理，深度考试报告与学生分析，以及凭 8 位家长码免登录查询的家长端。支持本地 / 局域网部署、单端口内嵌 SPA 运行或独立前后端部署，数据自主可控。

> 2.0 版本基于开源项目 [joyapple/DD-CLASS](https://github.com/joyapple/DD-CLASS) 深度定制演进（Apache-2.0），将前端从 Vue 3 + Element Plus 全面迁移到 **React 19 + Tailwind CSS v4 + TypeScript strict** 的 npm workspaces Monorepo，后端重构为 **FastAPI 20 领域模块** 并保持 API 与数据库表结构兼容。详见 [CHANGELOG.md](./CHANGELOG.md)。

## 界面预览

| 登录 | 数据仪表盘 |
|---|---|
| ![登录](docs/assets/images/login.png) | ![仪表盘](docs/assets/images/dashboard.png) |

| 学生管理 | 考试报告（成绩分析） |
|---|---|
| ![学生管理](docs/assets/images/students.png) | ![考试报告](docs/assets/images/exam-report.png) |

| 考试报告图表 | 学生个体分析 |
|---|---|
| ![考试报告图表](docs/assets/images/exam-report-charts.png) | ![学生分析](docs/assets/images/student-analysis.png) |

## 架构总览

```mermaid
flowchart LR
    subgraph Browser["浏览器"]
        W["教师端 React 19\napps/web (22 路由)"]
        P["家长端 React 19\napps/parent (5 路由)"]
    end

    subgraph Packages["共享 workspace 包"]
        UI["@teacher-desk/ui\nTailwind v4 组件库"]
        SH["@teacher-desk/shared\nHTTP / Excel"]
        I18N["@teacher-desk/i18n\ni18next + ICU\nzh-CN / en-US / en-XA"]
    end

    subgraph Server["Python 3.10+ 后端（默认端口 8001）"]
        CLI["teacher-desk / run.py\napp.cli + bootstrap"]
        API["FastAPI app.main\n20 领域模块 app.modules.*"]
        AUTH["JWT (python-jose) + bcrypt\n权限 app.core.permissions\n限流 app.core.ratelimit"]
        ORM["SQLAlchemy 2.0 + Alembic\n26 张数据表"]
    end

    DB[("SQLite（默认）\n或 PostgreSQL 14+")]

    W --> UI & SH & I18N
    P --> UI & SH & I18N
    W -- "开发: Vite 代理 /api -> 8001\n单包: 同源 /api" --> API
    P -- "开发: Vite 代理 /api -> 8001\n单包: 同源 /parent/ -> /api" --> API
    API --> AUTH --> ORM --> DB
    CLI --> API
    CLI -. "内嵌静态托管" .-> W
    CLI -. "内嵌静态托管 /parent/" .-> P
```

### 目录地图

| 目录 | 说明 |
|---|---|
| `app/` | FastAPI 后端：`main.py` 应用工厂、`cli.py`/`bootstrap.py` 启动与初始化、`core/` 配置/安全/权限/限流/SPA、`modules/<domain>/` 20 个领域模块、`alembic/` 数据库迁移 |
| `apps/web/` | 教师端 React 19 应用（22 个注册 URL，默认开发端口 3000），`bin/serve.mjs` 为零依赖静态/反代服务 |
| `apps/parent/` | 家长端 React 19 应用（5 个 URL，默认开发端口 5174，单包内嵌挂载 `/parent/`），`bin/serve.mjs` |
| `packages/ui/` | 基于 Tailwind CSS v4 与最少 Radix 的共享组件库（表单、表格、弹层、反馈、ECharts 封装） |
| `packages/shared/` | 共享 HTTP 客户端（Axios 拦截器解包 `response.data`）与 Excel 读写 |
| `packages/i18n/` | i18next + ICU 初始化、Intl 格式化、`import.meta.glob` 聚合的多语言 JSON 资源 |
| `scripts/` | `dev.py` 三进程开发编排、i18n 提取/检查/伪本地化脚本、版本与文档检查脚本 |
| `tools/` | `build_release.py` 内部构建打包、`verify_package.py` wheel/npm 黑盒验收、`build_portable.py` Windows 绿色免安装 zip 构建、`verify_portable.py` 绿色 zip 黑盒验收、`smoke_full_api.py` API 冒烟 |
| `tests/` | pytest 后端/打包/文档/CI 测试、Vitest 共享 setup 与基线 fixture |
| `.github/workflows/` | `ci.yml`（后端/前端/打包验收三 job）与 `release.yml`（`build` 内部 Linux 验收 → `portable` Windows 绿色 zip 构建与验收 → `publish` 精简白名单幂等发布 GitHub Release） |
| `docs/` | 功能文档、架构与 ADR、交付运维文档与截图资产 |

## 快速开始（方式一：下载绿色免安装 zip，普通用户推荐）

普通用户**不需要安装 Python、Node.js 或任何数据库服务**：绿色包已内置 Windows x64 Python 3.11 运行时、后端与内嵌前端、SQLite 数据库，解压即用。

1. 打开 **[GitHub Releases 最新发布页](https://github.com/mel12ancholy/Teacher-Desk/releases/latest)**，在 **Assets** 中只下载 `teacher-desk-<版本>-win-x64-portable.zip`（例如 `teacher-desk-2.0.1-win-x64-portable.zip`）。
2. 将 zip **完整解压**到普通文件夹（例如 `D:\TeacherDesk\`）。请勿放在 `C:\Program Files` 等需要管理员权限的目录，也不要直接在压缩软件预览窗口里运行。
3. 双击解压目录 `TeacherDesk` 内的 **`Start Teacher Desk.bat`**：
   - 脚本与窗口提示采用纯英文 ASCII 编码，以保证在中文（GBK）与英文（CP437）Windows 代码页下都能被 cmd 正确解析；中文说明请查看同目录的 `使用说明.txt`。
   - 首次启动会自动创建 `data\ddclass.db` 与随机密钥配置 `data\.env` 并执行数据库迁移，约需 5~15 秒；随后约 5 秒自动打开浏览器。
4. 浏览器访问入口（未自动打开时手动输入）：

   | 入口 | 默认地址 | 凭证 |
   |---|---|---|
   | 教师端 | `http://localhost:8001/` | 管理员 `admin / admin123`；班主任演示账号 `teacher1 / 123456`（首次登录后请立即在「个人中心」修改密码） |
   | 家长端 | `http://localhost:8001/parent/` | 在教师端「学生管理」为学生生成 8 位家长码后凭码登录 |

- **修改端口**：在 cmd 中进入解压后的 `TeacherDesk` 目录执行 `"Start Teacher Desk.bat" 8002`（注意 cmd 里不要写成 `cmd /c "路径"` 单层引号形式，直接运行 bat 或带参数调用即可）。
- **停止服务**：在黑色运行窗口按 `Ctrl+C` 或直接关闭窗口。若 8001 端口被占用，换用上面的端口参数启动。
- **数据备份与升级**：所有数据都在解压目录的 `data` 文件夹（`data\ddclass.db` 数据库 + `data\.env` 密钥配置，`.env` 含密钥请勿外发）。备份时先停止服务再复制整个 `data` 文件夹；升级新版本时解压新版 zip，把旧文件夹里的 `data` 文件夹整个复制到新解压的 `TeacherDesk` 目录即可保留全部数据。
- **局域网访问**：同一局域网的电脑可用 `http://<本机IP>:8001/` 访问；若打不开，请在 Windows 防火墙提示中允许专用网络访问。本绿色包面向本机/局域网自用，公网正式部署请使用 HTTPS 反向代理方案。
- **可选完整性校验**：如需核对下载文件未被损坏，可同时下载 Release 页面的 `SHA256SUMS.txt` 放到 zip 同目录，在 Git Bash / Linux 执行 `sha256sum -c SHA256SUMS.txt`（应看到便携 zip 与 `acceptance-report.json` 两项 `OK`；若只下载了便携 zip，用 PowerShell `Get-FileHash` 对照清单中对应行哈希即可）。Release 页面的 `acceptance-report.json` 是本次发布自动化黑盒验收报告（供开发者/审计查看）。

## 快速开始（方式二：开发者 Monorepo）

要求：**Python >= 3.10**（建议 3.11）、**Node.js >= 20.19（推荐 Node 22）** 与 npm 10+。

```bash
# 1. 后端依赖（虚拟环境）
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1   |   Windows cmd: .venv\Scripts\activate.bat
# Linux / macOS:      source .venv/bin/activate
python -m pip install -e ".[dev]"

# 2. 前端依赖（在仓库根目录一次安装所有 workspace）
npm install

# 3. 一键同时启动后端 (8001)、教师端 Vite (3000)、家长端 Vite (5174)
npm run dev
```

也可以分开启动：

```bash
python run.py --reload            # 或 npm run dev:api；源码模式首次自动建表/迁移/种子
npm run dev:web                   # 教师端 http://localhost:3000（Windows 也可双击 start-web.bat）
npm run dev:parent                # 家长端 http://localhost:5174（Windows 也可双击 start-parent.bat）
```

| 入口 | 地址 | 凭证 |
|---|---|---|
| 教师端（开发 Vite） | `http://localhost:3000` | `admin / admin123`（管理员）、`teacher1 / 123456`（班主任） |
| 家长端（开发 Vite） | `http://localhost:5174` | 在学生管理中为学生生成的 8 位家长码（默认有效期 1 年，可吊销） |
| 后端 API / Swagger | `http://localhost:8001/docs` | `GET /health` 健康检查 |

- 开发模式下 Vite 将 `/api` 代理到 `http://127.0.0.1:8001`（可用 `.env` 的 `BACKEND_PORT` 或环境变量 `BACKEND_TARGET` 调整）。
- 首次运行若无 `.env` 会自动生成（随机 `SECRET_KEY` + 默认 SQLite `ddclass.db`）。`SECRET_KEY` 为空或命中模板弱密钥时后端**拒绝启动**并提示可复制的随机密钥。
- **安全提醒**：`admin/admin123`、`teacher1/123456` 仅为本地初始种子账号，首次登录后请立即在「个人中心」修改或让用户管理重置；生产部署务必换强密码、强 `SECRET_KEY` 并改用 PostgreSQL。

## 快速开始（方式三：本地安装单端口 wheel 软件包）

面向需要在服务器或 Python 虚拟环境中部署的开发者：无需 Node.js 运行前端、无需单独启动前端进程，wheel 内嵌了教师端（`/`）与家长端（`/parent/`）的 React 生产产物。GitHub Release 页面不再公开提供 `.whl`，本地先用 `python tools/build_release.py` 生成：

```bash
python tools/build_release.py
python -m pip install release-dist/teacher_desk-2.0.1-py3-none-any.whl

# 在独立的运行目录执行（自动生成该目录的 .env 与 ddclass.db，或指定 --data-dir）
mkdir teacher-desk-runtime && cd teacher-desk-runtime
teacher-desk
```

| 入口 | 单包模式地址 |
|---|---|
| 教师端 SPA | `http://localhost:8001/`（深链如 `/students` 直接回退 `index.html`） |
| 家长端 SPA | `http://localhost:8001/parent/`（`/parent/login`、`/parent/scores` 同理） |
| API 与文档 | `http://localhost:8001/api/...`、`http://localhost:8001/docs` |

常用 CLI 参数：`--host`、`--port`、`--data-dir DIR`、`--env-file PATH`、`--init-only`、`--no-xlsx`、`--no-seed`、`--reset-db`（危险：清库重建）、`--no-ui`、`--static-dir DIR`、`--reload`。完整参数见 `teacher-desk --help` 与[配置与部署文档](./docs/delivery/configuration-and-deployment.md)。

## 国际化（i18n）与伪本地化 QA

- 界面与运行时语言：`zh-CN`（默认）、`en-US`；所有可见文案通过 `t('namespace:key', vars)` / `Trans` 与 ICU MessageFormat 渲染，日期、数字、百分比使用 `Intl` 格式化。
- 切换方式：右上角语言切换器，或 URL 参数 `?lang=zh-CN` / `?lang=en-US`（`?lang=` 优先级最高并写入 `localStorage` 的 `app_locale`，同时更新 `<html lang>`）。
- 伪本地化 QA 语言 `en-XA`：将英文资源加宽并以方括号包裹、保留 ICU 占位符，用于排查硬编码漏翻与长文案溢出。开发模式（`npm run dev`）与测试模式默认可用 `?lang=en-XA` 直接访问；生产构建如需开启需设置 `VITE_ENABLE_PSEUDO_LOCALE=true` 并先执行 `npm run i18n:pseudo` 生成 `en-XA` 资源。

## 测试、类型与覆盖率

```bash
# 后端 pytest（含 API/表/OpenAPI 基线一致性、权限、满分、删除级联、打包、文档与 workflow 测试）
python -m pytest tests -q

# 前端静态检查与测试
npm run typecheck          # tsc -p tsconfig.json --noEmit
npm run test               # Vitest 全量
npm run test:coverage      # Vitest V8 覆盖率（输出 coverage/ 与 junit-frontend.xml）

# 门禁脚本
npm run i18n:check         # AST 扫描硬编码中文 / t()+ 拼接，及 en-US 未翻译占位
npm run check:versions     # pyproject/npm/lock/__version__ 与 CHANGELOG 一致性
npm run check:docs         # Markdown 相对链接、21 篇领域文档 10 节结构、docs/README.md 定位矩阵
npm run build              # 构建 apps/web 与 apps/parent 生产 dist
```

覆盖率门槛：`packages/shared` 与 `packages/i18n` 按 per-file glob 阈值要求 lines/functions/statements ≥ 80%、branches ≥ 75%；教师端（95/95/90/80）与家长端（95/95/90/70）聚合阈值按实测向下取整到 5 的倍数，由 `scripts/check_coverage_thresholds.mjs` 在 `npm run test:coverage` 中链式强制校验（详见 `vitest.config.ts` 与[测试架构文档](./docs/architecture/testing.md)）。后端集成测试统一使用隔离测试库，不要与正在运行的开发库混用。

## 软件包产物与黑盒验收

构建分为内部构建打包（`build_release.py`）与 Windows 绿色免安装包构建（`build_portable.py`）两类：

```bash
# 内部构建：自动校验版本、构建 root base 与 /parent/ base、内嵌打包 wheel、
# 生成两个独立 npm .tgz 与验收 zip（开始时会清空 release-dist/，结束后恢复工作树）
python tools/build_release.py

# Windows 绿色免安装包：内部先调用 build_release.py 产出新 wheel（同样清空并重建 release-dist/），
# 再组装内置 Python 3.11 运行时并压缩出便携 zip。需 Windows x64 + Python 3.11。
python tools/build_portable.py
```

`release-dist/` 本地产物（前 5 个归档文件来自 `build_release.py`，便携 zip 来自 `build_portable.py`）：

| 文件 | 用途 | 是否出现在 GitHub Release 公开页面 |
|---|---|---|
| `teacher-desk-2.0.1-win-x64-portable.zip` | Windows 绿色免安装包：内置 Python 运行时、依赖与双 SPA，双击 `Start Teacher Desk.bat` 即用 | **是**（普通用户只需下载这个） |
| `teacher_desk-2.0.1-py3-none-any.whl` | 内嵌双 SPA 的单端口 Python 包，提供 `teacher-desk` 命令 | 否（内部构建/验收产物） |
| `teacher-desk-web-2.0.1.tgz` | 教师端预构建 dist + 零依赖 `bin/serve.mjs`（`teacher-desk-web` bin） | 否（内部构建/验收产物） |
| `teacher-desk-parent-2.0.1.tgz` | 家长端预构建 dist + 零依赖 `bin/serve.mjs`（`teacher-desk-parent` bin） | 否（内部构建/验收产物） |
| `teacher-desk-2.0.1-acceptance.zip` | 含 3 个包文件、`verify.py`、`manifest.json`、内部 `SHA256SUMS.txt`、README 与 `docs/` 的自包含验收包 | 否（内部交接与验收用） |
| `SHA256SUMS.txt`、`manifest.json`、`README.md` | 本地顶层校验清单（覆盖 5 个内部文件）与元数据 | `SHA256SUMS.txt` 与 `manifest.json` 不公开；Release 上的公共 `SHA256SUMS.txt` 只覆盖便携 zip 与 `acceptance-report.json` |

> GitHub Release 公开页面固定只有 **3 个平铺附件**：便携 zip、公共 `SHA256SUMS.txt`、`acceptance-report.json`（内部 `build` 的 wheel/npm 7 步黑盒验收报告）。`release.yml` 会把不在白名单内的旧附件自动清理，保证重跑幂等收敛。

独立前端 `.tgz` 用法（自动托管 SPA 并代理 `/api` 与 `/health`）：

```bash
node node_modules/@teacher-desk/web/bin/serve.mjs --port 3000 --api-target http://127.0.0.1:8001
# 或环境变量：PORT=5174 API_TARGET=http://127.0.0.1:8001 node node_modules/@teacher-desk/parent/bin/serve.mjs
```

黑盒验收：

```bash
# 内部 wheel/npm 7 步验收（仅用 Python 标准库 + 外部 node/npm 子进程，可在无源码目录执行）
python tools/verify_package.py --report release-dist/acceptance-report.json
# 自动定位 release-dist 下唯一验收 zip；也可显式指定 --zip release-dist/teacher-desk-2.0.1-acceptance.zip
# 首次排错可加 --keep-work-dir；成功默认自动清理临时 venv、SQLite 与子进程

# Windows 绿色 zip 6 步验收（仅 Windows 可跑，只用 Python 标准库，不需要本机预装到 PATH 的 Python/Node 参与运行）
python tools/verify_portable.py --report release-dist/portable-acceptance-report.json
# 自动定位 release-dist 下唯一 *-win-x64-portable.zip；可选 --zip / --work-dir / --keep-work-dir
# 注意：若先跑 build_release.py 再跑 build_portable.py，后者会再次清空 release-dist/，
# 因此本地同时跑两类验收时推荐顺序为：build_portable.py → verify_package.py → verify_portable.py
```

详见[软件包与验收](./docs/delivery/packages-and-acceptance.md)。

## 版本、CHANGELOG 与手动发布（SemVer）

- 版本号遵循 **SemVer**：当前 `2.0.1` 在 `pyproject.toml`、`app/__init__.py`（`__version__`）、根及全部 5 个 workspace `package.json`、`package-lock.json` 中严格一致，并由 `scripts/sync_or_check_version.py` 校验。
- `CHANGELOG.md` 遵循英文 Keep a Changelog：`[Unreleased]` 置顶且发布时为空，历史版本严格倒序，链接引用块固定在文件末尾。发布前将变更整理进新版本 section，运行 `python scripts/sync_or_check_version.py --check --tag vX.Y.Z` 自检。
- CI 配置见[CI/CD 文档](./docs/delivery/ci-cd.md)：`push` 到 `main` / PR 触发 `CI`；推送 `v*` tag 或手动触发 `Release`（输入 tag）后，`build`（Linux 测试、内部打包与 wheel 黑盒验收）→ `portable`（Windows 绿色 zip 构建与黑盒验收）→ `publish`（以最小 `contents: write` 权限幂等发布仅含便携 zip、公共 `SHA256SUMS.txt`、验收报告 3 个附件的 GitHub Release，并附中文使用说明）。
- **手动发布命令（本项目维护流程默认不自动执行任何 git 写操作）**：

```bash
git add <本次发布涉及的具体文件...>   # 精确列出文件，严禁混入 .env 或未审查改动
git commit -m "release: v2.0.1"
git tag -a v2.0.1 -m "Release v2.0.1"
git push origin main
git push origin v2.0.1
```

## 隐私与 `.env` 安全

- `.env` 含 `SECRET_KEY`、`DATABASE_URL` 等敏感信息，已被 `.gitignore` 忽略，**绝不提交或打入任何软件包**；`.env.example` 仅含占位模板。后端与打包脚本不会读取或打包你的真实 `.env`。
- 种子成绩文件 `七下期末.xlsx` 含真实学生信息，不入库也不进 wheel/tgz/zip；缺失时自动跳过学生与成绩种子（可用 `--no-xlsx` 强制跳过或 `--xlsx PATH` 指定本地副本）。
- cpolar 二进制（`tools/cpolar/`）不随仓库分发；`PUBLIC_ACCESS=true` 仅用于临时公网测试，正式公网请使用 HTTPS 反向代理，并先修改全部默认密码。

## 文档地图

- **[文档总索引与“我要改什么”定位矩阵](docs/README.md)**（AI 阅读顺序 + 覆盖全部 20 领域的场景定位表）
- 架构与设计：[架构总览](docs/architecture/overview.md) · [后端模块](docs/architecture/backend-modules.md) · [前端架构](docs/architecture/frontend-architecture.md) · [数据与权限](docs/architecture/data-and-permissions.md) · [目录约定](docs/architecture/directory-conventions.md) · [国际化](docs/architecture/i18n.md) · [测试体系](docs/architecture/testing.md)
- 架构决策记录（ADR）：[ADR 0001 Monorepo/React/Tailwind](docs/architecture/adr/0001-domain-monorepo-react-tailwind.md) · [ADR 0002 软件包验收](docs/architecture/adr/0002-software-package-acceptance.md) · [ADR 0003 i18n 与版本化交付](docs/architecture/adr/0003-i18n-and-versioned-delivery.md)
- 交付与运维：[开发指南](docs/delivery/development.md) · [配置与部署](docs/delivery/configuration-and-deployment.md) · [软件包与验收](docs/delivery/packages-and-acceptance.md) · [CI/CD](docs/delivery/ci-cd.md) · [版本与发布](docs/delivery/versioning-and-releases.md)
- 领域文档：`docs/features/<domain>/README.md`（20 个后端领域各 10 节，另含 [parent_portal](docs/features/parent_portal/README.md) 与 [parent](docs/features/parent/README.md)），完整入口见 `docs/README.md`。
