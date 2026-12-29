# 后端模块与分层

本文描述 Teacher Desk 2.0 FastAPI 后端的领域划分、模型与 Schema 唯一归属、聚合与 Alembic 注册机制、`app/core` 职责、路由注册与 139 路由对基线、导入边界与服务层规则，以及 CLI/bootstrap 与单端口 SPA 托管细节。权限与数据口径细节另见 [数据与权限](data-and-permissions.md)。

## 1. 分层总览

后端包根为 `app/`，分为五层：

| 层 | 位置 | 职责 | 不应做的事 |
|---|---|---|---|
| 应用装配 | `app/main.py` | `create_app(static_dir=None)` 工厂、CORS 与限流中间件、20 个领域 router 注册、3 个根级端点、种子函数包装、SPA 挂载 | 不写业务 CRUD 细节，不定义第 21 个业务域 router |
| 运行引导与入口 | `app/bootstrap.py`、`app/cli.py`、`run.py` | 运行时 dotenv 原子生成、Alembic upgrade / 旧库 stamp、种子与可选 Excel 导入、argparse、uvicorn 启动、cpolar 隧道生命周期 | 不在 `bootstrap.py` 顶层导入 `app.core.config` 或 ORM（保持参数解析前零副作用） |
| 横切基础设施 | `app/core/` | Settings 与弱密钥守卫、engine/Session/Base、JWT 与密码哈希、统一角色判断、可访问班级依赖、内存滑动窗口限流、SPA 静态托管与回退 | 不反向依赖 `app/modules/*`，避免循环导入 |
| 领域模块 | `app/modules/<domain>/` | 本域 `router.py`（必有）、`models.py`（16 个域）、`schemas.py`（18 个域）、`service.py`（3 个域：logs、scores、settings） | 不导入任何其他领域（或本领域）的 `router`；不在模块外私建同名权限函数 |
| 聚合兼容层 | `app/models/__init__.py`、`app/schemas/__init__.py` | 重导出 29 个原始 model 符号与 90 个原始 schema 符号；触发所有 ORM 模型注册到 `Base.metadata` | 不定义新的 ORM 类或 Pydantic 类（真实定义必须位于 `app/modules/<domain>/models.py` / `schemas.py`） |

目录约定补充：

- 20 个领域目录全部包含 `__init__.py` 与 `router.py`，且 `router.py` 必须导出 `APIRouter` 实例 `router`（由 `tests/test_architecture.py` 强制断言）。
- 没有独立 `models.py` 的 4 个域：`auth`、`analytics`、`dashboard`、`parent`（复用其他域模型；`dashboard` 有自己的 `schemas.py`，`auth` 有自己的 `schemas.py`，`analytics` 与 `parent` 无独立 `schemas.py`）。
- `app/routers/`、旧扁平 `auth.py` / `database.py` / `permissions.py` / `ratelimit.py` / `scoring.py` / `services.py` / `config.py`（位于旧 `app/` 根下）以及单文件 `models.py` / `schemas.py` 均已删除，`tests/test_architecture.py` 断言其文件/目录不存在。

## 2. 20 个领域模块与模型唯一归属（26 张表）

`tests/test_architecture.py` 中的 `MODEL_OWNERSHIP` 与 AST 实际文件共同锁定 16 个域的 26 张表；`cls.__module__` 必须严格等于 `app.modules.<domain>.models`。下表同时列出 Python 模型类名、SQL 表名与该域 `(method, path)` 路由对数（合计 132 对模块路由）：

