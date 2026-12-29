# ADR 0002：以 wheel 单端口内嵌双 SPA、独立预构建 npm tgz 与自包含黑盒验收 zip 交付软件包

- **状态（Status）**：Accepted（已接受）
- **日期（Date）**：2026-12-29
- **决策范围**：Teacher Desk 2.0 的分发与安装产物形态、单端口静态托管与独立静态/反代服务器、校验和与清单设计、干净环境黑盒验收流程与子进程工程纪律。

## 1. 上下文（Context）

重构前系统的交付方式只有一种：**把源码仓库（或源码 zip）交给使用者**，然后按《部署指南》手工操作：

1. 在部署机器上安装 Python 依赖（`pip install -r requirements.txt`）与两个前端目录各自的 npm 依赖；
2. 分别在旧 `frontend/`（端口 3000）与旧 `parent-portal/`（端口 5174）里跑 Vite（开发服务器 `npm run dev` 或自行 `npm run build` 后再找静态服务器配置），后端跑 `run.py`（端口 8001）；
3. 跨端口部署时还要配置 Nginx 反向代理、CORS 白名单、`SERVER_IP` 等，任何一步路径或端口配错就白屏或 404。

这种「源码即交付」模式对面向班主任的学校内网/个人电脑部署场景存在明显痛点：

- **部署门槛高、现场构建脆弱**：班主任电脑未必装有匹配版本的 Node/npm，现场 `npm install` 会因网络、lock 不一致、Windows 原生编译或镜像源问题失败；现场构建出来的前端产物在不同机器上不可复现。
- **生产用 Vite dev server 是反模式**：用 `npm run dev` 对外提供生产访问有性能与安全隐患（HMR websocket、未压缩源码、sourcemap 暴露、错误堆栈），但很多用户就是这么跑的。
- **无版本化安装与卸载语义**：代码就是一堆目录文件，升级靠覆盖文件夹，配置文件 `.env` 与数据库文件容易在覆盖时被冲掉；没有标准命令行入口来初始化数据库和启动服务。
- **三进程端口与反代复杂**：用户只想启动一个地址就能同时用班主任端和家长端，对外分享公网隧道（cpolar）时维护多个前端端口隧道尤其麻烦。
- **缺少「脱离源码也能跑」的证明**：只在源码目录里用 `TestClient` 跑通 pytest，无法发现「wheel 漏打包 Alembic 版本脚本或前端 `index.html`」「静态资源 base 路径写错导致 `/parent/` 下资源 404」「SPA fallback 把未知 `/api` 请求也返回 HTML」等安装后才会暴露的致命缺陷。

同时系统有一批硬约束必须满足：

- **目标运行环境**：Python `>=3.10`、Node.js `>=20.19`（部署侧可只有 Python；若使用独立 npm tgz 形态则需要 Node），部署机器常处于学校内网或离线/弱网环境；
- **前端有两种合法部署拓扑**：既希望**一个后端端口 8001 同时托管教师端与家长端**，也希望**保留两个前端各自独立部署在 3000 / 5174（或自定义端口）并反向代理到后端**的能力；
- **安全基线**：不能在未配置强随机 `SECRET_KEY` 时静默用公开默认密钥启动；初始化数据库不得误碰用户已有的 `.env` 与 SQLite 文件；示例成绩 Excel 含真实学生信息**绝不能打进发布包**；
- **最小供应链与密钥风险**：构建和验收工具自身尽量只用 Python 标准库与 Node 内置模块，不依赖庞大的外部验收框架，也不依赖 CI secrets 或自动 git 写操作。

## 2. 决策（Decision）

我们放弃「源码目录即交付」作为唯一交付形态，改为发布三类互相配合、经过同一黑盒验收证明的软件包产物，统一由 `python tools/build_release.py` 构建、由 `tools/verify_package.py` 独立验收，输出目录固定为 `release-dist/`（不入 Git）。

### 2.1 产物一：Python wheel —— 单端口内嵌双 SPA + `teacher-desk` 命令行

- **包名与元数据**：`pyproject.toml` 声明项目名 `teacher-desk`、版本 `2.0.0`（与 `app/__init__.py` 的 `__version__` 及全部 npm manifest 同步）、`requires-python = ">=3.10"`，构建后端为 setuptools（`setuptools>=69` + `wheel`）。
  - 只把 `app*` 包打入 wheel（`packages.find` 的 `include = ["app*"]`，显式 `exclude = ["tests*", "tools*", "scripts*", "frontend*", "parent-portal*"]`）。
  - `[tool.setuptools.package-data]` 声明把 `alembic/*.py`、`alembic/*.mako`、`alembic/versions/*.py` 以及 `static/**/*` 作为包数据一起打包，确保安装到 `site-packages` 后迁移脚本与前端静态文件齐全。
