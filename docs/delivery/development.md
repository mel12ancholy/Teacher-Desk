# Teacher Desk 2.0 开发环境与本地开发指南

本文面向 **Teacher Desk（班主任工作台，2.0.0）** 的开发者，说明如何在 Monorepo 源码树中安装依赖、启动开发环境、运行质量门禁并排查常见开发问题。

相关文档：

- 配置、环境变量与生产部署（含局域网、cpolar、Nginx 与 FAQ）：[configuration-and-deployment.md](configuration-and-deployment.md)
- 软件包产物、构建脚本与黑盒验收：[packages-and-acceptance.md](packages-and-acceptance.md)
- GitHub Actions CI/CD 与本地复现：[ci-cd.md](ci-cd.md)
- 版本同步、CHANGELOG 与发布流程：[versioning-and-releases.md](versioning-and-releases.md)
- 项目总入口与快速开始：[项目 README](../../README.md)、[CHANGELOG](../../CHANGELOG.md)、[文档总索引](../README.md)
- 架构背景：[架构总览](../architecture/overview.md)、[后端模块](../architecture/backend-modules.md)、[前端架构](../architecture/frontend-architecture.md)、[目录约定](../architecture/directory-conventions.md)、[测试策略](../architecture/testing.md)、[国际化](../architecture/i18n.md)
- 关键架构决策：[ADR 0001：领域 Monorepo 与 React + Tailwind](../architecture/adr/0001-domain-monorepo-react-tailwind.md)、[ADR 0002：软件包验收](../architecture/adr/0002-software-package-acceptance.md)、[ADR 0003：i18n 与版本化交付](../architecture/adr/0003-i18n-and-versioned-delivery.md)

---

## 一、2.0 技术栈与环境要求

2.0 将前端从 Vue 3 + Element Plus 全面重构为 **React 19 + TypeScript strict + Vite 6 + Tailwind CSS v4**，仓库改为 **npm workspaces Monorepo**；后端保持 FastAPI，模块按领域拆分到 `app/modules/<domain>/`，公共基础设施放在 `app/core/`。原有 `/api/*` 路由、状态码、响应字段和数据库表结构与旧版保持兼容。

| 软件 | 版本要求 | 说明 |
|---|---|---|
| Python | **>= 3.10**（开发验证于 3.11） | 后端运行时与打包/验收脚本；`pyproject.toml` 声明 `requires-python = ">=3.10"`。Python 3.10 下 TOML 解析由 dev extra 的 `tomli` 自动补齐 |
| Node.js | **>= 20.19，推荐 Node 22 LTS** | Vite 6 工具链要求；staging 发布的 npm 包也声明 `engines.node: ">=20.19"`。Node 18 及更早版本不再支持 |
| npm | **10+**（随 Node 22 安装） | 使用 npm workspaces 特性；全仓库只保留根目录一个 `package-lock.json` |
| PostgreSQL | 14+（**可选**） | 仅生产或多人并发场景建议；本地开发默认使用 SQLite（免安装、零外部服务） |
| 数据库驱动与构建工具 | 随 pip 安装 | PostgreSQL 使用 `psycopg2-binary`；打包 wheel 使用 `build` + `setuptools` + `wheel` |

在 Git Bash / WSL / macOS / Linux 或 Windows PowerShell / cmd 中均可开发。Windows 上若 PowerShell 报 `npm.ps1` 执行策略错误，见本文第十章与 [配置与部署 FAQ](configuration-and-deployment.md)。

---

## 二、获取代码与仓库布局

```bash
git clone <仓库地址>
cd DD-CLASS-main
```

> 如果你拿到的是不带 `.git` 的源码压缩包，直接进入解压目录即可；只有涉及 git 历史/打 tag 的操作才需要完整 git 仓库（打包脚本只读 `git rev-parse HEAD`，非 git 目录下会回退为 `unknown`）。

核心目录地图（开发最常接触的部分）：

| 路径 | 内容 |
|---|---|
| `app/main.py` | FastAPI 应用工厂 `create_app`、CORS 与中间件装配、内嵌双 SPA 挂载 |
| `app/cli.py` / `app/bootstrap.py` / `run.py` | CLI 入口 `teacher-desk`、`.env` 自动生成、数据库初始化/Alembic 迁移与种子、源码一键启动入口 |
| `app/core/` | 配置 `config.py`、数据库 `database.py`、安全 `security.py`、权限 `permissions.py`、限流 `ratelimit.py`、SPA 托管 `spa.py` |
| `app/modules/<domain>/` | 20 个后端领域模块（`auth`、`users`、`classes`、`students`、`scores`、`parent` 等），每个领域的主要路由在各自的 `router.py` |
| `app/alembic/` | 随 wheel 内嵌分发的 Alembic 迁移脚本（`env.py`、`script.py.mako`、`versions/`） |
| `apps/web/` | 教师端 React 19 应用（包名 `@teacher-desk/web`，22 个注册 URL，开发默认端口 3000） |
| `apps/parent/` | 家长端 React 19 应用（包名 `@teacher-desk/parent`，5 个路由 URL，开发默认端口 5174；单端口内嵌挂载在 `/parent/`） |
| `packages/shared/` | `@teacher-desk/shared`：Axios HTTP 客户端（拦截器解包 `response.data`）与 Excel 导入导出 |
| `packages/ui/` | `@teacher-desk/ui`：Tailwind CSS v4 + 最少 Radix 的共享组件库与反馈/图表封装 |
| `packages/i18n/` | `@teacher-desk/i18n`：i18next + ICU 初始化、Intl 格式化、`locales` 多语言 JSON（`zh-CN` / `en-US` / `en-XA`） |
| `scripts/` | `dev.py` 三进程编排、i18n 提取/检查/伪语言脚本、文档链接与版本门禁脚本 |
| `tools/` | `build_release.py` 内部打包、`verify_package.py` wheel/npm 独立黑盒验收、`build_portable.py` Windows 绿色免安装 zip 构建、`verify_portable.py` 便携 zip 独立黑盒验收、`smoke_full_api.py` 运行态 API 冒烟 |
| `tests/` | pytest 后端/打包/文档/工作流测试；Vitest 共享测试环境初始化脚本 `setup.tsx` 放在 `tests` 下的 `frontend` 子目录中（由 `vitest.config.ts` 的 `setupFiles` 配置引用） |
| `docs/` | 架构、20+1 个领域功能文档（如 `docs/features/auth/README.md`）与本交付文档 |

---

## 三、后端虚拟环境与 Python 依赖

### 3.1 创建虚拟环境并安装开发依赖（推荐）

所有命令默认在**仓库根目录**执行。后端**必须使用虚拟环境里的解释器**运行（系统全局 Python 往往没有安装 FastAPI 等依赖）。

