# 版本管理与发布规范

本文说明 Teacher Desk 2.0 的 SemVer 版本策略、所有版本真值源与 lock 文件同步位置、`CHANGELOG.md` 的 Keep a Changelog 硬性结构门禁、面向用户与部署者的英文条目撰写规范、只读检查脚本 `scripts/sync_or_check_version.py` 的完整行为，以及发布前检查清单、基于 `bump-version` 技能的标准发布步骤（**不执行自动 git commit / tag / push**）、手动打 tag 发布与回滚原则、tag 重跑与幂等补传资产和常见错误修复对照表。

相关文档：

- CI 与 Release 工作流的实际 YAML 行为：[CI/CD 流水线](./ci-cd.md)
- 打包产物、`manifest.json` 与黑盒验收细节：[打包产物与黑盒验收](./packages-and-acceptance.md)
- 本地开发依赖与质量门禁：[开发环境指南](./development.md)
- 升级时的配置项、弱密钥守卫与数据库初始化：[配置与部署](./configuration-and-deployment.md)
- 当前变更记录原文：[CHANGELOG](../../CHANGELOG.md)、[项目主 README](../../README.md)、[文档导航](../README.md)

---

## 1. SemVer 策略与版本规则

### 1.1 本项目如何应用 SemVer

项目遵循 [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html)：版本号形如 `MAJOR.MINOR.PATCH`（如 `2.0.0`、`2.1.3`），可选预发布后缀（如 `2.1.0-rc.1`）。

| 递增位 | 触发条件（Teacher Desk 语境） | 示例 |
| --- | --- | --- |
| **MAJOR**（`X+1.0.0`） | 破坏向后兼容的变更——**不仅指 HTTP `/api` 破坏变更，也包括部署者/运维者/开发者面对的公开工作流与运行契约破坏变更**：API 路径/字段/状态码不兼容；CLI 参数、必填环境变量或启动要求不兼容；单端口访问 URL 前缀或静态产物目录位置改变导致既有 Nginx/进程配置失效；废弃并移除用户正在使用的功能；最低运行平台版本要求提高导致旧环境无法运行 | 1.0.0 → 2.0.0（前端技术栈重写、Monorepo 与单端口 `/parent/` 托管变更）；未来若移除某公开 CLI 参数或改变 `/api/auth/login` 契约 → `3.0.0` |
| **MINOR**（`X.Y+1.0`） | 向后兼容的功能新增或能力扩展：新增业务模块/页面能力、新增可选 API 端点或可选查询参数、新增可选环境变量（有默认值，不设也能照常跑）、既有 CLI 新增可选开关 | 新增考勤统计导出格式、新增可选仪表盘卡片 → `2.1.0` |
| **PATCH**（`X.Y.Z+1`） | 向后兼容的缺陷修复、安全补丁与小范围体验修正：不改变公开契约、不强制部署者修改配置或操作步骤的 bug 修复与安全加固 | 修复成绩导入小数舍入偏差、修复某角色越权校验漏洞（收紧漏洞本身属于安全修复，对外承诺的合法权限行为不变）→ `2.0.1` |

> **为什么“数据库 schema 不变、HTTP API 兼容”仍然可能需要 MAJOR**：SemVer 的兼容性承诺面向所有下游使用者。本项目的使用者不仅是调用 `/api` 的外部程序，还包括按文档部署系统的管理员、配置 Nginx/cpolar/反向代理的运维者、运行前端构建的开发者与 CI。部署目录、访问路径前缀、启动命令、运行时最低版本或必填安全配置发生不兼容变化，同样属于 MAJOR 级别的破坏性变更。

### 1.2 为什么从 1.0.0 直接跳到 2.0.0（MAJOR）是合理的

2.0.0 相对 1.0.0（及旧 V6 时代版本）虽然在业务数据与 API 层保持了兼容，但在开发者与部署者的工作流层面引入了多处**不向后兼容**的变化：

1. **前端技术栈整体重写**：从 Vue 3 + Element Plus + Pinia 重写为 React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + React Router 7 + Radix / TanStack Query / Zustand。任何下游定制的 Vue 组件补丁、旧 Vue 插件配置、旧构建脚本全部失效。
2. **Monorepo 目录结构与包管理命令改变**：原来两个各自独立的旧前端子目录被移除，改为根 npm workspaces（`apps/web`、`apps/parent`、`packages/ui`、`packages/shared`、`packages/i18n`），内部包统一命名为 `@teacher-desk/{web,parent,shared,ui,i18n}` 并以 `"*"` 协议在 workspace 内链接，全仓只保留根 `package-lock.json`。依赖安装改为根 `npm ci` / `npm install`，构建改为根 `npm run build`（或带 `--workspace=@teacher-desk/...`），**不能再照旧文档进入已删除的独立子目录单独 `npm install` 或 `cd` 执行旧脚本**。内部共享包入口直接指向 `./src/index.ts`（TypeScript 源码由应用侧 Vite 打包），使用方式与已编译的独立 npm 库不同。
3. **部署形态与静态产物位置改变**：
   - 单端口 wheel 模式下，后端一个进程同时托管教师端（`/`）与家长端（**`/parent/`**）以及 `/api`；家长端 URL 从过去独立端口/独立 origin 变为 `http://<host>:<port>/parent/`（默认 `http://localhost:8001/parent/`）。
   - 源码生产构建的静态输出目录从旧独立子目录变为 `apps/web/dist` 与 `apps/parent/dist`；wheel 安装后内嵌在包内 `app/static/web` 与 `app/static/parent`（`pyproject.toml` 的 `package-data` 打入）。
   - cpolar 内网穿透在 2.0 单端口模式下只建立 **1 条**指向后端的隧道（不再分别给两个前端端口开隧道），`tools/cpolar/` 二进制不随包分发；Nginx 反代配置需要按单端口或新的双目录结构改写（详见[配置与部署](./configuration-and-deployment.md)）。
4. **安全默认与启动门禁收紧（典型破坏部署者流程的变更）**：2.0 引入弱 `SECRET_KEY` 启动守卫——`app/core/config.py` 在 import 时检查 `SECRET_KEY.strip().lower()` 若属于 5 个已知弱值（空串、`secret`、`change-me`、`change-me-to-a-long-random-string`、`your-super-secret-key-change-in-production`）会打印随机密钥示例到 stderr 并 `SystemExit(1)` 拒绝启动。1.0.0 若 `.env` 仍在用默认模板密钥，升级到 2.0.0 后**必须先改强密钥才能启动**（不过 `teacher-desk` wheel CLI 在自动生成全新 `.env` 时会自动写入随机强密钥，新装用户无感；用旧 `.env` 升级的老部署者必须行动）。
5. **打包与交付方式改变**：新增标准 Python wheel（`teacher-desk` console script 入口 `app.cli:main`、内嵌 Alembic 迁移不依赖外部 `alembic.ini`、幂等初始化 `--init-only`）、两个零运行时依赖独立 npm `.tgz`（`teacher-desk-web` / `teacher-desk-parent` 自带 `bin/serve.mjs`）与黑盒验收 zip；运行时最低版本明确要求 Python `>=3.10`、Node.js `>=20.19`（推荐 `22`）、npm `10+`。

与此同时，以下内容保持**向后兼容**（由基线契约测试守护）：

- 数据库表结构：ORM 模型共 **26 张表**（与基线 `tests/fixtures/api_and_model_baseline.json` 记录的 `tables: 26` 一致），相对 V6/1.0.0 不需要破坏性表结构变更；升级时先备份数据库再启动，由启动流程自动执行内嵌 Alembic 迁移（**严禁在生产库上使用 `--reset-db`**）。
- HTTP API：`/api/*` 路径、HTTP 状态码与响应字段保持兼容（基线夹具记录 `routes: 139` 条路由，`tests/test_cli_and_packaging.py`、`tests/test_architecture.py` 等测试守护基线一致）。

因此 `1.0.0 → 2.0.0` 升 MAJOR 是符合 SemVer 本意的：它保护的是部署者、二次开发者与 API 调用方的整体预期，而不只看 JSON 接口有没有变。

### 1.3 版本号格式硬约束（`SEMVER_RE`）与 `+build` 不支持

`scripts/sync_or_check_version.py` 使用的版本正则常量为：

```python
SEMVER_RE = re.compile(r"^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$")
```

精确含义：

- **必须**是三段非负整数 `主.次.修订`（`0.0.0` 形式，各段允许若干数字；规范写法不建议前导零如 `01`，写 `1`）。
- **绝不能**把 `v` 前缀写进版本字段：`pyproject.toml`、`app/__init__.py`、`package.json` 里一律写 `2.1.0`，写 `v2.1.0` 会报 `invalid pyproject version: 'v2.1.0'` 并与其它字段比对失败。`v` 前缀只出现在 **git tag 名**（`v2.1.0`）、Release 标题/tag 参数以及 `CHANGELOG` 链接 URL 的版本引用里。
- **支持**可选预发布后缀：`-` 后接至少 1 个字符，字符集仅限 ASCII 字母、数字、`.` 和 `-`（`[0-9A-Za-z.-]+`），如 `2.1.0-alpha.1`、`2.1.0-beta.2`、`2.1.0-rc.1`。
- **不支持 SemVer build metadata（`+build`）**：`+` 不在正则字符集内，`2.1.0+build.1` 会被判为 `invalid pyproject version`；Release 工作流的 tag bash 正则 `^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$` 同样不含 `+`，`v2.1.0+build.1` 会在 `Validate tag format` 步报 `Invalid release tag format`。需要区分构建批次时不要往版本号塞 `+build`，而应依赖 `manifest.json` 的 `build_time_utc` 与 `git_sha`（见[打包产物与黑盒验收](./packages-and-acceptance.md)）。
- 正则只限制字符集形态，**不做** SemVer 细则中的“数字预发布段禁止前导零”“标识段不能为空（连续两个点）”校验；作为工程约定请按标准 SemVer 写法（标识段非空、数字段不带多余前导零）使用。
- `pyproject.toml` 中的版本字符串通过 `sync_or_check_version.py` 后才会被 `tools/build_release.py` 读取为构建版本（`read_project_version` 本身只用 `tomllib` 取值，`build_release.py` 靠调用 `sync_or_check_version.py --check` 做合法性兜底）。

### 1.4 预发布排序规则与 CHANGELOG 段落顺序

`_semver_key(version)` 返回排序元组：

```python
norm_pre = () if pre is None else tuple((0, int(p)) if p.isdigit() else (1, p) for p in pre.split("."))
return (major, minor, patch, (1 if pre is None else 0, norm_pre))
```

`check_changelog` 要求所有非 `Unreleased` 的版本段在文件中从上到下满足 **`prev_key > next_key`（严格递减）**。把元组语义翻译成人话：

1. **先看三段核心版本号**：`major`、`minor`、`patch` 大的排在上面（例如 `2.2.0` 在 `2.1.5` 上面，`2.1.5` 在 `2.1.0` 上面）。
2. **核心版本号相同时，正式版排在预发布版上面**：正式版标志位是 `(1, ())`，预发布版标志位是 `(0, norm_pre)`，`1 > 0`——因此 **`2.1.0` section 必须写在 `2.1.0-rc.1` section 的上方**。
   - 即使现实时间线是你先发布 `2.1.0-rc.1`、过几天才发布正式版 `2.1.0`，在 `CHANGELOG.md` 里正式版 `## [2.1.0] - <正式版日期>` 也依然放在 `## [2.1.0-rc.1] - <rc日期>` **上面**（版本号降序优先于发布时间先后）。
3. **同为预发布版时按 `.` 拆成标识段逐段比较**：
   - 纯数字段转为 `(0, int(p))`，非纯数字字符串段转为 `(1, p)`——因此**数字标识段的权重小于字符串标识段**（标准 SemVer 规则：数字标识符优先级低于非数字标识符）；
   - 逐段比较直到分出大小；若一段序列是另一段的严格前缀，则**较短的序列更小**（排在后面），如 `2.1.0-alpha` 小于 `2.1.0-alpha.1`；
   - 相同预发布前缀的数字段比较数值大小，如 `rc.2` > `rc.1`、`beta.10` > `beta.9`（按整数比，不是字符串比 `'10' < '9'`）。
4. **严格大于、不允许并列**：相邻两段若 `_semver_key` 相等（最常见就是**同一个版本号写了两段**，如两段 `## [2.0.0]`），`prev_key > next_key` 为假，报 `CHANGELOG version order not strictly descending`。

一个正确的降序片段示例（从上到下依次递减）：

```text
2.1.0
2.1.0-rc.2
2.1.0-rc.1
2.1.0-beta.1
2.1.0-alpha.1
2.0.0
```

补充两点：

- **日期只校验格式，不校验单调先后**：`date_str` 只要求匹配 `^\d{4}-\d{2}-\d{2}$`（`YYYY-MM-DD`），脚本从不比较两个日期的大小；段落的先后顺序完全由版本号 `_semver_key` 决定。
- **git tag 上的预发布与 GitHub Release `--prerelease` 标志是两回事**：`v2.1.0-rc.1` 这种 tag 可以正常触发 `release.yml`（`v*` 匹配）、通过 bash 正则和 `--tag` 校验、正常打包验收并发布 GitHub Release；但 `release.yml` 的 `gh release create` **没有加 `--prerelease` 参数**，所以它创建出的 GitHub Release 默认不是 Pre-release 状态（还可能被 GitHub 标为 Latest 覆盖正式版入口）。发布预发布后请到 GitHub 网页编辑勾选 **Set as a pre-release**，或由负责人执行 `gh release edit v2.1.0-rc.1 --prerelease`（`gh release edit` 不会改动已上传附件）。

---

## 2. 版本真值源与 lock 同步全景

### 2.1 基准版本与全部强制一致的 8 个版本声明文件

`sync_or_check_version.py` 把 **`pyproject.toml` 的 `[project].version`** 作为基准版本 `expected`：

- 先检查 `expected` 本身是 `str` 且匹配 `SEMVER_RE`；不匹配时报 `invalid pyproject version: <repr>`（此时仍把字符串形式的值或空串作为 `expected` 继续比对其它字段以尽量一次报全问题）。
- 随后要求其余**每一个**收集到的版本值都与 `expected` 严格相等（`!=` 即报 `version mismatch: <label>=<实际值 repr> != pyproject version <expected repr>`）。

必须保持一致的版本声明分布在以下 **8 个文件**中（`package.json` 共 6 个 = 根 1 个 + 5 个 workspace 各 1 个，外加 Python 侧 `pyproject.toml` 与 `app/__init__.py` 各 1 个）：

| # | 文件路径 | 字段 / 提取方式 | `sync` 收集用的 label 名 | 谁在使用这个版本值 |
| --- | --- | --- | --- | --- |
| 1 | `pyproject.toml` | `[project].version`（`tomllib` 解析 `data["project"]["version"]`） | `pyproject.toml` | 基准真值源；setuptools 构建 wheel 的文件名 `teacher_desk-<版本>-py3-none-any.whl` 与 `METADATA` 的 `Version:`；`tools/build_release.py` 读它决定 `.tgz`、zip 名与 `manifest.json` 版本 |
| 2 | `app/__init__.py` | `__version__`（正则 `__version__\s*=\s*["\']` 后接捕获组 `([^"\']+)` 再接 `["\']`（三段依次拼接即完整正则），单双引号均可） | `app/__init__.py __version__` | `app/main.py` 的 `FastAPI(version=__version__)` → 对外 `GET /openapi.json` 返回 JSON 的 `info.version`；`app/cli.py` 的 `argparse` `--version` 参数（`version=f"%(prog)s {__version__}"` → 通过 console script 执行 `teacher-desk --version` 输出 `teacher-desk <版本>`） |
| 3 | 根 `package.json` | 顶层 `"version"`（根 `"name"` 为 `teacher-desk`、`"private": true`） | `package.json` | npm workspace 根清单；`package-lock.json` 的 `packages[""]` 对应它 |
| 4 | `apps/web/package.json` | 顶层 `"version"`（`@teacher-desk/web`） | `apps/web/package.json` | 教师端 workspace 包清单 |
| 5 | `apps/parent/package.json` | 顶层 `"version"`（`@teacher-desk/parent`） | `apps/parent/package.json` | 家长端 workspace 包清单（注意：最终发布的 `teacher-desk-web-*.tgz` / `teacher-desk-parent-*.tgz` 里 `version` 取的是 `pyproject.toml`，而源码 `package.json` 也必须与之同步） |
| 6 | `packages/ui/package.json` | 顶层 `"version"`（`@teacher-desk/ui`） | `packages/ui/package.json` | UI 共享 workspace 包清单 |
| 7 | `packages/shared/package.json` | 顶层 `"version"`（`@teacher-desk/shared`） | `packages/shared/package.json` | 前端共享逻辑 workspace 包清单 |
| 8 | `packages/i18n/package.json` | 顶层 `"version"`（`@teacher-desk/i18n`） | `packages/i18n/package.json` | 国际化共享 workspace 包清单 |

关于 npm workspace 扫描范围的精确行为（`collect_manifest_versions` 第 81–87 行）：

- 脚本遍历 `("apps", "packages")` 两个顶层目录，对每个存在的目录执行 `base.glob("*/package.json")`（按路径排序）收集版本——即 **`apps/*/package.json` 与 `packages/*/package.json` 通配到的所有一层子目录 `package.json`** 都会被检查，不是写死只查上面那 5 个路径。
- 因此：**将来若在 `apps/` 或 `packages/` 下新增一个带 `package.json` 的子目录，它的 `version` 也会自动纳入 `sync` 一致性检查**，bump 版本时同样要改它的版本字段。若新增的子目录没有 `package.json`（如纯文档目录）则不会被 `glob` 扫到。
- 根 `package.json` 不存在时记为 `None` 触发 mismatch；`apps/` 或 `packages/` 下不存在 `package.json` 的子目录不会被收集（但 5 个标准 workspace 目录的 `package.json` 存在性由 `tests/test_packaging_manifest.py` 单独强制断言）。
- 所有 `package.json` / `package-lock.json` 必须是合法 JSON：解析失败会由 `_load_json` 记录 `invalid JSON in <path>: <错误详情>`（以 `<json-error:N>` 特殊键收集，在 `check_versions` 开头并入 `errors`），同时返回 `{}` 使该文件 `version` 变成 `None` 而**额外**再报 `version mismatch`——所以同一个 JSON 语法错误常常一次看到 `invalid JSON` + 多条 `version mismatch`，属正常现象，先修 JSON 语法再跑一遍就会收敛。

### 2.2 `package-lock.json` 的同步位置与规则

`package-lock.json`（仓库根唯一 lock 文件，lockfileVersion >= 2）的版本一致性分两处代码检查：

1. **`collect_manifest_versions` 直接收集的两个字段**（在 `real_versions` 循环里与 `expected` 比较）：
   - `package-lock.json` 顶层 `"version"`（label：`package-lock.json`）；
   - `lock["packages"][""]["version"]`——仅当 `packages` 里 `""` 键的值是 dict 时收集（label：`package-lock.json packages[""].version`）。
