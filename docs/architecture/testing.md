# 测试与验收策略

本文说明 Teacher Desk 2.0 的质量保障体系：后端 pytest 分层与 `conftest.py` 独占纪律、前端 Vitest/jsdom 测试基建与覆盖率阈值规则、OpenAPI/表/路由基线测试、打包测试、文档与版本测试、GitHub Actions workflow 结构测试、CI 与 Release 工作流构成、本地验证命令清单，以及黑盒软件包验收 `tools/verify_package.py` 与在线全量冒烟 `tools/smoke_full_api.py` 的区别与用法。

> **重要执行纪律（尤其多代理/并行开发期间）**：
> - `tests/conftest.py` 在导入时删除并重建固定路径的 SQLite 文件 `tests/_test.db`。**严禁同时运行两个或以上的 pytest 进程**（也不得与其他正在跑测试的开发者/子代理同时执行 pytest），否则会互相删库、重建表导致 `OperationalError` / 数据串扰等随机失败。运行前先确认没有其他 pytest 在跑，串行执行。
> - 打包黑盒验收（`tools/verify_package.py`）使用独立临时目录与随机空闲端口，与 `tests/_test.db` 不冲突，但它会执行 `npm install` 和 `pip install`（需要网络或预配置的 `PIP_INDEX_URL`/`PIP_FIND_LINKS` 离线源），耗时长，适合在构建出 release 产物后执行。

## 1. 测试金字塔与分层

| 层 | 工具 / 环境 | 目标 | 运行位置 | 速度 / 外部依赖 |
|---|---|---|---|---|
| 后端单元与集成回归 | `pytest`（`TestClient` 走 Starlette `httpx` 客户端，独立 `tests/_test.db`） | 权限与班级范围、认证与限流、数据口径（满分/年级均分/日期/考勤 upsert）、级联删除、配置与密钥守卫、bootstrap/CLI/SPA 托管、打包纯函数、文档与 workflow 契约 | 本地（串行单进程）+ CI `backend` job（Ubuntu，Python 3.10/3.11）+ Release `build` job | 秒级到分钟级；离线可跑（除 pip 安装依赖外无需外网） |
| 前端纯函数 / 组件 / Hook 测试 | `vitest`（jsdom 环境，`@testing-library/react`） | 共享包契约、路由守卫、页面交互与表单校验、业务纯函数（`logic`/`seatMatrix`/`chartOptions`）、i18n 提取与检查脚本逻辑、setup 环境自测 | 本地 + CI `frontend` job + Release `build` job | 快；jsdom 内运行，不启动真实浏览器 |
| 静态契约检查 | `tsc`（`npm run typecheck`）、`i18n_check.mjs`、`check_doc_links.py`、`sync_or_check_version.py` | 类型安全、文案零硬编码与英文资源质量、文档链接与反引号路径有效、版本与 CHANGELOG 一致 | 本地随时可跑 + CI 必跑 | 秒级；完全不碰数据库 |
| 软件包构建与黑盒验收 | `tools/build_release.py` + `tools/verify_package.py`（stdlib + 子进程 `npm`/`node`/venv `python`） | 验证从**安装产物**（wheel + 两个 tgz，而非源码目录）在干净 venv 与干净 npm prefix 中可安装、初始化、启动、双 SPA 与反代可用、权限与静态回退正确 | CI `package` job、Release `build` job、本地发布前 | 分钟级（pip/npm 安装依赖、起真实服务） |
| 在线全模块冒烟（补充手段） | `tools/smoke_full_api.py` | 对**已经在运行**的后端实例做跨模块端到端 API 流程与一致性检查（在一次性测试班级写删） | 手动对本地/临时开发后端执行 | 依赖目标服务已启动并监听脚本常量端口 |

## 2. 后端 pytest：分层与真实测试文件清单

### 2.1 `tests/conftest.py` 机制与独占纪律

`tests/conftest.py` 是所有后端测试的地基，理解其副作用才能避免诡异失败：

1. **导入 app 前强制改写数据库 URL**：在任何 `from app...` 导入之前，脚本先删除仓库下 `tests/_test.db`（若存在，做 unlink），设置 `os.environ["DATABASE_URL"] = "sqlite:///<绝对路径>/tests/_test.db"`，并设置测试专用强 `SECRET_KEY`。
   - **推论 1**：因为 `app/core/config.py` 在模块导入时实例化 `settings`（读进程 env 与 dotenv，进程 env 优先），`conftest.py` 提前注入 `os.environ["DATABASE_URL"]` 能保证整个 pytest 进程内 `settings.DATABASE_URL` 指向 `tests/_test.db`，**绝不碰根目录真实的 `ddclass.db`**。
   - **推论 2**：`conftest.py` 在模块顶层就会执行建表与种子 `_seed()`，因此**任何子进程/辅助模块若在 `conftest` 之外单独 `import app.main` 且未设环境变量，就可能去读 cwd 的 `.env` 或建本地库**——子进程测试必须显式传 `env` 指定 `DATABASE_URL`（例如内存 SQLite `sqlite:///:memory:`）与测试 `SECRET_KEY`（`test_architecture.py` 和 `test_config_guard.py` 都是这么做的）。
2. **固定种子数据**（导入即建表并 `_seed()`）：
   - 管理员账号 `admin` / 密码 `admin123`（role `admin`）；
   - 班主任账号 `teacher1` / 密码 `123456`（role `class_teacher`）；
   - 班级「测试班」（上述账号关联该班）；
   - 固定测试家长码学生：常量 `PARENT_CODE = "TESTAB12"`（8 位家长码，供家长端接口测试直接使用，无需每次重新生成）。
3. **限流清理 autouse fixture**：`conftest.py` 定义自动生效（`autouse=True`）的函数级 fixture，在**每个测试函数执行前与执行后**都调用 `parent_limiter.clear()` 与 `login_limiter.clear()` 清空内存限流器状态。因此测试可以连续构造 20 次失败登录或 20 次家长码失败而不用担心上一个测试留下的封禁状态影响下一个测试；反之，专门测限流的用例（`test_login_ratelimit.py`、`test_parent_ratelimit.py`）内部就是靠触发真实阈值来断言 429 的，也不能跳过了清理。
4. **共享 fixture 作用域**：
   - session 级：`client`（`TestClient`，整个测试会话共享同一个数据库与连接环境）、`admin_headers`（`admin` 登录所得 `Authorization: Bearer ...` 头）、`teacher_headers`（`teacher1` 登录所得请求头）；
   - 函数级：`db_session`（每个测试独立的 ORM `Session`，用例结束关闭，不共享脏 session 缓存）。
   - 使用注意：session 级 `client` 背后的 SQLite 文件在所有用例间是**同一个库**，因此测试自身若创建班级/学生/用户等数据，应尽量用**唯一命名后缀**（如 uuid/随机后缀）或在用例末尾清理自己创建的行，不要假设表在每个测试前都被清空（`conftest.py` 只清限流器，不做每用例 truncate 全表）。删除类测试尤其要先自建专属测试数据再删，不要去删种子 `admin` 或别的测试正在用的班级。
5. **并发与残留纪律**：
   - 任何时候只跑**一个** `pytest` 进程（包括 `python -m pytest tests -q`、IDE 测试运行器、后台终端任务——三者之间也算并行！）。多人/多代理协作时由主线程统一收口跑全量 pytest。
   - 不设置 `PYTHONDONTWRITEBYTECODE` 也无所谓，但测试文件不要用 `importlib` 重复加载 `app.core.config` 而不隔离环境（`test_config_guard.py` 用独立子进程验证 canonical `app.core.config` 的弱密钥与 env/dotenv 优先级，避免污染主进程 `sys.modules` 里的 `settings` 单例）。
   - 不在测试里读取开发者真实的根 `.env`（子进程配置测试用临时目录与显式 `TEACHER_DESK_ENV_FILE` / `TEACHER_DESK_DATA_DIR` 指向 `tmp_path`）。

### 2.2 当前真实存在的 22 个 `tests/test_*.py` 清单

以下文件名与首行 docstring 覆盖目标均从 `tests/` 目录实际读取核对（当前共 **22** 个 pytest 测试文件，另加 `conftest.py`）：