```bash
# 1. 创建虚拟环境（只需一次）
python -m venv .venv

# 2. 激活虚拟环境（按你的终端选一种）
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# Windows cmd:
.venv\Scripts\activate.bat
# Linux / macOS / Git Bash:
source .venv/bin/activate

# 3. 安装后端依赖 + 开发额外依赖（editable 模式）
python -m pip install -e ".[dev]"
```

安装较慢时使用清华镜像：

```bash
python -m pip install -e ".[dev]" -i https://pypi.tuna.tsinghua.edu.cn/simple
```

不想激活虚拟环境时，可以直接用 `.venv\Scripts\python.exe`（Windows）或 `.venv/bin/python`（Linux/macOS）调用，例如 `.venv\Scripts\python.exe -m pip install -e ".[dev]"`。但要注意：**直接运行 `npm run dev` 或 `npm run dev:api` 时内部调用的是 `python`**，所以跑这两个命令前建议先激活 `.venv`（见第五章）。

### 3.2 与 `requirements.txt` 的兼容关系

`requirements.txt` 保留原锁定行以兼容老脚本/老习惯，内容与 `pyproject.toml` 的运行依赖一致，外加 `pytest==9.1.1`：

```bash
python -m pip install -r requirements.txt
# 镜像加速：
python -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
```

两种方式的区别：

- `python -m pip install -e ".[dev]"`（**推荐**）：按 `pyproject.toml` 安装项目为 editable 包（注册 `teacher-desk` 命令行入口指向 `app.cli:main`），并安装 **dev extras**。
- `pip install -r requirements.txt`：只装运行依赖 + `pytest==9.1.1`，**不包含** dev extras 中的 `pytest-cov`（跑 `--cov` 覆盖率必需）、`build`（`python -m build` 打 wheel 必需）、`setuptools` 与 `wheel`（`python -m build --wheel --no-isolation` 主环境构建依赖必需，干净 CI runner 不会预装 `wheel`）、`PyYAML`（解析 GitHub Actions workflow 的测试必需）以及 Python 3.10 下的 `tomli`。因此用 `requirements.txt` 装完后若要跑完整门禁或打包，仍需补装 `pip install -e ".[dev]"`。

### 3.3 固定依赖版本表与锁定原因

`pyproject.toml` 与 `requirements.txt` 中的运行依赖均精确锁定，**不要随手升级**以下关键版本：

| 依赖 | 锁定版本 | 作用与锁定原因 |
|---|---|---|
| `fastapi` | `0.109.0` | Web 框架；自带 starlette 0.35 系列，与 `TestClient` 和 `httpx` 0.26.0 配套 |
| `uvicorn` | `0.27.0` | ASGI 服务器（开发热重载与单端口生产运行） |
| `sqlalchemy` | `2.0.25` | ORM 与 Core；26 张表模型注册在 `app/models/` 下，由 `app/models/__init__.py` 聚合导入 |
| `psycopg2-binary` | `2.9.9` | PostgreSQL 驱动 |
| `pydantic` / `pydantic-settings` | `2.5.3` / `2.1.0` | 数据校验与 `Settings` 配置类（env > dotenv > 默认值） |
| `python-jose[cryptography]` | `3.3.0` | JWT 签发与校验（默认 `HS256`） |
| `passlib[bcrypt]` | `1.7.4` | 密码哈希上下文（`CryptContext(schemes=["bcrypt"])`） |
| **`bcrypt`** | **`4.0.1`** | **必须与 `passlib==1.7.4` 兼容锁定**：新版 bcrypt 移除/改变 passlib 依赖的内部属性（如 `__about__` 版本探测及后端检测行为），会导致 passlib 报警告或抛错、登录/密码哈希返回 HTTP 500。若报错执行 `python -m pip install bcrypt==4.0.1` 恢复 |
| `python-multipart` | `0.0.6` | 登录接口 `application/x-www-form-urlencoded` / 表单解析 |
| `openpyxl` | `3.1.5` | 后端 Excel 读取与种子 `七下期末.xlsx` 解析（前端 Excel 用 `xlsx` 包） |
| **`httpx`** | **`0.26.0`** | **httpx 0.28 移除了 `app=` 参数**，而 FastAPI 0.109 对应的 starlette 0.35 `TestClient` 仍依赖该调用方式，升级 httpx 会导致全部 `TestClient` 测试与接口测试失败 |
| `alembic` | `1.20.1` | 数据库结构版本迁移（启动初始化时执行 `upgrade head` / `stamp head`） |

dev extras（仅 `".[dev]"` 安装）：

| dev 依赖 | 版本约束 | 用途 |
|---|---|---|
| `pytest` | `==9.1.1` | 后端测试框架（与锁定要求一致） |
| `pytest-cov` | `>=5,<7` | pytest 覆盖率插件（`--cov=app`） |
| `build` | `>=1.2,<2` | PEP 517 构建前端内嵌后的 Python wheel（打包脚本以 `python -m build --wheel --no-isolation` 调用） |
| `PyYAML` | `>=6,<7` | `tests/test_workflows.py` 用 `yaml.load(text, Loader=yaml.BaseLoader)` 校验 workflow 结构 |
| `tomli` | `>=2; python_version < '3.11'` | Python 3.10 下为 `sync_or_check_version.py` 与 `build_release.py` 提供 `tomllib` 回退 |

---

## 四、前端依赖（根目录 npm workspaces）

### 4.1 在仓库根目录一次安装

前端共有 **5 个 workspace**，全部声明在根 `package.json` 的 `workspaces: ["apps/*", "packages/*"]` 中，共用根目录唯一的 `package-lock.json`：

| 目录 | npm 包名 | 说明 |
|---|---|---|
| `apps/web` | `@teacher-desk/web` | 教师端应用（`private: true`） |
| `apps/parent` | `@teacher-desk/parent` | 家长端应用（`private: true`） |
| `packages/shared` | `@teacher-desk/shared` | 共享 HTTP / Excel 库（源码直接以 `src/index.ts` 为入口） |
| `packages/ui` | `@teacher-desk/ui` | 共享 UI 组件库（源码直接以 `src/index.ts` 为入口） |
| `packages/i18n` | `@teacher-desk/i18n` | 国际化资源与工具（源码直接以 `src/index.ts` 为入口） |

在**仓库根目录**执行：

```bash
# 首次安装或修改了依赖声明后：更新 node_modules 与 package-lock.json
npm install

# 日常干净安装 / CI 场景：严格按 package-lock.json 重建 node_modules（不修改 lock）
npm ci

# 国内网络缓慢时使用 npmmirror 镜像（仅本次命令生效，不改全局配置）
npm install --registry=https://registry.npmmirror.com
npm ci --registry=https://registry.npmmirror.com
```

硬性纪律：

