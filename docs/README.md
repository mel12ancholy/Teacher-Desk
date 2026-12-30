# Teacher Desk 文档总索引

本文是 Teacher Desk（班主任工作台，原 DD-CLASS）2.0 的统一文档入口，包含功能目录、推荐阅读顺序（含 AI 代理阅读顺序）与覆盖全部 20 个后端领域的“我要改什么”定位矩阵。项目品牌、快速开始与发布入口见根目录 [README.md](../README.md)。

## 一、功能目录

### 1. 架构与横切面文档

| 主题 | 文档 | 覆盖内容 |
|---|---|---|
| 架构总览 | [overview.md](architecture/overview.md) | 技术栈、端口与部署形态、兼容基线、整体目录地图 |
| 后端模块 | [backend-modules.md](architecture/backend-modules.md) | 20 领域模块、26 表归属、core 基础设施、CLI 与单端口 SPA 托管 |
| 前端架构 | [frontend-architecture.md](architecture/frontend-architecture.md) | 教师 22 路由、家长 5 路由、共享包、状态分层与守卫 |
| 数据与权限 | [data-and-permissions.md](architecture/data-and-permissions.md) | 三角色权限、班级范围、满分/年级均分/纯日期/级联口径、限流与安全、已知边界（承接原《功能说明》全部核心事实） |
| 目录约定 | [directory-conventions.md](architecture/directory-conventions.md) | Monorepo 目录职责、命名、别名、测试与构建产物位置 |
| 国际化 | [i18n.md](architecture/i18n.md) | i18next + ICU、语言检测、`en-XA` 伪本地化与三个脚本门禁 |
| 测试体系 | [testing.md](architecture/testing.md) | pytest / Vitest 分层、隔离纪律、覆盖率门槛与 CI 验证 |

### 2. 架构决策记录（ADR）

- [ADR 0001：领域 Monorepo、React 19 与 Tailwind CSS v4](architecture/adr/0001-domain-monorepo-react-tailwind.md)
- [ADR 0002：软件包产物形态与黑盒验收设计](architecture/adr/0002-software-package-acceptance.md)
- [ADR 0003：国际化方案与 SemVer / CI-CD 交付策略](architecture/adr/0003-i18n-and-versioned-delivery.md)

### 3. 交付、部署与运维文档

- [开发与本地调试指南](delivery/development.md)
- [配置、安全与生产/公网部署指南](delivery/configuration-and-deployment.md)（承接原《部署指南》全部有效环境变量、PostgreSQL、cpolar 与 FAQ）
- [软件包构建与黑盒验收](delivery/packages-and-acceptance.md)
- [CI/CD 工作流说明](delivery/ci-cd.md)
- [版本管理与发布流程](delivery/versioning-and-releases.md)
- 历史设计规格与实施计划快照：`docs/architecture/specs/` 与 `docs/architecture/plans/`（保留作决策溯源，日常阅读以上方现行文档为准）。

### 4. 领域功能文档（20 个后端域 + 家长门户前端）

每篇领域 README 固定包含 10 个章节（模块职责与边界、入口与角色权限、代码地图、API 接口清单、数据模型与约束、前端交互/状态流、跨模块依赖与契约、测试矩阵、常见修改指南、已知边界与遗留问题）：

| 分组 | 领域文档（点击进入） |
|---|---|
| 账号与权限 | [auth](features/auth/README.md) · [users](features/users/README.md) · [page_access](features/page_access/README.md) |
| 班级与师生基础数据 | [classes](features/classes/README.md) · [students](features/students/README.md) · [teachers](features/teachers/README.md) · [subjects](features/subjects/README.md) · [semesters](features/semesters/README.md) |
| 教学核心业务 | [scores](features/scores/README.md) · [analytics](features/analytics/README.md) · [dashboard](features/dashboard/README.md) · [attendance](features/attendance/README.md) · [seating](features/seating/README.md) · [conduct](features/conduct/README.md) |
| 激励与家校协作 | [points](features/points/README.md) · [homework](features/homework/README.md) · [notifications](features/notifications/README.md) |
| 家长、设置与审计 | [parent](features/parent/README.md) · [parent_portal](features/parent_portal/README.md)（家长端 React 应用） · [settings](features/settings/README.md) · [logs](features/logs/README.md) |