| 领域 `domain` | `models.py` 中的 ORM 模型（`__tablename__`） | 非 ORM Enum 模型符号 | 表数 | 模块路由对数 | 模块前缀 | 功能 README |
|---|---|---|---:|---:|---|---|
| `auth` | —（复用 `User`、`Teacher`） | — | 0 | 4 | `/api/auth` | [auth](../features/auth/README.md) |
| `users` | `User`（`users`） | `UserRole`（Enum，非表） | 1 | 6 | `/api/users` | [users](../features/users/README.md) |
| `classes` | `Class`（`classes`） | — | 1 | 5 | `/api/classes` | [classes](../features/classes/README.md) |
| `students` | `Student`（`students`） | `Gender`（Enum，非表） | 1 | 6 | `/api/students` | [students](../features/students/README.md) |
| `subjects` | `Subject`（`subjects`）、`ClassSubject`（`class_subjects`）、`ExamTypeFullScore`（`exam_type_full_scores`） | — | 3 | 11 | `/api/subjects` | [subjects](../features/subjects/README.md) |
| `teachers` | `Teacher`（`teachers`） | — | 1 | 5 | `/api/teachers` | [teachers](../features/teachers/README.md) |
| `semesters` | `Semester`（`semesters`） | — | 1 | 5 | `/api/semesters` | [semesters](../features/semesters/README.md) |
| `scores` | `Score`（`scores`）、`ExamFullScore`（`exam_full_scores`）、`GradeSubjectAverage`（`grade_subject_averages`） | — | 3 | 12 | `/api/scores` | [scores](../features/scores/README.md) |
| `analytics` | —（复用多域模型） | — | 0 | 8 | `/api/analytics` | [analytics](../features/analytics/README.md) |
| `dashboard` | —（复用多域模型） | — | 0 | 6 | `/api/dashboard` | [dashboard](../features/dashboard/README.md) |
| `attendance` | `Attendance`（`attendances`） | `AttendanceStatus`（Enum，非表） | 1 | 8 | `/api/attendance` | [attendance](../features/attendance/README.md) |
| `seating` | `SeatingChart`（`seating_chart`） | — | 1 | 4 | `/api/seating` | [seating](../features/seating/README.md) |
| `conduct` | `SummaryConductScore`（`summary_conduct_scores`）、`DetailConductScore`（`detail_conduct_scores`） | — | 2 | 5 | `/api/conduct` | [conduct](../features/conduct/README.md) |
| `points` | `PointRule`（`point_rules`）、`StudentPoint`（`student_points`）、`PointRecord`（`point_records`）、`PointItem`（`point_items`）、`PointExchange`（`point_exchanges`） | — | 5 | 15 | `/api/points` | [points](../features/points/README.md) |
| `homework` | `Homework`（`homeworks`） | — | 1 | 6 | `/api/homeworks` | [homework](../features/homework/README.md) |
| `notifications` | `Notification`（`notifications`）、`NotificationRead`（`notification_reads`） | — | 2 | 7 | `/api/notifications` | [notifications](../features/notifications/README.md) |
| `parent` | —（复用 `Student` 等模型，家长码字段位于 `Student` 上） | — | 0 | 9 | `/api/parent` | [parent](../features/parent/README.md) |
| `settings` | `SystemSetting`（`system_settings`） | — | 1 | 4 | `/api/settings` | [settings](../features/settings/README.md) |
| `logs` | `OperationLog`（`operation_logs`） | — | 1 | 3 | `/api/logs` | [logs](../features/logs/README.md) |
| `page_access` | `PageAccessConfig`（`page_access_configs`） | — | 1 | 3 | `/api/page-access` | [page_access](../features/page_access/README.md) |
| **合计** | **26 个 ORM 模型类** | **3 个 Enum 符号** | **26** | **132** | — | 另加 3 个根级自定义端点 = 135 自定义对；加 4 个 FastAPI 文档对 = **139** |

注意：`MODEL_OWNERSHIP` 字典里的符号总数是 29（26 个 ORM 类 + 3 个 Enum）。Enum 类（`UserRole`、`Gender`、`AttendanceStatus`）与 `users`、`students`、`attendance` 的同名模型符号一起定义在对应 `models.py` 中并由 `app/models/__init__.py` 导出，但它们本身不是数据库表。

