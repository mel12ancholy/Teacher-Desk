# 打包产物、黑盒验收与独立前端服务器

本文说明 Teacher Desk 2.0 的构建产物与验收体系：内部三类打包产物（Python wheel、两个独立 npm `.tgz`、自包含验收 zip）与面向普通用户的 **Windows 绿色免安装便携 zip**，`tools/build_release.py` 与 `tools/build_portable.py` 的构建流程、`manifest.json` 与各层 `SHA256SUMS.txt` 的哈希作用域、独立前端静态/反代服务器 `bin/serve.mjs` 的行为契约、`tools/verify_package.py`（zip 内名为 `verify.py`）的 7 步黑盒验收，以及 Windows 便携包专用验收器 `tools/verify_portable.py` 的 6 步验收与 GitHub Release 公开 3 附件边界。

相关文档：

- 构建与运行环境准备：[开发环境指南](./development.md)
- 环境变量、数据库初始化与生产部署形态：[配置与部署](./configuration-and-deployment.md)
- CI / Release 工作流中的自动打包与验收：[CI/CD 流水线](./ci-cd.md)
- 版本号同步、`CHANGELOG.md` 规范与发布流程：[版本管理与发布](./versioning-and-releases.md)
- 总体架构与软件包验收决策背景：[架构总览](../architecture/overview.md)、[文档导航](../README.md)、[项目主 README](../../README.md)

---

## 1. 产物定位与内容

`tools/build_release.py` 产出的 wheel、两个 `.tgz` 与验收 zip 属于**内部构建、黑盒验收与跨 job 交接产物**（同时供 wheel 服务器部署自行取用）；`tools/build_portable.py` 产出的 Windows 绿色免安装 zip 则是面向普通用户的开箱即用安装包。GitHub Release 公开页自 `2.0.1` 起只展示 3 个附件（便携 zip、公共 `SHA256SUMS.txt`、`acceptance-report.json`），不再公开 `.whl`、`.tgz`、内部验收 zip 与 `manifest.json`。

| 产物 | 文件名（版本以当前 `2.0.1` 为例） | 包内标识 / 入口 | 前端 base | 运行环境要求 | 适用场景 |
| --- | --- | --- | --- | --- | --- |
| Windows 绿色免安装便携 zip（对外主交付） | `teacher-desk-2.0.1-win-x64-portable.zip`（由 `tools/build_portable.py` 生成） | 顶层 `TeacherDesk/`：`runtime/` 内置 Python 3.11 与依赖、`Start Teacher Desk.bat`、`使用说明.txt`；首次运行生成 `data/` | 教师端 `/`，家长端 `/parent/`（内嵌单端口托管） | Windows 10/11 64 位；**不需要 Python、Node.js 或外部数据库服务** | **普通用户本机/局域网解压即用**：双击 `.bat` 自动建 SQLite 库并启动，详见第 9 节 |
| Python wheel | `teacher_desk-2.0.1-py3-none-any.whl` | distribution 名 `teacher-desk`；console script `teacher-desk`（`app.cli:main`，入口声明在 `pyproject.toml`） | 教师端 `/`，家长端 `/parent/`（内嵌在 `app/static/` 下） | Python >= 3.10、pip 安装后端依赖；**不需要 Node** | 单端口一体化部署：一个进程同时托管 `/api`、教师端 SPA 与家长端 `/parent/` SPA，内嵌 Alembic 迁移，启动即用 |
| 教师端 npm 包 | `teacher-desk-web-2.0.1.tgz` | npm 包名 `@teacher-desk/web`；bin 名 `teacher-desk-web`（指向包内 `bin/serve.mjs`） | **根路径 `/`** | Node.js >= 20.19（`engines.node`）与 npm；后端 API 单独运行 | 独立静态托管 + 反代 `/api`、`/health`（如前后端分进程、Nginx 反代 Node 静态服务等） |
| 家长端 npm 包 | `teacher-desk-parent-2.0.1.tgz` | npm 包名 `@teacher-desk/parent`；bin 名 `teacher-desk-parent`（指向包内 `bin/serve.mjs`） | **根路径 `/`** | Node.js >= 20.19 与 npm；后端 API 单独运行 | 独立托管家长端前端，访问路径为 `/`、`/login`、`/scores` 等根级路由 |
| 验收 zip（内部黑盒交付/验收包） | `teacher-desk-2.0.1-acceptance.zip` | 内含上述 **1 个 whl + 2 个 tgz**、`verify.py`、文档与哈希清单 | 同时包含两种形态的产物 | 验收机需 Python 3.10+、Node >= 20.19、npm；若启用 `.tgz` 检查还需能安装（见第 8 节离线说明） | 在不依赖源码 checkout 的目标机器上做可重复的黑盒交付验收；`2.0.1` 起仅作内部构建/交接产物（保存在内部 Actions artifact `release-assets` 中），**不再作为对外 Release 附件** |

### 1.1 为什么两个 `.tgz` 都用根路径 `/` 构建

`tools/build_release.py` 先以 `VITE_APP_BASE=/`（并先从子进程环境中移除已有 `VITE_APP_BASE` 再强制设为 `/`）执行根 `npm run build`，得到教师端与家长端两份 **root base** 的 `dist`，这两份 `dist` 用于：

1. 打两个独立 npm `.tgz`（`staging` 里的 `dist/`）；
2. 缓存到临时目录，供构建结束时恢复 `apps/web/dist` 与 `apps/parent/dist`。

随后构建脚本才把 `VITE_APP_BASE=/parent/` 传给 `npm run build --workspace=@teacher-desk/parent` 重新构建家长端，用于复制进 wheel 的 `app/static/parent`（教师端 `app/static/web` 直接复用第 1 步的 root base `dist`）。wheel 构建完成后，脚本在 `finally` 中把缓存的 root base `dist` 恢复回两个应用的 `dist` 目录，并清理临时嵌入的 `app/static/web` 与 `app/static/parent`。

因此：

- **wheel 内的家长端**通过 `BrowserRouter basename`（读取 `import.meta.env.BASE_URL`）挂在 `/parent/` 下，路由为 `/parent/login`、`/parent/scores`；后端单端口托管会自动处理该前缀。
- **`.tgz` 内的家长端**按 `/` 构建，由 `bin/serve.mjs` 托管在站点根路径：访问 `http://<host>:<port>/login`、`http://<host>:<port>/scores`。它的静态资源 URL 也是 `/assets/...` 而不是 `/parent/assets/...`。
- **不要**把 root base 的家长端 `.tgz` 直接挂到某个域名的 `/parent/` 子路径下而不改 base——否则 HTML 引用的 `/assets/...` 与前端路由都会指向根路径，造成 404 或路由错位。如果希望家长端独立 `.tgz` 也跑在 `/parent/` 前缀下，请自行在部署层做路径重写，或修改 `apps/parent` 构建时的 `VITE_APP_BASE` 后自行 `npm pack`（不在标准交付脚本契约内）。需要单端口 `/parent/` 一体化交付时，优先使用 wheel。

### 1.2 wheel 内容契约

`pyproject.toml` 使用 `setuptools.build_meta` 构建后端（`requires = ["setuptools>=69", "wheel"]`），`packages.find` 仅包含 `app*`（排除测试、工具、脚本目录），`package-data` 覆盖静态资源与 Alembic 脚本。`build_release.py` 的 `verify_wheel_archive` 会在构建后立刻校验 wheel 是合法 zip，并包含：

- `app/static/web/index.html` 与 `app/static/parent/index.html`；
- `app/alembic/script.py.mako` 以及至少一个 `app/alembic/versions/*.py` 迁移脚本；
- 全部 20 个后端领域模块的 `app/modules/<domain>/router.py`（`auth`、`users`、`classes`、`students`、`subjects`、`teachers`、`semesters`、`scores`、`analytics`、`dashboard`、`attendance`、`seating`、`conduct`、`points`、`homework`、`notifications`、`parent`、`settings`、`logs`、`page_access`）；
- `*.dist-info/entry_points.txt`（提供 `teacher-desk` 命令行入口）。

### 1.3 独立 npm `.tgz` 的 staging `package.json`

两个 `.tgz` 不是直接拿源码目录 `apps/web`、`apps/parent` 去 `npm pack` 的（源码包的 `package.json` 带 `"private": true`、内部 `"@teacher-desk/*": "*"` 依赖和 workspace 脚本），而是由 `build_staging_package_json(package_key, version)` 在系统临时 staging 目录中生成全新的发布清单。

生成的字段完整清单如下：

| 字段 | `@teacher-desk/web` 的值 | `@teacher-desk/parent` 的值 |
| --- | --- | --- |
| `name` | `"@teacher-desk/web"` | `"@teacher-desk/parent"` |
| `version` | `pyproject.toml` 的 `project.version`（如 `"2.0.0"`） | 同左 |
| `description` | `"Teacher Desk Teacher Frontend prebuilt dist and zero-dependency static/proxy server"` | `"Teacher Desk Parent Portal Frontend prebuilt dist and zero-dependency static/proxy server"` |
| `type` | `"module"` | `"module"` |
| `bin` | `{"teacher-desk-web": "bin/serve.mjs"}` | `{"teacher-desk-parent": "bin/serve.mjs"}` |
| `files` | `["dist", "bin"]` | `["dist", "bin"]` |
| `engines` | `{"node": ">=20.19"}` | `{"node": ">=20.19"}` |

**明确不包含的字段**：没有 `dependencies`、没有 `devDependencies`、没有 `peerDependencies`、没有 `workspaces`、没有 `private`、没有任何 `workspace:` 协议字符串。因为所有前端依赖在 `vite build` 阶段已经打进 `dist/assets/*.js` 和 `*.css`，运行期只需要 Node 内置模块。

staging 目录里还会生成：

- `dist/`：从对应的 root base `apps/<key>/dist` 完整复制；
- `bin/serve.mjs`：从 `apps/<key>/bin/serve.mjs` 原样复制（不改动源码）；
- `README.md`：由 `build_staging_readme` 生成的英文/中文混合简短使用说明（含 `npm install` 本地 tgz、`npx` / `node node_modules/.../bin/serve.mjs` 示例、CLI 与环境变量说明、SPA fallback 与代理规则摘要）。

`npm pack` 之后 `verify_tgz_archive` 会打开 `.tgz`（tar.gz）检查：

- 必须包含 `package/dist/index.html`、`package/bin/serve.mjs`、`package/package.json`；
- `package/package.json` 序列化后不得含 `"workspace:"`；
- `dependencies` 与 `devDependencies` 必须为空或未声明（`pkg.get("dependencies") or pkg.get("devDependencies")` 为假）。

由此带来两个重要性质：

- `.tgz` 安装时**不需要下载任何第三方 npm 依赖**（`npm install <tgz>` 只解包并链接 `bin`），离线环境也能装；
- 包名虽然是 `@teacher-desk/web` / `@teacher-desk/parent`，但它们只是本地 tarball 安装，不会也不应该发布到公共 npm registry（仓库源码里的 workspace 包仍是 `"private": true`）。

---

## 2. 构建前置条件与执行命令

### 2.1 构建机前置条件

- Python >= 3.10（推荐 3.11），Node.js >= 20.19（CI 使用 22），npm 10+。
- 已按开发环境要求安装依赖（`build` 包来自 `[dev]` extra，wheel 构建使用 `--no-isolation`，所以 `build`、`setuptools>=69`、`wheel` 必须已安装在当前 Python 环境中）：

```bash
# 在仓库根目录执行
python -m venv .venv
# Windows: .venv\Scripts\activate    Linux/macOS: source .venv/bin/activate
python -m pip install -e ".[dev]"
npm ci
```

- 版本与 `CHANGELOG.md` 门禁必须通过：`build_release.py` 启动后第一件事就是运行 `python scripts/sync_or_check_version.py --check`（通过 `sys.executable` 子进程调用，工作目录为仓库根）。版本不一致、缺少 `CHANGELOG.md` 当前版本段落或结构不合规会在任何清理和编译之前直接失败（详见[版本管理与发布](./versioning-and-releases.md)）。
- **不要在验收/生产机上误执行构建脚本**：`build_release.py` 必须在源码仓库根上下文中运行（`ROOT` 固定取脚本所在目录的上一级 `tools` 的父目录，与当前 shell 的 cwd 无关），并且会清空整个 `release-dist/` 目录。

### 2.2 构建命令与前置清理行为

```bash
# 方式一：直接调用构建脚本（与根 npm script 完全等价）
python tools/build_release.py

# 方式二：通过根 package.json 的 build:package 脚本
npm run build:package
```

`build_release.py` 的 `argparse` 解析器不接受任何位置参数或可选业务参数（传入未知参数会以退出码 `2` 报错）；它**永不执行任何 git 写命令**（唯一调用的 git 命令是只读的 `git rev-parse HEAD`）。

---

## 3. `build_release.py` 逐步精确行为

### 3.1 总体步骤时间线

1. **读取版本并跑版本门禁**
   - `read_project_version(root)` 用 `tomllib`（Python 3.10 回退 `tomli`）读取 `pyproject.toml` 的 `project.version` 作为唯一版本号来源 `version`。
   - 运行 `[sys.executable, scripts/sync_or_check_version.py, "--check"]`（`cwd=root`），非零退出即抛 `RuntimeError`，并附带子进程 stdout/stderr 各末尾 4000 字符。
2. **安全清空并重建 `release-dist/`（`safe_clean_release_dir`）**
   - 计算 `target = (root / "release-dist").resolve()`。
   - 路径安全检查：`target != root.resolve() / "release-dist"` 或 `root.resolve()` 不在 `target.parents` 中（例如符号链接指向仓库外部或其他盘符目录）时，抛出 `RuntimeError: Refusing to clean unexpected path: ...` 并拒绝删除。
   - 检查通过后，若 `target` 已存在则 `shutil.rmtree(target)` 整体删除，再 `mkdir(parents=True)` 重建，并创建子目录 `release-dist/packages/`。
   - **注意**：这意味着每次构建都是全量重来——上次构建留下的 `acceptance-report.json`、`acceptance-failure-logs/`、`upload/` 等也会被一并清掉。
3. **创建系统临时 staging 目录**
   - `staging_parent = tempfile.mkdtemp(prefix="teacher-desk-staging-")`（在系统临时盘，不在仓库内）。
   - 其下预先创建 `wheel-out/`（放 `python -m build` 产出的 wheel）与 `root-dist-cache/`（放 root base 的 `dist` 备份）。
   - 记录 `app/static/` 目录在构建前是否已存在（`static_preexisted`），供 `finally` 决定是否 `rmdir` 顶层空目录。
4. **第 1 阶段：root base 构建两个前端并缓存**
   - 子进程环境 `env_root = os.environ.copy()`，先 `pop("VITE_APP_BASE", None)`，再 `env_root["VITE_APP_BASE"] = "/"`。
   - 在 `cwd=root` 执行 `npm run build`（Windows 用 `npm.cmd run build`），timeout **900 秒**。根脚本实际执行 `npm run build --workspace=@teacher-desk/web --workspace=@teacher-desk/parent`（两个 workspace 的 `build` 均为 `vite build`）。
   - 校验 `apps/web/dist/index.html` 与 `apps/parent/dist/index.html` 均存在，否则立即报错；随后把两份 `dist` 复制到 `staging_parent/root-dist-cache/{web,parent}`。
5. **第 2 阶段：组装 staging 并 `npm pack` 两个 `.tgz`**
   - 对 `key` 依次取 `"web"`、`"parent"`，调用 `build_staging_tgz`：
     - 清理并重建 `staging_parent/npm-staging/<key>/`，复制 `dist/`、写入 `bin/serve.mjs`、`package.json`、`README.md`；
     - `pack_dest` 为 `release-dist/packages/`（提前 `mkdir`）；
     - 执行 `[npm_executable(), "pack", str(staging_dir), "--pack-destination", str(pack_dest)]`（`npm_executable()` 优先取 `shutil.which("npm.cmd")`，再退到 `npm`），`cwd=root`，timeout **300 秒**。
     - 定位产物：优先取 `pack_dest` 下本次新增的 `.tgz`（`len(new_tgzs) == 1` 时直接采用）；若有多个/无新增则回退解析 `npm pack` stdout 末尾的文件名行，再回退检查默认命名 `teacher-desk-web-<version>.tgz` / `teacher-desk-parent-<version>.tgz`（`STAGING_PACKAGES` 中的 `bin_name` 加版本号），都找不到则抛错。
   - 每个 `.tgz` 生成后立即执行 `verify_tgz_archive` 内容校验（见 1.3 节）。
   - 注意：两个 `.tgz` 由 npm 按包名命名，因此文件名为 `teacher-desk-web-2.0.0.tgz` 和 `teacher-desk-parent-2.0.0.tgz`（scoped 包 `@teacher-desk/web` 打包时去掉 `@` 和 `/` 变为 `teacher-desk-web`）。
