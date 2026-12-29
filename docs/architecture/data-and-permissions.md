# 数据与权限（全系统统一口径）

本文完整吸收迁移前《功能说明》（旧版《功能说明》与《部署指南》中的业务规则部分，旧文件在 2.0 文档迁移验收后移除）的核心事实，并将所有代码位置、前端路径与接口行为更新为 2.0 实际源码现状。各域功能 README 不重复粘贴这些全局规则，只写本域差异并链接回本文。

> 核对基线：2.0 后端 20 个领域 `router.py`、`app/core/` 各模块、前端 `apps/web/src/app/` 与 `apps/parent/src/` 实际代码；接口数量以 `tests/fixtures/api_and_model_baseline.json` 的 139 个非 HEAD/OPTIONS `(method, path)` 对为唯一精确基准。

## 1. 角色体系与统一权限判断

系统有三种标准角色：

| 角色代码（`User.role`） | 中文名 | 典型身份 | 默认班级范围 | 说明 |
|---|---|---|---|---|
| `admin` | 管理员 | 校级管理员 / 系统维护者 | 全部班级 | 不受 `user.class_id` 限制；拥有全部配置写权限与日志查看权 |
| `class_teacher` | 班主任 | 某班班主任 | 仅 `user.class_id` 所指班级（未分配则空） | 日常班级业务主力；可发本班作业/通知、录分、排座、生成家长码 |
| `teacher` | 任课教师 | 任教某班/某科的教师账号 | 仅 `user.class_id` 所指班级（未分配则空） | 在 2.0 代码中数据范围与班主任同按 `user.class_id` 计算；拥有 `is_staff` 教职工身份，可执行作业写、通知本班写、考勤、座位、明细等教职工/登录级操作，但不能做仅管理员与部分专属管理员操作 |

统一判断入口：`app/core/permissions.py`（**唯一实现，禁止在各 router 内重新定义同名判断函数**，由 `tests/test_permissions.py` 验证）：

- 所有角色判断函数先对 `User.role` 做 `.strip().lower()` 大小写与空白容错，防止脏数据大小写不一致导致绕过或误判；
- `is_admin(user)`：仅 `admin`；`is_class_teacher(user)`：仅 `class_teacher`；`is_teacher(user)`：**仅指 `teacher`（任课教师）**，不包含 admin 或班主任（这是常见误读点，已按源码核实）；`is_staff(user)`：三种角色之一（admin / class_teacher / teacher），即所有教师端教职工账号；
- 复合判断：`is_admin_or_class_teacher`、`can_manage_*` 等辅助函数同样集中在该模块；`require_admin` 依赖用于返回 HTTP 403 的路由保护（定义在各路由或公共依赖中，内部走统一角色语义）。

前端补充：教师端 `authStore` 的 `isAdmin` 用 `user?.role === 'admin'` 精确匹配（后端返回标准小写值）；前端角色判断只控制菜单与按钮显示，**真正的权限裁决永远在后端**。

## 2. 班级数据范围

班级范围唯一入口为 **`app/core/dependencies.py` 中的 `get_accessible_class_ids(user, db)`**（迁移前位于旧 classes 路由模块，2.0 已收敛到 `core/dependencies.py`；`app/modules/classes/router.py` 直接导入并复用同一函数对象，由 `tests/test_architecture.py` 断言 `is` 相等）。

| 角色条件 | 返回值 | 业务效果 |
|---|---|---|
| `is_admin(user)` 为真 | 数据库全部 `Class.id` 列表 | 可访问全部班级业务数据 |
| 非 admin 且 `user.class_id` 非空 | `[user.class_id]` | 仅能读写自己所属班级数据；显式传其他班级 `class_id` 参数时校验失败返回 **403** |
| 非 admin 且 `user.class_id` 为空/未分配 | `[]`（空列表） | 任何按班级范围过滤的列表查询返回空集；显式访问/操作具体班级返回 403 |

走班级范围校验的模块包括：学生、成绩、考勤、座位、超行分、积分统计/排行/流水/加减分/兑换、作业（非 admin 列表过滤 + 写校验）、通知（可见性 + 非 admin 本班写守卫）、成绩分析、仪表盘、班级科目配置、家长码生成/批量生成/吊销等。越权访问具体对象时后端返回 **403**，不在结果中静默泄露他班数据（家长码批量生成对其中越权学生采取跳过策略，见 §11）。

## 3. 接口级权限四类表

按后端路由实际依赖（`get_current_user` / `get_current_active_user` / `require_admin` / `is_staff` / 自研守卫）归类为四级：

| 权限级别 | 覆盖接口（精确到 2.0 源码差异） | 越权结果 |
|---|---|---|
| **仅管理员（admin）** | 班级写（`POST /api/classes`、`PUT /api/classes/{class_id}`、`DELETE /api/classes/{class_id}`）；用户列表 `GET /api/users`、创建 `POST /api/users`、重置密码 `PUT /api/users/{user_id}/reset-password`、删除 `DELETE /api/users/{user_id}`（**注意用户详情/修改两个接口允许本人，见下**）；学期写 `POST/PUT/DELETE /api/semesters...` 与 `POST /api/semesters/init`（`require_admin`）；操作日志全部 3 个接口（`GET /api/logs`、`GET /api/logs/{log_id}`、`GET /api/logs/stats/summary`，含 IP/UA，`require_admin`）；页面访问配置全量读与批量写（`GET /api/page-access`、`PUT /api/page-access`）；系统设置管理读写（`GET /api/settings/all`、`PUT /api/settings/{setting_key}`、`POST /api/settings/batch-update`）；标准科目写（`POST/PUT/DELETE /api/subjects...`）；考试类型满分配置写（`POST /api/subjects/exam-type-full-scores`、`DELETE /api/subjects/exam-type-full-scores/{config_id}`）；任课教师写（`POST/PUT/DELETE /api/teachers...`）；积分规则写（`POST /api/points/rules`、`PUT /api/points/rules/{rule_id}`）；积分商品写（`POST /api/points/items`、`PUT /api/points/items/{item_id}`）；`POST /api/auth/register`（公开注册已收权给 admin，防自助提权） | 非 admin 返回 **403** |
| **教职工（`is_staff`，admin / class_teacher / teacher 之一）** | 作业写（`POST /api/homeworks`、`PUT /api/homeworks/{homework_id}`、`PUT /api/homeworks/{homework_id}/archive`、`DELETE /api/homeworks/{homework_id}`，叠加班级范围；不限仅创建者）；通知写（`POST /api/notifications`、改/删自己的或 admin 不限，叠加非 admin 本班守卫）；家长码生成 / 批量生成 / 撤销（3 个 `/api/parent/students/...` 接口，叠加班级范围）；积分加减（`POST /api/points/students/{student_id}/add`）、积分兑换（`POST /api/points/exchange`）、完成兑换（`PUT /api/points/exchanges/{exchange_id}/complete`），均叠加班级范围 | 非 `is_staff` 或越班级范围返回 **403** |
| **仅需登录 + 业务自身范围规则** | 其余业务读接口（学生/成绩/考勤/座位/超行分/仪表盘/分析/任课教师读/标准科目读/班级科目读等需班级范围；任课教师读、标准科目读、考试类型满分列表读 `GET /api/subjects/exam-type-full-scores`、积分规则/商品/流水记录读、学期读等仅需登录）；本人信息（`GET /api/auth/me`、`PUT /api/auth/profile`）；本人用户详情与修改（`GET /api/users/{user_id}`、`PUT /api/users/{user_id}` 允许 `current_user.id == user_id` 的非 admin 操作本人，但非 admin 修改时**禁止传 `role`、`class_id`、`password`**——传了返回 403，改密必须走 `PUT /api/auth/profile`，`is_active` 仅 admin 分支会写入）；通知已读（`POST /{id}/read` 需可见性，`mark-all-read` 把可见通知标已读）；超行分明细写（5 个超行分端点均需登录 + 班级范围）；座位保存/清空（登录 + 班级范围 + 只写当天）；年级均分录入/删除（`GET/POST /api/scores/grade-averages`、`DELETE /{avg_id}` 需登录 + 班级范围）；场次满分设置/清除（`PUT/DELETE /api/analytics/exam-full-score` 需登录 + 班级范围，不要求 admin）；成绩批量预览与批量删除（需登录 + 班级范围，`batch-delete` 强制要求 `class_id`）；`GET /api/page-access/my`（按当前用户 role 返回被隐藏页面） | 未登录 401；越权 403；业务约束不满足 400 |
| **公开（无需 token）** | `GET /`（内嵌 UI 开启且有 `index.html` 时返回 HTML，否则 JSON 服务信息）、`GET /health`、`GET /api/bing-background`、`GET /api/settings/public`、`POST /api/auth/login`（form 表单提交，受登录限流保护，写登录日志），以及家长端 6 个凭家长码路径参数访问的 `GET /api/parent/*` 接口（受家长端限流保护）；另有 FastAPI 文档 `/docs`、`/redoc`、`/openapi.json`、`/docs/oauth2-redirect` | 登录失败 401；家长码无效/过期按接口不同返回 200 `valid:false`、404 或 403；触发限流 429 |