| 测试文件（`tests/` 下） | 覆盖目标（docstring 摘要）与归属层 | 核心断言关注点 |
|---|---|---|
| `test_analytics_null_date_full_score.py` | 回归：`exam_date` 为 NULL 的成绩按 `created_at` 日期匹配场次实例满分 | 空日期分组日期回退、实例满分命中、不同日期不串缓存（`analytics` 口径） |
| `test_architecture.py` | Task 3 架构与基线契约测试 | 139 `(method, path)` 对与 `/api/` 路径集合等于基线；26 表元数据在全新子进程复核一致；20 域目录/`router` 存在；旧扁平文件与目录已删除；AST 导入边界（禁跨域 `router` 导入、禁旧模块引用、测试与根脚本无残留 import）；29 model 符号与 90 schema 符号聚合、`cls.__module__` 与 `is` 同一性归属、`DashboardStats.recent_scores` 类型参数；共享依赖/满分函数与常量/`LogService`/security 导出完整且行为抽测 |
| `test_attendance_dates.py` | 考勤日期输入兼容回归：`YYYY-MM-DD` 与 ISO datetime 查询、单条 POST 日期入库 | 纯日期查询窗口含当天末尾、`Attendance.date` 正确落库、格式解析兼容 |
| `test_attendance_day_upsert.py` | 考勤按日历日查重/upsert、批内去重与批量回滚真实性 | 同日单条 400、`/batch` 按日 upsert 更新已有行而非插重复行、批内同日去重、异常整批回滚 |
| `test_auth.py` | 认证核心链路回归 | 登录签发 JWT、`/auth/me` 鉴权、`/auth/profile` 改资料与改密（旧密码校验）、非活跃账号拒绝、Bearer token 携带 |
| `test_cli_and_packaging.py` | Task 4：SPA hosting、运行时 `.env` bootstrap、`init_database`、CLI 与 wheel 打包 | `SPAStaticFiles` 回退与保留前缀/未知 API JSON 404/资产 404；`ensure_runtime_env` 不覆盖已有 `.env` 与随机密钥生成；旧库 `create_all+stamp` vs 受管库 `upgrade`；`--reset-db`；CLI 参数解析零副作用与 `--init-only`；`pyproject` 打包包含 `app/alembic` 与静态资源规则 |
| `test_config_guard.py` | `SECRET_KEY` 弱密钥守卫与 `.env`/环境变量优先级回归（canonical `app.core.config` 子进程验证） | 各弱密钥变体（含大小写/空格）`SystemExit(1)`；进程环境变量 > dotenv > 默认值；`TEACHER_DESK_ENV_FILE` > `TEACHER_DESK_DATA_DIR/.env` > `cwd/.env` 路径优先级 |
| `test_delete_cascade.py` | 删除路径健壮性回归（外键残留不得报 500） | 用户/学期/班级/学生/明细/科目与教师引用六类删除分支（400 拒绝或同事务清理/转移/置空），删后查询完整且无悬空引用 500 |
| `test_docs_and_versions.py` | 版本/CHANGELOG 一致性及文档契约测试（Task 15） | 详见 §5（版本一致、CHANGELOG 结构 9 类变异拒绝、21 篇 README 各 10 节、Markdown 链接与反引号路径存在、`docs/README.md` 定位矩阵与 20 域名、根 README 品牌与命令、旧目录与旧文档删除与 6 张截图存在、`data-and-permissions.md` 与部署文档核心事实 token、基线 fixture 存在） |
| `test_full_score.py` | 满分三层体系回归（科目默认 → 考试类型默认 → 场次实例） | `resolve_full_score` 优先级链、100 兜底、`ExamFullScore` 物化不覆盖已有值、录入 0–满分校验、三率/折算边界 |
| `test_grade_avg_and_batch_delete.py` | 年级单科平均分 + 批量删除回归 | `grade_subject_averages` 唯一键 upsert、空值不覆盖不删除、查询带出；`/batch-count` 预览与 `/batch-delete` 强制 `class_id`、范围 403、连带清理已无成绩的 `ExamFullScore` 与日志 |
| `test_login_ratelimit.py` | 登录接口限流 + register 接口封堵（安全加固回归） | 登录 20 次/分速率、15 分钟 8 次 401 失败封 15 分钟、全局 1 分钟 30 次失败暂停、429 `Retry-After`、成功登录清失败计数；`/register` 匿名 401、非 admin 403、admin 可用 |
| `test_notifications_scope_guard.py` | 通知非 admin 范围权限守卫测试（只能发/改本班、只能改删自己创建的通知） | 非 admin POST 省略 `class_id`/传 `0`/`None`/他班/无班全 403；PUT 非本人创建 403、显式改 `class_id` 为 `0`/`None`/他班 403、只改标题不传 `class_id` 允许；详情与标记已读跨班 403；删除连带清 `NotificationRead` |
| `test_packaging_manifest.py` | 打包清单与依赖安装契约（Task 1） | `pyproject.toml`、`requirements.txt`、根与 workspace `package.json` 之间的包名/版本/依赖声明一致性、`teacher-desk` entry point、workspace 依赖声明、发布配置与忽略规则契约 |
| `test_packaging_tools.py` | `tools/build_release.py` 与 `tools/verify_package.py` 纯辅助函数单元测试 | 不跑真实子进程的纯函数：`build_staging_package_json`（无 `workspace:`、无运行时 dependencies、`engines.node >=20.19`、bin 映射）、SHA256 文本生成与解析（拒绝坏行、目录穿越、`SHA256SUMS.txt` 自哈希）、`parse_sha256sums` 空格/星号兼容、safe release dir 清理路径防护、secret 打码 `redact_secrets` 等 |
| `test_parent_ratelimit.py` | 家长端限流（P0-3 加固项回归） | 60 次/分上限、15 分钟失败 20 次封禁、全局失败暂停；`verify` 返回 200 `valid=false` 被正确计为失败；有效码 200 清客户端失败计数；429 响应与 `Retry-After` |
| `test_parent_timezone.py` | 家长端时区比较与除零健壮性（问题 1 / 问题 2 修复回归） | `_code_expired` 同时兼容 aware（带 `tzinfo`）与 naive datetime，过期/未过期边界正确；家长统计在 0 分/无记录场景不除零 |
| `test_password_reset.py` | 管理员重置密码：随机临时密码（P0-4 加固项回归） | `PUT /api/users/{user_id}/reset-password` 仅 admin；生成 10 位随机临时密码、两次生成不相同、响应含 `new_password`、旧密码失效新密码可登录 |
| `test_permissions.py` | 权限判断统一模块（P1-2 重构项回归） | `app/core/permissions.py` 的 `is_admin`/`is_class_teacher`/`is_teacher`（仅任课）/`is_staff` 对大小写与空白容错、`is_teacher` 与 `is_staff` 语义区分、各模块未重复定义分叉权限判断 |
| `test_scores_date_persistence.py` | 成绩 `exam_date` 入库类型、批量原子回滚与 update 满分返回回归 | `Score.exam_date` 写入为 Python `date` 纯日期（非字符串）、空串转 `None`、非法日期 400；批量导入遇错整批 rollback 不残留半批；更新接口返回满分/有效信息正确 |
| `test_settings_persistence.py` | 系统设置持久化回归：`batch-update` upsert 与默认键幂等种子 | `POST /api/settings/batch-update` 存在更新/不存在新增、布尔值序列化为 `'true'/'false'`、非 admin 写 403、`GET /public` 公开且不含私有键泄露风险；种子重复执行不覆盖用户自定义值 |
| `test_workflows.py` | GitHub Actions workflow 结构测试（Windows 友好、无需 bash） | 自定义 `GitHubActionsLoader`（基于 `SafeLoader` 的 YAML 1.2 布尔规则）解析 `ci.yml` 与 `release.yml` 的触发器、权限最小化、job 拓扑与 `needs`、upload 条件、关键命令与禁止引用仓库 secrets（详见 §6） |

统计注意：**当前 pytest 全量实测 `170 passed, 2 subtests passed`（22 个测试文件 + `conftest.py`），后端行覆盖率 58.85% 达到 55% 门禁**。后续用例增减时，以 CI 实测全绿与 `pytest --collect-only -q` 实际收集数为准（旧《功能说明》写的「40 用例」等历史数字早已过时，切勿再引用）；稳定的结构事实是「`tests/` 下 22 个 `test_*.py` 测试文件 + `conftest.py`」。

## 3. 前端 Vitest、jsdom 与测试基建

### 3.1 `vitest.config.ts` 运行配置

- 环境：`environment: 'jsdom'`（模拟浏览器 DOM、localStorage、location、history，使 `react-router-dom` 的 `MemoryRouter`/`BrowserRouter` 和 Testing Library 能直接渲染交互），`globals: true`（`describe`/`it`/`test`/`expect`/`vi` 全局可用，根 `tsconfig.json` 的 `types` 已加 `"vitest/globals"` 使 tsc 不报错），`css: false`（单测不处理 Tailwind CSS 文件，加速运行；视觉样式靠真实浏览器人工验收）。
- 并发与超时保护：`testTimeout: 15000`（覆盖默认 5000ms），`poolOptions.threads` 为 `minThreads: 1`、`maxThreads: 4`。原因是 `userEvent.type` 每次按键依赖真实 `setTimeout(0)` 定时器，在 16 核等高核数开发机上若放任 Vitest 起 15 个 jsdom worker 并行跑覆盖率插桩，定时器排队延迟会把几十次击键的用例推过 5 秒；限制为 4 线程并放宽测试超时后，全量 114 个测试文件稳定通过。
- 测试文件匹配（`include`）：
  - `packages/**/*.{test,spec}.{ts,tsx}`
  - `apps/**/*.{test,spec}.{ts,tsx}`
  - `tests/frontend/**/*.{test,spec}.{ts,tsx}`
  - `scripts/**/*.{test,spec}.{ts,tsx}`（覆盖 i18n 等 Node 脚本的纯函数测试）