1. **不要进入 `apps/web`、`apps/parent` 或 `packages/*` 单独运行 `npm install`**。这会在子目录生成独立的 `node_modules` 和独立的 `package-lock.json`，破坏 Monorepo 单一依赖树与单一 lock 契约（仓库测试 `tests/test_packaging_manifest.py` 会断言各 workspace 目录下不存在 `package-lock.json`）。如果误生成了子目录 lock，删除该子目录 `package-lock.json` 与嵌套 `node_modules` 后回到根目录重新 `npm install`。
2. 源码中各 workspace 互相依赖写作 `"@teacher-desk/ui": "*"` 这种 `"*"` 范围（由 npm workspaces 自动本地链接），**不要**改成 `"workspace:*"` 协议（仓库测试明确禁止 `workspace:` 依赖声明；发布用 `.tgz` 则由打包脚本生成不含任何内部依赖的 staging `package.json`）。
3. `node_modules` 已在 `.gitignore` 忽略，绝不提交。

---

## 五、启动开发环境

### 5.1 方式一：一键启动三进程（推荐）`npm run dev`

前置条件：根目录已执行 `npm install`/`npm ci`，并且已在当前终端**激活 `.venv`**（原因见下）。

```bash
npm run dev
# PowerShell 若 npm.ps1 被执行策略拦截：
npm.cmd run dev
```

根 `package.json` 中 `"dev": "python scripts/dev.py"`。`scripts/dev.py` 的实际行为如下（均以源码 `build_commands` / `main` / `_terminate_all` 为准）：

1. **拉起的 3 个子进程**（`cwd` 固定为脚本推导出的仓库根 `REPO_ROOT`，stdout/stderr 直接继承当前终端，不经过管道转发）：
   - 后端：`[sys.executable, "run.py", "--reload"]`
     - `sys.executable` 是运行 `scripts/dev.py` 的那个 `python` 解释器路径。根脚本写的是 `python scripts/dev.py`，因此它会从当前 PATH 解析 `python`——**先激活 `.venv` 才能保证后端用 `.venv` 解释器**；未激活时可能拿到系统 Python 并报 `ModuleNotFoundError: No module named 'fastapi'`。
   - 教师端 Vite：`["npm.cmd"（Windows）或 "npm", "-w", "@teacher-desk/web", "run", "dev"]`（默认 `0.0.0.0:3000`）
   - 家长端 Vite：同上，`-w @teacher-desk/parent run dev`（默认 `0.0.0.0:5174`）
2. **进程组隔离**：
   - Windows：每个子进程带 `creationflags=subprocess.CREATE_NEW_PROCESS_GROUP` 启动，脱离控制台 Ctrl+C 直接广播组。
   - POSIX：每个子进程 `start_new_session=True`（独立 session / 进程组）。
3. **监控循环**：父进程每 **0.3 秒**轮询一次 3 个子进程的 `poll()`。
   - **任意一个子进程退出（不管退出码是 0 还是非 0）**：立即抛出内部 `_ChildExited(rc)` 进入 `finally` 清理其余进程树，脚本最终以**先退出那个子进程的退出码 `rc`** 退出（例如后端因端口被占崩溃退出，两个 Vite 也会被一并关掉，不会留下半套环境空跑）。
   - **用户按 Ctrl+C**（`KeyboardInterrupt`）：进入 `finally` 清理全部子进程，脚本最终返回退出码 **130**。
4. **子进程树清理 `_terminate_all`**：
   - Windows：对每个子进程执行 `taskkill /PID <pid> /T /F`（`/T` 连整棵子孙进程树一起结束，确保 uvicorn reloader 子进程、Vite/esbuild 子进程不残留）。
   - POSIX：先向各进程组发送 `SIGTERM`，共享 **5 秒**总期限等待退出；超时未退出的发送 `SIGKILL`（并兜底 `proc.kill()`），随后最多再等 5 秒 `wait`。

开发态请求链路（3 个端口各自分工）：

```text
浏览器
  ├─ http://localhost:3000  ──► 教师端 Vite dev server（apps/web）
  │                              └─ /api/* 代理 ─► http://127.0.0.1:8001（FastAPI）
  ├─ http://localhost:5174  ──► 家长端 Vite dev server（apps/parent）
  │                              └─ /api/* 代理 ─► http://127.0.0.1:8001（FastAPI）
  └─ 直接访问 http://127.0.0.1:8001/docs（Swagger）或 /health（健康检查 JSON）

FastAPI (8001) ──► SQLite（默认根目录 ddclass.db）或 .env DATABASE_URL 指定的 PostgreSQL
```

Vite 代理配置（`apps/web/vite.config.ts` 与 `apps/parent/vite.config.ts`）对 `/api` 开启 `changeOrigin: true` 与 `xfwd: true`（转发真实客户端 `X-Forwarded-For`，后端登录/家长端限流依赖它识别客户端 IP）。

### 5.2 方式二：分开启动三个服务与根目录 `.bat`

当你只想重启其中一个进程、调试不同端口或观察单独日志时，开 3 个终端分别启动：

| 终端 | 命令（仓库根目录执行） | 说明 |
|---|---|---|
| 终端 1：后端 | `python run.py --reload`（或 `npm run dev:api`） | 首次自动准备 `.env`、建表/迁移与种子；加 `--reload` 监视 `.py` 热重载。不带 `--reload` 的 `python run.py` 为普通启动 |
| 终端 2：教师端 | `npm run dev:web` | 等价于 `npm run dev --workspace=@teacher-desk/web`，Vite 默认监听 3000 |
| 终端 3：家长端 | `npm run dev:parent` | 等价于 `npm run dev --workspace=@teacher-desk/parent`，Vite 默认监听 5174 |

Windows 也可以直接双击（或在 cmd 运行）根目录的三个 bat 脚本（都会先 `cd /d "%~dp0"` 切到仓库根，并在命令结束后 `pause` 方便查看报错）：

| 脚本 | 内部执行 | 用途 |
|---|---|---|
| `start-backend.bat` | `python run.py`（**不带** `--reload`） | 启动后端单进程；首次自动生成配置与数据库。注意它使用 PATH 中的 `python`，双击前若系统 Python 未装依赖，请先在已激活 `.venv` 的终端中运行它，或直接运行 `python run.py` |
| `start-web.bat` | `npm run dev:web` | 启动教师端 Vite（3000） |
| `start-parent.bat` | `npm run dev:parent` | 启动家长端 Vite（5174） |

> 旧版位于已删除的独立前端子目录中的启动 bat 与 `cd` 进子目录执行 npm 命令的方式均已废弃；`apps/web` 与 `apps/parent` 内保留的辅助 bat 只是切到各自目录跑局部 `npm run dev` 的便利包装，团队统一推荐上面的**根目录 npm scripts 或三个根 bat**。

### 5.3 开发模式访问入口

