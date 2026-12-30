# CI / CD 流水线（GitHub Actions）

本文按仓库实际工作流文件 `.github/workflows/ci.yml`（名称 `CI`）与 `.github/workflows/release.yml`（名称 `Release`）逐 job、逐 step 说明触发条件、权限、并发控制、执行命令、覆盖率门禁、artifact 产出与保留期、GitHub Release 幂等发布逻辑，以及 fork/PR 安全边界、本地复现方法与常见失败排查。

相关文档：

- 打包脚本内部行为与验收报告细节：[打包产物与黑盒验收](./packages-and-acceptance.md)
- 版本门禁、`CHANGELOG.md` 规则与打 tag 发布流程：[版本管理与发布](./versioning-and-releases.md)
- 本地依赖安装与质量门禁命令：[开发环境指南](./development.md)
- 环境变量与部署：[配置与部署](./configuration-and-deployment.md)
- 测试体系说明：[测试策略](../architecture/testing.md)、[文档导航](../README.md)

---

## 1. 两条流水线总览

| 对比项 | CI（`.github/workflows/ci.yml`） | Release（`.github/workflows/release.yml`） |
| --- | --- | --- |
| `name` | `CI` | `Release` |
| 触发方式 | `push` 到 `main` 分支、`pull_request`（任意目标分支）、手动 `workflow_dispatch` | `push` 匹配 `v*` 的 tag、手动 `workflow_dispatch`（必填字符串输入 `tag`） |
| 是否因 tag push 触发 | **否**（`push.branches` 只写 `['main']`，不含 tags） | **是**（`push.tags: ['v*']`；`v2.0.0` 等以 `v` 开头的 tag 都会触发，格式合法性在 job 内进一步严检） |
| jobs 及依赖 | `backend` 与 `frontend` 并行；`package` `needs: [backend, frontend]` | `build`（Linux）先跑；`portable`（Windows）`needs: build`；`publish`（Linux）`needs: [build, portable]` |
| 顶层 `permissions` | `{ contents: read }` | `{ contents: read }` |
| job 级 `permissions` | 无 job 级覆盖（三个 job 都继承顶层 `contents: read`） | `build` 与 `portable` 均显式 `{ contents: read }`；`publish` 为 `{ contents: write }`（**全仓两个 workflow 中唯一出现 `contents: write` 的位置**） |
| `concurrency` | 有：`group: ci-${{ github.ref }}`，`cancel-in-progress: true` | **无** `concurrency` 配置（不自动取消同 ref 正在跑的 Release） |
| 全局 `env` | `PYTHONUTF8: '1'`、`FORCE_COLOR: '0'` | `PYTHONUTF8: '1'`、`FORCE_COLOR: '0'`（相同） |
| 是否引用 `secrets.` | 否（`tests/test_workflows.py` 断言每个 step 序列化后不含 `secrets.`） | 否（`tests/test_workflows.py` 断言整个 `release.yml` 文本不含 `secrets.`） |
| 发布渠道 | 只上传 Actions artifacts（测试报告、覆盖率、验收报告、构建产物快照） | 上传两个内部交接 artifact（`release-assets` 与 `release-portable`），再由 `publish` 按白名单把 **3 个面向普通用户的文件**（Windows 便携 zip、公共 `SHA256SUMS.txt`、验收报告 `acceptance-report.json`）发布到 **GitHub Releases** |
| 是否发布 PyPI / npm registry | 否 | 否 |

`permissions` 与 `secrets.` 引用、上传步骤 `if` 条件等约束由 `tests/test_workflows.py` 静态断言把关，而 `tests/test_workflows.py` 本身是 `unittest.TestCase`，会被后端 `pytest tests` 自动收集执行，因此这些规则在每次 CI 后端测试和 Release 后端测试里都会被强制校验（也可不经过 pytest 单独运行，见第 7 节）。

---

## 2. CI 工作流详解

### 2.1 触发、权限、并发与全局环境变量

对应配置结构：

```yaml
name: CI

on:
  push:
    branches: ['main']
  pull_request:
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

env:
  PYTHONUTF8: '1'
  FORCE_COLOR: '0'
```

逐项说明：

- **触发条件**
  - `push` 到 `main`：合入 PR 或直接推送到 `main` 后跑全量 CI（含打包与黑盒验收），作为主干健康门禁。推送到其他分支（非 `main`）本身**不会**触发 `push` 触发的 CI；若该分支开了 PR 到任意分支，则由 `pull_request` 事件触发。
  - `pull_request:` 为空映射：采用 GitHub 默认活动类型（`opened`、`synchronize`、`reopened` 等）和任意目标分支过滤，在 PR 源分支最新提交上触发（`pull_request` 默认 checkout 的是 PR 的 merge ref，即源分支与目标分支的预合并提交）。
  - `workflow_dispatch`：允许在 GitHub Actions 页面或 `gh workflow run ci.yml --ref <分支>` 手动触发，不带额外输入参数。
- **顶层 `permissions: { contents: read }`**：所有 job 默认 `GITHUB_TOKEN` 只读仓库内容，不能推代码、不能写 Release、不能改 issue/PR。`pull_request` 下 fork PR 会进一步被平台强制只读，这里与平台默认安全策略一致（见第 6 节）。
- **`concurrency` 组与自动取消**
  - `group: ci-${{ github.ref }}`：`github.ref` 在 `main` push 时是 `refs/heads/main`，在 PR 中是 `refs/pull/<PR号>/merge`，在手动触发所选分支时是 `refs/heads/<分支名>`。
  - 同一 `ref` 下新触发一次 run 时，旧的正在排队或进行中的同组 run 会被**自动取消**（`cancel-in-progress: true`）——例如开发者在 PR 上连续 push 两次 commit，第一次还没跑完的 CI 会被第二次取代，避免浪费 runner 时间或让过期 commit 的绿灯误导人。不同 PR、不同分支之间 `group` 不同，互不取消。
  - Release 刻意**不设** `concurrency`：发版任务不应因为推送了另一个 tag 而互相打断上传 Release 资产。
- **全局 `env`**
  - `PYTHONUTF8: '1'`：开启 Python UTF-8 模式，使文件读写、标准输入输出与编码检测默认使用 UTF-8，避免跨平台/子进程输出中文时出现 GBK 或 locale 编码问题。
  - `FORCE_COLOR: '0'`：字符串 `'0'` 告诉 Node/Vite/Vitest 等颜色检测库关闭 ANSI 颜色转义码，让 Actions 日志和 `term-missing` 覆盖率输出保持纯文本干净可读（GitHub 日志查看器自己会对部分格式着色，关闭内嵌 ANSI 可避免复制报告或解析 XML/文本时混入 `\x1b[` 序列）。

### 2.2 `backend` job（Python 矩阵测试 + 覆盖率门禁）

| 属性 | 配置 |
| --- | --- |
| job id / 显示名 | `backend` / `Backend pytest (${{ matrix.python-version }})`（实际生成 `Backend pytest (3.10)` 与 `Backend pytest (3.11)` 两个并行 job） |
| 运行环境 | `ubuntu-latest` |
| `strategy` | `fail-fast: false`；`matrix.python-version: ['3.10', '3.11']` |
| `needs` | 无（与 `frontend` 同时并行启动） |

步骤依次如下：

1. **`actions/checkout@v4`**：拉取触发 ref 的代码（默认 `fetch-depth: 1` 浅克隆）。
2. **`actions/setup-python@v5`**：`python-version: ${{ matrix.python-version }}`，`cache: pip`。
   - `cache: pip` 缓存的是 pip 下载/构建的 wheel 缓存目录（按 `pyproject.toml` 等依赖文件哈希作为 key），不是缓存整个 venv；跨 matrix 的 3.10 与 3.11 因 Python 版本不同会走各自的缓存键与解释器目录。
3. **`Install Python dependencies`**：`python -m pip install -e ".[dev]"`
   - 以 editable 模式安装 `teacher-desk` 及 `[dev]` extras（`pytest==9.1.1`、`pytest-cov>=5,<7`、`build>=1.2,<2`、`setuptools>=69`、`wheel`、`PyYAML>=6,<7`，以及 Python < 3.11 时的 `tomli>=2`），同时拉齐 `pyproject.toml` 里所有固定版本的运行依赖。注意 `setuptools` 与 `wheel` 必须装进主环境：测试和 `build_release.py` 都用 `python -m build --wheel --no-isolation` 打 wheel，若只靠 `pip install -e` 的临时隔离环境，干净 runner 主环境缺 `wheel` 会直接报 `Unmet dependencies`。
4. **`Run backend tests and coverage`**（精确命令）：

   ```bash
   pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-fail-under=55 --cov-report=xml:coverage-backend.xml --cov-report=term-missing
   ```

   各参数含义与门禁行为：

   - `tests -q`：只收集 `tests/` 目录（与 `pytest.ini` 的 `testpaths = tests` 一致），`-q` 简洁输出每个用例状态。
     - 因为跑的是 `pytest`（而非直接 `python tests/...py`），会加载 `tests/conftest.py`：`conftest.py` 在导入 `app` 之前强制把进程环境变量 `DATABASE_URL` 设为 `sqlite:///<仓库>/tests/_test.db` 并删除重建该 SQLite 文件、设置专用测试 `SECRET_KEY`（`tests/_test.db` 不进 git、不参与覆盖率）。所以后端测试不会碰 `.env` 里配置的真实数据库。
     - **CI 里矩阵 3.10 和 3.11 以及 `frontend`/`package` job 都在独立的全新 GitHub 托管 runner 虚拟机上运行**，文件系统互相隔离，因此 CI 内并行跑多个 pytest 不会争抢同一个 `tests/_test.db`；**本机同一个工作目录内绝不能同时跑两个 pytest 进程**（详见[开发环境指南](./development.md)）。
     - `pytest` 会收集 `tests/` 下所有 `test_*.py`（包括 pytest 风格测试和 `unittest.TestCase` 类），因此 `tests/test_workflows.py`（工作流 YAML 契约）、`tests/test_packaging_tools.py`（打包纯函数/验收器单元测试）、`tests/test_packaging_manifest.py`（清单与 `.gitignore` 契约）、`tests/test_docs_and_versions.py`（版本/CHANGELOG/文档链接与反引号路径、21 个 feature README、核心事实保留与旧目录清理契约）都在这一步里被执行。仓库未安装 pytest-xdist，pytest 在本 job 内为**单进程串行**运行。
   - `--junitxml=junit-backend.xml`：在仓库根写出 JUnit XML 测试报告。
   - `--cov=app`：统计 `app` 包覆盖率（与 `pyproject.toml` 的 `[tool.coverage.run] source = ["app"]` 一致）。
   - **`--cov-fail-under=55`（覆盖率底线门禁）**：当 `app` 的总行覆盖率低于 **55%** 时，`pytest` 进程以非零退出码结束——**即使所有测试用例断言全绿，该 step 仍判失败**。
     - 当前仓库实测 `app/` 行覆盖率约 **58.85%**，55% 是在现有基线之下留出约 3.85 个百分点余量的回归底线，防止覆盖率大幅下滑，而不是要求一步跳到 80%/100%。
     - 若只想在本地看覆盖率不触发底线退出，可运行 `pytest tests -q --cov=app --cov-report=term-missing`（去掉 `--cov-fail-under=55`）；CI 与 Release 均以 YAML 中的 55% 为准。
   - `--cov-report=xml:coverage-backend.xml`：额外生成 Cobertura 格式 XML 覆盖率文件 `coverage-backend.xml`（供外部覆盖率平台、IDE 或 PR 注解工具读取；当前流水线未接 Codecov 等第三方服务，只作为 artifact 存档）。
   - `--cov-report=term-missing`：在终端日志打印覆盖率表及每个文件未覆盖的行号区间。
   - **`pyproject.toml` 中的 coverage 配置**（与上述命令行配合生效）：

     ```toml
     [tool.coverage.run]
     source = ["app"]
     # Wheel packaging tests import `app` from an extracted temp dir; exclude pytest tmp trees so
     # coverage reflects only the repository source tree.
     omit = ["*/pytest-of-*/*", "*/pytest-*/*", "*/test_wheel*/extracted/*"]

     [tool.coverage.report]
     skip_covered = false
     show_missing = false
     omit = ["*/pytest-of-*/*", "*/pytest-*/*", "*/test_wheel*/extracted/*"]
     ```

     - `omit` 的三个通配模式排除 pytest 临时目录树（Linux 下 `pytest` 默认临时根在 `/tmp/pytest-of-<user>/pytest-<n>/...`，匹配 `*/pytest-of-*/*` 与 `*/pytest-*/*`），特别是打包测试把 wheel 解压到临时目录后 `import` 出来的临时 `app` 副本（`*/test_wheel*/extracted/*` 亦显式兜底）。**没有这些 `omit`**，同一份业务代码的仓库原版和临时解压副本都会被计入分子/分母，导致覆盖率被大量未执行到的副本文件稀释而偏离真实仓库覆盖率。
     - `[tool.coverage.report]` 里 `show_missing = false` 是配置文件默认值，但命令行的 `--cov-report=term-missing` 优先级更高，CI 终端仍会显示 missing 行号；`skip_covered = false` 表示 100% 覆盖的文件也列在表格中。

5. **`Upload backend test and coverage reports`**：
   - `if: ${{ always() }}`、`uses: actions/upload-artifact@v4`
   - `with`：`name: backend-test-results-${{ matrix.python-version }}`、`if-no-files-found: ignore`，`path` 为两行块：
     - `junit-backend.xml`
     - `coverage-backend.xml`
   - 要点：
     - `always()` 保证测试失败（甚至因覆盖率低于 55% 失败）时依然上传报告，方便在 Actions 页面下载失败详情而不必在几十万行日志里翻找。
     - 每个 matrix 实例使用**独立 artifact 名**（`backend-test-results-3.10`、`backend-test-results-3.11`）。`upload-artifact@v4` 要求同一 workflow run 内 artifact 名称唯一，若两个矩阵实例共用一个名字，后上传者会因同名冲突失败。
     - `if-no-files-found: ignore`：如果更早的 `pip install` 或 `setup-python` 就失败了，pytest 根本没跑、XML 文件不存在，上传步骤不会因此报错并覆盖真正的失败原因。

### 2.3 `frontend` job（类型、i18n、文档、版本、Vitest 覆盖率与构建）

| 属性 | 配置 |
| --- | --- |
| job id / 显示名 | `frontend` / `Frontend checks (typecheck, i18n, tests, build)` |
| 运行环境 | `ubuntu-latest`（无 matrix，单实例） |
| `needs` | 无（与 `backend` 并行） |

步骤依次如下：