## 二、AI 阅读顺序（新会话 / 新代理上手路径）

1. **先读约束与入口**：根 [README.md](../README.md) 与 [CHANGELOG.md](../CHANGELOG.md)（了解 2.0.0 版本定位与部署者变更项），确认硬性纪律：不做 git 写操作、不读/不改 `.env`、不改 139 路由对和 26 表结构、不引入 Vue/Element Plus、文案全部走 i18n。
2. **再读全局架构**：阅读 [overview.md](architecture/overview.md) 与 [directory-conventions.md](architecture/directory-conventions.md)，建立“代码在哪、测试在哪、产物在哪”的心智模型。
3. **涉及权限/数据口径必读**：[data-and-permissions.md](architecture/data-and-permissions.md)。任何修改学生/成绩/考勤/权限/满分/年级均分/删除级联的任务，都必须先核对本页的班级范围、角色与唯一键口径。
4. **按改动端二选一深读**：后端改动读 [backend-modules.md](architecture/backend-modules.md)；前端改动读 [frontend-architecture.md](architecture/frontend-architecture.md) 与 [i18n.md](architecture/i18n.md)。
5. **用下方定位矩阵直达领域**：根据“我要改什么”矩阵定位到 `docs/features/<domain>/README.md`（10 节文档含代码地图、API、数据模型、状态流、已知边界）和具体的页面文件、`router.py`、`schemas.py`、`models.py` 与测试文件。
6. **改测试与 CI 前**：阅读 [testing.md](architecture/testing.md)（特别是 pytest 测试库独占纪律）与 [ci-cd.md](delivery/ci-cd.md)。涉及发布/打包时读 [versioning-and-releases.md](delivery/versioning-and-releases.md) 与 [packages-and-acceptance.md](delivery/packages-and-acceptance.md)。
7. **追溯设计取舍**：仅在需要理解“为什么不用 Vue / 为什么不把 npm 包塞依赖 / 为什么不做自动 commit tag”时回读 ADR 与 `docs/architecture/specs/`、`plans/` 历史快照。

## 三、“我要改什么”定位矩阵（40 个常见场景）

> 使用说明：“前端路径 / 后端路径 / 测试路径”列出首要落点（部分纯后端任务前端列标注共享入口或“—”）；新增用户可见文案须同步 `packages/i18n/src/locales/<lang>/<namespace>.json` 并运行 `npm run i18n:check`。