## 3. Schema 归属（90 个类）与聚合包

### 3.1 归属分布

`tests/test_architecture.py` 的 `SCHEMA_OWNERSHIP` 精确锁定 90 个原始 Schema 类（含 `UserRole`、`Gender`、`AttendanceStatus` 在 schemas 侧的对应类型/枚举定义——实际 90 个类名清单以测试中的 `ALL_ORIGINAL_SCHEMA_NAMES` 为准，与 `models` 侧同名符号互不冲突）：

| 领域 | Schema 类数 | 主要 Schema 类（完整清单见归属测试与各域 `schemas.py`） |
|---|---:|---|
| `auth` | 4 | `ProfileUpdate`、`LoginRequest`、`Token`、`TokenData` |
| `users` | 5 | `UserRole`、`UserBase`、`UserCreate`、`UserUpdate`、`UserResponse` |
| `classes` | 3 | `ClassCreate`、`ClassUpdate`、`ClassResponse` |
| `students` | 6 | `Gender`、`StudentBase`、`StudentCreate`、`StudentUpdate`、`StudentResponse`、`StudentListResponse` |
| `subjects` | 8 | `SubjectCreate`、`SubjectUpdate`、`SubjectResponse`、`ExamTypeFullScoreCreate`、`ExamTypeFullScoreResponse`、`ClassSubjectCreate`、`ClassSubjectUpdate`、`ClassSubjectResponse` |
| `scores` | 6 | `ExamFullScoreUpsert`、`ScoreBase`、`ScoreCreate`、`ScoreUpdate`、`ScoreResponse`、`ScoreListResponse` |
| `attendance` | 6 | `AttendanceStatus`、`AttendanceBase`、`AttendanceCreate`、`AttendanceUpdate`、`AttendanceResponse`、`AttendanceListResponse` |
| `dashboard` | 3 | `ClassRanking`、`DashboardStats`、`StudentRanking` |
| `semesters` | 3 | `SemesterCreate`、`SemesterUpdate`、`SemesterResponse` |
| `logs` | 2 | `OperationLogResponse`、`OperationLogListResponse` |
| `points` | 17 | `PointRule*`、`StudentPointResponse`、`PointRecord*`、`PointItem*`、`PointExchange*`、`PointAddRequest`、`PointRankingResponse`、`PointStatsResponse` 等 |
| `settings` | 3 | `SystemSettingResponse`、`SystemSettingUpdate`、`SystemSettingsResponse` |
| `seating` | 3 | `SeatingStudent`、`SeatingSaveRequest`、`SeatingChartResponse` |
| `conduct` | 4 | `ConductSummaryResponse`、`ConductDetailCreate`、`ConductDetailUpdate`、`ConductDetailResponse` |
| `teachers` | 3 | `TeacherCreate`、`TeacherUpdate`、`TeacherResponse` |
| `homework` | 5 | `HomeworkBase`、`HomeworkCreate`、`HomeworkUpdate`、`HomeworkResponse`、`HomeworkListResponse` |
| `notifications` | 5 | `NotificationBase`、`NotificationCreate`、`NotificationUpdate`、`NotificationResponse`、`NotificationListResponse` |
| `page_access` | 4 | `PageAccessItem`、`PageAccessBatchUpdate`、`PageAccessResponse`、`MyPageAccessResponse` |
| `analytics`、`parent` | 0 | 无独立 `schemas.py`（直接复用其他域 Schema 或返回字典/Response） |
| **合计** | **90** | — |

### 3.2 聚合规则