6. **第 3 阶段：家长端 `/parent/` base 重建 + 内嵌静态目录 + 构建 wheel**
   - `env_parent = os.environ.copy()`，设 `env_parent["VITE_APP_BASE"] = "/parent/"`，执行 `npm run build --workspace=@teacher-desk/parent`（`cwd=root`，timeout **900 秒**），覆盖 `apps/parent/dist` 为 `/parent/` base 产物。
   - 复制静态目录到 wheel 打包位置：`apps/web/dist` → `app/static/web`，`apps/parent/dist` → `app/static/parent`（`copy_tree` 会先 `rmtree` 目标目录再复制）。
   - 先记录构建前已存在的 `root/*.egg-info` 集合 `before_egg_infos`，并**先执行 `shutil.rmtree(root / "build", ignore_errors=True)` 清空旧的 `build/` 目录**：setuptools 的 `build_py` 会往既有 `build/lib` 合并文件而不清理旧的带哈希静态资源，若不清空，重复本地发布会把上一次构建的旧 hash 静态文件混入新 wheel。
   - 执行 `[sys.executable, "-m", "build", "--wheel", "--no-isolation", "--outdir", str(wheel_tmp)]`（`cwd=root`，timeout **900 秒**）：
     - 只构建 wheel（`--wheel`），不构建 sdist；
     - `--no-isolation` 不创建隔离构建环境，直接使用当前 Python 环境里已安装的 `setuptools`、`wheel`、`build`（因此离线构建机只要装好了 `.[dev]` 就能打包，不会在构建 wheel 时再联网拉 `build-system.requires`）；
     - 产物先输出到临时目录 `staging_parent/wheel-out/`。
   - 构建阶段的即时清理移到 `finally` 统一兜底（见第 11 步），即使 `python -m build` 失败也不会把半成品 `build/lib` 留在工作区。
   - 校验 `wheel-out` 中 `teacher_desk-*.whl`（或兜底 `*.whl`）**恰好 1 个**，取第一个执行 `verify_wheel_archive` 内容校验（见 1.2 节）。
7. **第 4 阶段：复制平铺产物到 `release-dist/` 根**
   - 把 wheel 从 `wheel-out` 复制为 `release-dist/<wheel名>`（如 `teacher_desk-2.0.0-py3-none-any.whl`）。
   - 把两个 `.tgz` 从 `release-dist/packages/` 再各复制一份到 `release-dist/` 根（所以平铺根目录下有 1 whl + 2 tgz，而 `release-dist/packages/` 里只有那 2 个 tgz，wheel 不在 `release-dist/packages/` 里）。
8. **第 5 阶段：内存中组装验收 zip**
   - zip 文件名 `zip_name = f"teacher-desk-{version}-acceptance.zip"`。
   - 先收集 payload 字典 `zip_entries`（键为 zip 内正斜杠相对路径，值为文件 `bytes`）：

     | zip 内路径 | 来源 |
     | --- | --- |
     | `packages/<flat_wheel.name>` | 平铺 wheel（`teacher_desk-<version>-py3-none-any.whl`） |
     | `packages/<web tgz 名>`、`packages/<parent tgz 名>` | 两个 `.tgz` |
     | `verify.py` | 原样复制 `tools/verify_package.py` 的字节（zip 内重命名为 `verify.py`，便于脱离源码单独分发执行） |
     | `README.md` | 仓库根 `README.md` |
     | `README-ACCEPTANCE.md` | 由脚本函数 `build_acceptance_readme(version)` 按当前构建版本动态生成（非从外部文件读取，文件名示例与版本号自动一致） |
     | `docs/...` | `collect_docs_entries(root)`：遍历 `docs/` 下所有文件（`rglob("*")`），排除路径任一部分为 `__pycache__` 或 `.cache` 的文件，以相对仓库根的 POSIX 路径写入 |

     注意：zip **不包含**后端源码目录（除了打进 wheel 里的 `app` 包）、不包含 `.env`（仅 wheel 外也不带 `.env.example`——配置模板在 wheel 运行时的 `ensure_runtime_env` 逻辑里以内置模板生成）、不包含本地 `*.db`、不包含 `七下期末.xlsx`、不包含 `tools/cpolar/` 二进制、不包含 `node_modules/`。源码隐私边界同时受 `pyproject.toml` 的 packages 白名单与 `collect_docs_entries` 的目录范围保护。
   - **先算 `manifest.json` 再算内部 `SHA256SUMS.txt`**（顺序严格如下）：
     1. `manifest = build_manifest_dict(version, git_head_sha(root), build_time_utc, zip_entries)`：此时 `zip_entries` 只有 payload 文件（尚不含 `manifest.json` 和 `SHA256SUMS.txt`），而 `build_manifest_dict` 自身还会显式排除这两个名字（双保险）。
     2. `git_head_sha(root)` 执行 `git rev-parse HEAD`（`cwd=root`，`timeout=20`，`capture_output=True`），仅当返回码为 `0` 时取 stdout 去除首尾空白的结果，非零返回或任何异常都回退为字符串 `"unknown"`（纯只读操作，不执行任何 git 写操作）。
     3. `build_time_utc` 为 UTC 当前时间，格式 `YYYY-MM-DDTHH:MM:SSZ`（`dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")`）。
     4. `manifest` 序列化为 `json.dumps(manifest, indent=2, ensure_ascii=False) + "\n"`（UTF-8），写回 `zip_entries["manifest.json"]`。
     5. 调用 `build_sha256sums_text(zip_entries)` 生成内部 `SHA256SUMS.txt`：对 `zip_entries` 的键排序（此时已包含 `manifest.json`），跳过键名恰好等于 `SHA256SUMS.txt` 的条目，每行格式 `<64位小写hex>  <相对路径>`（哈希与路径之间为**两个空格**，与 GNU `sha256sum` 默认文本模式兼容），末尾带换行。因此 **zip 内部 `SHA256SUMS.txt` 包含 `manifest.json` 的哈希，只排除它自己**。
     6. `zip_entries[SHA256_FILENAME] = ...` 加入 `SHA256SUMS.txt`。
   - 写 zip：先写到 `staging_parent/teacher-desk-<version>-acceptance.zip`（`zipfile.ZipFile(..., "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6)`，按文件名排序写入，确保条目顺序确定性），再 `shutil.copy2` 复制到 `release-dist/<zip_name>`。因为 `build_time_utc` 参与 `manifest.json` 且 zip 内文件时间戳/压缩流随生成时刻变化，**两次构建的 zip 及其内部哈希清单内容不会逐字节相同**（见[版本管理与发布](./versioning-and-releases.md) 9.3 节关于重跑的解释）。
9. **解压本地直验目录 `release-dist/acceptance/`**
   - 直接用 `zipfile.ZipFile(zip_path).extractall(release_dir / "acceptance")` 把验收 zip 解压到 `release-dist/acceptance/`（这是**解压后的验收目录**，结构与 zip 内部完全一致，自带 `verify.py`）。
10. **生成顶层 `manifest.json` 与顶层 `SHA256SUMS.txt`**
    - 把根 `README.md` 复制到 `release-dist/README.md`。
    - 把第 8 步生成的同一份 `manifest_bytes` 写到 `release-dist/manifest.json`（所以**顶层 `manifest.json` 与 zip 内部 `manifest.json` 字节完全相同**——它描述的是 zip 内部清单，不是平铺目录清单！这一点极其重要，见 4.3 节）。
    - 构造 `top_hash_targets` 字典（恰好 **5 个键**）：验收 zip 文件名、平铺 wheel 文件名、2 个 `.tgz` 文件名、`manifest.json`。
    - 调用同一个 `build_sha256sums_text(top_hash_targets)` 写出 `release-dist/SHA256SUMS.txt`：因此 **顶层 `SHA256SUMS.txt` 包含 `manifest.json` 和 4 个包文件，不含 `README.md`，也不含它自身**；之后验收才生成的 `acceptance-report.json` 更不在其中（所以 `release-dist/` 里跑 `sha256sum -c SHA256SUMS.txt` 时不会报多余文件或校验和文件不存在的错）。
11. **控制台输出与 `finally` 环境恢复**
    - 正常完成时打印 `Release build complete:` 并逐行列出 `release-dist/` 根下每个文件的绝对路径和字节数，最后打印 `acceptance/` 解压目录路径，返回 `0`。
    - 无论中途哪一步抛异常，`finally` 块都会执行恢复：
      1. 若 `app/static/web` 存在则 `rmtree`；若 `app/static/parent` 存在则 `rmtree`（即移除本次嵌入的静态目录；若构建前 `app/static/` 下另有其他文件，不动那些其他文件）；
      2. 若 `not static_preexisted`（构建前 `app/static/` 不存在）且 `static_dir` 仍存在，尝试 `static_dir.rmdir()`（仅当为空目录时成功，`OSError` 忽略）；
      3. 若 `cached_dist_parent / key` 是目录（第 1 步已缓存成功），用缓存的 root base `dist` 覆盖恢复 `apps/<key>/dist`（先删后拷）；
      4. `shutil.rmtree(root / "build", ignore_errors=True)` 删除本次生成的 `build/` 目录（构建前已执行过预清理，因此这里删掉的 `build/` 全是本次产物），并删除所有不在 `before_egg_infos` 中的新建 `*.egg-info`（构建前已存在的 egg-info 保留）；
      5. `shutil.rmtree(staging_parent, ignore_errors=True)` 删除整个系统临时 staging 目录（含 `wheel-out`、npm staging、`root-dist-cache`）。

---

## 4. 平铺 `release-dist/` 布局与哈希作用域（重点）

### 4.1 构建完成后的目录树

```text
release-dist/
├── teacher_desk-2.0.1-py3-none-any.whl       # 平铺 wheel（内部构建与验收产物，不直接公开上传）
├── teacher-desk-web-2.0.1.tgz                # 平铺教师端 tgz（内部构建与验收产物）
├── teacher-desk-parent-2.0.1.tgz             # 平铺家长端 tgz（内部构建与验收产物）
├── teacher-desk-2.0.1-acceptance.zip         # 内部黑盒验收 zip（进入内部交接 artifact release-assets）
├── manifest.json                             # 与 zip 内 manifest.json 字节相同（描述 zip 内文件）
├── SHA256SUMS.txt                            # 顶层哈希清单：仅 5 个文件（见 4.2）
├── README.md                                 # 仓库根 README 的副本（不被顶层 SHA256SUMS 哈希）
├── packages/                                 # 注意：这里只有 2 个 tgz，没有 whl！
│   ├── teacher-desk-web-2.0.1.tgz
│   └── teacher-desk-parent-2.0.1.tgz
└── acceptance/                               # 验收 zip 的完整解压副本（标准 bundle 结构）
    ├── packages/                             # 1 whl + 2 tgz（共 3 个包）
    │   ├── teacher_desk-2.0.0-py3-none-any.whl
    │   ├── teacher-desk-web-2.0.0.tgz
    │   └── teacher-desk-parent-2.0.0.tgz
    ├── verify.py
    ├── README.md
    ├── README-ACCEPTANCE.md
    ├── manifest.json                         # 内部 manifest（files 列表描述本目录内文件）
    ├── SHA256SUMS.txt                        # 内部哈希清单：除自身外全部 zip 内文件（含 manifest.json）
    └── docs/                                 # 打包时仓库 docs/ 的快照（不含 __pycache__/.cache）
```

执行黑盒验收后（使用 CI 同款 `--report` 参数时），`release-dist/` 下还会多出：

- `acceptance-report.json`：验收 JSON 报告（无论成功失败都会写，除非进程被强杀或解释器在写报告前崩溃）；
- `acceptance-failure-logs/`：仅在**验收失败**时生成的子进程日志目录副本（复制时逐文件经 `redact_secrets` 脱敏）。

`.gitignore` 已忽略 `release-dist/`、`acceptance-report.json` 与 `acceptance-failure-logs/`，它们不会污染 `git status`。

### 4.2 三层清单各自的哈希范围对照

| 清单位置 | 文件类型 | 被哈希 / 被列出的条目 | 明确排除的条目 | 为什么这样设计 |
| --- | --- | --- | --- | --- |
| 本地/内部顶层 `release-dist/SHA256SUMS.txt`（进入内部 artifact `release-assets`） | GNU `sha256sum` 文本 | 5 个：`manifest.json`、`teacher-desk-<v>-acceptance.zip`、`<wheel>.whl`、`<web>.tgz`、`<parent>.tgz` | `SHA256SUMS.txt` 自身、`README.md`、`packages/` 与 `acceptance/` 目录、后生成的 `acceptance-report.json` | 供内部构建自检、staging `sha256sum -c` 与下载 `release-assets` 后审计内部 5 个文件；`README.md` 与后生成的报告不入哈希 |
| **GitHub Release 公开页面的 `SHA256SUMS.txt`**（由 `publish` 重新生成，与本地同名文件不同！） | GNU `sha256sum` 文本 | **2 个**：`teacher-desk-<v>-win-x64-portable.zip` 与 `acceptance-report.json` | `SHA256SUMS.txt` 自身（以及所有未公开的内部 whl/tgz/验收 zip/manifest） | `2.0.1` 起公开 Release 只有便携 zip、公共 `SHA256SUMS.txt`、`acceptance-report.json` 3 个附件，公共清单覆盖除自身外的另外 2 个公开文件 |
| 顶层 `release-dist/manifest.json`（== zip 内 `manifest.json`） | JSON（`version`、`git_sha`、`build_time_utc`、`files`） | `files` 数组：`{path, sha256, size}`，按 `path` 字典序排列，覆盖 **zip 内 payload 文件**（`packages/` 下 3 个包、`verify.py`、`README.md`、`README-ACCEPTANCE.md`、全部 `docs/...`） | `manifest.json` 自身、`SHA256SUMS.txt`、`release-dist/` 平铺副本 | 它本质是**验收 bundle（zip）内部的文件清单**，提供每个文件的字节数和 SHA-256 双校验，不是平铺 `release-dist/` 目录的清单 |
| zip 内 / `release-dist/acceptance/` 的 `SHA256SUMS.txt` | GNU `sha256sum` 文本 | zip 内除 `SHA256SUMS.txt` 以外的**全部文件**（包含 `manifest.json`、3 个包、`verify.py`、两个 README、`docs/...`） | 仅 `SHA256SUMS.txt` 自身 | 用于解压后 `sha256sum -c` 或 `verify_package.py` 一键核对 bundle 内所有文件（含 `manifest.json` 防篡改） |

### 4.3 为什么没有“自哈希悖论”

哈希清单设计中最常见的错误是让 `manifest.json` 记录自己的哈希、或让 `SHA256SUMS.txt` 记录自己的哈希——这在数学上几乎不可能构造出不动点。本项目通过**分层与排除**彻底避免自引用：

1. **`manifest.json` 不列自己和 `SHA256SUMS.txt`**：`files` 只覆盖在写 `manifest.json` 之前已经确定的 payload 文件（包、脚本、README、文档），此时 `manifest.json` 的字节尚未生成，所以计算它的 `files` 列表时不需要引用自己的哈希。
2. **内部 `SHA256SUMS.txt` 包含 `manifest.json` 但排除自身**：先把 `manifest.json` 的字节完全定稿并放入 `zip_entries`，再对其余所有条目（含已生成的 `manifest.json`）算 SHA-256 写 `SHA256SUMS.txt`。如果攻击者同时篡改 `manifest.json` 与包文件，`SHA256SUMS.txt` 里的 `manifest.json` 哈希就会不匹配；`verify_package.py` 会同时跑 `SHA256SUMS.txt` 和 `manifest.json` 两重校验（见 6.2 节）。
3. **顶层 `SHA256SUMS.txt` 包含顶层 `manifest.json` 和 zip 但排除自身**：由于顶层 `manifest.json` 与 zip 内部 `manifest.json` 是同一份字节，只要 zip 没被换、顶层 `manifest.json` 与 zip 内清单一致，顶层 5 个文件的哈希链就是闭合的；`SHA256SUMS.txt` 自身完整性由发布渠道/HTTPS/签名渠道保障（`verify_package.py` 的 `parse_sha256sums` 还会主动拒绝 `SHA256SUMS.txt` 出现在清单条目里，报 `Invalid SHA256SUMS entry`）。
4. **不要把平铺 `release-dist/` 当作 `--bundle-dir` 或内部 `sha256sum -c` 目录去校验内部清单**：顶层 `manifest.json` 的 `files` 路径是 `packages/teacher_desk-...whl`、`verify.py`、`README-ACCEPTANCE.md` 等 **zip 内部相对路径**，在平铺 `release-dist/` 下根本不存在 `verify.py` 和 `README-ACCEPTANCE.md`，`packages/` 下也没有 whl。平铺 `release-dist/` 只能用来跑**顶层** `sha256sum -c SHA256SUMS.txt`；要按 `manifest.json` 校验或跑 `verify.py`，请进入解压目录（`release-dist/acceptance/` 或自行解压 zip 的目录）。

### 4.4 `manifest.json` 字段结构

```json
{
  "version": "2.0.0",
  "git_sha": "0123456789abcdef0123456789abcdef01234567",
  "build_time_utc": "2026-12-29T13:45:00Z",
  "files": [
    {
      "path": "README-ACCEPTANCE.md",
      "sha256": "<64-hex-lowercase>",
      "size": 4123
    }
  ]
}
```

- `version`：来自 `pyproject.toml` `project.version`。
- `git_sha`：`git rev-parse HEAD` 的 commit hash（**当前 HEAD 的提交哈希，不代表工作区是否干净**；本地有未提交修改时它仍是基线 HEAD，正式交付应以干净 tag 触发的 Release CI 构建为准）。非 git 环境回退 `"unknown"`。
- `build_time_utc`：UTC 时间字符串，固定 `YYYY-MM-DDTHH:MM:SSZ`（秒级精度，无时区偏移量后缀 `+00:00`，直接以 `Z` 结尾）。
- `files`：数组，每项含 `path`（POSIX 相对路径）、`sha256`（小写十六进制）、`size`（字节整数）。顶层 `manifest.json` 与 zip 内 `manifest.json` 内容一致。