2. **`check_versions` 单独遍历 `lock["packages"]` 所有条目做的补充检查**（第 218–230 行）：
   - 跳过 `entry` 不是 dict 或 `entry.get("link")` 为真的条目（`link: true` 是 npm workspaces 在 `node_modules/<包名>` 下建立的软链接映射条目，本身不带独立 `version`）；
   - 对非 link 条目，检查其 `entry.get("name")` 是否属于脚本**写死的 5 元组**：
     `("@teacher-desk/web", "@teacher-desk/parent", "@teacher-desk/shared", "@teacher-desk/ui", "@teacher-desk/i18n")`
   - 属于这 5 个名字的条目（即正常 lock 里的 `apps/web`、`apps/parent`、`packages/shared`、`packages/ui`、`packages/i18n` 这 5 个键），其 `entry.get("version")` 必须等于 `expected`，否则报 `package-lock entry <key> version <v> != <expected>`。
   - **细节提醒**：这一段的包名集合是写死的 5 个 `@teacher-desk/*` 元组——若未来新增了第 6 个内部 workspace 包（比如 `@teacher-desk/utils`），`apps`/`packages` `package.json` 的 `version` 会被 `glob` 自动检查，但这段 lock 实体条目检查只认这 5 个名字（除非同步扩充脚本里的元组）。当前 5 个 workspace 下没有第 6 个包，现行契约完全覆盖。

此外还有 **`tests/test_packaging_manifest.py`（在 CI pytest 与本地 `pytest tests` 中执行）额外强制的 lock 契约**：

- `lock["version"]`、`packages[""]["version"]`、以及 5 个 `WORKSPACES`（`apps/web`、`apps/parent`、`packages/ui`、`packages/shared`、`packages/i18n`）在 `packages[rel_dir]` 中的 `version` 全部等于 `load_pyproject()["project"]["version"]` 动态读取出的当前版本（bump 版本时断言自动跟随 `pyproject.toml`，无需手改断言——见 2.4 节）；
- `packages["node_modules/" + <包名>]` 必须存在且 `link is True`（npm workspaces 标准软链接结构）；
- 5 个 workspace 目录下**都不存在**各自的 `package-lock.json`（严禁在子目录单独 `npm install` 产生第二份 lock）。

**正确的 lock 同步方法**（在改完上述 `package.json` 版本字段之后执行）：

```bash
# 在仓库根目录执行：只重算并更新 package-lock.json，不安装 node_modules、不跑生命周期脚本、不做 git 操作
npm install --package-lock-only
```

- 因为本次改的只是版本号、依赖范围没变，`npm install --package-lock-only` 只会把 `package-lock.json` 里的版本字段同步到新值，**不应该**大面积改动第三方依赖的解析版本。执行后请用 `git diff package-lock.json` 检查 diff：如果出现了大量无关第三方依赖版本变动，多半是本地 Node/npm 版本与生成原 lock 的环境（Node 22 / npm 10）不一致导致 npm 重算了解析结果——切换到 Node `22` + npm `10+` 后重新执行即可避免无关 diff。
- 只改 `package.json` 的 `version` 不影响依赖树解析，所以 bump 纯版本号后**不需要**重新 `npm ci`；`package-lock.json` 同步完即可直接构建。
- `requirements.txt` **不包含项目自身版本号**（只含固定 Python 依赖行和 `pytest==9.1.1`），版本 bump 时**不要改 `requirements.txt`**（除非这次发布本身包含 Python 依赖锁定变更并已在 CHANGELOG 说明）。

### 2.3 版本号如何流向运行时与发布产物

理解了流向，就能快速定位“明明改了版本号，为什么接口/文件名还是旧的”：

| 位置 / 产物 | 版本来源链路 |
| --- | --- |
| `GET /openapi.json` → `info.version` | `pyproject.toml` 与 `app/__init__.py` 一致后，`app/__init__.py` 的 `__version__` → `app/main.py` `FastAPI(version=__version__)` → FastAPI 自动生成的 OpenAPI JSON `info.version`（需**重启后端进程**才会重新读取） |
| `teacher-desk --version` 输出 | `app/cli.py` 从 `app` 导入 `__version__` → `argparse` `version=f"%(prog)s {__version__}"` → 通过 venv 的 console script 调用时输出 `teacher-desk <版本>`（退出码 `0`，且在 `ensure_runtime_env` 之前处理，不生成 `.env`、不碰数据库） |
| wheel 文件名与 METADATA | `pyproject.toml` `project.version` → setuptools 生成 `teacher_desk-<version>-py3-none-any.whl` 与 `*.dist-info/METADATA` 的 `Version: <version>` |
| 两个 `.tgz` 文件名与包内 `package.json` | `pyproject.toml` `project.version` → `build_staging_package_json(key, version)` 写入 staging `package.json` `version` → `npm pack` 生成 `teacher-desk-web-<version>.tgz`、`teacher-desk-parent-<version>.tgz`（源码 `apps/*/package.json` 不直接打进这两个 tgz） |
| 验收 zip 文件名与 `manifest.json` | `build_release.py` 读 `pyproject.toml` `version` → zip 名 `teacher-desk-<version>-acceptance.zip`；`manifest.json["version"]` 同为该 `version`（顶层与 zip 内 `manifest.json` 一致） |
| Windows 便携 zip 文件名与内置说明版本 | `tools/build_portable.py` 的 `load_version()` 读 `pyproject.toml` `version` → 输出 `release-dist/teacher-desk-<version>-win-x64-portable.zip`；zip 内 `使用说明.txt` 的版本行同样插值该 `version` |
| CI / Release 中验收 zip 与便携 zip 定位 | `ci.yml` 与 `release.yml` 内部验收运行 `python tools/verify_package.py --report release-dist/acceptance-report.json`（不传 `--zip`），便携验收运行 `python tools/verify_portable.py --report release-dist/portable-acceptance-report.json`（同样不传 `--zip`），分别自动定位唯一 `teacher-desk-<version>-acceptance.zip` 与 `teacher-desk-*-win-x64-portable.zip`；workflow 的 staging 用通配符匹配便携 zip 并断言唯一，因此 bump 版本后 workflow 无需改 zip 名 |
| GitHub Release 标题、tag、URL | 由 tag 名（`v<版本>`）决定：`release.yml` 创建时 `--title "Teacher Desk $TAG"`（如 `Teacher Desk v2.1.0`），tag 名与 `pyproject` 版本的一致性由 `sync_or_check_version.py --tag` 保证 |

### 2.4 版本号硬编码解耦说明与自包含测试夹具边界

当前仓库的版本相关断言、CI/Release 验收 zip 定位与验收包内 `README-ACCEPTANCE.md` **均已从 `pyproject.toml` 的版本号自动派生**，不再把 `2.0.0` 写死在真实版本断言中。因此正常执行 SemVer bump（修改各 manifest 版本字段、lock 与 `CHANGELOG.md`）后，**不需要**再手工替换 workflow、测试断言或打包脚本说明文本中的版本字面量：

| 位置 | 当前实现方式（版本自动跟随 `pyproject.toml`） |
| --- | --- |
| `.github/workflows/ci.yml` / `.github/workflows/release.yml` | wheel/npm 黑盒验收命令为 `python tools/verify_package.py --report release-dist/acceptance-report.json`（无 `--zip`），自动定位 `teacher-desk-<version>-acceptance.zip`；`release.yml` 的 `portable` job 用 `python tools/build_portable.py` 与 `python tools/verify_portable.py --report release-dist/portable-acceptance-report.json`（无 `--zip`、无写死版本号），staging 用 `teacher-desk-*-win-x64-portable.zip` 通配并断言唯一 |
| `tests/test_workflows.py` | 断言 workflow 的 `run` 含 `tools/verify_package.py --report release-dist/acceptance-report.json`，且 CI 文本**不含** `teacher-desk-2.0.0-acceptance.zip` 硬编码字面量；另断言 `release.yml` 三 job 结构（`build`/`portable`/`publish`）与 `portable` 调用两个便携脚本 |
| `tests/test_packaging_tools.py` 便携辅助函数测试 | 纯函数参数化测试（`load_version` 直接读真实 `pyproject.toml`，`build_start_bat`、`build_portable_readme`、`resolve_portable_zip` 等显式传参测试），不含需手改的真实版本字面量 |
| `tests/test_packaging_manifest.py` | 对 `pyproject.toml` 版本断言合法 SemVer 格式，5 处跨文件版本断言与 `load_pyproject()["project"]["version"]` 比对（根 `package.json`、各 workspace `package.json`、`package-lock.json` 顶层及 `packages` 内各 workspace 版本） |
| `tests/test_cli_and_packaging.py` | 通过 `_pyproject_version()` 读取 `pyproject.toml` 版本，校验 `app.__version__`、`FastAPI(version=...)`、wheel 文件名 glob `teacher_desk-<version>-*.whl` 与 `METADATA` 的 `Version: <version>` |
| `tests/test_docs_and_versions.py` | `_pyproject_version()` 读取版本后断言 `check_versions(ROOT, tag=f"v{version}") == []`；负例 tag 取一个与当前版本不等的值（如 `v9.9.9`，若当前恰为 9.9.9 则用 `v8.8.8`）断言返回非空错误 |
| `tools/build_release.py` `build_acceptance_readme(version)` | 以函数参数 `version` 生成 zip 内 `README-ACCEPTANCE.md`（标题、`--zip` 示例、wheel 文件名、npm tgz 文件名全部插值当前构建版本），并在 `main()` 中以 `build_acceptance_readme(version)` 写入 |

**仍然需要人工完成的部分**是版本 bump 本身：`pyproject.toml`、`app/__init__.py`、根与 5 个 workspace `package.json`、`package-lock.json` 的版本字段更新，以及 `CHANGELOG.md` 中填写符合 Keep a Changelog 与门禁规则的新版本英文段落并更新底部链接块（这些由 `sync_or_check_version.py --check` 统一强制校验一致性，漏一处就会报错）。此外，**`README.md` 中面向用户复制粘贴的当前版本示例字面量**（如 wheel/便携 zip/`acceptance.zip` 文件名示例、`git tag vX.Y.Z` 手动发布示例）以及部分文档里标明“当前版本”的示例版本号不会被自动门禁强制拦截，bump 时也应顺手核对同步；纯说明历史语境的示例无需强制清零。

#### 不需要随版本号改动的 `"2.0.0"`（自包含测试夹具，勿盲目全局替换）

为了避免发布者为了“把仓库所有 `2.0.0` 清零”而把测试改坏，明确列出**不用改**的位置：

- `tests/test_packaging_tools.py` 里的 `"2.0.0"`：例如 `br.build_staging_package_json(key, "2.0.0")`、`br.build_manifest_dict("2.0.0", ...)`、`vp.verify_manifest(..., expected_version="2.0.0")`、临时目录里自造的 `teacher-desk-2.0.0-acceptance.zip` fixture，以及显式传参测纯函数 `br.build_acceptance_readme("3.2.1")` 的断言。这些测试**自己造输入数据**传给纯函数/验收器，从不把自造夹具的版本与仓库真实 `pyproject.toml` 绑定，因此无论仓库升到哪个版本它们都自洽通过，**保持原样即可**。
- `tests/test_docs_and_versions.py` 里的 `VALID_CHANGELOG` 多行字符串常量及其相关测试：它是专门测 `check_changelog(text, "2.0.0")` 的合成文本（里面故意把 `2.1.0` 当作“错误摆放的别的版本段”来测试缺失当前版本段报错），与仓库真实版本无关，**保持不动**（只有读取真实仓库 `ROOT` 的 `test_all_manifest_versions_and_changelog_are_consistent` 用 `_pyproject_version()` 动态取值）。
- ADR 与文档中的历史发布示例（如 `teacher-desk-2.0.0-acceptance.zip` 作为示例文件名出现在手动命令示例中）在 `2.0.0` 语境下依然成立；手动执行带 `--zip` 的命令时按实际构建出的 zip 文件名填写即可。

**推荐的核对方式**：bump 完成后运行 `python scripts/sync_or_check_version.py --check --tag v<新版本>` 与全量 `pytest tests`（单进程）——前者校验 8 个版本真值与 CHANGELOG，后者校验动态版本断言与文档链接，全绿即说明版本一致性闭环。

---

## 3. `CHANGELOG.md` 模板与硬性结构规则

### 3.1 为什么“看着差不多”的 CHANGELOG 会过不了门禁

`scripts/sync_or_check_version.py` 里的 `check_changelog(text, expected_version)` 不是用完整的 CommonMark Markdown 解析器解析文件，而是用几条**逐行正则与状态机规则**切分 section 和链接块。通用 Keep a Changelog 模板或 AI 技能默认示例里的常见写法（`Unreleased` 里放条目、标题带 `[YANKED]`、在文件末尾链接块后加注释说明）在这里都会**直接报错**。

所以请牢记：**`CHANGELOG.md` 的格式真值以 `scripts/sync_or_check_version.py` 源码为唯一标准**（`tests/test_docs_and_versions.py` 的参数化测试专门守护这些规则，包括 9 种非法结构必须失败的用例）。

### 3.2 核心正则常量（与源码逐字符一致）

```python
SEMVER_RE = re.compile(r"^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$")
HEADING_RE = re.compile(r"^## \[([^\]]+)\](?:\s*-\s*(\S+))?\s*$")
SUBSECTION_RE = re.compile(r"^###\s+(.+?)\s*$")
LINK_REF_RE = re.compile(r"^\[([^\]]+)\]:\s+\S+.*$")
REQUIRED_NONEMPTY_CATEGORIES = ("Added", "Changed", "Removed", "Security")
```

注意四个匹配时的细节（源码里都是对 **`line.strip()`** 做 `.match()`，即**先去掉该行首尾空白再匹配**）：

- `HEADING_RE`：`##` 后必须正好一个空格（正则字面量是 `^## \[`——`##` 后只有一个空格然后紧跟 `[`！写 `##  [2.0.0]` 两个空格或 `##[2.0.0]` 没空格都匹配不上）；方括号内 label 不能含 `]`；`]` 之后可接可选的 `- 日期`（`\s*-\s*(\S+)`，连字符前后空格可选但习惯写 ` - `），末尾 `\s*$` 要求**日期之后不能再有任何非空白字符**。
- `SUBSECTION_RE`：`###` 后至少 1 个空白，捕获其后非空内容；`#### `（四级标题）第 4 个字符是 `#` 不是空白，不匹配，会被当成正文归入上一个三级子节。
- `LINK_REF_RE`：形如 `[标签]: 非空内容...`——`]` 后紧跟英文冒号 `:`，冒号后至少 1 个空白，再后至少 1 个非空白字符。**行内链接 `[文字](https://...)` 的 `]` 后是 `(` 不是 `:`，不会匹配 `LINK_REF_RE`**，因此文件顶部的说明段落里放 `[Keep a Changelog](https://keepachangelog.com/en/1.1.0/)` 这种普通行内链接是安全的，不会被误当成链接块起点。
- 报错时的行号：代码里 `first_link_idx` 是 Python 列表 0-based 下标，报错字符串里写的是 `first_link_idx + 1 + off`，即**换算成了 1-based 行号**（直接用编辑器跳转到该行号附近即可，注意它对 `tail_lines` 是从 `first_link_idx` 切片后 `enumerate` 的，第一个元素 `off=0` 但第一行本身是匹配 `LINK_REF_RE` 的链接行不会报错，实际报出的行号与文件真实 1-based 行号一致：`first_link_idx + 1 + off`，其中 `first_link_idx` 是 0-based 索引，`off` 是切片内 0-based 偏移——`first_link_idx + 1` 正是第一条链接行的 1-based 行号，所以公式结果就是该行在文件中的真实 1-based 行号）。

### 3.3 11 条硬性规则逐条详解（附源码报错原文）

以下规则按脚本执行顺序列出；`check_changelog` 会把所有命中的错误收集成 `list[str]` 一次返回（只有“完全没有 `## [...]` section”这种情况会提前 `return errors`）：

1. **链接块起点 `first_link_idx` 的查找**：
   - 从头逐行扫描 `text.splitlines()`，**跳过 `line.strip()` 以三个反引号字符开头的行**（只跳过围栏分隔行本身，注意 `~~~` 波浪号围栏不在这里的跳过条件内）；
   - 第一行满足 `LINK_REF_RE.match(line.strip())` 的行就是 `first_link_idx`。
   - 切分为 `content_lines = lines[:first_link_idx]`（若全文没找到链接行则为全部行）与 `tail_lines = lines[first_link_idx:]`（若没找到则为 `[]`）。
2. **链接块内只能有链接定义行和空行**：
   - 对 `tail_lines` 中每一行取 `s = line.strip()`：若 `s` 非空且 `not LINK_REF_RE.match(s)`，报错：
     `CHANGELOG content after link reference block at line <行号>: <该行前 60 个字符>`
   - 因此在**第一条链接定义行之后**，绝对禁止出现：正文段落、旧的版本 section、`---` 水平分割线、HTML 注释 `<!-- ... -->`、围栏代码块的三个反引号分隔行。链接块之后只允许**空行**和**合法的链接定义行**。
3. **section 解析范围只到 `content_lines`**：
   - 只扫描 `content_lines` 中匹配 `HEADING_RE` 的行作为 section 起点（捕获组 1 `name`、可选捕获组 2 `date_str`）；其后直到下一个 `HEADING_RE` 之前的所有行（含非空注释行）归入该 section 的 `body`；第一个 `HEADING_RE` 之前的行进入 `preamble`（文件顶部的 `# Changelog` 标题和说明段落放在这里，脚本不对 `preamble` 内容做任何约束）。
4. **至少要有一个 `## [...]` section**：
   - 若 `sections` 为空，报错 "CHANGELOG has no `## [...]` sections" 并立即返回（不再跑后续检查）。
5. **第一个 section 必须精确叫 `Unreleased`**：
   - `names[0] != "Unreleased"`（大小写敏感，必须是首字母大写 U 的 `Unreleased`）时报：
     `first CHANGELOG section must be [Unreleased], got [<实际 names[0]>]`
6. **`Unreleased` 段正文必须为空（HTML 注释除外）**：
   - 对 `sections[0]` 的 body 执行 `re.sub(r"<!--.*?-->", "", "\n".join(body), flags=re.S).strip()`，结果必须为空字符串；非空则报：
     `CHANGELOG [Unreleased] section must be empty`
   - **关键推论**：`Unreleased` 下面不能写任何条目 bullet，也**不能留空的 `### Added` / `### Fixed` 子标题**——因为 `### Added` 这几个字符不是 HTML 注释，剥掉注释后它仍在 body 字符串里，导致 `.strip()` 结果非空而报错！
   - 允许在 `Unreleased` 下保留空行或 HTML 注释（例如单行 `<!-- 发布时将整理好的条目写入下方新版本段落。 -->`），因为 HTML 注释会被正则（`re.S` 跨行模式）完整剥掉。
   - **与通用 `bump-version` 技能默认示例的差异**：技能自带示例在 `## [Unreleased]` 下放了 `### Added` 和两条 bullet——**那种写法在本仓库会失败**；本仓库要求发版时把条目全部移入下方当前版本段后，`Unreleased` 保持完全空白（或仅注释）。
