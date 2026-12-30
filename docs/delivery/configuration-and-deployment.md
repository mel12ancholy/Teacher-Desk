# Teacher Desk 2.0 配置与部署指南

本文说明 **Teacher Desk（班主任工作台，2.0.0）** 的全部运行配置（`.env`、环境变量与优先级）、数据库初始化与种子、命令行参数、局域网/防火墙、cpolar 临时公网访问、生产 Nginx 部署、安全清单、15 条常见问题（FAQ）以及部署后回归验证。

相关文档：

- 开发环境安装与多进程本地开发：[development.md](development.md)
- 软件包产物结构、构建与黑盒验收脚本：[packages-and-acceptance.md](packages-and-acceptance.md)
- CI/CD 流水线说明：[ci-cd.md](ci-cd.md) ｜ 版本与发布：[versioning-and-releases.md](versioning-and-releases.md)
- 角色权限、限流与数据口径细节：[数据与权限](../architecture/data-and-permissions.md)、[功能文档索引](../README.md)（如 [auth 域](../features/auth/README.md)、[parent 域](../features/parent/README.md)、[家长门户前端](../features/parent_portal/README.md)、[users 域](../features/users/README.md)）
- 项目快速开始与总览：[项目 README](../../README.md)、[CHANGELOG](../../CHANGELOG.md)、[架构总览](../architecture/overview.md)

---

## 一、部署形态速览

| 形态 | 组件与默认端口 | 页面入口 | 适用场景与特点 |
|---|---|---|---|
| **Vite 三端口开发模式** | 后端 FastAPI `8001` + 教师端 Vite `3000` + 家长端 Vite `5174`；SQLite（默认）或 PostgreSQL | 教师端 `http://<主机>:3000/`；家长端 `http://<主机>:5174/`（**不带** `/parent/` 前缀）；API 文档 `http://<主机>:8001/docs` | 本地开发联调。Vite 提供 React HMR，并把 `/api` 代理到 `127.0.0.1:8001`（`BACKEND_TARGET` 可改）。`npm run dev` 一键拉起三进程 |
| **Windows 绿色免安装 zip（普通用户单机/局域网零安装）** | 1 个包内 `runtime/python.exe` 进程，默认端口 `8001`（可用 `"Start Teacher Desk.bat" 8002` 改端口）；内嵌运行时与双 SPA | 教师端 `http://<主机>:8001/`；家长端 `http://<主机>:8001/parent/` | 从 GitHub Release 下载 `teacher-desk-<版本>-win-x64-portable.zip` 解压，双击 `Start Teacher Desk.bat`；无需安装 Python/Node/数据库。显式 `--data-dir "%~dp0data"` 把 SQLite 与 `.env` 固定在解压目录的 `data/` 下（不受调用时 cwd 影响），升级时复制旧 `data` 目录即可 |
| **wheel 单端口模式（推荐服务器生产/开发者）** | 仅 1 个 Python 进程 `teacher-desk`，默认端口 `8001`；内嵌 `app/static/web` 与 `app/static/parent` | 教师端 `http://<主机>:8001/`；家长端 `http://<主机>:8001/parent/`；API 文档 `http://<主机>:8001/docs` | 安装 wheel 即可运行，运行机**不需要 Node.js**，无需单独启动前端；`/`、`/parent/` 与 `/api` 同源，无跨域问题 |
| **源码树单端口模式** | `python run.py`（默认 8001） | 取决于 `app/static/` 是否已放置内嵌产物：有 `web/index.html` 时 `/` 返回教师端 HTML，有 `parent/index.html` 时挂载 `/parent/`；没有时 `GET /` 返回 JSON，未挂载 `/parent/` 时访问 `/parent/...` 返回 JSON 404 | 在源码仓库快速起后端 API 或体验内嵌页面。注意普通 `npm run build` 只产出 `apps/*/dist`，不会自动复制进 `app/static/` |
| **Nginx 独立静态托管双 dist** | Nginx 托管教师端 dist（`/`）与家长端 dist（`/parent/`）+ 后端 API（仅 API 或正常 FastAPI）`8001` | 教师端 `https://<域名>/`；家长端 `https://<域名>/parent/` | 静态资源由 Nginx 直接服务，适合已有 Nginx 运维体系的团队；家长端需以 `VITE_APP_BASE=/parent/` 构建 |
| **Nginx 全量反代到 wheel 单端口（最省心的正式生产）** | Nginx（80/443，终结 HTTPS）→ `127.0.0.1:8001`（`teacher-desk` 单端口） | 教师端 `https://<域名>/`；家长端 `https://<域名>/parent/` | 推荐公网正式部署。Nginx 只管 TLS、安全头、上传大小与限流，路由与静态托管全交给后端，无路径前缀一致性问题 |

**通用请求链路与回环原则**：

- 开发态：浏览器 → Vite（3000 / 5174）→ `/api` 代理（`changeOrigin: true`、`xfwd: true`）→ 本机回环后端（默认 `http://127.0.0.1:8001`）→ 数据库。
- 单端口态：浏览器 → FastAPI（8001 或经 Nginx 反代）→ 同一进程内路由分发 `/api/*`（业务接口）、`/docs`/`/openapi.json`（文档）、`/health`（健康检查）、`/parent` 挂载（家长 SPA）、`/` 挂载（教师 SPA）。前后端同源。
- 所有前端 HTTP 客户端 `baseURL` 均为 **`'/api'`**（绝对路径，源码在 `apps/web/src/app/apiClient.ts` 与 `apps/parent/src/app/apiClient.ts`），所以无论家长页面挂在 `/`（开发 Vite）还是 `/parent/`（单端口/Nginx），API 请求都打到同源 `/api/*`。
- 两个前端的 `main.tsx` 均使用 `<BrowserRouter basename={import.meta.env.BASE_URL}>`：构建时的 Vite `base` 决定浏览器路由 basename 与静态资源 URL 前缀。这就是为什么 `/parent/` 子路径部署必须以 `VITE_APP_BASE=/parent/` 构建家长端（见第八章）。

---

## 二、环境要求与软件版本

| 软件 | 版本要求 | 说明 |
|---|---|---|
| Python | **3.10+**（开发验证于 3.11） | 运行后端、CLI、迁移与验收脚本 |
| Node.js | **>= 20.19，推荐 22 LTS** | **仅构建前端或运行独立 `serve.mjs` 静态包时需要**；安装 wheel 单端口运行不需要 Node.js |
| npm | 10+ | 根目录 workspace 安装/构建 |
| PostgreSQL | 14+（可选） | 默认 SQLite 免安装；多人并发/生产推荐 PostgreSQL |

后端固定依赖中两个最容易踩坑的版本：`bcrypt==4.0.1`（兼容 `passlib==1.7.4`，防止登录 500）与 `httpx==0.26.0`（兼容 FastAPI 0.109 / starlette 0.35 的 `TestClient`），完整清单见 [开发指南](development.md)。

---

## 三、全部环境变量与配置项一览

### 3.1 后端 `Settings` 识别的字段（`app/core/config.py`）

以下字段由 pydantic-settings `Settings` 类读取（不区分键名大小写匹配 pydantic 规则，统一建议大写书写），来源优先级为 **进程环境变量 `os.environ` > dotenv 文件 > 代码默认值**，`extra="ignore"`（dotenv 中多余的键会被忽略而不报错）：

| 键 | 代码默认值 | `.env.example` 示例 | 作用与注意事项 |
|---|---|---|---|
| `SERVER_IP` | `"127.0.0.1"` | `localhost`（模板示例） | **仅用于启动横幅的局域网入口提示与默认 CORS 白名单主机之一**（见第五章）。不会修改监听地址，也不会改变前端代理目标。自动生成的 `.env` 写入的是 `127.0.0.1`，局域网使用请改为本机局域网 IPv4 |
| `BACKEND_HOST` | `"0.0.0.0"` | `0.0.0.0` | 后端监听地址（CLI 未传 `--host` 时生效）。`0.0.0.0` 允许局域网/外部访问；只想本机访问或置于本机 Nginx 之后可改 `127.0.0.1` |
| `BACKEND_PORT` | `8001` | `8001` | 后端监听端口（CLI 未传 `--port` 时生效）。同时作为 Vite `/api` 默认代理目标的端口（当 `BACKEND_TARGET` 未设时拼成 `http://127.0.0.1:<BACKEND_PORT>`）；后端默认 CORS 来源用的是 `FRONTEND_PORT`/`PARENT_PORT`，不受此项影响 |
| `FRONTEND_HOST` | `"0.0.0.0"` | `0.0.0.0` | 后端 `Settings` 保留字段 + **Vite 教师端 dev server 读取**为监听地址（后端代码本身不用它起服务） |
| `FRONTEND_PORT` | `3000` | `3000` | **教师端 Vite dev server 端口**（`Number(FRONTEND_PORT) \|\| 3000`）+ **后端默认 CORS 白名单端口之一** |
| `PARENT_HOST` | `"0.0.0.0"` | `0.0.0.0` | 后端 `Settings` 保留字段 + **Vite 家长端 dev server 读取**为监听地址 |
| `PARENT_PORT` | `5174` | `5174` | **家长端 Vite dev server 端口**（`Number(PARENT_PORT) \|\| 5174`）+ **后端默认 CORS 白名单端口之一** |
| `DATABASE_URL` | 动态生成 `sqlite:///<data_dir或cwd>/ddclass.db` | `sqlite:///ddclass.db` | 数据库连接串。未显式配置时，默认 SQLite 文件路径按实例化时的 `TEACHER_DESK_DATA_DIR`（若设置）否则 `Path.cwd()` 求值并转为 posix 绝对路径。PostgreSQL 写法见第四章 |
| `SECRET_KEY` | `"your-super-secret-key-change-in-production"`（弱密钥，会被守卫拒绝） | `change-me-to-a-long-random-string`（同为弱密钥） | JWT 签名密钥。**命中弱密钥集合直接拒绝启动**（见 4.3 节） |
| `ALGORITHM` | `"HS256"` | （模板未列，可默认） | JWT 签名算法（`app/core/security.py` 使用） |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `1440`（`60*24`） | `1440` | 登录 JWT 有效期（分钟），默认 1440 = 24 小时 |
| `CORS_ORIGINS` | `""` | （空） | 额外允许的跨域来源，**逗号分隔**（前后空格自动 strip，空项忽略）。默认已含 `SERVER_IP`、`localhost`、`127.0.0.1` 配合 `FRONTEND_PORT`/`PARENT_PORT` 的所有 `http://host:port` 组合；仅浏览器跨源直连后端 API 时需要追加 |
| `PUBLIC_ACCESS` | `False`（bool） | `false` | `true`（pydantic bool 接受 `true/1/yes/on` 等）时后端启动流程额外拉起 cpolar 隧道（见第六章）；`false` 仅本地/局域网。`--init-only` 不建隧道 |
| `CPOLAR_AUTHTOKEN` | `""` | （空） | cpolar 认证令牌；仅公网模式需要，为空时打印警告跳过隧道 |

> 表中 `FRONTEND_HOST`/`FRONTEND_PORT`/`PARENT_HOST`/`PARENT_PORT` 的特殊之处：它们既在后端 `Settings` 中声明（端口用于拼默认 CORS 来源），又被两个 `vite.config.ts` 通过合并后的环境读取用作 Vite 监听参数。`VITE_*` 等纯前端变量不在 `Settings` 字段中（`SettingsConfigDict(extra="ignore")` 会忽略它们）。

### 3.2 后端运行时控制变量（`os.environ` 读取，不属于 `.env` Settings 字段）

这些键主要由 **CLI 参数自动设置到 `os.environ`**，用于跨进程（如 `--reload` 子进程）或 `create_app()` 传递运行开关；一般不需要手写进 `.env`，但直接 `uvicorn app.main:app` 或脚本化调用时可以手动用进程环境变量设置（CLI 启动时会覆盖它们）：

| 环境变量 | 默认 / 触发方式 | 读取位置与行为 |
|---|---|---|
| `TEACHER_DESK_ENV_FILE` | CLI 在 `ensure_runtime_env` 后设为实际 dotenv 绝对路径 | `_resolve_env_file()` 的**最高优先级** dotenv 路径来源（优先级：本变量 > `TEACHER_DESK_DATA_DIR/.env` > `Path.cwd()/.env`）。每次实例化 `Settings()` 都会重新读取它 |
| `TEACHER_DESK_DATA_DIR` | CLI 设为解析后的 `data_dir`（默认 `run.py` 为仓库根，`teacher-desk` 为 cwd，或 `--data-dir` 指定值） | 影响两点：(1) `_resolve_env_file()` 第二优先级 `<data_dir>/.env`；(2) 未显式配置 `DATABASE_URL` 时 `_default_database_url()` 默认 SQLite 放在 `<data_dir>/ddclass.db` |
| `TEACHER_DESK_NO_UI` | CLI `--no-ui` 设为 `"1"` | `app/main.py` `create_app` 检查其值 `strip().lower()` 属于 `{"1", "true", "yes", "on"}` 时不挂载任何 SPA，`GET /` 返回 JSON。对默认挂载有优先级：`--no-ui` 优先于一切静态目录配置 |
| `TEACHER_DESK_STATIC_DIR` | CLI `--static-dir` 设为解析后的目录绝对路径 | 指定自定义前端静态资源根目录。未设时回退包内 `app/static/`（即 `Path(app.main.__file__).parent / "static"`）。布局识别见 5.5 节 |
| `DATABASE_URL`（进程 env） | 外部 shell 或 CLI 绑定 | 注意 CLI 细节：未显式传 `--data-dir` 时 CLI 用 `os.environ.setdefault("DATABASE_URL", target_db_url)` 保留外部进程 env；**显式传 `--data-dir` 时** CLI 用目标 dotenv（或 `<data_dir>/ddclass.db`）解析出的 DB 覆盖进程 env，保证 `--data-dir` 的数据隔离语义不被外部残留变量破坏（见 5.4 节） |