---

## 5. 手工校验 SHA-256 清单

### 5.1 Linux / macOS / Git Bash（GNU `sha256sum` 兼容环境）

在**平铺 `release-dist/` 目录**校验 5 个顶层文件：

```bash
cd release-dist
sha256sum -c SHA256SUMS.txt
```

预期输出 5 行 `: OK`（退出码 `0`）：

```text
manifest.json: OK
teacher-desk-2.0.0-acceptance.zip: OK
teacher-desk-parent-2.0.0.tgz: OK
teacher-desk-web-2.0.0.tgz: OK
teacher_desk-2.0.0-py3-none-any.whl: OK
```

在**解压后的验收目录**（如 `release-dist/acceptance/`）校验内部清单（条目数等于 zip 内文件总数减 1，包含 `manifest.json`）：

```bash
cd release-dist/acceptance
sha256sum -c SHA256SUMS.txt
```

> 注意：Windows 下用 Git Bash 执行 `sha256sum -c` 时，确保 `SHA256SUMS.txt` 没有 CRLF 行尾（构建脚本用 Python `write_text` 默认换行写入，在 Windows 上文本模式可能把 `\n` 转成 `\r\n`；GNU coreutils 的 `sha256sum` 较新版本能处理 CRLF，若报 `\r: No such file or directory` 可先 `sed -i 's/\r$//' SHA256SUMS.txt` 或改用下面的 PowerShell 校验脚本——PowerShell 脚本按行解析不受 CRLF 影响）。另外 `build_release.py` 内部生成的文本带 `\n`，经 `Path.write_text(encoding="utf-8")` 写入；Linux CI 上是 LF，Windows 本地可能为 CRLF，这不影响 Python 解析器（`splitlines()` 自动处理两种行尾）。

### 5.2 Windows `certutil`（单文件）

`certutil` 不能一次性读取清单批量校验，需逐个文件执行（注意 `certutil -hashfile` 默认输出 SHA256 需确认算法参数写的是 `SHA256`）：

```bat
cd /d D:\DD-CLASS-main\release-dist
certutil -hashfile teacher_desk-2.0.0-py3-none-any.whl SHA256
certutil -hashfile teacher-desk-web-2.0.0.tgz SHA256
certutil -hashfile teacher-desk-parent-2.0.0.tgz SHA256
certutil -hashfile teacher-desk-2.0.0-acceptance.zip SHA256
certutil -hashfile manifest.json SHA256
```

把输出的十六进制串（忽略空格）与 `SHA256SUMS.txt` 中对应文件名左侧的 64 位哈希对比（不区分大小写）。

### 5.3 Windows PowerShell 批量校验脚本（推荐）

以下脚本可直接粘贴到 PowerShell 中运行，读取当前目录 `SHA256SUMS.txt` 并逐项比对，发现缺失或不一致时以非零退出码退出：

```powershell
# 用法：先 cd 到 release-dist（校验顶层清单）或解压目录 / release-dist/acceptance（校验内部清单）
$ErrorActionPreference = 'Stop'
$failed = 0
Get-Content -LiteralPath .\SHA256SUMS.txt -Encoding UTF8 | ForEach-Object {
    $line = $_.Trim()
    if (-not $line -or $line.StartsWith('#')) { return }
    if ($line -match '^([0-9a-fA-F]{64})\s+\*?(.+)$') {
        $expected = $Matches[1].ToLowerInvariant()
        $relPath = $Matches[2].Trim().Replace('/', [IO.Path]::DirectorySeparatorChar)
        if (-not (Test-Path -LiteralPath $relPath -PathType Leaf)) {
            Write-Host "MISSING  $relPath" -ForegroundColor Red
            $failed++
            return
        }
        $actual = (Get-FileHash -LiteralPath $relPath -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($actual -eq $expected) {
            Write-Host "OK       $relPath" -ForegroundColor Green
        } else {
            Write-Host "MISMATCH $relPath`n  expected: $expected`n  actual:   $actual" -ForegroundColor Red
            $failed++
        }
    } else {
        Write-Host "BAD LINE $line" -ForegroundColor Red
        $failed++
    }
}
if ($failed -gt 0) { throw "$failed checksum entry(ies) failed" }
Write-Host "All checksums verified OK."
```

### 5.4 GitHub Release 下载后平铺文件校验

`release.yml` 上传到 GitHub Release 附件区的恰好是 **3 个平铺文件**（Windows 绿色免安装 zip `teacher-desk-<v>-win-x64-portable.zip`、公共 `SHA256SUMS.txt`、`acceptance-report.json`）。

- **完整校验（推荐审计/管理员做）**：把这 3 个文件放在**同一个空目录**中，运行 `sha256sum -c SHA256SUMS.txt`（或上面的 PowerShell 脚本，它按行解析 `<hex>  <文件名>` 逐个核对，同样适用于 2 项清单），应看到 **2 项全部 `OK`**（公共清单只列便携 zip 和 `acceptance-report.json`，不会列出清单自身）。同时打开 `acceptance-report.json` 确认 `success: true` 且 `summary.failed` 为 `0`。
- **只下载了便携 zip 的普通用户**：`sha256sum -c` 会因找不到清单里另一项 `acceptance-report.json` 而报该行 FAILED（但便携 zip 那一行仍显示 `OK`）。此时更简单的做法是用 PowerShell 计算哈希后与 `SHA256SUMS.txt` 里便携 zip 所在行对比：

```powershell
# 在只放着便携 zip 和 SHA256SUMS.txt 的目录执行
$zip = Get-ChildItem .\teacher-desk-*-win-x64-portable.zip | Select-Object -First 1
(Get-FileHash -LiteralPath $zip.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
Select-String -Path .\SHA256SUMS.txt -Pattern ([regex]::Escape($zip.Name))
```

上面打印出的 64 位哈希与 `Select-String` 输出中该文件名前的哈希一致即完整无损。注意 `verify_portable.py` 的黑盒报告（`portable-acceptance-report.json`）在 CI 中作为门禁运行，**不作为第 4 个附件公开上传**。

---

## 6. 独立前端服务器 `bin/serve.mjs`

两个 `.tgz` 各带一个完全由 Node 内置模块实现的静态服务器：`apps/web/bin/serve.mjs` 和 `apps/parent/bin/serve.mjs`（两者代码逻辑相同，仅 `DEFAULT_PORT` 与启动/报错日志前缀不同——教师端日志标签 `[teacher-desk-web]`、家长端 `[teacher-desk-parent]`）。它们只 `import` `node:http`、`node:https`、`node:fs`、`node:path`、`node:url`，没有任何第三方运行时依赖。

### 6.1 启动方式、CLI 参数与环境变量

支持三种等价启动方式（在把 `.tgz` 安装到某个项目目录后，或通过 `npm install -g` 安装后）：

```bash
# 1. 通过 npm 链接的 bin 命令（teacher-desk-web / teacher-desk-parent）
API_TARGET=http://127.0.0.1:8001 teacher-desk-web --port 3000
API_TARGET=http://127.0.0.1:8001 teacher-desk-parent --port 5174

# 2. 通过 npx 调用包内 bin（tarball 安装后位于 node_modules/.bin）
API_TARGET=http://127.0.0.1:8001 npx teacher-desk-web --port 3000

# 3. 直接用 node 运行脚本（不依赖 bin 链接）
API_TARGET=http://127.0.0.1:8001 node node_modules/@teacher-desk/web/bin/serve.mjs --port 3000
```

参数解析规则（`parseArgs`）：只识别以 `--` 开头的参数；支持 `--key=value` 和 `--key value` 两种写法；`--help`（不带值时）置布尔 `true`；非 `--` 开头的位置参数被忽略。

| CLI 参数 | 对应环境变量 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `--host` | `HOST` | `0.0.0.0` | 监听网卡地址；仅本机调试可传 `127.0.0.1` |
| `--port` | `PORT` | 教师端 `3000`；家长端 `5174` | 监听端口。经 `Number(...)` 转换，必须是 `0` 到 `65535` 的整数，否则向 stderr 打印 `Invalid port:` 并 `process.exit(1)`。**传 `0` 表示由操作系统分配随机空闲端口**，启动日志里会打印实际绑定的端口（`server.address().port`） |
| `--api-target` | `API_TARGET` | `http://127.0.0.1:8001` | 后端 API 源站 URL，支持 `http://` 与 `https://`（按 `apiTarget.protocol === 'https:'` 自动选用 `https.request` 或 `http.request`）。不是合法 URL 时抛 `Invalid API_TARGET: ...` 并以退出码 `1` 退出 |
| `--dist` | `DIST_DIR` | 包内 `dist`（相对 `bin/` 上一级目录解析，即 `path.resolve(SCRIPT_DIR, '..', 'dist')`） | 静态文件根目录（应包含 `index.html`） |
| `--help` | — | 关闭 | 打印 `Usage: node bin/serve.mjs [--host H] [--port N] [--api-target URL] [--dist DIR]` 并以退出码 `0` 退出，不启动服务器 |

优先级均为 **CLI 参数 > 环境变量 > 默认值**（如 `args.host || process.env.HOST || '0.0.0.0'`、`args.port || process.env.PORT || DEFAULT_PORT`）。

启动成功日志示例（stdout，单行）：

```text
[teacher-desk-web] serving /abs/path/to/dist on http://0.0.0.0:3000 (API_TARGET=http://127.0.0.1:8001)
```

### 6.2 编程接口：`createServer` 导出

`serve.mjs` 导出命名函数 `createServer(options = {})`（仅当 `process.argv[1]` 解析后与脚本自身路径一致时才作为 CLI 启动监听，因此可以被其他 ESM 脚本 `import` 而不自动占用端口）：

```js
import { createServer } from './node_modules/@teacher-desk/web/bin/serve.mjs'

const server = createServer({
  distDir: '/srv/teacher-desk/web-dist', // 可选；缺省读 process.env.DIST_DIR，再缺省用包内 dist
  apiTarget: 'http://127.0.0.1:8001',    // 可选；缺省读 process.env.API_TARGET，再缺省 http://127.0.0.1:8001
})

server.listen(3000, '127.0.0.1')
```

`createServer` 返回尚未调用 `listen` 的 Node `http.Server` 实例。注意 `createServer(options)` 只读取 `options.distDir` 和 `options.apiTarget`（忽略 `options.host`/`options.port`），监听地址和端口由调用方在返回的 `server` 上调用 `server.listen(port, host)` 指定；若 `apiTarget` 不是合法 URL，`createServer` 会同步抛 `Error`（CLI 入口捕获后以退出码 `1` 退出）。

### 6.3 反向代理规则（`/api`、`/api/*`、`/health`）

判定函数 `shouldProxy(pathname)` 的条件是**精确布尔逻辑**：

```text
pathname === '/api'  OR  pathname.startsWith('/api/')  OR  pathname === '/health'
```

由此得出以下精确边界：

- **会被代理**：`/api`、`/api/auth/login`、`/api/settings/public`、`/api/...`（含查询串 `?page=1`）、`/health`。
- **不会被代理**：`/docs`、`/redoc`、`/openapi.json`（它们不以 `/api` 开头也不是 `/health`！），以及 `/apiary` 这类只是前缀像但不是 `/api` 或 `/api/` 的路径。在 `serve.mjs` 模式下访问 `/docs` 或 `/openapi.json` 会走静态文件查找并因文件不存在而 **fallback 到前端 `index.html`（返回 200 HTML）**，不会到达 FastAPI 的 Swagger UI。需要看 Swagger / OpenAPI JSON 时请直接访问后端端口（默认 `http://127.0.0.1:8001/docs` 与 `/openapi.json`），或在前置 Nginx 上单独配置 `/docs`、`/openapi.json` 反代。
- **后端 `API_TARGET` 带子路径前缀时的拼接规则**：

  ```text
  targetPath = (apiTarget.pathname === '/' ? '' : apiTarget.pathname.replace(/\/$/, '')) + pathname + search
  ```

  例如 `API_TARGET=http://127.0.0.1:8001`（`pathname` 为 `/`）时，请求 `/api/users?x=1` 原样转发为 `/api/users?x=1`；若设 `API_TARGET=https://example.com/backend`，则 `/api/users` 转发为 `https://example.com:443/backend/api/users`（注意前端 `axios` baseURL 是 `/api`，后端路由本身也以 `/api` 开头，所以 `API_TARGET` 通常只需给到 scheme + host + port，不带路径前缀）。

代理请求与响应处理细节：

- **请求头**：
  - 先浅拷贝原始 `req.headers`，`delete headers.connection`；
  - `headers.host = apiTarget.host`（`Host` 改为目标后端的 `host:port`）；
  - `headers['x-forwarded-host'] = req.headers.host || ''`（记录浏览器原始 Host）；
  - `headers['x-forwarded-proto'] = 'http'`（硬编码 `'http'`，因为 `serve.mjs` 自身监听的是 HTTP；TLS 终结应在更外层 Nginx/cpolar 完成）；
  - `X-Forwarded-For`：若客户端已带 `x-forwarded-for` 则追加 `${原值}, ${req.socket.remoteAddress}`，否则设为 `req.socket.remoteAddress`（后端限流取 XFF 首段作为客户端 IP——直接暴露 `serve.mjs` 到不可信公网时，客户端可自带伪造 XFF 首段绕过 IP 限流，公网部署建议前面再加一层会覆盖/清洗 XFF 的反向代理）；
  - 其余请求头（含 `Authorization`、`Content-Type`、`Cookie` 等）原样透传，方法（GET/POST/PUT/PATCH/DELETE 等）与请求体（`req.pipe(proxyReq)` 流式转发）保留。
- **超时与错误**：
  - `transport.request` 设 `timeout: 60000`（60 秒无活动触发 timeout，回调里 `proxyReq.destroy(new Error('proxy timeout'))`）；
  - 请求异常或超时触发 `'error'` 回调：若响应头尚未发出则写 `502` 且 `Content-Type: application/json; charset=utf-8`，随后 `res.end(JSON.stringify({ detail: 'Bad Gateway', error: err.code || 'proxy_error' }))`（例如后端未启动连接被拒时 `error` 为 `"ECONNREFUSED"`，超时销毁时为 `"proxy_error"` 或对应错误码）；
  - 若响应头已经发给客户端再出错（如流中断），不会重复 `writeHead`，直接 `res.end`；
  - 客户端中途断开（`req` 触发 `'aborted'`）时调用 `proxyReq.destroy()` 取消上游请求。
- **上游响应头**：浅拷贝 `proxyRes.headers`，**同时删除 `transfer-encoding` 和 `connection`**（因为 Node HTTP 客户端已把 chunked 响应解块，交给 Node 重新分帧），以 `proxyRes.statusCode || 502` 写回响应头并 `proxyRes.pipe(res)` 流式回传；`proxyRes` 流错误时 `res.destroy()`。

### 6.4 静态文件、SPA fallback、MIME 与缓存头

对非代理请求的处理顺序：

1. **URL 解析**：`new URL(req.url || '/', 'http://localhost')` 并 `decodeURIComponent(u.pathname)`；若 URL 或百分号编码非法（`decodeURIComponent` 抛错）则捕获返回 `{ pathname }` 失败，直接响应 **400 `Bad Request`**（`text/plain; charset=utf-8`，`Cache-Control: no-store`）。
2. **HTTP 方法限制**：非代理请求只接受 `GET` 和 `HEAD`；其他方法（POST/PUT/DELETE 等打到非 `/api` 路径）一律返回 **405 `Method Not Allowed`**（带 `Cache-Control: no-store`），不会 fallback 成 HTML。`HEAD` 请求正常返回状态码和响应头但不写响应体。
3. **目录穿越防护**：
   - `distRoot` 解析为绝对路径并确保末尾带路径分隔符 `distWithSep`；`relativePath = pathname.replace(/^\/+/, '')`（空则设为 `'index.html'`）；
   - `candidate = path.resolve(distRoot, relativePath)`，若 `candidate !== distRoot` 且不以 `distWithSep` 开头（说明 `..` 等穿越到了静态根目录之外），直接返回 **404 `Not Found`**（不 fallback！）。
4. **目录索引**：若 `fs.stat(candidate)` 显示 `candidate` 是目录，则把 `candidate` 改为 `candidate/index.html`。
5. **文件存在性、fallback 与 404 规则**（`trySendFile`）：
   - 目标文件存在且 `stat.isFile()` 为真 → 返回 **200**，流式发送文件内容；
   - 目标不存在、或目标不是普通文件（例如是个目录但目录下没有 `index.html`）时：
     - 若路径属于静态资源路径（`pathname === '/assets'`、`pathname.startsWith('/assets/')` 或 `pathname.startsWith('/static/')`）→ 直接返回 **404 `Not Found`**（`text/plain`，`Cache-Control: no-store`），**不做 SPA fallback**；
     - 若当前尝试的已经是 `index.html`（`isIndex` 为真，避免无限递归）→ 返回 **404 `Not Found`**；
     - 其余非资源路径（如 `/`、`/login`、`/dashboard`、`/students/123` 等任意前端路由，甚至带 `.html` 后缀的非 assets 路径）→ **fallback 读取 `distRoot/index.html`**：
       - 若 `index.html` 存在 → 返回 **200 HTML**；
       - 若 `dist` 目录本身缺失或没有 `index.html` → 返回 **404 `Not Found`**。

MIME 类型映射表（按 `path.extname(filePath).toLowerCase()` 查表，未知扩展名回退 `application/octet-stream`）：