- **标准命令行入口**：声明 `[project.scripts]` 的 `teacher-desk = "app.cli:main"`，安装后用户只需执行一条命令 `teacher-desk`（或在源码仓库里 `python run.py`，二者共用同一入口函数）即可启动完整系统。`teacher-desk --init-only` 只完成环境初始化与数据库迁移后退出，便于服务化脚本（NSSM/systemd/Windows 批处理）安装前预初始化。
- **运行时引导与配置安全**（`app/bootstrap.py`）：
  - 顶层只 import 标准库；CLI 先 `argparse` 解析（`--help`/`--version` 零副作用）再触发配置与文件写入；
  - 自动生成/补齐运行时 `.env` 时使用 `secrets.token_hex(32)`（64 位十六进制）随机 `SECRET_KEY`、`ACCESS_TOKEN_EXPIRE_MINUTES=1440` 等并原子写入、权限 `chmod 0o600`；**已存在且非空的 `.env` 绝不覆盖**（升级或重装不会重置用户密钥导致全员 token 失效，也不会覆盖数据库配置）；
  - 弱 `SECRET_KEY` 守卫在 `app/core/config.py` 层拦截（命中公开模板值即 stderr 给出本机新生成的随机密钥并 `SystemExit(1)`），双保险防止用默认密钥签发可伪造 JWT；
  - 数据库路径与 `.env` 位置支持通过 `--data-dir`、`--env-file` 或环境变量 `TEACHER_DESK_DATA_DIR`、`TEACHER_DESK_ENV_FILE` 外置到程序目录之外（升级替换程序不动数据）；`init_database` 对受管 Alembic 库执行 `upgrade head`，对旧版未纳管库执行 `create_all` + `stamp head`；
  - `七下期末.xlsx` 只在用户显式 `--xlsx` 指定或本地数据目录/仓库根确实存在该文件时才尝试导入，**绝不打包进 wheel**（`verify_wheel_archive` 与打包规则双重保证），默认初始化不依赖任何仓库外部 Excel 文件。
- **单端口内嵌双 SPA 的构建与目录布局**：
  - 教师端以 `VITE_APP_BASE=/`（默认根 base）构建到 `apps/web/dist`，拷入包内 `app/static/web/`；
  - 家长端以 **`VITE_APP_BASE=/parent/`** 重新构建（`npm run build --workspace=@teacher-desk/parent`），产物 `dist/` 拷入包内 `app/static/parent/`——因此内嵌家长包的 HTML 中 script/css 引用全部以 `/parent/` 开头，前端 `BrowserRouter basename` 也自动取到 `/parent/`，与挂载路径严格一致；
  - FastAPI 应用挂载顺序为**先挂 `/parent` 后挂 `/`**（避免 `/` 吞掉 `/parent`），两者均使用自定义 `SPAStaticMount`（继承 `Mount`，处理无尾斜杠裸挂载路径且不向路由表贡献带 `methods` 的 `(method, path)` 对，从而不污染 139 路由基线）。
- **SPA 回退与 API/文档边界（`app/core/spa.py`）**：
  - `RESERVED_FIRST_SEGMENTS = frozenset({"api", "docs", "redoc", "openapi.json", "health"})`（教师端挂载额外把 `"parent"` 加入保留首段）——保留首段永不回退 HTML，未知 `/api/...` 返回标准 JSON `{"detail": "Not Found"}` 404（`Content-Type` 为 JSON 而非 HTML）；
  - 拒绝包含 `..` 的路径（防目录穿越）、拒绝回退 `assets` 或 `assets/*`（缺失 JS/CSS 资源返回 404 而非 HTML，避免浏览器把 HTML 当脚本解析报错）、拒绝末段含 `.` 的带扩展名文件路径回退；
  - 只有满足以上非保留、非资产、无扩展名条件的「前端路由深链接」（如 `/dashboard`、`/students`、`/parent/scores`）才回退对应目录的 `index.html`；若 `index.html` 本身不存在则返回 JSON 404；
  - 环境变量 `TEACHER_DESK_NO_UI=1` 或 CLI `--no-ui` 可关闭 UI 托管（API-only 模式，`GET /` 返回 JSON 服务信息 `{"message": "班级管理系统 API", "status": "running"}`）。`create_app(static_dir=...)` 也支持显式指定外部静态目录做测试或自定义部署。
- **CORS 与公网访问**：单端口内嵌下前端与 API 同源，日常请求不走 CORS；开发跨端口默认放行 `SERVER_IP`/`localhost`/`127.0.0.1` 在两个前端端口上的 `http://` 来源并支持 `CORS_ORIGINS` 追加。开启 `--public` 或 `PUBLIC_ACCESS=true` 时 CLI 只针对**单一后端端口**建立 cpolar 隧道（缺二进制或缺 `CPOLAR_AUTHTOKEN` 只告警降级，不影响本地启动；退出时清理隧道子进程）。

### 2.2 产物二：两个独立预构建 npm tgz —— 零运行时依赖包 + 零依赖 `serve.mjs` 反代

为了让不装 wheel 内嵌静态资源、或希望把前端放在独立机器/Nginx 之外的轻量 Node 静态服务后面的用户也有开箱即用的包，同时构建两个独立可安装的 npm tarball（`.tgz`）：

- **包身份与可执行入口**：
  - `@teacher-desk/web` → tgz 内 bin 名 `teacher-desk-web`（默认端口 **3000**）；
  - `@teacher-desk/parent` → tgz 内 bin 名 `teacher-desk-parent`（默认端口 **5174**）。
  - 源码仓库里对应的 `apps/web/bin/serve.mjs` 与 `apps/parent/bin/serve.mjs` 随包一起打入 tgz 的 `bin/`。