补充说明：

- `GET /api/subjects/exam-type-full-scores`（考试类型满分列表）仅需登录，**写操作**（POST/DELETE）仅 admin。
- 通知的**可见范围**与写权限分离：admin 可见全部通知；其他角色只能看到 `class_id IS NULL`（全校通知）或 `class_id == user.class_id`（本班通知）——若用户没有班级则只看全校通知。详情查询与单条标记已读都经 `_require_visible` 校验（跨班返回 403）；非 admin **只能修改/删除自己创建的通知**（PUT 先校验创建者，再校验范围），`mark-all-read` 仅把当前用户可见的通知标记为已读。

## 4. 特殊接口与遗留口径提醒

### 4.1 `GET /api/points/my` 返回 400

`GET /api/points/my` 是早期为「学生账号登录查本人积分」预留的遗留接口（2.0 没有学生账号体系，只有教师三角色）：

- admin 或 `class_teacher` 调用返回 **400**（提示「教师账号没有个人积分」）；
- `teacher`（任课教师）调用时按 `Student.teacher_id == current_user.id` 查找关联学生；无关联学生或账号无班级上下文（未分配班级等）时返回 **400**；
- 教师端前端无该接口入口（积分页展示班级积分排行与学生积分，不调用 `/points/my`）。

### 4.2 通知 `class_id: 0` 哨兵与非 admin 范围守卫

源码行为以 `app/modules/notifications/router.py` 与 `tests/test_notifications_scope_guard.py` 为准：

- 数据库存储：全校通知的 `Notification.class_id` 为 **`None`（NULL）**，不是 `0`。请求 JSON 中 `class_id: 0` 只是入参哨兵，代码用 `data.class_id if data.class_id else None` 把 `0` 映射为 `None` 入库。
- **admin**：POST 可传 `class_id: 0`（或省略/传 `null`）表示发布全校通知，传具体班级 ID 表示发该班通知。
- **非 admin POST**：必须显式满足 `data.class_id == current_user.class_id`（且非空）；传 `None`、省略 `class_id`、传 `0`（全校哨兵）、传他班 ID 或在 `current_user.class_id` 为空时创建，**一律返回 403**（不能借 `0` 绕成全校通知）。
- **非 admin PUT**：先检查目标通知 `created_by == current_user.id`（否则 403，admin 不受此限）；若请求体**显式包含 `class_id` 字段**，则传 `None`、传 `0`、传非本班 ID 或在本人无班时传任意班级一律 403（非 admin 不能把自己的通知改成全校/他班）；若请求体不传 `class_id`（仅改标题、正文等字段），允许正常更新。

### 4.3 用户接口不是「全部仅 admin」

旧《功能说明》把 `/api/users` 全部标成「仅管理员」，2.0 源码实际为：

- 仅 admin：`GET /api/users`（用户列表）、`POST /api/users`、`PUT /api/users/{user_id}/reset-password`、`DELETE /api/users/{user_id}`。
- admin 或本人：`GET /api/users/{user_id}` 与 `PUT /api/users/{user_id}`（`current_user.id == user_id` 放行）。非 admin 本人调用 PUT 时不能修改 `role`、`class_id`、`password`（显式传这些字段返回 403），也不能借非 admin 分支改 `is_active`（只有 admin 分支会写 `is_active`）。普通用户改密唯一入口是 `PUT /api/auth/profile`（需正确 `old_password`，新密码至少 6 位）。
- 管理员重置密码生成 **10 位随机临时密码**（字母数字字符集剔除易混淆的 `0`、`O`、`1`、`l`、`I`），在响应 `new_password` 字段返回供弹窗展示。

### 4.4 学生 / 作业 / 考勤 / 座位 / 科目关键约束

- **学生**：学号在**班级内唯一**（后端校验 + `POST /api/students/batch` 维护批内 `batch_seen` 集合防 `autoflush=False` 下批内重复漏检）；批量导入文本解码支持 UTF-8 与 GBK 回退（中文 Windows 导出的 CSV/Excel 兼容场景）。
- **作业**（前缀 `/api/homeworks`）：
  - 列表 `archived` 参数不传表示全部，`false` 表示只看未归档（前端默认传 `false`，所以默认看不到已归档），`true` 只看已归档；非 admin 只看可访问班级（无班返回空列表）。
  - 每条计算 `due_status`，优先级：`archived`（已归档）→ `overdue`（已截止）→ `due_soon`（距截止 ≤24h）→ `ongoing`（进行中）→ `no_due`（无截止时间）；仪表盘「最近作业」只取未归档作业。
  - **PUT 可空字段语义边界**：`HomeworkUpdate` 虽然字段在 schema 上可空（Optional），但 `PUT /api/homeworks/{homework_id}` 的实现是**只在字段值 `is not None` 时才更新** `title`、`content`、`subject_id`、`due_date`。因此前端**传 `null` 无法清空作业科目或截止时间**（只能传非空值覆盖，或用未传字段表示不修改）。修改表单时不要把「留空」等同于「清空科目/截止时间」。
- **考勤**（前缀 `/api/attendance`）：`Attendance.date` 列为 DateTime，但查询按**日历日窗口**比较（兼容 `YYYY-MM-DD` 纯日期与 ISO datetime 输入，`end` 纯日期扩展到当天 `time.max`）；单条 `POST /api/attendance` 同日重复返回 400；`POST /api/attendance/batch` 按 `(student_id, 当日)` 做 upsert（批内同日去重合并，库内已有同日记录更新状态与备注，保证原子性）；`POST /api/attendance/class-batch` 按 `Attendance.date == 传入 datetime` 判断更新（**遗留差异：按精确时间戳匹配而非整天窗口**，若该生日已有非同一时间点记录可能另插一行——调用方应统一传零点时间）。统计接口 `GET /statistics/class/{class_id}` 与 `GET /statistics/student/{student_id}` 均需登录 + 班级范围。
- **座位**（前缀 `/api/seating`）：行范围 **4–12**、列范围 **4–16**；保存校验学生归属本班、姓名/学号无重复异常、坐标无冲突。`POST /api/seating/save` 强制写服务端 `date.today()`（同班同天先删后插），`DELETE /api/seating` 也只删 `created_date == today` 的记录——**即使前端传历史日期参数，服务端也不会改写或清空历史座次**；历史日期在前端只读。
- **超行分（操行分）**：5 个端点均需登录 + 班级范围；`SummaryConductScore` 汇总分恒由 `DetailConductScore` 的 `SUM(score)` 重算（重算前先 `db.flush()` 让新增/修改明细进入事务视图）；明细删光时自动删除对应的空汇总行；`GET /api/conduct/summary` 会为班级内尚无汇总行的学生补建汇总行以便展示 0 分。
- **学期**：写操作与 `POST /api/semesters/init` 仅 admin（`require_admin`）；`GET /api/semesters` 在空库（无任何学期）且调用者为 **admin** 时顺带初始化 `2024-1`…`2025-2` 默认学期，**非 admin 调用读接口不会触发写库**；删除学期时若仍有 `DetailConductScore` 引用返回 400，若只剩无明细支撑的孤儿 `SummaryConductScore` 则一并清理后删除。
- **科目**：标准科目 CRUD 与考试类型满分写仅 admin；`is_teaching`（是否授课）与 `is_score_related`（是否可录入成绩）**相互独立**；班级科目配置（`/class` 系列）读/增改删需登录 + 班级范围（新增防同班同科重复；不授课时强制清空 `teacher_id`；指定任课教师须为在职状态且被 `ClassSubject` 引用的教师删除时 400；已有成绩的班级科目拒删 400）。**标准科目改名的真实机制**：成绩与班级科目配置通过 `subject_id` 外键关联 `Subject`，展示科目名时关联查询，因此科目改名后各引用处查询即显示新名称，不需要像旧文档字面描述的那样去批量刷写成绩表字符串列；被成绩或班级科目配置引用的科目仍返回 **400 拒删**（建议改用「不授课 / 不成绩相关」软调整）。考试类型满分 POST 为幂等 upsert（覆盖同科目同考试类型旧值），删除配置后自动回落到科目默认满分。
- **任课教师**：状态仅限 `在职` / `离职`；读接口需登录，写仅 admin；被 `ClassSubject` 引用时删除返回 400。

### 4.5 页面可见性双重机制（更新为 React 实际规则）

1. **角色硬限制**：
   - 前端：`apps/web/src/app/navigation.ts` 的 `ADMIN_REQUIRED_PATHS`（`/classes`、`/users`、`/semesters`、`/logs`、`/settings`、`/page-access` 共 6 个）+ `guards.ts` 的 `routeAccessDecision` 第 3 步（非 admin 跳 `/dashboard`）。注意 `/teachers` **不在** `ADMIN_REQUIRED_PATHS` 中（旧 Vue `requiresAdmin` 也不含它）。
   - 后端：对应写接口/管理接口独立用 `require_admin` 等强制 403，绝不依赖前端路由守卫。