| 扩展名 | Content-Type | 扩展名 | Content-Type |
| --- | --- | --- | --- |
| `.html` | `text/html; charset=utf-8` | `.jpg` / `.jpeg` | `image/jpeg` |
| `.js` / `.mjs` | `text/javascript; charset=utf-8` | `.gif` | `image/gif` |
| `.css` | `text/css; charset=utf-8` | `.webp` | `image/webp` |
| `.json` / `.map` | `application/json; charset=utf-8` | `.ico` | `image/x-icon` |
| `.svg` | `image/svg+xml` | `.woff` / `.woff2` | `font/woff` / `font/woff2` |
| `.png` | `image/png` | `.ttf` | `font/ttf` |
| `.txt` | `text/plain; charset=utf-8` | `.webmanifest` | `application/manifest+json` |

`Cache-Control` 与 `Content-Length` 规则（仅对成功返回文件的 200 响应设置，简单文本错误响应统一 `Cache-Control: no-store`）：

| 请求情况 | Cache-Control |
| --- | --- |
| 命中的 `relativePath` 是 `index.html`（即请求 `/` 或 `/index.html`，以及直接以 `index.html` 为相对路径的文件） | `no-cache` |
| 其他路径且 `pathname.startsWith('/assets/')` | `public, max-age=31536000, immutable`（1 年强缓存，适合 Vite 带内容哈希的静态产物） |
| 其余静态文件（或 fallback 读取根 `index.html` 的 SPA 路由——注意 fallback 进入递归时 `isIndex=true`，且 `pathname` 仍是原请求路径如 `/login`，不匹配 `/assets/` 前缀） | fallback 的 SPA 路由实际走 `isIndex=true` 分支为 `no-cache`；其他非 `/assets/` 真实文件（如 `/favicon.svg`）为 `public, max-age=3600` |

### 6.5 优雅关闭与信号处理

CLI 模式下注册 `SIGINT` 和 `SIGTERM` 监听：

- 收到信号调用 `shutdown()`：`server.close(() => process.exit(0))` 停止接受新连接并等待已有连接结束后退出；
- 同时调用 `server.closeAllConnections?.()`（若 Node 版本支持该方法——Node 18.2+ 支持，本项目要求 >=20.19 故一定支持）主动关闭已有空闲/活跃连接；
- 再兜底设置 `setTimeout(() => process.exit(0), 3000).unref()`：即使仍有长连接未释放，**最多 3 秒内强制正常退出（退出码 `0`）**，保证 `verify_package.py` 或进程管理器 `terminate` 时不会悬挂。
- 服务器 `'error'` 事件（例如端口已被占用 `EADDRINUSE`）打印 `[teacher-desk-web] server error: <message>` 到 stderr 并 `process.exit(1)`。

---

## 7. 黑盒验收工具 `verify_package.py` / `verify.py`

### 7.1 两种形态与运行依赖

- 仓库内路径为 `tools/verify_package.py`；打进验收 zip 根目录时文件名为 `verify.py`（内容与构建时 `tools/verify_package.py` 字节完全一致）。
- 验收脚本本身**只用 Python 标准库**（`argparse`、`urllib.request`、`subprocess`、`venv`、`zipfile`、`tarfile` 不用、`json`、`hashlib`、`socket`、`re`、`shutil`、`tempfile`、`HTMLParser` 等），可以直接从 zip 里单独拷到任何装了 Python 3.10+ 的机器上运行，不需要项目源码在磁盘上。
- 除标准库外，它调用的外部可执行程序为：
  - 当前 Python 解释器 `sys.executable` / 新建 venv 的 `python` 与 `teacher-desk` console script；
  - 外部 `pip`（通过 `<venv_python> -m pip` 调用）；
  - `node`（必须在 `PATH` 中，`shutil.which("node")` 找不到则 npm 检查报错）；
  - `npm` / `npm.cmd`（`npm_executable()` 优先 `shutil.which("npm.cmd")`，再 `shutil.which("npm")`，最后兜底字符串 `"npm"`）；
  - Windows 下清理进程用系统自带 `taskkill`。
- **从不执行 git 命令，也不修改源码目录**：`main()` 在跑检查前执行 `os.chdir(str(verifier.work_dir))` 把进程工作目录切到 `work_dir`，确保子进程探测 `import app` 时不会意外 import 源码树里的 `app/`。

### 7.2 CLI 参数完整表

```bash
python verify.py [--zip PATH | --bundle-dir DIR] [--work-dir DIR] [--keep-work-dir]
                 [--report PATH] [--skip-npm-packages]
                 [--help]
```

| 参数 | 类型 / 默认值 | 说明 |
| --- | --- | --- |
| `--zip PATH` | 字符串路径，默认 `None` | 指定 `teacher-desk-*-acceptance.zip` 文件路径（相对路径相对**启动时原始 cwd** 解析，支持绝对路径和 `~` 展开）。脚本会把该 zip 解压到 `<work_dir>/unpacked` 作为被验收源目录 |
| `--bundle-dir DIR` | 字符串路径，默认 `None` | 指定**已解压的标准验收目录**（目录内直接有 `packages/`（1 whl + 2 tgz）、`SHA256SUMS.txt`、`manifest.json`）。相对路径同样相对启动时原始 cwd 解析。与 `--zip` **互斥**：同时传入两者时 `parser.error("Specify either --zip or --bundle-dir, not both")` 以退出码 **2** 终止（尚未创建任何目录） |
| `--work-dir DIR` | 字符串路径，默认 `None` | 验收工作目录（存放 `venv/`、`runtime/`、`npm-web/`、`npm-parent/`、`unpacked/`、`logs/`）。未指定时用 `tempfile.mkdtemp(prefix="teacher-desk-verify-")` 在系统临时目录创建（路径中常见形如 `.../temp/teacher-desk-verify-xxxxxxxx/`）。显式传入与否会影响**成功时**的清理策略（见 7.8 节） |
| `--keep-work-dir` | flag（`action="store_true"`），默认 `False` | **仅在验收成功时生效**：保留整个 `work_dir` 不删（方便检查运行库、手工进入 venv 复现）。失败时本来就保留，与此 flag 无关 |
| `--report PATH` | 字符串路径，默认 `None` | JSON 报告输出路径。默认写到 `<original_cwd>/acceptance-report.json`；显式传入时相对**原始 cwd** 解析为绝对路径（因此在 `os.chdir(work_dir)` 之后写报告也不会写歪位置）。父目录不存在会自动 `mkdir(parents=True, exist_ok=True)` |
| `--skip-npm-packages` | flag，默认 `False` | 跳过第 6、7 步（两个 npm `.tgz` 的安装与 `serve.mjs` 检查）。跳过后总共执行 **5 个** `checks`（纯后端 wheel 黑盒验收）。注意第 1–4 步和报告里 `summary` 的统计都按实际执行的项计算 |

退出码约定：

- **`0`**：当且仅当 `verifier.checks` **非空**且其中每一项的 `status` 都等于 `"passed"`（`success = bool(verifier.checks) and all(c["status"] == "passed" for c in verifier.checks)`）。
- **`1`**：任何一项检查失败、发生未预期外层异常（追加 `fatal_error`）、或 `checks` 为空。
- **`2`**：`argparse` 参数解析错误（包括 `--zip` 与 `--bundle-dir` 同时给出、缺少参数值、未知选项），此时不会写 JSON 报告。
- `--help` 正常打印帮助并以 `0` 退出。
- 若用户按 `Ctrl+C`（`KeyboardInterrupt` 继承 `BaseException` 而非 `Exception`）：外层 `except Exception` 不会捕获它，但 `finally` 仍会完整执行——先 `os.chdir` 恢复启动时工作目录，再 `cleanup(False)` 保留现场/复制失败日志、写报告（此时 `success` 保持 `False`），随后 `KeyboardInterrupt` 继续抛出导致进程非零退出（通常显示 traceback），不会执行末尾的 `return 0 if success else 1`。

### 7.3 路径预解析与源目录默认定位规则

`Verifier.__init__` 在 `main()` 执行 `os.chdir(work_dir)` **之前**就完成了所有路径的绝对化（这是本工具的一个关键修复点，单元测试 `test_relative_zip_and_bundle_resolve_against_original_cwd_after_chdir` 专门验证了这一点）：

- `self.original_cwd = Path.cwd()`：启动时原始工作目录。
- `self.zip_arg`：`Path(args.zip).expanduser().resolve()`（非空时），`self.bundle_dir_arg` 同理。因此显式传 `python tools/verify_package.py --zip release-dist/teacher-desk-2.0.0-acceptance.zip` 这种相对路径完全正常——它先被解析成 `<仓库根>/release-dist/...` 绝对路径，再 `chdir` 到临时目录去解压它。
- `self.report_path`：同样预解析为绝对路径（默认 `<original_cwd>/acceptance-report.json`）。
- `self.work_dir`：`Path(args.work_dir).resolve()` 或自动 `mkdtemp` 路径，同样基于原始 cwd 解析。

`resolve_source()` 的查找顺序（仅在第 1 步 `resolve_source` 检查内执行）：

1. 若传了 `--zip`：
   - 文件不存在 → 抛 `VerificationError: Zip not found: <绝对路径>`；
   - 存在 → 调 `resolve_zip_path(zip_path, work_dir / "unpacked")`：
     - 若 `unpacked` 已存在先 `shutil.rmtree` 再 `mkdir(parents=True)`；
     - **Zip Slip 防护**：遍历 `zf.infolist()`，若任何成员的 `Path(filename).parts` 含 `".."` 或 `filename` 以 `"/"` 或 `"\\"` 开头（绝对路径/盘符路径），抛 `VerificationError: Unsafe zip member: ...` 拒绝解压；
     - 全部安全后 `zf.extractall(unpack_dir)`，返回 `unpack_dir` 作为 `source_dir`。
2. 否则若传了 `--bundle-dir`：
   - 目录不存在（或不是目录）→ 抛 `VerificationError: Bundle dir not found: <绝对路径>`；
   - 存在 → 直接返回该目录作为 `source_dir`（不复制、不解压，验收过程中的临时 venv 等仍放在 `work_dir`）。
3. 两者都没传时的**自动定位**（仅用于不带参数直接运行 `verify.py` 的便利场景）：
   - `script_dir = Path(__file__).resolve().parent`（`verify.py` 所在目录；在仓库内运行 `tools/verify_package.py` 时就是 `<repo>/tools`）。
   - `base_dirs = [self.original_cwd, script_dir, script_dir.parent]`（依次是：启动时 cwd、脚本所在目录、脚本所在目录的父目录）。
   - `script_dir = self.script_dir`（默认 `Path(__file__).resolve().parent`，测试可覆盖以隔离仓库真实目录），`base_dirs = [self.original_cwd, script_dir, script_dir.parent]`；对每个 base 目录展开 3 个候选位置 `d`、`d / "release-dist"`、`d / "release-dist" / "acceptance"`，按 `Path.resolve()` 去重得到 `candidates_dir`。
   - **优先收集验收 zip（而不是把平铺 `release-dist/` 当 bundle）**：在所有去重候选目录下收集所有 `teacher-desk-*-acceptance.zip` 文件（同样按 `resolve()` 路径去重）：
     - 恰好 **1 个** zip → 调 `resolve_zip_path` 解压到 `<work_dir>/unpacked` 并返回；
     - **多于 1 个** zip → 抛 `VerificationError: Multiple acceptance zips found (...); specify --zip explicitly`（不静默取 `matches[0]` 选错包），要求显式传 `--zip`；
     - **0 个** zip → 进入真实 bundle 目录回退判定。
   - **真实 bundle 目录回退判定（`_is_acceptance_bundle_dir`）**：要求目录同时满足 `(d / "verify.py").is_file()` 为真、`packages/` 为目录且其中**恰好 1 个 `.whl` 和 2 个 `.tgz`**。满足条件的目录：
     - 恰好 **1 个** → 直接返回该目录作为 `source_dir`；
     - **多于 1 个** → 抛 `VerificationError: Multiple acceptance bundle directories found (...); specify --bundle-dir explicitly`；
     - **0 个** → 抛 `VerificationError: Could not locate acceptance zip or bundle directory; pass --zip or --bundle-dir`。

> **为什么平铺 `release-dist/` 不会被无参自动定位误判**：
>
> - 平铺的 `release-dist/` 根目录虽然同时有 `SHA256SUMS.txt`、`manifest.json` 和 `packages/`，但它**没有顶层 `verify.py` 文件**，且 `packages/` 里只有 2 个 tgz、没有 wheel——不满足 `_is_acceptance_bundle_dir`；同时它的顶层 `SHA256SUMS.txt`/`manifest.json` 是面向 zip 清单的，不能直接平铺目录去校验。
> - 刚在仓库根执行完 `python tools/build_release.py` 后，裸跑 `python tools/verify_package.py`（无 `--zip`/`--bundle-dir`）会在 `candidates_dir` 里找到唯一 zip `<repo>/release-dist/teacher-desk-<version>-acceptance.zip` 并正确解压验收（CI 的 `ci.yml` 与 `release.yml` 也正是用这条默认自动定位命令）。`tests/test_packaging_tools.py` 的 `ResolveSourceAutoLocateTests` 对扁平目录排除、唯一 zip 选择、无 zip 时合法 bundle 回退、多 zip 歧义报错均有专门单测。
> - 若当前目录/候选目录中同时存在多个不同版本的验收 zip，无参运行会报 `Multiple acceptance zips found` 并列出候选路径——此时按提示显式传 `--zip <路径>` 即可。也可以显式传 `--bundle-dir release-dist/acceptance`，或 `cd` 进解压后的验收目录执行 `python verify.py --bundle-dir .`。

### 7.4 7 步 `run_check` 执行模型、短路规则与报告顺序

每一步都通过 `verifier.run_check(name, fn)` 包装执行：

- 开始时控制台打印 `[verify] RUN  <name>`（带 `flush=True`）；
- 用 `time.monotonic()` 计时，`duration_ms` 为 `round((结束-开始)*1000, 2)`（保留两位小数的毫秒浮点数）；
- 成功：`fn()` 的返回值（非空字符串则作为 detail，返回 `None`/空字符串则用 `"ok"`）经 `redact_secrets` 脱敏后写入 `{"name", "status": "passed", "duration_ms", "detail"}`，控制台打印 `[verify] PASS <name> (<ms> ms)`，返回 `True`；
- 失败（`fn` 抛出任何 `Exception`，包括断言式的 `VerificationError`、超时 `subprocess.TimeoutExpired` 包装、HTTP 错误等）：捕获异常，写入 `status: "failed"`，`detail` 为脱敏后的异常文本 `str(exc)`（若为空字符串则 `redact_secrets` 返回 `""`），控制台打印 `[verify] FAIL <name>: <detail 前 300 字符>`，返回 `False`（**不向外抛出，由 `main` 决定是否继续下一步**）。

`main()` 中的嵌套结构与精确顺序如下：

1. `resolve_source` —— 若 `False`，2–7 全部不执行。
2. `archive_checksums_and_manifest` —— 仅当第 1 步 `True` 才执行；若 `False`，3–7 不执行。
3. `venv_pip_install_and_init` —— 仅当第 2 步 `True` 才执行；若 `False`，4–7 不执行。
4. `start_packaged_backend` —— 仅当第 3 步 `True` 才执行；若 `False`，5–7 不执行（但后端 `Popen` 若已启动，会在外层 `finally` 的 `cleanup` 里被关闭）。
5. `backend_http_auth_permissions_dual_spa` —— 只要第 4 步 `True` 就执行，**它的成败不影响第 6、7 步是否执行**（后端进程在第 5 步失败后依然保持运行供第 6、7 步反代使用，直到最后统一清理）。
6. `npm_web_tgz_static_and_proxy` —— 仅当未传 `--skip-npm-packages` 且第 4 步为 `True` 时执行；**与第 5 步、第 7 步结果互不短路**。
7. `npm_parent_tgz_static_and_proxy` —— 条件同第 6 步；在第 6 步执行完之后依次执行（即使第 6 步 `failed` 也会执行第 7 步；两者的 node 子进程在各自 helper 的 `try/finally` 内当场关闭）。

**各情形下的 `checks` 项数与 `summary`**：

| 场景 | `checks` 数组内容 | `summary.total` | 退出码 |
| --- | --- | --- | --- |
| 全量验收且全部通过 | 上述 7 个固定 `name` 各一项，全 `passed` | 7 | 0 |
| `--skip-npm-packages` 且前 5 步全部通过 | 第 1–5 项，全 `passed` | 5 | 0 |
| 第 `k` 步（`1 <= k <= 4`）失败 | 第 1 到第 `k` 项（前 `k-1` 项 `passed`，第 `k` 项 `failed`），后续不执行 | `k` | 1 |
| 第 5 步失败但第 6、7 步通过（或未跳过时同理） | 1–4 项 `passed`，5 `failed`，6、7 照常执行并记录各自结果 | 7（未加 `--skip-npm-packages` 时） | 1 |
| 加 `--skip-npm-packages` 且第 5 步失败 | 1–4 `passed` + 5 `failed` | 5 | 1 |
| 步骤之外的意外异常逃出嵌套块（如 `chdir` 失败、内存/系统级错误，或外层 `try` 内任何未被 `run_check` 捕获的异常） | 已完成的各项 + 追加一项 `{"name": "fatal_error", "status": "failed", "duration_ms": 0.0, "detail": "<脱敏异常信息>"}` | 已执行数 + 1 | 1 |