| # | 我要改什么（场景） | 功能文档 | 前端路径 | 后端路径 | 测试路径 |
|---|---|---|---|---|---|
| 1 | 登录、JWT 签发、个人资料与改密码 | [auth](features/auth/README.md) | `apps/web/src/features/auth/LoginPage.tsx`、`apps/web/src/features/auth/ProfilePage.tsx` | `app/modules/auth/router.py`、`app/core/security.py` | `tests/test_auth.py`、`apps/web/src/features/auth/LoginPage.test.tsx` |
| 2 | 管理员用户 CRUD、角色分配、重置密码 | [users](features/users/README.md) | `apps/web/src/features/users/UsersPage.tsx` | `app/modules/users/router.py`、`app/modules/users/schemas.py` | `tests/test_permissions.py`、`apps/web/src/features/users/UsersPage.test.tsx` |
| 3 | 班级增删改与“有学生禁删班级”规则 | [classes](features/classes/README.md) | `apps/web/src/features/classes/ClassesPage.tsx` | `app/modules/classes/router.py` | `tests/test_delete_cascade.py`、`apps/web/src/features/classes/ClassesPage.test.tsx` |
| 4 | 学生 CRUD、Excel 导入模板、学号唯一 | [students](features/students/README.md) | `apps/web/src/features/students/StudentsPage.tsx` | `app/modules/students/router.py` | `apps/web/src/features/students/StudentsPage.test.tsx`、`tests/test_delete_cascade.py` |
| 5 | 学生/教师/科目被引用时的删除保护或级联 | [classes](features/classes/README.md)、[students](features/students/README.md) | `apps/web/src/features/students/StudentsPage.tsx` | `app/modules/students/router.py`、`app/modules/subjects/router.py`、`app/modules/teachers/router.py` | `tests/test_delete_cascade.py` |
| 6 | 标准科目、班级科目 `is_teaching`/`is_score_related` 配置 | [subjects](features/subjects/README.md) | `apps/web/src/features/subjects/SubjectsPage.tsx` | `app/modules/subjects/router.py` | `apps/web/src/features/subjects/SubjectsPage.test.tsx`、`apps/web/src/features/subjects/useClassSubjects.test.tsx` |
| 7 | 考试类型默认满分配置（管理员写） | [subjects](features/subjects/README.md) | `apps/web/src/features/subjects/SubjectsPage.tsx` | `app/modules/subjects/router.py`、`app/modules/subjects/models.py` | `tests/test_full_score.py` |
| 8 | 任课教师档案 CRUD 与在职状态 | [teachers](features/teachers/README.md) | `apps/web/src/features/teachers/TeachersPage.tsx` | `app/modules/teachers/router.py` | `apps/web/src/features/teachers/TeachersPage.test.tsx` |
| 9 | 学期 CRUD、`/init` 默认学期与删除保护 | [semesters](features/semesters/README.md) | `apps/web/src/features/semesters/SemestersPage.tsx` | `app/modules/semesters/router.py` | `apps/web/src/features/semesters/SemestersPage.test.tsx`、`tests/test_delete_cascade.py` |
| 10 | 成绩录入/编辑、纯日期持久化与满分上限校验 | [scores](features/scores/README.md) | `apps/web/src/features/scores/ScoresPage.tsx` | `app/modules/scores/router.py` | `tests/test_scores_date_persistence.py`、`tests/test_full_score.py`、`apps/web/src/features/scores/ScoresPage.test.tsx` |
| 11 | 成绩 Excel 批量导入、行级失败重发与场次满分物化 | [scores](features/scores/README.md) | `apps/web/src/features/scores/ScoresPage.tsx` | `app/modules/scores/router.py` | `tests/test_scores_date_persistence.py`、`apps/web/src/features/scores/excelSchema.test.ts` |
| 12 | 按条件批量删除成绩（`batch-count` 预览 + `batch-delete`） | [scores](features/scores/README.md) | `apps/web/src/features/scores/ScoresPage.tsx` | `app/modules/scores/router.py` | `tests/test_grade_avg_and_batch_delete.py` |
| 13 | 年级均分录入、删除与不回写成绩行联查 | [scores](features/scores/README.md)、[analytics](features/analytics/README.md) | `apps/web/src/features/scores/ScoresPage.tsx` | `app/modules/scores/router.py`、`app/modules/analytics/router.py` | `tests/test_grade_avg_and_batch_delete.py`、`apps/web/src/features/analytics/logic.test.ts` |
| 14 | 考试报告指标、三率、分数段、临界生与名次进退步 | [analytics](features/analytics/README.md) | `apps/web/src/features/analytics/ScoreAnalysisPage.tsx` | `app/modules/analytics/router.py` | `tests/test_full_score.py`、`apps/web/src/features/analytics/logic.test.ts` |
| 15 | 本场考试实例满分设置（`exam-full-score`）与优先级解析 | [analytics](features/analytics/README.md)、[scores](features/scores/README.md) | `apps/web/src/features/analytics/ScoreAnalysisPage.tsx` | `app/modules/analytics/router.py` | `tests/test_full_score.py`、`tests/test_analytics_null_date_full_score.py` |
| 16 | 学生分析、单科多人趋势与科目对比雷达图 | [analytics](features/analytics/README.md) | `apps/web/src/features/analytics/ScoreAnalysisPage.tsx` | `app/modules/analytics/router.py` | `apps/web/src/features/analytics/chartOptions.test.ts`、`apps/web/src/features/analytics/ScoreAnalysisPage.test.tsx` |
| 17 | 首页统计卡、最近考试概况、作业与排行卡片 | [dashboard](features/dashboard/README.md) | `apps/web/src/features/dashboard/DashboardPage.tsx` | `app/modules/dashboard/router.py` | `tests/test_permissions.py`、`apps/web/src/features/dashboard/DashboardPage.test.tsx` |
| 18 | 考勤登记/修改、纯日期范围与全班批量登记 | [attendance](features/attendance/README.md) | `apps/web/src/features/attendance/AttendancePage.tsx` | `app/modules/attendance/router.py` | `tests/test_attendance_dates.py`、`tests/test_attendance_day_upsert.py` |
| 19 | 考勤 Excel 导入错误行号映射与批量部分成功提示 | [attendance](features/attendance/README.md) | `apps/web/src/features/attendance/AttendancePage.tsx` | `app/modules/attendance/router.py` | `apps/web/src/features/attendance/excelSchema.test.ts`、`tests/test_attendance_day_upsert.py` |
| 20 | 班级/学生考勤统计卡片与日历视图 | [attendance](features/attendance/README.md) | `apps/web/src/features/attendance/AttendancePage.tsx` | `app/modules/attendance/router.py` | `apps/web/src/features/attendance/calendar.test.ts`、`apps/web/src/features/attendance/analysis.test.ts` |
| 21 | 可视化拖拽排座、历史日期只读保护、Excel 座次还原 | [seating](features/seating/README.md) | `apps/web/src/features/seating/SeatingPage.tsx` | `app/modules/seating/router.py` | `apps/web/src/features/seating/seatMatrix.test.ts`、`apps/web/src/features/seating/SeatingPage.test.tsx` |
| 22 | 操行/超行分汇总与明细录入、汇总自动重算 | [conduct](features/conduct/README.md) | `apps/web/src/features/conduct/ConductScoresPage.tsx`、`apps/web/src/features/conduct/ConductDetailsPage.tsx` | `app/modules/conduct/router.py` | `apps/web/src/features/conduct/conductLogic.test.ts`、`apps/web/src/features/conduct/ConductScoresPage.test.tsx` |
| 23 | 积分规则与商品配置（仅管理员写） | [points](features/points/README.md) | `apps/web/src/features/points/PointsPage.tsx` | `app/modules/points/router.py` | `apps/web/src/features/points/pointsLogic.test.ts`、`apps/web/src/features/points/PointsPage.test.tsx` |
| 24 | 学生加减分、积分兑换、投屏展示与积分统计口径 | [points](features/points/README.md) | `apps/web/src/features/points/PointsDisplayPage.tsx`、`apps/web/src/features/points/PointsPage.tsx` | `app/modules/points/router.py` | `apps/web/src/features/points/PointsDisplayPage.test.tsx`、`apps/web/src/features/points/api.test.ts` |
| 25 | 作业发布、截止时间状态、归档/取消归档（`/homeworks`） | [homework](features/homework/README.md) | `apps/web/src/features/homework/HomeworkPage.tsx` | `app/modules/homework/router.py` | `tests/test_permissions.py`、`apps/web/src/features/homework/HomeworkPage.test.tsx` |
| 26 | 通知发布范围、仅创建者改删、置顶与已读标记 | [notifications](features/notifications/README.md) | `apps/web/src/features/notifications/NotificationsPage.tsx` | `app/modules/notifications/router.py` | `tests/test_notifications_scope_guard.py`、`apps/web/src/features/notifications/notificationsLogic.test.ts` |
| 27 | 家长码生成/批量生成/吊销与家长端接口权限/限流 | [parent](features/parent/README.md) | `apps/web/src/features/students/StudentsPage.tsx` | `app/modules/parent/router.py`、`app/core/ratelimit.py` | `tests/test_parent_ratelimit.py`、`tests/test_parent_timezone.py` |
| 28 | 家长端免登录登录页与家长码本地存储 | [parent_portal](features/parent_portal/README.md)、[parent](features/parent/README.md) | `apps/parent/src/features/auth/LoginPage.tsx` | `app/modules/parent/router.py` | `apps/parent/src/features/auth/LoginPage.test.tsx`、`tests/test_parent_ratelimit.py` |
| 29 | 家长端首页、原始分成绩、作业与通知 4 个内页 | [parent_portal](features/parent_portal/README.md) | `apps/parent/src/features/overview/HomePage.tsx`、`apps/parent/src/features/scores/ScoresPage.tsx` | `app/modules/parent/router.py` | `apps/parent/src/features/overview/HomePage.test.tsx`、`apps/parent/src/features/scores/ScoresPage.test.tsx` |
| 30 | 系统名称/Logo/壁纸开关与公开设置接口 | [settings](features/settings/README.md) | `apps/web/src/features/settings/SettingsPage.tsx` | `app/modules/settings/router.py` | `tests/test_settings_persistence.py`、`apps/web/src/features/settings/SettingsPage.test.tsx` |
| 31 | 操作日志查询/统计（含 IP/UA，仅管理员可读） | [logs](features/logs/README.md) | `apps/web/src/features/logs/LogsPage.tsx` | `app/modules/logs/router.py`、`app/modules/logs/service.py` | `apps/web/src/features/logs/LogsPage.test.tsx`、`tests/test_permissions.py` |
| 32 | 按角色配置页面可见性（`hidden_pages`）与页面访问管理 | [page_access](features/page_access/README.md) | `apps/web/src/features/page_access/PageAccessPage.tsx` | `app/modules/page_access/router.py` | `apps/web/src/features/page_access/PageAccessPage.test.tsx`、`apps/web/src/app/guards.test.ts` |
| 33 | 角色硬限制、`routeAccessDecision` 与 22 路由懒加载 | [page_access](features/page_access/README.md)、[auth](features/auth/README.md) | `apps/web/src/app/router.tsx`、`apps/web/src/app/guards.ts`、`apps/web/src/app/Layout.tsx` | `app/core/permissions.py` | `apps/web/src/app/guards.test.ts`、`apps/web/src/app/route-modules.test.ts` |
| 34 | Axios 拦截器、`response.data` 解包、401 回调与错误提示 | [auth](features/auth/README.md) | `packages/shared/src/http.ts`、`apps/web/src/app/apiClient.ts` | `app/core/dependencies.py` | `packages/shared/src/http.test.ts`、`apps/web/src/app/apiClient.test.ts` |
| 35 | Excel 通用读取/导出工具与共享 UI 组件库 | [students](features/students/README.md) | `packages/shared/src/excel.ts`、`packages/ui/src/index.ts` | —（纯前端共享能力） | `packages/shared/src/excel.test.ts`、`packages/ui/src/ui.test.tsx` |
| 36 | 新增界面文案、语言切换、ICU 参数或伪本地化 QA | [parent_portal](features/parent_portal/README.md)（及各域 locale） | `packages/i18n/src/i18n.ts`、`scripts/i18n_check.mjs` | —（纯前端 i18n 体系） | `packages/i18n/src/i18n.test.ts`、`scripts/i18n_extract.mjs` |
| 37 | JWT 密钥守卫、`.env` 生成、CORS 与 bcrypt 密码哈希 | [auth](features/auth/README.md)、[settings](features/settings/README.md) | `apps/web/src/app/authStore.ts` | `app/core/config.py`、`app/core/security.py`、`app/bootstrap.py` | `tests/test_config_guard.py`、`tests/test_login_ratelimit.py`、`tests/test_password_reset.py` |
| 38 | 数据库迁移、表模型归属、启动建表与 wheel 静态托管 | [scores](features/scores/README.md)（迁移示例） | `apps/web/src/app/router.tsx`（前端入口配合） | `app/alembic/env.py`、`app/core/spa.py`、`app/cli.py` | `tests/test_cli_and_packaging.py`、`tests/test_architecture.py` |
| 39 | 软件包构建、staging package.json 与独立黑盒验收脚本（含绿色便携包） | [软件包构建与黑盒验收](delivery/packages-and-acceptance.md) | `apps/web/bin/serve.mjs`、`apps/parent/bin/serve.mjs` | `tools/build_release.py`、`tools/verify_package.py`、`tools/build_portable.py`、`tools/verify_portable.py`（工具脚本） | `tests/test_packaging_tools.py`、`tests/test_packaging_manifest.py` |
| 40 | 版本同步、CHANGELOG、文档链接门禁与 GitHub Actions | [版本管理与发布](delivery/versioning-and-releases.md)、[CI/CD](delivery/ci-cd.md) | `scripts/sync_or_check_version.py`、`scripts/check_doc_links.py` | `pyproject.toml`（版本真值源） | `tests/test_workflows.py`、`.github/workflows/ci.yml`、`.github/workflows/release.yml` |