- **发布用 staging `package.json` 是重新生成的干净清单，不是工作区开发用的 `package.json`**：源码中的 `apps/*/package.json` 含 `"private": true` 和 `"@teacher-desk/ui": "*"` 等 workspace 内部依赖，不能直接 `npm pack` 发布（外部机器 `npm install` 该 tgz 时会去公共 registry 找不存在的 `@teacher-desk/ui` 或报 workspace 协议错误）。因此 `build_release.py` 在临时 staging 目录中生成专用 `package.json`：
  - `name`、`version`（与主版本一致）、`description`、`"type": "module"`；
  - `bin` 映射到 `"./bin/serve.mjs"` 对应路径（`teacher-desk-web` / `teacher-desk-parent`）；
  - `files: ["dist", "bin"]`（只发布预构建静态产物和启动脚本，不发布 TS 源码、测试文件或 `.env`）；
  - `engines: { "node": ">=20.19" }`；
  - **完全没有 `dependencies` 与 `devDependencies` 字段**（零第三方依赖声明），也不含任何 `workspace:` 协议字符串。
  - 构建后立即用 `verify_tgz_archive` 解开 tgz 做静态断言：必须含 `package/dist/index.html`、`package/bin/serve.mjs`、`package/package.json`，且 `package.json` 序列化后不含 `workspace:`、`dependencies` 或 `devDependencies` 均为空——不合格直接让构建失败。
- **为什么 `serve.mjs` 要零第三方依赖**：两个 tgz 内已经只有纯静态文件（HTML/JS/CSS，浏览器直接执行），Node 侧唯一要做的只是「发静态文件 + 回退 `index.html` + 把 `/api` 和 `/health` 转发给后端」。如果用 `express`/`http-proxy` 等框架，`npm install <tgz>` 时用户机器仍需联网拉取一串传递依赖；而只用 Node 内置模块（`node:http`、`node:https`、`node:fs`、`node:path`、`node:url`），`npm install --ignore-scripts --no-audit --no-fund <tgz>` **完全离线即可完成**，装完用 `node node_modules/@teacher-desk/web/bin/serve.mjs`（或全局 bin `teacher-desk-web`）立即能跑。
- **tgz 内的 `dist` 用根 base `/` 构建（与 wheel 内嵌家长包的 `/parent/` 区分）**：构建脚本先以 `VITE_APP_BASE=/` 正常构建两个应用，把这份根 base 的 `dist` 缓存到临时目录，**先用它组装两个独立 tgz**；随后才为 wheel 单独重打 `/parent/` base 的家长 dist 并拷入 `app/static/`；`finally` 中还会把缓存的根 base `dist` 还原回 `apps/*/dist` 并清理临时 `app/static/web` 与 `app/static/parent`（若 `app/static/` 原本不存在则移除该空目录，同时清理本次新建的 `build/` 和 `*.egg-info`）。
  - 因此：**独立 parent tgz 部署后访问 `http://<host>:5174/login`（根路径下）**；**内嵌 wheel 里的家长端访问 `http://<host>:8001/parent/login`（`/parent/` 前缀下）**。两者不会混用同一份 base 错误的静态产物。
- **`serve.mjs` 静态服务与反代行为细节**（按源码精确说明）：
  - 参数与环境：`--host`/`HOST`（默认 `0.0.0.0`）、`--port`/`PORT`（web 默认 3000，parent 默认 5174，校验为 0–65535 整数否则退出码 1）、`--api-target`/`API_TARGET`（默认 `http://127.0.0.1:8001`）、`--dist`/`DIST_DIR`（默认 `bin/` 上一级的 `dist/`），支持 `--key value` 与 `--key=value` 两种写法以及 `--help`。
  - **反代范围**：`shouldProxy(pathname)` 只匹配 `pathname === '/api' || pathname.startsWith('/api/') || pathname === '/health'`——**注意 `/docs`、`/openapi.json`、`/redoc` 不在独立 tgz 的反代范围内**（用户要查看 Swagger 文档时应直接访问后端 `API_TARGET` 地址的 `/docs`，或在后端端口查看）。需要反代的路径支持所有 HTTP 方法（`req.pipe(proxyReq)` 流式透传请求体，支持表单登录和文件上传）。
  - **反代头部与错误处理**：根据 `apiTarget` 协议选择 `http` 或 `https` 模块；删除 `connection` 跳接头，把 `host` 改为目标后端 host，设置 `x-forwarded-host` 与 `x-forwarded-proto: 'http'`，将真实 socket 远端地址**追加**到 `x-forwarded-for`（`${已有XFF}, ${clientIp}`，保留代理链——后端登录/家长端限流依赖 XFF 首段识别客户端 IP）；上游超时设为 60 秒；响应头中删除 `transfer-encoding` 与 `connection`（Node http client 已解 chunk，交由 Node 重新分帧，避免帧格式冲突）后透传状态码与响应流；上游连接失败/代理错误返回 **502 JSON** `{detail: 'Bad Gateway', error: ...}`；客户端中断（`aborted`）时同步销毁上游请求。
  - **静态文件与 SPA 回退**：`safeDecodePathname` 对 URL 解码失败返回 400；非反代路径仅允许 `GET`/`HEAD`（其余方法返回 **405 Method Not Allowed**）；`path.resolve` 结果必须仍在 `distRoot` 内（防 `..` 目录穿越），目录路径自动找其下 `index.html`；文件不存在时，若路径属于 `/assets` 或 `/static` 前缀则不回退直接返回 **404**（防止缺失带 hash 的 JS/CSS 返回 HTML 引发 MIME 错误），其余前端路由路径回退 `dist/index.html`。
  - **缓存与 MIME 策略**：`index.html` 返回 `Cache-Control: no-cache`（发新版前端后用户刷新即可拿到新入口 HTML）；`/assets/` 下指纹文件返回 `public, max-age=31536000, immutable`（一年强缓存）；其余静态资源 `max-age=3600`（1 小时）；内置常见扩展名 MIME 映射表（含 `.mjs`、字体 `woff2` 等，未知类型回退 `application/octet-stream`）。
  - **优雅退出**：监听 `SIGINT` 与 `SIGTERM`，调用 `server.close()` 并在 3 秒后用 `unref()` 定时器兜底强制退出（防止 keep-alive 空闲连接让进程关不掉）。