### 3.3 Vite / 前端构建期变量与外部工具变量（后端 `Settings` 不识别）

| 变量 | 读取位置与作用域 | 默认值 | 说明 |
|---|---|---|---|
| `VITE_APP_BASE` | `apps/web/vite.config.ts` 与 `apps/parent/vite.config.ts` 合并环境（根 `.env` 经 `loadEnv` + `process.env` 覆盖）→ 决定 Vite `base` 与 `import.meta.env.BASE_URL` | `/` | 资源 URL 前缀与 `BrowserRouter basename`。两个 config 共用同一键：日常开发用 `/`；给 wheel 内嵌家长端构建时 `build_release.py` 显式用子进程 env 设 `VITE_APP_BASE=/parent/` 覆盖；手工给家长端单独构建时用临时 shell env 并只 build parent workspace |
| `BACKEND_TARGET` | 两个 `vite.config.ts` 合并环境 | `http://127.0.0.1:${BACKEND_PORT \|\| '8001'}` | Vite dev server `/api` 代理目标（仅开发 Vite 有效；单端口/wheel/Nginx 生产不使用 Vite 代理） |
| `VITE_ENABLE_PSEUDO_LOCALE` | `packages/i18n/src/i18n.ts` 读取 `import.meta.env.VITE_ENABLE_PSEUDO_LOCALE` | 未设置（但 `DEV` 或 `MODE==='test'` 时伪语言默认开启） | 生产构建时设为进程环境变量 `true`（`'true'` 或布尔 `true` 均可）会把 `en-XA` 伪语言资源打入前端 bundle。放根 `.env` 不一定进入 `import.meta.env`（Vite 内置 `import.meta.env` 按各 app 目录解析），**推荐用 shell 进程环境变量传 `VITE_ENABLE_PSEUDO_LOCALE=true`** |
| `VITE_*` 其他变量 | 前端代码 `import.meta.env.*` | — | Vite 只把 `VITE_` 前缀变量暴露给客户端代码（值会在构建时静态替换进 JS，切勿放机密） |
| `PORT` / `HOST` / `API_TARGET` / `DIST_DIR` | 独立前端包 `bin/serve.mjs`（见 [软件包与验收](packages-and-acceptance.md)） | 视各 app 而定 | 与后端 `.env` 无关；用于 `.tgz` 独立静态服务器监听端口/地址、反代目标与 dist 目录 |
| `ALEMBIC_DATABASE_URL` | `app/alembic/env.py`（迁移内部临时环境变量） | 由 `init_database` 临时设置 | 迁移 URL 优先级：`ALEMBIC_DATABASE_URL` > Alembic Config `sqlalchemy.url` > `Settings.DATABASE_URL`。`init_database` 在调用前后保存并恢复原值，不污染调用者环境 |

---

## 四、`.env` 配置、弱密钥守卫与数据库

### 4.1 两种 `.env` 生成/准备方式

**方式 A：零配置自动生成（推荐快速起步）**

直接运行后端启动命令即可：

```bash
python run.py
# 或安装 wheel 后：
teacher-desk
```

`app/bootstrap.py` 的 `ensure_runtime_env` 逻辑：

1. 解析目标 dotenv 路径：显式 `--env-file`（或函数参数 `env_file`）优先；否则为 `<data_dir>/.env`（`data_dir` 先 `expanduser().resolve()` 并自动 `mkdir(parents=True, exist_ok=True)` 创建）。
2. 若目标文件**已存在且非空**（`st_size > 0`）：原样返回路径，**绝不修改、不轮换密钥、不覆盖你的自定义配置**。
3. 若不存在或为空文件：原子生成一份完整 `.env`——先写同目录临时文件（含 pid 与随机后缀）并 `fsync`，再 `os.replace` 原子替换；随后尝试 `os.chmod(target, 0o600)`（在 Windows 等不支持 POSIX 权限位的平台忽略 `OSError`）。内容如下（占位 `db_posix` 为 `<data_dir>/ddclass.db` 的 posix 绝对路径，端口来自 CLI 的 `args.port` 或默认 8001）：

```ini
# Teacher Desk runtime configuration (auto-generated)
# Default uses zero-dependency SQLite; switch DATABASE_URL to PostgreSQL for production if needed.
SERVER_IP=127.0.0.1

BACKEND_HOST=0.0.0.0
BACKEND_PORT=8001
FRONTEND_HOST=0.0.0.0
FRONTEND_PORT=3000
PARENT_HOST=0.0.0.0
PARENT_PORT=5174

DATABASE_URL=sqlite:///<data_dir 绝对路径>/ddclass.db

SECRET_KEY=<64 位十六进制随机串，secrets.token_hex(32) 生成>
ACCESS_TOKEN_EXPIRE_MINUTES=1440

CORS_ORIGINS=

PUBLIC_ACCESS=false
CPOLAR_AUTHTOKEN=
```

> 自动生成的 `SERVER_IP` 写的是 **`127.0.0.1`**（不是自动探测的局域网 IP）；首次启动后若要局域网其他设备访问并在启动横幅看到正确局域网地址，请把 `.env` 的 `SERVER_IP` 改成本机局域网 IPv4 并完全重启后端。启动横幅打印的 IP 取 `cli_settings.SERVER_IP or _detect_lan_ip()`（仅当 `SERVER_IP` 为空字符串时才现场探测）。

**方式 B：手动从模板复制**

```bash
# Windows cmd / PowerShell:
copy .env.example .env
# bash / Git Bash / Linux:
cp .env.example .env
```

**手动复制后必须先改 `SECRET_KEY`**：`.env.example` 模板里的 `change-me-to-a-long-random-string` 是公开弱密钥，直接启动会被安全守卫拒绝（见 4.3）。另外模板里 `DATABASE_URL=sqlite:///ddclass.db` 是相对路径 SQLite URL——它相对于进程当前工作目录解析；自动生成方式写入的是 `<data_dir>` 下的绝对路径更不易混淆。

### 4.2 dotenv 路径解析与配置优先级

`app/core/config.py` 的 `_resolve_env_file()` 在**每次实例化 `Settings()` 时**动态求值（不是在模块 import 时冻结路径）：

1. 进程环境变量 `TEACHER_DESK_ENV_FILE` 非空（strip 后非空）→ 取其 `expanduser().resolve()` 路径；
2. 否则进程环境变量 `TEACHER_DESK_DATA_DIR` 非空 → 取 `<其 expanduser().resolve() 路径>/.env`；
3. 否则 → `Path.cwd() / ".env"`。

字段取值优先级（pydantic-settings 默认规则 + 本项目 CLI 预处理）：

- **一般 `Settings` 字段**：进程环境变量 `os.environ` > 上述解析出的 dotenv 文件内容 > `Settings` 类默认值（或 `default_factory`）。例如 shell 中设了 `$env:BACKEND_PORT='9000'`，即使 `.env` 写 `8001`，`Settings().BACKEND_PORT` 也是 `9000`（但 CLI 的 `--port` 参数优先级又高于 `Settings`，因为 CLI 最终用 `args.port or cli_settings.BACKEND_PORT`）。
- **`DATABASE_URL` 在 CLI 中的特殊处理**（`app/cli.py`）：CLI 先用 python-dotenv `dotenv_values` 读目标 `env_path` 里的 `DATABASE_URL`（无则回退 `sqlite:///<data_dir>/ddclass.db`）得到 `target_db_url`：
  - 传了 `--data-dir`：强制 `os.environ["DATABASE_URL"] = target_db_url`（**目标目录数据隔离优先于外部进程残留的 `DATABASE_URL`**）；
  - 未传 `--data-dir`：`os.environ.setdefault("DATABASE_URL", target_db_url)`——若外部 shell 已设 `DATABASE_URL` 则保留外部进程值（维持 env > dotenv），未设则把目标库 URL 写进 `os.environ` 供 `--reload` 子进程继承。
  - 其余 dotenv 键 CLI **绝不写入/覆盖 `os.environ`**，全部交给 `Settings` 原生优先级处理。

`.env` 已被 `.gitignore` 忽略（`.env` 与 `.env.*` 均忽略，仅 `!.env.example` 放行）。**修改 `.env` 后必须完全重启后端进程**（`--reload` 只监视 `.py` 文件）。

### 4.3 弱密钥守卫与报错中的随机密钥

`app/core/config.py` 在模块级别创建 `settings = Settings()`，随后立即检查 `settings.SECRET_KEY.strip().lower()` 是否命中 `_WEAK_SECRET_KEYS`：

```text
""（空串，或纯空白 strip 后为空）
"your-super-secret-key-change-in-production"（代码默认值）
"change-me-to-a-long-random-string"（.env.example 模板值）
"change-me"
"secret"
```

命中后行为：

- 向 **stderr** 打印错误（含当前解析到的 dotenv 文件路径、设置方法说明，以及一条**当场用 `secrets.token_hex(32)` 生成的随机密钥示例行**）：
  ```text
  [config] 错误: SECRET_KEY 未配置或仍为模板默认值，为安全起见拒绝启动。
  [config] 当前加载的配置文件: <实际解析到的 dotenv 路径>
  [config] 请设置 SECRET_KEY 环境变量或编辑对应 .env，改为随机长字符串，例如：
  [config]   SECRET_KEY=<刚生成的 64 位十六进制随机串>
  [config] （上面这行是本机刚生成的随机密钥，可直接复制粘贴）
  ```
- 随即 `raise SystemExit(1)` 终止进程。

两个实用结论：

1. 通过 `run.py` / `teacher-desk` / `python -m app.cli` 启动时，CLI 先执行 `ensure_runtime_env` 再导入 `app.core.config`，所以无 `.env` 时首次会自动生成强随机密钥、直接通过守卫；只有手动把 `.env` 改成弱值/空值（或 shell 环境变量 `SECRET_KEY` 设成弱值覆盖了 `.env`）才会被拒绝。**排查守卫报错时也要检查 shell 里是否残留了 `SECRET_KEY` 进程环境变量**（它会覆盖 `.env` 里刚改好的强密钥）。
2. 如果绕过 CLI 直接执行 `uvicorn app.main:app`（或多 worker `uvicorn app.main:app --workers 4`），**不会经过 `ensure_runtime_env`**：若目录下没有 `.env` 且环境变量未设强 `SECRET_KEY`，import `app.core.config` 时就会直接触发守卫退出！因此直接 uvicorn 启动前必须先运行一次 `python run.py --init-only`（或设好环境变量）。手工生成密钥命令：

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

### 4.4 切换到 PostgreSQL（生产建议）

SQLite 适合个人体验、单机或低并发局域网使用；多人在线同时读写建议 PostgreSQL 14+。

用 `psql`（或 pgAdmin）以超级用户连接后执行建库建用户 SQL：

```sql
CREATE USER ddclass_user WITH PASSWORD 'your_password';
CREATE DATABASE ddclass OWNER ddclass_user;
```

> 密码建议仅使用字母、数字与安全的符号组合，**避免 `$` 和单/双引号**：`python-dotenv` 解析 `.env` 时 `$` 可能触发变量插值或解析歧义，引号不配对也会被当作包裹符吞掉，导致 `DATABASE_URL` 实际值与你预期不符。若密码确需特殊字符，使用 URL 百分号编码或正确加引号并避免 `$` 插值，最简单稳妥的做法是换不含 `$` 与引号的强随机密码。

在 `.env` 中修改（或设同名进程环境变量）：

```ini
DATABASE_URL=postgresql://ddclass_user:your_password@127.0.0.1:5432/ddclass
```

SQL 元素与 `DATABASE_URL` 片段对照表：

| SQL 中创建/指定的项 | 在 `.env` `DATABASE_URL` 中的对应片段 | 示例 |
|---|---|---|
| 用户名 `ddclass_user` | `postgresql://<用户名>:` | `postgresql://ddclass_user:` |
| 密码 `your_password` | `postgresql://ddclass_user:<密码>@` | `...:your_password@...` |
| 主机 / 端口（PostgreSQL 默认 5432） | `...@<主机>:<端口>/...` | `@127.0.0.1:5432/`（本机；远程改为 PG 服务器内网 IP） |
| 数据库名 `ddclass` | `.../<数据库名>`（末尾无多余斜杠） | `.../ddclass` |
| SQLite 对比 | `sqlite:///<posix绝对路径>` 或 `sqlite:///<相对路径>` | 自动生成为 `sqlite:///D:/.../ddclass.db` 形式 |

修改后**完全重启后端**。表结构无需手工创建：CLI 启动时的 `init_database` 会按 ORM 建表或执行 Alembic 迁移（幂等），已有同名表与业务数据不会被破坏；只有显式加 `--reset-db` 才会删表清库重建（危险）。

---

## 五、数据库初始化、种子、CLI 参数与启动入口

### 5.1 `init_database` 建表与迁移逻辑（`app/bootstrap.py`）

