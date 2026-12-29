# 家长模块（parent）后端文档

本文件描述 Teacher Desk 后端 `app.modules.parent` 领域模块：面向家长的免登录只读查询接口、面向教师/管理员的学生家长码生成与撤销接口，以及作用于家长查询接口的限流与封禁策略。家长端浏览器界面的组件、状态与国际化实现见文末链接的专题文档 [家长端 React 应用](../parent_portal/README.md)。

## 1. 模块职责与边界（模块职责与不负责什么）

负责什么：

- 家长码生命周期管理：单个学生生成/重置家长码、批量生成家长码、撤销家长码，统一挂在 /api/parent 前缀下，需要教师端 JWT 与教职工权限。
- 家长凭家长码免登录只读查询：验证家长码、查询孩子基本信息、历次成绩原始分、班级与全校通知、班级作业、成绩与考勤统计概览。
- 家长查询接口防爆破：通过 `ParentRateLimitMiddleware` 对所有 GET /api/parent/* 请求实施单客户端请求配额、单客户端失败封禁、全局失败预算三层防护。

不负责什么（边界）：

- 不实现家长账号、密码或家长端 JWT：家长身份凭证就是 URL 路径中的 8 位家长码，家长查询接口不校验 Bearer Token，也不签发 Token。
- 不负责学生档案增删改、成绩录入与满分模型、考勤录入、作业与通知的发布编辑：这些分别归属 students、scores、attendance、homework、notifications 领域模块，本模块只读取其 ORM 数据。
- 不记录家长已读回执：通知已读模型 `notification_reads` 面向教师用户 `user_id`，本模块的通知查询为纯只读。
- 不含独立 ORM 表，也不含本目录下的 schemas / service 文件：`app/modules/parent` 目录仅有 __init__.py 与 router.py，接口直接返回字典，复用其他领域 ORM 模型。
- 不渲染前端页面：浏览器 HTML 入口由 `app/main.py` 中的 `SPAStaticMount` 挂载；前端交互状态机在 React 应用中实现。

## 2. 入口与角色（使用者/角色与入口 URL、重定向）

| 角色 | 凭证与权限 | 可用接口范围 | 入口 URL |
|---|---|---|---|
| 家长（未注册账号） | 8 位家长码（URL 路径参数），无需 JWT | 6 个 `GET` 查询接口（verify、student、scores、notifications、homework、stats），受 `ParentRateLimitMiddleware` 约束 | 单包部署：http://<host>:8001/parent/（SPA 内 /login 等路由在浏览器侧解析为 /parent/login）；独立前端开发服务器：默认 http://localhost:5174/ |
| 管理员（admin） | 教师端 JWT（`Authorization: Bearer ...`），`is_staff` 为真，`get_accessible_class_ids` 返回全部班级 ID | 3 个家长码管理接口，可操作所有班级学生 | 教师端学生管理界面（前端教师应用内学生页调用接口）；API 前缀 /api/parent/students |
| 班主任 / 任课教师（class_teacher / teacher） | 教师端 JWT，`is_staff` 为真，`get_accessible_class_ids` 仅返回 `user.class_id`（无 `class_id` 时为空列表） | 3 个家长码管理接口，仅能操作本班学生；越班或越权返回 403 | 同上（教师端界面） |

后端静态挂载与重定向规则（见 `app/main.py` 与 `app/core/spa.py`）：

- `app/main.py` 通过 `application.include_router(parent_router)` 挂载 APIRouter(prefix="/api/parent", tags=["家长端口"])，并通过 `application.add_middleware(ParentRateLimitMiddleware)` 注册限流中间件。
- 单包模式下，当解析到家长端静态入口文件（优先 <static>/parent/index.html 布局，默认目录为包内 static 目录或 `TEACHER_DESK_STATIC_DIR` 指向目录）时，在 /parent 挂载 `SPAStaticMount`（SPAStaticFiles(..., html=True)）。因此浏览器直接访问 /parent/、/parent/login、/parent/scores 均返回家长端 HTML 与静态资源，而接口请求始终走 /api/parent/...。
- 挂载教师端根 SPA（/）时，保留首段集合为 RESERVED_FIRST_SEGMENTS | {"parent"}（`RESERVED_FIRST_SEGMENTS` 含 api、docs、redoc、openapi.json、health），确保 /parent 不会被教师端 SPA 回退抢占。
- 未知 /api/... 路径返回 JSON 404（{"detail": "Not Found"}）而非 HTML；非 API 的未知前端路径由 SPA 回退到对应应用的 index.html（非 HTML 请求或带资源扩展名的缺失文件按 `SPAStaticFiles` 规则处理）。
- 家长码管理接口未携带或携带无效 JWT 返回 401（带 `WWW-Authenticate: Bearer`），用户被停用返回 400（`Inactive user`），非教职工或越班返回 403，学生不存在返回 404。

## 3. 代码地图（精确到仓库相对路径与关键导出）

| 文件路径 | 关键导出 / 函数 / 类 | 作用 |
|---|---|---|
| `app/modules/parent/router.py` | `router`（APIRouter(prefix="/api/parent", tags=["家长端口"])） | 本模块全部 9 个端点路由定义 |
| `app/modules/parent/router.py` | `generate_parent_code()` | `secrets.token_hex(4).upper()` 生成 8 位大写十六进制家长码 |
| `app/modules/parent/router.py` | `_code_expired(student)` | 按 `parent_code_expires` 是否带时区比较过期时间 |
| `app/modules/parent/router.py` | `verify_parent_code` / `get_student_by_parent_code` | 验证家长码 / 按家长码查学生详情 |
| `app/modules/parent/router.py` | `get_student_scores_by_parent_code` / `get_student_stats_by_parent_code` | 成绩分页列表 / 成绩与考勤统计 |
| `app/modules/parent/router.py` | `get_class_notifications_by_parent_code` / `get_class_homework_by_parent_code` | 班级（含全校）通知分页 / 班级作业分页 |
| `app/modules/parent/router.py` | `generate_student_parent_code` / `batch_generate_student_parent_codes` / `revoke_student_parent_code` | 教师端生成、批量生成、撤销家长码 |
| `app/modules/parent/__init__.py` | 包初始化 | 领域包标识（模型聚合由全局 models 聚合层完成，本域无自有表） |
| `app/core/ratelimit.py` | `SlidingWindowLimiter`、`ParentRateLimitMiddleware`、`parent_limiter`（别名 `limiter`） | 滑动窗口限流算法与家长端中间件；常量 `PARENT_MAX_REQUESTS_PER_MINUTE`、`PARENT_FAILURE_LIMIT`（别名 `CLIENT_FAILURE_LIMIT`）、`PARENT_GLOBAL_FAILURE_LIMIT_PER_MINUTE` |
| `app/main.py` | `create_app` 相关装配逻辑 | 注册 `ParentRateLimitMiddleware`、`parent_router`，挂载 /parent SPA |
| `app/core/security.py` | `get_current_user`、`get_current_active_user` | 教师码管理接口的 JWT 认证与活跃用户校验 |
| `app/core/permissions.py` | `is_staff`、`is_admin` | 教职工角色判定（admin、class_teacher、teacher，大小写容错） |
| `app/core/dependencies.py` | `get_accessible_class_ids` | 教师可访问班级 ID 列表（admin 全部；其他取 `user.class_id`） |
| `app/core/spa.py` | `SPAStaticMount`、`SPAStaticFiles`、`RESERVED_FIRST_SEGMENTS` | 单包模式 SPA 静态托管、API 404 与前端路由回退 |
| `app/modules/students/models.py` | `Student`、`Gender` | `students` 表：`parent_code`、`parent_code_expires`、`class_id`、`gender` 等字段 |
| `app/modules/students/schemas.py` 与 `app/modules/students/router.py` | `StudentResponse` 及学生查询端点 | 学生列表/详情响应中回传 `parent_code` 供教师端展示当前码；注意：生成/批量生成/撤销码端点**不在** students 路由文件，而在 `app/modules/parent/router.py` |
| `app/modules/scores/models.py` | `Score` | `scores` 表：`student_id`、`subject_id`、`score`、`exam_type`、`exam_date`、`semester` |
| `app/modules/attendance/models.py` | `Attendance`、`AttendanceStatus` | `attendances` 表与考勤状态枚举（present / absent / late / leave） |
| `app/modules/homework/models.py` | `Homework` | `homeworks` 表（含 `is_archived` 字段） |
| `app/modules/notifications/models.py` | `Notification`、`NotificationRead` | `notifications` 与 `notification_reads` 表 |
| `tests/test_parent_ratelimit.py` | 5 个限流测试函数 | 验证有效码放行、连续失败封禁、`Retry-After`、404 计失败，以及 200 成功响应与失败计数队列行为（精确口径详见第 8.1 节） |
| `tests/test_parent_timezone.py` | 5 个过期/统计测试函数 | 覆盖 `_code_expired` 三种时区形态、全端点有效码 200、零成绩统计不崩溃 |
| `tests/conftest.py` | `_reset_rate_limiter`（autouse）、`parent_code` fixture | 每个用例前后清空限流器内存状态；提供测试家长码常量 `TESTAB12` |
| `tests/fixtures/api_and_model_baseline.json` | 路由与 ORM 表基线快照 | 冻结全部 (method, path) 路由对（含 9 条 /api/parent/*）与 26 张表名集合 |

## 4. API 表（API 清单：方法、路径、权限与查询参数）

模块内全部 9 个端点均注册在 `app/modules/parent/router.py`（前缀 /api/parent），并在 `tests/fixtures/api_and_model_baseline.json` 中有对应基线记录：

| # | 方法 | 完整路径 | 鉴权与权限 | 查询参数 / 请求体 | 成功响应字段（HTTP 200） | 主要异常状态码 | 是否限流 |
|---|---|---|---|---|---|---|---|
| 1 | GET | /api/parent/verify/{parent_code} | 公开（凭码验证，无需 JWT） | 路径 `parent_code` | 无效：{valid: false, message: "家长码无效"}；过期：{valid: false, message: "家长码已过期"}；有效：{valid: true, message: "验证成功", student_name, class_name}（班级缺失时 `class_name` 为 null） | 429（限流）；422（路径参数缺失不适用，类型均为 str） | 是（`valid:false` 计失败，`valid:true` 提前返回不清失败） |
| 2 | GET | /api/parent/student/{parent_code} | 公开（凭码） | 路径 `parent_code` | `student_id, student_name, student_no, class_id, class_name, gender, parent_code` | 404 家长码无效；403 家长码已过期；429 限流 | 是（404/403 计失败，200 清客户端失败） |
| 3 | GET | /api/parent/scores/{parent_code} | 公开（凭码） | `semester?: str`（非空时精确匹配）；page: int = 1 (ge=1)；page_size: int = 20 (1..100) | total, student_name, scores: [{id, subject_name, score, exam_type, exam_date, semester}]，按 `exam_date` 降序 | 404 无效；403 过期；422 分页参数越界（如 page<1 或 page_size>100）；429 限流 | 是 |
| 4 | GET | /api/parent/notifications/{parent_code} | 公开（凭码） | page: int = 1 (ge=1)；page_size: int = 20 (1..100) | total, notifications: [{id, title, content, priority, is_pinned, created_at, creator_name}]，排序 `is_pinned` 降序、`created_at` 降序 | 404 无效；403 过期；422 分页参数越界；429 限流 | 是 |
| 5 | GET | /api/parent/homework/{parent_code} | 公开（凭码） | page: int = 1 (ge=1)；page_size: int = 20 (1..100) | total, homeworks: [{id, title, content, subject_name, due_date, created_at, creator_name}]，按 `created_at` 降序 | 404 无效；403 过期；422 分页参数越界；429 限流 | 是 |
| 6 | GET | /api/parent/stats/{parent_code} | 公开（凭码） | `semester?: str`（仅过滤成绩，不过滤考勤） | student_name, class_name, semester (入参或 "全部"), total_exams, average_score, total_attendance_days, attendance_rate | 404 无效；403 过期；429 限流 | 是 |
| 7 | POST | /api/parent/students/{student_id}/generate-code | JWT + `is_staff` + 目标学生班级在 `get_accessible_class_ids` 内 | 路径 `student_id: int` | `student_id, student_name, parent_code, expires_at` | 400 用户停用；401 未认证；403 非教职工（"只有教师可以操作"）或越班（"只能操作自己班级的学生"）；404 学生不存在；422 `student_id` 非整数 | 否（非 GET） |
| 8 | POST | /api/parent/students/batch-generate-codes | JWT + `is_staff`（逐个学生再按可访问班级过滤） | JSON 请求体为整数数组 `List[int]`，如 `[1, 2, 3]`（非包裹对象） | {generated_count, students: [{student_id, student_name, parent_code}]}；不存在或越班的学生被静默跳过 | 400 用户停用；401 未认证；403 非教职工；422 请求体不是整数数组 | 否（非 GET） |
| 9 | DELETE | /api/parent/students/{student_id}/revoke-code | JWT + `is_staff` + 目标学生班级在可访问范围内 | 路径 `student_id: int` | {message: "家长码已撤销"} | 400 用户停用；401 未认证；403 非教职工或越班；404 学生不存在；422 `student_id` 非整数 | 否（非 GET） |

补充说明：

- 家长查询接口的错误响应统一为 FastAPI `HTTPException` 结构 { "detail": "..." }；`verify` 是例外——无效码和过期码也返回 HTTP 200，仅通过 `valid: false` 与 `message` 区分，因此限流中间件专门读取其响应体判定失败。
- 分页 `page` 从 1 开始，offset = (page - 1) * page_size；`total` 为过滤后的总条数（不受当前页影响），`page_size` 后端默认 20，最大允许 100。
- 第 7 个端点若学生原已有家长码，属于“重置”：直接覆盖为新随机码并重置 365 天有效期，旧码立即失效（数据库按 Student.parent_code == code 匹配不到旧值）。

## 5. 数据模型与口径（数据模型、数据口径、状态与核心业务规则）

### 5.1 数据表与关系（本模块不新建表，只读写既有表）

- `students`（模型 `app/modules/students/models.py` 的 `Student`）：
  - `parent_code`：`String`，unique=True, nullable=True, index=True。撤销时置为 `None`；学生尚未生成码时也是 `None`。
  - `parent_code_expires`：DateTime(timezone=True), nullable=True。`None` 表示永不过期（例如手工写入未设有效期的码，或测试种子数据）。
  - 其他读取字段：`id`、`name`、`student_no`、`class_id`、`gender`（`Gender` 枚举 `male`/`female`，响应取 .value）。
- `classes`（`Class`）：`id`、`name`；`verify`、`student`、`stats` 通过 `class_id` 查班级名称（`student`/`verify` 查不到班级时 `class_name` 为 `None`；`stats` 走 `student.class_obj` 关系，同样可空）。
- `scores`（`Score`）与 `subjects`（`Subject`）：按 Score.student_id == student.id 过滤；`subject_name` 取 `s.subject.name`（无关联科目时为 `None`）。`exam_date` 为 `Date` 纯日期，JSON 序列化为 `YYYY-MM-DD`；`score` 为浮点原始分；响应不返回 `full_score`、满分、排名或 `subject_id`。
- `attendances`（`Attendance`）：按 `student_id` 取全部记录；`AttendanceStatus` 为字符串枚举（`present`、`absent`、`late`、`leave`）。
- `homeworks`（`Homework`）与 `users`（`User`）：按 Homework.class_id == student.class_id 过滤；`subject_name` 取 `h.subject.name`，`creator_name` 取 `h.creator.real_name`（无发布人时为 `None`）；`due_date` 与 `created_at` 为 ISO 日期时间字符串。注意后端**没有**在此接口过滤 `is_archived`。
- `notifications`（`Notification`）：过滤条件 (Notification.class_id == None) | (Notification.class_id == student.class_id)，即全校通知（`class_id` 为 null）+ 本班通知；不返回其他班级通知。`priority` 常见值为 `normal`、`important`、`urgent`；`creator_name` 取 `n.creator.real_name`。不读写 `notification_reads`（该表以 `user_id` 记录教师用户的阅读状态）。

### 5.2 家长码生成、有效期与 `_code_expired` 判定

- 生成算法：`generate_parent_code()` = `secrets.token_hex(4).upper()`，产出 8 位大写十六进制字符（`0-9`、`A-F`），空间为 16^8（2^32）。
- 有效期：单个生成与批量生成均写入 student.parent_code_expires = datetime.now() + timedelta(days=365)（服务器本地 naive 时间），固定 365 天。
- 撤销：`revoke_student_parent_code` 将 `parent_code` 与 `parent_code_expires` 同时置为 `None` 并提交。撤销后旧码在 `verify` 返回 `valid: false, message: "家长码无效"`，在其余 5 个查询接口返回 404 `家长码无效`。
- `_code_expired(student)` 精确口径：
  - exp = student.parent_code_expires 为 `None`/假值时返回 `False`（不过期）。
  - 若 `exp.tzinfo is not None`（如 PostgreSQL `timestamptz` 取回的带时区时间），用 `datetime.now(exp.tzinfo)` 作当前时间；否则用 naive `datetime.now()`。避免 aware 与 naive 直接比较抛 `TypeError` 导致 500（历史缺陷已由时区测试固化）。
  - 过期判定为严格小于：exp < now 才算过期，恰好等于过期时刻的瞬间尚未判过期。

### 5.3 统计接口 /stats 计算口径

- `total_exams`：`score_query`（按 `student_id` 过滤，传了非空 `semester` 时再按 Score.semester == semester 过滤）取回全部行后，非空 `score` 的**记录条数**（`len(valid_scores)`）。注意：同一考试多科目各有一条成绩记录时，这里按条计数，并非按考试日期去重的“考试场次数”。
- `average_score`：round(sum(valid_scores) / len(valid_scores), 2)；无有效成绩时为数值 `0`。单位为原始分分值，绝不按满分折算成百分制。
- `total_attendance_days`：该生 `Attendance` 记录总行数（**不**按 `semester` 过滤）。
- `attendance_rate`：分子仅统计 a.status == 'present'（`AttendanceStatus.PRESENT`，迟到 `late`、请假 `leave`、缺勤 `absent` 均不计入分子）；total_days > 0 时为 round(present_days / total_days * 100, 2)，**已经是 0–100 的百分数数值**（如 `95` 表示 95%）；total_days == 0 时默认返回 `100`。消费方不得再乘以 100，也不得再除以 100 后当作原值展示。
- `semester`：返回请求传入的非空 `semester` 或字符串 `"全部"`；即使传了 `semester`，考勤部分仍统计全部记录（本接口的已知口径特点）。
- 前端首页概览消费口径与“不伪造优秀率/及格率”说明：React 家长端首页概览只展示本接口真实返回的平均成绩（`average_score`）、出勤率（`attendance_rate`）、成绩记录数（`total_exams`，前端卡片标题明确标为“成绩记录”/“Score records”，因为该字段是非空成绩记录条数而非按考试去重的场次）以及考勤天数（`total_attendance_days`）。前端概览**不展示也不推算“优秀率/及格率”**，绝不硬编码 60/85 分数线去伪造这两个比率，原因有三：其一，旧版家长首页本就没有优秀率/及格率指标，迁移不应凭空新增无依据统计；其二，本接口 `/stats` 与 `/scores` 均不返回满分 `full_score`（响应字段契约冻结），不同科目满分可能不同，没有统一的及格/优秀分母与分数线依据；其三，硬编码 60/85 在不同满分科目下会产出看似精确、实则误导家长的虚假百分比。

### 5.4 排序、筛选与字段口径汇总

- 成绩排序：`desc(Score.exam_date)`（考试日期新的在前；同日期的次级排序未指定，依赖数据库返回顺序）。
- 通知排序：desc(Notification.is_pinned), desc(Notification.created_at)（置顶优先，其次发布时间倒序）。
- 作业排序：`desc(Homework.created_at)`（创建时间倒序，不按截止日期排序）。
- 作业截止状态不在后端计算：后端原样返回 `due_date` 时间戳，由前端比较当前时间得出“已截止/进行中”。

### 5.5 限流策略、失败判定与客户端封禁（`app/core/ratelimit.py`）

作用范围：`ParentRateLimitMiddleware` 仅拦截 request.method == "GET" 且 `request.url.path` 以 /api/parent/ 开头的请求；`POST`/`DELETE` 家长码管理接口及所有其他路由完全绕过。

核心常量（`app/core/ratelimit.py` 模块级常量，非环境变量）：

| 参数 | 值 | 含义 |
|---|---|---|
| `PARENT_MAX_REQUESTS_PER_MINUTE` | 60 | 单客户端 60 秒滑动窗口内最多放行的 GET /api/parent/* 请求数（`quota_message` 使用类默认值 `"请求过于频繁，请稍后再试"`） |
| `PARENT_FAILURE_LIMIT`（别名 `CLIENT_FAILURE_LIMIT`） | 20 | 单客户端在 15 分钟（`block_seconds`）滑动窗口内累计校验失败达到 20 次即封禁该客户端 15 分钟 |
| `PARENT_GLOBAL_FAILURE_LIMIT_PER_MINUTE` | 40 | 全部客户端合计 60 秒窗口内失败达到 40 次，暂停所有家长端查询请求 1 分钟（防共享代理 IP 绕过单客户端维度） |
| `_BLOCK_SECONDS` | 900（15 分钟） | 客户端失败封禁窗口与封禁时长（失败队列元素在窗口外被 `_prune` 淘汰后自然解封） |
| `_REQUEST_WINDOW` | 60（秒） | 每分钟请求配额窗口与全局失败预算窗口 |

客户端识别（`SlidingWindowLimiter.client_key`）：

- 优先读取请求头 `X-Forwarded-For`，取逗号分隔后的**第一个 IP 并去除首尾空格**（`forwarded.split(",")[0].strip()`）。
- 没有该头时退回 `request.client.host`；仍无则记为 `"unknown"`。
- `apps/parent/vite.config.ts` 的开发代理已配置 `xfwd: true`，开发环境经 Vite 代理转发时会带上真实客户端 IP。

请求前检查顺序（`SlidingWindowLimiter.check`，threading.Lock 加锁，时间源 `time.monotonic()`）：

1. 清理该客户端 15 分钟窗口外的失败记录；若剩余失败数 ≥ 20，拒绝并返回 `blocked_message`（`"家长码校验失败次数过多，请稍后再试"`）。
2. 清理全局 60 秒窗口外的失败记录；若全局失败数 ≥ 40，拒绝并返回 `global_message`（`"当前家长端访问过于频繁，请一分钟后再试"`）。
3. 清理该客户端 60 秒窗口外的请求记录；若窗口内请求数 ≥ 60，拒绝并返回 `quota_message`（`"请求过于频繁，请稍后再试"`）。
4. 三者均未触发才放行，并把当前时间追加到该客户端 `_requests` 队列（被拒绝的请求不追加 `_requests`）。

429 响应格式（`_too_many_requests`）：

- HTTP 状态码 `429`，JSON 体 {"detail": "<对应 reason 文案>"}。
- 响应头携带 Retry-After: <秒数>，计算方式为 max(1, int(最早一条记录时间 + 窗口秒数 - 当前 monotonic 时间) + 1)，客户端与封禁维度按各自最早记录计算。

响应后失败/成功记账（`ParentRateLimitMiddleware.dispatch`）：

- 路径含 /verify/ 且状态码为 200：中间件消费 `response.body_iterator` 读取完整响应体并用原状态码/头/`media_type` 重建 `Response` 返回；解析 JSON 若 `valid` 严格为 `False`（含 {"valid": false, "message": ...}）则调用 `record_failure`（同时向该客户端失败队列和全局失败队列追加当前时间）。若 `valid` 为 `True`，直接 `return response`——**不调用 `record_success`**，即验证成功本身不清除该客户端此前累计的失败次数。
- 非 `verify`（或 `verify` 非 200）的响应：状态码为 `404` 或 `403` 时调用 `record_failure`（无效码 404、过期码 403 都会消耗客户端失败配额与全局预算）；状态码为 `200` 时调用 `record_success`，仅清除该客户端的 `_client_failures` 记录（不清除全局 `_global_failures`，全局预算只随 60 秒窗口自然淘汰）。
- 422 参数校验错误、500 服务端错误既不调用 `record_failure` 也不调用 `record_success`（但请求配额已在放行时扣除）。

## 6. 前端交互与状态流（前端/家长码交互流与状态流转）

家长端完整 React 页面状态流见 [家长端 React 应用](../parent_portal/README.md)，本节说明后端视角下的请求编排与状态迁移：

1. 绑定（登录）链路：
   - 前端先本地校验码长为 8 位，再调用 GET /api/parent/verify/{code}。
   - 返回 `valid: false`（HTTP 200）：前端不写入会话、不跳转，在登录页显示无效或过期原因；后端为该请求记一次失败（计入单客户端与全局失败预算）。
   - 返回 `valid: true`：前端继续调用 GET /api/parent/student/{code} 获取 `student_id` 与 `class_id`，仅当 `verify` 与 `student` 两个请求都成功返回后，才一次性统一写入全部 5 个会话键（`parent_code`、`student_name`、`class_name`、`student_id`、`class_id`）并跳转 /home；若 `student` 请求失败（如网络抖动、超时、403、429），前端不写任何会话键、不覆盖已有旧会话，停留在登录页显示行内错误。后端视角下，这次非 verify 的 `/student/` 200 响应本身会在中间件中触发 `record_success`（`app/core/ratelimit.py` 第 216–217 行），清空该客户端此前的失败队列，避免正常家长因早先输错几次码而在后续查询中被误伤。
2. 会话内查询链路：
   - 首页并发拉取 `student`（补充学号等详情）、`stats`（不传 `semester`，即全部学期口径）与 `scores?page=1&page_size=5`。
   - 成绩页在选定 `semester` 后按 `page_size=100` 递增 `page` 循环请求 `scores` 拉取该学期全量成绩（直到收集条数达到 `total`、某页返回空 `scores` 或达到 100 页最大保护），随后在客户端按科目/考试类型筛选并每页 10 条切片展示（翻页不再请求后端）；作业与通知页仍按 `page`、`page_size=10` 服务端分页请求对应列表，点击条目打开前端详情弹层（不再发详情请求，因为列表项已含完整 `content`）。
   - 会话期间家长码在服务端被撤销或到期：下一次列表/详情请求返回 404 或 403，前端显示错误提示与重试按钮；若前端主动退出或重新验证失败，则清理本地会话回到登录页。注意后端不会主动向已打开页面推送失效事件，前端路由守卫只检查本地是否存在 `parent_code`。
3. 限流触发链路：
   - 任一 GET /api/parent/* 被限流时返回 429 + `Retry-After`。前端登录页对 429 显示“操作过于频繁”类本地化提示；其他页显示加载失败与重试按钮，由用户稍后手动重试（不会在后台高频自动重试加剧封禁）。
4. 教师侧发码/重码/撤码链路：
   - 教师在教师端学生列表查看 `StudentResponse.parent_code`（来自 `app/modules/students/router.py`）。
   - 需要生成或重置时，前端携带教师 JWT 调用 POST /api/parent/students/{student_id}/generate-code 或批量接口；撤销时调用 DELETE .../revoke-code。这些管理操作不经家长限流中间件，完成后需刷新教师端学生列表以显示新码。

## 7. 跨模块依赖与契约（与其他模块的依赖与契约）

| 依赖方 | 依赖内容 | 契约与约束 |
|---|---|---|
| `app/core/database.py` | `get_db` 依赖注入 SQLAlchemy Session | 查询接口只读不提交事务；管理接口显式 `db.commit()` |
| `app/modules/students` | `Student` ORM（含 `parent_code`、`parent_code_expires`、`class_obj` 关系）；`app/modules/students/router.py` 的 `StudentResponse.parent_code` | 家长码字段落库在 `students` 表；本模块不写学生姓名、班级、学号等基础资料 |
| `app/modules/classes` | `Class` ORM（`name`） | 只读班级名称；学生无班级时容忍 `None` |
| `app/modules/scores` | `Score` ORM 与 `subject` 关系 | 只读原始 `score`、`exam_date`、`semester`、`exam_type`；不读取也不修改满分表 `exam_full_scores` 等 |
| `app/modules/attendance` | `Attendance` ORM 与 `AttendanceStatus` | 只读考勤状态，分子只认 `present` |
| `app/modules/homework` | `Homework` ORM 与 `subject`、`creator` 关系 | 只读 title/content/due_date/created_at/is_archived 等；不过滤归档 |
| `app/modules/notifications` | `Notification` ORM（`class_id` 为空表示全校通知） | 只读学校与本班通知；不使用 `NotificationRead` |
| `app/modules/users` 与 `app/core/security.py` | `User`、`get_current_active_user`（`get_current_user` 校验 JWT 签名与 `sub` 用户名） | 管理接口必须带有效教师 JWT 且 `is_active=True`；家长查询接口绝不调用这些依赖 |
| `app/core/permissions.py` 与 `app/core/dependencies.py` | `is_staff`、`get_accessible_class_ids` | 角色字符串集合为 `admin`/`class_teacher`/`teacher`；admin 可访问全部班级，其余按 `user.class_id` |
| `app/core/ratelimit.py` 与 `app/main.py` | `ParentRateLimitMiddleware`、全局单例 `parent_limiter` | 进程内共享实例；测试通过 `tests/conftest.py` 的 autouse fixture 调 .clear() 复位 |
| 路由与模型基线 | `tests/fixtures/api_and_model_baseline.json` | 9 条 (method, path) 路由对与 26 张表集合受架构基线测试冻结，不能增删改路径或改 HTTP 方法而不更新基线 |

反向被依赖：

- 教师端学生管理前端会读取学生接口返回的 `parent_code` 并调用本模块 3 个管理端点（具体前端调用封装见教师端 students 功能文档）。
- React 家长端通过 @parent/app/apiClient（`baseURL` 为 /api，不附带教师 JWT）消费本模块 6 个 `GET` 接口；家长码放在路径段并做 URL 编码，查询条件放在 query params。消费细节与 TypeScript 类型对应关系见 [家长端 React 应用](../parent_portal/README.md)。

## 8. 测试与验收方法（测试与验收方法、手工冒烟）

### 8.1 后端自动化测试

相关测试文件与覆盖点（均已存在于仓库）：

- `tests/test_parent_ratelimit.py`（5 个用例）：
  - `test_valid_parent_code_passes`：有效家长码正常通过验证与查询，不被误拦。
  - `test_invalid_code_blocked_after_repeated_failures`：连续使用错误码触发 `valid:false` 失败累计，达到阈值后返回 429。
  - `test_blocked_response_has_retry_after`：封禁/限流响应为 429 且带有合法的 `Retry-After` 响应头。
  - `test_404_on_other_parent_endpoints_counts_failure`：非 verify 接口返回 404 同样计入失败次数。
  - `test_success_clears_client_failures`：该测试代码（`tests/test_parent_ratelimit.py` 第 44–50 行）实际断言的事实是——连续 19 次无效 verify 后请求有效码与下一次请求均返回 200、不触发 429（具体步骤：循环 `CLIENT_FAILURE_LIMIT - 1` = 19 次请求 `/api/parent/verify/ZZZZZZZZ`，每次返回 HTTP 200 且 `valid:false` 各记 1 次失败；随后断言请求 `/api/parent/verify/{parent_code}` 有效码返回 200，再断言下一次请求 `/api/parent/verify/ZZZZZZZZ` 也返回 200）。关于限流记账与清除机制（见 `app/core/ratelimit.py`）：第 214–217 行是非提前返回响应的通用记账分支——状态码 `404`/`403` 调用 `record_failure`（第 214–215 行），状态码 `200` 调用 `record_success`（第 216–217 行）清除该客户端 `_client_failures` 失败队列（不清全局失败预算）；而 `/verify/` 的 HTTP 200 响应在第 194–212 行专用分支内于第 212 行提前 `return response`，其中 `invalid_verify`（第 207 行解析 `valid` 严格为 `False`）在第 210–211 行调用 `record_failure`，`valid:true` 则既不记失败也不执行第 216–217 行的 `record_success` 就直接返回。因此该测试第三个请求（下一次无效 verify）仍返回 200 的直接原因不是失败队列被清空，而是 `SlidingWindowLimiter.check` 在放行前先检查当前窗口失败数是否 `>= 20`：第 20 个 HTTP 请求（有效码 verify）到达时失败队列仅 19 条（< 20）故放行；有效 verify 不清也不加失败，第 21 个 HTTP 请求（下一次无效 verify）在 `check` 时队列仍为 19 条故同样放行返回 200（`valid:false`），放行后才被第 210–211 行记为第 20 次失败——此时若紧接着再发第 22 个请求，才会因失败数已达 20 而触发 429。只有非 verify 接口返回 200（如登录后续链路中的 `/student/` 200）才会真正经第 216–217 行 `record_success` 清空客户端历史失败计数。
- `tests/test_parent_timezone.py`（5 个用例）：
  - `test_expired_helper_none_or_missing`：`parent_code_expires` 为空时 `_code_expired` 返回 `False`。
  - `test_expired_helper_aware_datetime`：带时区 `tzinfo` 的到期时间与未来/过去时间比较正确，不抛 `TypeError`。
  - `test_expired_helper_naive_datetime`：naive 到期时间比较正确。
  - `test_parent_endpoints_all_200_with_valid_code`：有效家长码访问全部家长查询端点均返回 200。
  - `test_parent_stats_zero_scores_no_crash`：无成绩或零分边界下 /stats 不崩溃、不除零。
- `tests/conftest.py` 保障：
  - 导入 `app.main` 前将 `DATABASE_URL` 指向测试专用 SQLite 文件（测试目录下 `_test.db`）并设置测试专用 `SECRET_KEY`。
  - 预置测试班级与学生（Student(name="测试学生", student_no="T001", parent_code=PARENT_CODE)，其中 PARENT_CODE = "TESTAB12"）。
  - autouse fixture `_reset_rate_limiter` 在每个测试函数执行前后调用 `ratelimit.parent_limiter.clear()` 与 `ratelimit.login_limiter.clear()`，确保限流内存计数不跨用例污染。
  - 提供 `parent_code` fixture 返回有效测试码（避免测试文件反向 import conftest 触发二次执行）。

运行命令（在仓库根目录执行）：

```bash
python -m pytest tests/test_parent_ratelimit.py tests/test_parent_timezone.py -q
```

路由与表结构防漂移验收（同样由后端测试守护）：

```bash
python -m pytest tests/test_architecture.py -q
```

### 8.2 手工冒烟步骤

启动后端（开发模式默认端口见 `run.py`，下文以 `8001` 为例，替换为实际 `BACKEND_PORT`）后，可用命令行逐步验证（把 `TESTAB12` 换成数据库中有效家长码）：

```bash
# 1. 验证有效码：HTTP 200 且 valid=true
curl -i "http://127.0.0.1:8001/api/parent/verify/TESTAB12"

# 2. 验证无效码：HTTP 200 且 valid=false（注意也会消耗失败配额）
curl -i "http://127.0.0.1:8001/api/parent/verify/WRONG123"

# 3. 查询统计与分页成绩（semester 可选）
curl -i "http://127.0.0.1:8001/api/parent/stats/TESTAB12"
curl -i "http://127.0.0.1:8001/api/parent/scores/TESTAB12?semester=2025-2&page=1&page_size=10"

# 4. 分页参数越界返回 422；限流触发返回 429 并检查 Retry-After 响应头
curl -i "http://127.0.0.1:8001/api/parent/scores/TESTAB12?page=0"
```

教师管理端点冒烟（先通过 /api/auth/login 获取 admin JWT）：

```bash
TOKEN="<admin_jwt>"
curl -i -X POST -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:8001/api/parent/students/1/generate-code"
curl -i -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d "[1,2]" "http://127.0.0.1:8001/api/parent/students/batch-generate-codes"
curl -i -X DELETE -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:8001/api/parent/students/1/revoke-code"
```

预期核对点：生成的 `parent_code` 为 8 位大写十六进制且 `expires_at` 约为当前时间加 365 天；撤销后旧码 `verify` 立即变为 `valid:false`，/scores 立即返回 404；无 JWT 调管理接口返回 401。

## 9. 常见修改指南

- 改列表返回字段（如给成绩项增加字段）：
  - 修改 `app/modules/parent/router.py` 对应字典构造（如 `get_student_scores_by_parent_code` 中的 `scores` 列表项）。
  - 同步更新本文件第 4 节 API 表和 React 家长端类型 `apps/parent/src/shared/types.ts` 与展示组件。
  - 若增删的是路由本身（路径或方法变化），必须同步 `tests/fixtures/api_and_model_baseline.json` 并通过 `tests/test_architecture.py`；仅为已有端点增加响应字段不影响路由基线。
- 加查询筛选项（如给作业加学期筛选、给成绩加考试类型服务端筛选）：
  - 在 `app/modules/parent/router.py` 对应函数签名增加 `Optional[...]` 查询参数，并在 `query` 上追加过滤后再计算 `total`（先过滤、后 `count()`、再分页，保证 `total` 与页内数据一致）。
  - 同步修改 `apps/parent/src/shared/api.ts` 的参数类型与 `apps/parent/src/features/` 下对应页面的请求参数和测试（现有页面测试断言了精确 params）。
  - 注意 /stats 目前考勤查询不受 `semester` 影响；若要改这一口径，需同时评估 `tests/test_parent_timezone.py` 与前端统计展示说明。
- 改家长码长度或有效期：
  - 改 `app/modules/parent/router.py` 的 `generate_parent_code()` 与两处 `timedelta(days=365)`。
  - 长度变更属于跨端破坏性改动：必须同步 React 登录页校验常量 `PARENT_CODE_LENGTH`（位于 `apps/parent/src/shared/domain.ts`）、输入框 `maxLength` 及 `apps/parent/src/features/auth/LoginPage.test.tsx`、`apps/parent/src/shared/domain.test.ts`，并同步文档与家长通知文案。
  - 有效期改为空（永不过期）时确认 `_code_expired` 对 `None` 的处理仍然符合预期。
- 改限流阈值、封禁时长或失败判定：
  - 改 `app/core/ratelimit.py` 顶部常量或 `SlidingWindowLimiter` / `ParentRateLimitMiddleware`。注意登录限流器 `login_limiter` 共用同一 `SlidingWindowLimiter` 类但参数独立，不要把家长端阈值误改到登录限流。
  - 修改后必须运行 `tests/test_parent_ratelimit.py` 与 `tests/test_login_ratelimit.py`，并保留 `tests/conftest.py` 的 autouse 清理逻辑。
- 改权限或班级范围：
  - 教师侧改 `is_staff` 判断或 `get_accessible_class_ids` 过滤（批量接口当前对越班学生是“跳过”而非整体 403，单个接口是 403，修改时保持或明确变更这一语义差异并更新前端提示）。
  - 家长侧不要引入教师 JWT 依赖；如需额外保护，优先调整 `app/core/ratelimit.py` 策略或在网关层加固，避免破坏 `verify` 200 + `valid:false` 的既有前端契约。
- 改后端提示文案语言：
  - router.py 中 `detail` 与 `message` 当前为中文常量，`ParentApiError` 会原样透传 `detail`。React 登录页刻意不直接展示 `verify` 返回的原始中文 `message`，而是用 `mapVerifyInvalidReason` 归类到 `codeExpired`/`codeInvalid` 再经 i18n 渲染。若新增后端 `message` 类型，应同步该映射函数与 `apps/parent/src/shared/domain.test.ts`，不要在前端直接拼接展示后端中文。

## 10. 已知边界

1. 限流状态仅保存在单进程内存：`SlidingWindowLimiter` 的字典与队列位于 Python 进程内，进程重启即清零；多 worker（如多进程 gunicorn/uvicorn）部署时各进程独立计数，实际阈值会按进程数放大。若未来多进程部署需要严格全局限流，应迁移到外部共享存储（当前代码未实现）。
2. `X-Forwarded-For` 被直接信任：`client_key` 不校验来源代理是否可信。若后端直接暴露给不可信客户端而不经可信反向代理覆盖该头，攻击者可伪造不同 `X-Forwarded-For` 绕过“单客户端 60 次/分钟”与单客户端封禁维度；此时仍受“全局 40 次失败/分钟暂停 1 分钟”保护，但正常家长也会受全局暂停影响。生产部署应在反向代理层正确设置并覆盖转发头。
3. 家长码碰撞无自动重试：`parent_code` 有数据库唯一约束，而 `generate_parent_code()` 生成后直接赋值提交，没有捕获唯一约束冲突并重试的逻辑。8 位十六进制空间（约 42.9 亿）使碰撞概率极低，但高并发批量或极大存量下理论存在，发生碰撞时该次提交会失败。
4. /verify/ 成功不清除客户端历史失败：按 `ParentRateLimitMiddleware` 实现，/verify/ 返回 `valid:true` 时提前返回响应而不执行 `record_success`；只有后续非 verify 接口（如 /student/）返回 200 才会清除客户端失败计数。若某客户端在验证成功后不再请求其他接口且此前已有 20 次内失败，失败计数仍需等 15 分钟窗口自然过期。
5. 统计字段口径特殊：
   - `total_exams` 是非空成绩记录条数，同名考试多科目会重复计数。
   - `attendance_rate` 只把 `present` 算作出勤（`late` 不算出勤但计入分母），无考勤记录时默认返回 `100`（此时 `total_attendance_days` 为 0）。
   - `semester` 参数只过滤成绩，不过滤考勤，返回的 `semester` 字段只是回显参数或 `"全部"`。
6. 成绩接口不提供满分与排名：`scores` 项没有 `full_score`、满分、班级排名或百分位字段，前端无法据此严谨计算“得分率/优秀率/及格率”，只能展示原始分与均分；`average_score` 在不同科目满分不同时也是原始分直接算术平均。
7. 作业接口未过滤归档：`get_class_homework_by_parent_code` 仅按 `class_id` 过滤，未排除 `is_archived=True` 的作业；已归档作业仍可能出现在家长端列表，归档收尾口径需后续与业务统一。
8. 通知无已读/未读区分：家长端查询不关联 `notification_reads`，所有可见通知一视同仁返回，也不会因家长查看详情而写入已读状态；`creator_name` 或 `subject_name` 在关联记录缺失时可能为 `None`。
9. 家长码过期时间使用服务器本地时间生成：生成时写入的是 naive datetime.now() + timedelta(days=365) 到 `DateTime(timezone=True)` 列。SQLite 取回 naive、PostgreSQL 取回 aware（带会话时区），`_code_expired` 通过匹配时区避免了比较异常，但“到期瞬间”以数据库会话时区/服务器本地时钟解释为准；跨时区部署应保持服务器与数据库时区配置一致。
10. 接口无防枚举外部验证码/二次确认：8 位码完全依赖限流与失败预算防爆破；持有有效家长码的任何人都能读取对应学生数据，家长码本身需按隐私凭证保管（切勿写入公开日志或 URL 分享截图外发）。

---

相关文档：[家长端 React 应用](../parent_portal/README.md)