### 2.3 产物三：自包含验收 zip —— 内外分离的 `SHA256SUMS.txt`、`manifest.json` 与 stdlib `verify.py`

除扁平放在 `release-dist/` 根下的 `.whl`、两个 `.tgz`（方便直接作为 GitHub Release 独立资产单独下载）外，构建脚本组装一个自包含验收压缩包 **`teacher-desk-<version>-acceptance.zip`**（当前为 `teacher-desk-2.0.0-acceptance.zip`），并同时把它解压到 `release-dist/acceptance/` 便于本地或 CI 直接以目录模式运行。

zip 内条目（使用 ZIP_DEFLATED 压缩，条目名排序保证构建顺序确定）：

- `packages/`：包含上述 **1 个 `.whl` + 2 个 `.tgz`**（3 个安装包副本）；
- `verify.py`：把 `tools/verify_package.py` 的字节原样拷入 zip 根并命名为 `verify.py`——它不 import 仓库里的任何其他模块，**拷到任意一台没有源码的机器上也能独立用 `python verify.py` 执行**；
- `README.md`（项目主说明原文）、`README-ACCEPTANCE.md`（构建脚本内置生成的验收专用说明，写明 zip 内容与一键验收步骤、环境要求 Python 3.10+ / Node.js `>=20.19`（建议 22）/ npm、需要 pip 能获取 wheel 依赖——在线源或预配置的 `PIP_INDEX_URL` / `PIP_FIND_LINKS` 离线包目录）；
- `docs/`：构建时把仓库 `docs/` 下所有文档文件（排除 `__pycache__` 与 `.cache` 目录中的文件）按原相对路径收进 zip，让拿到验收包的人同时获得完整架构、功能与交付文档；
- `manifest.json`：机器可读清单，字段包括：
  - `version`（从 `pyproject.toml` 读取的版本号）；
  - `git_sha`（构建时通过只读 `git rev-parse HEAD` 尝试获取的 commit SHA；非 git 环境或失败时安全回退为 `"unknown"`，绝不执行任何 git 写命令）；
  - `build_time_utc`（UTC ISO 8601 时间戳，如 `2026-12-29T...Z`）；
  - `files`：按 `path` 排序的数组，每项含 `{path, sha256, size}`——覆盖除 `manifest.json` 与 `SHA256SUMS.txt` 自身之外的全部 payload 文件（即 `packages/*`、`verify.py`、两份 README、全部 `docs/**`）。
- **内层 `SHA256SUMS.txt`（zip 内部）**：标准 `sha256sum` 兼容格式（`<64位小写hex><两个空格><相对路径>\n`，按路径排序），覆盖 **zip 内除 `SHA256SUMS.txt` 自身以外的所有文件——包括 `manifest.json`**。
  - 组装顺序保证无自引用悖论：先准备所有 payload 条目 → 基于 payload 计算生成 `manifest.json` 并加入条目字典 → 再基于当前字典（已含 `manifest.json`、尚无 `SHA256SUMS.txt`）生成 `SHA256SUMS.txt` 并最后加入。因此内层 `SHA256SUMS.txt` 能对 `manifest.json` 本身做哈希认证，同时哈希清单永远不需要包含自己的哈希（不动点不可计算问题）。
- **外层 `SHA256SUMS.txt`（`release-dist/SHA256SUMS.txt`，与 zip 内层分离，也随 Release 发布）**：
  - 只覆盖 **5 个顶层交付文件**：验收 zip 本身、扁平 `.whl`、两个扁平 `.tgz`、顶层 `manifest.json`（顶层 `manifest.json` 与 zip 内那份字节完全相同）；同样排除 `SHA256SUMS.txt` 自身；
  - 构建完成后还会产生 `acceptance-report.json`（验收报告）和可能的失败日志目录——这些属于「验收运行后产物」而非「构建交付物」，**不在外层哈希清单内**（避免报告文件时间戳变化导致哈希对不上）；
  - CI 在组 `release-dist/upload/` 发布目录时把 `.whl`、`.tgz`、`.zip`、外层 `SHA256SUMS.txt`、`manifest.json` 和 `acceptance-report.json` 平铺复制进去并在 `upload` 内先跑一遍 `sha256sum -c SHA256SUMS.txt` 自验，`publish` job 下载 artifact 后还会再跑一次 `sha256sum -c SHA256SUMS.txt` 确认 artifact 上传/下载无损，然后用 `gh release upload --clobber` 发布。
- **为什么要内外两层 `SHA256SUMS.txt` 分离**：
  1. **下载后、解压前即可验真伪/完整性**：用户只下载几 KB 的外层 `SHA256SUMS.txt` 和几百 MB/KB 级的 zip（或单独下载 wheel/tgz），在解压前就能用系统自带 `sha256sum -c` / `certutil` 核对下载的大文件有没有损坏或被掉包，不必先解压全部内容；
  2. **解压后逐文件审计**：内层 `SHA256SUMS.txt` 保护解压后的每一个文件（包括 `packages/` 里的安装包副本与 `docs/`、`verify.py` 自身以外的文件）；
  3. **避免哈希覆盖范围混淆**：如果把内层清单和外层清单混成同一个文件放在两处，zip 内外的相对路径（`packages/<name>.whl` vs 扁平 `<name>.whl`）不同会导致哈希路径不匹配。分两套清单各管各的命名空间，路径各自自洽；
  4. **`manifest.json` 提供结构化元数据与尺寸校验**：`verify_package.py` 同时跑 `verify_sha256sums`（按 `SHA256SUMS.txt` 逐项核对哈希，严格校验每行 64 位 hex、拒绝路径含 `..` 或绝对路径、拒绝清单为空或自哈希）和 `verify_manifest`（核对 `manifest.json` 版本字段非空、每个 `files` 条目文件存在且 **SHA-256 与 `size` 字节大小双双一致**），形成哈希+大小双重校验。