CLI 在解析完参数、生成/确认 `.env` 并绑定环境变量后才导入 `app.core.config` 与 `app.bootstrap`，先执行 `init_database(...)`：

1. **目标数据库 URL 确定**（`_resolve_database_url`）：
   - 显式传入 `database_url`（CLI 传入它刚用新鲜 `Settings()` 解析出的 `DATABASE_URL`）→ 直接用；
   - 显式 `data_dir` 且未给 `database_url` → 用 python-dotenv `dotenv_values` 读目标 dotenv（`env_file` 或 `<data_dir>/.env`）的 `DATABASE_URL`，缺省回退 `sqlite:///<data_dir>/ddclass.db`（不读进程残留 `os.environ['DATABASE_URL']`）；
   - `data_dir=None`（编程式默认调用）→ 新建 `Settings().DATABASE_URL`。
   - 为本次初始化创建独立的 SQLAlchemy engine（SQLite 显式带 `check_same_thread=False`）与 Session，结束时 `dispose()`，不占用全局 engine。
2. **`--reset-db`（`reset=True`）**：先执行 `Base.metadata.drop_all`（删除全部 ORM 表）并 `DROP TABLE IF EXISTS alembic_version`。**这是清空所有业务数据的危险操作**。
3. **Alembic 状态判定与迁移**（使用程序化 `AlembicConfig()`，`config_file_name=None`，`script_location` 指向包内 `app/alembic`，**不依赖外部 `alembic.ini`**，因此 wheel 安装后同样可用；迁移脚本目录随 wheel `package-data` 打包）：
   - 若存在 `alembic_version` 表，且其中记录的版本号在当前包内 Alembic `ScriptDirectory` 已知 revision 集合内（状态 `"managed"`）→ 执行 `alembic upgrade head`（增量升级表结构）。
   - 否则（无 `alembic_version` 表，或版本号无法识别，状态 `"legacy"`）→ 若表存在但版本号无法识别先清空 `alembic_version` 行；执行 `Base.metadata.create_all` 对齐当前 ORM 模型（缺啥表建啥表，不删除已有表/列数据）→ 执行 `alembic stamp head` 登记当前迁移版本。
   - 迁移期间临时设置 `ALEMBIC_DATABASE_URL` 指向目标库，`finally` 恢复原环境变量值。SQLite 迁移自动启用 `render_as_batch`。

### 5.2 种子内容精确清单（全部幂等，只补缺不覆盖已有值）

| 种子项 | 触发条件 | 具体内容与跳过/幂等规则 |
|---|---|---|
| **13 个标准科目底表** | **始终执行**（即使 `--no-seed` 也补齐） | 8 个计分科目：`语文`、`数学`、`英语`、`生物`、`地理`、`道德与法治`、`历史`、`体`；5 个仅等级科目：`音`、`美`、`信`、`口`、`书`。按科目 `name` 判断，已存在的名字不重复插入 |
| **默认系统设置键** | **始终执行**（`seed_default_settings`，即使 `--no-seed`） | 补齐缺失的默认系统设置键；已存在的键（含用户自定义过的值）绝不覆盖 |
| **默认用户账号** | `seed_defaults=True`（默认，即未传 `--no-seed`） | 管理员 `admin` / 密码 `admin123`（real_name `系统管理员`，role `admin`，is_active True）；班主任 `teacher1` / 密码 `123456`（real_name `测试班主任`，role `class_teacher`，is_active True）。按 `username` 查重，已存在则跳过（**不会把改过的密码重置回默认**）。新建账号时打印改密安全提醒 |
| **种子学期** | 同上 | 名称 `2026-2`、year `2026`、`is_active=True`。按名称查重 |
| **种子班级** | 同上 | 名称 `管理班级`、`grade=7`（七年级）。按名称查重；若班级是本次新建且 `teacher1` 的 `class_id` 为空，则把 `teacher1.class_id` 关联到该班 |
| **班级科目配置 `ClassSubject`** | 同上 | 为「管理班级」配置全部 13 个标准科目：`is_teaching=True`；8 个计分科目 `is_score_related=True`，5 个等级科目 `is_score_related=False`。已配置的科目 ID 跳过 |
| **学生与期末成绩（来自 Excel）** | `seed_defaults=True` 且 `with_xlsx=True`（未传 `--no-xlsx`、`--no-seed`） | 查找并解析 `七下期末.xlsx`（规则见 5.3）。缺失或无有效行时**仅打印提示并跳过，不抛异常** |

`--no-seed` 的准确含义（按源码）：跳过的是用户、学期、班级、班级科目和 xlsx 演示种子；**表结构创建、Alembic upgrade/stamp head、13 标准科目底表和默认系统设置键仍然保证完成**（另外 `app/main.py` `create_app()` 被导入时也会再幂等执行 `create_all`、标准科目补齐与默认系统设置补齐）。

### 5.3 `七下期末.xlsx` 的查找顺序、日期与跳过逻辑

- 文件性质：包含真实学生姓名与成绩的本地隐私文件，**不在 git 仓库中分发**（`.gitignore` 已忽略 `七下期末.xlsx`），也**绝不打进 wheel、tgz 或验收 zip**。克隆者没有这个文件时自动跳过，不影响系统正常使用。
- 查找路径（`_resolve_xlsx_file`）：
  1. 显式传了 `--xlsx <路径>`：只检查该路径是否为存在的文件；是则用它，**不是则直接视为找不到并跳过**（不再回退其他目录）。
  2. 未传 `--xlsx`：按顺序检查第一个存在的文件：
     - `<data_dir>/七下期末.xlsx`（若调用时 `data_dir` 非空；编程式 `data_dir=None` 时则为 `<Path.cwd()>/七下期末.xlsx`）；
     - 源码仓库根目录回退：`Path(app/bootstrap.py).resolve().parent.parent / "七下期末.xlsx"`（源码树下即仓库根；安装 wheel 到 site-packages 时该位置通常不存在文件，自然跳过；绝不从 wheel 包内嵌资源读 xlsx）。
- 表格读取要求（`openpyxl` `read_only=True, data_only=True`，读第一个 sheet）：首行表头需包含 **`学号`**、**`姓名`** 列，计分科目列名与上面 8 个计分科目名匹配；跳过姓名空行，分数只收集数值型（int/float）单元格。
- 导入幂等与口径常量（`app/bootstrap.py`）：
  - 学生按 `student_no`（学号）幂等：班级内已存在该学号则跳过该学生插入（无学号则每次按空学号处理逻辑插入——建议 Excel 提供规范学号）。
  - 成绩只在**该班级在该学期当前成绩条数 `count == 0`** 时写入；若已有任何成绩记录，打印 `已有 N 条成绩，跳过成绩种子` 防止重复导入。
  - 写入成绩固定字段：`exam_type = "期末考试"`、`exam_date = 2026-06-30`（`date(2026, 6, 30)`）、`semester = "2026-2"`、每科分值取 Excel 对应数值。
- 想彻底关闭 xlsx 种子：加 `--no-xlsx`（或连同 `--no-seed`）。只想初始化不导演示用户班级：用 `--init-only --no-seed --no-xlsx`。

### 5.4 `data_dir` 默认值差异（`run.py` vs `teacher-desk`）与静态目录解析

| 启动方式 | 默认 `data_dir`（未传 `--data-dir` 时） | 默认 `.env` 位置 | 默认 SQLite 文件位置 |
|---|---|---|---|
| `python run.py` | **仓库根目录**（`run.py` 显式传 `default_data_dir=Path(__file__).resolve().parent`） | `<仓库根>/.env`（或 `--env-file` 指定处） | `.env` 未指定 `DATABASE_URL` 时为 `<仓库根>/ddclass.db` |
| `teacher-desk`（wheel 安装后的 console script，入口 `app.cli:main`） | **当前工作目录 `Path.cwd()`** | `<当前工作目录>/.env` | `<当前工作目录>/ddclass.db` |
| `python -m app.cli` | **当前工作目录 `Path.cwd()`** | `<当前工作目录>/.env` | `<当前工作目录>/ddclass.db` |

优先级：`--data-dir` 显式参数 > 入口传入的 `default_data_dir`（`run.py` 的仓库根） > `Path.cwd()`。

实践建议：

- 生产用 `teacher-desk` 时，由于默认 `data_dir` 是 cwd，建议**始终显式传 `--data-dir`** 或固定服务工作目录，避免从不同目录启动生成多份 `.env` 和多个 `ddclass.db` 而误以为数据丢失。例如：`teacher-desk --data-dir /var/lib/teacher-desk`（首次会在 `/var/lib/teacher-desk/.env` 生成随机密钥和指向该目录 `ddclass.db` 的 `DATABASE_URL`）。
- 也可先 `cd` 到固定数据目录再运行 `teacher-desk`（效果相同）。

**静态资源目录解析（`app/main.py` `_resolve_static_dirs` 与 `create_app`）**：

1. 静态根 `base` 取值：显式 `create_app(static_dir=...)`（非 `None` 且非 `False` 时，CLI 非 `--reload` 模式会把 `args.static_dir` 传进来）> 环境变量 `TEACHER_DESK_STATIC_DIR` > 包内默认目录 `Path(app.main.__file__).resolve().parent / "static"`（wheel 内即 `site-packages/app/static`）。
2. 目录内布局识别：
   - 若 `<base>/web/index.html` 存在 → 教师端目录取 `<base>/web`（规范内嵌布局：`static/web` + `static/parent`）；否则兼容扁平布局取 `<base>` 本身（即 `<base>/index.html`）。
   - 家长端目录始终取 `<base>/parent`（期望 `<base>/parent/index.html`）。
3. 是否启用 UI：
   - 当 `static_dir is False`（CLI `--no-ui` 非 reload 时传入）或环境变量 `TEACHER_DESK_NO_UI`（strip 后小写）属于 `{"1", "true", "yes", "on"}` → `ui_enabled=False`，不挂载任何 SPA，`GET /` 返回 JSON `{"message": "班级管理系统 API", "status": "running"}`。
   - `ui_enabled=True` 时仍**按文件存在性挂载**：`<web>/index.html` 存在才把教师端 SPA 挂载到 `/`，`<parent>/index.html` 存在才把家长端 SPA 挂载到 `/parent`；缺失对应 `index.html` 就不挂载对应 SPA（此时访问 `/` 回 JSON，访问 `/parent/...` 因被教师端保留前缀保护而返回 JSON 404）。
4. SPA 回退与 404 规则（`app/core/spa.py`）：
   - 真实存在的静态文件直接返回。
   - 挂载 `/` 的教师端保留首段前缀：`api`、`docs`、`redoc`、`openapi.json`、`health` 以及 `parent`（还有 `/parent` 未挂载时父级请求也不会被教师端 HTML 吞掉）。这些前缀下的未知路径返回 **404 JSON** `{"detail": "Not Found"}`。
   - `assets/` 下缺失的文件、`..` 路径穿越片段、最后一段含 `.`（带文件扩展名）的请求路径一律返回 **404 JSON**，不 fallback 到 `index.html`。
   - 其余无扩展名的前端路由路径（如 `/login`、`/dashboard`、家长挂载下的 `scores` 等）fallback 到所属 SPA 的 `index.html`。`/parent`（无尾斜杠）也能命中挂载并进入正常 StaticFiles 重定向/响应。

### 5.5 CLI 参数完整表（`run.py` / `teacher-desk` / `python -m app.cli` 通用）

`app/cli.py` 先执行 `argparse` 解析（`--help` / `--version` 在这一步直接退出，**零文件副作用、不需要 `.env`**），然后才准备 `.env`、初始化数据库和启动服务：