- `app/models/__init__.py` 从各归属域 `models.py` 显式导入并 `__all__` 导出 29 个符号；`app/schemas/__init__.py` 同理导出 90 个符号。
- 测试同时断言：
  1. `getattr(app.models, name) is getattr(app.modules.<d>.models, name)`（聚合导出与领域定义为同一对象，不是重新声明的副本）；
  2. `cls.__module__ == "app.modules.<d>.models"`（真实定义位置未漂移）；
  3. `app/main.py` 在调用 `Base.metadata.create_all` 前先 `import app.models`（保证 26 张表全部注册到 `Base.metadata`），`app/alembic/env.py` 同样先 `import app.models` 再读取 `Base.metadata` 作为 `target_metadata`。
- 跨域 Schema 复用必须显式导入，例如 `dashboard/schemas.py` 中 `DashboardStats.recent_scores` 类型为 `list[ScoreResponse]`，从 `app.modules.scores.schemas` 显式导入 `ScoreResponse`（测试用 `typing.get_args` 校验类型参数确为该 `ScoreResponse`）。

## 4. Alembic 与数据库初始化

- **迁移目录内嵌**：`app/alembic/` 随 wheel 一起打包（`pyproject.toml` 的 `[tool.setuptools.package-data]` 包含 `alembic/*.py`、`alembic/*.mako`、`alembic/versions/*.py`），无需源码仓库根下的外部 `alembic.ini`。
- **URL 解析优先级**（`app/alembic/env.py`）：环境变量 `ALEMBIC_DATABASE_URL` > 程序化 Alembic `Config` 的 `sqlalchemy.url` > `Settings.DATABASE_URL`。SQLite 自动开启 `render_as_batch=True`；在线迁移使用 `pool.NullPool`。
- **sys.path 处理**：`env.py` 仅在源码仓库布局（上两级存在 `pyproject.toml`）且项目根尚未出现在 `sys.path` 时补充项目根路径；wheel 安装进 `site-packages` 后不污染 `sys.path`，直接导入已安装的 `app.*`。
- **当前 4 个迁移版本**（位于 `app/alembic/versions/`）：
  1. `4f0f45de5d48_initial_schema.py`（初始全量表结构）；
  2. `b7e2d5f04a93_homework_archive.py`（作业归档字段）；
  3. `d4c7a8c97648_full_score_system_subject_default_exam_.py`（三层满分体系：科目默认/考试类型默认/场次实例）；
  4. `a1f3c8e92b71_grade_avg_and_score_date_type.py`（年级单科均分表与 `Score.exam_date` 纯日期类型）。
- **bootstrap 分流**（`app/bootstrap.py` 的 `init_database`）：
  - 显式传入 `data_dir` 时，数据库定位只读取目标目录 dotenv 中的 `DATABASE_URL`（或回退 `<data_dir>/ddclass.db`），不消费父进程残留的环境变量 `DATABASE_URL`。
  - 若库中已有 `alembic_version` 且版本号属于已知 revision 集合（`managed`）：执行程序化 `alembic upgrade head`。
  - 否则视为旧版非 Alembic 库（`legacy`）：执行 `Base.metadata.create_all` + `alembic stamp head`（若存在无法识别的 `alembic_version` 版本号，先清空该表再 stamp）。
  - `--reset-db`：显式请求时 `drop_all` 并删除 `alembic_version` 后重建；正常启动绝不重置已有数据。
  - 迁移后幂等执行种子：13 个标准科目（语文、数学、英语、生物、地理、道德与法治、历史、体、音、美、信、口、书）由 `app/main.py` 的 `seed_standard_subjects()` 补齐缺失项，6 个默认系统设置由 `app/modules/settings/service.py` 的 `seed_default_settings(db)` 补齐（`system_name`、`login_background`、`system_logo`、`system_intro`、`copyright`、`use_bing_background`，布尔值统一序列化为 `'true'`/`'false'`），已存在的键与用户自定义值绝不覆盖。

## 5. `app/core` 各模块职责