### 2.4 黑盒验收器 `tools/verify_package.py`（stdlib only）与干净环境证明

验收器的设计原则是：**绝不信任当前源码目录和当前 Python 环境**，全部在隔离环境中从安装产物开始验证。

1. **自包含标准库实现**：`verify_package.py` 只 import Python 标准库（`argparse`、`hashlib`、`html.parser`、`json`、`os`、`pathlib`、`re`、`shutil`、`socket`、`subprocess`、`sys`、`tempfile`、`time`、`urllib.*`、`venv`、`zipfile` 等），HTTP 请求用 `urllib.request` 而非第三方 `httpx`/`requests`，安装与运行只调用外部子进程 `node`、`npm`（Windows 优先 `shutil.which("npm.cmd")`）和新建 venv 内的 `python`/`teacher-desk` 可执行文件。因此 zip 里的 `verify.py` 可以脱离源码树在任何装有 Python 3.10+ 与 Node 的机器上运行。
2. **隔离工作目录与「防源码导入」措施**：
   - 默认创建系统临时目录 `<temp>/teacher-desk-verify-XXXXXXXX` 作为 `work_dir`（或用 `--work-dir` 指定），解压 zip 时逐个校验成员路径安全（防 Zip Slip `..`）；
   - 启动检查前把进程 cwd `os.chdir` 切到 `work_dir`（离开仓库源码根），结束时恢复原 cwd；
   - 所有子进程环境通过 `clean_subprocess_env()` 清理：删除 `PYTHONPATH`、删除 `VIRTUAL_ENV`（防误用外层激活的虚拟环境），设置 `PIP_DISABLE_PIP_VERSION_CHECK=1`、`PYTHONUTF8=1`、`PYTHONIOENCODING=utf-8`、`PYTHONDONTWRITEBYTECODE=1`（不在 venv 和 runtime 里写 `.pyc`，保证目录干净）；
   - **显式导入位置断言**：wheel 装进新建的 `venv/` 后，在 `runtime/` 目录下运行 `python -c "import app, sys; sys.stdout.write(app.__file__ or '')"`，断言退出码为 0 且解析后的 `app.__file__` **位于 `venv` 目录内部**（`Path.resolve().is_relative_to(venv.resolve())`）——从机制上杜绝「明明 wheel 漏装了文件，但 Python 顺手从源码目录 import 到了同名 `app` 包所以测试假绿」的经典陷阱。
3. **安装与初始化验证链**：
   - 在 `venv/` 中 `pip install <wheel路径>`（联网或读 `PIP_INDEX_URL`/`PIP_FIND_LINKS` 安装 `pyproject.toml` 声明的运行依赖）；
   - 在隔离的 `runtime/` 目录下运行 `teacher-desk --init-only --no-xlsx --data-dir <runtime>`（console script 优先，缺失时回退 `python -m app.cli` 并同样能通过后续 `import` 检查），验证 Alembic/建表/种子在无源码环境下可独立完成；
   - 读取刚生成的 `<runtime>/.env`（**仅由验收脚本在隔离临时目录内读取，不是读用户项目 `.env`**），断言存在、`SECRET_KEY` 长度 ≥32 且不属于弱密钥集合、`DATABASE_URL` 为 `sqlite:///` 且数据库文件路径解析后位于 `runtime/` 目录内。
4. **真实后端启动与双 SPA + 权限 HTTP 验收**：用操作系统分配的空闲端口（`socket.bind(("127.0.0.1", 0))` 取 `free_port()`）启动打包后的 `teacher-desk`，60 秒内轮询 `/health`；随后验证 admin 与 teacher1 登录、7 个 admin API 200、非 admin 访问 `/api/users` 为 403、教师端 4 个路由页 HTML+资产 200、内嵌家长端 3 个路径 HTML+资产 200 且资产均以 `/parent/` 开头、未知 API 返回 JSON 404（非 HTML）。具体断言清单见 [测试与验收策略 §10](../testing.md)。
5. **两个 tgz 在干净 npm prefix 中安装并实测静态与反代**：在独立 `npm-web` / `npm-parent` 目录写最小 `package.json` 并 `npm install --ignore-scripts --no-audit --no-fund <tgz>`（`--ignore-scripts` 杜绝安装期任意脚本执行），直接 `node .../bin/serve.mjs` 在随机端口启动并以 `API_TARGET` 指向第 4 步的打包后端；验证 SPA 路由、HTML 资产 200、`/assets/nonexistent.js` 404（web）以及 `/health`、`/api/settings/public` 反代 JSON 200。
6. **子进程日志重定向到文件（防 PIPE 死锁）**：
   - 所有子进程（无论是同步 `subprocess.run` 还是后台 `subprocess.Popen`）的 stdout 与 stderr **统一重定向到 `logs/` 下的真实日志文件**（`stdout=fh, stderr=subprocess.STDOUT`），**绝不使用 `subprocess.PIPE` 长期挂接后台服务**——避免 uvicorn access log 或 npm 安装日志写满 OS 管道缓冲区（Windows 管道缓冲尤其小）而无人消费导致子进程阻塞死锁、验收假死超时；
   - 命令失败或超时时通过 `tail_file` 只读取日志文件最后 40 行附进错误详情（避免一次 pip 编译错误把整份几千行日志塞进 JSON 报告），完整日志保留在磁盘上；
   - 后台进程的日志文件句柄登记在 `self.open_handles` 中，在 `cleanup` 阶段先停进程再统一关闭句柄（Windows 文件句柄未关闭会导致 `rmtree` 删除目录失败，顺序不能反）。