7. **`Unreleased` 之后的每个版本 section 必须是合法 SemVer 且带 `YYYY-MM-DD` 日期**：
   - 遍历 `sections[1:]`（`name`, `date_str`, `body`）：
     - `_semver_key(name)` 为 `None`（即 `name` 不匹配 `SEMVER_RE`）→ 报 `invalid semver section heading [<name>]` 并 `continue`（跳过该段后续检查，也不放进 `version_keys` 排序列表）；
     - `date_str` 为空或不匹配 `^\d{4}-\d{2}-\d{2}$`（注意 `date_str` 本身是 `\S+`，不能含空格，所以标题里日期后面多写任何东西都会导致 `HEADING_RE` 的 `(\S+)` 把多余字符吞进 `date_str` 或整行匹配失败）→ 报 `released section [<name>] must have YYYY-MM-DD date`（日期格式合法但仍把 `(name, _semver_key(name))` 加入 `version_keys` 参与排序）。
   - 标准标题格式唯一推荐写法：**`## [<版本号>] - YYYY-MM-DD`**，例如 `## [2.1.0] - 2026-12-29`。
   - **`[YANKED]` 陷阱（与技能示例冲突点）**：通用 Keep a Changelog 技能示例写 `## [0.4.0] - 2023-12-31 [YANKED]`——在本仓库 `HEADING_RE` 中日期后多了 ` [YANKED]`，整行**匹配不上 `HEADING_RE`**！这行会被当成**上一个 section 的 body 正文行**（不会报错说它是非法标题，而是悄悄丢失该版本 section：后续它的条目混进上一段，若它恰好是当前版本段还会报 `missing section for current version`；若它是链接块前最后一段，它的日期/链接都可能错位）。**若某版本被撤回（yanked），请在 `## [X.Y.Z] - YYYY-MM-DD` 标题保持不变的前提下，在段内正文第一行写 `**YANKED:** 撤回原因与替代版本说明`**（放在 `###` 子节之外作为正文说明不会触发四类 bullet 统计问题，只要当前段仍有合规子节 bullet 即可——若当前版本恰好被 yank 就别急着发布它了）。
8. **版本段必须严格降序且不重复**：
   - 对按文件出现顺序收集的 `version_keys`（只包含 SemVer 合法的段）相邻两两检查 `prev_key > next_key`，不满足即报：
     `CHANGELOG version order not strictly descending: [<prev_name>] before [<next_name>]`
   - 升序、倒装（如把旧版 `2.0.0` 放在 `2.1.0` 上面）、把 `2.1.0` 放到 `2.1.0-rc.1` 下面、或同一版本号出现两段，全部报这条。
9. **必须存在当前版本 `expected_version` 对应的 section**：
   - `if expected_version not in names[1:]:` 报错 `CHANGELOG missing section for current version [<expected_version>]`。
   - label 必须与 `pyproject.toml` 版本字符串**完全一致、不带 `v`**（例如 `## [2.1.0]` 对 `2.1.0`；写 `## [v2.1.0]` 不仅不匹配 `expected`，`v2.1.0` 本身也过不了 `SEMVER_RE` 会在规则 7 报 `invalid semver section heading`）。
10. **仅对“当前版本段”检查四类非空 bullet（历史段不追溯）**：
    - 这段逻辑包在 `if name == expected_version:` 分支内——**只针对 label 等于当前 `pyproject` 版本的那个 section 执行**，历史已发布的老版本段即使只有 `### Fixed` 也不会报这条（下面 3.4 的完整合规范例就利用这一点演示了一个只有 `Fixed` 的历史段 `2.0.0`）。
    - 子节切分：遍历该段 `body` 的行 `ln`（注意这里是对 `ln.strip()` 做 `SUBSECTION_RE.match(ln.strip())`），匹配到 `### <子节名>` 就令 `current = sm.group(1).strip()` 并在 `subsections` 字典中 `setdefault(current, "")`；未匹配到 `###` 的普通行**只有 `current is not None` 时**才拼进 `subsections[current]`。
      - **推论 A**：位于 `## [X.Y.Z]` 标题与第一个 `###` 子标题之间的散点 bullet（`current is None` 时被 `elif current is not None` 丢弃）**不计入**任何子节！所有要起门禁作用的 bullet 必须放在 `###` 子节下面。
      - **推论 B**：子节名是精确字符串 key。`### Added` 的 key 是 `"Added"`；`### Added (新增)` 的 key 是 `"Added (新增)"`——**不在** `REQUIRED_NONEMPTY_CATEGORIES` 的 4 个精确英文单词里，不计入！同理 `### added`（小写 a）也不等于 `"Added"`。同名 `###` 子标题重复出现时会合并文本（`setdefault` 不覆盖已有内容、后续行继续累加），虽然不报错但请保持整洁只写一次。
    - bullet 判定：对每个 `cat in ("Added", "Changed", "Removed", "Security")` 取 `subsections.get(cat, "")`，统计其中匹配 `re.match(r"^\s*[-*]\s+\S", ln)` 的行（`- ` 或 `* ` 列表项，允许行前任意空格缩进，连嵌套子 bullet 缩进形式也匹配）；只要 4 类中**任意一类**找到至少 1 个 bullet，就 `break` 通过；4 类全部都没有则进入 `for...else` 报错：
      `CHANGELOG [<name>] needs at least one non-empty bullet under one of ('Added', 'Changed', 'Removed', 'Security')`
    - **重点提醒**：
      - **只写 `### Fixed`（或只写 `### Fixed` + `### Deprecated`）的当前版本段一定会失败！**
      - 若某次发布客观上确实只有纯 bug 修复，正确处理思路见下方 3.5 节“纯修复版本如何过四类门禁”。
11. **链接块必须包含 `Unreleased` 和当前版本号的引用 label**：
    - 从 `tail_lines` 中所有匹配 `LINK_REF_RE` 的行提取 `group(1)` 组成 `link_labels` 集合：
      - `"Unreleased" not in link_labels` → 报 `CHANGELOG missing [Unreleased]: link reference in trailing link block`；
      - `expected_version not in link_labels` → 报 `CHANGELOG missing [<expected_version>]: link reference in trailing link block`。
    - **label 不带 `v`、大小写敏感**：label 必须是 `[2.1.0]: https://...`（`group(1)` 为 `"2.1.0"`）和 `[Unreleased]: https://...`——**不能写成 `[v2.1.0]: ...`**（那样 label 是 `"v2.1.0"`，匹配不到 `expected_version="2.1.0"`，照样报缺 `[2.1.0]` 链接定义）。URL 里可以使用 `v2.1.0`（如 `.../compare/v2.0.0...v2.1.0` 或 `.../releases/tag/v2.1.0`），因为 URL 部分只要求 `\S+` 非空白，格式自由（GitHub compare / release 链接均可）。
    - 链接块里**不要求**历史每个版本都有链接 label（例如上面若有多条历史版本段，只有 `Unreleased` 与当前版本两个 label 是必须的；不过项目惯例是给存在的每个版本段都配一行对应 label 链接，方便阅读，完全合规）。旧链接行可以保留，新链接行按版本从新到旧排在末尾链接区即可。

### 3.4 推荐的 `CHANGELOG.md` 完整模板与合规范例

**⚠️ 最重要的一条警告（关于代码块）**：

`check_changelog` 在找链接块起点时只跳过以三个反引号字符开头的分隔行、**不跳过围栏代码块内部的普通行**（`~~~` 波浪号围栏连分隔行都不跳过），而进入链接块 `tail_lines` 之后连三个反引号分隔行本身也不允许存在。因此：

> **永远不要把下面这类带 `## [..]`、`### ...` 或行首 `[label]: ` 的示例代码块粘贴进真实的 `CHANGELOG.md` 文件里（无论是放在正文还是放在 `CHANGELOG.md` 自己的代码块围栏中都同样会被解析/报错）！** 放在 `Unreleased` 里会让 `Unreleased` 非空失败；放在已发布段里会伪造/打乱标题结构；放在链接块附近会把链接块起点提前或触发链接块后内容报错。
>
> 下面只把范例展示在**本篇交付文档**的 Markdown 围栏代码块里供你阅读和复制。需要往 `CHANGELOG.md` 写提示性说明时，请用 HTML 注释 `<!-- 说明文字 -->` 放在 `## [Unreleased]` 段内（脚本会剥掉 HTML 注释，不影响空白判定）或放在第一条链接定义行之前的段落区域中。

以下范例假定 `pyproject.toml` 当前版本为 **`2.1.0`**。它演示了：空的 `Unreleased`（带 HTML 注释）、正式版 `2.1.0` 排在同核心预发布 `2.1.0-rc.1` **上方**、当前版本段包含 `Added`/`Changed`/`Security`/`Fixed`（其中 `Security` 使用 `* ` 星号 bullet 同样合法）、历史段 `2.0.0` **只有 `Fixed`** 也合法（四类非空要求只查当前版本段）、链接块在文件最末尾且 label 不带 `v`。本范例已通过用真实 `check_changelog(text, "2.1.0")` 函数验证返回空错误列表：

```markdown
# Changelog

All notable changes to Teacher Desk are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

<!-- Move curated entries into the new version section at release time; keep this section empty. -->

## [2.1.0] - 2026-12-29

### Added

- Added attendance export to Excel from the Attendance page for users with attendance export permission.
- Added optional CLI flag `--port` validation message that names the occupied port when startup fails.

### Changed

- Changed the default score export filename to include the class name and exam date.
- **Deployer action required:** if your Nginx configuration caches HTML aggressively, exclude index HTML responses from long-term caching so clients receive new frontend asset references after upgrading.

### Security

* Fixed an authorization check on notification updates so teachers can only modify notifications belonging to their own class.

### Fixed

- Fixed rounding differences when importing scores with three decimal places from spreadsheets.
- Fixed an empty-state error on the Dashboard when a class has no exams in the selected semester.

## [2.1.0-rc.1] - 2026-12-20

### Changed

- Changed score import preview to show row-level validation messages before committing.

## [2.0.0] - 2026-12-01

### Fixed

- Fixed legacy pagination offset when returning to the Students list from a detail view.

[Unreleased]: https://github.com/mel12ancholy/Teacher-Desk/compare/v2.1.0...HEAD
[2.1.0]: https://github.com/mel12ancholy/Teacher-Desk/compare/v2.0.0...v2.1.0
[2.1.0-rc.1]: https://github.com/mel12ancholy/Teacher-Desk/compare/v2.0.0...v2.1.0-rc.1
[2.0.0]: https://github.com/mel12ancholy/Teacher-Desk/releases/tag/v2.0.0
```

> 范例里的 URL 沿用了仓库当前 `CHANGELOG.md` 使用的 GitHub 地址 `https://github.com/mel12ancholy/Teacher-Desk`；脚本只检查 `LINK_REF_RE` 的 `\[label\]:\s+\S+` 形态（URL 只要是非空白字符串即可），不联网验证 URL 是否可访问。实际维护时以项目真实远端仓库地址为准即可。
>
> 链接块写法建议（对应 `release.yml` 末尾链接习惯）：
> - `[Unreleased]: https://github.com/<owner>/<repo>/compare/v<当前版本>...HEAD`——每次发新版后记得把 `v<当前版本>` 更新成刚发布的版本号（它指向最新正式 tag 到 `HEAD` 的比较，旧 URL 留着也能过门禁但点击后范围不对）；
> - `[<新版本>]: https://github.com/<owner>/<repo>/compare/v<上一版本>...v<新版本>`（compare 链接）或 `https://github.com/<owner>/<repo>/releases/tag/v<新版本>`（Release 页面链接，仓库当前 `2.0.0` 用的就是这种），两种脚本都接受；历史段的旧链接行不要删。

### 3.5 纯修复（只有 `Fixed`）版本如何过“四类非空”门禁

这是本仓库门禁与常规 Keep a Changelog 习惯最大的差异点，提前讲清以免发布补丁版时卡住：

- 源码硬编码了 `REQUIRED_NONEMPTY_CATEGORIES = ("Added", "Changed", "Removed", "Security")`，并要求**当前版本段**在这 4 个精确 `###` 子节中至少一个有 bullet。`tests/test_docs_and_versions.py` 的参数化测试 `"current version without any required category bullet"` 专门把 `VALID_CHANGELOG` 里这 4 类的 bullet 删空、断言 `check_changelog` 必须报错。
- 因此遇到纯 `Fixed` 的 PATCH 版本（如 `2.0.1` 只修 bug），请按事实和团队决策三选一，**不要靠往 `Added` 里编造不存在的新功能来糊弄门禁**：

  1. **优先如实归类真实变更（最常见可解）**：很多 bug 修复版本同时包含真实的 `Security` 修复（安全权限绕过、弱密钥、限流绕过、敏感信息泄露修复都归 `Security`，不是普通 UI 错位 bug）、真实的 `Changed`（部署者可见的默认行为、配置项默认值、启动校验、打包内容或运行时依赖安全升级——只要有用户/部署者可感知的变化，如实写一条 `Changed` 完全正当）。按事实归好类后自然满足至少一类非空。
  2. **确实只有纯 `Fixed`、无任何可归入其余四类的变化**：说明当前门禁规则本身比标准 Keep a Changelog 更严格，需要发版负责人知情决策——或者经评审把 `REQUIRED_NONEMPTY_CATEGORIES` 调整为包含 `"Fixed"`（同步修改 `tests/test_docs_and_versions.py` 中 `"current version without any required category bullet"` 用例的构造逻辑，使其验证调整后的真实规则，并在 PR 中说明理由）。这类门禁规则变更属于流程变更，应由团队明确批准，而不是发版者私下绕过 `--check`（也不允许为了发版绕过 `build_release.py` 的 `--check` 调用——`build_release.py` 硬编码会先跑 `--check`，绕不过去）。
  3. **不要把 `Fixed` 标题改成 `Changed` 后只写 `Fixed:` 文字前缀**：虽然 `### Changed` 下放 `- Fixed ...` 在正则层面能过（脚本只看 bullet 正则 `^\s*[-*]\s+\S` 不看动词是不是 `Changed`），但这违背了 Keep a Changelog 分类语义。正确做法要么按语义如实归 `Security`/`Changed`，要么按方案 2 透明调整门禁，保持分类标签名实相符。

---

## 4. 英文 CHANGELOG 条目撰写规范（用户与部署者视角）

### 4.1 核心原则：写给使用者与部署者，不写开发流水账

遵循 `bump-version` 技能 Step 5 与本项目 `2.0.0` 现有 `CHANGELOG.md` 的风格：

1. **从可观察行为与影响出发**：每条回答“用户现在能做什么 / 什么不再出错 / 什么行为变得不一样 / 部署者需要改什么”。不要罗列 commit hash 或 `feat: xxx` / `fix: xxx` 原始标题堆砌。
2. **点名用户接触的具体对象**：UI 页面或功能入口、CLI 参数（如 `--port`、`--data-dir`、`--init-only`）、环境变量或配置键（如 `SECRET_KEY`、`DATABASE_URL`、`SERVER_IP`）、API 端点或 URL 路径（如 `/parent/`）、文件格式或输出路径、升级/迁移步骤。
3. **省略纯内部实现细节**：私有函数/变量改名、纯文件或模块移动（在不影响用户/部署者路径的前提下）、内部 import 重构、测试代码调整、CI 工作流内部步骤整理、格式化与 linter 配置、对用户无感知的依赖小版本号变化。
4. **依赖升级只写用户能感知的影响**：只有当依赖升级带来安全修复、可感知性能改善或最低运行平台支持变化时才写进 CHANGELOG，并写明这个影响本身，而不是只丢一句 `Bumped fastapi to x.y.z`。
5. **语言与句式**：
   - 使用**英文**撰写所有条目正文（项目 `CHANGELOG.md` 条目统一英文；段落标题用 Keep a Changelog 英文标准词）。
   - 用清晰一致的动词开头句式（例如 `Added ...`、`Fixed ...`、`Changed ...`、`Removed ...`、`Rebuilt ...`、`Enforced ...`——注意脚本本身只校验 bullet 行首 `^\s*[-*]\s+\S`，不强制检查第一个单词，但全篇保持统一的人读风格更专业）。既可写 `- Added ...`，也可按技能习惯写 `- Added: ...`，本项目现有 `CHANGELOG.md` 采用 `- Added ...` / `- Rebuilt ...`（动词过去式开头、不加冒号），建议沿用该风格保持一致。
   - 每行以 `- ` 开头（或 `* `，全篇统一用 `- ` 更整洁），一条 bullet 说清一个主题；关键部署动作使用粗体标记开头：`**Deployer action required:** ...`。
   - 优先用平实的终端用户语言，避免只有后端/前端开发者才懂的内部黑话；技术名词在它是用户可见概念的准确名称时保留（如 `PostgreSQL`、`Docker`、`Nginx`、`JWT`）。
6. **6 个标准 Keep a Changelog 子节**：`Added`（新功能）、`Changed`（既有功能行为修改）、`Deprecated`（即将移除、给出移除时间线预警的功能）、`Removed`（本次已移除的功能）、`Fixed`（缺陷修复）、`Security`（安全相关修复/加固）。
   - **只保留有内容的子节**，空子节不写（但注意 3.5 节四类门禁约束）。
   - 子节顺序推荐沿用 `Added` → `Changed` → `Deprecated` → `Removed` → `Fixed` → `Security`（仓库当前 `2.0.0` 按 `Added`、`Changed`、`Removed`、`Security` 顺序排列，同样符合门禁）。
7. **只重写当前正在创建的新版本段，绝不碰已发布的历史段**：
   - 技能中强调三遍的 `NEVER REMOVE OLD CHANGELOG ENTRIES` 在这里同样适用：不删除、不改写措辞、不“顺手润色”历史版本的任何一行文字（bump-version 规则唯一允许动旧文字的前提是修正 clear error——明显事实笔误，且也要在提交说明里讲清楚；正常 bump 不要动）。
   - 链接块是唯一的例外：发新版时需要把 `[Unreleased]:` 的 compare URL 起点更新为新版本（如 `v2.1.0...HEAD`），并在链接块中**新增**一行当前版本的链接定义 `[<新版本>]: ...`；已有历史版本的链接行保持不动。

### 4.2 部署者行动项（`**Deployer action required:**`）7 项清单

凡变更触及部署/升级方式时，必须在当前版本段对应子节（通常 `Changed` 或 `Removed`）中以 `- **Deployer action required:** ...` 显式写出英文行动指引。针对 1.x → 2.0 这类大版本升级（或未来涉及类似项的版本），完整核对以下 **7 项**是否覆盖（不适用于当次变更的项不必硬写，但一旦属于破坏性变更则缺一不可）：

1. **构建/开发命令改为根 npm workspaces 命令**：所有 npm 命令在仓库根执行（`npm ci`、`npm run dev`、`npm run build` 或带 `--workspace=@teacher-desk/...` 参数），不再进入已移除的旧版两个独立前端子目录运行旧的 `cd` + 单独安装/构建命令。提醒不要进入 `apps/*` 或 `packages/*` 子目录单独生成 `package-lock.json`。
2. **生产静态目录位置变更**：源码构建产物现在位于 `apps/web/dist` 和 `apps/parent/dist`；若使用 wheel 单包部署，静态资源已内嵌在包内 `app/static/web` 和 `app/static/parent` 并由后端进程直接托管，Nginx 配置需相应指向新目录（`--no-ui` 纯 API + 外部静态托管形态则指向自己的 Nginx `root`/`alias`）。
3. **单端口模式下家长端 URL 变更**：单端口 wheel/源码托管时家长端统一访问 `http://<host>:<port>/parent/`（默认 `http://localhost:8001/parent/`），教师端在 `http://<host>:<port>/`；独立前端 `.tgz` 形态下两端各自在根路径 `/` 提供服务（见[打包产物与黑盒验收](./packages-and-acceptance.md) 1.1 节，两种形态 URL 不要混淆）。
4. **运行时最低版本要求**：Node.js `22`（最低 `>=20.19`）与 npm `10+` 用于开发与构建；Python `>=3.10`（wheel 单包运行只需要 Python 3.10+，不需要 Node）。
5. **数据库升级与备份（禁 `--reset-db`）**：表 schema 相对 V6/1.0.0 保持兼容、无需手工改表，但升级前**必须先备份生产数据库**，然后正常启动让内嵌 Alembic 自动执行迁移；**严禁**在升级流程或自动化脚本中使用 `--reset-db`（破坏性删库重建选项）。新装 `teacher-desk` 默认自动初始化种子与 `.env`；`--no-seed` 与 `--no-xlsx` 等参数行为可链接配置文档说明。
6. **API 兼容承诺说明**：向 API 集成方明确写出 `/api/*` 路径、HTTP 状态码与响应字段保持不变（既有 API 客户端无需改接口调用代码）；同时说明若是未来某版本发生了 API 不兼容变更，该项不再适用、必须逐条列出变更端点与迁移方案。
7. **隐私文件不进包 & 旧 `.env` 弱密钥升级必须改密**：
   - 明确 `.env`、本地 SQLite `*.db`（含测试库）、含学生隐私的成绩表 `七下期末.xlsx`、以及 `cpolar` 二进制程序绝不包含在任何 wheel、`.tgz` 或验收 zip 内（有 `.gitignore` 与 `tests/test_cli_and_packaging.py` 的 wheel `forbidden` 检查双重保障）。
   - **升级时 `.env` 处理**：2.0 有弱密钥守卫，若老部署者继续使用 1.0 的 `.env` 且 `SECRET_KEY` 是模板默认值（`your-super-secret-key-change-in-production` 等 5 个弱值之一）或过短，后端 import 时就会退出——升级前必须把 `.env` 中的 `SECRET_KEY` 改为强随机值（例如 `python -c "import secrets; print(secrets.token_hex(32))"` 生成），同时确认 `DATABASE_URL` 指向备份后的目标数据库；`.env` 改动需**重启后端进程**才生效（pydantic-settings 在进程启动 import 时读取一次）。