| 入口 | 开发态地址 | 凭证 / 说明 |
|---|---|---|
| 教师端 | `http://localhost:3000`（局域网用 `http://<SERVER_IP>:3000`） | 种子账号 `admin / admin123`（管理员）、`teacher1 / 123456`（班主任），首次登录后立即改密 |
| 家长端 | `http://localhost:5174` | 在教师端「学生管理」为学生生成的 **8 位家长码**免登录查询。注意开发 Vite 模式根路径就是家长端本身（`/`、`/login`、`/home`），**不带 `/parent/` 前缀** |
| Swagger API 文档 | `http://127.0.0.1:8001/docs` | FastAPI 自动生成；`version` 取自 `app.__version__`（当前 `2.0.0`） |
| 健康检查 | `http://127.0.0.1:8001/health` | 返回 `{"status": "healthy"}` |
| 后端根路径 `GET /` | `http://127.0.0.1:8001/` | **源码树未放内嵌产物时返回 JSON** `{"message": "班级管理系统 API", "status": "running"}`，不是教师端页面（见下方说明） |

> **为什么 `python run.py` 有时打开 `/` 是 JSON、`/parent/` 是 404？**
> 后端是否托管 SPA 取决于 `app/static/` 下是否存在构建好的 `web/index.html` 与 `parent/index.html`（或 `TEACHER_DESK_STATIC_DIR` 指向的目录，详见 [配置与部署](configuration-and-deployment.md)）：
> - 干净源码 checkout 默认**没有** `app/static/`，所以 `python run.py` 只提供 API、`/docs`、`/health`，页面请访问 3000 / 5174 的 Vite。
> - 普通 `npm run build` 只生成 `apps/web/dist` 和 `apps/parent/dist`，**不会**自动复制到 `app/static/`；而 `tools/build_release.py` 打完 wheel 后会在 `finally` 中清理它创建的 `app/static/web` 与 `app/static/parent`。
> - 想在源码树体验单端口托管页面：把 root base 构建的 `apps/web/dist` 复制为 `app/static/web`，再将以 `/parent/` base 构建的家长端产物复制为 `app/static/parent`，然后运行 `python run.py`（不加 `--reload` 或加均可）。日常生产单端口部署推荐直接安装 wheel 运行 `teacher-desk`，见 [配置与部署](configuration-and-deployment.md) 与 [软件包与验收](packages-and-acceptance.md)。

---

## 六、根 `package.json` scripts 全表

根 `package.json` 定义的全部 14 个 scripts 如下（在仓库根目录执行）：

| script | 实际执行命令 | 作用与注意事项 |
|---|---|---|
| `dev` | `python scripts/dev.py` | 同时拉起后端 `run.py --reload`、web Vite(3000)、parent Vite(5174)；任一子进程退出或 Ctrl+C 清理整棵子进程树（返回码见 5.1） |
| `dev:api` | `python run.py --reload` | 单独启动带热重载的后端（仅后端 API + 若存在的内嵌 SPA） |
| `dev:web` | `npm run dev --workspace=@teacher-desk/web` | 单独启动教师端 Vite dev server（3000） |
| `dev:parent` | `npm run dev --workspace=@teacher-desk/parent` | 单独启动家长端 Vite dev server（5174） |
| `build` | `npm run build --workspace=@teacher-desk/web --workspace=@teacher-desk/parent` | 构建两个前端生产产物到 `apps/web/dist` 与 `apps/parent/dist`（默认 base `/`；会受合并后的 `VITE_APP_BASE` 影响，见第七章） |
| `typecheck` | `tsc -p tsconfig.json --noEmit` | 全仓 TypeScript 严格类型检查（覆盖 apps、packages、vite/vitest 配置、tests/frontend 与 scripts TS 文件） |
| `test` | `vitest run` | 运行全部 Vitest 单元/组件/集成测试（jsdom 环境，生成 `junit-frontend.xml`） |
| `test:coverage` | `vitest run --coverage && node scripts/check_coverage_thresholds.mjs` | 运行 Vitest 统计 v8 覆盖率并输出 `coverage/`（text/json/json-summary/html），先校验共享包 per-file glob 阈值，再按目录汇总校验四组聚合阈值（含 `apps/web` 95/95/90/80、`apps/parent` 95/95/90/70） |
| `i18n:extract` | `node scripts/i18n_extract.mjs` | AST 扫描 `t(...)` 提取缺失 key 骨架到 `zh-CN` 与 `en-US` JSON（默认扫描 `apps/web/src`、`apps/parent/src`、`packages/ui/src`；支持 `--scope <目录>`、`--dry-run`）。**只是骨架**，运行后必须人工填真实翻译再跑 `i18n:check` |
| `i18n:check` | `node scripts/i18n_check.mjs` | i18n 源码静态门禁：检查 JSX/属性/反馈中的硬编码中文与 `t(...) +` 拼接；无 `--scope` 时额外检查 `en-US` 资源无未翻译汉字（白名单除外）与值等于 key 的占位（三语言键覆盖与 ICU 参数一致性由 `packages/i18n/src/i18n.test.ts` 在 `npm run test:coverage` 中校验）。发现违规退出码为 1（无 `--scope` 时默认扫描 `apps/web/src`、`apps/parent/src`、`packages/ui/src`、`packages/shared/src`） |
| `i18n:pseudo` | `node scripts/build_pseudolocale.mjs` | 由 `en-US` 各命名空间 ICU 消息生成伪语言 `en-XA` JSON 到 `packages/i18n/src/locales/en-XA/`（只加装饰性重音字母与 `⟦ ⟧` 边界，保留 ICU 参数、复数分支键和标签名）。支持 `--locales-dir` |
| `check:docs` | `python scripts/check_doc_links.py --check-backticks` | 检查 `docs/` 下文档（排除 `docs/architecture/specs/`、`docs/architecture/plans/` 历史快照）与根 `README.md` 的 Markdown 相对链接存在性、反引号仓库路径存在性（因带 `--check-backticks`）、21 个功能 README 的 10 个固定章节关键词与顺序、`docs/README.md` 定位矩阵及对 20 个后端域的覆盖。若只想查相对链接与结构、不查反引号路径，可直接运行 `python scripts/check_doc_links.py` |
| `check:versions` | `python scripts/sync_or_check_version.py --check` | 校验全部 manifest、`app.__version__`、lockfile 版本一致且为 SemVer、CHANGELOG 结构合规（详见 [版本与发布](versioning-and-releases.md)） |
| `build:package` | `python tools/build_release.py` | 一键构建 wheel、2 个独立前端 `.tgz` 与验收 zip 到 `release-dist/`（详细步骤与清理保证见 [软件包与验收](packages-and-acceptance.md)） |

补充：各 workspace 自身也有局部 scripts，可通过 `--workspace` 单独调用：

- `apps/web` 与 `apps/parent`：`dev`（`vite`）、`build`（`vite build`）、`preview`（`vite preview`）、`typecheck`（`tsc --noEmit`）。
- `packages/shared`、`packages/ui`、`packages/i18n`：`build` 与 `typecheck` 均为 `tsc --noEmit`（共享包源码直接被 Vite 编译消费，不产出独立 `dist`）。

```bash
# 示例：只跑某一个 app 的局部 typecheck
npm run typecheck --workspace=@teacher-desk/web
npm run preview --workspace=@teacher-desk/parent
```