7. **进程树清理（防端口/文件占用残留）**：
   - 后台服务进程在 Windows 上以 `creationflags=subprocess.CREATE_NEW_PROCESS_GROUP` 启动（独立进程组，不随主控制台 Ctrl+C 信号混乱传播）；
   - 停止时 Windows 执行 `taskkill /PID <pid> /T /F`（`/T` 杀整棵子孙进程树、`/F` 强制终止），随后 `proc.wait(timeout=10)`，超时再 `proc.kill()` 兜底等待 10 秒；POSIX 上先 `terminate()` 超时后 `kill()`；
   - `serve.mjs` 自身也监听 `SIGTERM`/`SIGINT` 做 `server.close()` + 3 秒兜底退出，与验收器的强制清理形成双保险；任何单点异常都在 `main` 的 `try/finally` 中进入 `cleanup`，保证 CI runner 上不留孤儿 node/python 进程。
8. **失败取证、成功清理、秘密打码与结构化报告**：
   - **失败时**：把 `logs/` 逐文件脱敏复制到报告路径旁的 `acceptance-failure-logs/` 目录（本地 `work_dir/logs/` 原件不删），**保留整个 `work_dir` 不删除**（开发者可直接进入保留的 venv 和 runtime 手动复现），打印工作目录路径；CI 用 `if: ${{ always() }}` 把 `acceptance-report.json` 与 `acceptance-failure-logs/` 上传为 artifact；
   - **成功时**：默认清理临时 `work_dir`（除非传 `--keep-work-dir`）；如果用户显式传了 `--work-dir`，只删除脚本自己创建的 `venv`、`runtime`、`npm-web`、`npm-parent`、`unpacked` 子目录而不碰用户目录里的其他内容；
   - **报告与脱敏**：生成 UTF-8 JSON 报告（`--report` 指定，默认 `<cwd>/acceptance-report.json`），含 `tool`、`success` 布尔、`version`、`git_sha`、逐项 `{name, status, duration_ms, detail}` 的 `checks` 数组与 `{total, passed, failed}` `summary`；`redact_secrets` 把密码、`SECRET_KEY`、JWT token 及任何 `Bearer <token>` 正则匹配串替换为 `***` 后才写入终端与 JSON；
   - 全部检查通过退出码 `0`，否则退出码 `1`，可直接作为 CI/release 门禁步骤。

### 2.5 构建与 CI/Release 的集成顺序

- 本地一键构建：`python tools/build_release.py`（npm script `npm run build:package` 亦指向它；根 `npm run build` 只是构建两个前端 workspace 的 `dist`，不打 wheel/tgz，注意区分）。构建前先调用 `sync_or_check_version.py --check` 确保所有 manifest 与 CHANGELOG 版本一致，再用 `safe_clean_release_dir` 安全清理并重建 `release-dist/`（带路径防护，防误删非预期目录）。
- CI `package` job：`needs: [backend, frontend]`（后端 pytest 与前端检查/测试/构建全过后才执行），在 Ubuntu 上跑 `build_release.py` 后紧接着跑 `verify_package.py --report release-dist/acceptance-report.json`（不传 `--zip`，自动定位唯一验收 zip）。
- Release `build` job：先校验 tag 正则与 `sync_or_check_version.py --check --tag`，跑后端 pytest 与前端全套检查后，跑 `build_release.py` + `verify_package.py`——**只有黑盒验收通过才允许进入 `publish` job 发布 GitHub Release**。因此发布到 GitHub Releases 的每个资产都已在干净 venv/npm prefix 中被证明可安装可运行。

## 3. 备选方案（Alternatives Considered）

### 方案 A：Docker-only 容器镜像交付（只发 Dockerfile / 镜像，不发 wheel 和 tgz）

- **优点**：环境完全隔离、依赖一次打包进镜像层、Linux 服务器部署标准。
- **不选为主交付的原因**：核心用户是中小学班主任，常用 Windows 办公电脑或学校内网普通 PC/小主机，很多机器没有安装 Docker Desktop（且 Windows 家庭版装 Docker/WSL2 涉及虚拟化权限与网络配置门槛），内网机器从外网拉取大镜像层也困难。Docker 是优秀的**可选补充部署方式**（用户完全可以基于我们的 wheel 自行写两行 Dockerfile），但不应成为唯一交付物。因此保留免 Docker 的原生安装包，并确保安装包内自带完整文档方便用户自行容器化。

### 方案 B：发布到公共 PyPI + npm registry，用户 `pip install teacher-desk` / `npm install -g`