### 4.3 一个符合本仓库风格的英文条目示范（可直接仿写）

以下示范片段展示破坏性部署变更 + 安全修复 + 常规修复混排时的写法（放在本说明文档代码块内展示，勿粘进真实 CHANGELOG 当模板注释）：

```markdown
## [Unreleased]

## [3.0.0] - 2027-03-01

### Added

- Added optional `--host` and `--port` flags to the standalone `teacher-desk-web` server configuration examples for containerized deployments.

### Changed

- **Deployer action required:** the parent portal is now served at `http://<host>:<port>/parent/` in single-port wheel mode; update Nginx reverse-proxy locations and any bookmarks that pointed to the separate legacy parent-port URL.
- **Deployer action required:** build frontend assets from the repository root with `npm ci` and `npm run build`; production static directories are now `apps/web/dist` and `apps/parent/dist` (or `app/static/web` and `app/static/parent` inside the installed wheel).
- **Deployer action required:** back up your database before upgrading and let startup apply embedded Alembic migrations automatically; do not pass `--reset-db` against production databases. Database tables remain schema-compatible and `/api/*` paths, status codes, and response fields are unchanged.

### Removed

- Removed support for legacy standalone build scripts in the removed separate frontend directories; run root workspace scripts instead.

### Security

- Rejected weak default `SECRET_KEY` values at startup; deployments upgrading with an existing `.env` must set `SECRET_KEY` to a random value of at least 32 characters before starting the service. Release archives exclude `.env`, local `*.db` files, `七下期末.xlsx`, and tunnel binaries.

[Unreleased]: https://github.com/mel12ancholy/Teacher-Desk/compare/v3.0.0...HEAD
[3.0.0]: https://github.com/mel12ancholy/Teacher-Desk/releases/tag/v3.0.0
```

（上面片段自身带有空的 `## [Unreleased]` 段、当前版本段 `3.0.0` 与末尾 `[Unreleased]`、`[3.0.0]` 链接行，已通过真实 `check_changelog(text, "3.0.0")` 验证返回空错误列表；把它合入真实 `CHANGELOG.md` 时，保留在它下方的原有历史版本 section 不动，并把链接定义行合并到文件末尾统一的链接区、避免重复 `[Unreleased]:` label，同时确认 `pyproject.toml` 当前版本已为 `3.0.0`。）

---

## 5. `scripts/sync_or_check_version.py` 使用说明

### 5.1 CLI 参数表

脚本路径：`scripts/sync_or_check_version.py`（纯标准库脚本）。常用入口：根 `package.json` 的 `npm run check:versions` 等价于 `python scripts/sync_or_check_version.py --check`。

| 参数 | 类型 / 默认值 | 说明 |
| --- | --- | --- |
| `--check` | flag（`action="store_true"`），默认 `False` | 帮助文本写的是 `run checks (default)`。看 `main()` 源码可知它**无论传不传 `--check` 都无条件执行同一套 `check_versions` 检查**——脚本名虽叫 `sync_or_check_version.py`，但**没有任何“sync 写文件”模式**，它从不修改任何文件，`--check` 参数只是为了语义清晰与调用兼容 |
| `--tag TAG` | 字符串，默认 `None` | 指定期望校验的 release tag（例如 `v2.0.0`）。优先级高于环境变量检测；不传时若 `GITHUB_REF_TYPE == "tag"` 则自动取 `GITHUB_REF_NAME` 校验 |
| `--root PATH` | `pathlib.Path`（`type=Path`），默认 `Path(__file__).resolve().parents[1]` | 指定要检查的仓库/目录根路径（脚本会先 `args.root.resolve()`）。默认取脚本所在 `scripts/` 目录的上一级目录，因此**无论你当前 shell 在哪个目录下运行脚本，默认都是检查真正的仓库根**，而不是当前 cwd。常用于在单元测试里对 `tmp_path` 夹具目录做离线测试 |
| `-h` / `--help` | 自动提供 | 打印帮助并退出码 `0` |

完整命令示例：

```bash
# 检查当前仓库（默认根目录，不校验特定 tag）
python scripts/sync_or_check_version.py --check
npm run check:versions

# 检查当前仓库并额外校验 tag 名必须等于 v<pyproject版本>
python scripts/sync_or_check_version.py --check --tag v2.0.0

# 对指定目录（如打包解压目录或测试夹具目录）执行检查
python scripts/sync_or_check_version.py --check --root /path/to/checkout
```

### 5.2 运行依赖与零副作用保证

- **纯 Python 标准库**，但 TOML 解析器分版本：
  ```python
  try:
      import tomllib
  except ModuleNotFoundError:  # Python 3.10
      import tomli as tomllib
  ```
  - Python **3.11+** 自带 `tomllib`，开箱即用；
  - Python **3.10** 没有内置 `tomllib`，会 `import tomli`——`pyproject.toml` 的 `[dev]` extra 声明了 `tomli>=2; python_version < '3.11'`，所以按开发文档执行 `pip install -e ".[dev]"` 后自带 `tomli`；但如果你只 `pip install -r requirements.txt`（`requirements.txt` 里没有 `tomli`），在 Python 3.10 下运行本脚本或 `tools/build_release.py`（同样模式 import `tomllib`/`tomli`）会在启动时报 `ModuleNotFoundError: No module named 'tomli'`。解法：补装 `tomli>=2` 或安装 `.[dev]`。
- **连 `subprocess` 都不 import**：查看脚本 import 列表只有 `argparse`、`json`、`os`、`re`、`sys`、`pathlib.Path` 和 `tomllib`/`tomli`——不启动任何子进程，**因此绝对不可能执行任何 `git` 命令（包括 git 写命令），也不会写、改、删磁盘上任何文件**（全部文件操作仅为 `is_file()`/`is_dir()`/`glob()`/`read_text()`）。
- 与 `tools/build_release.py` 的关系：`build_release.py` 在清空 `release-dist/` 之前，通过 `[sys.executable, str(root / "scripts" / "sync_or_check_version.py"), "--check"]` 子进程调用它（cwd 设为仓库根），非零退出即中止整个打包流程。所以在本地直接先跑通 `--check` 再去打包，可以避免“打包前被清空 `release-dist/` 后才发现 CHANGELOG 写错”的挫败感（实际上 `build_release.py` 是先跑 `--check` 后清 `release-dist`，所以版本门禁失败时连旧的 `release-dist/` 都不会被删——这一点也顺便明确：**版本门禁失败发生在 `safe_clean_release_dir` 之前，不会破坏上次已有的 `release-dist/`**）。

### 5.3 错误收集、输出流与退出码

`main()` 逻辑极简清晰：

```python
errors = check_versions(args.root.resolve(), tag=args.tag)
if errors:
    for e in errors:
        print(f"ERROR: {e}", file=sys.stderr)
    print(f"Version/CHANGELOG check FAILED ({len(errors)} error(s))", file=sys.stderr)
    return 1
print("Version and CHANGELOG checks OK")
return 0
```

- **一次收集全部错误**：`check_versions` 内部不遇到第一个错误就退出，而是把所有版本 mismatch、lock 条目 mismatch、JSON 解析错误、`CHANGELOG.md` 结构错误、tag 不匹配错误全部 append 到 `errors` 列表返回。
  - 例外：`CHANGELOG.md` 文件不存在时只报一条 `CHANGELOG.md missing`（不跑 `check_changelog`）；`pyproject.toml` 版本非法时仍会继续比对其它 manifest 字段并继续跑 `check_changelog`（只要 `expected` 非空字符串；若 `pyproject.toml` 里 `version` 是 `None` 非字符串则 `expected` 设为 `""`，此时 `elif expected:` 为假会跳过 CHANGELOG 检查并报 `invalid pyproject version` 与各项 mismatch）。
- **失败输出到 stderr**：每条错误一行 `ERROR: <具体原因>`，最后一行汇总 `Version/CHANGELOG check FAILED (<N> error(s))`（N 是错误条数），进程退出码 **`1`**。
- **成功输出到 stdout**：仅一行 `Version and CHANGELOG checks OK`（stdout），退出码 **`0`**，stderr 为空。
- 在 CI 中看不到 stdout 成功行吗？能看到——但成功时后面还有别的 step，失败时直接看失败 step 日志里的 `ERROR:` 前缀行最快捷（不用只看最后汇总行）。本地 PowerShell 中 Python 向 stderr 打印大量文本若遇编码异常，环境已设 `PYTHONUTF8=1`（或本地手动 `$env:PYTHONUTF8='1'`）可确保 UTF-8 输出正常。
- **`--root` 指向空目录/不完整目录不会崩溃**：文件不存在均按 `None` 或 `missing` 记录错误并返回退出码 `1`（`tests/test_docs_and_versions.py` 中的 `test_cli_check_versions_supports_root_and_tag` 用 `tmp_path` 空目录调用 `--check --root <tmp>` 断言返回码为 `1` 且 stderr 含 `Version/CHANGELOG check FAILED`）。传了不存在的 `--root` 路径也会因所有文件缺失而干净地失败退出 `1`。

### 5.4 tag 检测优先级与环境变量规则

代码（`check_versions` 末尾）：

```python
effective_tag = tag
if effective_tag is None and os.environ.get("GITHUB_REF_TYPE") == "tag":
    effective_tag = os.environ.get("GITHUB_REF_NAME")
if effective_tag is not None and expected:
    if effective_tag != f"v{expected}":
        errors.append(f"tag {effective_tag!r} does not match expected tag 'v{expected}'")
```

行为要点：

1. **显式 `--tag` 最优先**：只要命令行传了 `--tag <值>`（字符串非 `None`），`effective_tag` 就是该值，**忽略**环境变量 `GITHUB_REF_TYPE`/`GITHUB_REF_NAME`（`tests` 或本地排错时可以用 `--tag` 覆盖环境污染）。因此本地手动验证时传 `--tag` 最确定，不受 shell 里残留环境变量干扰。
2. **未传 `--tag` 时的环境变量自动检测**：仅当 `os.environ.get("GITHUB_REF_TYPE") == "tag"`（精确等于小写 `tag`）时，取 `os.environ.get("GITHUB_REF_NAME")` 作为 `effective_tag`。
   - 在 GitHub Actions tag push 事件中 runner 自动注入 `GITHUB_REF_TYPE=tag`、`GITHUB_REF_NAME=<tag名>`（如 `v2.1.0`），所以 `ci.yml` / `build_release.py` 内部直接跑不带 `--tag` 的 `--check` 也会自动做 tag 一致性检查。
   - 在非 tag 事件（分支 `push` 到 `main`、PR、分支上的 `workflow_dispatch`）里，`GITHUB_REF_TYPE` 是 `"branch"`，自动 tag 检查被跳过——不会因为分支名叫 `v-something` 而误报。
   - 若 `GITHUB_REF_TYPE=tag` 但 `GITHUB_REF_NAME` 未设置（本地手工只设了一半环境变量），`effective_tag` 为 `None`，不会触发 tag 报错；若设置了错误的 `GITHUB_REF_NAME`（例如终端残留上次的 `v9.9.9`）则会报 `tag 'v9.9.9' does not match expected tag 'v<expected>'`——本地碰到这条报错先想到是不是 shell 里残留了 `GITHUB_REF_*` 环境变量。
3. **比较方式**：只做精确字符串比对 `effective_tag == f"v{expected}"`。脚本本身对 `--tag` 参数**不单独跑 bash 那个 `^v[0-9]+...` 正则**，但因为 `expected` 已经通过了 `SEMVER_RE`（纯数字三段可选 `-预发布`），要求 `tag == "v" + expected` 自动意味着 tag 必须形如 `v<SemVer>`（自然带 `v`、无 `+`）。Release workflow 额外加一层 bash 正则校验是为了给出更直观的 `Invalid release tag format` 早期错误信息。
4. **前置条件 `and expected`**：只有 `expected` 非空字符串时才做 tag 比对；`pyproject` 版本缺失时只报 `pyproject` 相关错误。

---

## 6. 发布前检查清单（全命令）

> **执行纪律**：以下命令默认都在**仓库根目录**执行。后端 pytest 必须在同一工作区内**串行单进程**运行（严禁同时开两个终端跑 pytest 抢 `tests/_test.db`）；跑 `build_release.py` 前先停掉本地 `npm run dev` 等开发服务器进程，避免它们读写 `apps/*/dist` 冲突。本地打包/验收产生的 `release-dist/`、`junit-*.xml`、`coverage*` 均被 `.gitignore` 忽略，不会进 git。

以下以发布版本 `X.Y.Z`（例如当前真实准备发的版本）为例；命令中涉及 `<X.Y.Z>` 占位的地方请替换为真实版本号。当前仓库仍为 `2.0.0` 时，把命令里的 `<新版本>` 直接换成 `2.0.0` 即可。

### 6.1 版本、lock 与 tag 预检（无外部副作用，最先跑）

```bash
# 1) 版本字段、lock 版本与 CHANGELOG 结构门禁（输出 Version and CHANGELOG checks OK）
npm run check:versions
# 等价于：python scripts/sync_or_check_version.py --check

# 2) 模拟即将打的 tag 名做精确匹配预检（例如目标是 2.1.0 则传 v2.1.0；当前版本 2.0.0 传 v2.0.0）
python scripts/sync_or_check_version.py --check --tag v<新版本>

# 3) 检查 package-lock.json 没有子目录第二份 lock、workspace link 结构完好（纯检查断言已在测试中，也可人工核对文件树）
# 确认 apps/web、apps/parent、packages/ui、packages/shared、packages/i18n 目录下都没有 package-lock.json
```

预期：两条 Python 命令都退出码 `0`，stdout 打印 `Version and CHANGELOG checks OK`。若第 2 步报 `tag ... does not match expected tag 'v...'`，说明你心里的目标版本号和 `pyproject.toml` 里的版本号还没统一（见第 7 节标准发布步骤先完成版本 bump）。

### 6.2 后端全量测试与覆盖率（单进程、独占测试库）

bash 与 PowerShell 通用命令（两平台完全一致）：

```bash
pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-fail-under=55 --cov-report=xml:coverage-backend.xml --cov-report=term-missing
```

核对要点：

- 退出码 `0`；末尾测试统计全部 `passed`（无 `failed` / `error`），覆盖率表 `TOTAL` 行不低于 **55%**（当前基线约 58.85%），无 `FAIL Required test coverage of 55% not reached`。
- 版本一致性测试（`test_packaging_manifest.py`、`test_cli_and_packaging.py`、`test_docs_and_versions.py`）已全部从 `pyproject.toml` 动态读取期望版本，只要（A）中的 8 个版本文件同步改好，就不会冒出 `assert ... == '2.0.0'` 失败。
- 不使用 `-n` 并发参数（仓库未装 pytest-xdist，保持单进程默认）。

### 6.3 前端类型、测试覆盖率、i18n 与文档门禁

```bash
# 在干净机器或 lock 有变动时先跑 npm ci（lock 已同步、node_modules 已是最新时也可跳过）
npm ci

# TypeScript 严格类型检查（tsc -p tsconfig.json --noEmit）
npm run typecheck

# Vitest 前端测试 + 覆盖率（shared/i18n lines/functions/statements 80、branches 75 阈值）
npm run test:coverage

# i18n 词条/ICU 参数/硬编码中文检查
npm run i18n:check
```

关于 **`i18n:pseudo` 伪语言检查**：

- `package.json` 提供 `"i18n:pseudo": "node scripts/build_pseudolocale.mjs"`（生成/更新 `en-XA` 伪语言资源）。
- 发布前若本次版本修改过 `en-US` 英文词条（或新增了带 `{placeholder}` 的 ICU 词条），先运行 `npm run i18n:pseudo` 确保 `en-XA` 与 `en-US` 同步（如新增了 locale key 先按 i18n 脚本要求跑 `npm run i18n:extract`），然后再跑一次 `npm run i18n:check` 确认通过：
  ```bash
  npm run i18n:pseudo
  npm run i18n:check
  ```
- 随后用 `git status --short` / `git diff` 检查 `en-XA` 伪语言文件是否有未预期的生成改动——若有且属于本次文案变更，把这些 locale 文件一并纳入提交（具体 locale 文件路径以 `git status --short` 输出为准）；若无改动则工作区干净。
- 若需人工查看伪语言 UI 渲染效果（非 CI 硬门禁，属于发布前体验抽查）：开发模式 `npm run dev` 本身支持 `?lang=en-XA` 选择（`detectInitialLocale` 对 `?lang=en-XA` 返回 `en-XA`；`DEV` 下 `buildIcuResources` 默认包含 `en-XA`）；生产构建若想包含 `en-XA` 资源需在**进程 shell 环境**设 `VITE_ENABLE_PSEUDO_LOCALE=true` 再构建（`VITE_ENABLE_PSEUDO_LOCALE` 读 `import.meta.env`，生产构建请用进程环境变量而非依赖 dotenv 加载细节，参见[开发环境指南](./development.md)的 Vite env 加载说明）。正式发版构建**不要**默认开启伪语言 locale 打包以外的多余改动——正式 Release CI 不设置 `VITE_ENABLE_PSEUDO_LOCALE`（保持默认资源集合）。

文档与版本门禁：

```bash
# 已包含 --check-backticks（相对链接 + 反引号仓库路径 + 21 个 feature README + docs/README.md 定位矩阵）
npm run check:docs
python scripts/check_doc_links.py --check-backticks

# 再次确认版本与 CHANGELOG 未被后续生成步骤改动
npm run check:versions
```

### 6.4 生产构建、打包与黑盒验收（首次可保留现场排错，终跑必须干净）

```bash
# 1) 验证 Vite 双前端正常构建（root base '/'）
npm run build

# 2) 构建三类交付产物（内部会先跑 --check 版本门禁、再安全清理 release-dist/、构建 wheel/tgz/zip、最后恢复 app/static 与 root base dist）
python tools/build_release.py

# 3) 内部黑盒验收（注意 zip 文件名里的版本号要用新版本号，不要照抄旧版本号！）
python tools/verify_package.py --zip release-dist/teacher-desk-<新版本>-acceptance.zip --report release-dist/acceptance-report.json
```