---

## 七、开发时 `.env`、Vite 环境加载与热重载注意

### 7.1 后端 `.env` 的生成与优先级

- 源码方式 `python run.py` 默认 `data_dir` 为**仓库根目录**（`run.py` 向 `app.cli.main` 传了 `default_data_dir`），因此根目录没有 `.env` 时会自动生成 `<仓库根>/.env`，默认 SQLite 为 `sqlite:///<仓库根>/ddclass.db`（posix 绝对路径），并写入 64 位十六进制随机 `SECRET_KEY`（`secrets.token_hex(32)`）、`BACKEND_PORT=8001`、`FRONTEND_PORT=3000`、`PARENT_PORT=5174`、`PUBLIC_ACCESS=false` 等；已存在且非空的 `.env` **绝不覆盖**。
- 若手动复制模板 `copy .env.example .env`：模板中的 `SECRET_KEY=change-me-to-a-long-random-string` 属于**已知弱密钥**，后端导入配置时会拒绝启动！必须先用 `python -c "import secrets; print(secrets.token_hex(32))"` 生成随机密钥填入。自动生成的 `.env` 默认写 `SERVER_IP=127.0.0.1`，局域网给其他机器访问时把它改为本机局域网 IPv4 后重启后端。
- **配置优先级**：进程环境变量（`os.environ`） > dotenv（`.env`） > `Settings` 字段默认值。`Settings()` 每次实例化都重新解析 dotenv 文件路径：`TEACHER_DESK_ENV_FILE` > `TEACHER_DESK_DATA_DIR/.env` > `<当前工作目录 cwd>/.env`。
- `.env` 与 `.env.*` 已被 `.gitignore` 忽略（仅 `.env.example` 例外放行），不要提交真实密钥或数据库密码。

### 7.2 前端 Vite 如何读取根目录 `.env`（2.0 当前行为）

`apps/web/vite.config.ts` 与 `apps/parent/vite.config.ts` 均为 `defineConfig(({ mode }) => ...)`，按如下规则构造配置环境：

```ts
const rootEnvDir = fileURLToPath(new URL('../..', import.meta.url)) // 仓库根目录
const env = { ...loadEnv(mode, rootEnvDir, ''), ...process.env }
```

含义：

1. `loadEnv(mode, rootEnvDir, '')` 从**仓库根目录**读取 Vite 标准 dotenv 文件（`.env`、`.env.local`、`.env.<mode>`、`.env.<mode>.local`，第三个参数 `''` 表示不限 `VITE_` 前缀、所有键都加载）。
2. 随后用 `...process.env` 展开覆盖，因此**优先级为：shell/父进程显式环境变量 > 根目录 dotenv > 配置内默认值**。`scripts/dev.py` 或 `tools/build_release.py` 通过子进程环境传入的覆盖也走 `process.env`，优先级高于根 `.env`。
3. 两个前端 config 各自识别的键（写入根 `.env` 或 shell 环境变量均可）：

| 键 | 教师端 `apps/web` 是否读取 | 家长端 `apps/parent` 是否读取 | 默认值 / 作用 |
|---|---|---|---|
| `VITE_APP_BASE` | 是 | 是 | 默认 `/`；决定 Vite `base` 与 `import.meta.env.BASE_URL`（路由 `BrowserRouter basename` 与资源前缀） |
| `BACKEND_TARGET` | 是 | 是 | 默认 `http://127.0.0.1:${BACKEND_PORT \|\| '8001'}`；`/api` 代理目标 origin |
| `BACKEND_PORT` | 是（拼默认 target） | 是（拼默认 target） | 默认 `8001`；当 `BACKEND_TARGET` 未设时参与拼后端代理地址；后端本身也读取它作为监听端口 |
| `FRONTEND_HOST` / `FRONTEND_PORT` | 是 | 否（家长端不读这两个） | 教师端 Vite 监听地址/端口，默认 `0.0.0.0` / `3000`（`Number(FRONTEND_PORT) \|\| 3000`） |
| `PARENT_HOST` / `PARENT_PORT` | 否 | 是 | 家长端 Vite 监听地址/端口，默认 `0.0.0.0` / `5174`（`Number(PARENT_PORT) \|\| 5174`） |

注意事项：

- **`VITE_APP_BASE` 是两个 config 共用的同一个键**。平时开发保持根 `.env` 中 `VITE_APP_BASE` 为 `/`（或不写）；若要单独给家长端 `/parent/` base 构建而不影响教师端，用 shell 环境变量临时覆盖后只构建家长端（见下方命令），用完清除：
  ```powershell
  # PowerShell：只对这一条家长端构建命令临时设置 base=/parent/
  $env:VITE_APP_BASE='/parent/'
  npm run build --workspace=@teacher-desk/parent
  Remove-Item Env:VITE_APP_BASE
  # 注意：上面产物在 apps/parent/dist，若不想让它留作日常 dist，可再跑一次 npm run build 恢复两端默认 /
  ```
  ```bash
  # bash / Git Bash：仅本条命令生效
  VITE_APP_BASE=/parent/ npm run build --workspace=@teacher-desk/parent
  ```
- **伪语言 `en-XA` 与 `VITE_ENABLE_PSEUDO_LOCALE`**：`packages/i18n/src/i18n.ts` 通过 `import.meta.env` 判断是否打包 `en-XA` 资源。规则是：`import.meta.env.DEV`（开发模式）或 `MODE === 'test'`（Vitest）下**默认包含** `en-XA`；普通生产构建默认不包含，需设置**进程环境变量** `VITE_ENABLE_PSEUDO_LOCALE=true` 再执行 `npm run build`（因为 `import.meta.env` 读取的是 Vite 内置 `VITE_` 前缀环境变量解析，不是上面那个局部 `env` 变量；shell 进程 `VITE_*` 会被 Vite 放入 `import.meta.env`）。URL 参数 `?lang=en-XA` 或界面语言切换器都能触发切换到 `en-XA`（未打包伪语言资源的生产包会回退 `en-US` 文案）。切换语言写入 `localStorage` 的 `app_locale` 键，URL `?lang=` 优先级最高。
- Vite 的 `import.meta.env`（前端代码内运行时读取的变量）只暴露 `VITE_` 前缀键；后端密钥、数据库地址等绝不要加 `VITE_` 前缀放进前端环境，否则会编译进公开 JS bundle。

### 7.3 热重载边界（改了什么需要重启什么）

- **后端 `python run.py` 默认不带 `--reload`**：改任何 `.py` 后必须手动重启进程。
- **开发 `--reload`（含 `npm run dev` 与 `dev:api`）只监视 Python `.py` 文件变更**：
  - 修改 `.env`、`TEACHER_DESK_*` 环境变量、`.env.example`（非运行文件）或数据库连接参数 → **不会触发热重载**，必须完全停掉后端进程重新启动（`npm run dev` 下可按 Ctrl+C 停掉整套后重新 `npm run dev`）。
  - `--reload` 模式下 `uvicorn.run("app.main:app", reload=True)` 由 reloader 子进程 import 应用；CLI 主进程在启动子进程前已完成 `.env` 生成、`os.environ` 绑定与 `init_database`。