| 参数 | 取值 | 默认 | 作用说明 |
|---|---|---|---|
| （无参数） | — | — | 确保 `.env`（缺失/空则生成）→ 数据库建表/迁移与幂等种子 → 启动服务 |
| `--host` | 地址字符串 | 无（取 `Settings.BACKEND_HOST`，默认 `0.0.0.0`） | 本次启动临时覆盖监听地址（不写回 `.env`） |
| `--port` | 整数端口 | 无（取 `Settings.BACKEND_PORT`，默认 `8001`） | 本次启动临时覆盖监听端口（不写回已有 `.env`；若 `.env` 本次首次生成，生成值会带上 `--port` 值，否则生成 8001） |
| `--reload` | 开关 | 关 | 开发热重载：`uvicorn.run("app.main:app", host=..., port=..., reload=True)`，监视 `.py` 文件；`.env` 修改仍需手动重启。默认启动（不加此参）在 `create_app(static_dir=...)` 后直接 `uvicorn.run(application, ...)` |
| `--init-only` | 开关 | 关 | 完成 `.env` 生成确认与 `init_database` 后立即返回退出码 `0`，**不启动 uvicorn，也不拉起 cpolar 隧道**（即使在公网模式下） |
| `--reset-db` | 开关 | 关 | **危险**：初始化时先 `drop_all` 删除全部表并删 `alembic_version` 再重建，清空全部业务数据。切勿用于日常升级 |
| `--no-xlsx` | 开关 | 关 | 初始化时跳过 `七下期末.xlsx` 学生与成绩种子（其余种子按 `--no-seed` 规则照常） |
| `--data-dir` | 目录路径 | 见 5.4 表 | 指定运行数据目录（决定默认 `.env` 与 SQLite 位置），具有强数据隔离语义（目标目录的 DB 优先于进程 env `DATABASE_URL`） |
| `--env-file` | 文件路径 | 无（用 `<data_dir>/.env`） | 指定 dotenv 文件路径（`expanduser().resolve()`）：传给 `ensure_runtime_env` 确保存在，并通过 `TEACHER_DESK_ENV_FILE` 让后续 `Settings()` 优先加载它。优先级高于 `<data_dir>/.env` |
| `--xlsx` | 文件路径 | 无（自动查找） | 指定用于种子导入的期末成绩 xlsx 路径；若该路径不存在则打印跳过提示，不回退查找其他路径 |
| `--no-seed` | 开关 | 关 | 跳过用户/学期/班级/班级科目/Excel 等演示种子（仍建表、升级/登记 Alembic head，并补齐 13 标准科目与默认系统设置） |
| `--no-ui` | 开关 | 关 | 仅提供 API，不托管 SPA 静态页面（设 `TEACHER_DESK_NO_UI=1`，非 reload 时 `create_app(static_dir=False)`），`GET /` 返回 JSON |
| `--static-dir` | 目录路径 | 无（取 `TEACHER_DESK_STATIC_DIR` 或包内 `app/static/`） | 指定自定义前端静态资源根目录（`expanduser().resolve()`，设 `TEACHER_DESK_STATIC_DIR` 并传给 `create_app(static_dir=...)`）。与 `--no-ui` 同时给时 `--no-ui` 生效不挂 UI |
| `--public` | 开关 | 关 | 本次启动临时开启 cpolar 公网隧道，等效于 `PUBLIC_ACCESS=true`（不写回 `.env`；`CPOLAR_AUTHTOKEN` 仍需配置） |
| `--version` | 开关 | — | 打印 `teacher-desk <__version__>`（当前 `teacher-desk 2.0.0`）后退出，零副作用 |
| `--help` / `-h` | 开关 | — | 打印参数帮助并退出，零副作用 |

CLI 启动后 uvicorn 运行包在 `try ... finally` 中，`finally` 调用 `_stop_public_tunnels(public_procs)`（无论正常停止还是异常退出都会尝试清理隧道子进程）。

---

## 六、默认账号、访问入口与改密提醒

### 6.1 各部署形态下的入口与凭证对照

| 部署形态 | 教师端入口 | 家长端入口 | Swagger / OpenAPI |
|---|---|---|---|
| Vite 三端口开发（`npm run dev`） | `http://<SERVER_IP>:3000/` | `http://<SERVER_IP>:5174/` | `http://<SERVER_IP>:8001/docs`（OpenAPI JSON 在 `/openapi.json`） |
| wheel 单端口（`teacher-desk`） | `http://<主机>:8001/` | `http://<主机>:8001/parent/`（注意末尾 `/`；`/parent` 也可进入重定向流程） | `http://<主机>:8001/docs` |
| 源码单端口（`python run.py` 且已放好 `app/static/` 产物） | `http://<主机>:8001/` | `http://<主机>:8001/parent/` | `http://<主机>:8001/docs` |
| Nginx 独立静态托管（见第八章方案 b） | `http(s)://<域名>/` | `http(s)://<域名>/parent/` | 若反代了 `/docs` 与 `/openapi.json` 则同域名 `/docs`，否则直接访问内网后端 `:8001/docs` |

凭证：

- 初始种子账号（仅在对应用户名不存在时创建）：
  - 管理员：`admin` / `admin123`（role `admin`）
  - 班主任：`teacher1` / `123456`（role `class_teacher`）
- 家长端：免登录，使用 **8 位家长码**查询（在教师端「学生管理」为学生生成/查看家长码；家长码接口本身有严格限流与吊销机制）。

**首次部署后请立即修改默认密码**：

- 修改自己的密码：登录后右上角头像 →「个人中心」，验证旧密码后设置新密码。
- 管理员重置他人密码：管理员在「用户管理」编辑或点击「重置密码」（生成 10 位随机临时密码，见 FAQ 11）。
- 若默认密码已经改过，重复执行 `init_database` / 重启服务**不会**把密码重置回 `admin123`（按用户名查重跳过）。

---

## 七、局域网访问、`SERVER_IP` 与 Windows 防火墙

### 7.1 `SERVER_IP` 的真实语义

1. **启动横幅提示**：`app/cli.py` 打印形如：
   ```text
   ========================================================
   [run] Teacher Desk 监听地址: http://0.0.0.0:8001
   [run] 本机/局域网入口（SERVER_IP=192.168.1.100）: http://192.168.1.100:8001/
   [run] 家长端入口: http://192.168.1.100:8001/parent/
   ========================================================
   ```
   （`--no-ui` 时改为打印仅 API 模式健康检查地址 `http://<ip>:<port>/health`。）
2. **默认 CORS 来源之一**：`app/main.py` `_build_cors_origins()` 把 `{app_settings.SERVER_IP, "localhost", "127.0.0.1"}` 中的非空主机与 `{FRONTEND_PORT, PARENT_PORT}` 拼成 `http://host:port` 集合（去重排序），再并入 `CORS_ORIGINS` 逗号分隔的额外来源。CORS 中间件 `allow_credentials=True`、`allow_methods=["*"]`、`allow_headers=["*"]`。
   - 单端口模式页面和 API 同源，浏览器根本不触发跨域 CORS；默认 CORS 主要服务开发时 Vite（3000/5174）跨端口直连或自定义额外来源的场景。
3. **不影响监听地址，也不改变前端代理回环目标**：监听地址由 `BACKEND_HOST` 决定（默认 `0.0.0.0`）；Vite dev `/api` 代理目标默认取 `http://127.0.0.1:<BACKEND_PORT>`（本机回环），不随 `SERVER_IP` 变化。

因此**换办公地点 / 局域网 IP 变化时**：

1. `ipconfig` 查看本机新的 IPv4 地址；
2. 只改 `.env` 中 `SERVER_IP=<新局域网IP>`（若 `.env` 里原来是 `127.0.0.1` 或 `localhost` 也一并改成局域网 IPv4）；
3. **完全停止并重启后端**（`.env` 不触发热重载）；若其他设备还要通过 `3000`/`5174` 访问开发 Vite，确认前端 host 为 `0.0.0.0`（默认即是）并重启对应前端使其读取最新配置；
4. 其他设备使用 `http://<新IP>:<端口>` 访问。注意单端口模式统一用 `8001` 端口访问两个端（教师 `/`、家长 `/parent/`），不要再用 `3000`/`5174`。

### 7.2 Windows 防火墙放行与端口排查

局域网其他设备无法访问时，以**管理员身份**打开 PowerShell 添加入站规则（按实际形态放行需要的端口即可，公网服务器不要对公网放行这些内部端口）：

```powershell
# 后端（单端口模式下连同教师端、家长端页面一起从这里访问，放行这一条即可）
netsh advfirewall firewall add rule name="Teacher-Desk-Backend" dir=in action=allow protocol=TCP localport=8001

# 仅开发 Vite 三端口模式需要局域网直接访问两个 Vite 时再执行下面两条：
netsh advfirewall firewall add rule name="Teacher-Desk-Web-Dev" dir=in action=allow protocol=TCP localport=3000
netsh advfirewall firewall add rule name="Teacher-Desk-Parent-Dev" dir=in action=allow protocol=TCP localport=5174

# 如需撤销上面三条规则（示例）：
# netsh advfirewall firewall delete rule name="Teacher-Desk-Backend"
# netsh advfirewall firewall delete rule name="Teacher-Desk-Web-Dev"
# netsh advfirewall firewall delete rule name="Teacher-Desk-Parent-Dev"
```

也可以在「Windows 安全中心 → 防火墙和网络保护 → 高级设置 → 入站规则 → 新建规则 → 端口 → TCP → 特定本地端口」图形界面添加。

端口占用与残留进程清理（Windows）：

```powershell
# 查看某端口被哪个 PID 监听（看 LISTENING 行最后一列）
netstat -ano | findstr :8001
netstat -ano | findstr :3000
netstat -ano | findstr :5174

# 结束该 PID 及其整棵子进程树（把 <PID> 换成实际数字）
taskkill /PID <PID> /T /F
```

> Windows 下若历史上多次启动 uvicorn（尤其未正确关闭的 reloader 多进程）可能出现端口绑定异常或请求打到旧进程上、路由行为不可预测。遇到“改了代码完全没反应/行为诡异”先按上面步骤确认只有一个预期的后端进程在监听目标端口。

---

## 八、公网临时访问（cpolar 内网穿透，2.0 单端口隧道）

默认系统仅供本地 / 局域网访问。若需要让**不在同一局域网**的用户临时测试，可使用内置的 cpolar 开关，无需公网 IP、无需路由器端口映射。

> **2.0 与旧版的核心区别（务必阅读）**：旧版分别为两个前端端口建立两条隧道、后端端口不经隧道；**2.0 单端口架构下只为后端服务端口（`target_port`）建立 1 条隧道**（源码注释：“单端口架构下隧道直接映射后端端口”），因为教师 SPA、家长 SPA 和 `/api` 都已经在后端同一端口上。

### 8.1 原理与安全边界

```text
远程用户浏览器
    │  HTTPS（cpolar 随机公网域名）
    ▼
cpolar 公网边缘节点
    │  内网穿透隧道（仅 1 条，映射本机后端端口 target_port，默认 8001）
    ▼
本机 FastAPI 后端进程（0.0.0.0:8001 或 127.0.0.1:8001，隧道客户端在本机连它）
    ├─ GET /            → 教师端 SPA（需内嵌静态产物存在）
    ├─ GET /parent/...  → 家长端 SPA（需内嵌静态产物存在）
    ├─ /api/*           → 业务 API
    ├─ /docs, /openapi.json → API 文档与 OpenAPI（也随同一端口一起暴露）
    └─ /health          → 健康检查
    ▼
本机 SQLite 文件 / 数据库服务（数据库本身绝不直接暴露给公网）
```

安全边界与前提：

- **隧道只映射后端 1 个端口**：本地开发模式的 Vite `3000`/`5174` 不会被这条隧道直接映射。要让远程用户通过公网地址正常打开教师端和家长端页面，**后端必须处于单端口 SPA 托管状态**，即安装 wheel 后用 `teacher-desk` 运行（推荐），或源码树已在 `app/static/` 准备好内嵌 `web`/`parent` 产物。
  - 如果 `python run.py` 时 `app/static/` 没有内嵌页面，隧道虽能连通 8001，但公网打开 `/` 只会看到 API JSON、`/parent/` 会 404！
- **不是“后端不对公网开放”**：2.0 隧道映射的就是后端端口，因此后端 `/docs`、登录接口和全部 API 都会随页面一起通过这个公网地址可达。数据库监听端口（5432 等）和本机其他端口不在隧道中，不直接暴露。
- **访问控制靠系统自身认证与权限**：公网随机 URL 本身不设额外访问口令，不要发给无关人员；使用前确认已修改默认密码、设置强 `SECRET_KEY`，并关闭不必要的账号权限。
- `PUBLIC_ACCESS=true` 只是**额外增加**公网入口，不影响本地和局域网原有访问方式。建议公网测试时后端监听默认 `0.0.0.0` 或回环均可（cpolar 进程跑在本机，连本机后端端口即可）。

### 8.2 使用步骤