| 文件 | 关键导出 | 职责与关键约定 |
|---|---|---|
| `app/core/config.py` | `Settings`、`settings`、`BASE_DIR` | pydantic-settings 配置；每次实例化按 `TEACHER_DESK_ENV_FILE` > `TEACHER_DESK_DATA_DIR/.env` > `cwd/.env` 解析 dotenv；环境变量 > dotenv > 默认值；弱 `SECRET_KEY`（`.strip().lower()` 比对）打印新随机密钥建议并 `SystemExit(1)`；`SERVER_IP` 仅用于启动访问提示与 CORS 默认来源拼接；`PUBLIC_ACCESS`/`CPOLAR_AUTHTOKEN` 控制 cpolar 隧道 |
| `app/core/database.py` | `engine`、`SessionLocal`、`Base`、`get_db` | 以 `settings.DATABASE_URL` 创建 engine；`SessionLocal(autocommit=False, autoflush=False)`（查询聚合/查重前如需让未提交写入对后续查询可见，必须显式 `db.flush()`）；FastAPI 依赖 `get_db` 在请求结束时关闭 Session |
| `app/core/security.py` | `pwd_context`、`oauth2_scheme`、`verify_password`、`get_password_hash`、`create_access_token`、`get_current_user`、`get_current_active_user` | `CryptContext(schemes=["bcrypt"], deprecated="auto")`；`OAuth2PasswordBearer(tokenUrl="/api/auth/login")`；HS256 JWT，过期分钟数取 `ACCESS_TOKEN_EXPIRE_MINUTES`（默认 1440）；`get_current_active_user` 对停用账号返回 400 |
| `app/core/permissions.py` | `is_admin`、`is_class_teacher`、`is_teacher`、`is_staff`、`is_admin_or_class_teacher`、`can_manage_*` 系列 | 全项目唯一角色判断入口，统一对 `User.role` 做 `strip().lower()` 容错；`is_teacher` **仅指任课教师**（不含 admin / 班主任），`is_staff` 才是三种角色之一。各 router 不得自定义同名函数（见 `tests/test_permissions.py`） |
| `app/core/dependencies.py` | `get_accessible_class_ids`（以及复用导出相关依赖） | **班级数据范围唯一实现位置**（旧版位于 classes router，2.0 唯一归属此处）：admin 返回全部 `Class.id`；非 admin 且 `user.class_id` 非空返回 `[user.class_id]`；否则返回 `[]`。`app/modules/classes/router.py` 直接导入复用该函数，测试断言两处引用为同一函数对象（`is`） |
| `app/core/ratelimit.py` | `LoginRateLimitMiddleware`、`ParentRateLimitMiddleware` 及限流器单例 | 进程内存滑动窗口限流，只拦截特定方法+路径；429 返回 JSON 与 `Retry-After` 响应头；客户端标识优先取 `X-Forwarded-For` 首段 `.strip()`，缺失回退 `request.client.host`；阈值与失败判定详见 [数据与权限 §安全与限流](data-and-permissions.md) |
| `app/core/spa.py` | `RESERVED_FIRST_SEGMENTS`、`SPAStaticFiles`、`SPAStaticMount` | 保留首段 `{"api", "docs", "redoc", "openapi.json", "health"}`（挂载教师端时额外加入 `"parent"`）；`SPAStaticMount(Mount)` 处理裸挂载路径（无尾斜杠）重定向/服务且不产生 `methods`，不计入 139 路由对 |

中间件执行顺序注意：`app/main.py` 代码依次调用 `add_middleware(CORSMiddleware, ...)`、`add_middleware(ParentRateLimitMiddleware)`、`add_middleware(LoginRateLimitMiddleware)`。Starlette 将后注册的中间件包在外层，因此请求实际进入顺序为 **LoginRateLimit → ParentRateLimit → CORS → 路由处理函数**；响应返回顺序相反。

## 6. 路由注册、139 基线与 OpenAPI parity