- **前端 Vite HMR**：修改 `.tsx` / `.ts` / CSS / locale JSON 自动热更新或触发热重载；修改 `vite.config.ts` 会自动重启对应 Vite server；修改 shell 环境变量（如 `BACKEND_TARGET`、`FRONTEND_PORT`）需要退出该 Vite 进程并在新环境变量下重启。
- `app/main.py` 的 `create_app()` 在模块导入/调用时会执行幂等的 `Base.metadata.create_all`、标准科目底表补齐和默认系统设置键补齐；完整初始化（Alembic 迁移、用户/学期/班级/可选 Excel 种子）由 CLI 入口在启动服务前通过 `init_database` 执行。

---

## 八、代码质量门禁与测试纪律

### 8.1 本地门禁命令汇总

提交或交付前建议按 CI 同等强度在本地逐项运行（CI 各 job 的实际步骤见 [ci-cd.md](ci-cd.md)）：

```bash
# 1. 后端测试 + 覆盖率 + junit（必须在同一时刻只跑这一个 pytest 进程！）
python -m pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-report=xml:coverage-backend.xml --cov-report=term-missing

# 2. 前端与共享包类型检查
npm run typecheck

# 3. Vitest 测试与覆盖率（会校验 vitest.config.ts 中的覆盖率阈值）
npm run test:coverage

# 4. i18n 门禁（若刚改过 en-US 翻译，先 npm run i18n:pseudo 更新 en-XA 再 check）
npm run i18n:check

# 5. 版本一致性、CHANGELOG 结构与文档检查（check:docs 默认已带 --check-backticks）
npm run check:versions
npm run check:docs
# 如果只想查相对链接/章节结构/索引矩阵而跳过反引号路径检查，可单独执行：
python scripts/check_doc_links.py

# 6. 生产构建验证（教师端与家长端默认 root base）
npm run build
```

覆盖率门槛（`vitest.config.ts` 与 `scripts/check_coverage_thresholds.mjs`）：

- 覆盖率 provider 为 `v8`，`all: false`（注释说明：避免 Vitest 2 在 Windows 下 glob 枚举产生 `d:\...` 与 `D:\...` 两种盘符大小写文件键导致重复），统计 `packages/*/src` 与 `apps/*/src` 下被测试实际加载的源码，排除测试文件、`*.d.ts` 与 `packages/i18n/src/locales/**` 语言资源目录。
- 对 `packages/shared/src/**/*.ts` 与 `packages/i18n/src/**/*.ts` 设置了 per-path 阈值：`lines >= 80`、`functions >= 80`、`statements >= 80`、`branches >= 75`。
- `npm run test:coverage` 实际命令为 `vitest run --coverage && node scripts/check_coverage_thresholds.mjs`：Vitest 通过后由 `scripts/check_coverage_thresholds.mjs` 读取 `coverage/coverage-summary.json` 按目录汇总 `covered/total`，断言 `packages/shared`/`packages/i18n` ≥80/80/80/75、`apps/web` ≥ **95/95/90/80**（实测 96.06/96.06/90.35/81.39 向下取整到 5）、`apps/parent` ≥ **95/95/90/70**（实测 98.07/98.07/90.67/73.40 向下取整到 5），分母为 0 也判失败。所有阈值只升不降。**门禁入口必须是 `npm run test:coverage`**，不要用裸 `npx vitest run --coverage` 代替——后者只跑 Vitest 自带的共享包 per-file glob，会跳过 `scripts/check_coverage_thresholds.mjs` 对 `apps/web`、`apps/parent` 聚合阈值的校验。
- Vitest 配置 `testTimeout: 15000`、`poolOptions.threads` 为 `minThreads: 1` / `maxThreads: 4`，避免高核数开发机上 jsdom worker 过多争抢定时器导致 `userEvent` 输入偶发超时。
- Vitest 配置 `reporters: ['default', 'junit']` 且 `outputFile.junit` 为 `./junit-frontend.xml`，所以 `npm run test` 与 `npm run test:coverage` 都会在仓库根生成 `junit-frontend.xml`。
- 后端 pytest 的覆盖率基线门禁在 CI（`ci.yml`）与 Release（`release.yml`）中执行：命令统一为 `pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-fail-under=55 --cov-report=xml:coverage-backend.xml --cov-report=term-missing`——其中 `--cov-fail-under=55` 表示 `app` 总覆盖率低于 **55%** 时即使全部用例通过也会以非零退出码判失败（当前实测基线约 58.85%，55% 为预留余量的底线）；`pyproject.toml` 的 `[tool.coverage.run]` 与 `[tool.coverage.report]` 配置了 `omit` 排除 pytest 临时解压目录，避免打包测试解压出的临时 `app` 副本稀释覆盖率（详见 [CI/CD 流水线](./ci-cd.md)）。本仓库 pytest 配置位于 `pytest.ini`（`testpaths = tests`，markers 为 `unit`、`integration`、`slow`）——根目录散落的 `test_*.py`（如需手工起服务的临时脚本）**不会被 `pytest tests` 收集**，不要对它们跑 pytest。

### 8.2 SQLite 测试库独占纪律（严禁并发 pytest）

后端测试隔离机制写在 `tests/conftest.py`：

1. 在导入任何 `app` 模块之前，`conftest.py` 将测试库路径定为 `tests/_test.db`（相对于仓库根），**立即 `_TEST_DB.unlink(missing_ok=True)` 删除旧文件**，然后设置 `os.environ["DATABASE_URL"] = "sqlite:///.../tests/_test.db"` 与专用测试 `SECRET_KEY`。
2. 因为进程环境变量优先于 `.env`，测试连接的是这个独立的临时 SQLite 文件，**不会碰 `.env` 里配置的真实 PostgreSQL 或根目录 `ddclass.db`**。
3. 每个用例前后由 autouse fixture 清空内存限流器（`ratelimit.parent_limiter` 与 `ratelimit.login_limiter`），避免限流计数跨用例污染。

由此带来一条**硬性纪律**：

- **同一工作区内任何时刻只能运行一个 pytest 进程**。`tests/_test.db` 是固定路径且每次启动都会 unlink 重建：
  - 严禁两个终端同时执行 `pytest`；
  - 严禁在他人/主线程正在跑 pytest 时并行跑自己的 `pytest`；
  - 不要给后端测试开 `pytest-xdist`（`-n auto`）并行 worker（本仓库也未声明 `pytest-xdist` 依赖）。