1. **注册并获取 authtoken**（一次性）：到 [cpolar 官网](https://www.cpolar.com) 注册账号，登录 [cpolar 后台](https://dashboard.cpolar.com) 在「验证」页面复制你的 authtoken。
2. **准备 `cpolar.exe`**：`cpolar.exe` **不随仓库、wheel 或验收包分发**（`tools/cpolar/` 已被 `.gitignore` 忽略，二进制不入库也不进包）。从 [cpolar 下载页](https://www.cpolar.com/download) 下载 Windows 便携版。
   - 推荐放置位置或加入 PATH（查找顺序见下方 8.3），源码用户放仓库 `tools/cpolar/cpolar.exe` 即可。
3. **配置 `.env`（根目录 `.env` 或 `--data-dir` 对应 `.env`）**：

   ```ini
   PUBLIC_ACCESS=true
   CPOLAR_AUTHTOKEN=<粘贴你的 authtoken>
   ```

   也可以只在单次启动加 `--public` 临时开启（等效于 `PUBLIC_ACCESS=true`，不改 `.env`），但 `CPOLAR_AUTHTOKEN` 仍需在 `.env` 或环境变量中提供。

4. **以单端口托管方式重启后端**（推荐直接 wheel）：

   ```bash
   # 方式 A（推荐）：安装好的 wheel，数据目录独立
   teacher-desk --data-dir <你的数据目录>

   # 方式 B：源码树（需先确认 app/static 下有内嵌页面产物，否则公网只能看到 API JSON）
   python run.py
   ```

5. **查看控制台公网地址**：留意 `[public]` 开头的输出（后台守护线程异步读取 cpolar stdout，通常几秒内出现）：

   ```text
   [public] 公网访问模式已开启（PUBLIC_ACCESS=true 或 --public，测试完请及时关闭）
   [public] 公网地址: https://xxxx.r6.cpolar.top
   ```

   隧道先于 uvicorn 拉起（`app/cli.py` 在 `try/uvicorn.run` 之前调用 `_start_public_tunnels`），刚打印出地址后的 1～2 秒若后端还没绑定完端口，公网偶发 502 稍等重试即可。把打印出的 **`https://...`** 地址发给远程测试人员（教师端打开 `https://<随机域名>/`，家长端打开 `https://<随机域名>/parent/`）。

6. **测试完毕及时关闭**：把 `.env` 的 `PUBLIC_ACCESS` 改回 `false`（或下次启动不带 `--public`）并**完全重启后端**，减少公网暴露时间。

### 8.3 `cpolar.exe` 查找顺序与实际启动行为（`app/cli.py` 源码）

候选可执行文件按以下顺序逐个检查，**取第一个 `os.path.exists(p)` 为 True 的候选**（找到即停止收集后续候选）：

| 优先级 | 候选位置 | 说明 |
|---|---|---|
| 1 | `shutil.which("cpolar")` | **PATH 中能找到的 `cpolar` 最优先**（若你安装了正式版到 PATH，优先用它） |
| 2 | `Path(app/cli.py).resolve().parent.parent / "tools" / "cpolar" / "cpolar.exe"` | `app` 包的上级目录下 `tools/cpolar/cpolar.exe`：源码运行时即**仓库根** `tools/cpolar/cpolar.exe`；wheel 装进 site-packages 时对应 `<site-packages>/tools/cpolar/cpolar.exe`（通常不存在） |
| 3 | `Path.cwd() / "tools" / "cpolar" / "cpolar.exe"` | **启动进程时当前工作目录**下的 `tools/cpolar/cpolar.exe` |
| 4 | `C:\Program Files\cpolar\cpolar.exe` | Windows 安装版默认目录 |
| 5 | `C:\Program Files (x86)\cpolar\cpolar.exe` | Windows 32 位安装目录 |

找到可执行文件后的流程细节：

- 任一环节不满足时**只打印警告并返回空列表 `[]`，后端照常本地启动（不会让整个后端崩溃）**：
  - 5 个位置都没找到：`[public] 警告: 未找到 cpolar（已尝试 PATH、tools\cpolar\cpolar.exe 及默认安装目录）`
  - 找到了但 `CPOLAR_AUTHTOKEN` 为空：`[public] 警告: CPOLAR_AUTHTOKEN 为空，跳过公网隧道（仅本地启动）`
- 先运行子进程 `cpolar authtoken <token>`（`capture_output=True, text=True`）把 token 写入 cpolar 本地配置；返回码非 0 打印警告 `cpolar authtoken 配置失败: <stdout或stderr>`，仍继续尝试启动隧道。
- 用 `subprocess.Popen([cpolar, "http", str(target_port), "-log", "stdout", "-log-level", "INFO"], stdout=PIPE, stderr=STDOUT, text=True, encoding="utf-8", errors="replace")` 启动**一条** HTTP 隧道，`target_port` 为 `port if port is not None else settings_obj.BACKEND_PORT`（CLI 传入实际生效的监听 `port`，所以 `--port` 改端口时隧道会自动跟随新端口）。
- 守护线程逐行读取 stdout：只处理包含 `"Tunnel established at"` 或 `"->"` 的行，从中用正则提取 `https?://...` URL，**去重后**逐条打印 `[public] 公网地址: <url>`（http 与 https 两个映射地址可能先后出现，优先把 https 发给用户）。若循环结束时一个 URL 都没捕获到且子进程已退出（`proc.poll() is not None`），打印 `[public] 警告: 公网隧道已退出（请检查 authtoken / 隧道额度）`。

### 8.4 cpolar 免费版限制表

| 事项 | 说明 |
|---|---|
| 公网地址随机 | **每次重启隧道都会变化**（重发新 URL 给测试者）；固定二级域名需购买付费套餐 |
| 带宽限速 | 免费版约 **1Mbps**，表单/查询文字操作流畅，首次加载打包后的前端 JS/CSS 资源稍慢属正常现象 |
| 隧道数量 | 免费账号最多 **4 条隧道**；2.0 本项目自身只占 **1 条**（旧版占 2 条的说法已过时）。同一账号在别处开的客户端或残留隧道也会占用额度 |
| 传输加密 | cpolar 提供 `https://` 公网地址，建议发给用户 https 形式（后端到浏览器之间的公网段由 cpolar 终结 TLS） |
| 本地访问兼容 | `PUBLIC_ACCESS=true` 时本地与局域网访问照常可用，只是额外多了公网入口 |
| 安全建议 | 开启公网前确认已改 `admin`/`teacher1` 默认密码、`SECRET_KEY` 为强随机值；知道公网 URL 的人都能访问到登录页与 API 文档；测试完立即关 `PUBLIC_ACCESS=false` |

### 8.5 公网模式故障排查

- **控制台完全没有 `[public]` 输出**：
  - 检查 `.env` 里 `PUBLIC_ACCESS` 是否写成了 `true`（不要加引号写成带空格的怪值）且确实重启的是这份 `.env`（注意 `TEACHER_DESK_ENV_FILE` / `--env-file` / `--data-dir` 指向的是哪份文件）；或启动时是否带了 `--public`。
  - 确认启动命令**没有**带 `--init-only`（init-only 完成初始化就退出，根本不会进入建隧道步骤）。
- **只有 `[public] 公网访问模式已开启` 或告警，没有公网地址**：
  - `未找到 cpolar` → 按 8.3 表放置 `cpolar.exe` 或加入 PATH（注意第 2 优先级相对的是 `app` 包上级而非一定是 cwd，源码放仓库根 `tools/cpolar/cpolar.exe` 没问题；wheel 运行时也可放到 cwd 的 `tools/cpolar/` 或加 PATH）。
  - `CPOLAR_AUTHTOKEN 为空` → 填 token 后重启。
  - `authtoken 配置失败` / `公网隧道已退出（请检查 authtoken / 隧道额度）` → token 复制错误或失效（去 dashboard 重新复制完整 token，前后不要有空格）；或免费版隧道额度占满（登录 dashboard.cpolar.com 关闭闲置隧道/检查账号状态）；也可能是本机网络访问 cpolar 服务器受阻。
  - 稍等几秒：守护线程异步打印，启动瞬间还没输出不代表失败。
- **公网地址打开报 502 / Bad Gateway**：
  - 本机后端没启动成功或启动后崩了：检查本机 `http://127.0.0.1:8001/health` 是否通，查看后端控制台错误（隧道进程独立运行，后端一停隧道就会持续 502）。
  - 若你自己手动另开了 `cpolar http ...` 指错端口（例如指到了 3000 而 3000 没跑），关掉手动隧道，用系统内置单端口映射（指向后端实际端口）。
- **公网地址返回 403 `Blocked request: This host ... is not allowed`**：
  - 这是 **Vite dev server 的 Host 校验**拦截（只会在流量经过 Vite 时发生；内置隧道直连后端 8001 不会经过 Vite，但若你手工把额外隧道指到 Vite 端口或用 cpolar 配了指向 Vite 的隧道会遇到）。
  - `apps/web/vite.config.ts` 与 `apps/parent/vite.config.ts` 的 `server.allowedHosts` 已内置 `['.cpolar.top', '.cpolar.cn', '.cpolar.io']`（前导点表示允许该后缀及所有子域名）。若分配了其他后缀域名，把对应域名或 `'.新后缀'` 加进所用 Vite config 的 `allowedHosts` 数组后重启 Vite。
  - **单端口 FastAPI 静态托管（wheel / `app/static/`）没有 Vite 的 Host 白名单拦截**（FastAPI 未启用 `TrustedHostMiddleware`），cpolar 分配任意后缀域名都可直接访问。
- **公网能打开但首页是 JSON 或 `/parent/` 404**：后端没有用内嵌 SPA 模式跑起来（缺 `app/static/web/index.html` 或 `app/static/parent/index.html`）。改用 wheel `teacher-desk`，或准备好内嵌静态目录后重启。
- **远程用户登录后又跳回登录页**：
  - 先看是否 token 过期（默认 24h）或浏览器 localStorage 残留旧会话：清理 localStorage 后重新登录。
  - 若刚登录几分钟内反复发生：检查**服务器本机系统时间与日期是否准确**（JWT 按 `datetime.utcnow()` 计算过期时间，系统时钟严重偏移会导致令牌刚签发就被判定过期/尚未生效或校验异常）；本机/客户端时区不影响 UTC 比较，但时钟快慢会影响。

### 8.6 隧道清理与残留处理

- `app/cli.py` 在 `try` 块中运行 `uvicorn.run(...)`，`finally` 调用 `_stop_public_tunnels(public_procs)`，对每个记录下来的 `cpolar` `Popen` 对象调用 `p.terminate()`：
  - 正常 `Ctrl+C` 退出 uvicorn（或 uvicorn 正常返回）会走到该 `finally`，自动结束本次拉起的 cpolar 子进程。
  - 局限：`_stop_public_tunnels` 只对直接拉起的子进程调 `terminate()`（不遍历杀系统里其他 cpolar，也不额外 `wait`）。如果后端是被任务管理器强杀、`taskkill /PID <pid> /F`（没带 `/T` 只杀单进程）、断电或终端窗口被直接关闭，cpolar 子进程可能残留继续占用账号隧道额度。

清理方法：

```powershell
# 1. 任务管理器「详细信息」里找到 cpolar.exe 结束任务；或执行（会结束本机所有 cpolar.exe）：
taskkill /IM cpolar.exe /F
```

> `taskkill /IM cpolar.exe /F` 按映像名结束**本机所有** cpolar 进程——如果这台机器同时还在用 cpolar 跑其他项目的隧道，请先确认或改用 `taskkill /PID <指定cpolar的PID> /F` 精准结束。

---

## 九、生产 Nginx 部署（两种形态，完整可粘贴配置）

### 9.1 方案 A（推荐）：wheel 单端口 + Nginx 全量反代到 `127.0.0.1:8001`

架构：`浏览器 ──HTTPS(443)──► Nginx（TLS 终结）──HTTP 反代──► 127.0.0.1:8001（teacher-desk 单进程）`。

**1. 安装 wheel 并准备数据目录**

```bash
# 在服务器（Linux 示例）创建专用运行环境与数据目录
python3 -m venv /opt/teacher-desk/venv
/opt/teacher-desk/venv/bin/pip install /path/to/teacher_desk-2.0.0-py3-none-any.whl
mkdir -p /var/lib/teacher-desk

# 首次先做一次初始化（生成带强随机 SECRET_KEY 的 .env、建表迁移；默认写 SQLite 到 /var/lib/teacher-desk）
/opt/teacher-desk/venv/bin/teacher-desk --init-only --no-xlsx --data-dir /var/lib/teacher-desk
```

编辑 `/var/lib/teacher-desk/.env`：改强 `SECRET_KEY`（已自动生成可保留）、生产改 `DATABASE_URL` 为 PostgreSQL、`PUBLIC_ACCESS=false`、按需要设 `SERVER_IP` / `CORS_ORIGINS`（同源反代下 `CORS_ORIGINS` 可留空）。若要生产改用 PostgreSQL，先备份再启动服务让其自动建表/迁移。

**2. systemd 服务示例**（`/etc/systemd/system/teacher-desk.service`，按实际路径调整）：

```ini
[Unit]
Description=Teacher Desk single-port service
After=network.target

[Service]
Type=simple
User=teacherdesk
Group=teacherdesk
WorkingDirectory=/var/lib/teacher-desk
Environment=PYTHONUTF8=1
Environment=PYTHONIOENCODING=utf-8
ExecStart=/opt/teacher-desk/venv/bin/teacher-desk --host 127.0.0.1 --port 8001 --data-dir /var/lib/teacher-desk --no-xlsx
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

说明：

- `ExecStart` 显式 `--host 127.0.0.1` 让后端只监听本机回环，外部流量只能经由 Nginx 进入，安全且不怕防火墙漏配。`--data-dir` 固定数据目录（防止 systemd 工作目录变动产生第二份 `.env`）；`--no-xlsx` 跳过生产环境不需要的本地 Excel 种子（省略也可，找不到文件本来就会跳过）。
- `User=teacherdesk` 需先创建并授权数据目录可写：`useradd -r -s /usr/sbin/nologin teacherdesk && chown -R teacherdesk:teacherdesk /var/lib/teacher-desk`；若担心自动生成的 `.env` 权限，`ensure_runtime_env` 已尝试 `chmod 0o600`。
- 启用：`systemctl daemon-reload && systemctl enable --now teacher-desk`，查看状态 `systemctl status teacher-desk` 与 `journalctl -u teacher-desk -f`。

**3. 完整 Nginx 配置（`/etc/nginx/conf.d/teacher-desk.conf` 或 sites-available）**

下面给出可直接粘贴的 **HTTP 跳转 + HTTPS 主 server** 两个 `server { ... }` 块；若先在内网纯 HTTP 试运行，只保留最后一个 HTTP `server` 块并把监听改为 80 即可（见块内注释）：

```nginx
# HTTP：全部跳转到 HTTPS（纯内网无证书试运行时，可删除本 server 块，并把下方 443 server 的监听改为 listen 80;、删除 ssl_* 与 TLS 配置行）
server {
    listen 80;
    listen [::]:80;
    server_name class.example.com;   # TODO: 改成你的域名或局域网主机名

    return 301 https://$host$request_uri;
}

# HTTPS：终结 TLS，全部路径反代到本机单端口后端
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name class.example.com;   # TODO: 改成你的域名

    ssl_certificate     /etc/nginx/ssl/class.example.com.crt;      # TODO: 改成证书路径
    ssl_certificate_key /etc/nginx/ssl/class.example.com.key;      # TODO: 改成私钥路径
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_session_cache   shared:SSL:10m;
    ssl_session_timeout 10m;

    # 上传 Excel 批量导入等需要大于 Nginx 默认 1m 的请求体上限，避免 413 Request Entity Too Large
    client_max_body_size 50m;

    # 安全响应头（可选，HSTS 确认证书长期有效后再开启）
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    # add_header Strict-Transport-Security "max-age=31536000" always;

    location / {
        # 注意：proxy_pass 不带 URI 尾斜杠（不写 http://127.0.0.1:8001/），原样保留请求 URI（含 /api、/parent/...）
        proxy_pass http://127.0.0.1:8001;
        proxy_http_version 1.1;

        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # 本系统业务接口为常规请求-响应，无 SSE / WebSocket 流式依赖，不需要额外关闭 proxy_buffering 或配 Upgrade 头
        proxy_connect_timeout 30s;
        proxy_read_timeout    120s;
        proxy_send_timeout    120s;
    }
}
```

要点：

- `Host $host` 与 `X-Forwarded-*` 保证后端日志、限流客户端 IP 识别（`ratelimit.py` 优先读 `X-Forwarded-For`）与 `/docs` 正常工作。
- **限流与 XFF 安全细节**：后端 `ratelimit.py` 取 `X-Forwarded-For` 的第一个 IP（`split(",")[0]`）。Nginx 的 `$proxy_add_x_forwarded_for` 是把客户端原有 XFF（若客户端自己伪造了 XFF 头）放在前面再追加真实 IP——如果你的 Nginx 直接对公网开放且担心伪造 XFF 绕过单 IP 维度计数，可以把上面一行改为 `proxy_set_header X-Forwarded-For $remote_addr;`（强制覆盖客户端传入的 XFF 为本机直连对端真实 IP，最干净；系统还有全局每分钟失败预算兜底防护）。
- HTTPS 证书也可用 Let's Encrypt / certbot 自动签发续期；续期后 `systemctl reload nginx`。

### 9.2 方案 B：Nginx 独立静态托管 `apps/web/dist` 与 `apps/parent/dist` + `/api` 反代

适用：希望 Nginx 直接发静态文件、前后端分开构建发布。

**1. 构建两套静态产物（仓库根目录执行）**

- 教师端：base `/`（默认），产物目录 `apps/web/dist`。
- 家长端：**必须以 `VITE_APP_BASE=/parent/` 构建**，产物目录 `apps/parent/dist`。
  - 已核对源码：两个 `main.tsx` 都是 `<BrowserRouter basename={import.meta.env.BASE_URL}>`。设置 `VITE_APP_BASE=/parent/` 后，Vite 的 `base` 变为 `/parent/` → `import.meta.env.BASE_URL` 为 `/parent/` → 浏览器路由 basename 自动变为 `/parent/`，HTML 里 script/css 资源路径变为 `/parent/assets/...`；同时内部 `<Link>`/`<Navigate>` 会带上 `/parent` 前缀（如 `/parent/login`、`/parent/home`）。
  - **不要把根 `.env` 长期写成 `VITE_APP_BASE=/parent/` 然后跑根 `npm run build`**：两个 Vite config 共用 `VITE_APP_BASE` 键，那样教师端也会被打上 `/parent/` base。单独给家长端设置：

```bash
# bash / Linux：
npm run build --workspace=@teacher-desk/web
VITE_APP_BASE=/parent/ npm run build --workspace=@teacher-desk/parent
```

```powershell
# Windows PowerShell：
npm run build --workspace=@teacher-desk/web
$env:VITE_APP_BASE='/parent/'
npm run build --workspace=@teacher-desk/parent
Remove-Item Env:VITE_APP_BASE
```

- API 请求地址不受 `/parent/` base 影响：前端 axios `baseURL` 写死为 `'/api'`（绝对路径），因此家长页面发出的接口请求仍是 `https://<域名>/api/...`，由 Nginx `location /api` 转给后端即可。

**2. 后端以 API 模式运行（或保留文档）**

在服务器 venv 中启动（单进程示例，生产可配 systemd）：

```bash
python run.py --no-ui --host 127.0.0.1 --port 8001
# 或 wheel 安装后：
teacher-desk --no-ui --host 127.0.0.1 --port 8001 --data-dir /var/lib/teacher-desk
```

`--no-ui` 只关闭 FastAPI 的 SPA 托管（`GET /` 返回 JSON），**不影响 `/api/*`、`/docs`、`/openapi.json`、`/health`**。

**3. 完整可粘贴 Nginx `server` 块**（假设部署目录为 `/srv/teacher-desk/web` 与 `/srv/teacher-desk/parent`，满足 `/srv/teacher-desk/web/index.html`、`/srv/teacher-desk/web/assets/...` 和 `/srv/teacher-desk/parent/index.html`、`/srv/teacher-desk/parent/assets/...` 存在——也就是把 `apps/web/dist` 目录里的内容原样放到 `/srv/teacher-desk/web/`，把按 `/parent/` base 构建出的 `apps/parent/dist` 目录内容原样放到 `/srv/teacher-desk/parent/`）：

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name class.example.com;   # TODO: 改成你的域名；HTTPS 证书与跳转按方案 A 同样方式配置即可

    # 上传 Excel 批量导入需要大于默认 1m 的请求体上限
    client_max_body_size 50m;

    add_header X-Content-Type-Options "nosniff" always;

    # 1) API 反代到后端 8001
    # 注意 proxy_pass 末尾绝不能加 "/"：带 URI 时 Nginx 会替换匹配到的 location 前缀，把 /api 剥掉导致后端 404
    location /api {
        proxy_pass http://127.0.0.1:8001;
        proxy_http_version 1.1;

        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_connect_timeout 30s;
        proxy_read_timeout    120s;
    }

    # 2) 可选：健康检查与 API 文档反代（若不想对外暴露 Swagger 可删除后两段）
    location = /health {
        proxy_pass http://127.0.0.1:8001/health;
        proxy_set_header Host $host;
    }
    location /docs {
        proxy_pass http://127.0.0.1:8001;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    location = /openapi.json {
        proxy_pass http://127.0.0.1:8001/openapi.json;
        proxy_set_header Host $host;
    }

    # 3) 家长端：挂载在 /parent/（Nginx 按最长前缀选定 location，/parent/... 不会落到下面的 /）
    location = /parent {
        return 301 /parent/;
    }

    location /parent/ {
        # alias 末尾必须带 /：/parent/login -> /srv/teacher-desk/parent/login
        # try_files 最后参数 /parent/index.html 是 URI，会重新命中本 location 并由 alias 映射到 /srv/teacher-desk/parent/index.html
        alias /srv/teacher-desk/parent/;
        index index.html;
        try_files $uri $uri/ /parent/index.html;
    }

    # 4) 教师端：根路径 / 静态托管 + SPA 深链 fallback
    # root 会把完整 URI 拼在后面，因此 root 指向包含 index.html 的 dist 根目录本身即可
    location /assets/ {
        root /srv/teacher-desk/web;
        try_files $uri =404;
        expires 7d;
        add_header Cache-Control "public, max-age=604800, immutable";
    }

    location / {
        root /srv/teacher-desk/web;
        index index.html;
        try_files $uri $uri/ /index.html;
    }
}
```

配置与缓存说明：

- `location /assets/` 只匹配根路径下的教师端哈希资源 `/assets/...`；家长端资源 URL 以 `/parent/assets/` 开头，最长前缀匹配会命中 `location /parent/`，不会进 `/assets/` 段。两个 `/assets/` 类静态段找不到文件时直接返回 `404`（不回退 HTML），避免 JS 缺失时返回 HTML 触发浏览器 MIME 报错。
- 若希望 `index.html` 不被浏览器强缓存，可在 `location /` 和 `location /parent/` 内加 `add_header Cache-Control "no-cache";`。注意 Nginx 规则：`location` 内部一旦写了任何 `add_header`，外层 `server` 级的 `add_header`（如 `X-Content-Type-Options`）在该 `location` 就不再继承，需要的话把安全头一并写进该 `location`。
- 也可以不复制 dist 目录、直接把 `root`/`alias` 指向源码 checkout 的构建输出目录（如 `.../apps/web` 对应的构建输出目录绝对路径），只要确保目录里就是对应 dist 内容即可。

**为什么方案 B 不会出现教师端 `/index.html` 吞掉 `/parent/...`？**

Nginx 选择 location 时先做最长前缀匹配并选定唯一 location 处理请求，`try_files` 是在**已选定的 location 内部**执行的。因此请求 `/parent/scores` 最长匹配到 `location /parent/`，不会进入 `location /` 的 `try_files`；只有 `/parent` 本身由 `location = /parent` 精确匹配做 301 跳转。

**CORS 在方案 B 中需要配吗？**

- 页面在 `https://class.example.com/` 和 `https://class.example.com/parent/`，API 请求打 `https://class.example.com/api/...`，**同源（协议、域名、端口完全一致）**，不需要配 `CORS_ORIGINS`。
- 只有当静态页面部署在另一个域名（如 `https://web.other.com`）直连后端 API 域名时，才在后端 `.env` 设置 `CORS_ORIGINS=https://web.other.com`（多个来源用英文逗号分隔，写明确源不要依赖 `*`，因为 CORS 开启了 `allow_credentials=True`）。