- `app/main.py` 使用**绝对导入**显式导入 20 个领域的 `router`（如 `from app.modules.scores.router import router as scores_router`），再逐一 `application.include_router(...)`（不带额外 `prefix`，前缀写在各域 `APIRouter(prefix=...)` 中）。
- 3 个根级自定义端点直接装饰在 `application` 上：
  - `GET /`：当存在内嵌教师端 `index.html` 且 UI 开启时返回 `FileResponse`，否则返回 JSON `{"message": "班级管理系统 API", "status": "running"}`；
  - `GET /health`：返回 `{"status": "healthy"}`；
  - `GET /api/bing-background`：使用 `httpx`（超时 10 秒）请求必应每日壁纸，失败时返回 `{"url": ""}` 而不抛出 500。
- **139 `(method, path)` 基线**：`tests/test_architecture.py` 中的 `test_openapi_routes_match_baseline` 遍历 `app.routes`，收集非空 `route.methods` 并排除 `HEAD`、`OPTIONS`，断言集合与 `tests/fixtures/api_and_model_baseline.json` 的 139 对完全相等，且 `/api/` 前缀路径集合完全相等；另在全新子进程（`DATABASE_URL=sqlite:///:memory:`、独立测试 `SECRET_KEY`）复核 139 路由对与 26 表，避免 `sys.modules` 缓存掩盖导入顺序问题。
- OpenAPI parity：`create_app()` 的 `FastAPI(version=__version__)` 版本号取自 `app/__init__.py`（`2.0.0`）。路由路径、方法、Pydantic 模型与 `OAuth2PasswordBearer` security scheme 保持原契约，因此 OpenAPI 中的路径与方法集合与基线一致；`Mount` 不进入 OpenAPI paths。
- 更改接口纪律：任何新增、删除、改方法或改路径的操作都会使 139 基线测试失败。2.0 重构期内不允许变更既有 API；后续版本若确需演进 API，必须走显式 ADR、同步更新基线 fixture、CHANGELOG 与 SemVer 判断（见 [ADR 0003](adr/0003-i18n-and-versioned-delivery.md)）。

## 7. 服务层与跨模块调用规则（以 `tests/test_architecture.py` 为准）

### 7.1 AST 级硬约束

`test_import_boundaries_ast_scan` 与 `test_no_stale_imports_in_tests_and_root_scripts` 对全仓库（`app/`、`tests/`、根 `*.py`、`app/alembic/`）做 AST 与正则扫描：

1. **router 导入唯一许可点**：除 `app/main.py` 的绝对导入外，任何 `app/` 下的 `.py` 文件都禁止 `import app.modules.<d>.router` 或 `from app.modules.<d>.router import ...`，也禁止 `from app.modules.<d> import router`（含相对导入解析后命中 `app.modules.*.router` 的情况）。
   - 推论：`service.py` **不能导入本域或他域的 `router`**，从而避免 HTTP 层 ↔ 服务层反向依赖与循环导入。
2. **旧模块导入全面禁止**：`app/`、`tests/`、根 `*.py`、`app/alembic/` 中禁止出现 `app.routers`（或子模块）以及旧扁平模块 `app.auth`、`app.database`、`app.permissions`、`app.ratelimit`、`app.config`、`app.scoring`、`app.services`（含 `from app import auth` 形式，连子进程 `-c` 字符串常量中的旧式 import 语句也会被正则拦截）。新导入应写 `app.core.security`、`app.core.database`、`app.core.permissions`、`app.core.ratelimit`、`app.core.config`、`app.modules.scores.service` 等。
3. **共享接口完整性**：测试强制断言以下共享符号存在且可调用/属性一致：
   - `app.core.dependencies.get_accessible_class_ids` 可调用，且 `classes.router.get_accessible_class_ids is deps.get_accessible_class_ids`；
   - `app.modules.scores.service` 导出函数 `_exam_date_key`、`materialize_exam_full_scores`、`normalize`、`rate_band`、`resolve_full_score` 与常量 `COMMON_EXAM_TYPES`、`DEFAULT_FULL_SCORE`、`EXCELLENT_RATE_LINE`、`LOW_RATE_LINE`、`PASS_RATE_LINE`；
   - `app.modules.logs.service.LogService` 具有静态/类方法 `log`、`log_create`、`log_delete`、`log_export`、`log_login`、`log_update`；
   - `app.core.security` 具有 `create_access_token`、`get_current_active_user`、`get_current_user`、`get_password_hash`、`verify_password`、`pwd_context`、`oauth2_scheme`。