2. **页面访问配置（软性按角色隐藏）**：
   - 数据表 `page_access_configs`（模型 `PageAccessConfig`）；`GET /api/page-access/my` 需登录，按 `current_user.role`（注意此处查询直接以角色字符串匹配配置行，后端 `page_access/router.py` 未再做大小写归一）查询 `is_visible == False` 的记录，返回 `hidden_pages` 路径列表。
   - 前端登录/刷新时由 `authStore.fetchPageAccess()` 拉取并写入 zustand 的 `hiddenPages` 与 localStorage 键 `hidden_pages`；`pageAccessLoaded` 在本地已存在 `hidden_pages` 键时初始为 `true`，`fetchPageAccess` 的 `finally` 置 `true`。
   - `routeAccessDecision` 第 4 步：`pathname !== '/dashboard' && pageAccessLoaded && hiddenPages.includes(pathname)` 时跳 `/dashboard`，**但 `isAdmin && pathname === '/page-access'` 放行**。
   - 菜单过滤 `Layout.isMenuItemVisible` 同步读取 `hiddenPages` 隐藏菜单项（`/dashboard` 恒显，`/page-access` 对 admin 额外追加且不受隐藏影响）。
   - **不可隐藏页的保护边界（重要）**：`page_access/model.ts` 的 `isProtectedCheckbox` 在 UI 层强制保护 `/dashboard` 与 `/profile`（对全部角色）以及 `/page-access`（仅对 admin），复选框 `disabled` 且保存时恒提交 `is_visible: true`；但后端 `PUT /api/page-access` **不做非隐藏页硬校验**（只校验 `role ∈ {admin, class_teacher, teacher}`、`page_path` 以 `/` 开头并做幂等 upsert），`routeAccessDecision` 也**只硬编码豁免 `/dashboard` 和 admin 的 `/page-access`**，未对 `/profile` 硬编码豁免。正常 UI 操作下 `/dashboard`、`/profile` 不可被隐藏、admin 永不丢失 `/page-access`；绕过 UI 直接调 API 写入非保护组合时，行为以后端返回与守卫第 4 步公式为准。
   - `PUT /api/page-access` 与 `GET /api/page-access` 仅 admin；PUT 为批量幂等 upsert（`PageAccessBatchUpdate.configs`），前端 `buildBatchConfigs` 跳过 `adminOnly` 页面对非 admin 角色的配置项（与旧版保持一致）。
   - 历史孤儿行：已移除的旧页面（如旧 `/rankings`）在 `page_access_configs` 中残留的历史配置行留在库中无害，`PageAccessPage` 的 21 行矩阵（`PAGE_REGISTRY` 19 项 + `/page-access` + `/profile`）不展示它们。

## 5. 功能页面清单速览（22 路由）