### 9.3 多 worker uvicorn 部署注意事项

默认 `run.py` 与 `teacher-desk` 使用 `uvicorn.run(...)` **单进程**启动（无 `--workers` 参数）。若你想改用多 worker 提升 CPU 并发吞吐，例如：

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8001 --workers 4
```

请务必先了解以下 4 点源码事实：

1. **多 worker 必须先单独完成初始化**：
   - `uvicorn app.main:app` 直接 import `app.main`，**不会执行 `app.cli.main`**（不会替你跑 `ensure_runtime_env` 生成 `.env`、不会跑 `init_database` 的完整用户/学期/班级种子和 Alembic `upgrade head` 逻辑——它只会在模块 import 时执行 `app.core.config` 全局 `settings` 检查与 `create_app()` 内的 `Base.metadata.create_all`、标准科目与默认系统设置补齐）。
   - 若目标库是全新库或需要从旧版本做 Alembic 迁移，**先单进程运行一次 `python run.py --init-only`（或 `teacher-desk --init-only --data-dir ...`）完成 `.env`、迁移与种子**，再启动多 worker；否则多个 worker 同时首次 `create_all` 虽然大多幂等，但无法替代正式的 Alembic 迁移步骤，且若 `.env` 缺强 `SECRET_KEY` 会在 import `app.core.config` 时直接触发弱密钥守卫退出。
2. **内存限流是单进程计数**：`app/core/ratelimit.py` 顶部注释明确“内存实现，单进程部署有效”。4 个 worker 各自独立维护自己的滑动窗口与失败计数（状态重启清零），外部实际生效阈值最多被放大到约 worker 倍数（且依赖连接是否均匀落到同一 worker），同时 `X-Forwarded-For` 必须正确传递。生产多 worker 如需严格限流，应**按 worker 数放宽阈值预期**，或更推荐在 **Nginx / 前置网关统一做 `limit_req` 限流**。
3. **SQLite 多 worker 写锁问题**：SQLite 是单文件数据库，多进程并发写容易产生 `database is locked` 等待与锁竞争。多 worker 生产部署请把 `DATABASE_URL` 切换为 **PostgreSQL 14+**（生产建议本来就优先 PostgreSQL）；使用 SQLite 时保持默认单进程运行。
4. **不要给生产多 worker 开 `--reload`**：生产关闭热重载，由 systemd / supervisor 等进程管理器守护，崩溃自动拉起。

### 9.4 生产安全与运维清单

上线前逐项核对：

- [ ] **`SECRET_KEY` 强随机且唯一**：长度至少 32 字节（推荐 `python -c "import secrets; print(secrets.token_hex(32))"` 的 64 hex），不是模板默认值，不提交到 git，不与测试/其他环境共用。
- [ ] **默认账号密码已修改**：改掉 `admin/admin123` 与 `teacher1/123456`（不需要的演示班主任账号可禁用或删除）；管理员密码单独强密码保管。
- [ ] **数据库与备份**：
  - 多人/生产使用 PostgreSQL 14+ 强密码（密码避免 `$` 与引号），`DATABASE_URL` 走内网或本机，数据库端口不对公网开放。
  - **定期备份并验证可恢复**：PostgreSQL 用 `pg_dump`（如 `pg_dump -U ddclass_user -h 127.0.0.1 ddclass > backup_$(date +%F).sql`）定时执行并异地/异机保存；SQLite 备份优先用 SQLite 在线备份命令（`sqlite3 /path/ddclass.db ".backup '/backup/ddclass_$(date +%F).db'"`）或在停机窗口拷贝 `.db` 文件（避免在高频写入时直接裸复制得到不一致文件）。备份含学生隐私数据，注意访问权限与加密保管。
  - **升级流程**：升级前先备份数据库与 `.env`，再替换 wheel/代码重启；启动时自动幂等建表和 `alembic upgrade head`。2.0 与旧版数据表 schema 兼容（26 张表），一般升级无需手工改表；**绝不用 `--reset-db` 做升级**。
- [ ] **关闭公网穿透开关**：`.env` `PUBLIC_ACCESS=false`，启动不带 `--public`（公网正式访问统一走 Nginx 443 + 有效 HTTPS 证书，内网后端绑 `127.0.0.1`）。
- [ ] **防火墙与端口暴露最小化**：公网安全组/防火墙只开放 `80`/`443`（以及受限 SSH 22）；不要向公网开放 `8001`、`3000`、`5174`、PostgreSQL `5432`。
- [ ] **`.env` 与隐私文件权限**：Linux `chmod 600 .env` 并属服务运行账号；确认 `.env`、`*.db`、`七下期末.xlsx`、`tools/cpolar/` 未被提交到公开仓库或放进公开静态目录（这些均不在发布包内，`.gitignore` 也已排除）。
- [ ] **依赖版本纪律**：安全更新依赖时保留 `bcrypt==4.0.1`、`httpx==0.26.0` 等兼容锁定，升级后跑回归测试（见第十章）。
- [ ] **时间同步与 HTTPS**：服务器开启 NTP/chrony 时间同步（JWT 过期判断准确）；Nginx 配置有效证书并自动续期，确认 `client_max_body_size` 满足 Excel 导入需求（示例 50m）。

---

## 十、常见问题 FAQ（15 条）

**1. 局域网其他设备打不开页面，或者打开 `/parent/` 提示 404 / `/` 返回一段 JSON？**

- 按以下顺序排查：
  1. **确认你访问的是当前部署形态对应的正确 URL**（对照 6.1 表）：
     - 单端口（wheel 或已内嵌 `app/static/` 的 `run.py`）：教师端是 `http://<IP>:8001/`，家长端是 `http://<IP>:8001/parent/`（不是 5174）。
     - 开发 Vite 模式：教师端 `http://<IP>:3000/`，家长端 `http://<IP>:5174/`（不是 `/parent/`——开发 Vite 下 `/parent/` 只是普通前端路径，家长会回退到它自己的路由并跳 `/login` 或显示路由内容）。
     - **源码 `python run.py` 但没准备 `app/static/` 产物**：`GET /` 本来就设计为返回 `{"message": "班级管理系统 API", "status": "running"}` JSON，`/parent/` 因无 `parent/index.html` 未挂载而返回 JSON `{"detail": "Not Found"}`（404）——这不是 bug，开发请访问 Vite `3000`/`5174`，或改用 wheel 单包运行。
  2. **确认监听地址是 `0.0.0.0` 而非 `127.0.0.1`**：检查 `.env` `BACKEND_HOST` / Vite host 环境（默认均为 `0.0.0.0`）；若你手动改成 `127.0.0.1`，其他电脑无法连入。
  3. **Windows 防火墙放行**对应端口（管理员 PowerShell 执行）：

     ```powershell
     netsh advfirewall firewall add rule name="Teacher-Desk-Backend" dir=in action=allow protocol=TCP localport=8001
     netsh advfirewall firewall add rule name="Teacher-Desk-Web-Dev" dir=in action=allow protocol=TCP localport=3000
     netsh advfirewall firewall add rule name="Teacher-Desk-Parent-Dev" dir=in action=allow protocol=TCP localport=5174
     ```

     也可在「Windows 安全中心 → 防火墙 → 高级设置 → 入站规则」图形添加。公网服务器请改用安全组只对受信来源放行，不要对全网开放内部端口。