- **优点**：用户一条命令从公共源安装、包管理器自动处理版本升级。
- **不选原因**：
  1. 学校内网/离线环境经常无法直连公网 PyPI/npm registry（离线环境本方案同样支持通过私有 PyPI 或本地 `PIP_FIND_LINKS` 目录安装 wheel）；
  2. 需要占用并长期维护公共 registry 包名所有权，CI 自动发布需要配置 PyPI token / npm token（`secrets.NPM_TOKEN` 等），增加凭证泄露与供应链投毒风险；
  3. 我们 tests/test_workflows.py 明确锁定 CI/Release **不得引用任何 `secrets.`**；把 wheel 与两个 tgz 作为 GitHub Releases 附件发布（用临时的 `GITHUB_TOKEN` 且仅 `publish` job 有 `contents: write`），用户从 Release 页或验收 zip 一把下载 `pip install ./teacher_desk-2.0.0-py3-none-any.whl` 与 `npm install -g ./teacher-desk-web-2.0.0.tgz` 同样简单，无需任何 registry 账号。

### 方案 C：PyInstaller / Nuitka 打包成单文件 EXE（后端 + 前端塞一个 exe）

- **优点**：Windows 用户双击 exe 即跑，理论上连 Python 都不用装。
- **不选原因**：
  1. **杀软误报严重**：PyInstaller onefile bootloader 是学校/企业 Windows Defender 与国产杀毒软件的重点误报对象，班主任双击被拦截会直接判定「软件带毒」，信任成本极高；
  2. **动态导入与资源路径陷阱多**：FastAPI/SQLAlchemy/Alembic/uvicorn 依赖大量运行时动态导入与数据文件（`script.py.mako`、versions 目录、内嵌 HTML），onefile 模式下运行时会解压到临时 `_MEIPASS` 目录，Alembic `script_location`、SQLite 相对路径、`.env` 持久化位置在 exe 重启动后容易错位或丢失；
  3. **跨平台与架构矩阵成本**：要分别产出 Windows x64、macOS Intel/ARM、Linux 包，维护多套 CI runner 与代码签名（无代码签名证书则 SmartScreen 蓝色拦截警告更吓人）；
  4. 本方案下用户只需安装 Python 3.10+ 即可 `pip install` 一个标准 wheel，行为透明、可审计、升级数据目录清晰；Node tgz 也是纯文本 JS/HTML，无编译黑盒。

### 方案 D：继续使用源码 zip + 外部 Nginx / CDN 托管前端

- **不选原因**：回到现场构建与多组件手工编排的老路；CDN 托管对纯内网/离线环境不可用，且教师端 `/` 与家长端 `/parent/` 双 base 在通用 CDN 桶上回退规则容易配错。我们的 wheel 单端口方案用一个进程天然解决了同源托管与 SPA 回退，独立 tgz + `serve.mjs` 则替代了 Nginx 的大部分轻量静态+反代职责（对只需要基础静态与反代、不想学 Nginx 配置语法的用户）。

### 方案 E：只验收「zip 能解压、`index.html` 文件存在」（静态验收，不启动安装）

- **不选原因**：`build_release.py` 内的 `verify_wheel_archive` / `verify_tgz_archive` 确实已经做了静态包内容检查（我们保留它们作为快速失败防线），但静态检查**证明不了包能被安装后正确运行**——比如 wheel 的 `entry_points.txt` 格式错误、`pip install` 后找不到 Alembic ini/script 路径、`serve.mjs` 的 `DEFAULT_DIST` 路径写错、`/api` 反代响应头 chunked 编码冲突导致浏览器收不到 body，这些都只有真正装进干净 venv 和 npm prefix、起真实子进程发 HTTP 请求才会暴露。因此验收必须走到**运行时黑盒**这一层。

## 4. 后果（Consequences）

### 4.1 正面影响

1. **一键安装、单端口即用**：标准 Python 用户 `pip install` wheel 后运行 `teacher-desk`（默认 `0.0.0.0:8001`），浏览器打开 `http://localhost:8001/` 是教师端、`http://localhost:8001/parent/` 是家长端，无需 Node、无需配 Nginx、无 CORS 烦恼；cpolar 公网穿透也只需一条隧道映射 8001。无源码机器上已有 Node 的用户也可单独用两个 tgz 起前端。
2. **构建一次、处处一致、预构建免现场编译**：前端 `dist` 在构建机/CI 上按 lockfile 统一构建并固化进 wheel 和 tgz，最终用户不再现场跑 `vite build` 或 `npm install` 几百个开发依赖，消除「我电脑上 build 得过」问题；tgz 与 `serve.mjs` 零第三方依赖，离线环境也能 `npm install --ignore-scripts` 本地 tgz 立即运行。
3. **旧数据安全升级与密钥安全默认**：已有非空 `.env` 绝不覆盖、SQLite 路径可外置到 `--data-dir`、弱密钥拒绝启动、首次自动生成 64 位随机 hex 密钥；旧库自动 `create_all + stamp head` 纳管到 Alembic 链，受管库 `upgrade head`，同时 `七下期末.xlsx` 真实学生数据绝不外泄进安装包。
4. **内外双层校验与机器可读审计**：外层 `SHA256SUMS.txt` 方便下载后解压前快速验包，内层 `SHA256SUMS.txt` + `manifest.json`（含版本、git SHA、UTC 时间、逐文件哈希与字节数）保证解压后完整性与可审计性；`verify_package.py` 用双重哈希/大小核对与 venv 内 `import` 路径断言确保「验的就是装出来的包」。
5. **零 secret CI 与可重跑发布**：整个构建和验收不需要任何仓库 secret，fork PR 也能跑；验收报告 JSON + 失败日志归档 + `redact_secrets` 脱敏让 CI 失败排查高效且安全。

### 4.2 负面代价与风险