### 7.5 第 1–2 步：源目录解析与压缩包校验细节

**第 1 步 `resolve_source`**：按 7.3 节规则确定 `source_dir` 并返回其字符串路径作为 `detail`。

**第 2 步 `archive_checksums_and_manifest`**（`check_archive`）：

1. `verify_sha256sums(self.source_dir)`：
   - 读取 `<source_dir>/SHA256SUMS.txt`（UTF-8）。若该文件不存在会抛 `FileNotFoundError`（被 `run_check` 捕获记为失败，detail 含系统错误信息）。
   - `parse_sha256sums` 逐行解析：跳过空行和以 `#` 开头的注释行；若行中含 `"*"` 按 `line.split(" *", 1)` 拆出摘要与文件名（兼容 GNU binary 模式 `<hash> *filename`），否则按空白拆 `line.split(None, 1)`（兼容 `<hash>  filename` 两个空格）；拆不出两段则报 `Malformed SHA256SUMS line`。
   - 摘要 `.strip().lower()` 后必须完整匹配 `^[0-9a-f]{64}$`；文件名 `.strip()` 并把 `\` 替换为 `/`；**禁止条目名为 `SHA256SUMS.txt`**（防自引用），禁止空名，禁止路径段含 `..` 或以 `/` 开头（防目录穿越）；解析后结果字典为空报 `SHA256SUMS.txt is empty`。
   - 对每个条目：目标文件必须存在（`target.is_file()`），且流式分块（每块 1 MiB）计算的 SHA-256 与期望值严格相等，否则抛 `SHA256 mismatch for <rel>: <actual> != <expected>` 或 `Checksummed file missing: <rel>`。返回条目数 `count`。
2. `verify_manifest(self.source_dir)`：
   - 读取并 `json.loads` `<source_dir>/manifest.json`；`version` 必须非空（`if not manifest.get("version")` 报错）；`files` 列表必须非空。
   - 逐个检查 `entry["path"]` 对应文件存在、`sha256_file(target) == entry["sha256"]` 且 `target.stat().st_size == int(entry["size"])`——即**同时核对 SHA-256 与字节大小**（不一致报 `Manifest hash/size mismatch for <rel>`）。返回 manifest 字典并赋给 `self.manifest`（后续报告的 `version` 与 `git_sha` 就取自这里；若第 2 步在 `verify_manifest` 返回前失败，报告里 `version` 和 `git_sha` 会是 `null`）。
3. 检查 `<source_dir>/packages/` 目录内容：只统计**普通文件**（`p.is_file()`）的名字，其中后缀 `.whl` 的必须**恰好 1 个**，后缀 `.tgz` 的必须**恰好 2 个**（`len(wheels) != 1 or len(tgzs) != 2` 报错，错误消息列出目录下实际文件名列表）。
4. 通过时 `detail` 形如：`verified <count> SHA256SUMS entries and <N> manifest files (version 2.0.0)`。

### 7.6 第 3–4 步：隔离 venv 安装、初始化与后端启动

#### 子进程环境清洗 `clean_subprocess_env(**extra)`

验收器启动的所有子进程（pip、init、import 探测、后端服务、npm install、node serve）统一使用该方法生成的环境字典：

- 以 `os.environ.copy()` 为基础（因此**继承当前环境的 `PIP_*` 镜像/离线配置与代理环境变量**，方便内网/离线验收）；
- 删除 `PYTHONPATH` 与 `VIRTUAL_ENV`（防止源码路径或外层 venv 污染隔离环境）；
- 强制设置：`PIP_DISABLE_PIP_VERSION_CHECK="1"`（禁止 pip 联网检查自身新版本）、`PYTHONUTF8="1"`、`PYTHONIOENCODING="utf-8"`（避免 Windows GBK 控制台编码问题）、`PYTHONDONTWRITEBYTECODE="1"`（不在被测包里生成 `.pyc` 缓存）；
- 再 `env.update(extra)` 应用调用方额外传入的键值（如 `API_TARGET`、`PORT`）。

子进程日志与超时处理 `run_subprocess_logged`：以二进制写模式打开 `<work_dir>/logs/<log_name>`，`stdout=fh, stderr=subprocess.STDOUT` 合并写入日志文件（**不用 `PIPE`**，避免子进程输出填满管道缓冲区造成死锁）；若超时（`subprocess.TimeoutExpired`）抛 `VerificationError: <log_name> timed out after <timeout>s:\n<日志末尾40行>`；若返回码非零抛 `VerificationError: <log_name> failed with code <rc>:\n<日志末尾40行>`。`tail_file` 固定取日志最后 **40 行**（读取失败时返回 `<unable to read log ...>` 占位文本而不二次抛错）。

#### 第 3 步 `venv_pip_install_and_init`（`setup_venv_and_init`）

1. `find_package_files()`：在 `<source_dir>/packages` 中用 `glob("*.whl")` 取第一个 wheel；`glob("*.tgz")` 中按名字含 `"web"` 和含 `"parent"` 各取第一个作为 `web_tgz` 与 `parent_tgz`。任一找不到抛 `Missing wheel/tgz in <pkg_dir>`。返回 `(wheel, web_tgz, parent_tgz)`（第 3 步只用 wheel）。
2. 创建隔离虚拟环境：`venv.EnvBuilder(with_pip=True, clear=True).create(str(self.venv_dir))`，其中 `self.venv_dir = <work_dir>/venv`（`clear=True` 会先清空旧目录重建；`with_pip=True` 自带 pip）。确定解释器路径 `venv_python`：Windows 为 `<venv>/Scripts/python.exe`，POSIX 为 `<venv>/bin/python`。
3. **pip 安装 wheel**：执行 `[str(py), "-m", "pip", "install", str(wheel)]`（**普通非 editable 安装**，把 wheel 真正装进 venv 的 `site-packages`，而不是链接源码），`cwd=self.work_dir`，`timeout=600` 秒，日志 `logs/pip-install.log`。
   - 注意：命令行固定为 `pip install <wheel路径>`，不带 `-i` / `--index-url` 参数；镜像源、代理或离线 wheel 缓存完全通过继承的 `PIP_INDEX_URL`、`PIP_TRUSTED_HOST`、`PIP_FIND_LINKS`、`PIP_NO_INDEX` 等环境变量控制（见第 8 节）。
4. **初始化运行时数据与 `.env`**：
   - 确保 `self.runtime_dir`（`<work_dir>/runtime`）已创建；
   - 查找 console script `teacher-desk`（Windows `<venv>/Scripts/teacher-desk.exe`，POSIX `<venv>/bin/teacher-desk`）；存在则用 `[exe, ...]`，不存在回退 `[py, "-m", "app.cli", ...]`；
   - 命令参数固定为：`--init-only --no-xlsx --data-dir <runtime_dir绝对路径>`；`cwd=self.runtime_dir`，`timeout=300` 秒，日志 `logs/init-only.log`。
   - 效果：在 `runtime/` 下生成独立 `.env`（`ensure_runtime_env` 随机生成 64 位十六进制 `SECRET_KEY`），按 `--data-dir` 建 SQLite 数据库、执行内嵌 Alembic 迁移并写入默认种子账号（`admin/admin123`、`teacher1/123456` 等），`--no-xlsx` 不尝试导入本地 `七下期末.xlsx`，`--init-only` 初始化完即退出、不启动 uvicorn 也不建 cpolar 隧道。`cwd` 设为 `runtime_dir` 进一步保证相对路径查找（如 `.env` 或种子文件）都落在隔离目录内。
5. **验证 import 来自 venv 而非源码树**：
   - 执行 `[str(py), "-c", "import app, sys; sys.stdout.write(app.__file__ or '')"]`，`cwd=str(self.runtime_dir)`，`env=probe_env`（已去 `PYTHONPATH`），`capture_output=True, text=True, timeout=60`；
   - 将 `probe.stdout` 原样写入 `runtime/import-check.txt`（便于排查）；
   - 若 `returncode != 0` 或 stdout 为空 → 抛 `Cannot import installed app from venv: <stderr>`；
   - 将 `imported_file`（即 `app/__init__.py` 路径）`.resolve()` 后检查 `is_relative_to(self.venv_dir.resolve())`，不在 venv 目录内则抛 `Imported app from outside isolated venv: <path>`。
6. **校验生成的 `runtime/.env` 安全性与数据库隔离**：
   - `runtime/.env` 必须存在；逐行解析：去首尾空白、跳过空行与 `#` 开头注释行、按第一个 `=` 拆 `key, value`，`value` 去首尾空白后再去掉首尾成对出现的双引号与单引号（`strip('"').strip("'")`）；
   - `SECRET_KEY` 长度必须 **>= 32** 且不在 `WEAK_SECRETS` 集合内（该集合为 `""`、`"secret"`、`"change-me"`、`"change-me-to-a-long-random-string"`、`"your-super-secret-key-change-in-production"` 5 个值，此处为精确匹配）。校验通过后把 `secret_key` **追加进 `self.secrets` 脱敏列表**（后续日志摘要/report 中若出现该密钥会被替换为 `***`）；
   - `DATABASE_URL` 必须以 `sqlite:///` 开头；取前缀后部分经 `urllib.parse.unquote` URL 解码为 `db_path_raw` 转 `Path`；若不是绝对路径则按 `(runtime_dir / db_path).resolve()` 处理；要求 `self.runtime_dir in db_path.resolve().parents`（即数据库文件必须**严格位于 `runtime_dir` 内部**的子路径上），否则抛 `SQLite DB is outside temp runtime dir: ...`。
7. 成功 `detail` 形如：`wheel installed in isolated venv; init ok; random SECRET_KEY (64 chars) and SQLite path confined to work dir`。

#### 第 4 步 `start_packaged_backend`（`start_backend`）

1. 选空闲端口 `free_port()`：新建 TCP socket，`bind(("127.0.0.1", 0))` 让操作系统分配一个当前空闲端口后关闭 socket（极端情况下存在检查后到绑定前的端口竞争窗口，若被抢会在下面启动健康检查中暴露）。
2. 启动后端命令（优先 venv console script `teacher-desk`，缺失时回退 `python -m app.cli`）：
   - 参数：`--host 127.0.0.1 --port <backend_port> --data-dir <runtime_dir> --no-xlsx`（注意：**不传 `--init-only`**，是正常启动 uvicorn 服务模式；`--data-dir` 固定数据库与 `.env` 目录）。
   - `cwd=str(self.runtime_dir)`，`env=clean_subprocess_env()`，日志 `logs/backend-server.log`。
   - `start_process` 行为：`Popen` 的 `stdout` 重定向到打开的日志文件句柄、`stderr=subprocess.STDOUT`（**不是 `PIPE`**），句柄存入 `self.open_handles`、进程对象存入 `self.processes`（供最后统一逆序清理），并在 `proc` 上挂自定义属性 `proc._teacher_desk_log = log_path` 供报错时读取日志尾部；Windows 下加 `creationflags=subprocess.CREATE_NEW_PROCESS_GROUP`（使进程组独立，配合后续 `taskkill /T` 杀整棵进程树），POSIX 下 `creationflags=0`。
   - 设置 `self.base_url = f"http://127.0.0.1:{self.backend_port}"`。
3. 健康检查轮询：截止时间为 `time.time() + 60`（最长 **60 秒**）：
   - 每轮先检查 `proc.poll()`：若进程已退出（返回码非 `None`），立即抛 `Backend exited early (code <rc>):` 并附 `backend-server.log` 末尾 40 行（弱密钥、端口占用、迁移失败等都会从这里看到第一手原因）；
   - 请求 `GET {base_url}/health`（`http_request` 显式传 `timeout=3` 秒；`urllib` 遇 HTTP 4xx/5xx 不抛异常而是返回对应 status code）；
   - 返回状态码 `200` 即成功返回，detail 形如 `backend healthy at 127.0.0.1:<port> (<响应体前80字符>)`；
   - 非 200 或连接异常（`VerificationError`/`URLError` 等被 `except Exception: pass` 吞掉）则 `time.sleep(0.5)` 后重试；
   - 超过 60 秒仍未 200 → 抛 `Backend did not become healthy within 60s:` 附日志末尾 40 行。

> **环境变量覆盖提醒**：`clean_subprocess_env()` 只删除 `PYTHONPATH` 和 `VIRTUAL_ENV`，**不会删除外部 shell 中导出的 `SECRET_KEY`、`DATABASE_URL` 等环境变量**。而后端 `Settings`（pydantic-settings）优先级是「进程环境变量 > `.env` 文件 > 默认值」。虽然 CLI 显式传了 `--data-dir`（`app/cli.py` 会把 `DATABASE_URL` 指向 `--data-dir` 下的 SQLite 库，压过外部 `DATABASE_URL`），但如果你在外部 shell 里 `export SECRET_KEY=secret` 或设了一个弱密钥环境变量，它会覆盖 `runtime/.env` 里新生成的强密钥，导致后端启动时触发弱密钥守卫退出（`backend exited early`）。验收前请确保外部 shell 没有残留弱 `SECRET_KEY`（详见第 8 节排错）。

### 7.7 第 5–7 步：HTTP 功能/权限/双 SPA 与 npm `.tgz` 代理验收

#### HTTP 请求辅助约定

`http_request(url, method="GET", data=None, headers=None, timeout=15.0)` 基于 `urllib.request.urlopen`：

- 默认超时 **15 秒**（健康检查轮询显式传 `3`，npm 就绪轮询显式传 `2`）；
- 正常响应返回 `(status_code, Content-Type 字符串, body bytes)`；
- HTTP 错误状态码（如 403、404）被 `urllib.error.HTTPError` 捕获，**同样返回 `(code, content_type, body)` 而不抛异常**（所以验收器能直接断言 403 和 404）；
- 连接层失败（`urllib.error.URLError`，如连接拒绝、超时）转换为 `VerificationError("HTTP request failed for <去掉query的url>: <reason>")`——错误消息故意去掉 query string 以防 URL 参数带敏感信息。

登录 `_login(username, password)`：

- 向 `POST {base_url}/api/auth/login` 发送 `application/x-www-form-urlencoded` 编码的表单 `username=...&password=...`（**不是 JSON body**）；
- 要求返回 HTTP `200`，否则抛错（附响应体前 200 字符）；
- 从 JSON 中取 `access_token`，把 **token 字符串追加到 `self.secrets` 脱敏列表**，后续以请求头 `Authorization: Bearer <token>` 访问受保护接口。

#### 第 5 步 `backend_http_auth_permissions_dual_spa`（`check_backend_http`）

按顺序执行以下断言，任一不符立即抛 `VerificationError`（该步记 `failed`）：

1. **双角色登录**：用 `admin` / `admin123` 登录获取 `admin_token`，用 `teacher1` / `123456` 登录获取 `teacher_token`（证明种子账号可用、认证签发 JWT 正常）。
2. **OpenAPI 文档**：不带 token 请求 `GET /openapi.json`，必须返回 **200**。
3. **7 个 admin 业务端点**：带 `Authorization: Bearer <admin_token>` 依次 `GET` 以下 7 个路径，全部必须返回 **200**：
   - `/api/auth/me`
   - `/api/classes`
   - `/api/students`
   - `/api/subjects`
   - `/api/scores`
   - `/api/semesters`
   - `/api/dashboard/stats`
4. **角色越权拒绝（RBAC 反向验证）**：用 `teacher1` 的 token 请求 `GET /api/users`，必须返回 **403**（若不是 403——例如错误返回 200 泄露用户列表或返回 401/404/500——立即失败）。
5. **单端口双 SPA 页面与静态资源（共 7 个页面路由）**：
   - 教师端 4 个路由：`/`、`/login`、`/dashboard`、`/students`（不强制 asset 前缀，`expected_prefix=None`）；
   - 家长端 3 个路由：`/parent/`、`/parent/login`、`/parent/scores`（`expected_prefix="/parent/"`）。
   - 每个路由 `_assert_html_with_assets` 的检查逻辑：
     a. `GET` 页面要求 `status == 200`，且 `Content-Type` 含 `html`（不区分大小写）或响应文本含 `<html`（不区分大小写）；
     b. 用标准库 `HTMLParser` 子类 `AssetParser` 解析 HTML，收集所有 `<script src="...">` 的 `src` 以及 `<link>` 标签中 `rel` 含 `stylesheet`（不区分大小写）或 `href` 以 `.css` 结尾的 `href`（图标 `<link rel="icon">` 不会被计入）；
     c. 若一个资源都没收集到 → 抛 `<path> HTML contained no script/link assets`；
     d. 若指定了 `expected_prefix`（家长端为 `/parent/`），**每一个**收集到的 script/link 资源路径都必须以 `/parent/` 开头（验证 `/parent/` base 构建正确，没有串到教师端 `/assets/`），否则抛 `<path> asset ... does not start with /parent/`；
     e. 把每个资源路径用 `urllib.parse.urljoin(self.base_url + "/", asset)` 拼成完整 URL 逐个 `GET`，要求每个资源都返回 **200**。
6. **未知 API 必须返回 JSON 404 而非 HTML fallback**：
   - `GET /api/teacher-desk-nonexistent-endpoint-404`；
   - 要求 `status == 404` **且** `Content-Type` 中不包含 `html`（不区分大小写）。若后端 SPA fallback 配错把未知 `/api/...` 返回了 `index.html`（200 或 text/html），这里会立刻拦截（`Unknown /api route expected JSON 404`）。
7. 全部通过后 detail 形如：`login admin+teacher ok; 7 admin endpoints 200; teacher /api/users 403; 7 HTML pages+assets 200; unknown API 404 JSON`。