**2. 端口被占用 / 提示 address already in use / 请求行为诡异、时好时坏？**

- 启动前检查端口占用并清掉残留进程（Windows）：
  ```powershell
  netstat -ano | findstr :8001
  netstat -ano | findstr :3000
  netstat -ano | findstr :5174
  taskkill /PID <查到的进程号> /T /F
  ```
- Windows 下多个 uvicorn/reloader 进程可能同时绑定同一端口，导致请求被随机分给新旧不同进程、路由行为不可预测，务必先结束残留进程树再启动。如果你是从任务管理器直接关了终端或强杀了父进程，子进程（Vite 的 esbuild、uvicorn worker/reloader）容易残留，务必用带 `/T` 的 `taskkill` 清进程树。
- 若是 Vite 提示 `Port 3000 is already in use`（Vite 在非 strictPort 下可能自动尝试下一个端口导致你以为它在 3000 其实在 3001）：看终端实际打印的 `Local: http://...:<端口>`，或清掉占端口进程后用 `FRONTEND_PORT` / `PARENT_PORT` 明确指定端口重启。

**3. 报 `ModuleNotFoundError: No module named 'sqlalchemy'` / `'fastapi'`，或前端 `npm` 依赖 / Node 版本报错？**

- 后端：未激活虚拟环境或未安装依赖。先 `.venv\Scripts\activate`（Windows）或 `source .venv/bin/activate`（POSIX），再 `python -m pip install -e ".[dev]"`（兼容方式 `pip install -r requirements.txt`）；也可以不激活、直接用 `.venv\Scripts\python.exe run.py`。
- 前端：确保在**仓库根目录**执行过一次 `npm install` 或 `npm ci`（不要进子目录装依赖产生局部 lock）。若 Node 版本低于 20.19（如 Node 18）会导致 Vite 6 启动失败，请安装 **Node 22 LTS**（>=20.19）后在根目录重新 `npm install`。

**4. 登录提示 500 / bcrypt 相关报错（如 `__about__`、`AttributeError`、passlib 警告报错）？**

- `bcrypt` 版本与 `passlib==1.7.4` 不兼容（新版 bcrypt 移除了 passlib 依赖的内部接口）。执行：
  ```bash
  python -m pip install bcrypt==4.0.1
  ```
  然后重启后端。确认环境内版本：`python -c "import bcrypt; print(bcrypt.__version__)"` 应输出 `4.0.1`。
- 如果是跑 pytest 时报 `TypeError` 且提到 `app` 参数（`httpx` `Client`），则是 `httpx` 版本过高：执行 `python -m pip install httpx==0.26.0`。

**5. 数据库连不上？**

- 依次检查：
  1. PostgreSQL 服务是否在运行（Windows 按 `Win+R` 输入 `services.msc` 查看对应 PostgreSQL 服务状态并启动）。
  2. `.env` 的 `DATABASE_URL` 用户名、密码、主机、端口、库名是否与建库 SQL 完全一致（库名拼写、默认端口 5432）；远程 PostgreSQL 的 `pg_hba.conf` 是否允许你的客户端 IP 连接，防火墙是否放行 5432。
  3. **密码是否含 `$` 或引号**：`$` 和未配对引号在 dotenv 解析时会产生歧义（如 `$` 后紧跟字符被当作变量替换），建议换成不含 `$` 与引号的强密码后同步更新 `.env`。
  4. 若用的是 SQLite：确认运行账号对数据目录有写权限；确认没有多个进程同时强写同一个 SQLite 文件导致 `database is locked`（多人并发建议切 PostgreSQL）。

**6. 换了办公地点 / 局域网 IP 变了，别人访问不了原来的地址？**

- 只需修改 `.env` 中的 `SERVER_IP` 为新局域网 IPv4（`ipconfig` 查看），然后**完全重启后端**（`python run.py` 或 `teacher-desk`，不是只刷新网页）。
- 前端 Vite 代理默认走本机 `127.0.0.1` 回环，不受局域网 IP 变化影响；其他设备需要改用新 IP 的新 URL 访问（单端口 `http://<新IP>:8001/` 与 `http://<新IP>:8001/parent/`，开发 `3000`/`5174`）。若后端本身绑的是 `0.0.0.0` 且不依赖默认 CORS，纯后端连通性甚至不需要 `SERVER_IP` 正确，但更新它可以让横幅提示与默认 CORS 白名单保持准确。

**7. 修改 `.env` 后不生效？**

- `.env` 在服务启动时读取；uvicorn `--reload`（包括 `npm run dev` 里的 `run.py --reload`）**只监视 `.py` 文件**，不会监视 `.env`。
- 请完全停止当前后端进程（Ctrl+C 或结束进程树）后重新启动。注意检查是否改对了文件：实际加载路径遵循 `TEACHER_DESK_ENV_FILE` > `TEACHER_DESK_DATA_DIR/.env` > `cwd/.env`，CLI 启动时以 `data_dir` 解析结果为准；同时检查 shell 进程环境变量里是否有同名变量（进程环境变量优先级高于 `.env`，会盖掉你在 `.env` 里的修改）。

**8. 改了后端代码没生效？**

- 后端默认 `python run.py`（及 `start-backend.bat`、`teacher-desk`）**不带 `--reload`**：修改 `.py` 后必须重启进程。
- 开发时需要自动重载可加 `--reload`（`python run.py --reload`）或用 `npm run dev` / `npm run dev:api`（内部带 `--reload`）。另外若你发现“重启了还是旧逻辑”，多半是有残留的第二个后端进程占着端口（见 FAQ 2）。

**9. PowerShell 里运行 `npm` 报「禁止运行脚本」/ `npm.ps1` 执行策略错误？**

- 这是 Windows PowerShell 执行策略拦截了 `npm.ps1` 脚本，与项目本身无关。任选一种绕过方式：
  - 改用 `npm.cmd run dev` / `npm.cmd run build` / `npm.cmd run dev:web` / `npm.cmd run dev:parent`；
  - 使用根目录 `.bat` 脚本（走 cmd）：`start-web.bat`、`start-parent.bat`、`start-backend.bat`；
  - 在 cmd 终端里直接运行 npm 命令（cmd 直接调用 `npm.cmd` 不经过 PowerShell 策略）。

**10. 前端页面打开报 401 / 自动跳回登录页？**

- 原因通常是：登录令牌过期（默认有效期 `ACCESS_TOKEN_EXPIRE_MINUTES=1440` 即 **24 小时**）、后端更换了 `SECRET_KEY` 导致旧 token 签名失效、或 localStorage 中残留了旧会话 token。
- 处理：重新登录即可。若反复跳回且账号密码确定无误，在浏览器开发者工具（F12）控制台执行 `localStorage.clear()` 清空旧会话后再登录；同时确认后端 `.env` 的 `SECRET_KEY` 没有在你登录后被改动并重启（重启后所有旧 token 会失效需重登，属正常安全行为）。登录接口本身的失败请对照 FAQ 11 的限流说明。

**11. 忘记密码怎么办？**

分三种情况：

- **普通用户（如班主任、任课老师）忘记密码**：
  请管理员登录教师端，在「用户管理」找到该用户点击「重置密码」（后端 `PUT /api/users/{user_id}/reset-password`）。系统会用安全随机数生成一个 **10 位随机临时密码**（字符集为大小写字母+数字并去掉易混淆的 `0`、`O`、`1`、`l`、`I`），**仅在本次响应/弹窗中展示一次**，管理员复制转告用户后，提醒用户登录并尽快在「个人中心」改成自己的新密码。
- **管理员（admin）忘记密码**：
  - 若还有其他管理员账号：让另一位管理员在「用户管理」中为其修改或重置密码（**首选，不丢任何业务数据**）。
  - 若没有任何可用管理员：可用 `--reset-db` 重建数据库恢复默认 `admin/admin123`：
    ```bash
    python run.py --reset-db --no-xlsx
    # 或 wheel 指定数据目录：
    teacher-desk --data-dir <数据目录> --reset-db --no-xlsx
    ```
    **极度危险警告**：`--reset-db` 会执行 `drop_all` **删除并重建全部数据表，清空所有班级、学生、成绩、考勤等业务数据**！生产环境绝不要直接用它重置密码（应先备份数据库文件，并优先考虑用数据库工具或临时脚本直接为管理员行写入新的 bcrypt 哈希，或联系技术维护人员处理）。上面仅为本地全新测试环境恢复默认种子场景提供说明。
- **登录提示「登录失败次数过多」/ HTTP 429**：
  防暴力破解限流已被触发（15 分钟内连续登录失败 8 次封 15 分钟，或全局每分钟失败 30 次暂停 1 分钟，见下方参数表）。查看响应头 `Retry-After`（秒数），等待指定时间自动解除；由于限流状态保存在后端进程内存，紧急情况下重启后端进程也会立即清零限流计数。

**12. 家长端提示「访问频繁」/「请稍后再试」/ HTTP 429？**

家长码暴力枚举防护或请求频率限制被触发。限流器在 `app/core/ratelimit.py` 实现（内存滑动窗口，带 `threading.Lock` 线程安全保护；**重启后端进程会清零全部计数**）。完整参数如下：

| 限流器 | 作用范围与排除项 | 单客户端每分钟请求上限 | 单客户端失败封禁规则 | 全局失败预算（防共享代理 IP 爆破） | 失败判定与成功清零 |
|---|---|---|---|---|---|
| **家长端限流** `ParentRateLimitMiddleware`（`parent_limiter`） | **GET `/api/parent/*`**。家长码生成（POST `generate-code` / `batch-generate-codes`）与吊销（DELETE `revoke-code`）需 JWT 登录且非 GET，**不在限流范围内** | **60 次/分钟**（`PARENT_MAX_REQUESTS_PER_MINUTE = 60`） | **15 分钟内校验失败达 20 次**，封禁该客户端 **15 分钟**（`PARENT_FAILURE_LIMIT = 20`） | **每分钟全局校验失败达 40 次**，暂停所有家长端查询 **1 分钟**（`PARENT_GLOBAL_FAILURE_LIMIT_PER_MINUTE = 40`） | 失败：HTTP 403/404，或 URL 含 `/verify/` 返回 200 但响应 JSON `valid` 为 `false`（中间件读体判定后重建响应下传）。成功：非 verify 的 GET 200 会清该客户端历史失败计数；封禁/配额拒绝返回 429 + `Retry-After` |
| **登录限流** `LoginRateLimitMiddleware`（`login_limiter`） | **仅 POST `/api/auth/login`**（其他方法/路径不限） | **20 次/分钟**登录尝试（`LOGIN_MAX_REQUESTS_PER_MINUTE = 20`） | **15 分钟内登录失败达 8 次**，封禁该客户端 **15 分钟**（`LOGIN_FAILURE_LIMIT = 8`） | **每分钟全局登录失败达 30 次**，暂停所有登录 **1 分钟**（`LOGIN_GLOBAL_FAILURE_LIMIT_PER_MINUTE = 30`） | 失败：HTTP 401（用户名或密码错误）。成功：HTTP 200 清空该客户端历史失败计数。拒绝返回 429 `{"detail": ...}` + `Retry-After` |