- 排除（`exclude`）：`**/node_modules/**`、`**/dist/**`、`release-dist/**`、`.venv/**`、`.package-staging/**`、`.package-cache/**`。
- 别名（`resolve.alias`）：`@web`、`@parent` 与三个 `@teacher-desk/*` 包，和根 `tsconfig.json` 完全一致（详见 [目录与命名规范 §4](directory-conventions.md#4-导入别名与模块解析规范)）。
- 报告输出：`reporters: ['default', 'junit']`，JUnit XML 固定写到 `./junit-frontend.xml`（CI 上传与排障用，已被 `.gitignore` 忽略）。运行命令：`npm test`（`vitest run` 单次运行）或开发交互监听 `npx vitest`。

### 3.2 `tests/frontend/setup.tsx` 提供的全局 mock 与渲染助手

Vitest 在每个测试文件加载前先执行 `setupFiles: ['./tests/frontend/setup.tsx']`。jsdom 缺少许多浏览器 API（Radix UI 浮层、ECharts 和 Focus 管理强依赖它们），`setup.tsx` 统一补齐：

- **API polyfill**：
  - `window.matchMedia`（返回带 `matches`、`addListener`/`removeListener`、`addEventListener`/`removeEventListener` 等桩方法的 MediaQueryList，Radix 响应式组件需要）；
  - `ResizeObserver`（`observe`/`unobserve`/`disconnect` 空实现桩，供 `EChart` 与自适应容器挂载时不抛 `ResizeObserver is not defined`）；
  - `PointerEvent`（若环境缺失则用 `MouseEvent` 子类补齐，支持 Radix 指针交互事件派发）；
  - Element / HTMLElement 原型上的 `scrollIntoView` 空函数（jsdom 未实现布局滚动）；
  - `hasPointerCapture`（默认返回 `false`）/ `setPointerCapture` / `releasePointerCapture` 空函数（Radix Select/Dialog/Dropdown 拖拽指针捕获调用必需）。
- **每个测试后的自动清理（`afterEach`）**：自动调用 Testing Library `cleanup()` 卸载已渲染组件（即使测试忘了手动 unmount 也不会跨用例泄漏 DOM）；调用 `toast.dismiss()` 清空全局 sonner toast 队列（防上个用例弹的 toast 跑到下个用例断言里）；把 i18n 语言复位为 `zh-CN`；清空 `localStorage` 与 `sessionStorage`（防止一个测试写入的 `token`、`app_locale`、`hidden_pages` 污染下一个测试的守卫判断）。
- **标准渲染助手**：
  - `renderWithProviders(ui, options?)`：先同步 `ensureI18nInitialized()` 保证 i18n 实例可用，然后用一组固定 Provider 包装被测组件：`I18nextProvider`（共享 i18n 实例）+ `QueryClientProvider`（每次调用新建独立 `createTestQueryClient()`，`queries` 与 `mutations` 均 `retry: false`，避免测试里网络失败重试 3 次拖慢超时）+ `MemoryRouter`（支持传入 `initialEntries` 指定起始路由如 `['/scores']` 测试深链接守卫）+ 全局唯一的 `FeedbackHost`（使 `confirmDialog` 等 Promise 弹窗在测试中真实渲染可点）。返回 Testing Library 的 `render` 结果（`screen` 查询配合 `@testing-library/jest-dom` matchers 如 `toBeInTheDocument()`）。
  - `createTestQueryClient()`：单独导出供需要直接操作 `queryClient` 的测试使用。
- **ECharts mock**：`tests/frontend/echarts-mock.ts` 与配套 `echarts-mock-paths.d.ts` 提供对 `echarts` 模块的轻量 mock（jsdom 没有真实 `<canvas>` 2D/WebGL 绘图上下文，直接跑真 echarts 会报 canvas getContext 错误或无法断言 option）。组件测试图表页时通过 `vi.mock`（或共享 mock 路径约定）替换为 mock 版本，断言传入的 `option` 数据系列是否正确生成，而不是去断言像素。图表 option 业务逻辑本身应尽量写成 `chartOptions.ts` 里的纯函数直接单测（不渲染 DOM 就能精确断言每个 series 数值）。

### 3.3 前端测试写法约定

- **用户视角查询优先级**：优先 `screen.getByRole(...)`（按按钮角色和可访问名称查，名称用当前测试语言下的真实译文，不要用脆弱的 CSS 类名或深层 DOM 结构选择器）、`getByLabelText`（配合 `FormField`/`Label`）、`findByText`（异步数据出现时用 `findBy*` 或 `waitFor`，不要写死 `setTimeout` 睡眠）。用户操作优先用 `@testing-library/user-event` 的 `userEvent.setup()`（比裸 `fireEvent` 更接近真实浏览器事件序列）。
- **API mock 边界**：在 feature `api.ts` 模块边界做 `vi.mock('./api')`（或在 `apps/web/src/app/apiClient.ts` 的 `apiClient` 实例方法上做 mock），让被测组件与 React Query 缓存逻辑跑真实代码，只拦截最底层 HTTP 请求。不要 mock 掉 `react-router-dom` 整个模块（使用 `MemoryRouter` + 真实路由组件测跳转）。
- **守卫与纯函数优先直测**：像 `routeAccessDecision`、`parentAccessDecision`、`page_access/model.ts` 的 `buildBatchConfigs` / `toggleRowVisibility` 这类纯函数，不渲染组件直接 `expect(...)` 断言各种状态组合（未登录/已登录 × admin/非 admin × `pageAccessLoaded` true/false × `hidden_pages` 是否含当前路径），既快又覆盖全分支。
- **confirmDialog 流程测试**：`renderWithProviders` 已挂 `FeedbackHost`，测试里点击触发删除的按钮后，用 `await screen.findByRole('dialog')` 或按确认按钮文案（`zh-CN` 下如「确定」）点击确认，断言 `api.deleteXxx` 被调用且列表 query 失效刷新；取消分支断言 `api.deleteXxx` **未**被调用。

## 4. 覆盖率配置与阈值规则

前端覆盖率通过 `npm run test:coverage`（`vitest run --coverage && node scripts/check_coverage_thresholds.mjs`）收集并校验阈值，收集配置在 `vitest.config.ts` 的 `test.coverage`（§4.1–§4.2），目录聚合阈值在 `scripts/check_coverage_thresholds.mjs`；后端覆盖率通过 `pytest-cov`（`--cov=app`）收集，统计过滤配置在根 `pyproject.toml` 的 `[tool.coverage.run]` 与 `[tool.coverage.report]`（§4.3）。

### 4.1 当前生效配置

- `provider: 'v8'`（基于 Node/V8 原生覆盖率统计）。
- **`all: false` 的原因（必须保留此设置）**：Vitest 2 在 Windows 上用 glob 展开 `include` 文件时，盘符大小写可能不一致（`d:\...` 与 `D:\...` 同时出现），若开启 `all: true`（预先按 glob 全量纳入未覆盖文件）会产生**同一物理文件的重复文件键**，导致覆盖率报告重复计数、阈值计算失真。`all: false` 只统计本次测试运行实际加载执行到的模块文件，规避了该 Windows 平台 bug。
- `include`：`packages/*/src/**/*.{ts,tsx}` 与 `apps/*/src/**/*.{ts,tsx}`（源码入口被测试 import 后即纳入统计）。
- `exclude`：`**/*.{test,spec}.{ts,tsx}`、`**/*.d.ts`、`packages/i18n/src/locales/**`（语言 JSON 是数据资源，不算代码逻辑分支）。
- 输出目录 `reportsDirectory: './coverage'`；报告格式 `['text', 'json', 'json-summary', 'html']`（终端表格 + JSON 汇总 + HTML 明细报告，CI 上传整个 `coverage/` 目录作为 artifact）。

### 4.2 阈值策略（共享包 per-file glob + 两端按目录聚合脚本双轨强制）

前端覆盖率阈值分两层落地，`npm run test:coverage` 的实际脚本为 `vitest run --coverage && node scripts/check_coverage_thresholds.mjs`，两道门禁任一不过都会非零退出：

1. **`vitest.config.ts` 的 `coverage.thresholds`（按单文件 glob 判定）**：Vitest 的 glob `thresholds` 键是对匹配到的**每一个文件**单独判定（不是目录聚合），因此只用于契约稳定、纯函数/纯封装为主的共享包，并已实测通过：

| 已配置的 glob 阈值键 | `lines` | `functions` | `statements` | `branches` | 全量实测聚合参考 |
|---|---:|---:|---:|---:|---|
| `'packages/shared/src/**/*.ts'` | 80 | 80 | 80 | 75 | 100 / 100 / 100 / 94.29（128/128 行、33/35 分支） |
| `'packages/i18n/src/**/*.ts'` | 80 | 80 | 80 | 75 | 97.64 / 97.64 / 95.24 / 77.67（290/297 行、80/103 分支） |

2. **`scripts/check_coverage_thresholds.mjs`（按目录汇总 `covered/total` 判定的全局聚合阈值）**：教师端与家长端包含大量 `.tsx` 视图文件，要求「全局聚合达标」而不是「每个文件都达标」，因此写入 `vitest.config.ts` 的 glob 键会被误解为单文件阈值；改由 `scripts/check_coverage_thresholds.mjs`（配套类型声明 `.d.mts` 与单测 `tests/frontend/coverage-thresholds.test.ts`）读取 `coverage/coverage-summary.json`，按目录前缀汇总四个指标的 `covered / total` 计算百分比，并防御性拦截 `total === 0`（空分母判失败防假通过）。CLI 默认读取 `coverage/coverage-summary.json`，可传 `--summary <path>` 指定；全部达标退出码 0，任一不达标退出码 1。**注意门禁入口必须是 `npm run test:coverage`，不要用裸 `npx vitest run --coverage` 替代**：裸跑 Vitest 只校验 `vitest.config.ts` 里的共享包 per-file glob 阈值，会跳过 `scripts/check_coverage_thresholds.mjs` 对 `apps/web`/`apps/parent` 聚合阈值的断言。另注意 `all: false` 下分母仅含测试实际加载的模块（未被 import 的 `main.tsx`/`App.tsx` 入口文件不进分母，见 §4.1）。

   `DEFAULT_COVERAGE_THRESHOLDS` 中落盘的当前阈值与全量实测值（lines / statements / functions / branches，基于 `all: false` 下被测试加载的模块分母）如下：

   | 目录分组 | 阈值（lines/statements/functions/branches） | 全量实测百分比 | 实测 covered / total 明细（行、函数、分支） |
   |---|---|---|---|
   | `packages/shared` | 80 / 80 / 80 / 75 | 100 / 100 / 100 / 94.29% | 行 128/128、函数 8/8、分支 33/35 |
   | `packages/i18n` | 80 / 80 / 80 / 75 | 97.64 / 97.64 / 95.24 / 77.67% | 行 290/297、函数 20/21、分支 80/103 |
   | `apps/web` | **95 / 95 / 90 / 80** | 96.06 / 96.06 / 90.35 / 81.39% | 行 20239/21069、函数 908/1005、分支 4475/5498 |
   | `apps/parent` | **95 / 95 / 90 / 70** | 98.07 / 98.07 / 90.67 / 73.40% | 行 1422/1450、函数 68/75、分支 229/312 |

   教师端与家长端的四项阈值均按 brief 规则取**本地全量实测百分比向下取整到 5 的倍数**（如 96.06% → 95、90.35% → 90、81.39% → 80、73.40% → 70）。`packages/ui` 被统计并出现在报告中，当前未设单独强制阈值。

**只升不降规则**：此后维护规则是**覆盖率阈值只升不降**。后续新增业务代码若拉低覆盖率，正确做法是补充单元/组件测试使其达标，而不是下调 `vitest.config.ts` 的 glob 数字或 `scripts/check_coverage_thresholds.mjs` 中的 `DEFAULT_COVERAGE_THRESHOLDS` 来让 CI 变绿。当后续补测使实测结果稳定提升到更高的 5 倍数档位时，应同步上调 `DEFAULT_COVERAGE_THRESHOLDS` 与本文表格中的数值。

### 4.3 后端覆盖率（实测 58.85%，门禁 `--cov-fail-under=55`）

后端覆盖率通过 `pytest-cov` 收集。CI（`ci.yml` `backend` job）与 Release（`release.yml` `build` job）当前统一执行的命令均为：

```bash
pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-fail-under=55 --cov-report=xml:coverage-backend.xml --cov-report=term-missing
```

终端打印每个 `app/` 文件的缺失行号（`term-missing`）并产出 `coverage-backend.xml` 与 `junit-backend.xml` 上传 artifact；当后端行覆盖率低于 `--cov-fail-under=55` 时 pytest 直接非零退出，CI 与 Release 硬门禁拦截。

**实测口径与结果**（基于当前 `app/` 下 97 个源模块）：

| 指标 | 实测值 |
|---|---:|
| 纳入统计的 `app/` 模块数 | 97 |
| 语句总数 `num_statements` | 5470 |
| 已覆盖行 `covered_lines` | 3219 |
| 未覆盖行 `missing_lines` | 2251 |
| 精确行覆盖率（3219 / 5470） | **58.85%** |
| coverage 终端整数取整显示 | 59% |

**为什么第一次未过滤跑 `--cov=app` 会显示 37%，而加过滤后是真实的 58.85%**：
`tests/test_cli_and_packaging.py` 中的 `test_wheel_contents_and_extracted_packaged_init` 用例会执行子进程把构建出的 wheel **解压到 pytest 临时目录 `tmp_path/"extracted"`** 中，并从解压目录导入 `app` 检查包内容。若不配置过滤，coverage 会把 `pytest` 临时树里这份解压出来的副本（92 个临时 `app` 文件，行覆盖率 0%）一并计入 `app` 的 source 统计，分母与未覆盖行暴涨，导致总覆盖率被拉低到失真的 **37%**。

为此根 `pyproject.toml` 已显式写入如下配置，只统计仓库源码树中的 `app/`，排除 pytest 临时目录与解压包目录：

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

应用上述 `omit` 后复测，`TOTAL` 精确行覆盖率即为 **58.85%**（终端显示 59%），CI 与 Release 门禁据此定在 **55%**（留出合理的波动余量，同时比真实覆盖率略低避免随机顺序差异误伤）。

部分核心基础模块的局部实测行覆盖率参考（体现核心基建测试覆盖较充分，剩余缺口主要在边缘业务分支）：

| 模块路径 | 实测行覆盖率 |
|---|---:|
| `app/core/config.py` | 100% |
| `app/core/database.py` | 100% |
| `app/core/ratelimit.py` | 93.5% |
| `app/core/spa.py` | 90.3% |
| `app/modules/scores/service.py` | 89.1% |
| `app/core/security.py` | 85.4% |
| `app/core/permissions.py` | 70.4% |

**门槛维护纪律：只升不降。** `--cov-fail-under=55` 是当前基线门禁。后续补充测试把后端覆盖率提升到更高水平（例如 60% 或 65%）后，应同步上调 CI、Release 与本节命令中的 `--cov-fail-under` 数值以固化收益；**严禁为了让 CI 变绿而下调门槛或扩大 `omit` 排除范围**。

## 5. OpenAPI/表/路由基线测试与文档、版本、打包测试

### 5.1 OpenAPI / 数据表 / 路由基线测试

基线文件：`tests/fixtures/api_and_model_baseline.json`，结构为 `{"routes": [["DELETE", "/api/analytics/exam-full-score"], ...], "tables": ["attendances", ...]}`（`routes` 为 139 个 `[METHOD, path]` 二元组，`tables` 为 26 个表名）。

`tests/test_architecture.py` 与 `tests/test_cli_and_packaging.py` 共同守护兼容性：

- **路由对精确集合相等**：`_extract_route_pairs(app)` 遍历 `app.routes`，取有 `methods` 属性的路由（`APIRoute` 等），跳过 `HEAD` 与 `OPTIONS`，收集 `(METHOD, route.path)` 集合；断言 `len == 139` 且与基线集合**双向无差集**（缺失或多余都会打印具体差异路由），同时断言 `/api/` 前缀路径集合完全相等。所以：**改路径拼写、改 HTTP 方法、把 GET 拆成两个同路径不同操作、或新增一个额外调试路由都会导致测试失败**。
- **SPA `Mount` 不计入基线**：`SPAStaticMount` 继承 Starlette `Mount`（无 `methods` 属性），因此挂载 `/` 与 `/parent` 不会污染 139 对计数；`tests/test_cli_and_packaging.py` 额外用 `TestClient` 直接验证 SPA 行为（`/`、`/login`、深链接返回 HTML；`/assets/...` 缺失返回 404；未知 `/api/...` 返回 JSON 404 而非 HTML；`/parent/` 前缀隔离；`TEACHER_DESK_NO_UI`/`static_dir=False` 时行为）。
- **26 表元数据与新子进程复核**：不仅断言当前进程 `sorted(Base.metadata.tables) == baseline["tables"]`，还启动一个**全新 Python 子进程**，传入 `DATABASE_URL=sqlite:///:memory:` 和测试 `SECRET_KEY`，在新解释器里从零 `import app.models` 和 `from app.main import app` 再验一次 139 路由与 26 表（并断言 stdout 含 `fresh subprocess OK: 139 routes, 26 tables`），确保不是因为当前测试进程碰巧先 import 了某些模型才通过——wheel 干净安装后同样能注册全表。
- **模型/Schema 归属断言**：`app.models` 与 `app.schemas` 聚合导出与领域模块内类是同一对象（`is`）、`cls.__module__` 精确等于 `app.modules.<domain>.models` / `.schemas`。

### 5.2 打包相关测试（三层递进）

1. `tests/test_packaging_manifest.py`（静态清单契约）：校验 `pyproject.toml`（`name = "teacher-desk"`、version、`requires-python`、固定依赖、dev extras、`[project.scripts]` 的 `teacher-desk = "app.cli:main"`、`[tool.setuptools.packages.find]` include `app*` 排除测试/工具、`package-data` 包含 `alembic` 与 `static`）、`requirements.txt` 同步行、根 `package.json` workspaces 与脚本、各 `packages/*/package.json` 与 `apps/*/package.json` 的命名/version/依赖约定（如 tgz 或清单约束）一致。
2. `tests/test_packaging_tools.py`（打包/验收脚本纯函数单测）：直接 import `tools/build_release.py` 与 `tools/verify_package.py` 的纯 helper（无需先 build 出包）做快速单元测试——staging `package.json` 工厂无 `workspace:` 引用、无 `dependencies`/`devDependencies`、`bin` 指向 `bin/serve.mjs`、`engines.node` 为 `>=20.19`；SHA-256 列表文本生成与解析的严格格式校验（64 位小写 hex、拒绝目录穿越 `..` 或绝对路径、拒绝把 `SHA256SUMS.txt` 自身列入哈希形成自引用悖论）；`manifest.json` 校验；安全清理 `release-dist` 时拒绝危险路径；验收报告 secret 脱敏等。
3. `tests/test_cli_and_packaging.py`（集成行为）：验证构建前后 CLI `--init-only` 初始化、运行时 `.env` 生成权限与随机密钥、SPA 托管以及 wheel 包内容/构建配置契约。真正慢速的「完整 `npm run build` → 打 wheel 与 tgz → 干净 venv/npm 安装验收」不在普通 pytest 单测里跑（避免每次单测花十几分钟），而是放在 CI `package` job 与 Release `build` job 中作为独立阶段执行（见 §7、§8）。

### 5.3 文档与版本测试（`tests/test_docs_and_versions.py`）

该测试文件真实存在，把「文档写没写全、链接断没断、版本号齐不齐」变成了硬 pytest 断言（纯 stdlib + 项目脚本，本身不需要数据库，但同处 `tests/` 下一起跑 pytest 时同样受 `conftest.py` 导入建库约束）。覆盖内容：

- **版本一致性（`scripts/sync_or_check_version.py`）**：`collect_manifest_versions` 收集 `pyproject.toml` 的 `project.version`、`app/__init__.py` 的 `__version__`、根 `package.json`、所有 `apps/*/package.json` 与 `packages/*/package.json` 的 `version` 以及 `package-lock.json` 的根版本（含 `packages[""]` 对应项），测试从 `pyproject.toml` 动态读取版本 `version` 后断言 `check_versions(ROOT, tag=f"v{version}") == []`；传与当前版本不等的错误 tag（如 `"v9.9.9"`）断言报错非空。CLI 在缺失文件的临时空目录下跑 `--check --root <tmp>` 断言退出码为 `1`、stderr 含 `"Version/CHANGELOG check FAILED"` 且不会 traceback 崩溃。
- **CHANGELOG 结构（Keep a Changelog）**：`check_changelog(text, version)` 校验 `## [Unreleased]` 必须为空（当前版本已发布时不留未发布条目在 Unreleased 段里，且发布段 `## [2.0.0] - 2026-12-29` 存在并带日期）、当前版本段至少包含 `Added`/`Changed`/`Removed`/`Security` 规定分类（必需非空类别集合 `REQUIRED_NONEMPTY_CATEGORIES`）、版本段落按从新到旧降序排列、所有版本段落位于链接引用块之前、链接引用块 `[Unreleased]: ...`、`[2.0.0]: ...` 等必须集中在文件末尾且其后不允许再出现正文段落。测试用 `@pytest.mark.parametrize` 构造 9 种非法变异（非空 Unreleased、缺当前版本段、发布段无日期、当前版本无任何规定类别 bullet、旧版本段放到链接块之后、链接块后有尾随正文、缺 `[Unreleased]` 链接、缺当前版本链接、版本升序排列）逐一断言被拦截。
- **功能 README 与全局链接**：`check_doc_links.check_doc_links(ROOT, check_backticks=False)` 中不得有 feature README 缺失或结构错误——21 篇（20 后端域 + `parent_portal`）每篇必须恰好 **10 个 `## ` H2 标题**，且每个 H2 包含规定顺序的关键词组合（由 `H2_RE = re.compile(r"^## (?!#).+$", re.M)` 匹配，所以 `###` 三级标题不计入 10 个内；规范见 [目录与命名规范 §6](directory-conventions.md#6-文档归属与链接约定)）。`test_markdown_links_and_backtick_repo_paths_exist` 更进一步断言 `check_doc_links(ROOT, check_backticks=True) == []`——**全库所有非历史快照 Markdown 的相对链接与反引号仓库路径全部真实存在**，一条断链都会挂 pytest。
- **文档总索引 `docs/README.md`**：必须存在、含 `"定位矩阵"`、包含全部 20 个后端域名（正则 `(?<![A-Za-z0-9_])domain(?![A-Za-z0-9_])` 整词边界匹配，防止子串误判），且以 `| 数字 |` 开头的定位矩阵行数 **≥ 28**（至少 28 个「我要修改什么」场景）。
- **根 README 与旧资产清理**：根 `README.md` 必须含品牌串 `"Teacher Desk（班主任工作台，原 DD-CLASS）"`、技术栈关键词（`Python`、`FastAPI`、`React`、`Tailwind`、`License`、mermaid 围栏标记）、指定命令（`npm run dev`、`teacher-desk`、`python -m pytest tests -q`、`npm run test:coverage`、`python tools/build_release.py`、`tools/verify_package.py`）与关键概念（`/parent/`、`http://localhost:3000`、`http://localhost:5174`、`?lang=`、`en-XA`、`admin123`、`CHANGELOG.md`、`.env`）；且不得残留旧路径/旧品牌链接子串（forbidden 列表中的 5 个串分别为：frontend 目录下的 src/views 子路径、旧功能说明文档相对路径 docs 下的中文文件名、旧部署指南文档相对路径 docs 下的中文文件名、`vuejs.org`、`Element Plus</`）。同时断言旧 `frontend/`、旧 `parent-portal/`、旧两份说明文档均已不存在，6 张界面截图位于 `docs/assets/images/` 下存在，根目录 3 个启动脚本 `start-backend.bat`、`start-web.bat`、`start-parent.bat` 存在。
- **迁移后文档保留核心事实（防「重写丢规则」）**：测试硬编码检查我们的 `docs/architecture/data-and-permissions.md` 必须包含以下 12 个事实标记子串（已逐字核对本文覆盖）：
  `admin`、`class_teacher`、`teacher`、`grade_subject_averages`、`exam_date`、`/points/my`、`hidden_pages`、`4.0.1`、`bcrypt`、`七下期末.xlsx`、`cpolar`、`CORS_ORIGINS`。
  同理对 `docs/delivery/configuration-and-deployment.md` 检查部署核心 token（`SERVER_IP`、`BACKEND_PORT`、`FRONTEND_PORT`、`PARENT_PORT`、`DATABASE_URL`、`SECRET_KEY`、`ACCESS_TOKEN_EXPIRE_MINUTES`、`CORS_ORIGINS`、`PUBLIC_ACCESS`、`CPOLAR_AUTHTOKEN`、`postgresql://`、`4.0.1`、`npm.cmd`、`cpolar`、`allowedHosts`、`taskkill`、`netsh advfirewall`、`Nginx`、`8001`、`3000`、`5174`）。
- **基线 fixture 守卫**：断言 `api_and_model_baseline.json` 非空（详细 parity 由架构测试负责）。

**对文档写作者的直接启示**：
- 不要把已删除或将删除的旧文档完整相对路径（如 `docs/` 下旧中文说明文件名）或旧扁平模型文件路径（如 `app/` 根下旧的 `models.py` 全路径）写进反引号，也不要用 Markdown 链接指向它们——待删除文件一旦被移除，`check_doc_links(..., check_backticks=True)` 会立即报错。提旧文件时用《功能说明》书名号或裸文件名（如 `models.py` 不带目录前缀）即可。
- 根 `README.md` 里不要写被禁的子串（如把旧目录路径当「历史说明」原样写进去，哪怕只是举例也会触发 `forbidden not in text` 失败）；本文等架构文档虽然不受 README 那个特定 forbid 列表约束，但仍受全局链接与反引号存在性检查约束。

## 6. GitHub Actions workflow 结构测试（`tests/test_workflows.py`）

`tests/test_workflows.py` 用 Python `unittest`（可被 pytest 正常收集执行）对 `.github/workflows/ci.yml` 与 `.github/workflows/release.yml` 做结构与行为校验：前两个测试做**纯结构静态校验**，第三个测试在临时目录用 Python 子进程原样执行 `publish` 的内嵌 Python 脚本；均不依赖 bash 或 `gh`、不需要推送 GitHub 就能在 Windows 本地跑。

### 6.1 为什么用自定义 `GitHubActionsLoader`（YAML 1.2 布尔语义）

`load_workflow(name)` 中写的是 `yaml.load(text, Loader=GitHubActionsLoader)`。`GitHubActionsLoader` 继承 `yaml.SafeLoader`，但**复制并替换了隐式布尔 resolver**，只把 `true`/`True`/`TRUE` 与 `false`/`False`/`FALSE` 解析为布尔值：

- 默认 `SafeLoader` 遵循 YAML 1.1，会把 workflow 顶层的键 `on:`（以及 `off`、`yes`、`no`）解析成 Python 布尔值 `True`，导致 `wf["on"]` 抛 `KeyError`。去掉 YAML 1.1 布尔 resolver 后，`on:` 保留为字符串键 `"on"`，`wf["on"]["push"]["branches"] == ["main"]` 等断言成立。
- 同时保留 YAML 1.2 标准布尔值解析（不像 `BaseLoader` 把所有标量都变成字符串）：因此 `concurrency.cancel-in-progress: true` 解析为真正的 Python 布尔 `True`，测试用 `self.assertIs(wf["concurrency"]["cancel-in-progress"], True)` 强制检查——这正好能拦截当初把 `cancel-in-progress` 写成带引号字符串 `'true'` 导致 GitHub Actions workflow schema 校验失败的真实回归。
- 对于 `required: true`（`workflow_dispatch` 输入）同样用 `assertIs(..., True)` 断言为真布尔；`python-version` 写成 `'3.11'` 时保留字符串 `'3.11'`，避免 YAML 浮点数把 `3.10` 变成 `3.1` 装错 Python。

### 6.2 对 CI 与 Release 的具体结构断言

- **CI（`ci.yml`）**：
  - `name == "CI"`；`on` 包含 `push`（branches 恰为 `['main']`）、`pull_request`、`workflow_dispatch`；
  - 顶层 `permissions == {"contents": "read"}`（默认最小只读权限）；
  - 声明了 `concurrency`（同分支取消旧运行，避免排队浪费 runner），`env` 中 `PYTHONUTF8 == "1"`（保证 Windows/中文环境下 Python 子进程与日志默认 UTF-8，不会出现 cp936 UnicodeDecodeError）与 `FORCE_COLOR` 关闭避免日志 ANSI 转义污染；
  - `jobs` 的键集合恰好为 `{"backend", "frontend", "package"}`，`jobs["package"]["needs"] == ["backend", "frontend"]`（打包黑盒验收必须等后端与前端各自测试/构建全部通过后才启动）；
  - 所有 job 的 steps 中：凡是 `uses:` 以 `actions/upload-artifact` 开头的步骤，**必须显式声明 `if` 条件**，且 `if` 里要么含 `always()`（失败时也上传报告/失败日志以便排查）要么满足 `j_success_guard`（含 `success()`，仅在成功时上传正式产物）——防止忘记写 `if` 时默认 `success()` 导致测试失败拿不到 junit/coverage 报告；
  - 所有步骤内容（JSON 序列化后）**不得包含 `"secrets."`**：CI 不依赖任何仓库机密（打包与验收全公开自包含），保证 fork PR 也能完整跑通；
  - 全部 `run` 脚本拼起来必须包含关键命令字符串：`pytest tests`、`npm run check:versions`、`npm run check:docs`、`npm run i18n:check`、`npm run typecheck`、`npm run test:coverage`、`npm run build`、`python tools/build_release.py`、`tools/verify_package.py`；
  - `run` 脚本拼起来必须含 `tools/verify_package.py --report release-dist/acceptance-report.json`（验收器自动定位唯一验收 zip，无版本号硬编码），CI 文本不含 `teacher-desk-2.0.0-acceptance.zip` 字面量，且含 `junit-frontend.xml` 与 `coverage-backend.xml`。
- **Release（`release.yml`）**：
  - `on.push.tags == ["v*"]`，`workflow_dispatch.inputs.tag.required` 为真（手动触发发布必须输入 tag）；
  - 顶层 `permissions == {"contents": "read"}`；
  - `jobs` 键集合恰为 `{"build", "portable", "publish"}`：`build` 为 `ubuntu-latest` 且 `permissions == {"contents": "read"}`；`portable` 为 `windows-latest`、`needs == "build"`、`permissions == {"contents": "read"}`；`publish` 的 `needs == ["build", "portable"]` 且 `permissions == {"contents": "write"}`；
  - **全文件只有 `publish` 这一个 job 拥有 `contents: write`**（`write_blocks == ["publish"]`），顶层默认 `contents: read`，`build` 与 `portable` 都显式只读；
  - `build` job 的 `run` 必须包含：`sync_or_check_version.py --check --tag`、`tools/build_release.py`（含 `python tools/build_release.py`）、`tools/verify_package.py`、`release-dist/upload`（内部交接 staging 目录）；
  - `portable` job 的 `steps` 中必须有 `setup-python` 指定 `python-version == "3.11"`（`portable` 步骤 `with` 字典里的值因 YAML 引号是字符串），`run` 必须含 `tools/build_portable.py`、`tools/verify_portable.py`，序列化 steps 文本须含 `release-portable`；
  - `publish` 的 `download-artifact` 列表必须包含 `("release-assets", "internal-assets")` 与 `("release-portable", "upload")`；其 `run` 必须含：`sha256sum -c SHA256SUMS.txt`、`build_sha256sums_text`（重新生成公共 2 项哈希清单）、`internal-assets/acceptance-report.json` 且**不含** `internal-assets/*` 通配上传、以及 `gh release view`、`gh release create`、`--notes-file` 且**不含** `--generate-notes`、`gh release delete-asset`（白名单清理旧附件）、`--clobber`，同时 `pub_run` **不得包含** `*.whl` 或 `*.tgz`（禁止公开上传 wheel/tgz）；所有含 `gh release` 的命令步骤的 `env` 必须显式含 `GH_TOKEN`；
  - 整个 release workflow 文本**不得出现 `"secrets."`**（不依赖 PyPI/npm 发布 token——2.0 发布渠道是 GitHub Releases 上传安装包资产，不发 PyPI/npm registry，因此用 `GITHUB_TOKEN` 即可，绝不配置 PyPI/npm 发布机密）；
  - 新增行为测试 `test_release_publish_inline_python_scripts_execute`：从解析后的 `release.yml` 抽出 `publish` 的两段 `python - <<'PY'` 代码块（Stage public release assets 与 Generate public release notes），在 `tempfile.TemporaryDirectory()` 中预置 `internal-assets/`（含报告与故意混入的内部 `.whl`）和 `upload/`（含便携 zip），用 `sys.executable -B -c` 子进程按原样执行（显式传 `PYTHONPATH` 指向仓库根、`RELEASE_TAG` 与 `REPO_URL`，并在每次执行 staging 片段前断言 YAML 中的 `cp internal-assets/acceptance-report.json upload/acceptance-report.json` 命令存在且按它复制报告）。测试断言公共 staging 连跑两次幂等、`upload/` 恰好 3 个公开文件、`SHA256SUMS.txt` 不含 `\r` 且 2 个按文件名排序的 SHA-256 哈希逐一与原始字节匹配、中文 `release-notes.md` 生成在 `upload/` 之外并包含正确 tag 的 CHANGELOG 链接。这一测试源于真实 CI 中 `next(p.name ...).name` 对字符串重复取 `.name` 的教训，防止内嵌脚本只做文本断言而漏掉运行时异常。

## 7. CI 工作流（`ci.yml`）三 job 详解

触发条件：推送到 `main` 分支、任意 Pull Request、手动 `workflow_dispatch`。并发组 `ci-${{ github.ref }}` 且 `cancel-in-progress: true`（注意此处必须是不加引号的 YAML 布尔值，加引号会被 GitHub Actions schema 判为字符串而拒绝加载整个 workflow；同分支新 push 自动取消旧的进行中运行）。全局环境 `PYTHONUTF8: '1'`、`FORCE_COLOR: '0'`，顶层权限 `contents: read`。

| Job | 运行环境与矩阵 | 主要步骤 | 上传产物（`actions/upload-artifact@v4`） |
|---|---|---|---|
| `backend`（Backend pytest） | `ubuntu-latest`；`strategy.fail-fast: false` + **矩阵 `python-version: ['3.10', '3.11']`**（一个版本失败不取消另一个版本继续跑，覆盖 Python 3.10 无内置 `tomllib` 路径） | `actions/checkout@v4` → `actions/setup-python@v5`（`cache: pip`）→ `python -m pip install -e ".[dev]"` → `pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-fail-under=55 --cov-report=xml:coverage-backend.xml --cov-report=term-missing` | job 内 `if: ${{ always() }}` 上传 `backend-test-results-${{ matrix.python-version }}`（含 `junit-backend.xml` 与 `coverage-backend.xml`，`if-no-files-found: ignore`） |
| `frontend`（Frontend checks） | `ubuntu-latest`；Node `22`（`actions/setup-node@v4` `cache: npm`）+ Python `3.11`（i18n/文档/版本脚本与文档检查需要 Python） | `npm ci`（严格按 `package-lock.json` 安装，保证可复现）→ `python -m pip install -e ".[dev]"` → 一组命令 `npm run check:versions`、`npm run check:docs`、`npm run i18n:check` → `npm run typecheck` → `npm run test:coverage` → `npm run build`（同时构建 web 与 parent 两个 Vite 生产包） | `if: ${{ always() }}` 上传 `frontend-test-results`（`junit-frontend.xml` 与 `coverage/`） |
| `package`（Build and black-box verify packages） | `ubuntu-latest`；Node `22` + Python `3.11`；**`needs: [backend, frontend]`** | `npm ci` + `python -m pip install -e ".[dev]"` → `python tools/build_release.py`（构建 wheel、两个 tgz 与验收 zip）→ `python tools/verify_package.py --report release-dist/acceptance-report.json`（不传 `--zip`，自动定位 `release-dist/` 中唯一验收 zip 做真实黑盒安装验收） | ① `if: ${{ always() }}` 上传 `acceptance-report`（`release-dist/acceptance-report.json` 与 `release-dist/acceptance-failure-logs/`，失败时也有诊断材料）；② `if: ${{ success() }}` 上传正式产物 `release-dist`（整个发布产物目录，供后续下载检查） |

注意：CI 的 `package` job 在 `verify_package.py` 中运行 pip/npm install 时，Linux runner 自带外网与预装 Python/Node 缓存；若企业内网 GitHub Actions runner 无外网，需要预先配置 pip/npm 镜像源环境变量。`release.yml` 与 `ci.yml` 中调用 `verify_package.py` 同样使用不传 `--zip` 的自动定位命令（`python tools/verify_package.py --report release-dist/acceptance-report.json`），因此验收 zip 文件名随 `pyproject.toml` 版本变化而自动适配，未来升到 `2.1.0` 等版本时无需修改 workflow 或 `test_workflows.py`。

## 8. Release 工作流（`release.yml`）三 job 拓扑（跨 Linux/Windows，非矩阵）与版本一致性

Release 的触发器为 `push` tag `v*` 或手动 `workflow_dispatch`（必填字符串输入 `tag`）。它没有 Python 版本 matrix 矩阵（版本矩阵只在 CI `backend` job 的 Python `3.10`/`3.11`），而是 **`build`（Ubuntu）→ `portable`（Windows）→ `publish`（Ubuntu）三 job 流水线**（`portable` `needs: build`，`publish` `needs: [build, portable]`）。内部 wheel/tgz 验收产物与面向普通用户的 Windows 绿色免安装 zip 分开构建、分别黑盒验收，最终只把 3 个白名单文件公开到 GitHub Release：

1. **`build` job**（Ubuntu，`permissions: contents: read`）：
   - checkout 指定 ref（`workflow_dispatch` 取 `inputs.tag`，`push` 取 `github.ref`）→ Python `3.11` + Node `22` → 安装依赖 → tag 正则与 `sync_or_check_version.py --check --tag` 校验 → 后端 pytest 55% 覆盖率门禁与前端四连门禁（i18n/typecheck/coverage/build）；
   - `python tools/build_release.py` → `python tools/verify_package.py --report release-dist/acceptance-report.json`（内部 wheel/tgz 7 步黑盒验收）；
   - 组内部交接目录 `release-dist/upload/`（7 个内部平铺文件：whl、2 tgz、验收 zip、内部 `SHA256SUMS.txt`、`manifest.json`、`acceptance-report.json`），在其中跑 `sha256sum -c SHA256SUMS.txt`（核对内部清单的 5 项）；上传为内部交接 artifact `release-assets`（`if-no-files-found: error`），失败时传 `release-failure-logs`。这 7 个文件**不再原样公开到 Release**。
2. **`portable` job**（Windows `windows-latest`，`needs: build`，`permissions: contents: read`）：
   - 同样 checkout 目标 tag ref，setup Python `3.11` 与 Node `22` 并安装依赖；
   - `python tools/build_portable.py`：内部先跑 `build_release.py` 出新 wheel，再组装内置 Python 3.11 运行时（`python311._pth` 隔离路径、pip `--target` 安装运行依赖、排除 `ensurepip`/`venv` 使包内无 `.whl`）、纯 ASCII CRLF 的 `Start Teacher Desk.bat` 与 UTF-8 BOM `使用说明.txt`，生成 `release-dist/teacher-desk-<版本>-win-x64-portable.zip`；
   - `python tools/verify_portable.py --report release-dist/portable-acceptance-report.json`：6 步便携包黑盒验收（布局、运行时隔离、无 Python/Node PATH 下真实 `.bat` 启动健康检查、SPA/RBAC/404、SQLite 与 `.env` 落盘、重启 `SECRET_KEY` 不变持久化）；
   - `Stage portable upload directory`（`shell: bash`）：把唯一便携 zip 复制到 `release-portable-upload/` 并断言恰 1 个 zip 且无 whl → 上传交接 artifact `release-portable`（`if-no-files-found: error`），失败时上传 `portable-failure-logs`。
3. **`publish` job**（Ubuntu，`needs: [build, portable]`，**唯一** `permissions: contents: write` 的 job）：
   - checkout（同一 tag `ref`）→ 两次 `download-artifact`：把 `release-assets` 下载到 `internal-assets/`、把 `release-portable` 下载到 `upload/`；
   - `Stage public release assets (allowlist only)`：只把 `internal-assets/acceptance-report.json` 复制进 `upload/`，用 `build_sha256sums_text` 重新生成只覆盖这 2 个文件的公共 `upload/SHA256SUMS.txt`（断言恰 2 项且含便携 zip）；
   - `Generate public release notes`：在工作区根目录（不在 `upload/` 内）生成中文普通用户使用说明 `release-notes.md`；
   - `Verify SHA256 checksums`（`working-directory: upload`）：`sha256sum -c SHA256SUMS.txt` 输出 **2 项 OK**；
   - `Create or update GitHub Release (idempotent, public allowlist)`（`env` 含 `GH_TOKEN: ${{ github.token }}`、`TAG`、`NOTES_FILE`）：Release 不存在时 `gh release create "$TAG" --title "Teacher Desk $TAG" --notes-file "$NOTES_FILE"`（写入中文使用说明，不用 `--generate-notes`），已存在时保留原标题与 notes；随后列出远端全部资产，凡不在 `upload/` 本地文件名集合中的一律 `gh release delete-asset "$TAG" "$name" --yes` 清理（自动移除旧 `.whl`、`.tgz`、内部 zip、`manifest.json`），最后 `gh release upload "$TAG" ./* --clobber` 上传 3 个公开文件。因此 **Release workflow 失败修复后可以直接重跑收敛而不会因为「Release 或资产已存在」卡死**（注意仓库若启用 Immutable Releases，则覆盖与删附件都会被平台拒绝，应发新 PATCH 版本）。

## 9. 本地验证命令清单

以下命令按「零副作用/轻量检查 → 前端单测与构建 → 后端 pytest（独占串行）→ 完整打包与黑盒验收」从轻到重排列。开发者可根据改动范围选择执行，**提交前完整门禁必须全部跑过**。

### 9.1 不触碰数据库、不装依赖的快速检查（随时安全运行）

```bash
# 文档相对链接、反引号路径存在性（加 --check-backticks 包含完整反引号路径校验）
python scripts/check_doc_links.py --check-backticks

# 全仓 manifest 版本一致性 + CHANGELOG 结构检查（--check 绝不改文件）
python scripts/sync_or_check_version.py --check
# 若本地 tag 验证：python scripts/sync_or_check_version.py --check --tag v2.0.0

# i18n 源码四类 AST 规则 + en-US 语言包质量门禁（完整门禁不传 --scope）
npm run i18n:check

# 也可只查后端纯测试外的 workflow 结构（注意：单跑某个 pytest 文件也会加载 conftest 建 tests/_test.db，
# 所以确认无其他 pytest 在跑再执行；若只想完全不碰数据库，直接跑下面的 node/文档/版本脚本即可）
```

### 9.2 前端静态检查、单测、覆盖率与构建（不碰后端 SQLite）

```bash
# 严格按 lock 安装依赖（首次或 lock 变更后）
npm ci

# TypeScript strict 全仓类型检查（根 tsconfig.json --noEmit）
npm run typecheck

# Vitest 单次运行 / 带覆盖率阈值校验（输出 junit-frontend.xml 与 coverage/）
npm run test
npm run test:coverage

# 两个前端生产构建（输出 apps/web/dist 与 apps/parent/dist）
npm run build

# 需要刷新伪本地化语言包时（会修改 locales/en-XA/*.json）
npm run i18n:pseudo
```

### 9.3 后端 pytest 回归（串行独占，严禁并行）

```bash
# 全量回归（自动使用 tests/_test.db，测试专用 SECRET_KEY，每个用例前后清限流器）
python -m pytest tests -q

# 带后端覆盖率报告与门禁（与 CI 完全一致，含 --cov-fail-under=55）
python -m pytest tests -q --junitxml=junit-backend.xml --cov=app --cov-fail-under=55 --cov-report=xml:coverage-backend.xml --cov-report=term-missing

# 仅跑某个文件/关键字（排查单个失败时可用，但仍须保证没有其他 pytest 进程同时运行）
python -m pytest tests/test_permissions.py -q
python -m pytest tests -q -k "full_score"
```

### 9.4 打包与黑盒验收（较慢，需 Node/npm 与 Python 构建依赖）

```bash
# 构建全部 release 产物到 release-dist/（会自动校验版本一致、构建双前端、打 tgz、打内嵌 wheel、组装验收 zip）
python tools/build_release.py

# 方式 A：直接对验收 zip 做黑盒验收（推荐，等价于 CI 流程）
python tools/verify_package.py --zip release-dist/teacher-desk-2.0.0-acceptance.zip --report release-dist/acceptance-report.json

# 方式 B：对构建脚本已解压好的 release-dist/acceptance 目录直接验收（省去重复解压）
python tools/verify_package.py --bundle-dir release-dist/acceptance --report release-dist/acceptance-report.json

# 只验收 wheel（本机暂无 npm 或想快速排障后端包时）：跳过两个 npm tgz 检查
python tools/verify_package.py --zip release-dist/teacher-desk-2.0.0-acceptance.zip --skip-npm-packages

# 保留临时工作目录用于失败后手动进入 venv 复现（默认成功自动清理临时目录；失败始终保留并复制日志）
python tools/verify_package.py --zip release-dist/teacher-desk-2.0.0-acceptance.zip --keep-work-dir
```

## 10. `tools/verify_package.py` 与 `tools/smoke_full_api.py` 的区别与用法

这两个脚本名字都带「验证/检查」，但目标完全不同，混用会导致误判：

| 对比维度 | `tools/verify_package.py`（黑盒软件包验收器） | `tools/smoke_full_api.py`（在线全模块 API 冒烟脚本） |
|---|---|---|
| 验证对象 | **打包出来的交付产物**（1 个 wheel + 2 个 npm tgz 或包含它们的验收 zip），验证「装出来的软件能不能用」 | **已经在运行中的后端 HTTP 服务**（默认本机 8001 端口的源码/dev 服务），验证「当前跑着的服务各业务接口通不通、跨模块数据一不一致」 |
| 运行环境 | 自建隔离环境：临时 `work_dir`、新建干净 Python `venv`、独立 npm prefix 目录；**主动 `os.chdir(work_dir)` 离开源码目录**并清除子进程环境变量 `PYTHONPATH` 与 `VIRTUAL_ENV`，设置 `PYTHONDONTWRITEBYTECODE=1` 防止误从源码树导入 `app` | 不安装任何东西、不建 venv；直接用当前 Python 环境的 `httpx.Client` 向固定 `BASE` 发 HTTP 请求 |
| 技术依赖 | Python **标准库 ONLY**（脚本自身只用 stdlib + 外部 `node`/`npm`/venv 里的 `python`/`teacher-desk` 子进程；不 import `requests`/`httpx`/`fastapi`） | 依赖外部包 `httpx`（要求当前环境已 `pip install -r requirements.txt`） |
| 端口处理 | 通过 `free_port()` 绑定 `127.0.0.1:0` 向操作系统申请**随机空闲端口**（后端、web `serve.mjs`、parent `serve.mjs` 各用不同空闲端口），不会撞占用中的 8001/3000/5174 | **硬编码常量 `BASE = "http://127.0.0.1:8001"`**（脚本内 `client = httpx.Client(base_url=BASE, timeout=20)`，超时 20 秒）；**不支持命令行参数或环境变量修改端口**——要测其他端口的服务必须先改脚本里的 `BASE` 常量再运行 |
| 数据库安全性 | **绝对隔离安全**：初始化在临时 `runtime` 目录生成全新 `.env` 与全新 SQLite `ddclass.db`（且断言 `.env` 中 `DATABASE_URL` 解析出的 SQLite 文件路径必须位于临时 `runtime` 目录内），不碰你的开发库/生产库 | **会在目标数据库真实写删临时数据**：以 `admin`/`admin123` 登录，新建一次性「冒烟测试」前缀的班级/学生/用户等数据，跑完整生命周期后清理；**绝不可对生产数据库直接运行**，只能对已启动的开发/临时后端运行 |
| 验收深度 | 验证交付形态特有的风险：归档 SHA-256 与 manifest 一致性、pip wheel 安装内容完整（含 Alembic 与内嵌双 `index.html`）、`app.__file__` 确实来自 venv 而非源码、`teacher-desk` console script `--init-only` 可用、随机强 `SECRET_KEY` 生成、内嵌 `/` 与 `/parent/` 双 SPA 路由与资产 base 前缀、npm tgz 安装后 `serve.mjs` 独立静态服务与 `/api`/`/health` 反代 | 验证**业务广度与跨模块一致性**：20 个模块主要 CRUD/查询/统计端点的真实数据读写联动（读操作读真实数据，写操作在临时测试班级闭环并回读校验，末尾清理临时班级与用户并断言库中不再残留名称以「冒烟测试」开头的班级） |
| 失败诊断与退出码 | 每项 check 记录名称/耗时/详情写 `acceptance-report.json`（含 `summary.total/passed/failed`），失败时把各子进程日志脱敏复制到报告旁的 `acceptance-failure-logs/` 并保留临时工作目录供排查；返回退出码 `0`（全过）或 `1`（任一失败） | 打印逐项 `✓ [PASS] / ✗ [FAIL]` 列表和总计行 `共 {len(results)} 项检查，通过 ... 失败 ...`（旧文档记录约 82 项，实际检查数随脚本内部循环数据动态累计，以本次输出 `len(results)` 为准），存在任一 FAIL 退出码 `1`，全过退出码 `0` |

### 10.1 `tools/verify_package.py` 的验收流程与工程细节

运行方式：`python tools/verify_package.py [--zip PATH | --bundle-dir DIR] [--work-dir DIR] [--keep-work-dir] [--report PATH] [--skip-npm-packages]`。

- 若从验收 zip 包中单独拷出 `verify.py` 也能直接运行（脚本文件名支持被重命名为 `verify.py`，不 import `tools.build_release`——它内联了自己的 SHA/manifest/HTTP/子进程逻辑，保持 **stdlib 自包含**）。
- `--zip` 与 `--bundle-dir` 互斥（同时传直接 `parser.error` 退出）；都不传时自动在当前 cwd、脚本所在目录及其上级的 `.` 与 `release-dist` 子目录中查找含 `SHA256SUMS.txt` 与 `packages/` 的 bundle 目录，或匹配 `teacher-desk-*-acceptance.zip` 的压缩包。解压 zip 前逐个检查 zip 成员名不含 `..` 路径段且不以 `/`、`\` 开头（防 Zip Slip 路径穿越攻击）。

按依赖链顺序执行的检查项（前一项失败则后续依赖它的检查不再执行，最终 `success` 要求所有已执行检查全部 passed）：

1. `resolve_source`：定位并准备验收 bundle 目录（zip 则解压到 `<work_dir>/unpacked`）。
2. `archive_checksums_and_manifest`：调用 `verify_sha256sums` 校验 bundle 内 `SHA256SUMS.txt` 列出的全部文件哈希一致（排除文件自身、行格式与路径安全校验）；调用 `verify_manifest` 校验 `manifest.json` 有 `version`、列出文件均存在且 SHA-256 与 `size` 字节大小双双匹配；确认 `packages/` 下恰为 **1 个 `.whl` + 2 个 `.tgz`**。
3. `venv_pip_install_and_init`：用 `venv.EnvBuilder(with_pip=True, clear=True)` 在 `<work_dir>/venv` 创建干净虚拟环境 → 用 venv 的 python 执行 `pip install <wheel>`（超时 600 秒，依赖来自 pip 配置的索引或 `PIP_FIND_LINKS` 离线 wheel 缓存）→ 运行 console script `teacher-desk --init-only --no-xlsx --data-dir <runtime>`（若 bin 不存在回退 `python -m app.cli ...`）→ 在 `<runtime>` 作为 cwd 执行 `python -c "import app, sys; sys.stdout.write(app.__file__ or '')"` 断言返回码 0 且 `app.__file__` 解析后的真实路径**必须位于 `<venv>` 目录内**（`is_relative_to(venv)`，防源码树导入）→ 读取生成的 `<runtime>/.env` 验证 `SECRET_KEY` 长度 ≥32 且不在弱密钥集合、`DATABASE_URL` 以 `sqlite:///` 开头且解析出的数据库文件路径落在 `<runtime>` 目录内。全程把生成的强密钥加入 `self.secrets` 供后续输出打码。
4. `start_packaged_backend`：申请随机 `free_port()`，用干净环境（`PYTHONUTF8=1` 等）在 `<runtime>` 目录作为 cwd 启动 `teacher-desk --host 127.0.0.1 --port <port> --data-dir <runtime> --no-xlsx`（子进程日志重定向到 `logs/backend-server.log`），最长 60 秒每 0.5 秒轮询 `GET /health` 直到返回 200；若子进程提前退出立即报错并附日志尾部 40 行。
5. `backend_http_auth_permissions_dual_spa`：对运行中的打包后端做 HTTP 验证（全部用 `urllib.request` 标准库）：
   - `admin/admin123` 与 `teacher1/123456` 分别通过 `POST /api/auth/login`（`application/x-www-form-urlencoded`）登录获取 token（token 加入 `secrets` 打码列表）；
   - `GET /openapi.json` 返回 200；带 admin Bearer token 请求 7 个核心端点 `/api/auth/me`、`/api/classes`、`/api/students`、`/api/subjects`、`/api/scores`、`/api/semesters`、`/api/dashboard/stats` 全部返回 200；
   - 带 `teacher1`（非 admin）token 请求 `GET /api/users` 断言返回 **403**（验证打包后权限代码没有被绕过）；
   - 教师端 4 个路径（`/`、`/login`、`/dashboard`、`/students`）请求返回 200 HTML（Content-Type 含 html 或正文含 `<html`），用内置 `HTMLParser` 子类 `AssetParser` 提取 `<script src>` 与 `<link>` stylesheet，断言资产列表非空且逐个请求返回 **200**（资产 src 不限制前缀，因为教师端 base 是 `/`）；
   - 家长端内嵌 3 个路径（`/parent/`、`/parent/login`、`/parent/scores`）同样返回 200 HTML 且所有资产请求 200，并额外断言**每个 asset URL 必须以 `/parent/` 开头**（验证内嵌家长包确实是用 `VITE_APP_BASE=/parent/` 构建的，而不是错误用了根 `/` base 导致打到教师端资产路径）；
   - 请求不存在的 API `/api/teacher-desk-nonexistent-endpoint-404` 断言返回 **404 且 Content-Type 不含 html**（验证 API 404 未被 SPA fallback 劫持成 index.html）。
6. `npm_web_tgz_static_and_proxy` 与 `npm_parent_tgz_static_and_proxy`（传 `--skip-npm-packages` 时跳过这两项）：为 web 和 parent 各自新建干净的 `<work_dir>/npm-<label>` 目录并写入最小 `package.json`，在其 cwd 执行 `npm install --ignore-scripts --no-audit --no-fund <tgz>`（`--ignore-scripts` 防第三方安装脚本执行，两个包零运行时依赖所以装完只有包本体，无需编译原生扩展）→ 定位 `node_modules/<expected_pkg>/bin/serve.mjs` → 申请新空闲端口，以 `node <serve.mjs> --host 127.0.0.1 --port <port>` 启动，环境变量传 `API_TARGET=http://127.0.0.1:<backend_port>` 与 `PORT=<port>` → 30 秒内轮询 `/` 直到 200 → 验证 SPA 路由与静态边界：
   - web tgz（按根 base `/` 构建）：`/` 与 `/students` 返回 200 HTML；`/assets/nonexistent.js` 必须返回 **404**（不能回退 HTML，与后端 `SPAStaticFiles` 规则一致）；
   - parent tgz（独立包按根 base `/` 构建，所以在自己的端口根路径访问）：`/`、`/login`、`/scores` 返回 200；
   - 两者都提取首页 HTML 的全部 script/css 资产逐个请求确认 200；
   - 两者都请求 `/health` 与 `/api/settings/public`（无鉴权公开接口，最能说明反代通了）确认返回 **200 且 Content-Type 含 `json`**（证明 `serve.mjs` 把 `/health` 和 `/api/*` 正确反代到了 `API_TARGET` 后端）。
   每个 `serve.mjs` 检查完在 `finally` 中立即用 `stop_process` 停掉并从进程列表移除，避免拖到最后。

#### 日志重定向防 PIPE 死锁与进程树清理（ADR 0002 关键工程点）

`verify_package.py` 在子进程管理上有两个经过专门设计的实现细节：

- **为什么不用 `stdout=subprocess.PIPE` 管道**：pip 安装、npm install、uvicorn 服务、Vite/serve 日志输出量很大（尤其 uvicorn 每来一个请求就打一行 access log）。如果用 `Popen(..., stdout=subprocess.PIPE)` 启动后台服务器却不及时持续读取管道（主进程正在循环发 HTTP 验收请求），操作系统管道缓冲区（Linux 默认 64KB，Windows 默认更小）一旦写满，**子进程的写日志调用就会阻塞挂起**，表现为「服务器莫名其妙卡住、HTTP 请求超时」，极难排查。因此 `verify_package.py` 的 `run_subprocess_logged` 和 `start_process` 一律把 stdout 与 stderr（`stderr=subprocess.STDOUT`）**重定向到磁盘日志文件句柄**（`open(log_path, "wb")` 保存在 `self.open_handles` 最后统一关闭），OS 内核直接把字节写进文件，永不撑满管道缓冲区；只在命令失败或超时后通过 `tail_file(path, lines=40)` 读取文件末尾 40 行放进错误报告。CI 再把 `acceptance-failure-logs/` 目录上传为 artifact，诊断信息完整保留。
- **进程组与整棵树清理（`taskkill /T /F`）**：
  - 启动后台服务时 Windows 传入 `creationflags=subprocess.CREATE_NEW_PROCESS_GROUP`（POSIX 脚本可直接 terminate 子进程；前端/uvicorn 若派生子进程需整组清理）；
  - `stop_process(proc)` 在 Windows 上执行 `subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], ...)`：**`/T` 递归杀掉以该进程为根的所有子孙进程，`/F` 强制终止**——这保证 node/npm/uvicorn 派生出的子进程不会变成孤儿残留继续占用端口（验收脚本端口虽是随机的，但残留后台 node/python 进程会拖慢 CI runner 或锁文件导致后续 rmtree 失败）；随后 `proc.wait(timeout=10)`，若 10 秒仍未退出再 `proc.kill()` 并再等 10 秒。POSIX 上先 `proc.terminate()`，超时后 `proc.kill()`。
  - 收尾 `cleanup(success)` 按启动逆序逐个停止 `self.processes`、关闭所有日志文件句柄；**失败时**把 `logs/` **逐文件经 `redact_secrets` 脱敏后**复制到报告文件所在目录下的 `acceptance-failure-logs/`（CI 上传该目录作为 artifact，不泄露随机 `SECRET_KEY`、密码或 Bearer token）、保留整个原始 `work_dir` 不删（方便开发者本地进入 venv 复现）；**成功时**默认清理临时 `work_dir`（除非 `--keep-work-dir`；若用户显式传了 `--work-dir`，只清理其中由脚本创建的 `venv`、`runtime`、`npm-web`、`npm-parent`、`unpacked` 子目录，不删用户自己指定目录里的其他文件——细节周到防止误删）。
- **秘密信息保护**：`redact_secrets` 把收集到的 `admin123`、`123456`、运行时生成的 `SECRET_KEY`、登录获得的 JWT token 在报告与日志摘要中替换为 `***`，并用正则 `(?i)(bearer\s+)[A-Za-z0-9._\-]+` 兜底把任何异常字符串里漏出的 `Bearer <token>` 打码为 `Bearer ***`。测试 `test_packaging_tools.py` 专门覆盖了该脱敏函数。

### 10.2 什么时候用哪一个

- **改代码日常开发、调某个业务接口**：用 pytest 回归 + 必要时对本地 dev 后端跑 `tools/smoke_full_api.py`（确认后端已在 `127.0.0.1:8001` 用开发库跑起来，且接受它写删临时「冒烟测试」班级数据）。
- **改了 `pyproject.toml` 打包配置、`app/cli.py`、`app/bootstrap.py`、`app/core/spa.py`、内嵌 base path、`apps/*/bin/serve.mjs`、Alembic 内嵌路径、或准备打 tag 发版前**：必须跑 `python tools/build_release.py` 后再跑 `python tools/verify_package.py`——pytest 全绿**不能替代**黑盒验收，因为 pytest 是在源码目录 + `TestClient` 里跑的，无法暴露「wheel 漏打包了某个 alembic 文件或 `index.html`」、「从 `site-packages` 运行时找不到 `alembic` 目录」、「内嵌家长包忘设 `VITE_APP_BASE=/parent/`」、「独立 tgz 的 `serve.mjs` 忘了代理 `/health`」这类只在真实安装后才会出现的致命交付问题。

## 11. 相关文档

- [架构总览](overview.md)、[后端模块与分层](backend-modules.md)、[前端架构](frontend-architecture.md)、[数据与权限](data-and-permissions.md)、[国际化架构](i18n.md)、[目录与命名规范](directory-conventions.md)
- [ADR 0002：软件包交付与黑盒验收](adr/0002-software-package-acceptance.md)、[ADR 0003：国际化与版本化交付](adr/0003-i18n-and-versioned-delivery.md)
- 交付侧操作手册：[打包、验收与发布产物](../delivery/packages-and-acceptance.md)、[CI/CD 流水线说明](../delivery/ci-cd.md)、[版本号与发布流程](../delivery/versioning-and-releases.md)。