> **为什么不验证登录页 cookie/CSRF 或更多页面**：验收器定位是「包级别的黑盒冒烟验收」——验证 wheel 装出来的服务能启动、迁移种子正常、认证/鉴权链路工作、两个前端以正确 base 内嵌并提供静态文件、`/api` 不被 SPA fallback 吞掉。深度业务回归由源码仓库的 pytest 套件负责（见[配置与部署](./configuration-and-deployment.md)部署后回归章节）。

#### 第 6 步 `npm_web_tgz_static_and_proxy` 与第 7 步 `npm_parent_tgz_static_and_proxy`

两步共用 `_install_and_run_npm(label, tgz, expected_pkg, default_port)`（`label` 分别为 `"web"` 和 `"parent"`；函数签名里虽接收 `default_port` 参数 `3000`/`5174`，但实际测试用的是 `free_port()` 动态分配的空闲端口，**不会硬连 3000/5174**，避免与本地正在运行的开发服务器冲突）。

`main()` 传给 `_install_and_run_npm` 的 `tgz` 参数是在 `<source_dir>/packages` 下按 `glob("*web*.tgz")` 和 `glob("*parent*.tgz")` 用 `next(...)` 取第一个匹配项（若不存在会抛 `StopIteration`，被 `run_check` 捕获为失败）。

每一步的精确流程：

1. **准备干净 npm 安装前缀目录**：
   - 目录为 `<work_dir>/npm-<label>`（即 `npm-web` 或 `npm-parent`），`mkdir(parents=True, exist_ok=True)`；
   - 写入最小 `package.json`：`{"name": "verify-<label>", "version": "1.0.0", "private": true}`（JSON 序列化加末尾换行）。
   - 注意：这里刻意**不**放在源码仓库或 bundle 目录内安装，也不带 `workspaces`，验证 `.tgz` 在普通外部 Node 项目里能独立安装。
2. **安装 `.tgz`**：
   - 执行 `[npm_executable(), "install", "--ignore-scripts", "--no-audit", "--no-fund", str(tgz)]`；
   - `cwd=npm_dir`，`env=clean_subprocess_env()`（继承 `npm_config_registry` / npm 配置与代理环境变量），`timeout=300` 秒，日志 `logs/npm-install-<label>.log`；
   - `--ignore-scripts` 不执行包内任何 install/postinstall 脚本（供应链安全防线），`--no-audit --no-fund` 关闭漏洞审计与赞助请求网络访问。
   - 安装后检查 `<npm_dir>/node_modules/<expected_pkg>/bin/serve.mjs` 存在（`expected_pkg` 为 `"@teacher-desk/web"` 或 `"@teacher-desk/parent"`），缺失抛 `Expected serve.mjs missing after npm install: ...`。
3. **启动 `serve.mjs`**：
   - `node_exe = shutil.which("node")`，找不到抛 `node executable not found in PATH`；
   - `node_port = free_port()` 动态选空闲端口；
   - 环境变量：`env = clean_subprocess_env(API_TARGET=f"http://127.0.0.1:{self.backend_port}", PORT=str(node_port))`——同时传了 `API_TARGET`（指向第 4 步启动的真实 wheel 后端）和 `PORT`；
   - 启动命令：`[node_exe, str(serve_mjs), "--host", "127.0.0.1", "--port", str(node_port)]`（CLI 参数显式传 `--host`/`--port`，环境变量传 `API_TARGET`/`PORT`，顺便覆盖了两种配置渠道）；
   - `cwd=str(npm_dir)`，日志 `logs/serve-<label>.log`（即 `serve-web.log` / `serve-parent.log`），`self.base_url` 不变（仍指向后端），另用局部变量 `base = f"http://127.0.0.1:{node_port}"` 访问 node 服务。
4. **就绪轮询（在 `try` 块内，外层 `finally` 保证关闭 node）**：
   - 最长 **30 秒**，每轮先查 `proc.poll()`：若 node 提前退出抛 `<label> serve.mjs exited early:` 附 `serve-<label>.log` 末尾 40 行；
   - 请求 `GET {base}/`（`timeout=2` 秒），返回 `200` 即 `break` 跳出循环进入测试；
   - 未就绪则 `sleep(0.3)` 重试；`while...else` 超时分支抛 `<label> serve.mjs did not respond on port <port>:` 附日志尾 40 行。
5. **SPA 路由与静态资源缺失测试**：
   - `web` 测 3 个路径：`/`、`/students`、`/assets/nonexistent.js`；
   - `parent` 测 3 个路径：`/`、`/login`、`/scores`；
   - 以 `/assets/` 开头的路径要求返回 **404**（证明缺失 hash 资源不会被错误 fallback 成 HTML）；其余路径要求 `status == 200` 且响应文本包含 `"<"`（HTML 标记）。
6. **HTML 引用的静态资源可达性**：再次 `GET {base}/` 解析 HTML 中的 script 与 stylesheet 链接，用 `urljoin(base + "/", asset)` 拼到 **node 服务器**地址上逐个请求，要求全部返回 **200**（验证 `dist/` 目录完整打包进 `.tgz` 且 `serve.mjs` 默认 `--dist` 定位正确）。
7. **代理功能验证**：通过 **node 服务器端口**请求 `/health` 和 `/api/settings/public`（后者是无需登录的公开设置接口），要求两个路径都返回 **200** 且 `Content-Type` 包含 `json`（不区分大小写）——证明 `serve.mjs` 正确把请求代理到了 `API_TARGET` 指向的 wheel 后端并拿到 JSON 响应，而不是返回了 SPA 的 HTML。
8. **立即清理本步 node 进程**：`try/finally` 的 `finally` 块调用 `self.stop_process(proc)` 关闭该 node 服务器，并从 `self.processes` 列表移除它（避免最后 `cleanup` 重复处理；若关闭过程自身抛异常则会影响本步结果，但正常路径下 `stop_process` 很稳健）。由于本步结束时 node 已关闭，下一步无论成败互不残留端口。
9. 成功 detail 固定为：`<label> tgz installed in clean npm prefix; SPA routes/assets + /api & /health proxy verified`。

### 7.8 报告 JSON 结构、脱敏规则与退出后清理策略

#### JSON 报告字段

`write_report(success)` 生成的文件为 UTF-8 编码、末尾带换行、2 空格缩进的 JSON：

```json
{
  "tool": "teacher-desk-acceptance-verifier",
  "success": true,
  "version": "2.0.0",
  "git_sha": "0123456789abcdef0123456789abcdef01234567",
  "checks": [
    {
      "name": "resolve_source",
      "status": "passed",
      "duration_ms": 123.45,
      "detail": "..."
    }
  ],
  "summary": {
    "total": 7,
    "passed": 7,
    "failed": 0
  }
}
```

字段精确约定：

| 字段 | 类型 | 取值来源与规则 |
| --- | --- | --- |
| `tool` | string | 固定 `"teacher-desk-acceptance-verifier"` |
| `success` | bool | `bool(checks) and all(status == "passed")`（`fatal_error` 分支显式置 `False`） |
| `version` | string 或 `null` | `self.manifest.get("version")`；若在第 2 步成功解析 manifest 之前失败，为 `null` |
| `git_sha` | string 或 `null` | `self.manifest.get("git_sha")`；同上，若第 2 步未完成则为 `null`（不是 `"unknown"`，`"unknown"` 只出现在构建脚本生成 manifest 时的 git 失败回退） |
| `checks` | array | 按执行顺序排列；每项含 `name`、`status`（`"passed"` 或 `"failed"`）、`duration_ms`（浮点毫秒，`fatal_error` 固定 `0.0`）、`detail`（字符串） |
| `summary.total` | int | `len(checks)` |
| `summary.passed` | int | `status == "passed"` 的项数 |
| `summary.failed` | int | `status != "passed"` 的项数 |

#### 脱敏规则（`redact_secrets`）与边界

- `self.secrets` 初始列表为 `["admin123", "123456"]`（两个默认账号密码）；
- 第 3 步 `.env` 校验通过后追加随机生成的 `SECRET_KEY`；
- 第 5 步每次 `_login` 成功后把返回的 JWT `access_token` 追加进列表（admin 和 teacher1 的 token 都会被加入）。
- 替换函数对任意字符串执行两步处理：
  1. 遍历 `secrets`：非空且 `len(secret) >= 4` 的串，把文本中所有出现处替换为字面量 `***`；
  2. 再用正则 `re.sub(r"(?i)(bearer\s+)[A-Za-z0-9._\-]+", r"\1***", out)` 兜底：任何形如 `Bearer <token字符集>`（含 `Bearer` 大小写变体与多个空格，token 字符集为字母数字、`.`、`_`、`-`）的模式一律替换成 `<原Bearer前缀>***`，防止意外拼进异常消息的未知 token 泄露。
- **双重脱敏落点**：`run_check` 写入每条 check 的 `detail` 时脱敏一次；`write_report` 对整个 `json.dumps(payload, ...)` 生成的完整 JSON 文本再整体跑一遍 `redact_secrets`（防止字段拼接处或结构键值里漏出 secret）后才写盘。
- **原始 `<work_dir>/logs/` 不脱敏，但外发副本 `acceptance-failure-logs/` 脱敏**：`<work_dir>/logs/` 下的原始子进程输出文件（`pip-install.log`、`init-only.log`、`backend-server.log`、`npm-install-*.log`、`serve-*.log`）保留未替换的原始文本，便于本地进现场逐行排查；而**复制到报告旁的 `acceptance-failure-logs/` 时会对每个文件逐文件调用 `redact_secrets`**（替换 `self.secrets` 中收集到的默认密码、生成的随机 `SECRET_KEY`、Bearer token 及正则匹配到的 `Bearer ...` 头），因此 CI 上传为 artifact 的 `acceptance-failure-logs/` 与 `acceptance-report.json` 一样经过脱敏。注意：如果你手动把保留的 `<work_dir>/logs/` 原始文件外发给他人，仍需先自行检查是否含外部注入的敏感环境配置。

#### 进程停止 `stop_process` 与资源释放顺序

`stop_process(proc)` 只在 `proc.poll() is None`（进程仍存活）时主动终止：

- **Windows**：先运行 `taskkill /PID <pid> /T /F`（`/T` 杀整棵子进程树，`/F` 强制结束，stdout/stderr 重定向到 `DEVNULL`，`timeout=30` 秒）；随后 `proc.wait(timeout=10)`。
- **POSIX（Linux/macOS）**：调用 `proc.terminate()`（发送 `SIGTERM`），随后 `proc.wait(timeout=10)`（`serve.mjs` 自身的 `SIGTERM` 处理器会在最多 3 秒内退出，后端 uvicorn 收到 `SIGTERM` 也会优雅退出，一般几秒内完成）。
- 若 `wait(10)` 超时（`subprocess.TimeoutExpired`）：调用 `proc.kill()`（强制杀死）并再 `proc.wait(timeout=10)`（第二次等待若仍超时被捕获忽略，尽力而为不卡死清理流程）。

`cleanup(success)` 的严格顺序（在 `main` 的 `finally` 中执行；`finally` 的第一行是 `os.chdir(str(original_cwd))` 先恢复原始工作目录，`cleanup(success)` 在恢复 cwd 之后才运行）：

1. **先停进程**：对 `reversed(self.processes)`（逆序，后启动的先停）逐个调用 `stop_process`（单个失败 `except Exception: pass` 不影响其他进程清理）；
2. **再关文件句柄**：遍历 `self.open_handles` 关闭所有日志文件句柄（关闭失败忽略），清空 `self.processes` 和 `self.open_handles` 列表。先停进程再关句柄是为了避免 Windows 下进程仍占用日志文件句柄导致后续 `rmtree` 报 `PermissionError`；
3. 根据 `success` 分支处理工作目录与失败日志（见下表）。

#### 成功与失败时的目录去留对照表

设 `work_dir = self.work_dir`（`<work_dir>/logs/` 为日志目录），`report_parent = self.report_path.parent`（报告文件所在目录）：

| 验收结果 | 命令行参数情况 | `work_dir` 本身与 `logs/` | `venv`、`runtime`、`npm-web`、`npm-parent`、`unpacked` 子目录 | `acceptance-failure-logs/` |
| --- | --- | --- | --- | --- |
| **失败**（`success=False`，含 `fatal_error`、含 Ctrl+C 走 `finally`） | **无论是否传 `--keep-work-dir`、是否传 `--work-dir`** | **全部保留**（`work_dir` 及其内 `logs/` 原样保留） | **全部保留**（venv、测试 DB、`.env`、npm 安装现场全保留供排查） | 写到 **`<report_parent>/acceptance-failure-logs/`**：若该目录已存在**先 `rmtree` 删旧**，再遍历 `work_dir/logs/` 下所有文件，逐文件读取并用 `redact_secrets` 脱敏后按相对子路径写入（复制失败会打印 `[verify] Could not copy failure logs: ...` 但不中断流程） |
| **成功**（`success=True`） | 传了 `--keep-work-dir` | 保留 | 全部保留 | 不生成（若以前遗留同名目录在别处，不会主动删除它——因为清理分支只处理失败目录，只有失败时才覆盖 `acceptance-failure-logs`） |
| **成功** | 未传 `--keep-work-dir`，但**显式传了** `--work-dir DIR` | **保留 `work_dir` 目录和 `work_dir/logs/` 日志** | **只删除这 5 个子目录**（`("venv", "runtime", "npm-web", "npm-parent", "unpacked")` 中存在的逐个 `rmtree(..., ignore_errors=True)`），保留 `work_dir` 内其他用户自己的文件 | 不生成 |
| **成功** | 未传 `--keep-work-dir`，也未传 `--work-dir`（自动临时目录） | **整个 `work_dir` 连同 `logs/` 一起 `rmtree(self.work_dir, ignore_errors=True)` 删除** | 随整个 `work_dir` 一并删除 | 不生成 |

`main()` 的 `finally` 精确代码顺序如下（对应单元测试 `test_cwd_restored_before_cleanup_and_report_written` 专门断言的契约）：

```python
finally:
    # Restore cwd BEFORE removing work_dir: on Windows a process cannot delete its own cwd.
    os.chdir(str(original_cwd))
    try:
        verifier.cleanup(success)
    finally:
        verifier.write_report(success)
```

也就是：**先 `os.chdir(original_cwd)` 恢复启动时工作目录**（注释明确说明原因：Windows 上进程不能删除自己当前的 cwd，若停留在 `work_dir` 里就 `rmtree(work_dir)` 会删除失败；而且这样 `cleanup` 内部打印的相对路径或日志路径基准也更清晰），**然后 `cleanup(success)`，并在 `try/finally` 中保证 `write_report(success)` 一定被调用**（即使 `cleanup` 意外抛错也会尝试写出报告），全部正常走完后才执行 `return 0 if success else 1`。

报告总是写在预解析的绝对路径 `self.report_path`，**不会因为成功清理删了 `work_dir` 而被删掉**——例如 CI 中报告写到 `release-dist/acceptance-report.json`，而自动分配的 `work_dir` 在系统临时目录，成功后临时 `work_dir` 被整体删除，报告依然完整留在 `release-dist/` 下供上传。

这个设计解释了 CI 与本地使用的两个关键现象：

- **CI 失败日志为什么上传 `release-dist/acceptance-failure-logs/`**：CI 传了 `--report release-dist/acceptance-report.json`，所以 `report_path.parent` 就是 `release-dist/`。验收失败时脚本自动把 `<临时work_dir>/logs/` 脱敏后复制到 `release-dist/acceptance-failure-logs/`，CI 的上传步骤就能直接抓到它（而临时 `work_dir` 本身在 runner 销毁后随之消失，本地排查才靠保留下来的完整 `work_dir`）。
- **本地指定 `--work-dir` 跑成功后为什么目录还在**：为了防止误删用户自己指定的目录（例如传了 `--work-dir .` 指向当前目录！），脚本在「用户显式指定 `--work-dir`」时只清理它认识的 5 个固定子目录名，绝不删除 `work_dir` 本身或其中其他文件。这也提醒我们：**永远不要把 `--work-dir` 指向仓库根或存有重要数据且有同名子目录（`venv` 等）的目录**——虽然只删那 5 个固定名字，但若你的项目刚好有 `runtime/` 或 `unpacked/` 子目录也会被一并删掉。推荐显式指定一个专用空目录如 `--work-dir .verify-work`（`.gitignore` 未默认忽略 `.verify-work`，用完记得删除或确认不提交，也可以用系统临时目录下路径）。

---

## 8. 验收排错指南

以下按最常见失败点给出症状、原因与处理命令（Windows PowerShell 与 bash 对照）。验收脚本退出码非 0 时，先看终端 `[verify] FAIL <步骤名>: ...` 行，再看 `--report` 指向的 JSON 报告，最后看 `acceptance-failure-logs/` 或保留的 `work_dir/logs/` 下的具体日志文件。

### 8.1 `resolve_source` 失败