补充说明：

- **客户端 IP 识别**：优先取请求头 `X-Forwarded-For` 的**第一个** IP（`forwarded.split(",")[0].strip()`），取不到时退回 `request.client.host`。Vite dev 代理（`xfwd: true`）与独立 `serve.mjs`（追加 XFF）都会转发客户端 IP；若前面套 Nginx，请按第九章配置 `X-Forwarded-For`（公网直连 Nginx 且担心伪造首段时可用 `$remote_addr` 覆盖）。
- **触发后等待多久**：单客户端封禁等待剩余封禁时间（最长 **15 分钟**），全局失败预算触发只需等 **1 分钟**，单纯每分钟配额满最多等 **1 分钟**——所以家长端提示访问频繁时“**等 1～15 分钟**自动解除”即来源于此，响应头 `Retry-After` 给出了精确剩余秒数（拒绝提示文案有区分：“访问过于频繁，请一分钟后再试”为全局/配额，“失败次数过多，请稍后再试”为封禁）。
- **为什么办公室里好几个家长一起查也被拦**：若多人经同一公网出口 IP / 反代访问，全局失败预算本来就是为防爆破设计（正常持有效码的家长几乎不产生 403/404 失败）；但如果有家长在刷过期/错误家长码，会消耗全局预算影响同 IP 其他人。可向家长核对正确家长码是否过期或被吊销，必要时重启后端临时清零，并检查是否有人在恶意尝试。

**13. 启动报「SECRET_KEY 未配置」/ `[config] 错误: SECRET_KEY 未配置或仍为模板默认值，为安全起见拒绝启动`？**

- 安全守卫生效（见 4.3）：当前生效的 `SECRET_KEY` 为空或属于 5 个已知弱密钥之一（含大小写不敏感比较）。
- 处理：
  - 直接通过 `python run.py` 或 `teacher-desk` 启动且尚未有 `.env` 时会自动生成强随机 `.env`，正常情况下不会报此错；报此错通常是你手动复制了 `.env.example` 没改 `SECRET_KEY`，或者**shell 环境变量里设了一个弱 `SECRET_KEY` 覆盖了 `.env`**。
  - 打开报错信息里打印的 `[config] 当前加载的配置文件: ...` 所指的那个文件，把 `SECRET_KEY=` 改为报错信息中附带的那条刚生成的 `SECRET_KEY=<64位hex>`（可直接复制粘贴），或自己运行 `python -c "import secrets; print(secrets.token_hex(32))"` 生成。
  - 若设置了 `SECRET_KEY` 环境变量，检查并改为强随机值或取消该环境变量后重启。

**14. 关闭公网模式后 cpolar 还在运行？**

- 后端正常退出（包括 `Ctrl+C`）会通过 `finally` 中的 `_stop_public_tunnels` 对启动的 cpolar 子进程调用 `terminate()` 自动关闭隧道。
- 若进程被强杀（任务管理器直接结束、`taskkill /PID ... /F` 未带 `/T`、断电）可能残留 `cpolar.exe`：打开任务管理器结束 `cpolar.exe`，或执行：
  ```powershell
  taskkill /IM cpolar.exe /F
  ```
  注意该命令会结束本机所有 cpolar 进程（若本机还跑着其他项目的 cpolar 隧道请改用 PID 精准结束）。如果只是想改回本地模式，确认 `.env` `PUBLIC_ACCESS=false`（或不带 `--public`）后重启后端即可，重启新进程不会为旧隧道复用连接（旧 cpolar 进程若没退干净会各自持有旧隧道直到超时被平台断开或被手动杀掉，所以最好确认无残留）。

**15. Windows 控制台中文或 ✓/✗ 符号显示乱码 / `UnicodeEncodeError: 'gbk' codec...`？**

- Windows cmd/PowerShell 默认代码页常为 GBK（cp936），Python 默认 stdout 编码跟随控制台编码时打印某些字符会乱码或抛 `UnicodeEncodeError`。`tools/smoke_full_api.py` 已在脚本开头内置 `sys.stdout.reconfigure(encoding="utf-8", errors="replace")` 自动处理，其他命令/CLI 手动执行前可在当前会话开启 UTF-8：
  ```powershell
  # PowerShell（当前窗口有效）：
  $env:PYTHONIOENCODING='utf-8'
  $env:PYTHONUTF8=1
  chcp 65001
  python run.py
  ```
  ```bat
  rem cmd（当前窗口有效）：
  set PYTHONIOENCODING=utf-8
  set PYTHONUTF8=1
  chcp 65001
  python run.py
  ```
  CI 流水线中已通过全局 `env: PYTHONUTF8: '1'` 统一开启 Python UTF-8 模式。

---

## 十一、部署后回归验证

部署完成后按环境条件选择以下验证手段（由轻到重）：

### 11.1 部署后快速在线冒烟（无侵入，立即可做）

对运行中的服务地址（下文以 `<BASE>` 代表 `http://127.0.0.1:8001` 或你的 Nginx 域名）逐项确认：

1. `GET <BASE>/health` 返回 HTTP 200 且 JSON 为 `{"status":"healthy"}`。
2. 教师端页面与深链：单端口/Nginx 模式下 `GET <BASE>/` 与 `GET <BASE>/login` 返回 `200` HTML（源码未挂内嵌页时 `GET /` 返回 JSON 属预期）；HTML 中 `<script src="...">` 与 CSS `<link href>` 在浏览器 Network 面板全部 200。
3. 家长端页面：单端口/Nginx 模式下 `GET <BASE>/parent/`、`GET <BASE>/parent/login` 返回 `200` HTML 且其 `/parent/assets/...` 资源全部 200。
4. API 404 不回退 HTML：`GET <BASE>/api/nonexistent-check-404` 返回 **404** 且 Content-Type 为 JSON（`application/json`），不是 HTML 页面。
5. `GET <BASE>/docs` 返回 Swagger UI（若对外暴露文档），`GET <BASE>/openapi.json` 返回 200 JSON 且 `info.version` 为当前版本（`2.0.0`）。
6. 浏览器实际登录 `admin` → 能进入仪表盘与学生列表 → 在「用户管理」/「个人中心」测试一次改密与还原/新密码登录；为测试学生生成家长码并在家长入口查询到对应成绩。

### 11.2 后端 pytest 单元/集成测试（在源码检出环境运行）

pytest 只在**有完整源码 checkout 且安装了 `.[dev]` 依赖**的环境运行。它是测试套件而不是在线黑盒测试，使用自己的隔离 SQLite 测试库：

- `tests/conftest.py` 在导入 `app` 前把 `DATABASE_URL` 强制设为环境变量指向测试专用 SQLite 文件（位于 `tests/` 目录下、文件名为 `_test.db`，每次 pytest 启动时删除重建），因此**不会连接 `.env` 里的真实 PostgreSQL，也不会碰你的业务数据库 `ddclass.db`**。
- **独占纪律**：测试库路径固定且每次启动重建，**严禁同时运行多个 pytest 进程**（也不要开 `pytest-xdist` 并行），否则互相删库导致随机失败。详细纪律见 [开发指南第八章](development.md)。
- 运行命令（在源码根目录、`.venv` 激活下）：

```bash
python -m pytest tests -q
# 带覆盖率与 junit 报告（与 CI 一致）：
python -m pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-report=xml:coverage-backend.xml --cov-report=term-missing
```

> 若你是在生产服务器上**只安装了 wheel**（没有 `tests/` 目录、没装 `pytest`），**不要**在生产服务器上为了跑测试临时安装测试依赖跑 pytest——生产环境验证请用下面的**独立黑盒验收脚本 `verify.py`**（它用随机端口 + 临时 venv + 临时 SQLite 自起一套隔离实例验证软件包本身）或下面的 `smoke_full_api.py`。

### 11.3 软件包黑盒验收（`tools/verify_package.py` / 验收包内 `verify.py`）

黑盒验收脚本完全不依赖源码树，在独立临时目录建干净 venv 安装待验 wheel、用临时 SQLite 启动服务并验证权限/双 SPA/独立 `.tgz` 静态与代理，**不会占用也不会破坏你已在 8001 运行的正式服务**（后端端口自动挑选 `127.0.0.1` 上的空闲端口）：

```bash
# 在仓库根目录构建并验收（完整构建说明见 packages-and-acceptance.md）：
python tools/build_release.py
python tools/verify_package.py --zip release-dist/teacher-desk-2.0.1-acceptance.zip --report release-dist/acceptance-report.json

# 或者在只有验收 zip、没有任何项目源码的验收机上，解压后在解压目录运行：
python verify.py --bundle-dir .
# 或者直接对原始 zip 验收：
python verify.py --zip teacher-desk-2.0.0-acceptance.zip
```

- 相对路径与绝对路径都可传给 `--zip` / `--bundle-dir`（脚本在切换工作目录前就已把 `--zip`、`--bundle-dir`、`--report` 解析成绝对路径）。
- 注意 `--bundle-dir` 必须指向**解压后的验收包目录**（内部含 `packages/`（1 wheel + 2 tgz）、`verify.py`、`manifest.json`、`SHA256SUMS.txt` 等），例如打包后自带的 `release-dist/acceptance`；不要直接指向平铺的 `release-dist/` 根目录。
- 全部通过退出码为 `0`，报告 `success: true`；任一检查失败退出码 `1`，报告 `success: false`，并在报告同目录 `acceptance-failure-logs/` 留下失败日志副本供排错（详见 [软件包与验收](packages-and-acceptance.md)）。

### 11.4 全模块 API 运行态冒烟（`tools/smoke_full_api.py`）

`tools/smoke_full_api.py` 是针对**一个已经在运行的后端**做全模块接口读写生命周期冒烟的脚本（基于 `httpx`）。从源码确认的准确行为：

- **固定目标与凭证（无 CLI 参数）**：脚本**不使用 `argparse`、不接受任何命令行参数**，顶部硬编码 `BASE = "http://127.0.0.1:8001"`，登录写死用 `username="admin"`、`password="admin123"` 请求 `POST /api/auth/login`（form 表单）。因此运行前提是：
  1. 后端已经在 **`127.0.0.1:8001`** 监听（开发模式后端、或单端口模式监听 8001 均可；若你改了后端端口或要用远程地址，脚本默认连不上，需自行改脚本常量或端口映射，不推荐为跑冒烟改生产端口）。
  2. 该环境的 `admin` 账号密码仍是初始 **`admin123`**。若你已经按安全建议改过 `admin` 密码，脚本登录拿不到 token，后续请求会大面积失败——**不要为了跑冒烟去改回生产密码**，请在预发布/测试环境跑。
- **数据读写影响（务必了解）**：
  - **读操作直接读目标库真实数据**，并断言基础数据非空（例如班级至少 1 个、科目至少 5 个、学期至少 1 个、学生分页 `total >= 1`、成绩分页 `total >= 1` 等）。默认种子库满足；若你用 `--no-seed` 起了完全空的库，脚本会因缺少基础数据而报失败，这不是接口坏了。
  - **写操作在一次性「冒烟测试...」专用班级上执行完整生命周期**（临时学生、任课教师、考勤、操行、座位、用户、通知等，具体以脚本内各模块检查为准），并在 `finally` 中按“先子后父”顺序删除清理（含清理后确认没有名称以 `冒烟测试` 开头的班级残留），不删除你的真实班级。
  - 冒烟过程会在操作日志中留下正常接口调用产生的日志记录，并验证“有操作日志引用的账号删除时应解绑而不是 500”等行为；因此它**不是绝对零痕迹的只读检查**。建议只在本地/预发布环境或备份副本上运行，不要在正式生产高峰运行。
- **运行命令**（确认后端已在 8001 运行、admin 密码为初始值后，在仓库根目录执行）：

  ```bash
  # Windows（用虚拟环境解释器，脚本依赖 httpx）：
  .venv\Scripts\python.exe tools\smoke_full_api.py
  # Linux / macOS / Git Bash：
  .venv/bin/python tools/smoke_full_api.py
  ```

- 脚本内置 UTF-8 输出重定向避免 Windows GBK 控制台打印 `✓`/`✗` 报错；最后打印全部检查明细（`✓ [PASS]` / `✗ [FAIL]` 及备注）并输出 `共 N 项检查，通过 X 项，失败 Y 项`（检查项总数按当前脚本实际执行记录动态统计，不固定写死数字）。**退出码：全部通过为 `0`，有任何失败项为 `1`**。