完整 URL → React 页面文件 → 守卫 → `hidden_pages` 逐行对照表见 [前端架构 §2.1](frontend-architecture.md#21-路由全表)。业务功能要点与注意事项更新如下（已替换旧 Vue 文件引用）：

| 页面 | 路径 | 角色限制 | 核心功能与注意事项（2.0 现状） |
|---|---|---|---|
| 登录页 | `/login` | 公开（已登录重定向 `/`） | 账号密码登录；系统名称/Logo/背景取自公开设置与 `/api/bing-background`（壁纸开关开启时） |
| 数据仪表盘 | `/dashboard` | 全部登录角色 | 统计卡片、最近考试概况（得分率/三率/进退步/临界生 + 各科得分率图）、超行分榜、最近未归档作业（带截止状态）、最近成绩记录；首页不可隐藏 |
| 班级管理 | `/classes` | 仅 admin | 班级 CRUD；班级下仍有学生时后端 400 拒删 |
| 学生管理 | `/students` | 全部（班级范围） | 学生 CRUD、Excel 批量导入与导入结果弹窗、批量编辑、家长码生成/批量生成/吊销；班内学号唯一 |
| 换座位 | `/seating` | 全部（班级范围） | 拖拽/键盘换位、随机排序、Excel 导入导出（可原样导出再导入还原）、历史座次只读存档 |
| 超行分记录 | `/conduct-scores` | 全部（班级范围） | 汇总视图按班级/学期筛选；汇总总分恒等于明细之和 |
| 超行分明细 | `/conduct-details` | 全部（班级范围） | 明细 CRUD（不在侧栏菜单，从汇总页进入）；明细增删改后汇总自动重算、删光清理汇总行 |
| 成绩管理 | `/scores` | 全部（班级范围） | 成绩 CRUD、Excel 批量导入、年级均分录入、按条件批量删除（班级必选 + 条数预览 + 二次确认）、考试类型筛选；可录科目受 `is_score_related` 控制 |
| 考勤管理 | `/attendance` | 全部（班级范围） | 考勤记录、单条/批量/全班登记、Excel 导入导出、班级/学生统计、日历视图 |
| 成绩分析 | `/analysis` | 全部（班级范围） | 考试报告 + 学生分析双 Tab（口径见 §6）；从成绩管理跳转继承筛选条件 |
| 用户管理 | `/users` | 仅 admin | 用户 CRUD、角色与班级分配、重置 10 位随机临时密码（弹窗展示 `new_password`） |
| 任课教师 | `/teachers` | 读全部；写仅 admin | 教师 CRUD、在职状态切换；被班级科目配置引用禁止删除 |
| 科目管理 | `/subjects` | 读全部；标准科目与考试类型满分写仅 admin；班级科目配置按班级范围 | 三个面板（标准科目 / 班级科目 / 考试类型满分）；`is_teaching` 与 `is_score_related` 独立；科目改名经外键关联自动显示新名；被引用禁删 |
| 学期管理 | `/semesters` | 仅 admin（列表读接口登录即可） | 学期 CRUD 与默认学期初始化（2024-1…2025-2）；各页面学期筛选联动 |
| 操作日志 | `/logs` | 仅 admin | 日志按用户/操作/对象/日期范围查询与统计、详情（含 IP/UA） |
| 积分系统 | `/points` | 读按班级范围；加减分/兑换教职工；规则/商品写仅 admin | 积分规则、商品、兑换、流水与排行 |
| 积分展示 | `/points-display` | 全部（班级范围） | 积分投屏展示（不在侧栏菜单，直链或积分页按钮进入） |
| 作业管理 | `/homework` | 读按班级范围；写教职工 + 班级范围 | 发布/编辑/归档/删除；状态标签；默认只看未归档；已归档不进仪表盘 |
| 通知中心 | `/notifications` | 读按可见范围；写教职工 + 非 admin 本班/本人创建守卫 | 发布、置顶、已读管理、未读计数；非 admin 只能发本班且只能改/删自己创建的 |
| 系统设置 | `/settings` | 仅 admin | 系统名称/Logo/简介/版权/必应壁纸开关；保存后登录页与侧栏读取生效；布尔值存 `'true'/'false'` |
| 页面访问管理 | `/page-access` | 仅 admin | 21 个页面 × 3 角色可见性配置；保护单元格禁选；管理员始终可访问本页 |
| 个人中心 | `/profile` | 全部登录角色 | 改本人姓名/电话/密码（验旧密码，新密码 ≥6 位）；姓名/电话改动同步 `teachers` 表同名记录（取第一条）；UI 禁隐藏 |

## 6. 成绩分析口径与满分三层模型

### 6.1 满分三层模型（唯一实现 `app/modules/scores/service.py`）

满分解析**唯一实现**在 `app/modules/scores/service.py` 的 `resolve_full_score`（旧版位于旧 `app/` 下的 `scoring.py`，已删除并禁止残留导入）。解析优先级从高到低：

1. **场次实例满分**：`ExamFullScore`（按 `class_id`、`subject_id`、`exam_type`、`exam_date` 定位的具体场次实例；批量导入成绩成功时由 `materialize_exam_full_scores` 自动物化——已存在的场次实例不覆盖，事后可在考试报告页「本场满分」单独修改/清除）；
2. **考试类型默认满分**：`ExamTypeFullScore`（按 `subject_id + exam_type` 匹配，如「数学 × 模拟考试 = 150」，在科目管理考试类型满分 Tab 配置，写仅 admin）；
3. **科目默认满分**：`Subject.full_score`（需为 truthy 非空值；默认 100）；
4. **全局兜底满分**：`DEFAULT_FULL_SCORE = 100.0`。

核心常量与纯函数（均在 `scores/service.py`）：

- `DEFAULT_FULL_SCORE = 100.0`、`COMMON_EXAM_TYPES`（常用考试类型列表）；
- `EXCELLENT_RATE_LINE = 90`（优秀线得分率 90%）、`PASS_RATE_LINE = 60`（及格线得分率 60%）、`LOW_RATE_LINE = 40`（低分线得分率 40%）；
- `normalize(score, full_score)`：`round(score / full_score * 100, 1)`，即**百分制折算分（得分率百分值）保留 1 位小数**；
- `rate_band(score, full_score)` 或按得分率分档语义：得分率 **≥ 90 为 `"excellent"`**、**≥ 60（且 <90）为 `"pass"`**、**< 40 为 `"low"`**、**40 ≤ 得分率 < 60 为 `"middle"`**（中分段；`tests/test_architecture.py` 直接断言 `rate_band(90,100)=="excellent"`、`rate_band(60,100)=="pass"`、`rate_band(30,100)=="low"`、`normalize(50,100)==50.0`）；
- `_exam_date_key(value)`：把 `datetime` / `date` / 字符串 / `None` 归一为 `date` 或 `None`（字符串取 ISO 日期部分，无法解析返回 `None`）。

统一口径：

- **百分制折算得分率 = 原始分 ÷ 该场该科生效满分 × 100**（由 `normalize` 四舍五入到 1 位小数）。因为不同科目/场次满分可能不同（如数学 150、英语 120），跨科总分比较与三率计算不能直接拿原始分平均。
- **哪些指标用折算、哪些用原始分（精确到端点）**：
  - **用折算分（得分率）的指标**：考试报告 summary 的平均分（`norm_avg = norm_total / count`，即**个人各有效成绩折算分的均值**，而不是「折算总分 ÷ 科目数」在缺考科目时的简单相除——按代码为有效成绩行折算值平均）、三率（按个人折算均分 ≥90 / ≥60 / <40 统计；各科三率按各科原始分折算百分制后统计）、10 个分数段分布（90-100、80-90…共 10 段，按个人折算均分落入区间统计）、名次（按 `norm_total` 个人折算总分排序，同分同名次）、进退步对比、临界生、`dashboard` 平均分与趋势均分（`_norm_map` 得分率）、学生分析的 `average_score`（全部有效成绩折算均值）与 `rank_trend`（按班级折算总分排名）与薄弱科目判定。
  - **用原始分（同时提供满分/得分率）的指标**：`subject_analysis` 给出单科原始 `avg` / `max` / `min` + 得分率 `score_rate` 及最近一场满分 `full_score`；`exam_details` 返回原始总分/单科原始成绩；`dashboard` 单科排行 `/rankings/subjects/{subject_id}` 按原始分排序（响应附带 `full_score` 供前端展示满分）；**家长端所有成绩展示一律用原始分**（见 §7）；成绩录入表单与明细表格展示原始分。
- **录入上限校验**：成绩创建（`POST /api/scores`）、批量导入（`POST /api/scores/batch`）、修改（`PUT /api/scores/{score_id}`）均按 `resolve_full_score` 解析出的生效满分校验 **`0 ≤ score ≤ 满分`**，超界返回 400 且错误信息包含生效满分值；同时 `_check_subject_score_config` 要求该班科目已配置且 `is_score_related=True` 才允许录入。

### 6.2 考试聚合键与「一场考试」定义

- 「一场考试」在分析层以 **`exam_type` + 有效考试日期** 聚合，`_exam_key` 为 `f"{exam_type}|{YYYY-MM-DD}"`。
- **空 `exam_date` 回退与最新满分匹配修复**：当历史成绩行 `Score.exam_date` 为 `NULL` 时：
  1. 分组日期回退取 `s.exam_date or s.created_at` 的日期部分（`_exam_key` 与报告分组因此不因空日期丢记录）；
  2. `analytics/router.py` 的 `_full_score_map` 与 `_norm_of` 同样按 **`s.exam_date or s.created_at` 的有效日期**去匹配该场 `ExamFullScore` 实例满分（修复旧逻辑「分组按 `created_at` 日期但查满分只按 `exam_date=NULL` 导致漏匹配场次满分」的问题）；
  3. `_norm_of` 的折算缓存键**包含该有效日期**（避免同学生同科目不同日期但 `exam_date` 均为空的记录串用缓存折算值）。
  该回归由 `tests/test_analytics_null_date_full_score.py` 锁定。
- `/api/analytics/exams` 返回班级考试列表供筛选；前端「成绩分析」页自动继承 `/scores` 传来的筛选条件。

### 6.3 考试报告与学生分析指标明细

**考试报告（`/api/analytics/exam-report` 等，前端 `ExamReport.tsx`）**：

- 核心指标：参考人数、平均分（折算 `norm_avg`）、中位数、标准差、最高分/最低分、优秀率 / 及格率 / 低分率（按个人折算均分统计；各科指标表给各科原始均分、生效满分、得分率、各科三率与「年级均分（录入）」列及单科名次弹窗入口）。
- 分数段分布：按个人折算均分划分 10 个分数段（90–100、80–90、…）。
- 科目均衡雷达图：比较「班级」与「年级」的各科表现（年级系列取值规则见 §6.4）。
- 全员名次表与进退步：名次按个人折算总分 `norm_total`（同分同名次）；与上一场同班级考试做名次对照（进步标绿、退步标红，支持只看有变化名单）。
- **临界生名单**：找出距离优秀线（90）或及格线（60）很近的提优/补差对象。**代码真实区间为左闭右开 `[line - 5, line)`**：即优秀临界生为 **`[85, 90)`**、及格临界生为 **`[55, 60)`**（折算百分制）。旧文案写「距线 ≤5 分（折算百分制）」容易让人以为包含 90 分和 60 分本身，实际刚好 ≥90 的学生已进优秀率，不属于临界生区间。
- 「本场满分」设置：列出本场各科生效满分及来源层级（场次实例 / 考试类型默认 / 科目默认），可保存为场次实例级（`PUT /api/analytics/exam-full-score`）或删除实例级回落上层（`DELETE /api/analytics/exam-full-score`）；两者需登录 + 班级范围（不要求 admin）。

**学生分析（`/api/analytics/student/{student_id}`，前端 `StudentAnalysis.tsx`）**：

- `summary`：含 `average_score`（全部有效成绩折算均值）等汇总与历史最高/最低表现标注；
- `subject_analysis`：各科原始 `avg` / `max` / `min`、得分率 `score_rate`、最近一场满分 `full_score`（供单科对比表展示满分列）；
- `rank_trend`：历次考试在班级内按折算总分计算的排名序列（前端折线图支持多选考试过滤）；
- `weak_subjects`（薄弱科目）：判定口径为「个人整体折算均分减去该科目 `score_rate` **≥ 5 个百分点**」（即该科得分率明显低于本人整体折算水平 5 个百分点以上）；
- 单科多人趋势对比：`GET /api/analytics/subject-trend` 按选定科目 + 多名学生返回**原始分**折线序列（承接旧「班级排名」页单科多人对比能力）；
- `/api/analytics/class/{class_id}` 提供班级维度分析；`/api/analytics/comparison`（班级/对比分析）使用的是**库内数据计算的折算均分**做横向对比，**不是**人工录入的 `grade_subject_averages`（录入年级均分用于考试报告指定列与雷达图年级系列来源，两处口径不同，不要混淆）。

### 6.4 年级均分（联考参照，`grade_subject_averages`）

- 表名 `grade_subject_averages`，模型 `GradeSubjectAverage` 归属 `scores` 域（`app/modules/scores/models.py`），Schema 操作复用 `app/modules/scores/schemas.py` 与 scores 路由。
- 唯一键为 **`(semester, exam_type, exam_date, subject_id)`**（学期 + 考试类型 + 考试日期 + 科目）。因为本校系统库内往往只有一个班的成绩，无法从库内自动算出真实年级均分，故由人工录入联考/年级参照均分。
- **不回写每条成绩行**：POST `/api/scores/grade-averages` 按唯一键 upsert（**非空项执行 upsert；值为空（None）的项被忽略，绝不删除数据库里已有的值**，只跳过；如需删除单条须调 `DELETE /api/scores/grade-averages/{avg_id}`）。写入操作记录操作日志。展示端按唯一键联查即时带出，等效于「同步到该次考试该科目的所有引用处」，且无批量回写延迟与漏同步风险，也不会污染学生原始成绩行。
- 权限：`GET /api/scores/grade-averages`、`POST /api/scores/grade-averages`、`DELETE /api/scores/grade-averages/{avg_id}` 均需登录 + 班级范围（不要求仅 admin，任课/班主任可按权限录入参照值）；成绩管理页「年级均分」按钮打开 `GradeAverageDialog.tsx`。
- **展示位置与回落规则**：
  - 成绩管理页：未选中具体科目时**不显示年级均分卡片**（跨科目混合列表没有单一均分对应物）；选中科目后显示该科最近一场考试对应的录入值，未录入时显示「待录入」并提供快捷录入入口；
  - 考试报告：各科指标表含「年级均分（录入）」列；科目均衡雷达图的「年级」系列**优先使用已录入的年级均分折算/对应值**，无录入值的科目回落到按库内已有成绩计算的均值，并在图例注明数据来源，避免把库内单班均值误认为官方年级均分。

### 6.5 `Score.exam_date` 纯日期与批量删除

- `Score.exam_date` 数据库列类型为 SQLAlchemy **`Date`（纯日期，不含时分秒）**，ORM 属性为 `datetime.date` 或 `None`。
- **写入前类型转换（500 修复点）**：`scores/router.py` 的 `_parse_optional_exam_date` 在写入 ORM **之前**把入参转换为 Python `date` 或 `None`：`None` 或纯空白字符串转为 `None`；`YYYY-MM-DD` 或 ISO datetime 字符串取合法日期部分转为 `date`；非法日期字符串返回 **400**（而不是把 `str` 直接赋给 `Date` 列触发数据库驱动 500 或批量入库整批回滚）。该行为由 `tests/test_scores_date_persistence.py` 覆盖（含入库类型断言、批量失败原子回滚与 update 满分返回）。
- **批量删除（防全库误删设计）**：
  1. 前端打开 `ScoreBatchDeleteDialog.tsx`，`class_id` 为**必选条件**，先用 `GET /api/scores/batch-count`（需登录 + 班级范围，参数含 `class_id` 等筛选条件）实时预览命中条数；
  2. 用户二次确认后调用 `DELETE /api/scores/batch-delete`（注意 HTTP 方法为 **DELETE**，筛选条件随查询参数传递）；
  3. 后端强制要求 `class_id: int` 非空必填（缺失直接参数校验失败，不可能无班级删全库），校验 `class_id` 在当前用户可访问班级范围内（越权 403）；
  4. 在**同一事务**内删除命中的成绩行，检查该班该场该科是否已无任何剩余成绩——若已删光，**一并删除对应的 `ExamFullScore` 场次满分配置行**（避免残留孤儿满分影响后续同名考试）；写 `LogService.log_delete` 操作日志并提交。相关回归见 `tests/test_grade_avg_and_batch_delete.py`。

## 7. 家长端数据口径与家长码安全

### 7.1 家长端 5 个视图

家长端在 2.0 为独立 React 应用 `apps/parent`，开发默认端口 5174，内嵌于 wheel 时路径前缀为 `/parent/`（详见 [前端架构 §3](frontend-architecture.md#3-家长端-5-路由与家长码机制)）：

| 视图 | 路由 | 数据接口（路径参数带 `parent_code`） | 口径与展示规则 |
|---|---|---|---|
| 登录 | `/login` | `GET /api/parent/verify/{code}` + `GET /api/parent/student/{code}` | 手动输入 8 位码（trim + 大写，`^[A-Z0-9]{8}$`），验证通过且拉到学生后才写入 localStorage 5 键；429 提示限流；当前 React 源码**不支持 `?parent_code=` URL 自动登录** |
| 首页 | `/home` | `/student/{code}` + `/stats/{code}` | 学生姓名、班级、班主任等信息与统计卡片 |
| 成绩查询 | `/scores` | `/scores/{code}` | 历次成绩**一律展示原始分**，不做百分制折算、不按 90/60 得分率重新换算（家长看真实卷面分更直观）；与班主任端分析页折算口径不同是刻意设计 |
| 作业 | `/homework` | `/homework/{code}` | 学生所在班级的作业安排、科目与截止时间（学生只能看到自己班级的作业/通知） |
| 通知 | `/notifications` | `/notifications/{code}` | 全校通知（`class_id IS NULL`）+ 该学生所在班级通知（不显示他班通知） |

`/api/parent/stats/{code}` 的统计口径按源码核实：`average_score` 为**原始分均值**（不是折算分）；`total_exams` 为该学生有效成绩记录条数（按成绩行统计的口径以 router 实现为准）；`attendance_rate` 为 **0–100 数值**（百分数数值而非 0–1 小数），无考勤记录时默认 **100**；各科原始分统计做除零保护（`tests/test_parent_timezone.py` 同时验证 0 分/无数据不触发除零错误）。

### 7.2 家长码生成、有效期与时区兼容

- **生成算法与格式**：后端 `app/modules/parent/router.py` 用 `secrets.token_hex(4).upper()` 生成 **8 位大写十六进制字符**（`0-9A-F`，如 `A1B2C3D4`；前端校验放宽为 `^[A-Z0-9]{8}$`，但后端生成的均为 hex 字符），密码学安全随机，抗猜测。
- **有效期**：生成时设置 `expires_at = datetime.now() + timedelta(days=365)`，即默认 **1 年（365 天）有效期**，到期自动失效，需重新生成。
- **生成与吊销权限**（教师端在学生管理页调用，需登录 + `is_staff` + 班级范围）：
  - `POST /api/parent/students/{student_id}/generate-code`：为单个本班学生生成/重置家长码；
  - `POST /api/parent/students/batch-generate-codes`：批量生成——对列表中不属于当前用户可访问班级的学生**静默跳过（skip）**而不整体报错，仅处理有权限的学生；
  - `DELETE /api/parent/students/{student_id}/revoke-code`：吊销单个学生当前家长码（清除码/有效期字段使旧码立即失效）；需班级范围。
- **三种失败响应区分**（受 `ParentRateLimitMiddleware` 统计失败影响）：
  - `GET /api/parent/verify/{code}`：码不存在/已吊销**也返回 HTTP 200**，但 JSON 中 `valid: false`（附说明 message）；码过期同样返回 200 `valid: false`（message 标明过期原因）——这是为了让登录页区分「无效码」与「已过期」，代价是必须在限流器里把 `200 且 valid=false` 也计为失败（见 §9.2）；
  - 其余 5 个凭码接口（`/student`、`/scores`、`/notifications`、`/homework`、`/stats`）：无效/已吊销码返回 **404**，已过期码返回 **403**（合法请求返回 200，限流命中返回 429）。
- **时区比较兼容（aware vs naive datetime）**：`_code_expired` 根据数据库返回的 `expires_at.tzinfo` 是否存在选择 `datetime.now(timezone.utc)`（aware，兼容 PostgreSQL `timestamptz` 驱动返回带时区对象）或 `datetime.now()`（naive，兼容 SQLite 无时区 DateTime），避免 Python 比较 naive 与 aware datetime 抛 `TypeError`；由 `tests/test_parent_timezone.py` 覆盖。
- **家长端为什么不走班级数据范围依赖**：家长没有 `User` 账号，6 个查询接口完全以「有效未过期家长码 → 唯一 `Student` → 强制限定该 `student_id` 与该生 `class_id`」为数据边界，不信任客户端传入的任何 `class_id` 参数。

## 8. 删除操作级联语义（六类）

所有删除路径都在应用层做外键预判或同事务级联清理，保证**不会因外键约束残留返回 500**（由 `tests/test_delete_cascade.py` 回归验证）：

| 删除对象 | 权限与前置校验 | 同事务级联 / 转移 / 保留行为（精确到字段） |
|---|---|---|
| **用户**（`DELETE /api/users/{user_id}`，仅 admin） | 删除自己（`current_user.id == user_id`）返回 **400** | ① **可空引用置空保留业务数据**：`Student.teacher_id`（关联用户/教师引用字段按模型外键置空）、`OperationLog.user_id`、`PointRecord.operator_id`、`PointExchange.operator_id`、`DetailConductScore.operator_id` 置为 `None`；② **非空创建人字段转移给执行删除的管理员**：`Homework.created_by`、`Notification.created_by`、`SeatingChart.user_id` 改为执行操作的 admin `id`（避免非空外键悬空）；③ 删除该用户全部 `NotificationRead` 已读记录；④ 删除用户本体 |
| **学期**（`DELETE /api/semesters/{semester_id}`，仅 admin） | 仍有 `DetailConductScore` 明细引用时返回 **400**（提示先清理超行分明细） | 仅剩无明细支撑的孤儿 `SummaryConductScore` 汇总行时，一并删除这些孤儿汇总行后再删学期 |
| **班级**（`DELETE /api/classes/{class_id}`，仅 admin） | 班级下仍有学生（`Student`）时返回 **400** 拒删 | 无学生时同事务删除该班：`Score`、`Attendance`、`Homework`、`SeatingChart`、`ExamFullScore`、`ClassSubject`；将该班班级通知 `Notification.class_id` 置为 `None`（通知内容保留为全校通知，不删通知正文）；将关联教师账号 `User.class_id` 置为 `None`（解绑账号保留账号） |
| **学生**（`DELETE /api/students/{student_id}`，需登录 + 班级范围） | 学生不存在 404，越班级范围 403 | 同事务依次删除该生的 `DetailConductScore`、`SummaryConductScore`、`SeatingChart`、`PointExchange`、`PointRecord`、`StudentPoint`（积分余额账户行）、`Attendance`、`Score`，最后删 `Student` 本体；家长码随学生本体一并消失 |
| **超行分明细**（`DELETE /api/conduct/details/{detail_id}`，需登录 + 班级范围） | 明细所属班级在可访问范围内 | 删除明细后按该生该学期剩余明细 `SUM(score)` 自动重算汇总（先 `flush`）；若明细已删光，**一并删除对应的 `SummaryConductScore` 汇总行**，不留 0 分孤儿汇总 |
| **标准科目 / 班级科目配置 / 任课教师** | 仅 admin（标准科目与任课教师删除）；班级科目删除需登录 + 班级范围 | **不做物理级联删除**，采用外键保护：**400 拒绝删除**——标准科目被成绩或班级科目配置引用时 400；班级科目配置已有成绩时 400；任课教师被 `ClassSubject` 引用时 400。提示改用「不授课（`is_teaching=False`）」「不成绩相关（`is_score_related=False`）」或调整任课安排等软处理 |

另补充两处关联清理：删除通知（`DELETE /api/notifications/{id}`）连带删除其全部 `NotificationRead` 已读记录；成绩批量删除在无剩余成绩时连带删除对应 `ExamFullScore`（见 §6.5）。

## 9. 安全与限流参数

### 9.1 安全加固清单

| 项 | 2.0 实现与参数 |
|---|---|
| JWT 签名与弱密钥守卫 | `SECRET_KEY` 配置于环境变量或 dotenv；`app/core/config.py` 启动时做 `.strip().lower()` 比对弱密钥集合（空串、`your-super-secret-key-change-in-production`、`change-me-to-a-long-random-string`、`change-me`、`secret`），命中即 stderr 打印新生成的 `secrets.token_hex(32)` 随机密钥建议并 `SystemExit(1)` 拒绝启动。算法默认 `HS256`（`ALGORITHM`），过期分钟数 `ACCESS_TOKEN_EXPIRE_MINUTES` 默认 **1440**（24 小时） |
| 密码哈希与重置 | passlib `CryptContext(schemes=["bcrypt"], deprecated="auto")`，显式锁 `bcrypt==4.0.1`（解决 passlib 1.7.4 读取 `bcrypt.__about__.__version__` 在 bcrypt ≥4.1 报错问题）；管理员重置密码生成 10 位去混淆随机临时密码；本人改密必须验证 `old_password` 且新密码 ≥6 位 |
| 公开注册收权 | `POST /api/auth/register` 虽在 OpenAPI 无全局认证描述，但函数内依赖当前登录用户并要求 admin，**已登录的非 admin 调用返回 403，匿名调用返回 401**；`tests/test_login_ratelimit.py` 验证 |
| CORS | 默认来源集合为 `{SERVER_IP, "localhost", "127.0.0.1"}` 中非空项 × `{FRONTEND_PORT（默认 3000）, PARENT_PORT（默认 5174）}` 组成的 `http://` 来源；再通过 `CORS_ORIGINS`（逗号分隔字符串，逐项 `.strip()` 非空追加）扩展自定义来源；`allow_credentials=True`，`allow_methods=["*"]`、`allow_headers=["*"]`。`SERVER_IP` 默认 `127.0.0.1`，同时用于启动时打印局域网访问地址提示（换办公地点只需改这一处） |
| 会话与凭证传输 | 教师端请求头 `Authorization: Bearer <token>`；token 存 localStorage（内网自托管模型）；家长端只传路径参数中的家长码，不签发 JWT |
| 家长码 | `secrets.token_hex(4).upper()` 8 位随机大写 hex、365 天有效期、可手动吊销、可批量生成；配合家长端专项限流防在线枚举爆破 |
| 敏感日志与审计 | 操作日志（含客户端 IP、User-Agent、操作类型、对象类型、操作人、详情）全部 3 个读取接口仅 admin 可读；日志写入集中在 `LogService`（`log`、`log_create`、`log_update`、`log_delete`、`log_login`、`log_export`） |
| 后端环境隔离 | 测试与验收强制使用独立 `DATABASE_URL`（pytest 用 `tests/_test.db`，验收用临时目录 SQLite），绝不触碰开发真实库 `ddclass.db` |

### 9.2 内存限流参数（`app/core/ratelimit.py`）

限流在 FastAPI 中间件层以**进程内存**实现（滑动窗口/时间戳队列 + 封禁截止时间，单进程有效，重启清零，多 worker 各进程独立计数）：

| 保护对象 | 拦截请求范围 | 单客户端速率上限 | 单客户端失败封禁规则 | 全局失败预算（熔断保护） | 429 响应 |
|---|---|---|---|---|---|
| **家长端查询**（`ParentRateLimitMiddleware`） | 仅 `GET` 且路径以 `/api/parent/` 开头（6 个凭码查询接口全部命中；管理端 POST/DELETE 不带该 GET 前缀特征故不受此限） | **60 次 / 分钟**（每客户端 IP） | 15 分钟滑动窗口内**校验失败满 20 次** → 封禁该客户端 **15 分钟** | 1 分钟窗口内全局失败达 **40 次** → 全体家长端查询**暂停 1 分钟**（防分布式 IP 轮换枚举） | HTTP **429** JSON 错误体 + `Retry-After` 响应头（剩余封禁/暂停秒数） |
| **登录接口**（`LoginRateLimitMiddleware`） | 仅 `POST` 且路径精确等于 `/api/auth/login` | **20 次 / 分钟**（每客户端 IP） | 15 分钟内登录失败（401）满 **8 次** → 封禁该客户端 **15 分钟** | 1 分钟窗口内全局失败达 **30 次** → 登录接口整体暂停 **1 分钟** | HTTP **429** JSON 错误体 + `Retry-After` 响应头 |

限流细节：

- **失败判定**：
  - 家长端：响应状态码为 **404 或 403**，或者路径含 `/verify/` 且状态码 **200 但响应 JSON 中 `valid == false`**（`verify` 业务失败特意返回 200，必须解析响应体才能识别失败，这也是源码专门处理 `/verify/` 的原因）。任何有效码 200 成功请求会**清空该客户端的失败计数**。
  - 登录：响应状态码 **401** 记为一次失败；登录成功（200）**清空该客户端失败计数**。请求体校验错误（422）不视作密码错误失败。
- **客户端标识提取**：优先读取请求头 `x-forwarded-for` 的**第一个逗号分隔值并 `.strip()`**（取最左真实客户端 IP，因为开发 Vite proxy 配置了 `xfwd: true`、`serve.mjs` 反代也转发 X-Forwarded-For）；取不到时回退 `request.client.host`；部署在反向代理后若上游覆写 XFF 策略不同需注意伪造左值风险（内网可信代理环境下按标准首段取）。
- **运维含义**：单 worker（uvicorn 默认单进程）下重启服务即清空所有封禁状态；若用多 worker 部署，每个进程拥有独立内存字典，实际阈值会被请求分发稀释（如 4 worker 时单 IP 总体阈值近似放大至 4 倍），且 SQLite 本身不适合多写 worker，因此生产推荐单进程运行。测试 `conftest.py` 的 autouse fixture 在每个测试前后调用 `parent_limiter.clear()` 与 `login_limiter.clear()` 清理限流状态，防止测试间相互污染（但跨进程并发跑两个 pytest 仍会互相删 `_test.db` 冲突，严禁并行，见 [测试策略](testing.md)）。

## 10. Alembic 迁移与数据初始化说明

- **启动时的自动数据库处理**：CLI 启动（非 `--help`/`--version`）先经 `app/bootstrap.py` 确保运行时 `.env` 存在且含强随机 `SECRET_KEY`（已有非空 `.env` 不覆盖），再执行 `init_database`：
  - 已是受管 Alembic 库（`alembic_version` 在已知版本集合中）→ 执行 `alembic upgrade head` 平滑升级到最新结构；
  - 旧版未接 Alembic 的存量库（无 `alembic_version` 或版本不可识别）→ `Base.metadata.create_all` 补齐缺失表 + `stamp head` 标记当前版本（不可识别的 `alembic_version` 先清空再 stamp）；
  - 若开发直接 import `app.main:app`（不经过 `bootstrap.init_database`），`create_app` 内也会执行 `Base.metadata.create_all` 并幂等补齐 13 个标准科目与 6 个默认系统设置。
- **为什么同时有 `create_all` 与 Alembic**：存量老用户可能是早期直接 `create_all` 建库的 SQLite 文件，没有 `alembic_version` 表；直接 `alembic upgrade` 会在已有表上重跑初始建表迁移而报错。`managed` vs `legacy` 分流保证老库无损纳管、新库走标准迁移链。
- **迁移文件位置与改动流程**：迁移脚本位于包内 `app/alembic/versions/`，环境脚本为 `app/alembic/env.py`（SQLite 自动 `render_as_batch=True` 支持 SQLite 表结构变更；URL 优先读 `ALEMBIC_DATABASE_URL` > 程序化 `sqlalchemy.url` > `Settings.DATABASE_URL`）。修改 ORM 模型后必须同步生成/编写 Alembic 迁移脚本、更新模型归属测试，并验证 `alembic upgrade head` 在全新库与旧库上均可运行（当前 4 个版本文件见 [后端模块 §4](backend-modules.md#4-alembic-与数据库初始化)）。
- **种子幂等与不覆盖原则**：默认账号、默认学期 `2026-2`、默认班级「管理班级」（grade 7，含 8 个计分科目 + 5 个等级科目的班级科目配置）只在 `--no-seed` 未开启且相应数据缺失时补齐；默认系统设置与标准科目只补缺、不覆盖用户已改的值。示例文件 `七下期末.xlsx` 不随包分发、不在仓库中，缺失自动跳过；含真实学生信息，切勿提交进 Git。

## 11. 已知遗留边界与明确不做

下表完整保留旧《功能说明》已知边界并补充 2.0 核对中新确认的代码边界：

| 事项 | 现状与行为 | 影响与建议 |
|---|---|---|
| `/api/points/my` 遗留接口 | 需登录；admin/班主任调用 400「教师账号没有个人积分」；任课教师按 `Student.teacher_id == user.id` 查学生，无班/无关联学生也 400；前端无入口 | 保留仅为兼容历史 URL 基线，新功能不要基于它做学生登录查询 |
| 积分规则与商品「停用后从列表消失」恢复限制 | `GET /api/points/rules` 与 `GET /api/points/items` **硬过滤 `is_active == True`**；管理员在 PUT 中把某规则/商品设为 `is_active=False` 后，它会**立即从列表接口响应中消失**，管理界面也就无法再选中该项把它改回启用（只能重新新建规则/商品，或直接改库 `is_active=True`） | 停用前确认不再恢复；UI 删除/停用按钮提示语应明确「停用后不在列表显示」。这是 2.0 保留的既有接口行为（未擅自改 139 基线行为语义），后续若修复需新增包含 `include_inactive` 参数的查询契约 |
| 作业 PUT 可空字段不能清空 | `PUT /api/homeworks/{id}` 仅更新非 `None` 字段（`title/content/subject_id/due_date`） | 前端表单不能把 `null` 当作清空 `subject_id` / `due_date` 的手段；无截止时间如需清除当前无 API 支持（属遗留边界） |
| 通知 `class_id: 0` 哨兵与非 admin 限制 | `0` 入库映射为 `None`（全校）；非 admin POST 必须传本班 `class_id`，PUT 显式传 `class_id` 时不能传 `None`/`0`/他班（见 §4.2） | 前端非 admin 的通知表单不要提供「全校通知」选项或提交 `0`，否则必得 403 |
| 用户详情/本人修改接口权限与旧文案差异 | `GET/PUT /api/users/{user_id}` 允许本人（非 admin 禁传 `role`/`class_id`/`password`） | 本文 §4.3 已纠正旧文档「全部仅 admin」表述；集成测试按真实行为编写 |
| `/profile` 不可隐藏的层级 | UI `NON_HIDEABLE_PATHS` 保护 `/dashboard` 和 `/profile`；路由守卫硬编码豁免只含 `/dashboard` 与 admin 的 `/page-access`；服务端 PUT 不拦隐藏写入 | 正常 UI 操作不会出问题；不要在文档中宣称 `/profile` 在守卫层有硬编码豁免 |
| 家长端 `?parent_code=` 参数未实现 | React 家长端只支持登录框输入与 localStorage `parent_code`；URL 查询参数只识别 `?lang=` | 发给家长的链接不能直接拼 `?parent_code=` 指望免输入登录；如需该能力需先开发 |
| 家长端展示口径 | 成绩一律**原始分**，`/stats` 均分也是原始分均值；不做百分制折算 | 与教师端 `/analysis` 的折算均分/三率不同属预期行为，勿当 bug 统一 |
| 考勤 `class-batch` 时间戳匹配差异 | `/batch` 按日历日 upsert，而 `/class-batch` 按精确 `date == datetime` 判断更新 | 前端调用统一传当天零点时间戳，避免同日非零点旧记录导致重复行 |
| `page_access_configs` 历史孤儿行 | 已下线页面（如 `/rankings`）历史配置行残留库中 | 无害，管理页 21 行矩阵不显示；无需定期清理任务 |
| 限流单进程内存态 | 重启清零；多 worker 独立计数 | 生产建议单 uvicorn 进程 + 必要时外层反向代理限流兜底 |
| 示例成绩文件 `七下期末.xlsx` | 含真实学生信息，不入库、不打 wheel | 克隆或安装包部署自动跳过种子成绩导入，不影响系统使用 |
| cpolar 二进制不分发 | 不随仓库或安装包分发；查找 PATH、`tools/cpolar/`（如 `cpolar.exe`）与系统默认安装路径 | 公网临时访问需用户自行下载放置并配置 `CPOLAR_AUTHTOKEN`；未配置时静默降级为本地服务（打印警告） |
| 明确不做（范围外） | 年级排名全校大榜（超出单班/校内小范围场景的功能边界，跨班对比仅用已有 comparison 接口）、赋分转换（新高考等级赋分换算）、选科走班管理；考试报告导出 PDF/Word（保留 Excel 导出兜底）；AI 学情诊断 | 新需求评审如触及以上范围需另立产品决策，不在本次重构内扩张 |

## 12. 20 个路由模块 API 摘要与 139 口径说明

### 12.1 根级与框架端点（不计入 20 模块前缀，计入 139 基线）

| 方法 | 路径 | 权限 | 功能 / 备注 |
|---|---|---|---|
| GET | `/` | 公开 | 有内嵌 UI 时返回教师端 `index.html`；否则 JSON `{"message":"班级管理系统 API","status":"running"}` |
| GET | `/health` | 公开 | 健康检查 `{"status":"healthy"}`（`serve.mjs` 也代理 `/health` 供探活） |
| GET | `/api/bing-background` | 公开 | 代理获取必应每日壁纸 URL（10 秒超时，失败 `{"url":""}`） |
| GET | `/openapi.json`、`/docs`、`/redoc`、`/docs/oauth2-redirect` | 公开（FastAPI 默认） | OpenAPI JSON 与 Swagger/ReDoc 文档页（共 4 个 GET 路由对） |

### 12.2 20 个领域模块端点摘要

20 个领域 router 装饰器共定义 **132** 个 `(method, path)` 对，下表逐模块列出全部路径与权限要点（路径均省略各模块 `/api/...` 前缀，「前缀根」表示空前缀路径本身；完整参数与响应字段请点击各域 README 链接）：

| 领域（链接到功能 README） | 模块前缀 | 路由对数 | 端点摘要（方法 + 相对路径【权限】） |
|---|---|---:|---|
| [auth](../features/auth/README.md) | `/api/auth` | 4 | `POST /` 即 `POST /api/auth/login`【公开+限流】；`POST /register`【仅 admin】；`GET /me`【登录】；`PUT /profile`【登录本人，验旧密码】 |
| [users](../features/users/README.md) | `/api/users` | 6 | `GET /`【admin】；`POST /`【admin】；`GET /{user_id}`【admin 或本人】；`PUT /{user_id}`【admin 或本人（本人禁改 role/class_id/password）】；`PUT /{user_id}/reset-password`【admin】；`DELETE /{user_id}`【admin，禁自删】 |
| [classes](../features/classes/README.md) | `/api/classes` | 5 | `GET /`【登录+范围过滤】；`GET /{class_id}`【登录+范围，越权 403】；`POST /`【admin】；`PUT /{class_id}`【admin】；`DELETE /{class_id}`【admin，有学生 400】 |
| [students](../features/students/README.md) | `/api/students` | 6 | `GET /`【登录+范围】；`POST /`【登录+范围】；`GET /{student_id}`【登录+范围】；`PUT /{student_id}`【登录+范围】；`DELETE /{student_id}`【登录+范围，级联】；`POST /batch`【登录+范围，Excel/CSV 批量导入】 |
| [subjects](../features/subjects/README.md) | `/api/subjects` | 11 | `GET /`【登录】；`POST /`【admin】；`PUT /{subject_id}`【admin】；`DELETE /{subject_id}`【admin，引用中 400】；`GET /class/{class_id}`【登录+范围】；`POST /class`【登录+范围】；`PUT /class/{cs_id}`【登录+范围】；`DELETE /class/{cs_id}`【登录+范围，有成绩 400】；`GET /exam-type-full-scores`【登录】；`POST /exam-type-full-scores`【admin，幂等 upsert】；`DELETE /exam-type-full-scores/{config_id}`【admin】 |
| [teachers](../features/teachers/README.md) | `/api/teachers` | 5 | `GET /`【登录】；`GET /{teacher_id}`【登录】；`POST /`【admin】；`PUT /{teacher_id}`【admin】；`DELETE /{teacher_id}`【admin，被引用 400】 |
| [semesters](../features/semesters/README.md) | `/api/semesters` | 5 | `GET /`【登录；空库且 admin 时顺带初始化】；`POST /`【admin】；`PUT /{semester_id}`【admin】；`DELETE /{semester_id}`【admin，有明细 400】；`POST /init`【admin，初始化 2024-1…2025-2】 |
| [scores](../features/scores/README.md) | `/api/scores` | 12 | `GET /`【登录+范围】；`POST /`【登录+范围+满分上限】；`PUT /{score_id}`【登录+范围+满分上限】；`DELETE /{score_id}`【登录+范围】；`GET /exam-dates`【登录+范围】；`GET /batch-count`【登录+范围，需 class_id】；`DELETE /batch-delete`【登录+范围，class_id 必填】；`GET /student/{student_id}`【登录+范围】；`POST /batch`【登录+范围，物化场次满分+原子回滚】；`GET /grade-averages`【登录+范围】；`POST /grade-averages`【登录+范围，非空项 upsert】；`DELETE /grade-averages/{avg_id}`【登录+范围】 |
| [analytics](../features/analytics/README.md) | `/api/analytics` | 8 | `GET /student/{student_id}`【登录+范围】；`GET /subject-trend`【登录+范围，原始分折线】；`GET /class/{class_id}`【登录+范围】；`GET /comparison`【登录+范围，库内折算均分对比】；`GET /exams`【登录+范围】；`GET /exam-report`【登录+范围，折算指标/三率/名次/临界生/满分来源】；`PUT /exam-full-score`【登录+范围】；`DELETE /exam-full-score`【登录+范围】 |
| [dashboard](../features/dashboard/README.md) | `/api/dashboard` | 6 | `GET /stats`【登录+范围】；`GET /rankings/classes`【登录+范围】；`GET /rankings/students`【登录+范围】；`GET /rankings/subjects/{subject_id}`【登录+范围，原始分排序附满分】；`GET /analysis/trends`【登录+范围】；`GET /analysis/subjects`【登录+范围】 |
| [attendance](../features/attendance/README.md) | `/api/attendance` | 8 | `GET /`【登录+范围，按日窗口】；`POST /`【登录+范围，同日重复 400】；`PUT /{attendance_id}`【登录+范围】；`DELETE /{attendance_id}`【登录+范围】；`GET /statistics/class/{class_id}`【登录+范围】；`GET /statistics/student/{student_id}`【登录+范围】；`POST /batch`【登录+范围，按日 upsert】；`POST /class-batch`【登录+范围，按时间戳匹配】 |
| [seating](../features/seating/README.md) | `/api/seating` | 4 | `GET /`【登录+范围，默认今天】；`POST /save`【登录+范围，强制写今天，行列 4-12/4-16 校验】；`GET /dates`【登录+范围，历史日期去重倒序】；`DELETE /`【登录+范围，强制只清今天】 |
| [conduct](../features/conduct/README.md) | `/api/conduct` | 5 | `GET /summary`【登录+范围，补缺汇总行】；`GET /details`【登录+范围】；`POST /details`【登录+范围，重算汇总】；`PUT /details/{detail_id}`【登录+范围，重算汇总】；`DELETE /details/{detail_id}`【登录+范围，重算/清孤儿汇总】 |
| [points](../features/points/README.md) | `/api/points` | 15 | `GET /stats`【登录+范围】；`GET /ranking`【登录+范围】；`GET /my`【登录，admin/班主任 400】；`GET /students/{student_id}`【登录+范围】；`POST /students/{student_id}/add`【教职工+范围】；`GET /rules`【登录，硬过滤 is_active】；`POST /rules`【admin】；`PUT /rules/{rule_id}`【admin】；`GET /items`【登录，硬过滤 is_active】；`POST /items`【admin】；`PUT /items/{item_id}`【admin】；`POST /exchange`【教职工+范围，扣可用分与库存（stock=-1 不限）】；`GET /exchanges`【登录+范围】；`PUT /exchanges/{exchange_id}/complete`【教职工+范围】；`GET /records/{student_id}`【登录+范围】 |
| [homework](../features/homework/README.md) | `/api/homeworks` | 6 | `GET /`【登录+范围，`archived` 与分页，含 `due_status`】；`GET /{homework_id}`【登录+范围】；`POST /`【教职工+范围】；`PUT /{homework_id}`【教职工+范围，仅更新非 None 字段】；`PUT /{homework_id}/archive`【教职工+范围】；`DELETE /{homework_id}`【教职工+范围】 |
| [notifications](../features/notifications/README.md) | `/api/notifications` | 7 | `GET /`【登录，全校+本班可见，置顶优先+时间倒序，含未读计数】；`GET /{notification_id}`【登录+可见性】；`POST /`【教职工+非 admin 必须本班】；`PUT /{notification_id}`【教职工，非 admin 仅自己创建且本班】；`DELETE /{notification_id}`【教职工，非 admin 仅自己创建，连带删已读】；`POST /{notification_id}/read`【登录+可见性】；`POST /mark-all-read`【登录，标可见通知已读】 |
| [parent](../features/parent/README.md) | `/api/parent` | 9 | 凭码公开 6（受家长端限流）：`GET /verify/{parent_code}`【200 valid=false 表无效/过期】、`GET /student/{parent_code}`【无效 404/过期 403】、`GET /scores/{parent_code}`【原始分】、`GET /notifications/{parent_code}`、`GET /homework/{parent_code}`、`GET /stats/{parent_code}`【原始分均值】；管理 3： `POST /students/{student_id}/generate-code`【教职工+范围，1 年有效】、`POST /students/batch-generate-codes`【教职工+范围，越权学生跳过】、`DELETE /students/{student_id}/revoke-code`【教职工+范围】 |
| [settings](../features/settings/README.md) | `/api/settings` | 4 | `GET /public`【公开】；`GET /all`【admin】；`PUT /{setting_key}`【admin】；`POST /batch-update`【admin，upsert + 布尔序列化】 |
| [logs](../features/logs/README.md) | `/api/logs` | 3 | `GET /`【admin，多条件分页】；`GET /{log_id}`【admin】；`GET /stats/summary`【admin】（含 IP/UA） |
| [page_access](../features/page_access/README.md) | `/api/page-access` | 3 | `GET /my`【登录，按当前角色返回隐藏路径】；`GET /`【admin】；`PUT /`【admin，批量幂等 upsert；role 白名单校验、page_path 须以 `/` 开头】 |

注：上表 `homework` 的模块前缀是 `/api/homeworks`（复数），`page_access` 模块目录名用下划线但 URL 前缀是 `/api/page-access`（连字符），`analytics` 单场满分接口路径也是 `/api/analytics/exam-full-score`（连字符）——前缀拼写均已逐行核对基线 fixture，勿凭直觉改写。

### 12.3 旧「135+3=138」与现行 139 `(method, path)` 口径差异

旧《功能说明》写「共 **135 个业务端点**（20 个路由模块）+ 3 个根级端点；另含 FastAPI 自动生成的 `/docs`、`/redoc`、`/openapi.json`、`/docs/oauth2-redirect`」。与当前基线 139 的精确关系如下：

1. **20 个模块 router 实际只有 132 个 method/path 装饰器端点**（已由 AST 逐文件统计并全部命中 `baseline["routes"]`，上表 20 行数量相加：4+6+5+6+11+5+5+12+8+6+8+4+5+15+6+7+9+4+3+3 = **132**）。旧文案的「135 个业务端点（20 个路由模块）」是把根级的 3 个自定义端点算进 135 或早期人工估算时的口径混写。
2. **自定义端点总数恰为 135**：132 个模块端点 + 3 个自定义根级端点（`GET /`、`GET /health`、`GET /api/bing-background`）= **135 个自定义 `(method, path)` 对**。其中 `/api/` 前缀下为 **133** 对（132 模块 + `/api/bing-background`），非 `/api/` 自定义为 **2** 对（`/` 与 `/health`）。
3. **FastAPI 默认框架路由 4 个 GET 对**：`GET /openapi.json`、`GET /docs`、`GET /docs/oauth2-redirect`、`GET /redoc` 同样注册在 `app.routes` 中、拥有 `methods={'GET'}`，因此会计入非 HEAD/OPTIONS `(method, path)` 集合。
4. **合计 135 + 4 = 139**：所以 `baseline["routes"]` 恰为 **139** 对（`/api/` 133 + 非 `/api/` 6：上述 2 个自定义非 API + 4 个文档路由）。若把 HTTP 语义上同一路径的不同方法合并成「路径数」或把 FastAPI 对路由自动附加的 `HEAD`/`OPTIONS` 排除规则混淆，就会得到 138 或其他数字。
5. **`Mount` 挂载不影响 139**：单端口内嵌前端通过 `SPAStaticMount` 挂载 `/parent` 与 `/`，FastAPI 的 `Mount` 没有 `.methods` 属性，不进入 `_extract_route_pairs` 统计；`HEAD` 和 `OPTIONS` 也被 `_extract_route_pairs` 明确跳过。

因此对外沟通与测试断言统一使用 **「139 个非 HEAD/OPTIONS `(method, path)` 对（其中 `/api/` 133 对）」** 这一无歧义口径。

## 13. 相关文档

- [后端模块与分层](backend-modules.md)、[前端架构](frontend-architecture.md)、[架构总览](overview.md)、[测试与验收策略](testing.md)
- 配置项与部署运维细节（`DATABASE_URL` PostgreSQL 写法、防火墙、`Nginx`、`cpolar` 等）见交付文档 [配置项与部署运维](../delivery/configuration-and-deployment.md)。
- 21 篇模块/门户文档的完整索引与定位矩阵见 [文档总索引](../README.md)。