| 报错特征 | 原因 | 处理方法 |
| --- | --- | --- |
| `Zip not found: ...` | `--zip` 路径拼错、文件名中版本号与实际构建版本不一致，或在不包含该 zip 的目录使用了错误的相对路径 | 用绝对路径重试；`dir release-dist`（或 `ls release-dist`）确认真实 zip 文件名。注意构建产物名随 `pyproject.toml` 版本号变化（如升到 `2.1.0` 后 zip 叫 `teacher-desk-2.1.0-acceptance.zip`） |
| `Could not locate acceptance zip or bundle directory; pass --zip or --bundle-dir` | 没传 `--zip`/`--bundle-dir`，且去重后的自动候选目录里既没有 `teacher-desk-*-acceptance.zip`，也没有符合 `_is_acceptance_bundle_dir`（有 `verify.py` 且 `packages/` 恰 1 whl + 2 tgz）的解压 bundle 目录（例如只有平铺的 `release-dist/` 根目录且其中 zip 已被移走） | 显式传 `--zip release-dist/teacher-desk-<version>-acceptance.zip` 或 `--bundle-dir release-dist/acceptance` |
| `Multiple acceptance zips found (...); specify --zip explicitly` | 无参自动定位在候选目录中找到了 2 个及以上 `teacher-desk-*-acceptance.zip`（例如 `release-dist/` 里残留了多个版本的旧 zip） | 显式传 `--zip <目标 zip 路径>`，或把不需要的旧版本 zip 从 `release-dist/` 移到别处 |
| 第 1 步 `passed`，但第 2 步报 `Expected 1 wheel + 2 tgz in ...` 或 `Manifest file missing: verify.py` / `packages/teacher_desk-...whl` | 显式传 `--bundle-dir` 时手动把**平铺的 `release-dist/`** 当成了 bundle 目录（无参自动定位不会再把平铺 `release-dist/` 误判为 bundle） | 改用 `--bundle-dir release-dist/acceptance` 或 `--zip release-dist/teacher-desk-<version>-acceptance.zip`（详见 7.3 节说明） |
| `Unsafe zip member: ...` 或 `Unsafe path in SHA256SUMS` | zip 内包含 `..`、绝对路径或以反斜杠/斜杠开头的恶意条目，或 `SHA256SUMS.txt` 含非法路径/自引用条目 | 来源不可信的包不要使用；确认包确实由官方 `build_release.py` 产出（官方 zip 无 `..` 条目） |

### 8.2 `archive_checksums_and_manifest` 报哈希不匹配（怀疑篡改或拷贝损坏）

典型报错：

```text
SHA256 mismatch for teacher_desk-2.0.0-py3-none-any.whl: <actual> != <expected>
```

或：

```text
Manifest hash/size mismatch for docs/...
```

处理顺序：

1. **先确认你比对的是哪一层清单**：如果你在平铺 `release-dist/` 目录手动跑了内部 `manifest.json` 的脚本校验，报错是预期现象（平铺目录结构跟 zip 内部不同，见 4.3 节），改到解压后的目录或 `release-dist/acceptance/` 再验。
2. **若是通过官方渠道下载的 Release zip 或附件**：重新下载一次，排除浏览器/下载工具断点续传损坏、网络代理截断或网盘/IM 二次压缩转存。
3. **不要用旧 `SHA256SUMS.txt` 搭配新下载的 zip**（跨批次混放文件）：每次重新构建 zip 字节都会变化（zip 时间戳与构建元数据），因此哈希也随之变化。`sha256sum -c` 出现 mismatch 时，先检查文件是不是来自同一批发布（等 `Release` workflow 的 `publish` job 完全结束后，一次性重新下载 3 个公开附件，确保来自同一个 Release 资产列表 / 同一次 workflow run）。
4. **在 GitHub Release 页面手动替换/补传过单个文件但未更新配套清单**：`publish` 步骤会先清理非白名单附件，再用 `gh release upload "$TAG" ./* --clobber` 上传 `upload/` 下同一批次的全部 **3 个公开文件**（便携 zip、重新生成的公共 `SHA256SUMS.txt`、`acceptance-report.json`）。不要人工只重传便携 zip 而留下旧的公共 `SHA256SUMS.txt`；若手动补传，必须一并更新清单中对应哈希。
5. 若确认哈希对不上且排除了混批/下载损坏：按供应链安全事件处理，**不要继续安装该 wheel**，向发布者核对 SHA-256 指纹。

### 8.3 `venv_pip_install_and_init` 失败（pip 慢、超时、离线、代理与编译问题）

pip 安装 wheel 本身的步骤只需下载其依赖（`fastapi`、`uvicorn`、`sqlalchemy`、`psycopg2-binary`、`pydantic` 等固定版本包），wheel 本身纯 Python（`py3-none-any`），但依赖里的 `pydantic` 核心（`pydantic-core`）、`psycopg2-binary` 等有预编译二进制 wheel；平台过旧没有匹配 wheel 时 pip 可能尝试源码编译并失败。`pip-install.log` 末尾 40 行会直接显示在报错 detail 中，完整内容看 `logs/pip-install.log`。

脚本 pip 命令行固定为 `python -m pip install <wheel>`（不会替你加 `-i` 参数，也不会自动 `pip install --upgrade pip`），但 `clean_subprocess_env()` 会**原样继承外部环境变量里的 `PIP_*` 配置**。因此配置镜像、超时、代理和离线源的标准方式是**设置环境变量后再运行 `verify.py`**：

#### Linux / macOS bash

```bash
# 1) 使用国内 PyPI 镜像（如清华）并给足超时与重试
export PIP_INDEX_URL="https://pypi.tuna.tsinghua.edu.cn/simple"
export PIP_TRUSTED_HOST="pypi.tuna.tsinghua.edu.cn"
export PIP_DEFAULT_TIMEOUT="120"
export PIP_RETRIES="5"
export PIP_DISABLE_PIP_VERSION_CHECK="1"

python verify.py --bundle-dir .
# 或在仓库根：
python tools/verify_package.py --zip release-dist/teacher-desk-2.0.1-acceptance.zip --report release-dist/acceptance-report.json
```

#### Windows PowerShell

```powershell
$env:PIP_INDEX_URL = "https://pypi.tuna.tsinghua.edu.cn/simple"
$env:PIP_TRUSTED_HOST = "pypi.tuna.tsinghua.edu.cn"
$env:PIP_DEFAULT_TIMEOUT = "120"
$env:PIP_RETRIES = "5"

python verify.py --bundle-dir .
```

#### 完全离线环境（内网无互联网）

先在一台**同操作系统、同 CPU 架构、同 Python 大版本（如都是 3.11）**且联网的机器上预下载全部依赖 wheel 到目录（例如 `wheelhouse/`）：

```bash
# 在联网机器执行（Python 版本与平台必须与离线验收机兼容）：
python -m pip download -r requirements.txt -d wheelhouse --only-binary=:all:
# 或者更精确地直接根据构建出的 wheel 元数据下载其全部依赖：
# python -m pip download ./teacher_desk-2.0.0-py3-none-any.whl -d wheelhouse --only-binary=:all:
```

把整个 `wheelhouse/` 目录拷贝到离线验收机，然后设置 `PIP_NO_INDEX=1` 与 `PIP_FIND_LINKS` 运行验收：

```bash
# Linux/macOS bash
export PIP_NO_INDEX=1
export PIP_FIND_LINKS="/path/to/wheelhouse"
export PIP_NO_CACHE_DIR=0
python verify.py --bundle-dir . --report ./offline-acceptance.json
```

```powershell
# Windows PowerShell
$env:PIP_NO_INDEX = "1"
$env:PIP_FIND_LINKS = "D:\offline\wheelhouse"
python verify.py --bundle-dir . --report .\offline-acceptance.json
```

关于离线验收的补充说明：

- **`.tgz` 离线安装**：因为两个 `.tgz` 的 staging `package.json` 没有任何 `dependencies`/`devDependencies`，`npm install --ignore-scripts --no-audit --no-fund <tgz路径>` 不访问 npm registry（npm 可能仍会尝试读取本地缓存元数据但无需联网下载依赖包），一般可直接离线完成。若你的全局 npm 配置了特殊代理导致异常，可在运行前清理会话内的 `npm_config_proxy` / `HTTPS_PROXY`（仅当内网不需要代理时）。
- **`venv.EnvBuilder(with_pip=True)` 离线创建 venv**：Python 自带 `ensurepip` 使用随解释器捆绑的 pip/setuptools wheel，创建 venv 本身不需要联网。
- 若内网用 HTTP 镜像报 `untrusted host` 警告或拒绝，设置 `PIP_TRUSTED_HOST="<主机名或IP>"`（空格分隔多个主机）。

其他 `init-only` 失败原因排查：

- 看 `init-only.log` 末尾 40 行（也会出现在 check 的 detail 里）：
  - 数据库路径权限不足 / 磁盘满：`--data-dir` 在 `<work_dir>/runtime` 下，确认 `work_dir` 所在磁盘可写且有足够空间（Windows 避免放在需要管理员权限的 `C:\Program Files` 下，杀毒软件实时扫描临时目录也可能拖慢或锁定文件）。
  - 残留的 `PYTHONHOME` 环境变量：如果外部 shell 设置了 `PYTHONHOME` 指向其他 Python 安装目录，子进程 venv `python` 的模块搜索路径会被劫持，导致 `pip` 或 `init` 启动即报 `Fatal Python error: init_fs_encoding` 或 `ModuleNotFoundError`。**运行验收前务必取消 `PYTHONHOME`**（脚本只清了 `PYTHONPATH` 和 `VIRTUAL_ENV`，没有清 `PYTHONHOME`）：

    ```powershell
    # PowerShell 清理当前会话劫持变量后重跑
    Remove-Item Env:PYTHONHOME -ErrorAction SilentlyContinue
    Remove-Item Env:PYTHONPATH -ErrorAction SilentlyContinue
    Remove-Item Env:VIRTUAL_ENV -ErrorAction SilentlyContinue
    ```

    ```bash
    # bash 清理
    unset PYTHONHOME PYTHONPATH VIRTUAL_ENV
    ```

### 8.4 `start_packaged_backend` 失败（提前退出、弱密钥守卫、健康检查超时）

1. **报 `Backend exited early (code 1):` 且日志尾部出现 `[config] 错误: SECRET_KEY 未配置或仍为模板默认值...`**：
   - 最可能原因是**外部 shell 进程环境变量里残留了弱 `SECRET_KEY`**（例如以前测试时执行过 `$env:SECRET_KEY="secret"` 或 `export SECRET_KEY=change-me`），它优先级高于 `runtime/.env` 里脚本新生成的强随机密钥。
   - 另外检查 `work_dir/runtime/.env` 是否存在且 `SECRET_KEY` 正常；若外部设置了 `SECRET_KEY_FILE` 之类非标准变量不影响（后端只认 `SECRET_KEY`）。
   - 处理：清掉当前 shell 的 `SECRET_KEY`（`Remove-Item Env:SECRET_KEY` 或 `unset SECRET_KEY`）再重跑验收器。
2. **报 `Backend did not become healthy within 60s`**：
   - 看 `logs/backend-server.log`（报错 detail 已附最后 40 行）。常见原因：
     - Windows 上首次运行 Python 触发了杀毒软件/Defender 深度扫描或企业 EDR 拦截临时目录可执行文件；可把 `work_dir` 显式指定到非系统盘普通目录并加白名单重试；
     - 外部进程环境变量设了 `TEACHER_DESK_NO_UI=1`（`clean_subprocess_env` 不会删它），后端禁用 SPA 挂载后第 4 步 `/health` 仍应 200，但第 5 步 HTML 检查会失败（`/health` 本身不受 `NO_UI` 影响）；若设了奇怪的后端参数环境变量请一并检查清理；
     - 机器负载极高导致 uvicorn 60 秒内未完成迁移与启动（可在 `--keep-work-dir` 或失败后保留的 `work_dir` 里手动执行 venv 的 `teacher-desk --host 127.0.0.1 --port <port> --data-dir <runtime>` 观察输出）。
3. **端口冲突概率极低**：后端端口由 `bind(('127.0.0.1', 0))` 动态获取，`verify_package.py` 固定监听 `127.0.0.1`（不对外网开放验收后端）。

### 8.5 第 5 步 HTTP 验收失败常见原因

| 失败 detail 关键词 | 含义与排查 |
| --- | --- |
| `Login for admin returned HTTP ...` 或 `Login for teacher1 returned HTTP 429` | 数据库初始化种子未成功写入账号（回查 `init-only.log`）；或登录限流触发——第 5 步紧接着第 4 步执行，若你复用了外部已运行服务不会（它只连自己启动的随机端口后端），但如果短时间内**同一个 `work_dir/runtime` 的 SQLite 库**被反复用于爆破测试导致账号被锁定/密码被改，请删掉 `work_dir` 换全新临时目录重跑（验收器默认每次新建独立 venv，若传了固定 `--work-dir` 且上次 `runtime/` 保留了被改过的密码/数据——正常 `init` 是幂等的，但若手工在保留现场里改过 admin 密码，重跑 `--work-dir` 会先 `clear=True` 重建 venv 但 `runtime` 数据库文件仍在，密码不会自动重置回 `admin123`！此时删掉该 `work_dir/runtime` 子目录再跑即可）。 |
| `/api/... with admin token returned HTTP 500` | 后端内部异常，去 `logs/backend-server.log` 搜索 `Traceback` 查看具体栈（检查磁盘权限、SQLite 锁、表迁移是否完整） |
| `teacher1 GET /api/users expected 403, got ...` | 权限系统异常（严重的安全回归，不可忽略），需修复后端角色守卫后重新打包 |
| `/parent/login asset ... does not start with /parent/` | wheel 内 `app/static/parent/index.html` 资源前缀不是 `/parent/`——说明构建时 `VITE_APP_BASE` 未生效或被人为改动过 `build_release.py` 流程 |
| `... did not return HTML` 或 `HTML contained no script/link assets` | `index.html` 未被正确打包进 wheel（检查 `pyproject.toml` package-data 与构建日志），或请求被重定向/异常中间件拦截 |
| `Unknown /api route expected JSON 404, got status=...` | `app/core/spa.py` 或 `app/main.py` 的 SPA 挂载把未知 `/api/*` 路径 fallback 成了 `index.html` |

### 8.6 第 6、7 步 npm 验收失败

| 报错特征 | 原因与处理 |
| --- | --- |
| `node executable not found in PATH` | 验收机没装 Node 或 Node 不在 `PATH`（例如只装了 Python）。安装 Node 22（>=20.19）后重开终端，或用 `--skip-npm-packages` 只跑后端 5 步验收（报告中 `summary.total` 会变为 5） |
| `npm-install-<label>.log failed with code ...` | 看 `logs/npm-install-<label>.log`。正常情况下纯 tarball 离线可装；若报错含 `EPERM`/`EACCES` 多为 Windows 目录权限或杀毒软件锁定 `node_modules`；含网络错误（`ETIMEDOUT`/`ECONNRESET`）通常来自企业代理或自定义 npm 全局 hook/registry 配置，可在干净 shell 中设置 `npm_config_registry` 或检查 `npm config list` |
| `<label> serve.mjs exited early` | 看 `serve-<label>.log` 最后 40 行：检查 Node 版本是否 >=20.19（`node -v`）、`node_modules/@teacher-desk/.../bin/serve.mjs` 与 `dist` 是否被杀毒软件误删 |
| `proxy /health expected JSON 200, got ...` | `serve.mjs` 没连上第 4 步的后端：确认后端在第 5 步失败后是否仍在运行（第 4 步通过才会跑 6、7，所以后端理论上是活的；若第 5 步之后后端因某种原因崩溃退出——查看 `logs/backend-server.log` 末尾是否有崩溃记录），或 `API_TARGET` 环境传递被外部异常配置干扰（验收器已显式设置 `API_TARGET=http://127.0.0.1:<backend_port>`） |
| `<label> missing asset expected 404, got 200` | `serve.mjs` 被替换或非官方版本（官方版本对 `/assets/nonexistent.js` 固定 404） |

### 8.7 使用 `--keep-work-dir` 复现与事后手动清理

调试时建议显式指定一个干净目录并加 `--keep-work-dir`（可选 `--report` 放在仓库 `release-dist/` 或当前目录）：

```bash
# bash（Linux/macOS/Git Bash）
python tools/verify_package.py \
  --zip release-dist/teacher-desk-2.0.0-acceptance.zip \
  --work-dir /tmp/td-verify-debug \
  --report /tmp/td-verify-debug-report.json \
  --keep-work-dir
```

```powershell
# Windows PowerShell
python tools/verify_package.py `
  --zip release-dist/teacher-desk-2.0.0-acceptance.zip `
  --work-dir D:\temp\td-verify-debug `
  --report D:\temp\td-verify-debug-report.json `
  --keep-work-dir
```

验收保留现场后，你可以手工进入 `work_dir` 检查：

- `runtime/.env` 与 `runtime/import-check.txt`（确认 `import app` 解析到的位置在 `<work_dir>/venv/...` 下）；
- 手动用 venv 的 Python 启动后端看实时日志（先确保没有同名验收后端还在跑）：

```bash
# 在 work_dir/runtime 目录下用绝对路径启动（bash 示例）
cd /tmp/td-verify-debug/runtime
../venv/bin/python -m app.cli --host 127.0.0.1 --port 18001 --data-dir /tmp/td-verify-debug/runtime --no-xlsx
```

排查完毕后**手动清理顺序**（非常重要，顺序错了在 Windows 上会因文件被占用删不掉）：

1. **先确认相关后端 Python 进程、node 进程、以及任何 `cd` 进 `work_dir` 的终端/编辑器都已退出**（Windows 下当前目录位于待删目录内或终端持有文件句柄都会导致 `rmtree` 报占用）。
2. 用 PowerShell 检查并结束残留进程（通过命令行路径匹配本次专用 `work_dir`，避免误杀其他 Python/node 进程）：