- 并发运行会互相删除对方正在使用的数据库文件，产生 `sqlite3.OperationalError: database is locked`、随机 401/404 与难以复现的数据污染失败。
- 正确的并行方式：后端 pytest 运行期间，你可以并行做**不启动 pytest** 的静态阅读、`npm run typecheck`、文档编写等工作；如需并行多个 Python 测试实验，请分别在**独立的 git worktree 副本**中进行（不同目录下的 `tests/_test.db` 路径不同）。
- 只读校验 workflow / 打包纯函数若不想触发 `conftest.py` 建测试库，可直接用 Python 运行对应 unittest 脚本（文件末尾自带 `unittest.main()`，不加载 `conftest.py`）：
  ```bash
  python tests/test_workflows.py
  python tests/test_packaging_tools.py
  ```

### 8.3 Vitest 常用调试与单线程命令

`npm run test` 默认由 Vitest 并行调度测试文件（根 `vitest.config.ts` 已把线程池限制在 `minThreads: 1`、`maxThreads: 4`，并设 `testTimeout: 15000`，避免高核数机器起过多 jsdom worker 争抢 `userEvent` 的 0ms 定时器）。日常完整验证请用 `npm run test` / `npm run test:coverage`（全量覆盖率运行时建议不要同时跑重型构建或全量 pytest，减少 CPU 争抢）；当怀疑**并行干扰**（如 i18next 全局单例语言切换、`zustand` 全局 store、共享 `localStorage`、jsdom 全局 mock 或 ECharts mock 互相污染）需要串行复现时，用 Vitest 2 支持的 CLI 参数（可直接 `npx vitest run ...` 或用 `npm test -- ...` 透传）：

```bash
# 方式 A：关闭测试文件级并行（文件逐个跑，命令最直观）
npx vitest run --no-file-parallelism

# 方式 B：使用 forks 池并限定为单个 fork 子进程（彻底单进程串行）
npx vitest run --pool=forks --poolOptions.forks.singleFork=true

# 只跑指定测试文件或目录（可用位置参数过滤）
npx vitest run packages/i18n
npx vitest run apps/parent/src/app/parentFlow.test.tsx

# 透传给 npm run test（注意 npm 参数与 vitest 参数之间的 --）
npm run test -- --no-file-parallelism
npm.cmd run test -- --no-file-parallelism
```

若串行能通过、默认并行失败，通常说明测试之间有共享单例状态未复位：检查测试文件 `beforeEach`/`afterEach` 是否清理了 `localStorage`、重置 zustand store、还原 `vi.restoreAllMocks()` / `vi.unstubAllEnvs()` 并切回默认语言。

前端测试公共环境已在 `tests` 目录下 `frontend` 子目录中的 `setup.tsx` 配置：jsdom polyfill（`ResizeObserver`、`window.matchMedia`、`scrollIntoView`、pointer capture 等）、`afterEach(cleanup)`，以及 `renderWithProviders(ui, { route?, locale?, queryClient? })` 辅助函数（包装 MemoryRouter、QueryClientProvider、I18nextProvider 与 `FeedbackHost`）。组件若直接渲染原生 `<Link>`/`<a>`，调用方按需传 `MemoryRouter` wrapper。写断言优先用 `@testing-library/react` 的用户视角查询（role/label/text），不要用 `window.confirm` 断言原生弹窗（项目统一走自有 `confirmDialog`/`alertDialog` 对话框）。

---

## 九、路径别名与模块导入约定

项目统一的前端路径别名（见 `tsconfig.json` `compilerOptions.paths`、`vitest.config.ts` 与 `apps/*/vite.config.ts`）：

| 别名写法 | 映射目标 | 生效范围 |
|---|---|---|
| `@web/*`（或 `@web`） | `apps/web/src`（或 `apps/web/src/*`） | `tsconfig.json`、根 `vitest.config.ts`、**仅** `apps/web/vite.config.ts` |
| `@parent/*`（或 `@parent`） | `apps/parent/src`（或 `apps/parent/src/*`） | `tsconfig.json`、根 `vitest.config.ts`、**仅** `apps/parent/vite.config.ts` |
| `@teacher-desk/shared` | `packages/shared/src/index.ts` | `tsconfig.json`、两个 `vite.config.ts`、根 `vitest.config.ts` |
| `@teacher-desk/ui` | `packages/ui/src/index.ts` | 同上 |
| `@teacher-desk/i18n` | `packages/i18n/src/index.ts` | 同上 |

关键纪律与踩坑点：

1. **不要使用 `@/*`**：2.0 明确禁止两个 app 各自使用含义冲突的 `@/*` 跨目录导入。
   - 跨 feature 或跨 app 子目录导入：教师端用 `@web/...`，家长端用 `@parent/...`（**仅限本 app 内部使用本 app 前缀**）。
   - feature 内部同目录或子目录组件/工具：使用相对导入（如 `./components/ExamReport`）。
   - 跨 app 复用能力：抽到 `packages/shared` 或 `packages/ui` 并通过包名 `@teacher-desk/...` 导入，**不要在 `apps/parent` 里 import `@web/...`**——虽然根 `tsconfig.json` 和根 Vitest 认识 `@web`，但 `apps/parent/vite.config.ts` 没有配 `@web` alias，家长端生产构建（`vite build`）会直接报模块解析失败！反过来教师端也不能 import `@parent/...`（`apps/web/vite.config.ts` 没配 `@parent`）。
2. 后端按领域边界组织代码：路由在 `app/modules/<domain>/router.py`，跨领域共享的数据库/安全/权限/限流依赖从 `app/core/` 导入；20 个 `(method, path)` 以外的路由对不得随意增删，路由对基线快照保存在 `tests/fixtures/api_and_model_baseline.json`。

---

## 十、常见开发问题（FAQ）

**1. 运行 TS 脚本时 `tsx` 或 `node` 报 `Cannot find module '@web/...'` / 别名解析失败怎么办？**

- 仓库本身**没有把 `tsx` 声明为依赖**（`package.json` 和 `node_modules` 默认无 `tsx`）。如果临时用 `npx tsx some.ts` 或 Node 22 内置的类型擦除运行 `.ts` 文件：
  - Node 原生类型擦除**完全不读** `tsconfig.json` 的 `paths`，也不执行 JSX（`.tsx`），遇到 `@web/...`、`@teacher-desk/...` 裸包别名或 JSX 会直接报错；它还**不支持 Vite 专有的 `import.meta.glob`**（`packages/i18n/src/i18n.ts` 聚合 locale JSON 就用了 `import.meta.glob`）。
  - `tsx` 虽会按 `tsconfig.json` `paths` 解析 `@web/*` / `@parent/*`，但同样**不理解 `import.meta.glob`**，也不会自动套用 Vite React/Tailwind 插件链。因此涉及 React 组件、`import.meta.glob` 或 Vite 环境变量的模块不要用 `tsx` 裸跑。