1. **`actions/checkout@v4`**
2. **`actions/setup-node@v4`**：`node-version: '22'`，`cache: npm`（按根 `package-lock.json` 哈希缓存 `~/.npm` 包缓存，加速 `npm ci`；不缓存 `node_modules` 本身）。
3. **`actions/setup-python@v5`**：`python-version: '3.11'`——**注意此处没有写 `cache: pip`**（与 `backend` 和 `package` job 不同），因此本 job 的 pip 安装每次走正常下载流程（如后续要优化可在 YAML 中补 `cache: pip`，但当前以实际 YAML 为准）。
4. **`Install npm dependencies`**：`npm ci`
   - 严格按根 `package-lock.json` 全新安装 npm workspaces 依赖（`apps/*`、`packages/*`）。`npm ci` 要求所有 `package.json` 与 lock 完全同步，否则立即报 `EUSAGE` 退出，不会悄悄改 lock。
5. **`Install Python dependencies`**：`python -m pip install -e ".[dev]"`
   - 本 job 同时安装 Python 包和 dev extras，保证后续调用 Python 脚本的步骤拥有与仓库一致的解释器包环境。
6. **`Check versions, docs and i18n`**（**单个 bash `run` 块，三行命令**）：

   ```bash
   npm run check:versions
   npm run check:docs
   npm run i18n:check
   ```

   - GitHub Actions 在 Linux runner 上未指定 `shell` 时，`run` 默认使用 `bash --noprofile --norc -eo pipefail {0}` 执行——带 **`-e`**（遇错即停）和 **`-o pipefail`**。
   - 因此这三条命令是**串行短路**的：第一个返回非零的命令立即终止整个 step，后面的命令不再执行。比如 `check:versions` 失败时，你在该 step 日志里看不到 `check:docs` 和 `i18n:check` 的结果。本地排查时建议三条分开各跑一次，一次性收集全部问题。
   - 三条命令对应的脚本（以 `package.json` 实际定义为准）：
     - `npm run check:versions` → `python scripts/sync_or_check_version.py --check`：校验 `pyproject.toml`、`app/__init__.py`、根及各 workspace `package.json`、`package-lock.json` 版本一致且符合 SemVer（不支持 `+build`），`CHANGELOG.md` 的 Keep a Changelog 结构合规，且若环境是 tag（`GITHUB_REF_TYPE=tag`）则 tag 名须等于 `v<版本>`（详见[版本管理与发布](./versioning-and-releases.md)）。
     - `npm run check:docs` → **`python scripts/check_doc_links.py --check-backticks`**（注意 `--check-backticks` 已内置在 `package.json` 的 `check:docs` 脚本里）：
       - 检查 `docs/` 下除 `docs/architecture/specs/`、`docs/architecture/plans/` 之外的全部 `.md` 以及根 `README.md` 的 Markdown 相对链接存在性；
       - 检查围栏代码块之外的反引号仓库路径存在性：token 以 `app/`、`apps/`、`packages/`、`scripts/`、`tools/`、`tests/`、`docs/` 开头即视为仓库路径，排除以 `/` 结尾（目录）、含空格/`*`/`{`/`}`/`<`/`>`/`$`/`\`/`...` 的占位写法、跳过前缀（`.cache/`、`.superpowers/`、`node_modules/`、`release-dist/`、`app/static/`、`apps/web/dist`、`apps/parent/dist`、`tools/cpolar/`），以及运行时才生成的 `.db` SQLite 数据库文件和 `tools/cpolar` 目录本身（这些均被 gitignore 忽略，干净 checkout 不存在）；剥离 `:行号` 后缀和尾部中英文标点后再按仓库根解析存在性。注意链接提取只剥离围栏代码块、**不剥离行内反引号**，且按纯文本匹配 `](` 相邻形式，举例链接语法时请把方括号与圆括号拆开写，避免被误当真实链接；
       - 检查 21 个功能 README（20 个后端域加 `parent_portal` 目录对应的文档目录）都存在，且每个恰好 10 个二级标题（H2）、按固定顺序包含规定关键词；
       - 检查 `docs/README.md` 存在、含“定位”或“矩阵”字样、并包含全部 20 个后端领域名。
     - `npm run i18n:check` → `node scripts/i18n_check.mjs`：检查源码 AST 硬编码中文（JSX 文本/17 个用户可见属性/toast 与对话框参数）、`t(...)` 直接 `+` 拼接，并在无 `--scope` 时额外检查 `en-US` 是否含未翻译汉字或 `value === key` 占位（默认扫描 `apps/web/src`、`apps/parent/src`、`packages/ui/src`、`packages/shared/src`）。三语言键覆盖、ICU 变量/类型/tag 签名一致性与 `en-XA` parity 由 `packages/i18n/src/i18n.test.ts` 在随后的 `npm run test:coverage` 中强制校验（设计细节见 [i18n 架构](../architecture/i18n.md)）。
7. **`Typecheck`**：`npm run typecheck` → `tsc -p tsconfig.json --noEmit`（全仓 TypeScript 严格类型检查，不产出 JS 文件）。
8. **`Frontend tests with coverage`**：`npm run test:coverage` → `vitest run --coverage && node scripts/check_coverage_thresholds.mjs`
   - 测试与覆盖率行为来自根 `vitest.config.ts` 与 `scripts/check_coverage_thresholds.mjs`：
     - `environment: 'jsdom'`，`globals: true`，`css: false`，`testTimeout: 15000`，`poolOptions.threads` 限制 `minThreads: 1`、`maxThreads: 4`（避免高核数机器上过多 jsdom worker 争抢定时器导致 `userEvent` 偶发超时）；setup 文件为 `tests` 目录下 `frontend` 子目录里的 `setup.tsx`；`include` 覆盖 `packages`、`apps`、测试目录（`tests` 下的 `frontend` 子目录）和 `scripts` 下的 `*.test.*`/`*.spec.*` 文件；`exclude` 排除 `node_modules`、`dist`、`release-dist/`、`.venv`、`.package-staging/`、`.package-cache/`。路径别名 `@web`、`@parent` 与 `@teacher-desk/{ui,shared,i18n}` 在 Vitest 配置中显式映射。
     - **JUnit 报告**：配置写死 `reporters: ['default', 'junit']` 且 `outputFile: { junit: './junit-frontend.xml' }`，因此不需要在命令行写 `--reporter=junit`，Vitest 运行（无论 `npm run test` 还是 `npm run test:coverage`）都会自动在仓库根生成 `junit-frontend.xml`。
     - **覆盖率收集**：provider 为 `v8`，`all: false`（只统计测试运行中实际加载的文件，注释说明此举也避免 Vitest 2 在 Windows 下 glob 产生 `d:\...` 与 `D:\...` 大小写重复键；副作用是完全没有被任何测试 import 到的源文件不会进入分母）；`include` 为 `packages/*/src/**/*.{ts,tsx}` 与 `apps/*/src/**/*.{ts,tsx}`；`reportsDirectory` 为 `./coverage`；`reporter` 为 `['text', 'json', 'json-summary', 'html']`；排除测试文件、`*.d.ts` 和 `packages/i18n/src/locales/**`。
     - **覆盖率阈值（共享包 per-glob + 两端按目录聚合阈值）**：`thresholds` 只配置了两个键：
       - `'packages/shared/src/**/*.ts'`：`lines: 80`、`functions: 80`、`statements: 80`、`branches: 75`
       - `'packages/i18n/src/**/*.ts'`：`lines: 80`、`functions: 80`、`statements: 80`、`branches: 75`

       此外，`scripts/check_coverage_thresholds.mjs` 读取 `coverage/coverage-summary.json` 按目录汇总 `covered/total`，强制断言 `packages/shared` 与 `packages/i18n`（聚合 ≥80/80/80/75）以及 `apps/web`（`lines/statements/functions/branches` ≥ **95/95/90/80**）、`apps/parent`（≥ **95/95/90/70**），数值为全量实测向下取整到 5 的倍数。`packages/ui` 仅统计并出现在 HTML/文本报告里，无单独阈值拦截。任一共享包 per-glob 阈值不达标、任一分组聚合阈值不达标（或分母 total=0）或任一测试失败，`npm run test:coverage` 都会返回非零，后续 `npm run build` 步骤因默认 `success()` 被跳过。
     - 覆盖率输出目录 `./coverage` 内包含：`index.html`（HTML 可视化报告入口，含各文件源码行级高亮）及 HTML 资源、`coverage-final.json`（`json` reporter）、`coverage-summary.json`（`json-summary` reporter）；`text` reporter 输出到 stdout 日志。
9. **`Build teacher and parent apps`**：`npm run build`
   - 根 `package.json` 中该脚本为 `npm run build --workspace=@teacher-desk/web --workspace=@teacher-desk/parent`，两个 workspace 的 `build` 均为 `vite build`（类型检查不在这里做，而由上一步 `npm run typecheck` 独立保证）。
   - CI 全局环境未设 `VITE_APP_BASE`，仓库 checkout 里也没有 `.env`（`.env` 不入库），所以两个 Vite 应用都按默认 base `/` 构建，分别产出 `apps/web/dist` 和 `apps/parent/dist`。
   - 注意这一步生成的 `dist` **不会**作为 artifact 直接上传；CI 的交付产物是由下一步独立 `package` job 调 `tools/build_release.py` 重新构建并打入 wheel/`.tgz`/zip 的。
10. **`Upload frontend test and coverage reports`**：
    - `if: ${{ always() }}`、`uses: actions/upload-artifact@v4`
    - `with`：`name: frontend-test-results`、`if-no-files-found: ignore`，`path` 两行块：`junit-frontend.xml` 和 `coverage/`。
    - 即使 Vitest 失败（测试失败或 shared/i18n 覆盖率不达标），只要文件已生成就会上传 `junit-frontend.xml` 与 `./coverage` 目录内容（HTML 报告 `index.html` 就在上传的 `coverage/` 内容中，下载解压 artifact 后直接打开其中的 `index.html` 即可用浏览器查看；若覆盖率在生成报告前就崩溃退出，未生成的文件被 `ignore` 跳过）。

### 2.4 `package` job（构建发布包并做黑盒验收）

| 属性 | 配置 |
| --- | --- |
| job id / 显示名 | `package` / `Build and black-box verify packages` |
| `needs` | `[backend, frontend]`——必须等 **backend 矩阵 2 个实例（3.10、3.11）全部成功**且 **frontend 成功**后才开始；任一前置失败或被取消，`package` 整个 job 状态为 `Skipped` |
| 运行环境 | `ubuntu-latest` |

步骤依次如下：

1. `actions/checkout@v4`
2. `actions/setup-node@v4`（`node-version: '22'`，`cache: npm`）
3. `actions/setup-python@v5`（`python-version: '3.11'`，`cache: pip`）——打包与验收固定在 Python **3.11** 上进行一次。
4. `Install npm dependencies`：`npm ci`
5. `Install Python dependencies`：`python -m pip install -e ".[dev]"`（提供 `build`、`setuptools`、`wheel` 等；editable 安装本身在验收时会被独立 venv 隔离——验收器会清掉子进程 `PYTHONPATH` 和 `VIRTUAL_ENV`，并把 wheel 装进全新 venv，因此黑盒验收不会误用这里的 editable 源码安装）。
6. **`Build release packages`**：`python tools/build_release.py`
   - 内部先跑版本门禁 `--check`、安全清空 `release-dist/`，然后做 root base 双前端构建（生成两个零依赖 `.tgz`）、`/parent/` base 家长端构建、组装 `app/static/` 并用 `python -m build --wheel --no-isolation` 构建 wheel，最后在 `finally` 中恢复 `app/static/` 与 root base `dist`（详细步骤见[打包产物与黑盒验收](./packages-and-acceptance.md)）。
7. **`Verify release packages (black box)`**（精确命令）：

   ```bash
   python tools/verify_package.py --report release-dist/acceptance-report.json
   ```

   - 不传 `--zip`：利用 `verify_package.py` 的默认自动定位契约，在刚构建完的 `release-dist/` 中收集到**唯一**的 `teacher-desk-<version>-acceptance.zip` 并自动解压验收；`--report` 的相对路径在 `Verifier.__init__` 中、切换 cwd 之前已预解析成基于仓库根的绝对路径，因此写到 `release-dist/` 完全可靠。若候选目录里出现多个验收 zip，脚本会明确报 `Multiple acceptance zips found` 拒绝静默选错（干净 CI runner 每次只有 1 个 zip）。
   - 未传 `--work-dir` 和 `--keep-work-dir`：使用系统临时目录 `teacher-desk-verify-*` 作为 `work_dir`；成功时整个临时 `work_dir` 自动删除，`acceptance-report.json` 留在 `release-dist/`；失败时 `work_dir` 在 runner 本地保留（runner 随后销毁），同时把 `<work_dir>/logs` **逐文件脱敏后**复制到 **`release-dist/acceptance-failure-logs/`**（即报告所在目录下的 `acceptance-failure-logs`）。
   - **验收 zip 路径无版本号硬编码**：`ci.yml` 与 `release.yml` 使用相同的无 `--zip` 命令，`tests/test_workflows.py` 断言包含 `tools/verify_package.py --report release-dist/acceptance-report.json` 且 CI 文本不含 `teacher-desk-2.0.0-acceptance.zip` 字面量。未来版本升到 `2.1.0` 等时，**无需修改任何 workflow 中的 zip 文件名或 `test_workflows.py` 断言**（详见[版本管理与发布](./versioning-and-releases.md)）。
8. **`Upload acceptance report and failure logs`**：
   - `if: ${{ always() }}`、`uses: actions/upload-artifact@v4`
   - `name: acceptance-report`，`if-no-files-found: ignore`
   - `path` 两行块：`release-dist/acceptance-report.json` 与 `release-dist/acceptance-failure-logs/`。
   - 含义：
     - 验收通过时：上传 `acceptance-report.json`（7 项 checks 全 `passed` 的 JSON）；`acceptance-failure-logs/` 不存在被 `ignore` 跳过（不影响 artifact 创建，因为报告文件在）。
     - 验收失败时：同时上传脱敏后的 `acceptance-report.json` 和经逐文件脱敏的失败日志目录 `acceptance-failure-logs/`（便于下载排障）。
     - 若在更早的 `npm ci`、`pip install` 或 `build_release.py` 阶段就失败，`verify_package.py` 尚未运行，这两个路径都可能不存在：由于 `if-no-files-found: ignore`，上传步骤只打 warning 跳过、**不会生成空 artifact**，也不会让 job 的失败原因变得难找。
9. **`Upload release artifacts`**：
   - `if: ${{ success() }}`、`uses: actions/upload-artifact@v4`
   - `name: release-dist`，`path: release-dist/`
   - **未写 `if-no-files-found`** → 使用 `upload-artifact@v4` 默认值 **`warn`**（找不到文件只警告不失败；但本步骤要求 `success()`，前面 `build_release.py` 成功才会走到这里，`release-dist/` 必然存在且有产物）。
   - 只在**打包与黑盒验收都成功**时上传 `release-dist` artifact。成功时其中包含：
     - 平铺的 1 个 `.whl`、2 个 `.tgz`、1 个验收 `.zip`；
     - 顶层 `SHA256SUMS.txt`、`manifest.json`、`README.md`；
     - `packages/`（仅 2 个 `.tgz`）、`acceptance/`（解压好的完整验收目录）、`acceptance-report.json`（验收报告）。
   - 这个 `release-dist` artifact 主要用于在 PR/`main` CI 或手动 CI run 中下载检查产物快照；**正式对外发布不由 CI 的这个 artifact 提供**，而是由 tag / dispatch 触发的 `Release` 工作流发布到 GitHub Release 页面。

### 2.5 GitHub Actions artifact 的外层 zip 封装（常见疑问）

在 GitHub 网页或通过 `gh run download` 下载任何 Actions artifact（如 `release-dist`、`release-assets`、`acceptance-report`）时：

- 你拿到的会是一个以 **artifact 名命名的外层 zip**（例如 `release-dist.zip`、`release-assets.zip`、`release-portable.zip`）。这是 `upload-artifact@v4` 的上传存储格式，属于 GitHub 平台传输封装。
- 把外层 zip 解压后，里面的文件才是你上传时的原始文件——例如解压 `release-dist.zip` 后会看到原始的 `teacher-desk-2.0.1-acceptance.zip`、`.whl`、`.tgz` 等；解压 `release-assets.zip` 后会看到内部交接用的 7 个平铺文件；解压 `release-portable.zip` 后会看到 1 个 `teacher-desk-2.0.1-win-x64-portable.zip`。
- **外层 zip 不会修改内部文件的任何字节**，因此内部 `.zip`/`.whl`/`.tgz` 的 SHA-256 与构建时 `SHA256SUMS.txt` 完全一致，照常校验即可。
- 而在 **GitHub Releases 发布页**（`https://github.com/<owner>/<repo>/releases/tag/v...`）的 Assets 列表里下载的附件，是 `publish` job 用 `gh release upload` 直接上传的原始文件——自 `2.0.1` 起公开页面固定只有 **3 个文件**：`teacher-desk-<版本>-win-x64-portable.zip`、公共 `SHA256SUMS.txt`、`acceptance-report.json`（`.whl`、`.tgz`、内部验收 zip 与 `manifest.json` 只作内部构建/交接，不再公开）。点击即得原文件，**没有外层 zip 套娃**。

---

## 3. Artifact 汇总与 `if` 条件语义

### 3.1 全部 artifact 一览表

| Artifact 名称 | 所属 workflow / job | 上传步骤 `if` 条件 | `if-no-files-found` | `path` | 包含内容 | 何时会出现 |
| --- | --- | --- | --- | --- | --- | --- |
| `backend-test-results-3.10` | CI / `backend`（3.10） | `${{ always() }}` | `ignore` | `junit-backend.xml`、`coverage-backend.xml` | 后端 JUnit XML 与 Cobertura 覆盖率 XML | pytest 实际运行并产出 XML 后（无论通过、失败还是覆盖率 < 55% 失败）；若 pip 安装阶段即失败则可能不生成 |
| `backend-test-results-3.11` | CI / `backend`（3.11） | `${{ always() }}` | `ignore` | 同上 | 同上 | 同上 |
| `frontend-test-results` | CI / `frontend` | `${{ always() }}` | `ignore` | `junit-frontend.xml`、`coverage/` | Vitest JUnit XML；覆盖率目录内容（`index.html`、`coverage-summary.json`、`coverage-final.json` 等） | Vitest 运行并生成报告后（无论通过/失败）；若更早步骤失败导致文件未生成则跳过不建 artifact |
| `acceptance-report` | CI / `package` | `${{ always() }}` | `ignore` | `release-dist/acceptance-report.json`、`release-dist/acceptance-failure-logs/` | 验收 JSON 报告；失败时经脱敏的日志目录副本 | `verify_package.py` 运行并写出报告后；仅失败时附带 `acceptance-failure-logs/`。若在 `build_release.py` 阶段已失败则两者都不存在（不生成该 artifact） |
| `release-dist` | CI / `package` | `${{ success() }}` | 未指定（默认 `warn`） | `release-dist/` | 完整 `release-dist/` 目录内容：4 个包文件（平铺）、`packages/`、`acceptance/`、顶层 `SHA256SUMS.txt`、`manifest.json`、`README.md`、`acceptance-report.json` | **仅当 `build_release.py` 和 `verify_package.py` 都成功**时上传 |
| `release-assets`（内部交接用） | Release / `build` | 未写 `if`（默认前置全成功才执行，即隐式 `success()`） | **`error`** | `release-dist/upload/` | **严格平铺的内部 7 文件**：1 whl + 2 tgz + 1 内部验收 zip + 内部 `SHA256SUMS.txt` + `manifest.json` + `acceptance-report.json` | 仅当 `build` job 校验、测试、打包、黑盒验收、staging 与自检全部成功时上传；`publish` 只从中取用 `acceptance-report.json`（审计需要核对 `manifest.json` `git_sha` 时也可下载它） |
| `release-portable` | Release / `portable` | 未写 `if`（隐式 `success()`） | **`error`** | `release-portable-upload/` | 单个 `teacher-desk-<version>-win-x64-portable.zip` | `portable` job 构建、6 步便携黑盒验收与 staging 断言全过后上传；由 `publish` 下载到 `upload/` 作为公开主附件 |
| `portable-failure-logs` | Release / `portable` | `${{ failure() }}` | `ignore` | `release-dist/portable-acceptance-report.json`、`release-dist/portable-failure-logs/` | 便携验收报告 JSON（若已生成）与脱敏后的 `.bat` 运行日志 | 当 `portable` job 前置步骤失败且文件存在时生成；若在便携验收之前失败（如 pip/npm 安装失败），按 `ignore` 跳过不生成 |
| `release-failure-logs` | Release / `build` | `${{ failure() }}` | `ignore` | `release-dist/acceptance-report.json`、`release-dist/acceptance-failure-logs/` | 验收报告 JSON（若已生成）与失败日志目录 | 当 `build` job 前置某步骤失败（进入失败状态）且上述文件存在时；若在黑盒验收之前（如 pytest 或前端检查）就失败，文件不存在，按 `ignore` 跳过不生成该 artifact |

`Release` 的 `publish` job 本身**不上传**新 artifact（不调用 `upload-artifact`），只调用两次 `download-artifact` 分别把 `release-assets` 下载到 `internal-assets/`、把 `release-portable` 下载到 `upload/`，再筛选白名单并用 `gh release` 发到 GitHub Release。GitHub Release 页面上的 3 个公开 Assets 不是 Actions artifact，而是仓库 Release 附件（不受 Actions artifact 保留期自动过期删除影响，除非手动删除或被后续重跑的 `publish` 按白名单清理）。

### 3.2 `if` 状态函数与默认行为

GitHub Actions 的 step/job 条件规则中有几条容易踩坑：

- **未写 `if` 时的默认条件**：默认隐含 `success()`——只有当前 job 的所有前置 step 都成功（对 job 级别还包括 `needs` 的所有 job 都成功）才会执行。所以 `release.yml` 中 `release-assets` 上传步骤虽然没写 `if`，也天然只在构建与验收成功后才跑。
- **一旦显式写了 `if`，默认的 `success()` 会被覆盖**，除非你在表达式里自己包含状态检查函数（`success()`、`always()`、`failure()`、`cancelled()`）。
  - 例如写 `if: ${{ always() }}` 会在前面测试失败时也继续执行；
  - 写 `if: ${{ failure() }}` 只在前置步骤已发生失败时执行；
  - 写 `if: ${{ success() }}`（如 CI 的 `Upload release artifacts`）只在前置全成功时执行——CI 中每个 `upload-artifact` 都被 `tests/test_workflows.py` 要求显式声明 `if` 且包含 `always()` 或 `success()`（该测试的这一条只检查 `ci.yml` 的 jobs，`release.yml` 另有权限与发布命令断言）。
- **`success()`**：所有前置步骤成功（或 job 的所有 `needs` 成功）时为真。注意：若前置有步骤被 `if` 跳过（`skipped`）而非失败，`success()` 对该被跳过的步骤仍然成立——被跳过的非必需步骤不会阻断后续默认步骤。例如 `Verify release packages (black box)` 失败时，它是失败而非跳过，因此后面的 `if: success()` 上传正式产物步骤不会执行。
- **`always()`**：无论前置步骤成功、失败还是跳过都执行。
  - 常用于测试/验收报告上传。
  - 与 `concurrency` 取消的关系：被 `cancel-in-progress` 取消的 run 中，runner 收到取消信号后会尝试终止正在跑的 step；`always()` 的后续步骤在被取消的 job 里通常会尽快被平台取消/跳过或仅有极短窗口执行，**不要依赖被取消 run 的 `always()` 一定产出完整 artifact**。要找某次测试报告，请打开对应未取消的 run（commit 最新一次 push 的 run）下载。
- **`failure()`**：当 job 状态因前序步骤失败而处于 `failure` 时为真（前置若只是 `skipped` 而非 `failure` 不会触发）。Release 的 `release-failure-logs` 用它确保只在构建出问题时上传诊断材料。
- **`if-no-files-found` 三个取值**：
  - `warn`（默认）：文件缺失时打 warning 并继续（若一个文件都没匹配到，则不创建 artifact）；
  - `ignore`：完全静默跳过缺失（打提示日志），匹配不到任何文件时不创建 artifact，不让上传步骤自身失败——用于可选的失败日志/早期失败也可能缺失的报告；
  - `error`：找不到匹配文件直接报 error 使步骤（进而 job）失败——用于 Release `release-assets` 与 `release-portable` 这种“绝不能把空产物送去发布”的场景。

### 3.3 Artifact 保留期与过期后去哪找产物

- 两个 YAML 中所有 `upload-artifact@v4` 步骤**都没有设置 `retention-days`**。
- 因此保留期采用 **GitHub 仓库 / 组织 / 平台默认设置**：
  - 仓库级位置：`Settings` → `Actions` → `General` → **Artifact and log retention**（GitHub.com 默认通常为 **90 天**，fork 仓库默认可能更短，如 90 天或仓库设置值）；
  - 组织/企业策略可以设置最大上限封顶（即使仓库想设更长也不能超过组织上限）。
- 实践含义：
  - `backend-test-results-*`、`frontend-test-results`、`acceptance-report`、`release-dist` 都是**有时效的 CI 过程产物**（到期自动删除，不保证长期留存）。
  - 要下载某次 Release 的正式安装包，应去 **GitHub Releases 页面**（`https://github.com/<owner>/<repo>/releases`）下载对应 tag 的 **3 个 Assets**（Windows 绿色免安装 zip、公共 `SHA256SUMS.txt`、`acceptance-report.json`）——它们不随 Actions artifact 保留期过期，长期可用（除非手动删除该 Release/附件，或重跑 `publish` 按白名单清理）。
  - `release-assets` 与 `release-portable` 两个 artifact 的定位分别是 `build → publish`、`portable → publish` 跨 runner 交接媒介（外加发布后短期审计/排错，例如下载 `release-assets` 内的 `manifest.json` 核对 `git_sha`），不需要当成长期归档渠道。注意：**`release-assets` 里的 7 个文件不再原样出现在 Release 页面**（`publish` 只取其中的 `acceptance-report.json`，并重新生成只覆盖 2 个公开文件的 `SHA256SUMS.txt`）。
- **没有用 test-reporter 类 Action**：
  - 流水线没有使用 `dorny/test-reporter`、`EnricoMi/publish-unit-test-result-action` 或 Codecov 等第三方报告 Action（这也符合“不依赖 `secrets.`、不向外发 token”的原则）。
  - `junit-backend.xml` 和 `junit-frontend.xml` 以普通文件形式存放在对应 artifact 中，下载后用文本编辑器、IDE 测试查看器或本地 JUnit 查看工具打开；后端 `coverage-backend.xml` 同理。
  - 日常查看覆盖率最方便的是下载 `frontend-test-results` 解压后直接用浏览器打开其中的 HTML 报告 `index.html`（本地跑 `npm run test:coverage` 则是直接打开 `coverage/index.html`）；后端覆盖率看 Actions 日志里 `--cov-report=term-missing` 的表格或在本地跑 pytest 生成 HTML。

---

## 4. Release 工作流详解

### 4.1 触发、权限、环境变量与 tag 输入

```yaml
name: Release

on:
  push:
    tags: ['v*']
  workflow_dispatch:
    inputs:
      tag:
        description: 'Release tag (vX.Y.Z) matching pyproject/package versions'
        required: true
        type: string

permissions:
  contents: read

env:
  PYTHONUTF8: '1'
  FORCE_COLOR: '0'
```

- **tag push 触发 `tags: ['v*']`**：只匹配以 `v` 开头的 tag（如 `v2.0.0`、`v2.1.0-rc.1`）。推 `2.0.0`（无 `v` 前缀）不会触发 Release；推 `vfoo` 会触发 workflow 启动，但会在 `build` 的 tag 格式校验步骤被正则拒绝并以失败结束。
- **手动 `workflow_dispatch`**：在 Actions 页面选择 `Release` → `Run workflow` 时：
  - `tag` 输入框为必填（`required: true`），类型 `string`（注意 GitHub 表单里填的 `tag` 在表达式中是字符串 `inputs.tag`）；
  - 还必须选择从哪个 ref 运行 workflow（页面顶部 `Use workflow from` 下拉框，或 `gh workflow run release.yml --ref main` 的 `--ref`）：
    - **workflow YAML 的定义来源**是你选择的这个 `--ref`（例如 `--ref main` 就用 `main` 上的 `.github/workflows/release.yml`）；
    - **实际 checkout 构建与发布的代码来源**：`build`、`portable`、`publish` 三个 job 的 `actions/checkout` 都指定了 `ref: ${{ github.event_name == 'workflow_dispatch' && inputs.tag || github.ref }}`，dispatch 时统一 checkout `inputs.tag`。
    - 所以你可以用 `main` 上最新的 workflow 定义去给远端已存在的 `v2.0.0` tag 重新构建/补传资产——读到的源码与 `pyproject.toml` 版本是 tag 上的 `2.0.0`，不受 `main` 后来升到 `2.1.0` 的影响。**前提是 `inputs.tag` 指定的 tag 必须在远端 GitHub 仓库已经存在**，否则 `actions/checkout` 拉取 `ref: <tag>` 直接失败（见下文安全保证）。
- 顶层 `permissions: contents: read` 与 CI 相同，`env` 也相同；无 `concurrency` 块。

### 4.2 `build` job（验证、打包、黑盒验收与 staging 上传）

`build` 显示名 `Verify and build release assets`，`runs-on: ubuntu-latest`，job 级显式 `permissions: { contents: read }`（即使顶层也是 `contents: read`，再显式声明一次让最小权限在 job 定义处一目了然，`tests/test_workflows.py` 也断言 `jobs["build"]["permissions"] == {"contents": "read"}`）。

各步骤精确行为：

1. **`actions/checkout@v4`（指定 `ref`）**
   ```yaml
   with:
     ref: ${{ github.event_name == 'workflow_dispatch' && inputs.tag || github.ref }}
   ```
   - 利用 GitHub 表达式常用的三元模拟写法 `(cond && A) || B`：当 `cond` 为真且 `A` 为非空字符串（truthy）时结果为 `A`，否则结果为 `B`。
     - `workflow_dispatch` 且 `inputs.tag` 非空（`required: true`）→ checkout `inputs.tag`（例如 `v2.0.0`）。
     - `push` tag 事件（`github.event_name == 'push'`）→ 前一项为 false，取 `github.ref`，即 `refs/tags/v2.0.0`。
   - **安全保证**：若 `workflow_dispatch` 填了一个远端根本不存在的 tag（例如手滑写成 `v2.0.0` 但只存在于你本地），checkout 在 `build`（以及后续 `portable`/`publish`）第一步就会报错失败；`build` 失败后 `needs` 它的 `portable` 与 `publish` 全部被跳过——不会出现“拿 `main` HEAD 代码打包却贴上旧 tag 标签”或“`gh release create` 自动在默认分支 HEAD 上新建错 tag”的事故。
2. **`actions/setup-python@v5`**：`python-version: '3.11'`，`cache: pip`。
3. **`actions/setup-node@v4`**：`node-version: '22'`，`cache: npm`。
4. **`Install dependencies`**（单个 bash `run` 块，`bash -e` 首错即停）：
   ```bash
   python -m pip install -e ".[dev]"
   npm ci
   ```
5. **`Validate tag format and manifest/CHANGELOG version`**：
   - env：`RELEASE_TAG: ${{ github.event_name == 'workflow_dispatch' && inputs.tag || github.ref_name }}`（dispatch 取 `inputs.tag`，tag push 取 `github.ref_name`——tag push 时 `github.ref_name` 就是去掉 `refs/tags/` 后的纯 tag 名如 `v2.0.0`）。
   - 脚本：

     ```bash
     if ! [[ "$RELEASE_TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
       echo "Invalid release tag format: $RELEASE_TAG"
       exit 1
     fi
     python scripts/sync_or_check_version.py --check --tag "$RELEASE_TAG"
     ```

   - 第一关 bash 正则（`[[ ... =~ ... ]]`）要求：
     - 必须以 `v` 开头，紧跟三段十进制数字 `X.Y.Z`（中间两个点 `.` 分隔）；
     - 可跟一个可选的预发布后缀：`-` 后接至少 1 个 `[0-9A-Za-z.-]` 字符（允许字母、数字、`.`、`-`）；
     - **不支持 `+build` 构建元数据**：`+` 不在字符类里，`v2.0.0+build.1` 会在这里直接报 `Invalid release tag format` 退出（`sync_or_check_version.py` 的 `SEMVER_RE` 同样不允许 `+`）；
     - 不支持省略 patch（`v2.0`）、不支持缺 `v`（`2.0.0`）、不支持多余前后空白或引号。注意正则本身只做字符与结构形态过滤（例如不单独校验数字段前导零），精确一致性由下一命令保证。
   - 第二关 `sync_or_check_version.py --check --tag "$RELEASE_TAG"`：
     - 校验 `pyproject.toml` 版本是合法 SemVer，且 `app/__init__.py`、所有 `package.json`、lock 对应版本字段、`CHANGELOG.md` 当前版本段落与结构全部一致；
     - 显式校验 `tag == f"v{expected}"`（即 tag 去掉 `v` 后必须与 `pyproject.toml` 版本字符串逐字符相等，如 `v2.0.0` 对应 `2.0.0`，`v2.1.0-rc.1` 对应 `2.1.0-rc.1`）。这样即便推送的是带预发布后缀的 tag 或手动 dispatch 时环境变量 `GITHUB_REF_TYPE`/`GITHUB_REF_NAME` 不同，也不会误判。
6. **`Backend tests`**（单版本 Python 3.11 执行一次，不再跑 3.10/3.11 矩阵——矩阵覆盖已经在该 commit 进 `main` 或 PR 时的 CI 里做过）：

   ```bash
   pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-fail-under=55 --cov-report=xml:coverage-backend.xml --cov-report=term-missing
   ```

   与 CI 后端命令完全一致（含 `--cov-fail-under=55` 底线门禁和 `omit` 规则）；生成的 `junit-backend.xml` 与 `coverage-backend.xml` 留在 runner 工作区作检查用，`release.yml` 不上传它们为独立 artifact（失败诊断主要靠 Actions 日志、`release-failure-logs` 以及重跑本地测试）。
7. **`Frontend verification`**（单个 bash `run` 块，四行命令，`bash -e` 首错即停）：

   ```bash
   npm run i18n:check
   npm run typecheck
   npm run test:coverage
   npm run build
   ```

   **与 CI `frontend` job 的差异（重要事实）**：
   - Release 这里**没有单独执行 `npm run check:docs`**（即不在这个 workflow 里跑 `check_doc_links.py`），也**没有在这里执行 `npm run check:versions`**——因为版本与 `CHANGELOG.md` 检查已经在前面第 5 步用 `python scripts/sync_or_check_version.py --check --tag "$RELEASE_TAG"` 做过一次（`build_release.py` 内部还会再跑一次 `--check`），但文档链接/反引号路径检查在 Release workflow 中不重复跑。
   - 所以合并 `main` 前的 CI 必须把 `npm run check:docs` 跑绿；打 tag 前的本地发布前检查清单也应手动包含 `check:docs`（见[版本管理与发布](./versioning-and-releases.md)）。
   - 这里 `npm run build` 也会生成 `apps/web/dist` 与 `apps/parent/dist`（root base `/`），随后 `build_release.py` 还会自行再执行两轮 Vite build（一轮 root base 供 tgz、一轮 `/parent/` base 供家长端内嵌 wheel）——多花几十秒编译换取发布脚本自包含，不依赖外部预置 `dist`。
8. **`Build release artifacts`**：`python tools/build_release.py`（行为见[打包产物与黑盒验收](./packages-and-acceptance.md)）。
   - 补充一个环境细节：`build_release.py` 内部调用 `sync_or_check_version.py --check`（不带 `--tag`）。在 tag push 触发时 GitHub 默认环境变量有 `GITHUB_REF_TYPE=tag`、`GITHUB_REF_NAME=<tag名>`，因此这次内部 `--check` 也会顺带校验 tag 与版本相等；在 `workflow_dispatch`（若 `--ref` 选的是分支）下 `GITHUB_REF_TYPE` 为 `branch`，内部 `--check` 只查版本与 CHANGELOG 一致性，而第 5 步显式 `--tag "$RELEASE_TAG"` 已经严格查过 `tag == v<版本>`，两道关都不缺。
9. **`Black-box package acceptance`**：

   ```bash
   python tools/verify_package.py --report release-dist/acceptance-report.json
   ```

   - 与 CI `package` job 完全一致：不传 `--zip`，由 `verify_package.py` 自动定位 `release-dist/` 中唯一验收 zip（无版本号字面量硬编码，bump 版本无需改 workflow）。

   与 CI 完全相同的命令（不传 `--zip`，自动定位唯一验收 zip，bump 版本无需改动）。通过后 `release-dist/acceptance-report.json` 里 `success` 为 `true`、`summary` 为 `total: 7, passed: 7, failed: 0`。
10. **`Stage flat release upload directory`**（bash `run` 块；**仅供内部交接 artifact `release-assets` 使用，不是直接对外 Release 附件目录**）：

    ```bash
    mkdir -p release-dist/upload
    cp release-dist/*.whl release-dist/*.tgz release-dist/*.zip release-dist/SHA256SUMS.txt release-dist/manifest.json release-dist/acceptance-report.json release-dist/upload/
    (cd release-dist/upload && sha256sum -c SHA256SUMS.txt)
    ```

    - 在 `release-dist/` 下新建干净子目录 `upload/`（每次 `build_release.py` 开头已清空整个 `release-dist/`，所以 `upload/` 一定是本次新建的，不会混入上次文件）。
    - `cp` 复制 6 个来源参数（3 个通配符各匹配 1 个文件 = 4 个归档文件 `.whl`、`.tgz`×2、`.zip`，加 3 个点名文件 `SHA256SUMS.txt`、`manifest.json`、`acceptance-report.json`），目标目录 `upload/` 中共 **7 个平铺文件**。
    - 刻意**不复制**：`README.md`（它不在顶层 `SHA256SUMS.txt` 中，发 Release 附件无必要，仓库主页与 zip 内已有）、`packages/`（里面只有重复的 2 个 tgz）、`acceptance/`（zip 本身就是完整的验收包，无需再传一份解压目录）、`acceptance-failure-logs/`。
    - 子 shell `(cd release-dist/upload && sha256sum -c SHA256SUMS.txt)`：括号产生子 shell 执行 `cd`，不影响外层 shell 工作目录；`sha256sum -c` 检查顶层清单列出的 **5 个文件**（`manifest.json`、zip、2 tgz、whl）全部 `OK`。`acceptance-report.json` 不在哈希清单里（它是验收运行后才生成的输出文件），所以这里不会报多余文件或未列出错误。
11. **`Upload release-assets artifact`**：
    - `uses: actions/upload-artifact@v4`（**未写 `if`** → 默认 `success()`，只有前面所有步骤成功才执行）
    - `name: release-assets`
    - `if-no-files-found: error`（`upload/` 若意外为空，上传步骤直接失败，绝不放行空包给 `publish`）
    - `path: release-dist/upload/`（末尾带 `/` 目录形式 → 上传的是 `upload/` 目录里的内容，所以 artifact 根就是这 7 个内部平铺文件，没有多一层 `release-dist/upload/` 嵌套目录）。这 7 个文件只用于 `build → publish` 交接（`publish` 实际只取其中的 `acceptance-report.json`）与 `git_sha` 审计核对。
12. **`Upload acceptance report on failure`**：
    - `if: ${{ failure() }}`
    - `uses: actions/upload-artifact@v4`
    - `name: release-failure-logs`，`if-no-files-found: ignore`
    - `path`：`release-dist/acceptance-report.json` 与 `release-dist/acceptance-failure-logs/`。
    - 当 `build` 在前述任一步骤失败时运行；如果失败发生在黑盒验收之前（报告和失败日志目录都还没生成），按 `ignore` 跳过且不创建空 artifact（此时去 job 日志看失败步骤输出即可）。

### 4.3 `portable` job（Windows 绿色免安装 zip 构建与黑盒验收）

`portable` 显示名 `Build and verify Windows portable zip`，`needs: build`，`runs-on: windows-latest`，job 级 `permissions: { contents: read }`。

- **为什么要独立 Windows job**：便携包内置的是 Windows x64 的 CPython 3.11 运行时（`python.exe`、`python311.dll`、`.pyd` 与预编译依赖），必须在 Windows x64 runner 上组装与实测；放在 `needs: build` 之后可避免在 Linux 版本/tag/测试未过门时白白消耗 Windows runner 分钟数。
- **`needs: build` 的边界**：`portable` 在**另一台全新 Windows runner** 上独立执行 `build_release.py` 与 `build_portable.py`，不复用 Linux `build` 的磁盘文件。两台 runner 各自打包产生的 zip 时间戳、wheel/tgz/zip 哈希彼此不同，**不要跨 job 比 zip/wheel 哈希判断源码是否一致**；核对源码来源看同一 checkout 的 tag commit SHA（以及内部 `release-assets` 中 `manifest.json` 的 `git_sha`）。
- `tests/test_workflows.py` 断言：`portable.needs == "build"`、`portable.permissions == {"contents": "read"}`、`runs-on == "windows-latest"`，且 `python-version` 为 `'3.11'`。

步骤依次如下：

1. **`actions/checkout@v4`**（`ref: ${{ github.event_name == 'workflow_dispatch' && inputs.tag || github.ref }}`，与 `build` 相同，确保 checkout 的是目标 tag 代码）。
2. **`actions/setup-python@v5`**：`python-version: '3.11'`，`cache: pip`（`build_portable.py` 严格要求构建机为 Python 3.11，因为需要匹配 `python311.dll` 与标准库布局）。
3. **`actions/setup-node@v4`**：`node-version: '22'`，`cache: npm`。
4. **`Install dependencies`**（Windows 默认 shell `pwsh`）：

   ```powershell
   python -m pip install -e ".[dev]"
   npm ci
   ```

5. **`Build Windows portable zip`**：

   ```bash
   python tools/build_portable.py
   ```

   - 内部先运行 `tools/build_release.py`（在 Windows runner 上重新构建前端与 wheel，清空并生成 `release-dist/`），再把 `sys.base_prefix` 下的 Python 3.11 运行时复制到临时 staging 的 `TeacherDesk/runtime/`，用 `python311._pth` 把 `sys.path` 锁定在 `runtime/` 内，并用 `pip install --target runtime/Lib/site-packages` 安装 wheel 及全部运行依赖。
   - 同时生成纯 ASCII、CRLF 换行的 `Start Teacher Desk.bat` 与 UTF-8 BOM 编码的 `使用说明.txt`，压缩成 `release-dist/teacher-desk-2.0.1-win-x64-portable.zip`（版本号自动读 `pyproject.toml`）。标准库中的 `ensurepip`（内含捆绑 pip/setuptools `.whl`）、`venv`（内含嵌套 `python.exe`）以及测试/`__pycache__` 等目录均被排除，保证包内没有任何 `.whl`，也没有预建 `data/` 目录或 `.env`。
6. **`Black-box verify Windows portable zip`**：

   ```bash
   python tools/verify_portable.py --report release-dist/portable-acceptance-report.json
   ```

   - 使用 CI 同款命令，不传 `--zip`，自动定位 `release-dist/` 下唯一的 `teacher-desk-*-win-x64-portable.zip`。
   - 6 步黑盒检查（首败短路）：`archive_layout`（单 `TeacherDesk/` 根、含启动脚本与运行时、无 `.whl`、无预建 `data/`）→ `runtime_isolation`（PATH 仅 `System32` 与 Windows 根目录，无 Python/Node/venv，`sys.prefix` 与 `sys.path` 全在包内 `runtime`）→ `bat_boot_health`（用 `cmd.exe /c call "<bat>" <port>` 在包外 cwd 启动真实 `.bat`，90 秒内 `/health` 200）→ `http_spa_auth`（admin/teacher1 登录、7 个 admin 接口 200、`teacher1` 访问 `/api/users` 403、`/openapi.json` 200、教师端 4 页与家长端 `/parent/` 3 页 HTML 及资产全 200 且家长端资源前缀正确、未知 API 返回 JSON 404）→ `sqlite_data_files`（`data/ddclass.db` 与 `data/.env` 生成、`SECRET_KEY` ≥32 字符、SQLite 只读连接表数 ≥20 且初始用户存在、包外无 `.env`/`.db` 泄漏）→ `restart_persistence`（杀掉进程树确认端口释放后二次启动，`data/.env` 的 `SECRET_KEY` 完全不变且 admin 登录与 `/api/auth/me` 正常）。
   - 报告写入 `release-dist/portable-acceptance-report.json`（含 `success`、`summary` 计数与 6 个 check 明细；`SECRET_KEY`、密码和 JWT 均经脱敏）。验收在系统临时目录解压运行，成功且未传 `--keep-work-dir` 时自动清理工作目录；**该报告只作 CI 门禁与排错，不上传到 GitHub Release 公开附件页**（Release 页面公开的是 Linux `build` 的 `acceptance-report.json`）。
7. **`Stage portable upload directory`**（显式 `shell: bash`，使用 runner 自带 Git Bash）：

   ```bash
   set -euo pipefail
   mkdir -p release-portable-upload
   cp release-dist/teacher-desk-*-win-x64-portable.zip release-portable-upload/
   python -c "from pathlib import Path; z=sorted(Path('release-portable-upload').glob('*.zip')); assert len(z)==1, z; assert not list(Path('release-portable-upload').glob('*.whl'))"
   ```

   - 目录 `release-portable-upload/` 建在仓库工作区根（不在 `release-dist/` 下），只放 1 个便携 zip；Python 断言再次保证 zip 恰好 1 个且目录内无 `.whl`。
8. **`Upload portable zip artifact`**：`uses: actions/upload-artifact@v4`（隐式 `success()`），`name: release-portable`，`if-no-files-found: error`，`path: release-portable-upload/`（artifact 根即单个 zip 文件）。
9. **`Upload portable verification failure logs`**：`if: ${{ failure() }}`，`name: portable-failure-logs`，`if-no-files-found: ignore`，`path` 为 `release-dist/portable-acceptance-report.json` 与 `release-dist/portable-failure-logs/`（后者由验收器在失败时把脱敏后的 `portable-bat.log` 复制到报告同级目录）。

### 4.4 `publish` job（最小写权限、白名单收敛与幂等发布）

`publish` 显示名 `Publish GitHub Release`，`needs: [build, portable]`，`runs-on: ubuntu-latest`，`permissions: { contents: write }`。

- **`needs: [build, portable]` 保证了什么**：只有 Linux `build`（版本/tag 校验、pytest 与 55% 覆盖率线、前端 i18n/typecheck/coverage/build、内部打包、wheel 7 步黑盒验收）和 Windows `portable`（便携 zip 构建、6 步黑盒验收、staging 断言）**都成功**后，`publish` 才会运行。任一上游失败或被跳过，`publish` 均不执行，不会把未经完整验收的产物推到 Release 页。
- **job 级 `permissions` 是覆盖而非合并**：`publish` 的 `GITHUB_TOKEN` 只有 `contents: write` 一项权限，其余未列出的权限全部降为 `none`。全仓 workflow 中 `contents: write` 只出现在 `publish` 这一处。
- `tests/test_workflows.py` 断言：`publish.needs == ["build", "portable"]`，`publish.permissions == {"contents": "write"}`，`jobs` 集合恰好是 `{"build", "portable", "publish"}`，且拥有 `contents: write` 的 job 列表恰好只有 `["publish"]`。

步骤依次如下：

1. **`actions/checkout@v4`**（带 `ref: ${{ github.event_name == 'workflow_dispatch' && inputs.tag || github.ref }}`）：
   - 三个 job 都显式 checkout 同一个目标 tag。`publish` checkout 有两个用途：一是让 `gh` CLI 从当前目录的 git remote 推断目标仓库 `<owner>/<repo>`；二是第 4 步需要导入 checkout 出来的 `tools/build_release.py` 中的纯标准库函数 `build_sha256sums_text`。
2. **`Download internal acceptance outputs`**（`actions/download-artifact@v4`）：
   - 下载 `name: release-assets` 到 `path: internal-assets`。
   - `internal-assets/` 里有内部 7 文件（whl、2 tgz、验收 zip、`SHA256SUMS.txt`、`manifest.json`、`acceptance-report.json`），**它们不会直接全部上传 Release**：`publish` 只从中复制 `acceptance-report.json` 一份。
3. **`Download verified Windows portable zip`**（`actions/download-artifact@v4`）：
   - 下载 `name: release-portable` 到 `path: upload`。
   - 下载后 `upload/` 里只有 1 个文件：`teacher-desk-<版本>-win-x64-portable.zip`。该 `upload/` 目录就是最终公开上传目录。
4. **`Stage public release assets (allowlist only)`**（ubuntu 自带 Python，env 设 `PYTHONPATH: ${{ github.workspace }}`）：
   - 执行 `cp internal-assets/acceptance-report.json upload/acceptance-report.json`，再运行内嵌 Python：
     - 收集 `upload/` 下除 `SHA256SUMS.txt` 外的全部文件字节，断言**恰好 2 个条目**（1 个 `*-win-x64-portable.zip` + `acceptance-report.json`）；
     - 调用 `tools.build_release.build_sha256sums_text(entries)` 并用 `write_bytes(...encode("utf-8"))` **重新生成公共 `upload/SHA256SUMS.txt`**（显式 LF 字节写入，不走文本模式换行转换，即使将来换到 Windows 跑 staging 也不会产生 CRLF）。
   - 注意区分两个 `SHA256SUMS.txt`：`internal-assets/SHA256SUMS.txt` 是本地/内部构建清单（覆盖 5 个内部文件），而 Release 页面上的公共 `upload/SHA256SUMS.txt` **只覆盖 2 个文件**（便携 zip 与 `acceptance-report.json`），排除清单自身。普通用户只下载便携 zip 时也可在 `SHA256SUMS.txt` 中找到该 zip 的哈希单独比对。
5. **`Generate public release notes`**（ubuntu 自带 Python，env 传入 `RELEASE_TAG` 与 `REPO_URL`）：
   - 生成面向普通用户的中文 `release-notes.md` 到**工作区根目录**（`Path("release-notes.md")`，**不在 `upload/` 内**，因此绝不会被当成附件上传）。
   - notes 内容固定包含：绿色免安装版说明（无需 Python/Node/数据库）、3 个附件各自用途、Windows 10/11 解压与双击 `Start Teacher Desk.bat` 步骤（说明纯英文窗口提示为兼容性设计）、`http://localhost:8001/` 与 `/parent/` 入口、自定义端口 `"Start Teacher Desk.bat" 8002`、初始账号与改密提醒、`data` 目录数据保存/备份/升级方式、CHANGELOG 链接。
6. **`Verify SHA256 checksums`**：
   - `working-directory: upload`，`run: sha256sum -c SHA256SUMS.txt`。
   - 输出应为 **2 行 `OK`**（便携 zip 与 `acceptance-report.json`），全部通过才继续，验证跨 runner 下载与公共清单自洽。
7. **`Create or update GitHub Release (idempotent, public allowlist)`**：
   - `working-directory: upload`
   - env：
     - `GH_TOKEN: ${{ github.token }}`（平台自动生成的临时安装令牌，只在本 job 生命周期有效，不需要仓库 Secrets）
     - `TAG: ${{ github.event_name == 'workflow_dispatch' && inputs.tag || github.ref_name }}`
     - `NOTES_FILE: ${{ github.workspace }}/release-notes.md`（绝对路径，不受 `working-directory: upload` 影响）
   - 脚本：

     ```bash
     if gh release view "$TAG" >/dev/null 2>&1; then
       echo "Release $TAG exists; preserving existing title/notes, reconciling assets"
     else
       gh release create "$TAG" --title "Teacher Desk $TAG" --notes-file "$NOTES_FILE"
     fi
     gh release view "$TAG" --json assets --jq '.assets[].name' | while IFS= read -r name; do
       if [ -n "$name" ] && [ ! -f "$name" ]; then
         echo "Removing non-public release asset: $name"
         gh release delete-asset "$TAG" "$name" --yes
       fi
     done
     gh release upload "$TAG" ./* --clobber
     ```

   逐段设计理由与运维注意点：

   - **Release 不存在 → 创建**：`gh release create "$TAG" --title "Teacher Desk $TAG" --notes-file "$NOTES_FILE"` 写入固定标题（如 `Teacher Desk v2.0.1`）与面向普通用户的中文 notes，**不使用 `--generate-notes`**（避免英文 commit 列表对普通用户造成干扰，也不依赖 GitHub 自动生成说明的格式）。`create` 不带附件参数，先建对象再统一处理附件，便于失败后原地重跑恢复。`gh release create` 未传 `--prerelease`，预发布 tag 如需标记 Pre-release 请发布后执行 `gh release edit "$TAG" --prerelease`。
   - **Release 已存在 → 保留原标题与 notes**：只打印提示，不重新执行 `--notes-file` 覆盖。好处是你在网页上手工修改过的说明在重跑 `publish` 时不会被冲掉；代价是**修改仓库内 notes 生成逻辑或想刷新已存在 Release 的说明时，需手动执行 `gh release edit "$TAG" --notes-file release-notes.md`（在仓库根、未下载同名文件覆盖时）或在网页编辑**。若希望更新已存在 Release 的说明，不要在未确认覆盖风险时对包含人工修改的 Release 盲目执行。
   - **白名单收敛（`delete-asset`）**：列出 Release 当前全部远端资产名，凡是不在 `upload/` 目录本地文件集合中的名字，一律 `gh release delete-asset "$TAG" "$name" --yes` 删除。
     - 对从旧版 `release.yml` 迁移过来的 Release（例如曾含 `.whl`、`.tgz`、内部验收 zip、`manifest.json` 的 Release），重跑 `publish` 会自动把非白名单旧附件清掉，收敛为干净的 3 个公开附件。
     - **副作用**：如果你在该 Release 页面手工上传过其它文件（如 PDF 手册、额外平台安装包），重跑 `publish` 也会把它们当作非白名单文件一并删除。手工补充的非白名单文件请放在文档说明链接指向的位置，不要放在该 workflow 管理的 Release 上。
   - **统一上传附件**：`gh release upload "$TAG" ./* --clobber` 把 `upload/` 下的 3 个非隐藏文件（便携 zip、公共 `SHA256SUMS.txt`、`acceptance-report.json`）逐个覆盖上传。
   - **非原子替换提醒**：`delete-asset` 与 `--clobber` 上传是按文件逐个执行的，不是原子事务；且每次重新构建 zip 字节与哈希都会变化。下载者应在 `publish` 完成（Release run 整体 success）后一次性下载同批文件校验，不要在 `publish` 执行中途下载。若上一次 `publish` 中途失败，重新运行 `publish`（Re-run failed jobs）即可按白名单收敛并补齐同一批 3 个文件。
   - **不可变 Release（Immutable Releases）限制**：若仓库启用了 GitHub Immutable Releases，已发布 Release 的附件禁止覆盖或删除——`delete-asset` 与 `--clobber` 都会被平台拒绝（返回 403/422）。此时**不要强删重传**，应按不可变原则发布新的 PATCH 版本 tag。

---

## 5. 为什么不需要 PyPI 或 npm registry secrets

本项目的发版渠道只有两处：**GitHub Actions artifacts**（CI 快照与中间交接）和 **GitHub Releases**（对外正式附件）。工作流里没有任何向包注册表（PyPI、npm registry）发布包的步骤，因此不需要 `PYPI_API_TOKEN`、`TWINE_PASSWORD`、`NODE_AUTH_TOKEN`、`NPM_TOKEN` 等任何 registry secret：

1. **Python wheel 不发 PyPI**
   - 流水线只用 `python -m build --wheel --no-isolation` 本地构建 wheel，然后放进验收 zip 或 Release 附件；没有 `twine upload`、`pypa/gh-action-pypi-publish` 或 OIDC Trusted Publishing 配置。
   - 用户安装方式是 `pip install <下载的 wheel 路径>`（见[打包产物与黑盒验收](./packages-and-acceptance.md)）。
2. **npm `.tgz` 不发 npm registry**
   - 流水线只用 `npm pack <staging目录>` 在本地打出两个 `.tgz` 附件，通过本地文件路径安装（`npm install /path/to/teacher-desk-web-2.0.0.tgz`）。
   - 两个 `.tgz` 的包名是 `@teacher-desk/web` 和 `@teacher-desk/parent`，是面向本地 tarball 交付的标识（不依赖公共 npm 上是否已注册 `@teacher-desk` scope）。
   - 源码 monorepo 里的 `apps/web`、`apps/parent`、`packages/ui`、`packages/shared`、`packages/i18n` 以及根 `package.json` 都带 `"private": true`；其中共享包（`packages/*`）的入口直接指向 `./src/index.ts`（TypeScript 源码，供 Vite 在构建应用时内联编译打包），根本不适合作为独立编译后包发布到 npm。
3. **结构测试硬性禁止引入 `secrets.`**
   - `tests/test_workflows.py` 明确断言：
     - CI 每个 step 序列化后 `assertNotIn("secrets.", ...)`；
     - `release.yml` 全文 `assertNotIn("secrets.", text)`。
   - 因此如果有人往 workflow 里加 `${{ secrets.NPM_TOKEN }}` 或 `${{ secrets.GITHUB_TOKEN }}`，`pytest` 中的 `WorkflowTests` 会立刻失败（`CI should not rely on secrets` / `release.yml` 全文断言失败）。认证只使用 `github.token` 上下文（即自动生成的 `GITHUB_TOKEN` 值，不经过 `secrets.` 上下文字符串）。

---

## 6. fork / PR 权限模型与 `GITHUB_TOKEN` 安全边界

### 6.1 为什么 fork PR 能跑测试和上传 artifact，却碰不到写权限和 secrets

- **不使用 `pull_request_target`**：
  - `pull_request_target` 的设计场景是“安全地处理 fork PR 的元数据”（如打 label、评论），它会在**基础仓库上下文**中运行、拿到可写的 `GITHUB_TOKEN` 并**能读取仓库 secrets**；如果在 `pull_request_target` 里 checkout 并构建 fork 提供的代码，等于让陌生人在你仓库里执行任意脚本盗取写权限 token——这是典型的 CI 供应链漏洞模式。
  - 本项目只用 `pull_request` 跑 PR 代码：运行的是 PR 代码的预合并提交，fork PR 下 `GITHUB_TOKEN` 被 GitHub 强制只读（即使 YAML 写 write 也会降级为 read），且 fork PR **拿不到仓库 secrets**（本项目也不引用任何 secrets）。仓库主动再声明顶层 `permissions: { contents: read }`，同源 PR、分支 push 同样只有只读权限。
- **为什么 `contents: read` 下 `upload-artifact@v4` 和 `download-artifact@v4` 仍然正常工作**：
  - 这两个 Action 与 GitHub Actions 产物服务通信使用的是 runner 在运行时注入的**专用 Actions Runtime Token**（运行时临时令牌），而不是 GitHub REST API 的 `GITHUB_TOKEN` 仓库权限。
  - 因此把 `GITHUB_TOKEN` 限制到 `contents: read` 只禁止它调 REST API 改仓库内容/发 Release，**完全不阻碍**在同一 workflow run 内上传测试报告和下载 `release-assets`。
- **写权限 `contents: write` 只出现在 `publish` job**（见下表对比）：

| 维度 | `CI`（含 `backend`/`frontend`/`package`） | `Release` 的 `build` / `portable` | `Release` 的 `publish` |
| --- | --- | --- | --- |
| 触发事件 | `push` 到 `main`、`pull_request`（含 fork PR）、手动 dispatch | `push` tag `v*`、手动 dispatch（`portable` 还要求 `build` 成功） | 仅 `needs: [build, portable]` 全部成功后被调用（继承触发 Release 的事件，不直接响应 `pull_request`） |
| `GITHUB_TOKEN` 权限 | `contents: read` | `contents: read`（job 显式声明） | `contents: write`（job 显式声明，且仅此一项） |
| 是否执行仓库源码构建脚本 / 测试 / pip / npm 代码 | **会**（pytest、vite build、build_release.py 等） | **会**（`build` 跑测试与 `build_release.py`；`portable` 在 Windows 跑 `build_portable.py` 与 `verify_portable.py`） | **不跑测试、打包或安装依赖**——只运行 `checkout`、`download-artifact`、内嵌 Python（staging 步骤导入 checkout 的 `tools/build_release.py` 中纯标准库函数 `build_sha256sums_text` 生成公共哈希清单，以及生成 notes 文本）、平台自带 `sha256sum` 和 `gh release view/create/delete-asset/upload` |
| 是否引用 `GH_TOKEN` / `github.token` | 不引用 | 不引用 | 仅在最后发布一步设 `GH_TOKEN: ${{ github.token }}` 供 `gh` 使用（notes 生成与 staging 步骤只有普通非密钥 env） |
| fork PR 能否触达 | 能触达（但 token 只读、无 secrets） | **不能**（`release.yml` 无 `pull_request` 触发器） | **不能**（既不响应 PR，也只消费已通过验收的 `release-assets` 与 `release-portable`） |

这套设计的核心思想是**“不可信代码运行的构建 job 一律无写权限；有写权限的 `publish` 只接触已验收产物与白名单纯函数”**：

- 跑 pytest、`pip install`、`npm ci`、`vite build`、`build_release.py`、`build_portable.py` 的 job 都有潜在执行第三方包或仓库脚本的能力，所以给只读 token、不给 secrets，即使代码有恶意也改不了仓库和 Release。
- `publish` 拥有 `contents: write` 能发 Release，但它下载的是已经通过 `build` 与 `portable` 各自门禁验收的 artifact，不执行 `pip/npm` 安装、不运行构建脚本或测试；它执行的 Python 只是内嵌的 staging/notes 字符串与哈希计算逻辑（其中 `build_sha256sums_text` 来自同一 tag 检出的 `tools/build_release.py` 纯标准库函数）——即便有人在某分支塞了恶意 `setup.py` 或构建脚本，它也不会在 `publish` 里被构建流程执行，拿不到 `publish` 的写 token。
- `GH_TOKEN: ${{ github.token }}` 使用的是每个 job 临时生成、随 job 结束自动吊销的令牌（不是长期有效的个人访问令牌 PAT），泄露风险窗口被限制在单个 job 运行期内。而写操作触发条件受 tag push 权限（谁能往远端推 `v*` tag）和 `workflow_dispatch` 权限（谁对仓库有写权限能手动触发 workflow）双重把关——这两者本身就需要仓库写权限的人操作，fork 外部贡献者无法触发 Release。

### 6.2 仓库设置与平台限制注意事项

- **仓库 Actions Workflow permissions 设置**：路径 `Settings` → `Actions` → `General` → **Workflow permissions**。
  - 工作流 YAML 里的显式 `permissions:` 块会按声明覆盖 job 默认权限，但若组织/企业层面通过策略强制把 `GITHUB_TOKEN` 上限锁死为只读，或仓库/企业禁用了 Actions 写 Release，仍会在 `gh release create`/`upload` 时报 `HTTP 403`（`Resource not accessible by integration` 或 `Forbidden`）。
  - 排查顺序：先看报错步骤是否就是 `Create or update GitHub Release (idempotent, public allowlist)`（在 `build` 里报 403 基本不是 token 权限问题，因为 `build` 不调用写 Release API）；再看组织/仓库 Actions 权限策略、仓库 Rulesets（`Settings` → `Rules` → `Rulesets`）是否禁止 `github-actions[bot]` 创建/修改 tag 或 release 目标 ref、以及仓库是否启用了 **Immutable releases（不可变 Release）**。
- **关于 Immutable releases 与 `--clobber` / `delete-asset`**：如果仓库启用了不可变 Release 策略（发布后的 Release 禁止再修改/删除附件），那么重跑时清理非白名单附件的 `gh release delete-asset` 与覆盖附件的 `gh release upload --clobber` 都会被平台拒绝（403/422）。此时不能强行覆盖已公开资产，应按不可变发布原则**发布新的 PATCH 版本 tag**（详见[版本管理与发布](./versioning-and-releases.md)）。当前仓库默认流程按普通 GitHub Release（允许 `--clobber`）设计。

---

## 7. 本地复现 CI / Release 各步骤（Windows PowerShell 与 bash 对照）

### 7.1 本地复现前的三条纪律

1. **同一工作区严禁并发跑多个 pytest**：`tests/conftest.py` 会强制删建 `tests/_test.db`。本地复现时 `backend`、`frontend`、`package` 可以串行做，但不要把 CI 的并行 matrix 原样在本机一个目录里并发执行。
2. **打包与黑盒验收会占用构建目录一段时间**：`build_release.py` 运行期间会临时改写 `apps/web/dist`、`apps/parent/dist` 和 `app/static/`（正常或异常结束都会在 `finally` 恢复 `dist` 并清理本次嵌入的 `app/static/`）。本地跑打包前请让 `npm run dev` 的三个开发进程先停掉（避免开发服务器同时读写 `dist` 或触发文件监听混乱），跑完再启动开发环境。
3. **验收器本地默认自动定位唯一验收 zip，多 zip 时需显式传 `--zip`**：如[打包产物与黑盒验收](./packages-and-acceptance.md) 7.3 节所述，在仓库根刚构建完只有一个 `teacher-desk-*-acceptance.zip` 时，裸跑 `python tools/verify_package.py --report release-dist/acceptance-report.json` 会自动选中该 zip（不会把平铺的 `release-dist/` 误判为 bundle）。若候选目录中残留多个版本的验收 zip，脚本会报 `Multiple acceptance zips found` 拒绝静默选错，此时显式传 `--zip <目标 zip>` 即可。

### 7.2 复现 CI `backend` job（两版本矩阵改为本地一次或分环境跑）

Linux / macOS / Windows Git Bash：

```bash
python -m venv .venv
source .venv/bin/activate            # Windows Git Bash 用：source .venv/Scripts/activate
python -m pip install -e ".[dev]"

pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-fail-under=55 --cov-report=xml:coverage-backend.xml --cov-report=term-missing
echo "backend pytest exit code: $?"
```

Windows PowerShell（PowerShell 中 `-e ".[dev]"` 务必加双引号防止 `[` `]` 被当通配符解析）：

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"

pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-fail-under=55 --cov-report=xml:coverage-backend.xml --cov-report=term-missing
Write-Host "backend pytest exit code: $LASTEXITCODE"
```

- 若本机默认 `python` 是 3.11，想测 3.10 兼容性请另建一个 Python 3.10 的虚拟环境单独跑同一命令（不要在同一 `.venv` 里切解释器）。
- 查看测试报告：根目录 `junit-backend.xml`、覆盖率 XML `coverage-backend.xml`。

### 7.3 复现 CI `frontend` job

bash（用 `&&` 串接严格模拟 CI `bash -e` 首错即停）：

```bash
npm ci
python -m pip install -e ".[dev]"
npm run check:versions && npm run check:docs && npm run i18n:check
npm run typecheck
npm run test:coverage
npm run build
```

PowerShell（PowerShell 7+ 支持 `&&`；若用 Windows PowerShell 5.1 不支持 `&&`，请逐行执行并检查 `$LASTEXITCODE`）：

```powershell
npm ci
python -m pip install -e ".[dev]"
npm run check:versions; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run check:docs; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run i18n:check; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run typecheck
npm run test:coverage
npm run build
```

补充：

- CI 中的 `npm run check:docs` 已经包含 `--check-backticks`，与本地执行完全一致（见 2.3 节）。
- 如果 `check:versions` 挡住了 `check:docs` 让你看不到文档问题，本地把三条分开跑即可。
- `npm run test:coverage` 后查看 `junit-frontend.xml` 与 `coverage/index.html`（浏览器直接打开本地文件即可，不需要起 HTTP 服务器）。

### 7.4 复现 CI `package` job 与 Release staging 校验

bash：

```bash
python tools/build_release.py
python tools/verify_package.py --zip release-dist/teacher-desk-2.0.1-acceptance.zip --report release-dist/acceptance-report.json

# 模拟 Release 的 Stage flat release upload directory（内部交接 staging）（Linux/macOS/Git Bash 自带 sha256sum 与 cp）
mkdir -p release-dist/upload
cp release-dist/*.whl release-dist/*.tgz release-dist/*.zip release-dist/SHA256SUMS.txt release-dist/manifest.json release-dist/acceptance-report.json release-dist/upload/
(cd release-dist/upload && sha256sum -c SHA256SUMS.txt)
```

Windows PowerShell（Windows 无内置 `cp`/`sha256sum` 命令，用 `Copy-Item` + `Get-FileHash` 等价复现）：

```powershell
python tools/build_release.py
if ($LASTEXITCODE -ne 0) { throw "build_release failed" }

python tools/verify_package.py --zip release-dist/teacher-desk-2.0.1-acceptance.zip --report release-dist/acceptance-report.json
if ($LASTEXITCODE -ne 0) { throw "verify_package failed (see release-dist/acceptance-failure-logs)" }

# 模拟 Release staging（先确保 release-dist/upload 是干净的新目录）
New-Item -ItemType Directory -Force -Path release-dist/upload | Out-Null
Copy-Item release-dist/*.whl, release-dist/*.tgz, release-dist/*.zip -Destination release-dist/upload/
Copy-Item release-dist/SHA256SUMS.txt, release-dist/manifest.json, release-dist/acceptance-report.json -Destination release-dist/upload/

# 在 staging 目录内校验顶层 SHA256SUMS.txt 的 5 个条目
Push-Location release-dist/upload
try {
    $bad = 0
    Get-Content .\SHA256SUMS.txt -Encoding UTF8 | ForEach-Object {
        if ($_ -match '^([0-9a-fA-F]{64})\s+\*?(.+)$') {
            $name = $Matches[2].Trim()
            $actual = (Get-FileHash -LiteralPath $name -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($actual -ne $Matches[1].ToLowerInvariant()) { Write-Error "Mismatch: $name"; $bad++ } else { Write-Host "OK: $name" }
        }
    }
    if ($bad -gt 0) { throw "$bad checksum mismatch(es)" }
} finally {
    Pop-Location
}
```

#### 在 Windows 本地复现 `portable` job 与 `publish` 公共清单校验

需要 Windows x64 与 Python 3.11（本机 `python --version` 必须为 3.11.x）。推荐顺序如下，避免重复打包或清掉刚生成的验收报告：

```powershell
# 1) build_portable.py 内部已调用 build_release.py 生成 wheel/tgz/验收 zip 和便携 zip（并清空重建 release-dist/）
python tools/build_portable.py
if ($LASTEXITCODE -ne 0) { throw "build_portable failed" }

# 2) 两个验收器都只往 release-dist/ 写报告，不会清空目录（可任选其一或都跑）
python tools/verify_package.py --report release-dist/acceptance-report.json
if ($LASTEXITCODE -ne 0) { throw "verify_package failed" }
python tools/verify_portable.py --report release-dist/portable-acceptance-report.json
if ($LASTEXITCODE -ne 0) { throw "verify_portable failed (see release-dist/portable-failure-logs)" }
```

如需在本地模拟 `publish` 的公共 staging 与公共 `SHA256SUMS.txt`（需要 Git Bash 的 `sha256sum` 或自行用 `Get-FileHash` 核对 2 项）：公开文件集合为「便携 zip + 上面生成的 `release-dist/acceptance-report.json`」，公共 `SHA256SUMS.txt` 只列这 2 个文件的哈希，与本地 `release-dist/SHA256SUMS.txt`（5 项内部文件）不是同一份清单。

### 7.5 本地复现 Release 的 tag 校验步骤（模拟 GitHub 环境变量，不碰 git）

Release 的 tag 校验分两层：bash 正则 `^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$` 和 `sync_or_check_version.py --check --tag`。

先用脚本 CLI 直接验证（当前 `pyproject.toml` 版本为 `2.0.1`）：

```bash
# 应通过，输出 "Version and CHANGELOG checks OK"，退出码 0
python scripts/sync_or_check_version.py --check --tag v2.0.1

# 故意传不匹配 tag：预期失败！stderr 输出 "ERROR: tag 'v9.9.9' does not match expected tag 'v2.0.1'"，退出码 1
python scripts/sync_or_check_version.py --check --tag v9.9.9
echo "expected-failure exit code (should be 1): $?"
```

PowerShell 对应：

```powershell
python scripts/sync_or_check_version.py --check --tag v2.0.1
Write-Host "ok exit: $LASTEXITCODE"   # 0

python scripts/sync_or_check_version.py --check --tag v9.9.9
Write-Host "mismatch exit: $LASTEXITCODE"   # 1（预期内失败）
```

再模拟 GitHub Actions 自动注入的 `GITHUB_REF_TYPE` / `GITHUB_REF_NAME` 环境变量（不传 `--tag` 时脚本自己读这两个变量）：

- **bash 用子 shell `( ... )` 隔离，变量绝不泄漏到当前终端，无需手动清理**：

  ```bash
  (
    export GITHUB_REF_TYPE=tag
    export GITHUB_REF_NAME=v2.0.0
    python scripts/sync_or_check_version.py --check
  )

  (
    export GITHUB_REF_TYPE=tag
    export GITHUB_REF_NAME=v9.9.9
    python scripts/sync_or_check_version.py --check
    echo "subshell exit for v9.9.9: $?"   # 预期 1
  )

  # 验证 --tag 显式参数优先于环境变量：下面环境变量虽是 v9.9.9，但 --tag v2.0.0 会覆盖检测目标，应通过
  (
    export GITHUB_REF_TYPE=tag
    export GITHUB_REF_NAME=v9.9.9
    python scripts/sync_or_check_version.py --check --tag v2.0.0
  )
  ```

- **PowerShell 用 `try/finally` 保证清理环境变量**：

  ```powershell
  try {
      $env:GITHUB_REF_TYPE = 'tag'
      $env:GITHUB_REF_NAME = 'v2.0.0'
      python scripts/sync_or_check_version.py --check
      Write-Host "env v2.0.0 exit: $LASTEXITCODE"

      $env:GITHUB_REF_NAME = 'v9.9.9'
      python scripts/sync_or_check_version.py --check
      Write-Host "env v9.9.9 exit (expect 1): $LASTEXITCODE"

      # 非 tag 事件（如分支 push）即使 GITHUB_REF_NAME 不等于版本也不触发 tag 检查
      $env:GITHUB_REF_TYPE = 'branch'
      $env:GITHUB_REF_NAME = 'main'
      python scripts/sync_or_check_version.py --check
      Write-Host "branch event exit (expect 0): $LASTEXITCODE"
  } finally {
      Remove-Item Env:GITHUB_REF_TYPE -ErrorAction SilentlyContinue
      Remove-Item Env:GITHUB_REF_NAME -ErrorAction SilentlyContinue
  }
  ```

bash 正则本地测试（Git Bash / Linux bash）：

```bash
for t in v2.0.0 v2.1.0-rc.1 2.0.0 v2.0 v2.0.0+build.1 vfoo; do
  if [[ "$t" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
    echo "PASS regex: $t"
  else
    echo "FAIL regex: $t"
  fi
done
```

预期 `v2.0.0`、`v2.1.0-rc.1` 通过正则，其余四个全部不通过（其中 `v9.9.9` 虽能过正则，但过不了 `--tag` 版本一致性比对）。

### 7.6 不加载 `conftest.py`、不碰测试 DB 的纯结构与单元测试

修改 workflow、打包纯函数、验收器辅助函数或文档后，不想触发 pytest 对 `tests/_test.db` 的独占重建时，可以直接运行标准库 `unittest`：

```bash
# 方式一（推荐，仓库根作为模块搜索路径加入 sys.path）：
python -m unittest tests.test_workflows tests.test_packaging_tools -v
```

- `tests/test_workflows.py`（3 个测试）：解析 `.github/workflows/ci.yml` 与 `release.yml`（自定义 `GitHubActionsLoader` 继承 `yaml.SafeLoader` 并使用 YAML 1.2 布尔规则，需已安装 `.[dev]`），断言 CI/Release 触发器、最小权限、`concurrency`、`always()`/`success()` 上传守卫、不含 `secrets.`、Release 幂等发布命令与无版本硬编码的验收自动定位命令等结构契约；第 3 个测试 `test_release_publish_inline_python_scripts_execute` 在临时目录用 Python 子进程原样执行 `publish` 的两段 `python - <<'PY'` 内嵌 Python（显式传 `PYTHONPATH` 指向仓库根以导入 `tools/build_release.py` 的 `build_sha256sums_text`），实测公共 staging 幂等、纯 LF 2 项 `SHA256SUMS.txt` 哈希正确、无内部 wheel 混入且 `release-notes.md` 生成在 `upload/` 之外。
- `tests/test_packaging_tools.py`（25 个测试）：测试 `build_release` 的 staging `package.json` 工厂、SHA-256 清单生成与校验（含篡改检测、自引用拒绝）、`manifest.json` 一致性、`verify_package` 的脱敏与报告不含密码/token、相对路径解析与清理顺序，以及 `build_portable`（纯 ASCII CRLF 启动脚本、忽略 `ensurepip`/`venv` 与缓存、`._pth` 内容、中文使用说明版本插值）和 `verify_portable`（zip 定位 0/1/多候选分支、`cmd.exe /c call` 命令拼装、仅系统目录 PATH 的最小干净环境、报告脱敏与 summary 计数）等纯逻辑。内部全部使用 `tempfile` 临时目录和 `unittest.mock`（`test_cwd_restored_before_cleanup_and_report_written` 把 `run_check` mock 掉了，不会真的跑 pip/npm/起服务），自动清理临时目录。
- 这两个文件底部都有 `if __name__ == "__main__": unittest.main()`，其中：
  - `python tests/test_workflows.py` 可以直接这样运行成功（测试模块顶层不 import `tools` 包，内嵌脚本子进程由测试显式设置 `PYTHONPATH` 指向仓库根，不依赖当前工作目录）；
  - **`python tests/test_packaging_tools.py` 直接以文件路径运行会报 `ModuleNotFoundError: No module named 'tools'`**——因为直接运行脚本时 Python 把 `sys.path[0]` 设为脚本所在的 `tests/` 目录，仓库根不在 `sys.path` 里，而 `tools` 是仓库根下的目录（无 `__init__.py`，靠命名空间包从根导入）。解决办法就是用上面的 `python -m unittest tests.test_packaging_tools`（`-m` 会把当前目录仓库根放进 `sys.path`），或者显式设置 `PYTHONPATH`（PowerShell 临时 `$env:PYTHONPATH='.'`，bash 用 `(PYTHONPATH=. python tests/test_packaging_tools.py)`）后再以文件方式运行。以上两种 `unittest` 方式都**不会**导入 `tests/conftest.py`、不会创建或修改 `tests/_test.db`（已在当前仓库实测验证 `test.db` 修改时间不变）。

对比之下，`tests/test_packaging_manifest.py` 和 `tests/test_docs_and_versions.py` 用的是 `pytest.mark.parametrize` 等 pytest 特性，**必须**通过 `pytest tests/test_packaging_manifest.py` 或 `pytest tests/test_docs_and_versions.py` 运行（届时按正常 pytest 纪律运行，加载 `conftest.py` 并独占测试 DB，不与其他 pytest 并发）。

---

## 8. 常见 CI / Release 失败排查

### 8.1 `npm ci` 报 `EUSAGE` / lock 文件不同步

典型日志：

```text
npm ERR! code EUSAGE
npm ERR! The `npm ci` command can only install with an existing package-lock.json or npm-shrinkwrap.json ...
npm ERR! Invalid: lock file's vite@... does not satisfy vite@...
npm ERR! Missing: ... from lock file
```

- **原因**：改了某个 workspace 的 `package.json`（增删依赖、改依赖版本范围）却忘了在根目录同步 `package-lock.json`，或者手动改了 `package.json` 的 `version` 而 lock 里 `packages[""].version` / workspace 条目 `version` 还是旧值（后者 `npm ci` 某些版本不一定报，但 `check:versions` 会报）。
- **修复（本地有权限修改 lock 的开发者执行）**：
  - 在**仓库根目录**运行 `npm install`（或只同步 lock 不装包：`npm install --package-lock-only`），生成与所有 workspace 清单一致的新 `package-lock.json`；
  - **严禁**进入 `apps/web`、`apps/parent`、`packages/*` 子目录单独跑 `npm install`——那会在子目录生成多余的子 lock 文件并破坏单一 workspace lock 契约（`tests/test_packaging_manifest.py` 断言 5 个 workspace 目录下都不存在各自的 `package-lock.json`）；
  - 提交更新后的 `package-lock.json` 后重推，CI 的 `npm ci` 即恢复通过。

### 8.2 `Check versions, docs and i18n` 步骤失败

这个 step 把 `check:versions`、`check:docs`、`i18n:check` 放在同一个 `bash -e` 块里，**只显示第一个失败的命令**。下载日志后按顺序定位：

1. **失败在 `npm run check:versions`**（输出 `Version/CHANGELOG check FAILED (N error(s))`）：
   - 看 stderr 里 `ERROR: ...` 的具体行（脚本一次收集全部错误，不只报第一条）：
     - `version mismatch: ... != pyproject version ...` → 按报错 label 把对应 `package.json` 或 `app/__init__.py` 的 `__version__` 改成与 `pyproject.toml` `project.version` 一致；lock 报错则用 `npm install --package-lock-only` 同步 `package-lock.json`。
     - `CHANGELOG` 相关错误：严格按 `scripts/sync_or_check_version.py` 规则修复（见[版本管理与发布](./versioning-and-releases.md)完整规则与示例）：
       - 首段必须是 `## [Unreleased]` 且内容为空（去掉 HTML 注释后没有任何非空字符，**连空的 `### Added` 子标题也不能留**）；
       - 当前版本段标题必须是 `## [<版本号>] - YYYY-MM-DD`（必须带 ` - 日期`）；
       - 各版本段按 SemVer **严格降序**（正式版 `2.1.0` 排在预发布 `2.1.0-rc.1` **上方**；段名不能重复）；
       - 当前版本段的 `### Added`、`### Changed`、`### Removed`、`### Security` **四个类别中至少一个**下面要有 `- ` 或 `* ` 的非空列表项（**只写 `### Fixed` 会失败**！）；
       - 文件末尾从第一条链接定义行（形如 `[label]: https://...`）开始为链接块，链接块之后**只能有空行和链接定义行**——不能在链接块后面再放旧的版本 section、正文段落或 `<!-- -->` HTML 注释，也不能有围栏代码块；
       - 链接块里必须包含 `[Unreleased]: ...` 和 `[<当前版本>]: ...` 两条 label 定义。
2. **失败在 `npm run check:docs`**（`Doc check FAILED`）：
   - `broken relative link`：相对链接指向的文件不存在。检查是否用了错误的 `../` 层级（`docs/delivery/*.md` 链到 `docs/README.md` 用 `../README.md`，链到仓库根 `README.md` 用 `../../README.md`），或者链到了已被删除/待删除的旧文档。
   - `missing backtick repo path`：反引号里的路径以 `app/`、`apps/`、`packages/`、`scripts/`、`tools/`、`tests/`、`docs/` 开头但磁盘上不存在。检查拼写；如果是占位路径（如 `<domain>`、`<version>`）要用 `<` `>` 或 `...` 或 `*` 等跳过字符；如果是目录引用建议以 `/` 结尾（例如写 `release-dist/` 或 `app/static/` 时带末尾斜杠，而且这两个目录本身就在脚本的跳过前缀里）。真实存在的脚本路径（例如以反引号写 `tools/build_release.py`）可以正常通过检查。运行时生成的 `.db` SQLite 文件（如 pytest 的测试库 `tests/_test.db`）与本地 `tools/cpolar/` 工具目录本身已被 gitignore 忽略，检查器对这类反引号路径直接豁免，因此即使 CI 干净 checkout 上尚未生成也不会报错；除此之外的构建/生成文件若要写入反引号，需放入跳过前缀或围栏代码块中。
   - `docs/features/<domain>/README.md: expected 10 H2 headings` 或 `missing keyword(s)`：功能 README 的 H2 数量或标题关键词被改坏，恢复规定的 10 个固定顺序 H2 关键词结构。
   - `docs/README.md` 相关错误：定位矩阵缺“定位/矩阵”字样，或漏了 20 个后端域名中的某个（注意域名前后不能紧贴字母数字下划线，正则是 `(?<![A-Za-z0-9_])domain(?![A-Za-z0-9_])`）。
3. **失败在 `npm run i18n:check`**：`i18n_check.mjs` 报告的是源码 AST 规则（`jsx-chinese`/`attr-chinese`/`feedback-chinese`/`t-concat`）或 `en-US` 资源质量规则（含汉字未翻译、`value === key` 占位）——按它打印的 `文件:行:列 [规则]` 位置修复源码硬编码中文或英文词条。注意**缺 key、`zh-CN`/`en-US`/`en-XA` 键覆盖差异与 ICU 占位参数不一致不是 `i18n:check` 的输出**，它们由 `packages/i18n/src/i18n.test.ts` 在后面的 `npm run test:coverage`（`Frontend tests with coverage` 步骤）中报错，届时在该步骤日志里查看对应断言并补齐翻译/参数。若改了英文文案需要更新伪语言，本地先跑 `npm run i18n:extract`（如新增 key，并人工补真实翻译）和 `npm run i18n:pseudo` 再提交生成的 locale 文件（详见[开发环境指南](./development.md)与 [i18n 架构](../architecture/i18n.md)）。

### 8.3 `backend` pytest 失败或覆盖率低于 55%

- **测试断言失败**：下载 `backend-test-results-<pyver>` artifact 查看 `junit-backend.xml`（比长日志更好检索 `<failure>`），或在日志中搜 `FAILED` / `ERRORS` 段落与 `=== short test summary info ===`。注意 `Backend pytest (3.10)` 与 `Backend pytest (3.11)` 两个 job 是 `fail-fast: false` 并行，若只有一个 Python 版本失败，往往是版本相关兼容问题（例如某个依赖在新/老 Python 行为差异、`tomllib` vs `tomli` 分支）。
- **测试全绿但 step 仍失败且末尾写 `FAIL Required test coverage of 55% not reached. Total coverage: xx.xx%`**：
  - 原因是你删掉了大量测试、新增了大批未测试代码，或 `pyproject.toml` 的 coverage `omit` 被改动导致临时目录副本被错误计入分母。
  - 处理：优先补充对应新代码的有效测试；确认 `pyproject.toml` `[tool.coverage.run]` / `[tool.coverage.report]` 的 `omit` 保持 `["*/pytest-of-*/*", "*/pytest-*/*", "*/test_wheel*/extracted/*"]` 未被误删（否则 wheel 打包测试解压到 pytest 临时目录的 `app` 副本会稀释覆盖率）。
  - **不要为了过关随手把 `--cov-fail-under=55` 数字改小**——基线调整属于团队策略变更，需要明确评审并在 PR 说明原因。
- **本地打包/解压测试把 `app` import 污染问题**：CI 的 `backend` 与 `package` 是分开的 job（不同 VM），后端 pytest 里运行的 wheel 打包测试若会在测试内构建 wheel，相关临时目录已被 `omit` 排除；本地复现时确保在干净的虚拟环境运行 `pytest tests`（不要混入自己手动解压的 `app` 到 `sys.path`）。

### 8.4 `frontend` 的 `typecheck`、`test:coverage` 或 `build` 失败

- `npm run typecheck`（`tsc -p tsconfig.json --noEmit`）报错：根据 `TSxxxx` 错误码与文件行号修复类型；注意 `apps/web` 与 `apps/parent` 各自的 tsconfig 和根 `tsconfig.json` 的 `paths` 别名（`@web/*`、`@parent/*`、`@teacher-desk/*`）不要混用——`@web` 只能指 `apps/web/src`，`@parent` 只能指 `apps/parent/src`（详见[开发环境指南](./development.md)）。
- `npm run test:coverage` 失败：
  - 若日志有 `FAIL` 测试用例，下载 `frontend-test-results` 打开 `junit-frontend.xml` 查看失败断言详情；
  - 若日志报 `ERROR: Coverage for ... does not meet threshold for packages/shared/src/**/*.ts` 或 `packages/i18n/src/**/*.ts`，说明这两个包触及了 lines/functions/statements 80、branches 75 的单文件阈值——为新增分支/函数补单元测试（Vitest jsdom 环境），或调整代码消除无意义不可达分支。
  - 若 Vitest 显示测试全过但随后出现 `FAIL apps/web: ...` 或 `FAIL apps/parent: ...`，说明 `node scripts/check_coverage_thresholds.mjs` 的目录聚合阈值未达标（`apps/web` ≥95/95/90/80、`apps/parent` ≥95/95/90/70，或对应目录统计分母为 0）——补充覆盖不足模块的测试，严禁直接下调阈值。
- `npm run build` 失败：Vite 构建阶段常见原因是 import 路径大小写错误（Windows 本地不区分大小写能跑过 dev，但 Linux `ubuntu-latest` 严格区分大小写会在 `vite build` 时报 `Could not load ...` 或 `Rollup failed to resolve import`！）、引用了不存在的模块导出、或动态 `import()` 路径非法。在本地 Linux 环境或 WSL 跑一次 `npm run build` 可快速复现大小写问题。

### 8.5 `package` / `Release build` 打包失败或黑盒验收失败

按失败的具体 step 名区分：

| 失败 step 名 | 现象与排查 |
| --- | --- |
| `Build release packages` / `Build release artifacts`（`build_release.py` 非零退出） | 脚本抛 `RuntimeError: Command failed (...)` 会打印失败命令及子进程 stdout/stderr 末尾 4000 字符：<br>• 若是 `sync_or_check_version.py` 失败 → 回 8.2 修版本/CHANGELOG；<br>• 若是 `npm.cmd run build` / `vite build` 失败 → 同 8.4 构建错误；<br>• 若是 `python -m build` 失败 → 通常是 wheel 元数据/包数据问题（检查 `pyproject.toml` 的 `[tool.setuptools.package-data]` 与 `README.md` 存在）；<br>• 若是 `verify_wheel_archive` / `verify_tgz_archive` 报错 → 打包内容缺 `index.html`、`bin/serve.mjs`、Alembic 迁移或含 `workspace:` 依赖（查 staging 生成与 vite build 输出目录是否被外部配置改到非默认位置）；<br>• 若是 `safe_clean_release_dir` 拒绝清理 → `release-dist` 路径异常（例如被改成了指向仓库外的符号链接），检查工作区是否有人为 symlink。<br>此时 `verify_package.py` 未运行，所以不会有 `acceptance-report.json`；`ci.yml` 的 `acceptance-report` artifact 和 `release.yml` 的 `release-failure-logs` artifact 因 `ignore` 不会生成（查 job 日志即可）。 |
| `Build Windows portable zip`（Release `portable` job，`build_portable.py` 退出码非 0） | 仅发生在 `windows-latest`（Windows x64 + Python 3.11）。排查：<br>• 若报 `Expected Python 3.11 base installation` → 确认 setup-python 是 `'3.11'` 且 runner 为 64 位 Windows；<br>• 若失败发生在内部 `build_release.py` → 同上一行 `build_release.py` 排查（脚本内是 `subprocess.run(..., check=True)` 直接透传非零退出）；<br>• 若是 `pip install --target` 失败 → 日志末尾会附 pip stdout/stderr 最后 40 行（超时上限 900s），常见于 PyPI 网络超时或代理抖动，可重跑失败 job；<br>• 便携构建在 staging 临时目录完成后才写 zip，失败不会留下半成品 zip（且不会走到 `release-portable` 上传）。 |
| `Black-box verify Windows portable zip`（Release `portable` job，`verify_portable.py` 退出码 1） | 下载失败 artifact **`portable-failure-logs`**（含 `portable-acceptance-report.json` 与脱敏的 `portable-failure-logs/portable-bat.log`）。打开报告看 6 个 check 中哪个 `status` 为 `failed`：<br>• `archive_layout` → zip 布局/多余 `.whl`（标准库 `ensurepip` 未排除干净）或自带了预建 `data/`；<br>• `runtime_isolation` → `python311._pth` 未生效或 `sys.path` 泄漏到包外路径；<br>• `bat_boot_health` → 看 `portable-bat.log`（代码页/语法报错、依赖缺失或 90s 未就绪；注意 `.bat` 必须为纯 ASCII + CRLF）；<br>• `http_spa_auth` → 登录、RBAC 403、SPA 静态资产前缀或 404 契约回归；<br>• `sqlite_data_files` → `data/ddclass.db`/`data/.env` 未生成、`SECRET_KEY` 过短、表数不足或 `.env`/`.db` 泄漏到包外；<br>• `restart_persistence` → 首次停止后端口未释放、二次启动覆盖了 `SECRET_KEY` 或重启后登录失败。<br>本地 Windows Python 3.11 复现可加 `--work-dir D:\temp\td-portable-verify --keep-work-dir` 保留现场后手动双击其中的 `.bat` 排查。 |
| `Verify release packages (black box)` / `Black-box package acceptance`（`verify_package.py` 退出码 1） | **先去下载对应 artifact**：CI 下载 `acceptance-report`（内含 `acceptance-report.json` 和失败时附带的 `acceptance-failure-logs/`）；Release `build` 失败下载 `release-failure-logs`。<br>打开 `acceptance-report.json` 看哪个 `name` 的 check 为 `failed`、`detail` 写了什么（报告已脱敏密码/密钥/token）：<br>• 步骤 1/2 `failed`（`resolve_source` / 哈希/manifest/`packages` 数量不对）→ 若报 `Multiple acceptance zips found` 说明自动定位候选目录里残留了多个验收 zip；若报 `Zip not found` 或 `Could not locate` 则检查 `--zip` 路径（显式指定时）或构建产物是否完整生成；哈希/manifest 不匹配说明产物损坏或布局被改动；<br>• 步骤 3 `venv_pip_install_and_init` 失败 → 看 `pip-install.log`（CI 环境访问 PyPI 偶发超时/代理抖动：重跑 failed job 常可恢复；若长期超时检查 pip 网络或镜像可达性，超时上限为 600s）和 `init-only.log`（初始化参数为 `--init-only --no-xlsx --data-dir <runtime>`，timeout 300s；正常固定命令不含镜像参数，但继承环境 `PIP_*`）；<br>• 步骤 4 起不来后端 → 看 `backend-server.log` 末尾 40 行（端口/迁移/密钥守卫）；<br>• 步骤 5 HTTP/403/SPA 失败 → 是后端 wheel 的真实功能或静态托管回归，按 detail 里的端点与期望状态码定位代码；<br>• 步骤 6/7 npm `.tgz` 安装或 `serve.mjs` 失败 → 看 `npm-install-web.log`/`serve-web.log`（或 parent 对应日志）。<br>**各步骤短路/独立规则与本地用保留日志复现的方法详见[打包产物与黑盒验收](./packages-and-acceptance.md) 第 7、8 节**（本地复现加 `--work-dir` 与 `--keep-work-dir` 可直接进入现场手工运行 venv 内的 `teacher-desk`）。 |

### 8.6 Release staging（`release-dist/upload` 与 `release-portable-upload`）或交接 artifact 上传失败

- `cp: cannot stat 'release-dist/*.zip'` 等：前一步 `build_release.py` 没产出预期文件名（但 `build_release.py` 正常退出码为 0 时必有这 4 个文件；若人为在 build 后加了清理步骤或改了脚本才可能触发——当前 YAML 没有这种额外清理步骤）。
- `sha256sum: WARNING: N lines are improperly formatted` 或校验 FAILED：通常是 runner 上文件被意外改动；当前流程紧接 `verify_package.py` 运行，正常不会失败。若失败请下载日志查看具体是哪一行。
- `release-assets` / `release-portable` 上传报找不到文件：`if-no-files-found: error` 是故意设计的硬门禁，说明前面的 staging 步骤没成功却走到了上传（正常不会发生，除非人为给 staging 步骤加了 `continue-on-error`——当前 YAML 没有设置 `continue-on-error`）。
- `Stage portable upload directory` 报 `AssertionError`：`release-portable-upload/` 里 zip 数量不为 1 或意外出现 `.whl`——正常全新 Windows runner 上不会出现；若人为改动构建脚本产生多个便携 zip 需清理多余产物。
- `publish` 的 `Stage public release assets (allowlist only)` 报 `AssertionError: Expected portable zip + acceptance report`：`upload/` 内文件数不是预期的 2 个（例如 `release-portable` artifact 被改动放入了多个文件，或有人把 staging 目录嵌套错位），检查 `release-portable` 交接 artifact 内容。

### 8.7 `publish` 报 403 `Resource not accessible by integration` / `Forbidden` 或重跑问题

典型错误出现在 `publish` job 的 `Create or update GitHub Release (idempotent, public allowlist)` 步骤：

```text
gh: Resource not accessible by integration (HTTP 403)
release not found
# 或
HTTP 403: Forbidden (https://api.github.com/repos/<owner>/<repo>/releases/...)
```

按以下顺序排查：

1. **确认 `GITHUB_TOKEN` 在该 job 有 `contents: write`**：
   - 检查 YAML `publish` job 是否保留了 `permissions: { contents: write }`（当前源码有，且被 `test_workflows.py` 守护；如果是从旧 fork 同步时漏了这段，`publish` 会退回顶层 `contents: read`，创建 Release 必然 403）。
   - 检查**仓库/组织 Settings → Actions → General → Workflow permissions** 以及企业策略是否强制限制 `GITHUB_TOKEN` 不能写 contents，或组织 Rulesets 限制 `github-actions[bot]` 创建 release/tag ref。
   - 确认 `GH_TOKEN` 环境变量已传给执行 `gh release` 的那一步（当前 YAML 在该 step `env` 里设置了 `GH_TOKEN: ${{ github.token }}`；`test_workflows.py` 也断言任何含 `gh release` 的 step 的 `env` 必须含 `GH_TOKEN`）。
2. **目标 tag 在远端是否存在**：`gh release view` 找不到 Release 时会走 `gh release create "$TAG"`。若 dispatch 的 tag 在远端不存在，`build` 的 checkout 本应已先失败；若是有人手动绕过了 checkout 或在 Release 已存在但 tag 被删的极端状态下操作，`gh` 可能报 `release not found` 或 tag 相关 422——先在远端确认 tag 存在（`git ls-remote --tags origin` 只读查看，或到 GitHub Tags 页面查看）。
3. **Immutable releases 或 Release 被锁定**：仓库若启用了不可变 Release，不仅 `--clobber` 覆盖同名附件会被拒绝，`delete-asset` 删除非白名单附件同样会被平台拒绝（403/422）。此时不要强删重传，按发布不可变原则发布新的 PATCH 版本。
4. **重跑失败任务（Re-run failed jobs）的正确姿势与坑**：
   - **场景 A：只有 `publish` 失败**（例如临时网络抖动导致 `gh release upload` 中途超时，或第一次运行报 403 后管理员修好了权限）：
     - 在 Actions 失败的那次 Release run 页面右上角点 **Re-run jobs → Re-run failed jobs**：由于 `build` 与 `portable` 已成功，它们不会重跑，`publish` 会重新下载已有的 `release-assets` 与 `release-portable` 两个 artifact、重新生成公共 `SHA256SUMS.txt` 并 `sha256sum -c`（2 项 OK），然后执行幂等发布——**不会覆盖已存在 Release 的标题与 notes，会先 `delete-asset` 清掉非白名单附件再用 `--clobber` 覆盖上传 3 个公开文件**，这是最推荐、3 个公开文件字节与上次完全不变的恢复方式。
   - **场景 B：手动 `workflow_dispatch` 补传/重建某个已存在的 tag**：
     - 在 Actions 页面手动触发 `Release`（或 `gh workflow run release.yml --ref main -f tag=v2.0.1`），`tag` 填远端已存在的 `v2.0.1`。这是**全新的 `run_id`**，会在 Linux `build` 与 Windows `portable` 重新 checkout 该 tag 代码、各自跑测试/打包与黑盒验收（zip 因含新时间戳/打包元数据哈希会变，且两台 runner 的产物哈希互不相同）、全量校验后由 `publish` 先清理非白名单附件再用 `--clobber` 同批替换 3 个公开附件（Release 已存在所以保留原有标题与 notes）。
     - 若 `publish` 旧版本因权限 403 失败且未创建 Release，修好权限后重跑（Re-run failed jobs 或重新 dispatch）会先 `create` 再上传。
   - **场景 C：重跑 `build` 或 CI job 时遭遇 artifact 同名 409 Conflict**：
     - `upload-artifact@v4` 默认 `overwrite` 为 `false`（YAML 未开启覆盖），且同一 workflow run（同一个 `run_id`）内 artifact 名称必须唯一。GitHub 的 **Re-run failed jobs / Re-run all jobs** 都复用原来的 `run_id`（只递增 `run_attempt`）。
     - 因此，如果上一次 attempt 的**已失败 job**已经通过 `if: always()` 或 `if: failure()` 成功上传过同名 artifact（例如 CI 失败时已传了 `backend-test-results-3.10` 或 `acceptance-report`，或 Release `build` 失败时已传了 `release-failure-logs`），那么对**同一 run** 点重跑时，同名上传步骤可能报 `409 Conflict: an artifact with this name already exists on the workflow run`。
     - 遇到时的处理方法：
       1. 先看 step 日志区分这次失败是**测试/打包真的失败了**，还是仅仅卡在最后上传报告 artifact 的 `409 Conflict`（如果是后者，测试本身结果可看日志，产物本身可能也已成功，对 Release 而言 `release-assets` 若已上传则不会重跑 `build`）；
       2. 若确实需要重跑 `build` 拿到干净产物：优先用 **`workflow_dispatch` 重新手动触发一次**（全新 `run_id`，绝不会与旧 run 的 artifact 名冲突）——对 Release 来说就是 `gh workflow run release.yml --ref main -f tag=v<版本>`（tag 须远端已存在）；
       3. 或者由有仓库写权限的人在旧 run 的 **Artifacts** 列表里先手动删除那个已存在的同名旧 artifact（或在 web 删除对应 artifact 后再 Re-run failed jobs），再重跑失败 job。
     - 注：如果上一次 attempt 失败发生在 `release-assets` 上传**之前**，且 `release-failure-logs` 因文件缺失未创建成功（`ignore`），则旧 run 里也没有同名 artifact，直接 Re-run failed jobs 通常不会撞 409。

更多 tag 重跑、`git_sha` 核对、不可变 tag 原则与回滚规范见[版本管理与发布](./versioning-and-releases.md)。