```powershell
$target = 'D:\temp\td-verify-debug'
# 查看可能残留且命令行指向该 work_dir 的进程（只读查看）
Get-CimInstance Win32_Process | Where-Object {
    ($_.Name -match 'python|node|teacher-desk') -and $_.CommandLine -and $_.CommandLine.Contains($target)
} | Select-Object ProcessId, Name, CommandLine

# 确认无误后结束这些进程树（把 <PID> 换成上面查到的具体进程号逐个执行，不要盲杀所有 python）
# taskkill /PID <PID> /T /F

# 再用 netstat 辅助检查是否有监听端口残留（找 LISTENING 行最后一列 PID）
netstat -ano | findstr LISTENING | findstr "18001 3000 5174"
```

3. 进程全部退出后强制删除目录：

```powershell
# Windows PowerShell
Remove-Item -LiteralPath 'D:\temp\td-verify-debug' -Recurse -Force -Confirm:$false
Remove-Item -LiteralPath 'D:\temp\td-verify-debug-report.json' -Force -Confirm:$false
Remove-Item -LiteralPath '<report所在目录>\acceptance-failure-logs' -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue
```

```bash
# Linux / macOS
rm -rf /tmp/td-verify-debug
rm -f /tmp/td-verify-debug-report.json
rm -rf <报告所在目录>/acceptance-failure-logs
```

> Windows 上若 `Remove-Item -Recurse -Force` 仍提示文件被占用或路径过长，常见原因是 venv 内长路径或某终端 cwd 停在目录里：先关闭所有相关终端/VS Code 窗口，稍等几秒让系统句柄释放后重试；必要时使用 `cmd /c rmdir /s /q "D:\temp\td-verify-debug"`。另外 Python 的 `shutil.rmtree` 对只读属性文件在某些老版本下会失败——本仓库验收脚本对清理均加了 `ignore_errors=True`，而手动 `Remove-Item -Force` 可强制删除只读文件。
---

## 9. Windows 绿色免安装便携包（build_portable.py 与 verify_portable.py）

自 `2.0.1` 起，面向普通用户的 GitHub Release 主交付物从 wheel / 验收 zip 改为 **Windows x64 绿色免安装 zip**：解压即用，运行电脑无需安装 Python、Node.js 或外部数据库服务，数据使用包内目录下的 SQLite 单文件数据库。

### 9.1 zip 目录布局与运行时隔离原理

压缩包内**只有一个顶层目录 `TeacherDesk/`**，解压后结构如下：

```text
TeacherDesk/
├── Start Teacher Desk.bat     # 一键启动脚本（纯 ASCII 内容 + CRLF 换行）
├── 使用说明.txt               # 中文使用说明（UTF-8 with BOM，记事本可直接打开）
├── runtime/                   # 自包含 Python 3.11 运行时与全部运行依赖
│   ├── python.exe             # CPython 3.11 解释器（不依赖系统 PATH 中的 python）
│   ├── pythonw.exe / python311.dll / python3.dll / vcruntime*.dll
│   ├── *.pyd / 其它运行时 DLL  # 来自构建机 Python DLLs 目录的原生扩展与依赖库
│   ├── python311._pth         # 隔离路径配置：. / Lib / Lib\site-packages + import site
│   ├── LICENSE.txt
│   └── Lib/                   # 标准库（剔除测试/ensurepip/venv 等）+ site-packages 运行依赖与 app 包
└── data/                      # 【首次启动后自动生成，压缩包内不预置】
    ├── ddclass.db             # SQLite 数据库（内嵌 Alembic 迁移 + 初始种子账号）
    └── .env                   # 首次启动生成的配置（随机强 SECRET_KEY + 指向该 db 的 DATABASE_URL）
```

- **为什么不直接用 `python -m venv` 复制**：普通 venv 的 `pyvenv.cfg` 硬编码指向创建它的原 Python 安装目录，换到用户电脑即失效。这里改为从构建机 `sys.base_prefix` 直接复制解释器与标准库，再用 `runtime/python311._pth` 把 `sys.path` 严格锁定在 `runtime/` 目录内（同时启动参数带 `-B` 禁止写 `.pyc`）。Windows 加载 `.pyd` 依赖 DLL 时，根目录 `runtime/` 本身也在 DLL 搜索路径内。
- **运行时依赖安装方式**：构建脚本用当前 Python 执行 `python -m pip install --disable-pip-version-check --no-compile --target <staging>/runtime/Lib/site-packages <刚构建的 wheel>`，把项目 `app` 包（含内嵌双 SPA 与 Alembic 脚本）及全部固定版本依赖装进隔离目录，然后清理其中的 `__pycache__`、`bin` 与 `Scripts`。
- **标准库精简排除集**：`_ignore_stdlib` 排除 `site-packages`、`__pycache__`、`test`、`tests`、`idlelib`、`turtledemo`、`tkinter`、`ensurepip`、`venv` 及 `*.pyc`/`*.pyo`。其中排除 `ensurepip` 与 `venv` 特别重要：前者自带 pip/setuptools 的 `.whl` 安装包，后者自带嵌套的 `python.exe` 副本；排除后便携 zip 内**不含任何 `.whl`**，体积也更小。
- **绝不打进 zip 的内容**：任何 `.env`、已有 SQLite `.db`、`.whl`、`.tgz`、开发依赖、`node_modules`、源码 `.git` 与 cpolar。首次运行由后端 bootstrap 逻辑在包内 `data/` 下现场生成随机 `SECRET_KEY` 的 `.env` 并建库；二次启动不会覆盖非空已有 `.env`。

### 9.2 启动脚本为何用纯 ASCII、端口参数与停止/升级方式

- **跨 Windows 语言代码页的可靠性**：中文 Windows 的 cmd 默认 OEM 代码页是 CP936（GBK），英文 Windows（包括 GitHub `windows-latest`）常是 CP437。若把中文写进 GBK 编码的 `.bat`，GBK 双字节尾字节可能等于 `0x5C`（`\`）、`0x5E`（`^`）、`0x7C`（`|`）等 cmd 元字符，在英文代码页下会把一行命令从中间劈开造成语法错误。因此 `Start Teacher Desk.bat` 的**文件名与内容均为纯 ASCII**（构建时用 `.encode("ascii")` 强制校验，出现非 ASCII 字符立即失败），并以 CRLF 写入，在 `chcp 437`、`chcp 936`、`chcp 65001` 下解析行为一致。中文说明放在 UTF-8 BOM 的 `使用说明.txt` 与 GitHub Release notes 里。
- **启动脚本核心行为**（`build_start_bat` 生成）：
  1. `cd /d "%~dp0"`：无论用户从哪里调用，工作目录切到 `.bat` 所在的 `TeacherDesk/` 目录；
  2. `set "PORT=%~1"`，未传参数时默认 `8001`；窗口标题设为 `Teacher Desk (Port %PORT%)` 并打印英文访问入口与数据库路径提示；
  3. 自动打开浏览器：若未定义环境变量 `TEACHER_DESK_NO_BROWSER`，执行一条延迟 5 秒后 `start http://localhost:%PORT%/` 的后台命令（自动化验收时通过设置 `TEACHER_DESK_NO_BROWSER=1` 关闭弹浏览器，避免 CI 无桌面环境干扰）；
  4. 执行核心服务：`"%~dp0runtime\python.exe" -B -m app.cli --data-dir "%~dp0data" --port %PORT%`——显式指定 `--data-dir` 为包内 `data`，即使调用者 cwd 在别处也不会把数据库/`.env` 写到包外；
  5. 服务停止后 `pause >nul` 等待按键，方便用户看清退出提示再关窗。停止服务可直接按 `Ctrl+C` 或关闭该黑色窗口。
- **为什么 `.bat` 不带 `--host 127.0.0.1`**：后端默认监听地址允许同局域网电脑访问（方便办公室内其他老师/家长设备访问）；若仅需严格本机回环，可通过后端支持的 CLI `--host` 自行扩展启动脚本。局域网内其他电脑无法访问时优先检查 Windows 防火墙专用网络放行规则。

### 9.3 构建脚本 CLI 参数、清空时机与正确执行顺序

`tools/build_portable.py` 仅支持在 **Windows x64 + Python 3.11** 环境执行（`copy_python_runtime` 会检查 `sys.base_prefix` 下存在 `python.exe` 与 `python311.dll`，否则抛出明确错误）。

```bash
# 默认：先运行 tools/build_release.py 全新构建 wheel/tgz/验收 zip，再生成便携 zip
python tools/build_portable.py

# 可选参数：
# --skip-wheel-build   若 release-dist/ 下已存在当前版本的 wheel（teacher_desk-<version>-py3-none-any.whl）则复用，不重新跑 build_release.py；若不存在仍会自动构建
# --out <路径>          自定义输出 zip 路径（默认 release-dist/teacher-desk-<version>-win-x64-portable.zip）
python tools/build_portable.py --skip-wheel-build
python tools/build_portable.py --out release-dist/teacher-desk-2.0.1-win-x64-portable.zip
```

**关键清空时机**：`build_release.py` 每次执行开始都会安全清空整个 `release-dist/`。因此：

- 刚跑完 `build_release.py` 和 `verify_package.py`，又运行不带 `--skip-wheel-build` 的 `build_portable.py` 时，之前生成的 `acceptance-report.json` 和旧验收 zip 会被先清掉再重建（便携 zip 本身在最后一步写入新的 `release-dist/`，不会被删）。
- **本地想一次跑齐两套验收又节省时间**，推荐顺序为：

  ```bash
  python tools/build_portable.py
  python tools/verify_package.py --report release-dist/acceptance-report.json
  python tools/verify_portable.py --report release-dist/portable-acceptance-report.json
  ```

  这样内部 wheel 验收与便携 zip 验收在同一份 `release-dist/` 下先后生成报告（两个验收器都不会清空 `release-dist/`）。CI 中 `build`（Linux）与 `portable`（Windows）本来就是两台隔离 runner，互不影响。

### 9.4 独立黑盒验收器 `tools/verify_portable.py`

仅能在 Windows 上运行（非 Windows 直接 `SystemExit` 退出）。只依赖 Python 标准库与仓库内 `tools/verify_package.py`、`tools/build_portable.py` 的辅助函数，**验收目标 zip 时不需要激活项目 `.venv`**，只要本机有一个 Python 能启动该脚本即可——因为被测服务的运行完全使用解压包内的 `runtime/python.exe`。

```bash
# CI 同款（自动定位 release-dist/ 下唯一 teacher-desk-*-win-x64-portable.zip）
python tools/verify_portable.py --report release-dist/portable-acceptance-report.json

# 可选参数：
# --zip <路径>          显式指定便携 zip（显式路径不存在报 FileNotFoundError；不传参时候选为 0 个报 FileNotFoundError、多于 1 个报 ValueError 提示传 --zip）
# --work-dir <目录>     指定解压与日志工作目录（默认系统临时目录下自动创建 teacher-desk-portable-verify-*）
# --keep-work-dir       成功后也保留工作目录便于手工检查（默认成功自动重试删除工作目录）
```

6 个顺序执行的检查（**首败短路**：某一步失败后后续步骤不再执行，`run()` 汇总结果为失败）：

| 序号 | check `name` | 验证要点 |
| --- | --- | --- |
| 1 | `archive_layout` | 解压到 `work_dir/unpacked`：zip 全部条目都在 `TeacherDesk/` 下，含 `runtime/python.exe`、`Start Teacher Desk.bat`、`使用说明.txt`，不含任何 `.whl`，且**不预置 `data/` 目录** |
| 2 | `runtime_isolation` | 在剥离 Python/Node 的最小干净环境下运行包内 `runtime/python.exe -B -c` 探针：`sys.prefix` 等于 `runtime/` 真实路径、`app.__file__` 位于 `runtime/` 内、`sys.path` 每一项都在 `runtime/` 内（`python311._pth` 隔离生效） |
| 3 | `bat_boot_health` | 动态选取空闲端口作为 `%1` 传给真实 `.bat`，故意把子进程 `cwd` 放在包目录**之外**以检验 `cd /d` 与 `--data-dir` 隔离；通过 `[<SystemRoot>\System32\cmd.exe, "/c", "call", "<bat路径>", "<端口>"]` 启动（用 `os.path.join` 保证反斜杠 cmd 路径避免正斜杠 `argv[0]` 触发 cmd 解析怪癖；用 `call` 保证含空格/中文路径被正确解析），最多等 90 秒直到 `/health` 返回 200 |
| 4 | `http_spa_auth` | `admin`/`teacher1` 登录拿 JWT；admin 访问 `/api/auth/me`、`/api/classes`、`/api/students`、`/api/subjects`、`/api/scores`、`/api/semesters`、`/api/dashboard/stats` 7 个接口全 200；`teacher1` 访问 `/api/users` 为 403；`/openapi.json` 200；教师端 `/`、`/login`、`/dashboard`、`/students` 与家长端 `/parent/`、`/parent/login`、`/parent/scores` 共 7 个 HTML 页面及其引用资产全 200（家长端资产路径必须以 `/parent/` 开头）；未知 `/api/*` 返回 404 且非 HTML |
| 5 | `sqlite_data_files` | `data/ddclass.db` 非空、`data/.env` 存在、`SECRET_KEY` 长度 ≥32（加入脱敏列表）、`DATABASE_URL` 指向 `ddclass.db`；用只读 URI `file:...?mode=ro` 查 SQLite 非内部表数量 ≥20 且 `users >= 1`；包根目录、工作目录根均无泄漏的 `.env` 或 `ddclass.db` |
| 6 | `restart_persistence` | 用 `taskkill /PID <pid> /T /F` 杀掉进程树并确认端口释放 → 二次启动 `.bat` → `/health` 恢复 200、`data/.env` 中 `SECRET_KEY` 与首次**逐字相同**（未被重置覆盖）→ admin 重新登录并访问 `/api/auth/me` 返回 200 |

最小干净环境（`minimal_clean_env`）说明：只保留 `SystemRoot`、`WINDIR`、`SystemDrive`、`PATHEXT`、指向 `System32` 的 `COMSPEC`、指向 `work_dir` 的 `TEMP`/`TMP` 和 `PYTHONIOENCODING=utf-8`/`PYTHONUTF8=1`（及验收时的 `TEACHER_DESK_NO_BROWSER=1`），`PATH` 仅包含 `<SystemRoot>\System32` 与 `<SystemRoot>`，不带 `PYTHONPATH`、不带 `VIRTUAL_ENV`，也不继承宿主 shell 的 `SECRET_KEY`/`DATABASE_URL` 等可能干扰测试的环境变量。

**报告、脱敏与失败现场**：

- JSON 报告顶层字段：`tool`（固定 `"teacher-desk-portable-verifier"`）、`success`（布尔，全部检查通过且生命周期正常收尾才为 `true`）、`zip`（便携 zip 文件名）、`checks`（每项含 `name`、`status`：`passed`/`failed`、`duration_ms`、`detail`）、`summary`（`total`、`passed`、`failed` 计数）。
- 报告文本在写出前经 `verify_package.redact_secrets` 脱敏（密码、JWT、`SECRET_KEY` 等）外加正则 `token[=:\s]+...` 二次脱敏；失败时还会把 `logs/`（含 `portable-bat.log`）脱敏后复制到 `<报告所在目录>/portable-failure-logs/`，并保留 `work_dir` 现场（控制台会打印路径）。
- 注意 `render_report_json` 在失败明细里会做字符串替换脱敏，因此若 `SECRET_KEY` 未生成或断言信息本身很短属正常，完整后端报错栈仍应从脱敏后的 `portable-bat.log` 查看。

### 9.5 内部产物、CI 交接 artifact 与公开 Release 附件边界总表

| 文件 / Artifact | 产生位置 | 作用与可见性 |
| --- | --- | --- |
| `teacher-desk-<v>-win-x64-portable.zip` | Windows `build_portable.py` | **对外 Release 主附件**（公开）；普通用户只需下载并解压双击 `.bat` |
| 公共 `SHA256SUMS.txt`（2 项） | `publish` job 用 `build_sha256sums_text` 重新生成 | **对外 Release 附件**（公开）；覆盖便携 zip + `acceptance-report.json` |
| `acceptance-report.json`（wheel/npm 7/7） | Linux `build` job 的 `verify_package.py` | **对外 Release 附件**（公开）；展示发布包内嵌包的黑盒验收结论 |
| 便携验收报告 `portable-acceptance-report.json` | Windows `portable` job 的 `verify_portable.py` | CI 门禁产物，**不作为公开 Release 附件**；失败时可在 Actions artifact `portable-failure-logs` 中下载 |
| `release-assets`（7 个内部平铺文件） | Linux `build` job `Stage flat release upload directory` | 内部交接 artifact（含 `manifest.json` 供 `git_sha` 审计）；`publish` 只从中取 `acceptance-report.json` |
| `release-portable`（1 个便携 zip） | Windows `portable` job `Stage portable upload directory` | 内部交接 artifact；`publish` 下载到 `upload/` 后原字节上传为公开便携 zip 附件 |
| wheel、2 个 `.tgz`、内部 `-acceptance.zip`、`manifest.json`、本地 5 项 `SHA256SUMS.txt` | `tools/build_release.py` | 内部构建、黑盒验收与 `git_sha` 审计用；`2.0.1` 起**不再作为公开 Release 附件**（若同一 Release 历史上曾有这些附件，重跑新版 `publish` 会通过 `delete-asset` 清理） |