1. **构建耗时增加且磁盘占用翻倍**：
   - `build_release.py` 要构建前端 **3 次**（两个 app 以 base `/` 构建各一次 + 家长端以 base `/parent/` 再构建一次），再跑 wheel build、tgz pack、zip 压缩；CI `package` job 又要再跑一遍 `build_release.py`（不复用 `frontend` job 的 dist，因为需要隔离可复现构建）以及真实 pip/npm 安装验收。
   - *缓解*：`build_release.py` 内部缓存 base `/` 的 dist 避免把两个 app 各构建两遍用于不同用途（实际共 3 次 Vite build：web `/`、parent `/`、parent `/parent/`，这是精确最少次数），wheel 用 `--no-isolation` 省去隔离构建环境重复装 setuptools 的时间；总耗时控制在 CI 可接受的分钟级，换取彻底验证。
2. **运行时环境仍有基础要求（并非免安装运行时 exe）**：
   - wheel 形态要求机器装有 Python `>=3.10` 且首次 `pip install` wheel 时能获取依赖（联网 PyPI/镜像或离线 wheel 目录 `PIP_FIND_LINKS`）；独立 tgz 形态要求 Node.js `>=20.19` 与 npm（虽然 `serve.mjs` 零依赖、连 `npm` 都可以只用 `node bin/serve.mjs` 直接跑而完全不执行 `npm install`，tgz 解压后 `node package/bin/serve.mjs` 即可运行）。
   - *缓解*：在验收包 `README-ACCEPTANCE.md`、交付部署文档中写明离线部署方式（提前在有网机器用 `pip download` 下载依赖 wheel 到目录，内网用 `--find-links` 安装）；提供 `run.py` / `.bat` 脚本方便 Windows 用户。注意 Node 版本门槛设为 `>=20.19`（Node 20 LTS 成熟补丁线，CI 与验收说明均建议 Node 22 LTS）。
3. **端口拓扑与 base path 双形态的认知负担**：内嵌模式家长端在 `/parent/login`（base `/parent/`），独立 tgz 家长端在 `/login`（base `/`），反代范围也有差异（后端反代/直接访问可开 `/docs`，独立 tgz 的 `serve.mjs` 只代理 `/api` 和 `/health` 不代理 `/docs`）。维护者或用户若记混路径会以为页面 404。
   - *缓解*：两套产物共用同一套路由代码靠 `import.meta.env.BASE_URL` 自适应，无需维护两套路由分支；验收器同时覆盖内嵌 `/parent/...`（校验资产前缀 `/parent/`）和独立 tgz `/login`、`/scores` 两条路径，在 CI 中锁死两种形态各自正确；在 [架构总览](../overview.md) 与部署文档中用大表格明确对照。
4. **版本号与测试/CI 耦合（已于首发前解耦）**：初稿的 CI/Release 曾以 `--zip` 字面量锁定 `teacher-desk-2.0.0-acceptance.zip`，部分测试断言写死 `"2.0.0"`，`README-ACCEPTANCE.md` 使用常量字符串。
   - *缓解（已落地）*：`verify_package.py` `resolve_source()` 修正为优先收集候选目录下唯一 `teacher-desk-*-acceptance.zip`（扁平 `release-dist/` 不满足 bundle 特征不会误命中；多个 zip 明确报歧义要求 `--zip`），`ci.yml` 与 `release.yml` 均改用无 `--zip` 的 `python tools/verify_package.py --report release-dist/acceptance-report.json`；真实版本测试断言统一从 `pyproject.toml` 读取版本，`README-ACCEPTANCE.md` 改由 `build_acceptance_readme(version)` 生成。SemVer bump 不再依赖人工同步替换十余处字符串。
5. **验收脚本黑盒环境的网络依赖**：`verify_package.py` 的 `pip install <wheel>` 默认会从 pip 配置的索引下载依赖（即使 wheel 本身已离线拿到，它的 `dependencies` 里的 fastapi/sqlalchemy 等仍需安装源）；完全断网且未预置依赖 wheel 的机器无法跑通完整验收。
   - *缓解*：验收器尊重标准 pip 环境变量（`clean_subprocess_env` 保留宿主 `PIP_INDEX_URL`、`PIP_FIND_LINKS` 等配置，只清理 `PYTHONPATH`/`VIRTUAL_ENV`），在 `README-ACCEPTANCE.md` 明确说明可配置离线包源；`--skip-npm-packages` 提供只验 wheel 的降级开关。

## 5. 相关链接

- 现行架构与测试文档：[架构总览](../overview.md)、[后端模块与分层](../backend-modules.md)、[前端架构](../frontend-architecture.md)、[测试与验收策略](../testing.md)、[目录与命名规范](../directory-conventions.md)
- 交付操作手册：[打包、验收与发布产物](../../delivery/packages-and-acceptance.md)、[配置项与部署运维](../../delivery/configuration-and-deployment.md)、[CI/CD 流水线说明](../../delivery/ci-cd.md)
- 相关 ADR：[ADR 0001：领域 Monorepo 与 React + Tailwind](0001-domain-monorepo-react-tailwind.md)、[ADR 0003：国际化与版本化交付](0003-i18n-and-versioned-delivery.md)
- 核心代码与测试：`tools/build_release.py`、`tools/verify_package.py`、`app/core/spa.py`、`app/bootstrap.py`、`app/cli.py`、`apps/web/bin/serve.mjs`、`apps/parent/bin/serve.mjs`、`pyproject.toml`；测试 `tests/test_cli_and_packaging.py`、`tests/test_packaging_tools.py`、`tests/test_packaging_manifest.py`、`tests/test_workflows.py`、`tests/test_docs_and_versions.py`。