### 7.2 跨模块调用实际形态

- 当前跨域复用主要是**导入他域 `models` / `schemas` / 共享 `service`**，而不是互相调用 HTTP 接口或导入 router。例如：
  - `scores/service.py` 导入 `subjects.models`（解析 `Subject.full_score` 等满分来源）；
  - `scores/router.py`、`analytics/router.py`、`dashboard/router.py` 导入 `scores.service` 的满分解析/折算函数与 `scores.models`；
  - `auth/router.py`、`scores/router.py`、`users/router.py` 调用 `logs.service.LogService` 写操作日志；
  - 各业务 router 广泛导入 `classes.models`、`students.models`、`users.models` 做班级范围与关联校验。
- **服务层落位**：目前只有 3 个显式 `service.py`——`logs`（操作日志写入）、`scores`（满分解析、折算、三率分档、考试日期键与场次满分物化，满分口径**唯一实现**）、`settings`（默认设置种子与批量 upsert，`serialize_setting_value` 处理布尔转 `'true'/'false'`）。其余域的业务逻辑保留在各域 `router.py` 内（与 FastAPI 依赖注入同事务 `db` 协作）；当逻辑需要被多域复用（如满分计算）或需要脱离路由单测时，才下沉到本域 `service.py`。
- **事务与级联约定**：
  - 所有写操作由路由层显式 `db.commit()`，异常路径 `db.rollback()`；多行批量写入（如成绩 `/batch`）必须保证整批原子性，失败返回明确结果（`scores` 批量导入异常整批回滚并返回 `success: 0`）。
  - 因 `SessionLocal` 设置 `autoflush=False`：在循环内 `db.add()` 后立刻查询数据库做唯一性/汇总校验（如成绩/学号查重、超行分汇总 `SUM` 重算），必须先 `db.flush()` 或自行维护批内集合（如学生批内学号 `batch_seen`）。
  - 删除级联不用依赖数据库裸 `ON DELETE CASCADE` 碰运气，而是在应用层同事务显式清理或拒绝删除（完整六类级联表见 [数据与权限 §删除级联](data-and-permissions.md)），确保不会产生外键残留 500。

## 8. CLI、bootstrap 与单端口 SPA 托管

### 8.1 CLI 与 `run.py`

- 入口映射：`pyproject.toml` 的 `[project.scripts]` 声明 `teacher-desk = "app.cli:main"`；根目录 `run.py` 只是薄封装，调用 `app.cli.main(default_data_dir=Path(__file__).resolve().parent)`（即以仓库根为默认数据目录）。
- **argparse 零副作用优先**：`app/cli.py` 先构建 parser 并 `parse_args`（因此 `teacher-desk --help` 和 `--version` 不会导入 config、不会生成 `.env` 或数据库文件），参数解析完成后才加载运行时配置与执行 bootstrap。
- 参数一览：