**Windows 本地额外验证绿色免安装便携包（Release `portable` job 同款）**（需要 Windows x64 + Python 3.11）：

```powershell
# build_portable.py 默认内部会先跑一次 build_release.py 并清空重建 release-dist/。
# 若前面刚跑过 verify_package.py，想同时保留两份报告且省一次打包，可直接跑 build_portable.py 后补跑 verify_package.py；
# 若本次跳过内部打包已确认 wheel 存在，也可加 --skip-wheel-build 复用 release-dist 下已有 wheel（不存在时脚本仍会自动构建）。
python tools/build_portable.py
python tools/verify_package.py --report release-dist/acceptance-report.json
python tools/verify_portable.py --report release-dist/portable-acceptance-report.json

# 验收通过标准：退出码均为 0；便携报告 success=true、summary 为 total/passed=6、failed=0
# 注意不要在 build_portable.py 之后再运行 build_release.py，否则便携 zip 会被 release-dist/ 清空删掉。
```

**首次本地验收失败时的排错跑法**（加 `--work-dir` 固定到一个专用空目录方便你进入现场，失败后脚本本来就保留整个 `work_dir` 并把日志复制到报告旁的 `acceptance-failure-logs/`）：

```bash
# bash 示例（路径自选，确保是专用空目录）
python tools/verify_package.py \
  --zip release-dist/teacher-desk-<新版本>-acceptance.zip \
  --work-dir /tmp/td-release-verify \
  --report release-dist/acceptance-report.json \
  --keep-work-dir
```

修复问题后（若失败原因是版本字段/CHANGELOG/测试夹具需改代码，重新走前面的门禁；若只是本地缓存或残留进程，清理残留后重跑）**去掉 `--keep-work-dir` 完整跑一次确认自动清理与最终通过**：

```bash
python tools/verify_package.py --zip release-dist/teacher-desk-<新版本>-acceptance.zip --report release-dist/acceptance-report.json
echo "verifier exit code: $?"   # 必须为 0
```

验收通过与清理确认标准：

1. `verify_package.py` 退出码为 **`0`**（报告 `success` 为 `true`，`summary` 为 `{"total": 7, "passed": 7, "failed": 0}`，`version` 等于 `<新版本>`）。
2. 因为 CI/标准跑法未指定 `--work-dir` 和 `--keep-work-dir`，自动分配在系统临时目录下的 `teacher-desk-verify-*` 已被整个删除（本地资源管理器或 `/tmp` 下不再残留该次新建的 `teacher-desk-verify-` 目录，或残留的早先排错目录已被你手动删除）。`release-dist/` 下**不会出现** `venv`、`runtime` 目录（那些在系统临时 `work_dir` 下，不在 `release-dist/` 里）。
3. 若在 PowerShell 里检查报告（纯本地读 JSON）：
   ```powershell
   $r = Get-Content release-dist/acceptance-report.json -Raw | ConvertFrom-Json
   $r.success; $r.version; $r.summary   # 期望 True、<新版本>、total=7 passed=7 failed=0
   ```
4. 手工复核顶层 `SHA256SUMS.txt` 5 个文件哈希全 OK（在 `release-dist` 下 `sha256sum -c SHA256SUMS.txt`，Windows PowerShell 用[打包产物与黑盒验收](./packages-and-acceptance.md) 5.3 节脚本）；确认报告 `git_sha` 的期望值（本地未提交时 `git_sha` 是基线 HEAD，提醒见 7.2 节）。

### 6.5 git diff、whitespace 与隐私边界检查（全部只读 git 命令）

以下都是**只读** git 命令，不会修改仓库状态：

```bash
# 1) whitespace / 冲突标记检查（有输出或退出码非零需处理；干净则无任何输出、退出码 0）
git diff --check

# 2) 变更文件总览：核对只包含本次版本 bump 预期的文件，无陌生文件混入
git status --short

# 3) 检查敏感文件与构建产物是否都被 git 忽略（显示以 !! 开头的行表示 ignored）
git status --short --ignored

# 4) CHANGELOG 历史完整性核查：确认没有历史已发布段被删除或改写
git diff CHANGELOG.md

# 5) 版本与依赖 diff 核查：确认 pyproject/lock/package.json 改动符合预期，没误升无关依赖
git diff pyproject.toml package.json package-lock.json app/__init__.py

# 6) 确认没有已暂存（staged）的不该入库文件（左列非空表示已 add 到暂存区）
git diff --cached --name-only
```

隐私红线清单（逐项确认 `git status --short` 中**没有**作为新增/修改待提交文件出现，在 `--ignored` 中应显示为 `!!` 忽略项）：

- `.env`（含真实 `SECRET_KEY`、数据库密码）——只能提交 `.env.example` 且模板里只能是弱占位模板值（不得放真实生产密钥）；
- 本地数据库文件：`*.db`、`*.sqlite*`（含 `tests/_test.db`、根目录本地库）；
- 学生隐私成绩表：`七下期末.xlsx`；
- cpolar 二进制目录：`tools/cpolar/` 下的可执行文件（不入库不分发）；
- 构建与验收产物：`release-dist/`、`app/static/`、`build/`、`*.egg-info/`、`node_modules/`、`coverage/`、`junit-*.xml`、`.coverage`；
- 临时排错目录（如果你本地建过 `.verify-work` 之类未被默认 `.gitignore` 覆盖的目录，确保没加入暂存区，发布前手动删掉它）。

最后对照第 1 节 `CHANGELOG.md` 版本号、tag 名与 manifest `version` 三者完全一致（`pyproject` 写 `X.Y.Z`，CHANGELOG 段标题与链接 label 写 `X.Y.Z`，git tag 写 `vX.Y.Z`）。

---

## 7. 标准发布步骤（落地 `bump-version` 技能）

### 7.1 与 `bump-version` 技能的对应关系与边界总览

团队提供了 `bump-version` 技能，其原始流程为 13 步：第 1–11 步是“读版本 → 读 git log → 分析变更 → 保护历史 → 写英文 CHANGELOG → 强制结构 → SemVer 定级 → 改 manifest 版本 → Helm Chart 版本 → 构建传播 lock/产物 → `git diff CHANGELOG.md` 核查”，第 12 步是 `git add` 并自动 `git commit`，第 13 步是自动打 annotated `git tag`（技能末尾另注明“Do not execute `git push`”）。

在 Teacher Desk 2.0 发布中，我们**执行其第 1–11 步的流程思想并按本仓库 Monorepo 事实落地**，同时：

- **技能 Step 9（Helm `Chart.yaml` 的 `version` 字段）不适用**：本仓库没有 Helm chart / `Chart.yaml`，显式跳过该子项（Step 8 扩展为同步本仓库全部 8 个版本声明文件 + lock，并核对 2.4 节已自动化的版本断言与生成器）。
- **显式跳过技能 Step 12 和 Step 13（自动 `git commit` 与自动 `git tag`），也不执行 `git push`**——只做版本文件修改、lock 同步、CHANGELOG 撰写、全量测试门禁与本地打包黑盒验证，把最终可审查的 diff、测试报告和构建验收结果交付给负责人。原因有四条（必须向团队说明，不是偷懒省略）：
  1. **任务授权边界**：用户/主任务只要求“参考/考虑 bump-version 技能完成版本与文档准备”，并未授权自动执行 git 提交或打标签；本仓库与团队协作约定均要求**未经明确指令不自动执行 git 写操作**（`git add`/`commit`/`tag`/`push` 都属于改变仓库状态的写操作）。
  2. **多代理/多任务并行工作区保护**：SDD 收尾阶段工作区常同时存在多个开发者或并行代理的未提交改动，自动 `git add` / `git commit` 极容易把他人尚未完成或不想提交的文件裹挟进一个版本提交里，污染提交历史且难以无损拆分。
  3. **保留完整审查证据**：版本号是否合规、CHANGELOG 是否有部署者行动项、测试与打包是否真通过，都要先以未提交 diff + 门禁输出 + 验收 JSON 报告的形式摆在负责人面前审查；一旦提前 commit/tag 会把未审内容固化成历史节点，审查发现问题后还要回滚提交/tag。
  4. **本地脏工作区打包的 `git_sha` 不代表发布 commit**：本地未提交版本 bump 时 `git rev-parse HEAD` 得到的是**基线旧 commit 的哈希**，而打包内容包含了未提交的新版本改动——若拿这个包直接发 Release，会出现 `manifest.json["git_sha"]` 与包内代码/版本对不上的情况（正式 Release 必须由负责人把变更合入 `main` 并在远端 tag 上触发 `Release` 工作流干净构建，使 `git_sha` 精确等于 tag commit）。因此本地步骤到“验证完毕、交付审查”为止最合理。

下面按技能 Step 1–11 编号逐步落地（Step 8–9 合并说明 Helm 跳过，保留原编号方便对照）。

### 7.2 落地第 1–11 步（只改文件、不执行任何 git 写操作）

#### Step 1 — 从 manifest 读取当前版本号

- 以 `pyproject.toml` 的 `[project].version` 为当前版本基准（当前仓库为 `2.0.0`），不要从 `package.json` 单独猜（若两者不同先按第 8 节修复版本不一致）。
- 只读查看现有 git tag 辅助确认“上一个已发布版本”（以下命令只读，不修改任何 git 状态）：

  ```bash
  # 只读列出远端/本地 v 开头 tag（按版本号降序前 10 个）
  git tag --list 'v*' --sort=-version:refname

  # 只读查看当前 HEAD 可达的最近一个 tag（如果本地有 tag 对象）
  git describe --tags --abbrev=0
  ```

- 若 `git describe` 报 `fatal: No names found`（浅克隆或未拉 tag），可用 `git fetch --tags`？——**注意 `git fetch` 会写 `.git` 引用**，在无 git 写授权的任务里不执行；改为只读运行 `git ls-remote --tags origin`（只查询远端服务器、不写本地 refs）查看远端已有 tag。当前本地 `pyproject` 为 `2.0.0` 且已有 `v2.0.0` tag 时，下一版本从 `2.0.0` 起算。

#### Step 2 — 获取上一版本 tag 以来的提交记录

使用技能给出的格式（只读 `git log`）：

```bash
# 将 v2.0.0 替换为 Step 1 确认的上一发布 tag
git log v2.0.0..HEAD --pretty=format:'%H%n%s%n%b%n----END----'
```

补充本仓库实操经验：

- SDD 收尾或 PR 评审期，很多改动还**未 commit**（在工作区）或刚合入但 PR squash 成了一条大 commit——所以除了 `git log` 的 `%s`/`%b`，还应阅读：
  - `git log v<上一版本>..HEAD --stat`（看每次提交改了哪些模块/页面）；
  - 未提交变更的 `git diff --stat` 与 `git diff`；
  - PR 描述、`CHANGELOG.md` 当前已有草稿、相关 `docs/features/<domain>/README.md` 的功能变更说明；
  - `docs/architecture/` 中的架构变更记录（如涉及新部署形态）。
- 把“上一 tag 之后用户能用到的新东西”与“已写入 CHANGELOG 草稿但还没整理成用户视角的句子”合在一起看，避免漏掉未写进 commit message 的破坏性部署变化。

#### Step 3 — 分析每条变更的上下文与重要性

对收集到的每条候选变更问三个问题：

1. **用户能感知吗**（界面入口、字段、按钮、导入导出文件、权限行为、URL、API 响应）？感知不到且无部署影响的内部重构直接排除出 CHANGELOG。
2. **部署者需要改配置/改 Nginx/升级运行环境/改启动脚本/备份数据库吗**？需要 → 必须写进 `Changed` 或 `Removed`，并加 `**Deployer action required:**` 明确写出具体操作步骤。
3. **它属于哪个 SemVer 级别**（向后兼容新增 = MINOR，纯修复 = PATCH，破坏部署/接口契约 = MAJOR）？把各条变更映射到 SemVer 级别，作为 Step 7 定级的证据。

#### Step 4 — 确认不删除、不改动任何旧 CHANGELOG 条目（历史完整性硬约束）

- 动手编辑前先确认当前 `CHANGELOG.md` 历史段清单：当前仓库已有 `## [2.0.0] - 2026-12-29`（含 Added/Changed/Removed/Security 子节）以及末尾两条链接定义 `[Unreleased]:`、`[2.0.0]:`。
- 铁律：**历史版本 section（`## [2.0.0] ...` 整段正文）一个字符都不删、不重写措辞、不移动合并、不删除任何一行**；允许动的只有：
  1. `## [Unreleased]` 与其下一个 `## [..]` 之间的区域（清空/整理待发布条目）；
  2. 紧接 `Unreleased` 之后**插入**新的当前版本 section（或按 3.4 节规则放在正确降序位置——发正式版时当前版本通常就是最新最高版本，插在 `Unreleased` 正下方即可；若是给历史 `2.1.0` 补发 late patch 而仓库已有更高 `2.2.0` 段，则按 `_semver_key` 插入到合适的降序位置，不能无脑插第一位）；
  3. 末尾链接块中：`[Unreleased]:` 那行的 compare URL 起点更新为新版本；**新增**一行当前版本链接 `[<新版本>]: ...`（旧版本链接行全部保留）。

#### Step 5 — 用英文撰写面向用户与部署者的新版本条目（Keep a Changelog）

- 严格按第 4 节撰写规范把 Step 3 筛选出的变更写成英文 bullet，放入当前版本的 `Added` / `Changed` / `Deprecated` / `Removed` / `Fixed` / `Security` 子节下（只写有内容的子节，并遵守第 3 节四类非空门禁）。
- 把 `Unreleased` 中原有的待发布条目**改写为用户/部署者视角后移入新版本段**——不要简单把 `fix: xxx` 原文搬下去；若 `Unreleased` 已经写好了合格的英文用户视角条目，整理合并去重即可，同样**绝不顺手改写 `2.0.0` 及更早段落的措辞**。
- 移完后让 `## [Unreleased]` 下面**只剩空行**（或一行 HTML 注释说明，不放 `###` 子标题、不放 bullet），以满足 `check_changelog` 的空段要求。
- 核对 `**Deployer action required:**` 是否覆盖第 4.2 节适用的行动项。

#### Step 6 — 强制对齐本仓库 CHANGELOG 结构门禁（CRITICAL）

对照第 3 节逐项自检（这条不过关，`build_release.py` 和 CI 都过不去，因此必须按本仓库规则覆盖技能通用示例中的冲突写法）：

1. 文件第一个 `## [...]` 是 `## [Unreleased]` 且 body 除空行/HTML 注释外为空；
2. 紧接着是新版本段 `## [<新版本>] - <YYYY-MM-DD 今天日期>`（日期如 `2026-12-29`，不要写时间戳、不要写 `[YANKED]` 后缀）；
3. 其后所有历史版本段按 `_semver_key` 严格递减排列（正式版 `X.Y.Z` 在同核心 `X.Y.Z-rc.*` 上面），历史段数量和标题一个不少；
4. 当前版本段的 `Added`/`Changed`/`Removed`/`Security` 至少一个有 `### 精确英文子节名` 下的 `- ` / `* ` 非空 bullet（ bullet 在第一个 `###` 之前的不算）；
5. 链接块位于整个文件最末尾：从第一条 `[label]: url` 开始直到 EOF，每一非空行都是 `[label]: url`；标签包含精确的 `[Unreleased]` 与 `[<新版本>]`（label 不带 `v`）；链接块后面**没有任何正文、注释、分隔线或代码围栏**；
6. `CHANGELOG.md` 内没有任何代码块包裹的 `## [` / `### ` / `[x]: ` 示例文本。

改完立即用真实脚本验证，不要相信肉眼估算：

```bash
python scripts/sync_or_check_version.py --check --tag v<新版本>
```

预期输出 `Version and CHANGELOG checks OK`（若此刻 Step 8 版本字段还没改完而先改 CHANGELOG，脚本会同时报一堆 `version mismatch` 但**不会**再报 `CHANGELOG` 相关 `ERROR:` 行——看到 `ERROR:` 里已无 `CHANGELOG` 字样即说明 CHANGELOG 结构已过关，接着完成 Step 8 即可让全部 mismatch 清零。或者调整执行顺序把 Step 8 与 Step 6 交叉验证也可以，最后统一跑通）。

#### Step 7 — 按 SemVer 规则确定新版本号

- 按 Step 3 汇总出的最高变更等级定级（只要含任意一条破坏性部署/接口契约变更就升 MAJOR，不能因为同时也有新功能就只升 MINOR）：
  - **MAJOR**：`2.0.0` → `3.0.0`（例如改变 `/parent/` 前缀、移除公开 CLI 参数、强制要求新的配置项、不兼容 `/api` 契约）；
  - **MINOR**：`2.0.0` → `2.1.0`（例如新增向后兼容的考勤导出功能、新增可选 API 过滤参数）；
  - **PATCH**：`2.0.0` → `2.0.1`（例如只修复导入成绩舍入 bug、修复角色校验漏洞且不改变合法调用契约）；
  - **预发布**：如 `2.1.0-rc.1`（必须放进 `CHANGELOG` 正确的降序位置，且注意 1.4 节 `release.yml` 不加 `--prerelease` 提醒；仓库 `tests` 中硬编码版本断言也要同步写 `2.1.0-rc.1` / `v2.1.0-rc.1`）。
- 严禁把 `v` 写进 manifest 版本（tag 才加 `v`），严禁 `+build`。

#### Step 8 — 更新全部 8 个 manifest 版本字段（严禁 `npm version`）+ 同步关联版本字面量

**（A）手动编辑以下 8 个文件的版本字段为 `<新版本>`**（例如 `"2.1.0"`，JSON 保持双引号与原有缩进格式）：

1. `pyproject.toml` → `[project]` 下 `version = "..."`（注意只改 `[project]` 的 `version`，不要误改 `[build-system]` 或依赖包版本约束里的数字！）
2. `app/__init__.py` → `__version__ = "..."`
3. `package.json`（根）→ 顶层 `"version": "..."`
4. `apps/web/package.json` → `"version": "..."`
5. `apps/parent/package.json` → `"version": "..."`
6. `packages/ui/package.json` → `"version": "..."`
7. `packages/shared/package.json` → `"version": "..."`
8. `packages/i18n/package.json` → `"version": "..."`

（若 `apps/` 或 `packages/` 下未来新增了其它含 `package.json` 的子目录，也一并改其 `version`。）

**为什么严禁使用 `npm version <版本>`（或 `npm version patch/minor/major`）**：

- **默认自动做 git 写操作**：npm 内置 `npm version` 的生命周期默认行为是在更新文件后自动执行 `git add` + `git commit`（默认提交信息就是版本号），并自动创建 git tag `v<版本>`！这会**绕过你的审查直接产生 commit 和 tag**，若工作区有他人已 `git add` 的暂存内容还可能把别人的改动一起卷进提交（或在脏工作区直接失败留下改了一半的 `package.json`）。这直接违反本项目“不自动 git 写、保护并行工作区”的原则。
- **它一次只改一个包**：`npm version` 只更新当前目录的 `package.json`（在根目录跑只改根 `package.json`，根 lock 的相关字段可能联动），不会替你改 `pyproject.toml`、`app/__init__.py` 和其它 5 个 workspace 的 `package.json`——跑完立刻 `check:versions` 报出 7+ 条 `version mismatch`。
- 即便加 `npm version --no-git-tag-version` 关了自动 commit/tag，依然只改单包、还需要手工补齐其余文件，没有任何优势。所以在**本仓库统一手工修改 8 个文件的版本字段**，简单、确定、零 git 副作用。

**（B）同步 `package-lock.json`**（在仓库根执行）：

```bash
npm install --package-lock-only
```