- **正确做法**：
  - 需要验证依赖别名、Vite 资源或组件行为的代码，写成 Vitest 测试文件后用 `npx vitest run <路径>`（或 `npm run test`）运行，Vitest 会自动加载 `vitest.config.ts` 的 `resolve.alias`（`@web`、`@parent`、`@teacher-desk/*`）和 jsdom setup。
  - 纯 Node 工具脚本放 `scripts/` 下写成 `.mjs`（ESM），内部使用**相对路径**或 Node 内置模块/`typescript` 等已声明依赖导入；若确实要跑外部临时 TS 脚本且涉及别名，在脚本里改用相对路径 import，不要依赖 Vite alias。

**2. PowerShell 执行 `npm ...` 报「无法加载文件 ...\npm.ps1，因为在此系统上禁止运行脚本」？**

- Windows 默认执行策略限制了 PowerShell 脚本 `npm.ps1`，不是 Node 没装好。任选一种：
  - 用 `npm.cmd run dev` / `npm.cmd run build`（显式调用 cmd 批处理版 npm）；
  - 直接用根目录 `start-web.bat`、`start-parent.bat`、`start-backend.bat`（走 cmd）；
  - 或在当前 PowerShell 会话临时放宽当前用户策略：`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`（了解安全含义后自行决定）。

**3. 启动报 `ModuleNotFoundError: No module named 'fastapi'` / `'sqlalchemy'` / `'pytest'`？**

- 后端没有用 `.venv` 的解释器。先激活 `.venv` 再 `python -m pip install -e ".[dev]"`，或直接用 `.venv\Scripts\python.exe run.py`（Windows）/ `.venv/bin/python run.py`（POSIX）。
- 若已激活仍报错，执行 `python -c "import sys; print(sys.executable)"` 确认解释器确实在 `.venv` 下；`npm run dev` 下检查终端激活状态后再启动。

**4. 启动 Vite 报引擎不兼容 / `crypto.hash is not a function` / Vite 无法启动？**

- Node 版本低于 20.19（例如 Node 16/18）。运行 `node -v` 检查，安装/切换到 **Node 22 LTS**（满足 >=20.19），然后在根目录重新执行 `npm install`（或删 `node_modules` 后 `npm ci`）。

**5. Vite 启动提示端口 3000/5174 被占用，或后端报 8001 被占用？**

- 先查占用进程并清理残留进程树（Windows）：
  ```powershell
  netstat -ano | findstr :3000
  netstat -ano | findstr :5174
  netstat -ano | findstr :8001
  # 找到最后一列 PID 后结束整棵进程树：
  taskkill /PID <PID> /T /F
  ```
- 若是上次 `npm run dev` 窗口被直接关闭（而非 Ctrl+C）留下的孤儿进程，用上述 `taskkill /PID <pid> /T /F` 清理；若想保留旧进程、换本次 Vite 端口，可在根 `.env` 修改 `FRONTEND_PORT` / `PARENT_PORT`（后端 CORS 默认白名单也会同步使用它们），或在 shell 设环境变量临时覆盖（优先级高于 `.env`）。后端临时换端口用 `python run.py --port 9000`（同时改 Vite 代理环境变量 `BACKEND_TARGET=http://127.0.0.1:9000` 或 `.env` `BACKEND_PORT=9000` 后重启 Vite）。

**6. 登录或重置密码接口报 500，日志里有 passlib / bcrypt 字样？**

- `bcrypt` 被升级到了与 `passlib==1.7.4` 不兼容的版本。执行：
  ```bash
  python -m pip install bcrypt==4.0.1
  ```
  并重启后端。若升级依赖时不小心连带升级了 `httpx` 到 0.28+ 导致测试 `TestClient` 报 `TypeError: ... app ...` 参数错误，同样锁回 `python -m pip install httpx==0.26.0`。

**7. `i18n:check` 报错怎么快速修？**

常见违规类型（运行 `npm run i18n:check` 会逐行打印 `文件:行:列 [规则] 说明`）：

- JSX 文本、表单属性（`placeholder`/`title` 等）、`toast`/`confirmDialog` 中出现硬编码中文 → 改为 `useTranslation('<ns>')` 后 `t('key', { ... })` 或 `<Trans>`，并在本领域语言 JSON 中补 `zh-CN` 与 `en-US` 两条文案（`common` 命名空间只由基础任务维护，领域专属文案写本领域 JSON）。
- 写了 `t('key') + '后缀'` 拼接 → 改为 ICU 占位参数 `t('key', { name })`，让不同语序语言在完整句子里组织语序。
- `en-US` JSON 值里含中文汉字（专有名词白名单除外）或值直接等于 key 字符串 → 说明是从 `i18n:extract` 提取骨架后忘了翻译，补真实英文。
- 改完 `en-US` 后跑 `npm run i18n:pseudo` 同步 `en-XA` 伪语言文件，再跑 `npm run i18n:check` 确认 0 violations。更多设计细节见 [i18n 架构](../architecture/i18n.md)。

**8. `npm run check:docs` 报 `broken relative link` 或 `missing backtick repo path`？**

- 相对链接按该 `.md` 文件所在目录解析（例如 `docs/delivery/` 下链到架构文档写 `../architecture/overview.md`，链到根 README 写 `../../README.md`）。`npm run check:docs` 当前对应 `python scripts/check_doc_links.py --check-backticks`，因此相对链接和反引号仓库路径会一起检查；`--check-backticks` 是 `scripts/check_doc_links.py` 的可选参数（不带它直接运行脚本时只查链接、README 结构与索引）。
- 旧版前端目录下的文件与已删除的旧文档不能再作为链接目标；代码路径若在反引号中写出（以 `app/`、`apps/`、`packages/`、`scripts/`、`tools/`、`tests/`、`docs/` 开头且不含 `<...>`、`...`、`*`、空格、反斜杠等，且不以 `/` 结尾），`--check-backticks` 会要求它在磁盘上真实存在。运行时生成的 `.db` SQLite 文件（如 `tests/_test.db`）、`tools/cpolar/` 与 `tools/cpolar` 本地工具目录本身已被检查器豁免；其它运行时生成的产物路径（如 `app/static/` 下内容、`release-dist/` 下文件）要么放在跳过前缀内/以 `/` 结尾，要么放在围栏代码块中展示（链接与反引号提取只剥离围栏代码块，不剥离行内反引号）。
- 历史设计快照 `docs/architecture/specs/` 与 `docs/architecture/plans/` 下的文档不参与链接检查（也不会被 `collect_checked_markdown_files` 扫描），根 `CHANGELOG.md` 不在该脚本的扫描文件列表内。

**9. `npm ci` 报 lock 文件不同步（`EUSAGE` / `Missing: ... from lock file`）？**

- 有人改了 `package.json` 版本或依赖但没在根目录更新 `package-lock.json`。在**根目录**运行 `npm install` 更新 lock，确认版本门禁 `npm run check:versions` 通过后一起提交 `package-lock.json`；绝不用删除根 `package-lock.json` 再重新生成来“绕过”（那会引入未锁定漂移并改变所有依赖解析）。