| 参数 | 作用 |
|---|---|
| `--host` / `--port` | 监听地址与端口（默认读取 `Settings.BACKEND_HOST`/`8001` 等；缺省 `--host` 为 `0.0.0.0`，端口 `8001`） |
| `--reload` | 开启 uvicorn 热重载（仅开发使用；`npm run dev:api` 即 `python run.py --reload`） |
| `--init-only` | 只执行运行时环境生成与数据库初始化/迁移/种子，随后退出，不启动 HTTP 服务 |
| `--reset-db` | 初始化前删表（含 `alembic_version`）后重建（危险，显式使用） |
| `--data-dir` | 指定运行时数据目录（`.env`、SQLite 默认落点与可选示例 Excel 查找基准） |
| `--env-file` | 显式指定 dotenv 路径（高于默认 `.env` 查找链） |
| `--xlsx` / `--no-xlsx` | 指定种子成绩 Excel 路径 / 跳过示例成绩导入 |
| `--no-seed` | 跳过默认演示账号、班级、学期等种子（基础科目与系统设置仍会幂等补齐） |
| `--no-ui` / `--static-dir` | 关闭内嵌前端托管（等效 `TEACHER_DESK_NO_UI=1`）/ 指定自定义静态目录 |
| `--public` | 本次启动临时开启 cpolar 隧道（等同 `PUBLIC_ACCESS=true`） |
| `--version` | 打印版本号并退出 |

- **cpolar 隧道清理**：启用公网模式时 CLI 先 `cpolar authtoken <CPOLAR_AUTHTOKEN>`，再对后端单一端口执行 `cpolar http <port> -log stdout -log-level INFO` 并解析公网 URL；找不到二进制、`CPOLAR_AUTHTOKEN` 为空或启动失败均只打印警告不阻断本地服务。进程退出时 CLI 负责 terminate 隧道子进程，避免后台残留。

### 8.2 单端口 SPA 托管规则

`app/main.py` 的 `_resolve_static_dirs` 与 `create_app` 按以下优先级定位静态目录：

1. `static_dir` 参数或默认包内 `app/static/`：
   - 若存在 `<base>/web/index.html`（规范内嵌布局），教师端目录为 `<base>/web`，家长端目录为 `<base>/parent`（对应 `app/static/parent/index.html`）；
   - 否则兼容扁平布局 `<base>/index.html`（仅教师端单目录场景）。
2. 环境变量 `TEACHER_DESK_NO_UI` 为真或 `create_app(static_dir=False)` / `--no-ui` 时，不挂载 SPA（或仅保留 API 行为，`/` 返回 JSON 服务信息）。
3. 挂载顺序：**先挂载家长端 `/parent`（`SPAStaticMount`），后挂载教师端 `/`**，防止 `/` 捕获 `/parent/...`。
4. `SPAStaticFiles` 回退 `index.html` 的精确条件（全部满足才回退，否则返回 JSON `{"detail": "Not Found"}` 404）：
   - 请求路径不包含 `..`（防目录穿越）；
   - 路径首段不在 `reserved_prefixes` 中（`api`、`docs`、`redoc`、`openapi.json`、`health`，教师端额外含 `parent`）——因此未知 `/api/foo` 返回 JSON 404 而非 HTML；
   - 首段不是 `assets`（`assets/*` 缺失静态资源直接 404，不返回 HTML 以免浏览器把 HTML 当 JS 执行导致 MIME 报错）；
   - 末段不含 `.`（带扩展名的静态文件缺失不回退 HTML）；
   - 回退目标 `index.html` 存在；非回退类错误（如非 GET/HEAD 方法命中静态资源的 405）转为 JSON 404 处理。
5. 前端 `BrowserRouter` 与上述回退配合：教师端深链接如 `/students`、家长端内嵌深链接如 `/parent/scores` 在直接刷新时均能拿到对应 `index.html`，随后由客户端路由接管。

## 9. 相关文档

- [架构总览](overview.md)
- [数据与权限](data-and-permissions.md)
- [目录与命名规范](directory-conventions.md)
- [测试与验收策略](testing.md)
- [ADR 0001：领域 Monorepo 与 React + Tailwind](adr/0001-domain-monorepo-react-tailwind.md)
- 各域接口明细链接汇总见 [数据与权限 §20 个路由模块 API 摘要](data-and-permissions.md) 与 [文档总索引](../README.md)。