跑完用 `git diff package-lock.json` 确认 diff 只涉及 `version` 字段（顶层 `version`、`packages[""].version`、5 个 workspace `packages` 条目 `version`），无无关第三方依赖版本漂移。

**（C）确认无需手工改测试/CI 版本字面量（已动态化）并运行版本门禁**：

按 2.4 节说明，`ci.yml`/`release.yml` 的验收 zip 自动定位、`test_workflows.py`、`test_packaging_manifest.py`（5 处跨文件断言 + SemVer 格式断言）、`test_cli_and_packaging.py`（4 处）、`test_docs_and_versions.py` 的真实版本 tag 断言，以及 `tools/build_release.py` 的 `build_acceptance_readme(version)` 都已自动读取或接收 `pyproject.toml` 版本，bump 时**不需要手工修改**。切勿为了“清零 2.0.0”去盲改 `test_packaging_tools.py` 和 `VALID_CHANGELOG` 中自包含的合成夹具。改完上述（A）（B）后运行：

```bash
python scripts/sync_or_check_version.py --check --tag v<新版本>
```

退出码为 0 即说明版本与 CHANGELOG/tag 一致性通过；随后按 Step 10 跑全量 pytest 做最终确认。

#### Step 9 — Helm Chart 版本检查（本仓库不适用，显式跳过）

本仓库不包含 Helm chart，没有 `Chart.yaml`（既没有 chart `version` 也没有 `appVersion` 需要维护），因此技能通用流程中的 Helm 两项 bump 在本项目**直接跳过**，不为此新建任何 Helm 文件。

#### Step 10 — 构建以传播版本到 lockfile 与构建产物

对应技能“Build the project to propagate the updated version into lockfiles and build artifacts”：

- lockfile 中的版本字段已在 Step 8(B) 通过 `npm install --package-lock-only` 同步；如需确认 `node_modules` 与更新后的 lock 完全兼容可在干净环境跑 `npm ci`（纯版本号变化不影响依赖树，已有 `node_modules` 可继续用）。
- 运行生产构建与发布打包，让新版本号真正写入编译产物、wheel METADATA、tgz `package.json`、zip 文件名与 `manifest.json`：

  ```bash
  npm run build
  python tools/build_release.py
  ```

- 构建完成后立即快速验证新产物版本确实是新版本（只读命令，可用 Python 标准库解开 wheel 读 METADATA 而不安装）：

  ```bash
  # 将 <新版本> 替换为刚 bump 的版本号（PowerShell 下用 python -c 单行或这里提供的脚本块均可）
  python -B - <<'EOF'
  import json, zipfile
  from pathlib import Path

  expected = __import__("tomllib").loads(Path("pyproject.toml").read_text(encoding="utf-8"))["project"]["version"] if hasattr(__import__("tomllib"), "loads") else None
  # Python 3.10 无内置 tomllib 时用简单正则读版本：
  if not expected:
      import re
      m = re.search(r'(?m)^version\s*=\s*"([^"]+)"', Path("pyproject.toml").read_text(encoding="utf-8"))
      expected = m.group(1)
  wheels = sorted(Path("release-dist").glob("*.whl"))
  assert len(wheels) == 1, wheels
  assert f"teacher_desk-{expected}-" in wheels[0].name, wheels[0].name
  with zipfile.ZipFile(wheels[0]) as zf:
      meta_name = next(n for n in zf.namelist() if n.endswith(".dist-info/METADATA"))
      meta = zf.read(meta_name).decode("utf-8").splitlines()
      assert f"Version: {expected}" in meta, meta[:10]
  manifest = json.loads(Path("release-dist/manifest.json").read_text(encoding="utf-8"))
  assert manifest["version"] == expected, manifest["version"]
  print(f"Artifact versions verified OK: {expected}, git_sha={manifest['git_sha']}, build_time_utc={manifest['build_time_utc']}")
  EOF
  ```

  注意上面 heredoc `python -B - <<'EOF'` 是 bash 语法（Linux/macOS/Git Bash 可用）；PowerShell 用户改用一行 `python -c` 或直接在 PowerShell 里用 `Expand-Archive` 查看 zip（PowerShell 用 `tar -tf` 也可查看 tgz——Windows 10+ 自带 `tar.exe`）。更简单通用的跨平台一行检查：

  ```bash
  # 查看 release-dist 下生成的文件名是否全部是新版本号（bash 与 PowerShell 均可用 python 打印）
  python -B -c "import json, pathlib; m=json.loads(pathlib.Path('release-dist/manifest.json').read_text(encoding='utf-8')); print('manifest version:', m['version']); print('files in release-dist:', [p.name for p in pathlib.Path('release-dist').iterdir() if p.is_file()])"
  ```

- **重要提醒（本地未提交时的 `git_sha`）**：上面的输出里 `manifest['git_sha']` 是运行 `git rev-parse HEAD` 的结果——在版本 bump 改动**尚未 commit** 时，它是 bump **之前**那个基线 commit 的哈希，并不代表这个 zip/wheel 是从那个旧 commit 干净构建出来的（它还包含了你工作区未提交的改动）。因此本地构建产物用于**验证打包链路、黑盒验收与人工检查**，**正式对外发布必须走负责人合入 `main` 后打 tag 触发的 `Release` CI 干净构建**（或在 tag commit 干净 checkout 中构建），使 `git_sha` 与 tag 指向的 commit 严格一致。

#### Step 11 — 核查 CHANGELOG diff、全量门禁与黑盒验收，交付审查（不 commit）

1. 先跑技能指定的 CHANGELOG 历史核查（只读）：

   ```bash
   git diff CHANGELOG.md
   ```

   逐行检查 diff 中的 `-`（删除行）：
   - 历史版本 section（如 `## [2.0.0] ...` 整段及其 bullet）**一行都不应该出现在被删除的 `-` 行里**（除了整体移动到正确位置时 git 可能显示为删除+新增的情况——但发布当前新版本正常插入是不移动旧段的，正常 `git diff` 应只在 `Unreleased` 区域下方和链接块处出现 `+` 新增行，外加 `[Unreleased]:` 链接 URL 那一行的正常 `v旧...HEAD` → `v新...HEAD` 修改）；
   - 若发现任何历史 bullet 或旧版本段被删，立即从 git 原始版本恢复该段文字（只读查看原文件可用 `git show HEAD:CHANGELOG.md`，再用编辑工具把丢失的历史行补回原位置，**不要用 `git checkout -- CHANGELOG.md` 覆盖整个文件**——那会连你刚写的新版本段一起冲掉！）。
2. 然后完整执行第 6 节“发布前检查清单”的全部命令并确认全绿：
   - `pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-fail-under=55 --cov-report=xml:coverage-backend.xml --cov-report=term-missing`（单进程）；
   - `npm run typecheck`、`npm run test:coverage`、`npm run build`；
   - `npm run i18n:check`（及按 6.3 节需要时的 `i18n:pseudo` + 复查）；
   - `npm run check:versions` 与 `python scripts/sync_or_check_version.py --check --tag v<新版本>`；
   - `npm run check:docs`（或 `python scripts/check_doc_links.py --check-backticks`）；
   - `python tools/build_release.py` + `python tools/verify_package.py --zip release-dist/teacher-desk-<新版本>-acceptance.zip --report release-dist/acceptance-report.json`（首次可用 `--keep-work-dir` 排错，终跑一次不带 `--keep-work-dir` 确认清理与退出码 `0`）；
   - `git diff --check` 与 `git status --short`（必要时 `git status --short --ignored`）隐私与 diff 核查。
3. 完成以上后**停下来汇报交付**（向负责人/用户报告：新版本号与 SemVer 理由、修改的文件清单、CHANGELOG 摘要、各门禁命令及退出码/结果、本地验收报告路径与 `git_sha` 说明、尚未执行任何 git 写操作的声明）。**不要执行第 12–13 步的自动 `git commit` / `git tag`，也不要执行 `git push`**。

---

## 8. 负责人手动提交、打 tag、推送与回滚（仅在明确授权后执行）

当负责人审查完第 7 节的全部产物与门禁证据，并**明确要求进行提交、打 tag、推送发布**时，才由有权限的人按以下步骤执行（或在获得同样明确授权的会话中按指令逐条执行）。

### 8.1 提交前最后核对与精确 `git add`（严禁 `git add .`）

1. 先确认当前工作区状态与改动文件列表：

   ```bash
   git status --short
   git diff --name-only
   ```

2. **精确列出本次发布涉及的文件逐个 `git add`**，**严禁** `git add .`、`git add -A` 或 `git commit -a`（防止把 `.env`、临时调试脚本、他人未审查的代码、排错残留一起提交）。按本次实际改动的文件选择下面这组（未改动的文件不要 add）：

   bash：

   ```bash
   git add pyproject.toml app/__init__.py package.json package-lock.json CHANGELOG.md README.md \
     apps/web/package.json apps/parent/package.json \
     packages/ui/package.json packages/shared/package.json packages/i18n/package.json \
     .github/workflows/release.yml \
     tests/test_workflows.py tests/test_packaging_tools.py \
     tools/build_portable.py tools/verify_portable.py \
     docs/README.md docs/delivery/ci-cd.md docs/delivery/versioning-and-releases.md \
     docs/delivery/packages-and-acceptance.md docs/delivery/development.md docs/delivery/configuration-and-deployment.md

   # 如果本次发布还包含别的已审查功能代码或文档文件，在这里逐个单独追加路径：
   # git add <具体文件路径1> <具体文件路径2>

   git diff --cached --stat
   git status --short
   ```

   PowerShell（可用数组或逐行 `git add <具体文件>`，效果相同）：

   ```powershell
   $releaseFiles = @(
       'pyproject.toml', 'app/__init__.py', 'package.json', 'package-lock.json', 'CHANGELOG.md', 'README.md',
       'apps/web/package.json', 'apps/parent/package.json',
       'packages/ui/package.json', 'packages/shared/package.json', 'packages/i18n/package.json',
       'README.md', '.github/workflows/release.yml',
       'tests/test_workflows.py', 'tests/test_packaging_tools.py',
       'tools/build_portable.py', 'tools/verify_portable.py',
       'docs/README.md', 'docs/delivery/ci-cd.md', 'docs/delivery/versioning-and-releases.md',
       'docs/delivery/packages-and-acceptance.md', 'docs/delivery/development.md', 'docs/delivery/configuration-and-deployment.md'
   )
   # 用 git diff --name-only 核对哪些文件确实有改动后，只把有改动的路径传给 git add
   git add -- $releaseFiles
   git diff --cached --stat
   ```

   > 如果第 7 步执行者严格只改了版本文件和文档，而 workflow/测试/`tools` 的版本字面量是由另一人在不同分支同步的，则以 `git diff --name-only` 实际输出为准增删上面的列表——原则是**每一个传给 `git add` 的参数都是明确写出来的具体文件路径**（`git add -- <路径...>` 加 `--` 分隔符还能防止以 `-` 开头的怪异文件名被当成选项）。

### 8.2 提交（英文 commit message）与分支保护下的 PR 合入流程

#### 场景 A：仓库 `main` 启用了分支保护（推荐且最常见的正式流程）

因为 `ci.yml` 只在 push 到 `main`、PR 与手动 dispatch 触发，走发布分支 PR 流程可以让 GitHub 在合并前自动跑一遍完整 CI（含 `package` 打包黑盒验收），合并后 `main` 上再跑一次 `push` CI，最后在 `main` 合并提交上打 tag 触发 Release——三层保障。

1. 新建发布分支并提交（注意 `git switch -c` 是 git 分支写操作，须确认已获授权）：

   bash（使用 heredoc 传多行英文 commit message，格式规范）：

   ```bash
   git switch -c release/v<新版本>
   git commit -F - <<'EOF'
   Release v<新版本>

   Bump monorepo package versions and Python package version to <新版本>.
   Update CHANGELOG.md with curated user- and deployer-facing release notes.
   Synchronize lockfile version fields and versioned CI/test/package README references.
   EOF
   ```

   Windows PowerShell（PowerShell 不支持 `<<'EOF'`，用单引号 here-string 通过管道传给 `git commit -F -`，注意结束标记 `'@` 必须顶格在列 0）：

   ```powershell
   git switch -c release/v<新版本>
   @'
   Release v<新版本>

   Bump monorepo package versions and Python package version to <新版本>.
   Update CHANGELOG.md with curated user- and deployer-facing release notes.
   Synchronize lockfile version fields and versioned CI/test/package README references.
   '@ | git commit -F -
   ```

   （避免 here-string 内容每行带前导空格：上面示例为了阅读排版缩进了正文，直接粘贴时请去掉每行行首空格让提交正文顶格书写；或用多行 `git commit -m "Release v<新版本>" -m "Bump versions ..."` 多个 `-m` 参数最不容易出错——`-m` 多个段落会自动用空行分隔，bash 和 PowerShell 都支持。）

2. 推送发布分支到远端并创建 PR（外部可见写操作，需发布者明确授权后执行）：

   ```bash
   git push -u origin release/v<新版本>
   gh pr create --base main --head release/v<新版本> --title "Release v<新版本>" --body "Release <新版本>. All local gates and black-box acceptance passed; see CHANGELOG.md for details."
   ```

3. 在 GitHub 网页审查 PR diff 并等 CI（`CI` workflow 的 `backend` 3.10/3.11、`frontend`、`package`）全绿后合并（Merge / Squash merge 按仓库惯例；`gh pr merge` 需写权限授权）。**不要在 PR 分支原始 commit 上直接打 tag 推 tag**——若合并方式采用 squash 或 rebase，`main` 上生成的 commit SHA 与 PR 分支上的 commit SHA 不同，tag 会落在主干历史之外的游离提交上，影响 `git log <上一tag>..v<新版本>` 追溯与 `git_sha` 对应主干 commit 的直觉核对。
4. 合并完成后切回本地 `main`、快进更新到远端最新合并提交、核对 CI 状态并在这个合并 commit 上打 tag：

   ```bash
   git switch main
   git pull --ff-only origin main

   # 只读确认当前 HEAD 就是远端 main 最新提交（两者输出一致）以及 CI 运行状态
   git rev-parse HEAD
   git rev-parse origin/main
   gh run list --branch main --workflow CI --limit 3

   # 在 main 的合并提交上创建 annotated tag（tag 名必须与 pyproject 版本完全一致：v<新版本>）
   git tag -a v<新版本> -m "Release v<新版本>"

   # 只读核验 tag 指向的 commit 与 pyproject 版本匹配（本地再跑一次 --tag 校验）
   git rev-parse "v<新版本>^{commit}"
   python scripts/sync_or_check_version.py --check --tag "v<新版本>"

   # 推送 tag 到远端，触发 Release 工作流（push tags ['v*']）
   git push origin "v<新版本>"
   ```

   **annotated tag 与 lightweight tag 说明**：
   - `git tag -a vX.Y.Z -m "..."` 创建的是 **annotated tag（附注标签）**——它是一个独立 tag 对象，记录 tagger、创建时间和说明信息，`git tag -a ... -m ...` 是技能 Step 13 与 GitHub Release 推荐的标准形式。
   - `git tag vX.Y.Z`（不带 `-a`/`-m`）创建的是 **lightweight tag（轻量标签）**——只是 commit 的别名指针。
   - 对本仓库 `release.yml` 而言两者**都能正常触发**（`push: tags: ['v*']` 按 tag ref 名匹配，`actions/checkout` 对两种 tag ref 都 checkout 到对应 commit，`sync_or_check_version.py` 只比对版本字符串）。推荐统一用 **annotated tag**，避免 `git rev-parse <tag>` 在 annotated tag 上返回 tag 对象哈希造成的混淆（见下节 `^{commit}` 说明）。

#### 场景 B：仓库允许直接推送 `main`（无分支保护）

若负责人确认允许直接在 `main` 提交（且确认 `git status --short` 无无关改动混入），在 `main` 上执行 `git add <具体文件...>` + `git commit`（同 8.2 的 commit 命令）→ `git pull --ff-only`（若有他人新提交先快进同步再确认）→ 在 `main` 的该 commit 上 `git tag -a v<新版本> -m "Release v<新版本>"` → 分别 `git push origin main` 与 `git push origin v<新版本>`。仍然**严禁** `git push --force` 到 `main`。

### 8.3 推送后查看 Release 流水线与核对构建 `git_sha`

推送 tag 后，`Release` 工作流自动运行（只读监控命令不会修改仓库）：

```bash
# 查看最新几次 Release 运行
gh run list --workflow release.yml --limit 5

# 观察某次 run 直到完成（退出码随 run 成败：成功 0，失败非零；按 Ctrl+C 只退出本地 watch 不影响远端运行）
gh run watch <run-id>
```

全部成功后（`build`（Linux）、`portable`（Windows）与 `publish` 三个 job 均 `success`），GitHub Releases 页面 `v<新版本>` 下应**恰好有 3 个公开附件**（平铺、无外层 zip）：

1. `teacher-desk-<新版本>-win-x64-portable.zip`：Windows 绿色免安装包（普通用户唯一需要下载的安装包）；
2. `SHA256SUMS.txt`：**公共清单**，只覆盖上面便携 zip 与 `acceptance-report.json` **2 个文件**（不是本地 `release-dist/SHA256SUMS.txt` 那份 5 项内部清单）；
3. `acceptance-report.json`：Linux `build` job 对内部 wheel/npm 包跑 `verify_package.py` 的 7 步验收报告（`success: true`、`summary` 为 `total: 7, passed: 7, failed: 0`）。

**普通下载者校验（30 秒完成）**：

- 把同一批下载的便携 zip、`SHA256SUMS.txt`、`acceptance-report.json` 放到同一目录，在 Git Bash / Linux 运行 `sha256sum -c SHA256SUMS.txt`，应输出 **2 行 `OK`**；只下载了便携 zip 的 Windows 用户可用 `Get-FileHash -Algorithm SHA256 .\teacher-desk-<新版本>-win-x64-portable.zip` 对照 `SHA256SUMS.txt` 中以该文件名结尾的那一行。
- 打开 `acceptance-report.json` 确认 `success` 为 `true`、`summary.failed` 为 `0`、顶层 `version`（若有该字段，以实际报告字段为准）与预期版本一致（内部 `manifest.json` 不在公开附件中，见下方说明）。

**发布者/审计如何核对产物确实是从这个 tag 构建的（`git_sha` 核对）**：

`manifest.json` 自 `2.0.1` 起**不再作为公开 Release 附件**（它记录的是内部 wheel/tgz/验收 zip 清单），但仍完整保存在本次 Release run 的内部交接 artifact `release-assets` 中（便携 zip 内部 wheel 的版本与元数据也可用 `verify_portable.py` 或解压 `runtime/Lib/site-packages/teacher_desk-<版本>.dist-info/METADATA` 核对版本号）：

1. 在该 Release run 的 GitHub Actions 页面底部 **Artifacts** 区域下载 `release-assets`（或在 `gh run download <run-id> -n release-assets`），解压后里面根目录就有 `manifest.json`（同时还有内部 `SHA256SUMS.txt`，在其中执行 `sha256sum -c` 可核对内部 5 项文件）。
2. 用 `python -B -c` 读取 `manifest.json` 的 `version` 和 `git_sha`。
3. 本地只读获取该 tag 对应的 **commit SHA**：
   - **重要细节**：如果 tag 是 annotated tag，`git rev-parse v2.1.0` 返回的是 **tag 对象自身的 SHA**，而 `manifest.json` 里的 `git_sha` 来自 `git rev-parse HEAD`（是 **commit 的 SHA**），两者字符串不相等！要解引用到 tag 指向的 commit，必须写 **`git rev-parse "v2.1.0^{commit}"`**（PowerShell/bash 都建议加双引号包住防止 shell 特殊字符解释）。
   - 例如在 `release-assets` 解压目录执行（bash）：

     ```bash
     python -B -c "import json; m=json.load(open('manifest.json',encoding='utf-8')); print('manifest version:', m['version'], 'manifest git_sha:', m['git_sha'])" && \
     echo "tag commit SHA: $(git rev-parse "v<新版本>^{commit}")"
     ```

     确认 `manifest version` 等于 tag 去掉 `v` 的字符串，且 `manifest git_sha` 等于上面打印的 `tag commit SHA`。
4. `Release` CI 的三个 job 在 `actions/checkout` 中均显式指定 `ref` 为同一个目标 tag，拉取的是带 `.git` 的仓库，`git rev-parse HEAD` 正常会返回这 40 位 commit SHA（只有非 git 环境构建才会出现 `"unknown"`）。注意 `portable` job 在 Windows runner 上独立运行了 `build_release.py`，它内部打出的 `manifest.json` 并未上传（便携 zip 里也不带 `manifest.json`），这不影响 `build` job `release-assets` 中 `manifest.json` 对该 tag commit 的溯源核对。若 `git_sha` 不一致，说明产物不是该 tag 的构建或曾被人手动替换——不要对外分发，立即排查。

### 8.4 回滚与撤回建议（严格区分“未推送本地操作”与“已公开历史”）

原则：**任何已推送到共享远端或已产生公开 Release 的 commit / tag 都视为不可随意改写的历史**。代理脚本和自动化流程绝不自动执行删远端 tag、force push 或删 Release 等破坏性操作；以下手动操作仅供负责人在充分确认后执行。

| 当前状态 | 允许的回滚/修正方式 | 具体操作与注意事项 |
| --- | --- | --- |
| **本地已打 tag，尚未 `git push` 到远端** | 删除本地 tag 重打（安全） | `git tag -d v<版本>`：只删除本地 tag 引用，**不动任何 commit、不碰工作区文件**；改好内容重新 commit 后再 `git tag -a v<版本> -m "Release v<版本>"` |
| **本地刚产生 1 个（或数个）commit，尚未 `git push`，无他人基于它开发** | 撤回 commit 保留代码改动（谨慎） | 先 `git log -n 3 --stat` 确认要撤的是哪个提交、里面只有本次发布的文件。撤回最近 1 个提交但**保留所有文件修改**用 `git reset --soft HEAD~1`（改动回到暂存区）或 `git reset --mixed HEAD~1`（改动回到工作区、不保留暂存状态）。<br>**绝对禁止随手 `git reset --hard`**——`--hard` 会直接丢弃工作区未提交的修改，容易毁掉自己或他人尚未保存的成果。<br>若 commit 已经 push 到共享分支，**不要 reset 后 force push**，改用 `git revert <commit>` 生成反向提交 |
| **已推送到 `main` 的 commit 有问题，但还没打 tag / 没发版** | 在 `main` 前向修复 | 优先新开修复 PR（改版本文件或修复 bug 后再次 bump）合入；紧急回退已合入改动用 `git revert <commit>` 产生 revert 提交并通过 PR 合入 `main`，不要 force push 改 `main` 历史 |
| **已推送 tag 到远端、甚至已触发 Release 或已被人下载** | **遵守 tag 不可变原则：优先发布新的 PATCH 版本，不删旧 tag 重打** | **不要**执行 `git push --delete origin v<版本>` 删远端 tag 再本地改完重推同名 tag！原因：<br>• 旧 tag 可能已被 CI checkout 过或已被他人 clone/fetch 到本地，重打同名 tag 指向新 commit 后，不同人机器上的 `v<版本>` 指向不同代码（分裂）；<br>• 若已有 GitHub Release，`manifest.json["git_sha"]`、Release Notes 生成区间、外部记录的 SHA-256 与 zip 哈希都会与新 tag commit 对不上；<br>• `publish` 是幂等 `--clobber` 覆盖附件但不会删旧 Release 的 notes，新旧代码混在一个 tag 名下无法追溯。<br>**正确做法**：把修复作为新版本提交合入 `main`（例如原 `2.1.0` 有问题 → 修复后发 **`2.1.1`** PATCH 版本），在 `CHANGELOG.md` 新版本段 `Security`/`Fixed`/`Changed` 中写明修复内容并提示用户升级到 `2.1.1`。 |
| **旧版本确认存在严重安全漏洞、隐私泄露或打包损坏，需要“撤回”标记** | 标注撤回（YANKED）与告警；泄露密钥必须轮换 | 1. 在新版（如 `2.1.1`）CHANGELOG 顶部说明建议所有用户停止使用旧版并升级；<br>2. 在 GitHub 网页编辑旧版 Release 的标题或说明顶部加上醒目的 **`YANKED` / 撤回原因 / 建议升级版本**（`gh release edit` 或网页编辑，保留原附件哈希以便取证时校验）；在 `CHANGELOG.md` 旧版本段内正文写 `**YANKED:** ...`（**不要**把 `[YANKED]` 加到 `##` 标题行，原因见 3.3 第 7 条——而且修改已发布历史段文字属于例外情况，需团队评审决定，更推荐只在 GitHub Release 页面标注不动 `CHANGELOG.md` 历史文字）；<br>3. 若泄露的是密钥/凭据（如误把真实 `.env` 或私钥打进包——本项目流程已通过白名单与测试防此类事故，这里是通用安全预案）：**删除 GitHub Release 或删 tag 并不能收回已被下载的秘密，必须立即轮换/吊销对应密钥与令牌**，再由管理员在 GitHub 网页处理删除 Release（删除 Release 对象不会自动删除远端 git tag，删 tag 亦需单独的高风险管理员操作）。这些操作绝不由脚本或自动代理执行 |

---

## 9. tag 重跑与幂等补传资产

发布过程中最常见的一类运维需求是：`Release` 工作流某一步失败了，或者 Release 已经存在但想重新构建/补传资产。GitHub 提供三种重跑入口，它们在 **是否重新构建、字节是否一致、`run_id` 是否变化、artifact 是否撞名**上差异很大（结合[CI/CD 流水线](./ci-cd.md) 8.7 节阅读）。

### 9.1 三种重跑方式对照

| 重跑方式 | 如何触发 | `run_id` 与 `run_attempt` | 执行哪些 job、用什么代码 | 产物字节与哈希是否和上次一致 | 适用场景与注意点 |
| --- | --- | --- | --- | --- | --- |
| **Re-run failed jobs**（重跑失败任务） | 失败 run 页面右上角 `Re-run jobs` → `Re-run failed jobs`；或 `gh run rerun <run-id> --failed` | **复用原 `run_id`**，`run_attempt` 加 1 | 只重跑上次失败的 job（以及因 `needs` 被跳过而未跑的下游 job），已成功的 job 不重跑。在 Release 中若 `build` 与 `portable` 均已成功、仅 `publish` 失败，**只重跑 `publish`** | **若只重跑 `publish`：3 个公开附件字节与上次 100% 一致**——它直接下载上次 `build` 上传的 `release-assets` 与上次 `portable` 上传的 `release-portable`（平台存储的原始字节不变），不重新执行打包 | **修复 `publish` 阶段临时故障的首选**（如首次发布时 `gh release` 网络超时、403 权限修好后的重跑）。产物完全不变，`manifest.json` 的 `git_sha`、`build_time_utc` 都是原批次的；`--clobber` 幂等覆盖同名附件。<br>**风险**：若失败 job 在上次 attempt 已经通过 `always()`/`failure()` 成功上传过同名 artifact（如 `release-failure-logs`，或 CI 的 `acceptance-report`），重跑该 job 到同名上传步骤时可能撞 `upload-artifact@v4` 的 **`409 Conflict`（同名 artifact 已存在，默认 `overwrite: false`）**——见 9.2 详解 |
| **Re-run all jobs**（重跑全部任务） | 同一页面 `Re-run all jobs`；或 `gh run rerun <run-id>` | **仍复用原 `run_id`**，`run_attempt` 加 1 | `build`、`portable` 和 `publish` 全部从头重跑，代码仍 checkout **原触发 ref / tag**（tag push 就是原 tag commit，不会自动改用 `main` 最新代码） | **不保证一致，zip 几乎必然变化**——`build_release.py` 每次都会重新跑 `git rev-parse HEAD` 和新的 `dt.datetime.now(...)` 生成新 `build_time_utc` 写进 `manifest.json` 打进 zip，且重新写 staging 文件产生新的 mtime 影响 `.tgz`/zip 字节。所以重跑 `build` 生成的是**新的一批哈希** | 当 `build` 失败且属于环境性抖动（如 runner 上 pip 下载超时、npm registry 短暂抽风）而代码/tag 无需改动时可用。<br>**风险**：与 Re-run failed jobs 相同——若上次 attempt 已存在同名 artifact（`release-assets` 或 `release-failure-logs`），在同一 `run_id` 下重新上传同名 artifact 可能报 `409 Conflict`（详见 9.2） |
| **手动 `workflow_dispatch` 指定 tag**（全新运行） | GitHub Actions 网页 `Release` → `Run workflow`（选 `main` 分支作为 workflow 来源，输入框 `tag` 填如 `v2.1.0`）；或命令行 `gh workflow run release.yml --ref main -f tag=v2.1.0` | **全新的 `run_id`**（`run_attempt` 从 1 开始） | 使用 `--ref`（如 `main`）上的 workflow YAML 定义，但 `build`、`portable`、`publish` 三个 job 的 `actions/checkout` `ref` 均解析为 `inputs.tag` → **全部 checkout `v2.1.0` tag 上的代码**（读该 tag 内的 `pyproject.toml` 等文件，不受 `main` 后续升到 `2.2.0` 的影响） | 是一次**全新的完整构建**（Linux 重新跑 pytest/前端门禁/wheel 打包与黑盒验收，Windows 重新构建并黑盒验收便携 zip），生成当前时刻的新批次哈希 | **需要重建某个已存在 tag 的 Release 附件、或旧 run 因同名 artifact 撞 409 无法原地重跑时的最佳方案**——全新 `run_id` 完全不会撞旧 run 的 artifact 名；输入的 `tag` **必须是远端已存在的 tag**（否则 checkout 第一步失败）；tag 内 `pyproject` 版本必须匹配该 tag（`--tag` 校验会保证） |

补充命令行示例（`gh workflow run` 是**触发远端 workflow 运行的外部写操作**，需发布者明确授权后手动执行；其余 `gh run list/watch/view` 均为只读查看）：

```bash
# 触发 Release workflow（workflow 定义取自 main，代码 checkout 远端 tag v2.1.0）
gh workflow run release.yml --ref main -f tag=v2.1.0

# 只读查看刚触发的运行与进度
gh run list --workflow release.yml --limit 3
gh run watch <新 run-id>

# 只读查看某次 run 详情或失败日志
gh run view <run-id> --log-failed
```

### 9.2 同一 `run_id` 重跑时的 409 artifact 冲突与为什么它反而保护线上 Release

理解下面这条因果链，遇到 `409 Conflict` 时就不会慌，也不会误以为“Release 被污染了一半”：

1. `upload-artifact@v4` 在未指定 `overwrite`（本仓库 YAML 未写 `overwrite` → 默认 `false`）时，要求**同一个 workflow run（同一 `run_id`）内 artifact 名称唯一**。
2. GitHub 的“Re-run failed jobs”和“Re-run all jobs”都不是创建新 run，而是**在同一个 `run_id` 下递增 `run_attempt` 重新执行部分/全部 job**。上一次 attempt 中失败 job 通过 `if: always()`（CI 的 `acceptance-report`）或 `if: failure()`（Release 的 `release-failure-logs`）**已经上传成功的同名 artifact 不会因为 job 失败而自动删除**，它仍挂在这个 `run_id` 名下。
3. 于是原地重跑再次执行到同名 `upload-artifact@v4` 步骤时，就可能收到 `409 Conflict`（`an artifact with this name already exists on the workflow run`），使该**上传步骤**失败。
4. **为什么这不会污染 GitHub Release 上的正式附件**：
   - `release-assets` 与 `release-portable` 两个交接 artifact 分别在 `build` 与 `portable` **全部前置步骤成功**（隐式 `success()`）后才上传，且都设了 `if-no-files-found: error`；
   - 如果本次重跑 `build` 或 `portable` 在上传交接 artifact 之前任何一步失败（测试、覆盖率、打包、黑盒验收），或者在上传失败日志 artifact（如 `release-failure-logs`、`portable-failure-logs`）时撞了 409 导致 job 以失败收场——**`publish` job 因为 `needs: [build, portable]` 不会运行**，线上 Release 不会被本次半成品改动；
   - 而如果 `release-assets` 同名上传本身撞了 409 失败（比如上一次 attempt 在 `release-assets` 上传成功后、紧接着的某步失败导致 job 失败——当前 YAML 里 `release-assets` 上传就是成功路径的最后第二步、后面只有失败时才跑的 `if: failure()` 步骤，正常一旦 `release-assets` 传成功 `build` 就成功了）——极端人为改动流程下，上传失败同样使 `build` 失败并阻断 `publish`。
   - 唯一在原地重跑时**最顺畅、零 409 风险**的组合是：**`build` 与 `portable` 上次均已成功（两个交接 artifact 已就绪且不会重跑），只有 `publish` 失败**——此时只重跑失败的 `publish` 不涉及任何 `upload-artifact` 调用（`publish` 只 `download-artifact`），直接走到白名单清理与 `gh release upload --clobber` 幂等收敛，干净利落。
5. 若原地重跑 `build` 真遇到同名 artifact `409 Conflict`：
   - 最省事的办法：改用 **`workflow_dispatch` 全新触发**（`gh workflow run release.yml --ref main -f tag=v<新版本>`）——全新 `run_id` 不会与任何旧 artifact 重名；
   - 或者由有仓库写权限的负责人到旧 run 页面的 **Artifacts** 区域手动删除该 run 下残留的同名旧 artifact（如旧的 `release-failure-logs` 或 `portable-failure-logs`），然后再 Re-run failed jobs。

### 9.3 构建时间戳、跨平台独立构建与重跑后的下载校验准则

- **内部 `manifest.json` 的 `build_time_utc`**（格式 `YYYY-MM-DDTHH:MM:SSZ`）是每次 `build_release.py` 执行打包时写入的 UTC 当前时间：
  - 即便源码 commit（`git_sha`）相同，`build_time_utc` 不同也会使 `manifest.json` 字节改变 → 内部 `manifest.json` 与内部 `SHA256SUMS.txt` 哈希改变，内部验收 zip 字节与哈希随之改变。便携 zip 同样包含构建时刻的 `runtime/Lib/site-packages` 元数据与压缩时间戳，重跑构建后 zip 字节哈希也会变化。
  - **`build`（Linux）与 `portable`（Windows）在各自独立 runner 上分别执行了打包**：它们各自跑 `build_release.py` 的时刻不同，产物字节与 SHA-256 天然不同。所以**不要拿两个 job 之间或两次不同构建批次之间的 zip/wheel SHA-256 互比来判断“源码是否一致”**——判断源码来源看同一 tag 的 checkout commit SHA（以及内部 `release-assets` 中 `manifest.json` 的 `git_sha`）；判断公开下载文件是否完整未损坏，只看**同一次 `publish` 上传的**公共 `SHA256SUMS.txt`。
- **给下载者/部署者的明确指引**：
  1. 始终在同一个已完成的 GitHub Release 页面下载同一批的 **3 个公开附件**（普通用户日常运行只需要便携 zip 1 个；做完整性/验收审计时再同时下载公共 `SHA256SUMS.txt` 和 `acceptance-report.json`）；
  2. 若要完整跑清单校验，把这 3 个文件放到同一个空目录，运行 `sha256sum -c SHA256SUMS.txt`（Windows PowerShell 可用 5.4 节同款 `Get-FileHash` 脚本，见[软件包与验收](./packages-and-acceptance.md) 5.4 节），必须 **2 项全部 `OK`**（公共 `SHA256SUMS.txt` 只覆盖便携 zip 和 `acceptance-report.json`，**不会再出现 5 项或包含 `.whl`/`manifest.json` 的清单**）；
  3. 若只需核对便携 zip（例如只下载了 zip），用 `certutil -hashfile teacher-desk-<版本>-win-x64-portable.zip SHA256` 或 `Get-FileHash` 计算 SHA-256，与公共 `SHA256SUMS.txt` 中对应行的哈希比对一致即可；
  4. 如果在 `publish` 正在执行 `delete-asset` 与 `--clobber` 上传的窗口内下载了附件，可能混到替换前和替换后的文件或遇到附件暂缺——表现为校验 mismatch 或少文件。此时不用怀疑包被篡改，**等 Release run 显示 `build`、`portable`、`publish` 全部成功后重新一次性下载再校验**即可。
- **幂等补传/重跑时 GitHub Release 的 notes、标题与附件清理行为回顾**（详细见[CI/CD 流水线](./ci-cd.md) 4.4 节）：
  - 已存在同名 Release：`publish` 跳过 `gh release create`，**保留原标题、原 notes（包括你手工在网页改过的内容）**，然后执行 `delete-asset` 清理非白名单附件，再执行 `gh release upload "$TAG" ./* --clobber`；
  - Release 不存在：执行 `gh release create "$TAG" --title "Teacher Desk $TAG" --notes-file "$NOTES_FILE"` 创建（写入面向普通用户的中文说明，**不是 `--generate-notes`**），随后清理（新建时无旧附件）并上传 3 个公开附件。create 与 upload 分开意味着若 create 成功但后续步骤中途失败，下一次重跑 `publish` 会检测到 Release 已存在而**跳过 create、保留已写入的 notes**，直接收敛附件——天然幂等可恢复。若你希望已存在的 Release 也换成仓库最新生成的中文说明，需手动执行 `gh release edit "$TAG" --notes-file <本地生成的release-notes.md>` 或在网页编辑（会覆盖当前线上说明，操作前先确认）。

---

## 10. 常见版本与发布错误对照表（18 个场景）

下表覆盖 bump 版本、CHANGELOG 门禁、tag 校验、工具误用、产物缓存与重跑发布中全部高频错误场景。报错原文片段可直接作为 Ctrl+F 检索关键词对照定位。

| # | 场景 / 典型报错原文 | 根因 | 修复方法（不动 git 写操作的修复在前） |
| --- | --- | --- | --- |
| 1 | `version mismatch: apps/web/package.json='2.0.0' != pyproject version '2.1.0'` 或 `version mismatch: app/__init__.py __version__=...` | 版本 bump 只改了部分文件（例如只改了 `pyproject.toml` 或根 `package.json`），其余 7 个版本声明文件没同步 | 按第 2.1 节表格把全部 **8 个文件**（`pyproject.toml`、`app/__init__.py`、根 `package.json` + 5 个 workspace `package.json`）的 `version` 改为同一个值；若未来在 `apps/`、`packages/` 新增了含 `package.json` 的子目录也一并改。改完跑 `npm run check:versions` 确认 0 error |
| 2 | `version mismatch: package-lock.json=...` / `package-lock.json packages[""].version=...` / `package-lock entry apps/web version ... != ...`；或 pytest 报 `AssertionError: package-lock.json exists in workspace dir`（`assert not (... / "package-lock.json").exists()`） | 改了 `package.json` 版本但没更新 `package-lock.json`；或者错误地在 `apps/web` 等子目录单独执行了 `npm install` 生成了第二份子 lock | 删除误在子目录生成的 `package-lock.json`（确认只删子目录里那份多余的、**不要删根目录的 `package-lock.json`**），在**仓库根**执行 `npm install --package-lock-only` 同步根 lock；跑 `git diff package-lock.json` 确认只改了版本字段（无关依赖大漂移时切 Node 22/npm 10 重做） |
| 3 | `invalid pyproject version: 'v2.1.0'` 或 `invalid pyproject version: '2.1.0+build.1'` | 把 git tag 的 `v` 前缀写进了 `pyproject.toml` 版本，或使用了 SemVer `+build` 构建元数据（`SEMVER_RE` 不含 `v` 和 `+`） | `pyproject.toml` 的 `version` 改为纯 SemVer（如 `"2.1.0"`，去 `v`、去 `+build`）；`app/__init__.py` 与各 `package.json` 同样不带 `v`。git tag 名再单独用 `v2.1.0`（`sync` 自动拼 `f"v{expected}"` 比对） |
| 4 | `CHANGELOG [Unreleased] section must be empty` 或 `first CHANGELOG section must be [Unreleased], got [2.1.0]` | ① 发版时把条目写进或留在了 `Unreleased` 下没移走；② 在 `Unreleased` 下留了空的 `### Added` / `### Fixed` 子标题（哪怕下面一条 bullet 也没有，`### Added` 字符串也让非注释内容非空）；③ 删掉了 `Unreleased` 标题或第一个 `## [...]` 直接写了版本段 | 把 `Unreleased` 下所有有效条目移入新版本 section 后，删除 `Unreleased` 下的所有 bullet 与所有 `###` 子标题，只保留空行（或纯 HTML 注释 `<!-- ... -->`）；把文件第一个 `##` 标题恢复为精确的 `## [Unreleased]`（大小写与拼写完全一致） |
| 5 | `CHANGELOG [2.1.0] needs at least one non-empty bullet under one of ('Added', 'Changed', 'Removed', 'Security')` | 当前版本段（`pyproject` 对应版本段）不满足四类非空规则：① 只有 `### Fixed` 或 `### Deprecated`；② 子节名写成了 `### Added (新增)`、`### added`、`### 新增` 等不等于精确字符串 `Added` 的名字；③ bullet 直接写在 `## [2.1.0]` 下面、第一个 `###` 标题之前（脚本忽略 `current is None` 时的行）；④ 子节下只有说明文字没有 `- `/`* ` 列表行 | 检查该段 `###` 标题精确等于 `Added`、`Changed`、`Removed`、`Security` 之一（大小写一致、无后缀括号说明，括号补充信息放 bullet 正文里）；确保至少一个这四类子节下有一行以 `- ` 或 `* ` 开头的非空 bullet；若客观上只有纯修复，按 **3.5 节**如实归 `Security`/`Changed` 或经评审调整门禁规则与测试，不编造新功能 |
| 6 | `CHANGELOG version order not strictly descending: [2.0.0] before [2.1.0]` 或 `[2.1.0-rc.1] before [2.1.0]` 或 `[2.0.0] before [2.0.0]` | 版本段不是严格降序：把旧版本写在了新版本上面；把正式版 `2.1.0` 放到了 `2.1.0-rc.1` 下面（按 `_semver_key` 正式版 > 同核心预发布）；预发布号顺序写反（如 `rc.1` 写在 `rc.2` 上面）；或同一版本号重复写了两段 | 保持 `## [Unreleased]` 第一段不动，调整其下方所有版本段使 `_semver_key` 从上到下严格递减（正式版在同核心 rc/beta/alpha 上方，`rc.2` 在 `rc.1` 上方）。若有重复的两段同版本号，**把它们的条目合并到同一个 `## [X.Y.Z] - 日期` 段里**（若其中一段是已发布历史内容则保留历史正文不删字句，仅合并重复插入的新段），不要靠删历史内容来消重 |
| 7 | `CHANGELOG content after link reference block at line N: ...`（内容显示为 `## [1.0.0]...`、正文句子、`<!-- ... -->`、`---` 或三反引号围栏行） | 文件第一条链接定义行 `[label]: url` 之后出现了不允许的内容：把旧版本 section 追加到了链接块后面；链接块下面写了结束语或 HTML 注释；链接块中间插了 `---` 或代码围栏 | 打开 `CHANGELOG.md` 跳到报错给出的 1-based **行号 N** 查看该行：把该非链接内容**移动到第一条链接定义行之前的正确位置**（若是版本段，移到对应降序位置并保持历史文字不变；若是注释说明，移到 `Unreleased` 内或链接块前的说明区）。确保从第一条链接行到文件末尾每一非空行都符合 `[label]: url` |
| 8 | 报错看似“明明链接块在最后，怎么还报 line N 之后有内容”——例如 `line 25: ## [1.0.0]`，而第 20 行附近有一个示例代码块里有 `[foo]: bar` | **`first_link_idx` 被提前误触发**：脚本找第一条链接行时只跳过三反引号围栏分隔行本身，**不跳过围栏代码块里面的行**——只要某段正文（或代码块内部）有一行形如 `[xxx]: 非空白`，即使它在代码块里或本来只是普通文字带方括号加冒号，也会被当作“链接块从这里开始”，导致后面所有真正的版本 section 全部被当成“链接块之后的非法内容”报错！另外 `~~~` 围栏连分隔行都不跳过 | 查看报错 `line N` 往前找最近的一条 `[...]: ...` 形式行（`first_link_idx` 那一行），确认它是不是你无意中写进正文或代码示例的伪链接定义。把真正的版本段落保留在其上方正确位置；把那条意外行改成普通行内链接写法 `[文字]` 紧跟 `(url)`（没有 `]:` 就不匹配 `LINK_REF_RE`）或从 `CHANGELOG.md` 中移除示例代码块（示例只放在文档站/指南文档里） |
| 9 | `CHANGELOG missing section for current version [2.1.0]`；`CHANGELOG missing [Unreleased]: link reference...`；`CHANGELOG missing [2.1.0]: link reference...` | ① 忘了给当前版本建 `## [2.1.0]` 段（只写在 `Unreleased` 里或版本号写成了别的）；② 末尾链接区漏了 `[Unreleased]:` 或当前版本链接行；③ 链接 label 误加了 `v`（写成了 `[v2.1.0]: ...`，`group(1)` 是 `"v2.1.0"`，而脚本找的是 `"2.1.0"`）或写成了小写 `[unreleased]:`；④ 当前版本标题写成了 `## [v2.1.0]`（label 变 `v2.1.0`） | 在链接块上方正确降序位置补 `## [2.1.0] - YYYY-MM-DD` 段（方括号内**不带 `v`**）；在末尾链接块中补 `[Unreleased]: https://github.com/<owner>/<repo>/compare/v2.1.0...HEAD` 和 `[2.1.0]: https://github.com/<owner>/<repo>/compare/v2.0.0...v2.1.0`（label 方括号内版本号**不带 `v`**，URL 里带 `v`；`Unreleased` 大写 U） |
| 10 | `released section [2.1.0] must have YYYY-MM-DD date`；`invalid semver section heading [...]`；或历史段标题含 `[YANKED]` 后莫名报 `missing section` / 排序错 | ① 标题漏写 ` - 日期` 或写成 `## [2.1.0] - 2026/12/29`（斜杠）、`2026-12-9`（月日未补零到两位，`^\d{4}-\d{2}-\d{2}$` 要求严格 2 位）或 `2026-12-29 发布`（日期后多空格+文字使 `HEADING_RE` 不匹配或 `date_str` 非法）；② 标题行尾加了 `[YANKED]`（整行不匹配 `HEADING_RE`，被当成上一段正文，该版本段“消失”）；③ 版本段名含 `+build` 或 `v` 前缀 | 标题统一写成严格的 `## [<版本号>] - YYYY-MM-DD`（`##` 后 1 个空格，`[` 紧跟版本，`]` 后 ` - `，ISO 补零日期如 `2026-12-09`，行尾只有空白不能再有文字）；`[YANKED]` 标记移到段内正文或 GitHub Release 页面；版本 label 写不带 `v` 的合规 SemVer（无 `+`） |
| 11 | `tag 'v9.9.9' does not match expected tag 'v2.0.0'` 或 `tag '2.0.0' does not match expected tag 'v2.0.0'` | ① 推送/输入的 git tag 名与 `pyproject.toml` 版本不一致（如版本已是 `2.1.0` 却打了 `v2.0.0` 或 `2.1.0`）；② 手动 dispatch `tag` 输入与 tag 内 `pyproject` 版本不符；③ 本地 shell 残留 `GITHUB_REF_TYPE=tag` 和旧的 `GITHUB_REF_NAME`（未传 `--tag` 时自动读环境变量） | 确认 `pyproject` 版本 `<X.Y.Z>` 与预期 tag 为 `v<X.Y.Z>`（必须完全相等，不能多 `-rc` 少 `-rc`）。若 tag 还没推远端：在本地负责人审查后删除错名本地 tag 并在正确 commit 重打（仅限本地未推 tag）。若只是本地环境变量污染：bash 执行 `unset GITHUB_REF_TYPE GITHUB_REF_NAME` 或用子 shell `( export ...; python ... )`，PowerShell 执行 `Remove-Item Env:GITHUB_REF_TYPE, Env:GITHUB_REF_NAME -ErrorAction SilentlyContinue`，或直接显式传 `--tag v<正确版本>` 覆盖环境变量 |
| 12 | Release workflow 日志 `Invalid release tag format: v...` 退出码 1；或推了 `2.1.0` tag 后 Actions 里根本没有出现 Release run | ① Release `Validate tag format` 步的 bash 正则 `^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$` 拒绝：tag 带 `+build`、缺 `v`、少 patch 段（`v2.1`）、后缀含非法字符或空格；② 推的 tag 是 `2.1.0`（不以 `v` 开头）——触发器 `push.tags: ['v*']` 在 workflow 启动前就把它过滤掉了，连 job 都不会创建 | 正式与预发布 tag 统一用 `v` + SemVer（如 `v2.1.0` 或 `v2.1.0-rc.1`），**构建号用 `manifest.json` 的 `build_time_utc`/`git_sha` 区分，不用 `+build`**。若已把不符合规则的 tag 推到远端但未发 Release（或 Release 失败）：不要删了重推同名 tag 了事——先在本地确认该 tag 是否已有 Release/被引用；未公开且无引用时由负责人决定删远端错误 tag 并推正确的新 tag（这是高风险远端 git 写操作，必须明确授权后手动做）；稳妥做法始终是推一个合规的新版本 tag |
| 13 | 开发者误执行了 `npm version 2.1.0`（或 `npm version patch`）后，发现 `git log -1` 多了一个 `2.1.0` commit、`git tag` 多了一个 `v2.1.0` tag，且其它 7 个版本文件还没改 | `npm version` 默认生命周期自动执行 `git add` + `git commit` + `git tag v...`，且只更新当前目录的 `package.json`（可能连同根 lock 部分字段），破坏了不自动 git 写原则和全仓版本一致性 | **千万别 push！立即按下面顺序检查并本地撤回（仅在该 commit/tag 尚未推送到远端时安全操作）**：<br>1. `git show --stat HEAD` 只读检查这个自动 commit 包含哪些文件——若它裹挟了别人已暂存的无关文件，先找负责人确认怎么拆分；若只是 `package.json`（和 lock 的 version 字段）：<br>2. `git tag -d v2.1.0` 删除本地误打的 tag（不碰 commit）；<br>3. `git reset --soft HEAD~1`（保留版本号改动在暂存区）或 `git reset --mixed HEAD~1`（改动退回工作区未暂存，方便接下来手工统一编辑）撤回这个本地 commit——**不要用 `git reset --hard`**（会丢掉刚改的版本号改动以及工作区其它未提交内容的风险）；<br>4. 按 Step 8 手工补齐全部 8 个版本文件与 lock 及 `CHANGELOG.md` 新版本段（测试与 CI 的版本断言已动态跟随 `pyproject.toml`，无需手改），跑通 `npm run check:versions` 后再交负责人统一提交。<br>如果已经 push 到远端共享分支：**不要 reset / force push**，直接新提交修正其余版本字段并说明情况 |
| 14 | 打包后 wheel 的 `METADATA` 版本、`manifest.json["version"]`、`/openapi.json` 的 `info.version` 或 `teacher-desk --version` 仍是旧版本；或 wheel 里前端 `index.html` 是旧的 | ① 运行中的 uvicorn/Python 进程还在内存里持有旧 `__version__`——`run.py --reload` 只监视 `.py` 文件，只改 `pyproject.toml` 不会触发重载（`app/__init__.py` 是 `.py` 会触发重载，但生产非 reload 模式必须手动重启）；② setuptools 旧的 `build/` 或 `*.egg-info` 目录缓存残留——`build_release.py` 构建前会清空 `build/` 防止陈旧静态文件混入新 wheel，并在 `finally` 中清理 `build/` 与本次新建的 `*.egg-info`（构建前已存在的 `teacher_desk.egg-info` 等目录保留不动，若其元数据异常可手动删除后重建）；③ 你测试时 import 的是 editable 源码目录或旧 venv，而不是新装的 wheel；④ 浏览器/pip 用了缓存 | 1. 确认 `app/__init__.py` 与 `pyproject.toml` 版本已改一致并重启后端进程（生产停旧进程后启动新进程，`--version` 用目标 venv 里的 `teacher-desk` 命令测）。<br>2. 重打 wheel 前在仓库根清理残留的 `build/` 目录和 `*.egg-info` 目录（确认无 python 进程正在运行/占用，只删构建缓存目录），再重新运行 `python tools/build_release.py`——脚本每次都在全新临时 `wheel-out` 目录输出 wheel 并重新 `vite build`，重跑即生成全新产物。<br>3. 验证安装环境隔离：新建干净 venv 执行 `pip install --no-cache-dir <新wheel绝对路径>`（`--no-cache-dir` 排除 pip 本地缓存疑虑），在仓库目录**之外**的目录运行 `python -c "import app; print(app.__file__, app.__version__)"` 确认路径在新 venv 且版本正确（黑盒 `verify_package.py` 每次新 venv + 检查 `import` 必须在 `venv_dir` 内，已自动防这类串包） |
| 15 | 重跑了 Release workflow 但 GitHub Release 上的说明（notes）完全没变；或 tag 是 `v2.1.0-rc.1` 预发布但 GitHub 上显示为正式 Release（未标 Pre-release）；或手工补传附件报 `already_exists` / 手工上传的额外附件被自动删掉 | ① `publish` 脚本用 `if gh release view "$TAG"` 分支判断——Release 已存在时**跳过 `gh release create --notes-file`**，保留已有 notes（设计用来保护人工编辑过的说明）；② `gh release create` 未传 `--prerelease` 标志；③ `publish` 每次都会用 `delete-asset` 清理不在公开白名单（便携 zip、公共 `SHA256SUMS.txt`、`acceptance-report.json`）中的附件，随后 `gh release upload "$TAG" ./* --clobber`（若手工传同名但内容不同的文件也会被 `--clobber` 覆盖） | • notes 需更新时：若想用仓库生成的中文说明覆盖线上说明，可在确认会覆盖当前描述的前提下由负责人先备份再执行 `gh release edit <tag> --notes-file <文件>`（或先 `gh release view <tag> --json body` 备份原 notes），也可直接在网页手工编辑补充；<br>• 预发布标记：`gh release edit <tag> --prerelease`（或网页勾选 Set as a pre-release）；若预发布误被标为 Latest 抢占了正式版入口，给最新正式版用 `gh release edit <正式tag> --latest` 校正；<br>• 手动补传附件使用 `gh release upload <tag> <具体文件> --clobber`，与工作流一致（传前确认文件同属一个构建批次） |
| 16 | 本地工作区有未提交改动时跑了 `build_release.py`，发现 `manifest.json` 的 `git_sha` 指向了 bump 之前的旧 commit，或担心发布包内容与 tag 不一致 | `git_head_sha()` 只是只读执行 `git rev-parse HEAD` 取当前 HEAD commit 哈希——它**不知道工作区是否 dirty**（`git status` 是否干净），也不会拒绝在未提交改动上打包。本地未 commit 时包内容 = 旧 HEAD + 未提交修改，而 `git_sha` 只记录旧 HEAD | 本地打包用于验证打包/验收流程没有问题，但**正式对外交付不要直接上传本地 dirty 工作区打出来的 zip/wheel**：正确流程是按第 8 节先由负责人提交并合入 `main`、在远端打 `v<版本>` tag（push tag 触发 `Release` CI 或 dispatch `tag`），CI 在干净 tag checkout 中构建，`git_sha` 就是 tag 对应的 commit SHA。验收下载产物时用 `git rev-parse "v<版本>^{commit}"`（带 `^{commit}` 解引用 annotated tag 到 commit SHA）与 `manifest.json["git_sha"]` 精确比对确认一致 |
| 17 | `npm run check:versions` 通过了，但 CI `package` job 或 Release 验收在第 1 步 `resolve_source` 失败，或本地 `pytest tests` 报版本/tag/wheel 断言失败 | ① 本地 `release-dist/` 或候选目录残留了多个版本的 `teacher-desk-*-acceptance.zip`，导致无参自动定位报 `Multiple acceptance zips found`（干净 CI runner 每次重新构建不会这样）；② 只改了部分版本文件或 `pyproject.toml` 版本字符串本身含非标准格式，使动态测试的期望值与某个产物不一致；③ 误把 `test_packaging_tools.py` 或 `VALID_CHANGELOG` 的自包含 `"2.0.0"` 夹具也全局替换坏了 | ① 本地清空重建（重新运行 `python tools/build_release.py` 会自动清空 `release-dist/`）或显式传 `--zip <目标 zip>`；② 检查 2.4 节列出的自包含夹具是否被误改并恢复，重跑单进程 `pytest tests` 看具体断言 diff；③ 确认所有 8 个版本真值文件均等于预期版本后重跑 `sync_or_check_version.py --check --tag v<版本>` |
| 18 | 原地重跑失败的 Release/CI job 时最后上传 artifact 步骤报 `409 Conflict`（`an artifact with this name already exists on the workflow run`）；或 `publish` 上传 Release 附件报 `403 Resource not accessible by integration` / immutable release 422/403 | ① 原地 Re-run 复用同一个 `run_id`（只加 `run_attempt`），上一次 attempt 已由 `always()`/`failure()` 成功上传的同名 artifact 仍在且 `overwrite` 默认 `false` → 同名上传冲突；② `publish` token 没有 `contents: write`（权限被仓库/企业策略限制或 YAML 权限块被改）、tag ref 受 ruleset 限制，或仓库启用了不可变 Release 禁止 `--clobber` 覆盖与 `delete-asset` 删除已有附件 | • 409 冲突：`build` 与 `portable` 均已成功、仅 `publish` 失败时直接 Re-run failed jobs 不会碰 `upload-artifact` 最顺畅；若 `build` 重跑撞 409，改用 `workflow_dispatch`（`gh workflow run release.yml --ref main -f tag=v<已存在tag>`）开启全新 `run_id` 避开冲突，或由管理员在旧 run Artifacts 页删掉同名旧 artifact 再重跑（详见第 9.2 节与 [CI/CD 流水线](./ci-cd.md) 8.7 节）。<br>• 403：核对 `publish` job `permissions: { contents: write }` 与仓库/组织 Settings → Actions → Workflow permissions 策略；<br>• immutable releases 拒绝覆盖或删除附件（`--clobber` 与 `delete-asset` 均会被拒）：**不要强删重传已发布附件**，改按不可变原则发布新的 PATCH 版本 tag |
