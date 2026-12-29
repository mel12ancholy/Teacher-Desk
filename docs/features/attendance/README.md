# 考勤管理模块（attendance）

## 1. 职责与边界

- 前端职责：面向教师端提供 `/attendance` 考勤管理页面，覆盖日历与列表双视图、班级/学生/状态/月份/日期区间筛选、分页、单条新增与编辑、删除二次确认、按日录入考勤、全班批量登记（默认状态、逐人调整与统一备注）、CSV 与 xlsx 导入（批内同日去重与物理行号错误映射）、Excel 导出、月度班级统计卡片（后端班级月度统计接口）与考勤分析弹窗（4 个本地分析维度 + 班级/学生后端统计查询）。
- 后端职责：由 `app/modules/attendance/router.py` 提供 `/api/attendance` 路由族（查询、单条新增、编辑、删除、批量 `/batch`、班级统一批量 `/class-batch`、班级统计、学生统计），负责登录校验、`get_accessible_class_ids` 班级范围过滤、参数解析与数据库读写。
- 不负责：班级与学生档案维护（分别归 classes、students 模块）、账号角色与页面可见性配置（归 users、page_access 模块）、全局 HTTP 拦截器与提示宿主（归基础骨架）。本模块不直接修改后端代码或共享包。

## 2. 入口与角色

- 前端路由与菜单：`/attendance` 在 `apps/web/src/app/router.tsx` 的 `ROUTE_MODULE_PATHS` 中映射到 `../features/attendance/AttendancePage.tsx`（默认导出 `export default function AttendancePage()`）；在 `apps/web/src/app/navigation.ts` 的 `PAGE_REGISTRY` 中配置为 `inMenu: true, adminOnly: false`（标题 key `layout:menuAttendance`）。
- 路由守卫：`/attendance` 属于 `PROTECTED_ROUTE_PATHS`，不属于 `ADMIN_REQUIRED_PATHS`。`apps/web/src/app/guards.ts` 的 `routeAccessDecision` 规则为：未登录跳转 `/login`；已登录非管理员访问管理员专属路径跳转 `/dashboard`；页面访问配置已加载且 `/attendance` 出现在当前角色 `hiddenPages` 中时跳转 `/dashboard`。
- 页面内角色控制：`AttendancePage` 通过 `useAuthStore` 读取 `isAdmin`、`isClassTeacher`、`isTeacher`，计算 `canManage = isAdmin || isClassTeacher || isTeacher`（对应管理员、班主任、任课教师三种教职工角色）：
  - `canManage` 为 `true`：显示「录入考勤」「批量设置」「Excel导入」「考勤分析」「导出考勤」5 个头部按钮、隐藏文件选择框以及列表行的「编辑」「删除」操作列；日历日期格可点击打开当日考勤弹窗。
  - `canManage` 为 `false`：页面顶部显示 `<Alert variant="info">` 权限提示（文案「当前账号角色无权管理考勤，请联系管理员或班主任。」），隐藏全部写操作入口与行操作列，日历与列表保持只读可浏览，点击日历日期格不弹窗。
- 后端数据权限：所有 `/api/attendance` 接口要求 `get_current_active_user`（任意登录活跃用户）。`app/core/dependencies.py` 的 `get_accessible_class_ids` 对管理员返回全部班级 ID；对非管理员仅返回其 `user.class_id` 绑定的单个班级（未绑定班级时返回空数组）。指定越权 `class_id` 返回 403；未指定 `class_id` 时查询自动按可访问班级集合过滤。注意后端写接口只按上述班级归属鉴权，不单独校验 `isClassTeacher` / `isTeacher` 角色名。

## 3. 代码地图

页面与逻辑模块（均在 `apps/web/src/features/attendance/` 下）：

- [AttendancePage.tsx](../../../apps/web/src/features/attendance/AttendancePage.tsx)（`apps/web/src/features/attendance/AttendancePage.tsx`）：页面默认导出组件，组合筛选栏（换班清空学生筛选）、6 个后端月度班级统计卡片、按查询 key 隔离的日历月格或带失败重试与越界回退的分页列表、导入去重/行号映射/全跳过明细与独立合并提示、Analysis 专用数据集拉取与 4 个受控弹窗。
- [api.ts](../../../apps/web/src/features/attendance/api.ts)（`apps/web/src/features/attendance/api.ts`）：唯一 HTTP 封装入口，仅从 `@web/app/apiClient` 导入 `apiClient`，URL 不带 `/api` 前缀、不再手动取 `.data`。导出 `listClasses`、`listStudents`、`listAttendances`、`createAttendance`、`updateAttendance`、`deleteAttendance`、`getClassAttendanceStats`、`getStudentAttendanceStats`、`createAttendancesBatch`、`createClassAttendanceBatch`。
- [types.ts](../../../apps/web/src/features/attendance/types.ts)（`apps/web/src/features/attendance/types.ts`）：`ATTENDANCE_STATUSES`（`present/absent/late/leave`）及记录、筛选、表单、批量、统计、分析相关的 TypeScript 类型。
- [calendar.ts](../../../apps/web/src/features/attendance/calendar.ts)（`apps/web/src/features/attendance/calendar.ts`）：纯日期/日历函数：`getDaysInMonth`、`formatLocalDate`、`formatYearMonth`、`isValidMonth`、`getMonthRange`、`shiftMonth`、`getMonthLeadingBlanks`、`getCalendarMonthDays`、`extractDateKey`、`summarizeDayAttendances`、`computeAttendanceStats`（保留纯函数供工具与测试使用，页面 6 卡片已改用后端统计接口）。
- [logic.ts](../../../apps/web/src/features/attendance/logic.ts)（`apps/web/src/features/attendance/logic.ts`）：纯业务函数：响应归一化、查询参数构造（`buildListQueryParams`、`buildCalendarQueryParams`、`buildExportListParams`、`buildStatsQueryParams`）、`statusBadgeVariant`、表单校验（`isValidIsoDateOnly` 日历日校验）与 payload 构造、花名册行 `buildDayRows`（同生同日多条取首条）与 `hasDuplicateDayRecords` 重复检测、不可变行更新（`updateRowStatus`、`updateRowRemark`、`applyStatusToAllRows`、`applyRemarkToAllRows`）、批量 payload 构造。
- [analysis.ts](../../../apps/web/src/features/attendance/analysis.ts)（`apps/web/src/features/attendance/analysis.ts`）：`calculateAttendanceAnalysis`，按学生分桶计算异常学生、出勤率与连续缺勤人数。
- [chartOptions.ts](../../../apps/web/src/features/attendance/chartOptions.ts)（`apps/web/src/features/attendance/chartOptions.ts`）：3 个图表 option 纯函数 `buildStatusPieOption`、`buildClassComparisonOption`、`buildTrendOption`，对 `echarts` 仅做 `import type`。
- [errorDetail.ts](../../../apps/web/src/features/attendance/errorDetail.ts)（`apps/web/src/features/attendance/errorDetail.ts`）：`extractErrorDetail` 与 `resolveInlineError`，提取字符串形式的 `response.data.detail`（排除网络错误原文），否则回退到本地化文案。
- [excelSchema.ts](../../../apps/web/src/features/attendance/excelSchema.ts)（`apps/web/src/features/attendance/excelSchema.ts`）：导入导出协议常量与纯解析/映射函数（文件名精确为 `excelSchema.ts`，表头中文映射不随界面语言变化）。负责 CSV 本地解码解析、状态/日期归一化、行级校验与跳过原因、`dedupeAttendanceImportRows` 同学生同日期后行覆盖前行去重、批量导入体与导出二维数组构造。

4 个子组件弹窗（均在 `apps/web/src/features/attendance/components/` 下）：

- [AttendanceFormDialog.tsx](../../../apps/web/src/features/attendance/components/AttendanceFormDialog.tsx)（文件名 `AttendanceFormDialog.tsx`，路径 `apps/web/src/features/attendance/components/AttendanceFormDialog.tsx`）：单条新增/编辑弹窗。新增含班级选择（换班清理跨班学生）、学生、日期、状态单选、备注；编辑禁用班级/学生/日期输入。内部直接调用 `createAttendance` / `updateAttendance`。
- [AttendanceBatchDialog.tsx](../../../apps/web/src/features/attendance/components/AttendanceBatchDialog.tsx)（文件名 `AttendanceBatchDialog.tsx`，路径 `apps/web/src/features/attendance/components/AttendanceBatchDialog.tsx`）：全班批量登记弹窗。`loadedKey`（`${classId}|${date}`）隔离已加载花名册，加载中只显示 `LoadingState` 且禁止提交；未落库行手改状态有 dirty 保护不被默认状态 radio 覆盖；支持「应用默认状态到全班」与「统一备注 / 应用到全班备注」；提交走 `/attendance/batch`。
- [AttendanceDayDialog.tsx](../../../apps/web/src/features/attendance/components/AttendanceDayDialog.tsx)（文件名 `AttendanceDayDialog.tsx`，路径 `apps/web/src/features/attendance/components/AttendanceDayDialog.tsx`）：某日全班考勤录入弹窗。按班级学生名单与当日记录合并（同生同日多条取首条并提示重复），dirty 集合防止慢补查或父数组引用变化冲掉手改；部分成功保持打开并显示计数摘要，关闭时按需触发一次 `onSaved`；提交走 `/attendance/batch`。
- [AttendanceAnalysisDialog.tsx](../../../apps/web/src/features/attendance/components/AttendanceAnalysisDialog.tsx)（文件名 `AttendanceAnalysisDialog.tsx`，路径 `apps/web/src/features/attendance/components/AttendanceAnalysisDialog.tsx`）：考勤分析弹窗，顶部显著标注前 4 个页签的统计范围（`analysisDatasetScope`），6 个页签：`statistics`（3 个指标卡 + 状态饼图）、`abnormal`（异常学生表 + 详情弹窗）、`comparison`（班级出勤率柱状图）、`trend`（出勤率折线与缺勤人数柱状趋势图）、`classStats`（后端班级统计查询）、`studentStats`（后端学生统计查询）。后两个页签切换对象/日期或重开弹窗时清空旧结果并用请求序号忽略过期响应，结果上方标注对象名与日期范围。

测试与语言文件：

- 测试（共 9 个文件、115 个用例）：`apps/web/src/features/attendance/api.test.ts`（13）、`apps/web/src/features/attendance/calendar.test.ts`（8）、`apps/web/src/features/attendance/logic.test.ts`（12）、`apps/web/src/features/attendance/excelSchema.test.ts`（12）、`apps/web/src/features/attendance/analysis.test.ts`（4）、`apps/web/src/features/attendance/chartOptions.test.ts`（4）、`apps/web/src/features/attendance/locales.test.ts`（5）、`apps/web/src/features/attendance/AttendancePage.test.tsx`（28）、`apps/web/src/features/attendance/components/AttendanceDialogs.test.tsx`（29）。
- 语言文件：`packages/i18n/src/locales/zh-CN/attendance.json` 与 `packages/i18n/src/locales/en-US/attendance.json`，各 153 个扁平 key。

后端与共享依赖文件：

- `app/modules/attendance/router.py`、`app/modules/attendance/schemas.py`、`app/modules/attendance/models.py`：后端路由、Pydantic 模型与 ORM 模型。
- `app/modules/classes/router.py`（`/api/classes`）、`app/modules/students/router.py`（`/api/students`）：班级与学生下拉数据源接口。
- `packages/shared/src/http.ts`（`createHttpClient` 拦截器）、`packages/shared/src/excel.ts`（`readExcelRows`、`downloadExcel`）、`apps/web/src/app/apiClient.ts`、`packages/ui/src/charts/EChart.tsx`、`docs/architecture/ui-design-system.md`。

## 4. API 表

前端统一经 `apiClient`（`baseURL` 为 `/api`）调用，因此 `api.ts` 中的 URL 不带 `/api` 前缀。下表路径均为完整 HTTP 路径。所有接口均要求请求头携带有效 Bearer Token。

| 方法 | 完整路径 | 权限与班级范围 | 请求参数 / 请求体 | 成功响应 | 主要错误（后端现状） |
|---|---|---|---|---|---|
| GET | `/api/classes` | 登录用户；按 `get_accessible_class_ids` 过滤 | 无 query 参数（前端 `listClasses` 不传参） | `ClassResponse[]` 数组（`id/name/grade/...`） | 401 未认证 |
| GET | `/api/students` | 登录用户；按可访问班级过滤 | `page=1`、`page_size=1000`（后端 `page_size` 上限 `le=1000`） | `{ total: number, data: Student[] }` | 401 未认证；422 分页参数越界 |
| GET | `/api/attendance` | 登录用户；限定可访问 `class_ids`，指定越权 `class_id` 报 403 | `class_id?`、`student_id?`、`status?`、`start_date?`、`end_date?`（后端参数类型 `Optional[str]`，兼容 `YYYY-MM-DD` 与 ISO 日期时间，纯日期 `end_date` 取当天末尾 `23:59:59.999999`）、`page`（ge=1，前端默认 1）、`page_size`（后端默认 1000、1..10000；前端列表传 `pageSize` 默认 20，日历传 10000，导出与分析数据集传 1000） | `{ total: number, data: AttendanceResponse[] }`（后端只填 `student_name`，`class_name` 为 `null`） | 403 `无权访问该班级`；422 非法日期格式或分页参数越界（详见第 10 节） |
| POST | `/api/attendance` | 登录用户且 `class_id` 在可访问集合内；学生须属于该班级 | JSON `AttendanceCreate`：`{ student_id: number, class_id: number, date: string, status: 'present'|'absent'|'late'|'leave', remark?: string }`（前端精确发送 5 个字段，`date` 传 `YYYY-MM-DD`） | `AttendanceResponse`（HTTP 200） | 403 `无权在该班级添加考勤`；400 `学生不存在或不在该班级`；400 `该日期已有考勤记录`（同日历日已有任何时刻记录均算重复）；422 非法日期格式 |
| PUT | `/api/attendance/{id}` | 登录用户且记录 `class_id` 在可访问集合内 | 路径 `id`；JSON `AttendanceUpdate`：仅 `{ status?: AttendanceStatus, remark?: string }`（前端编辑精确只发这 2 个键） | `AttendanceResponse` | 404 `考勤记录不存在`；403 `无权修改该考勤记录`；422 状态枚举非法 |
| DELETE | `/api/attendance/{id}` | 登录用户且记录 `class_id` 在可访问集合内 | 路径 `id` | `{ message: '考勤记录删除成功' }` | 404 `考勤记录不存在`；403 `无权删除该考勤记录` |
| POST | `/api/attendance/batch` | 登录用户；逐行校验 `class_id` 在可访问集合内 | JSON `{ attendances: Array<{ student_no, class_id, date, status, remark }> }`（单项精确 5 个键；日期支持 `YYYY-MM-DD` 与 ISO） | `{ success: number, failed: number, errors: string[] }`（HTTP 恒为 200，部分失败、提交回滚与解析无有效行均通过 `success/failed/errors` 表达） | 单条业务失败写入 `errors`（学号不存在、状态无效、日期缺失/格式错误、越权等）；`commit` 异常 rollback 后返回 `success:0` 与回滚错误说明 |
| POST | `/api/attendance/class-batch` | 登录用户且 `class_id` 在可访问集合内 | JSON `{ class_id: number, date: string, status: AttendanceStatus, remark?: string }` | `{ success: number, failed: number, errors: string[], message?: string }`（`failed` 恒为 0，异常放 `errors`） | `errors` 返回「缺少班级ID或日期」「无权在该班级添加考勤」「该班级没有学生」等；已在 `api.ts` 导出并由 `api.test.ts` 覆盖，当前页面批量弹窗未改用它（见第 6 节） |
| GET | `/api/attendance/statistics/class/{class_id}` | 登录用户且 `class_id` 可访问 | 路径 `class_id`；query `start_date?`、`end_date?`（`Optional[str]`，兼容纯日期与 ISO 日期时间；页面 6 卡片与「班级统计」页签调用） | `{ total, present, absent, late, leave, attendance_rate }` | 403 `无权访问该班级`；422 非法日期格式 |
| GET | `/api/attendance/statistics/student/{student_id}` | 登录用户且学生所属班级可访问 | 路径 `student_id`；query `start_date?`、`end_date?`（`Optional[str]`，兼容纯日期与 ISO 日期时间） | `{ total, present, absent, late, leave, attendance_rate }` | 404 `学生不存在`；403 `无权访问该学生`；422 非法日期格式 |

补充说明：

- 单条新增重复检查与批量 upsert 均按**日历日半开区间**而非精确 datetime 相等判定：
  - `POST /api/attendance`：按 `[当天 00:00:00, 次日 00:00:00)` 查询 `(student_id, date range)`，同日已有任何时刻（含 `09:30:00`）的考勤记录即返回 400 `'该日期已有考勤记录'`；否则按 `_parse_naive_datetime` 解析结果插入，`status` 存枚举 `.value`。
  - `POST /api/attendance/batch`：upsert 查重按 `(student_id, 当天半开区间)` 匹配已有记录并更新其 `status`/`remark`（旧记录即使是 `09:30` 等非午夜时刻也更新该行，不再新建午夜重复行）；同一请求内对同一 `(student, day)` 用内存映射复用同一 ORM 对象，批内重复行只生效最后一次修改且 `success` 只计 1 次；每行日期统一支持 `YYYY-MM-DD` 与 ISO（经日期解析函数处理，非法格式计入单条错误）。
  - 事务回滚与解析错误保留：`commit` 异常执行 `rollback()` 后返回 `{ success: 0, failed: <提交行数>, errors: [..., '数据库错误，本次批量设置已回滚，未写入任何记录'] }`（不含 SQL 原文）；解析后无有效行但已有具体 `errors_list` 时，`errors` 保留具体解析错误并在末尾附 `'没有有效的考勤数据'`（二者均为 HTTP 200 响应体语义，见第 10 节第 6 条）。
- 前端函数映射：`listClasses` → `GET /api/classes`；`listStudents` → `GET /api/students`；`listAttendances` → `GET /api/attendance`；`createAttendance` → `POST /api/attendance`；`updateAttendance` → `PUT /api/attendance/{id}`；`deleteAttendance` → `DELETE /api/attendance/{id}`；`getClassAttendanceStats` → `GET /api/attendance/statistics/class/{class_id}`；`getStudentAttendanceStats` → `GET /api/attendance/statistics/student/{student_id}`；`createAttendancesBatch` → `POST /api/attendance/batch`；`createClassAttendanceBatch` → `POST /api/attendance/class-batch`。

## 5. 数据模型与口径

- ORM 模型 `Attendance`（`app/modules/attendance/models.py`，表 `attendances`）：
  - `id`：自增整型主键。
  - `student_id`、`class_id`：非空外键，分别引用 `students.id` 与 `classes.id`（表级未声明 `(student_id, date)` 唯一约束；同日唯一性由后端业务查询按 `student_id + 日历日半开区间` 查重/upsert 维护，前端导入另在请求前做批内同学生同日去重兜底）。
  - `date`：`DateTime(timezone=True)` 非空列（后端写入前统一解析为无时区 `datetime`，查询层同样解析为无时区 `datetime` 比较，纯日期 `YYYY-MM-DD` 与 ISO 字符串均可正常工作；区间查询纯日期 `end_date` 覆盖到当天 `time.max`）。
  - `status`：枚举 `AttendanceStatus`，取值 `present`（出勤）、`absent`（缺勤）、`late`（迟到）、`leave`（请假），默认 `present`；入库时后端写入 `.value`。
  - `remark`：可空字符串；`created_at`：服务端默认 `func.now()`。
- Pydantic Schema（`app/modules/attendance/schemas.py`）：
  - `AttendanceBase.date` 与 `AttendanceCreate.date` 类型标注为 `str`（`status` 为枚举 `AttendanceStatus`），用于接收 `YYYY-MM-DD` 或 ISO 字符串；后端 `create_attendance` 已先用 `_parse_naive_datetime` 解析为无时区 `datetime` 再做同日区间查重与 `DateTime` 列赋值，字符串到日期时间的转换在后端路由层完成。
  - `AttendanceResponse` 继承 `AttendanceBase` 并覆写 `date: Optional[datetime] = None`（JSON 序列化为 ISO 时间字符串），增加 `id: int`、`student_name: Optional[str]`、`class_name: Optional[str]`（列表与单条接口均未填充 `class_name`，返回 `null`）。
- 前端核心类型（`types.ts`）：`AttendanceRecord`（`id/student_id/class_id` 为 number，`date` 为 `string | null`，`status` 为 `AttendanceStatus | string`）、`AttendanceFilters`（`class_id`/`student_id` 为 `number | null`，`status` 为 `AttendanceStatus | ''`，`start_date`/`end_date` 为字符串）、`RosterAttendanceRow`（`student_id/name/student_no/status/remark/hasRecord`）。
- 状态与徽标口径：`statusBadgeVariant` 映射 `present → success`、`absent → destructive`、`late → warning`、`leave` 及其他 → `secondary`。状态中文文案固定为「出勤 / 缺勤 / 迟到 / 请假」（Excel 导出始终用中文协议值 `ATTENDANCE_EXPORT_STATUS_TEXT`，不随界面语言变化；界面显示走 `attendance` 命名空间）。
- 日期键口径：`extractDateKey` 直接提取 `YYYY-MM-DD`（兼容 `YYYY/M/D` 与时间后缀并校验真实日历日，拒绝 `2026-02-30` 这类伪日期），**不使用 `new Date(str).toISOString()`**，避免 UTC+8 时区下日期被向前偏移一天。`isValidIsoDateOnly` 额外要求严格 `YYYY-MM-DD` 格式且为真实日历日（BatchDialog 提交前校验日期）。日历月份为本地年月 `YYYY-MM`，`getDaysInMonth` 使用纯算术闰年规则（含 4 年闰、100 年平、400 年闰）。
- 出勤率与统计口径：
  - 后端 `statistics` 接口 `attendance_rate = round(present / total * 100, 2)`，分子**只包含 `present`**（迟到与请假不计入分子），`total = 0` 时为 `0`。
  - 页面 6 个统计卡片（`statTotal/statPresent/statAbsent/statAttendanceRate/statLate/statLeave`）恢复为后端班级月度统计口径：调 `getClassAttendanceStats(classId, buildStatsQueryParams(月初, 月末))` 直接采用后端返回的 `{ total, present, absent, late, leave, attendance_rate }`，在 `class_id`、`calendarMonth` 或保存/删除/导入刷新计数 `refreshKey` 变化时独立刷新，**不依赖 `viewMode === 'calendar'`**，也**不受状态/学生筛选或单月日历记录列表影响**；未选班级时按旧版清零（不显示跨班混合出勤率），卡片上方用 `monthlyClassStatsScope` 文案明确标注月度班级统计口径。
  - 日历日格徽标由 `summarizeDayAttendances(calendarRecords, cell.date, filters.class_id)` 汇总当前日历查询返回的当日记录条数（若历史库中已存在同生同日多条记录，日格徽标按记录条数计；后端区间 upsert 与前端导入去重避免继续产生新的同日重复）。
  - 分析弹窗 `calculateAttendanceAnalysis` 的 `attendanceRate` 使用 `(present / total * 100).toFixed(1)`（1 位小数字符串）；「异常学生」判定为 `absent > 0 || late > 0 || leave > 0`，按 `absent + late` 降序排列；「连续缺勤学生」按学生分组、日期去重排序后计算相邻缺勤日间隔在 1–3 天内的学生人数，由于输入是跨全部日期的专用数据集，可正确识别跨月连续缺勤（如 `2026-12-30` 与次年 `2027-01-02` 间隔 3 天）。
  - 柱状图颜色阈值：班级出勤率 `>= 90` 用 `#15803D`（绿）、`>= 70` 用 `#B45309`（琥珀）、其余用 `#DC2626`（红），请假系列/中性色使用 `#64748B`。
- 导入协议口径（`excelSchema.ts`）：
  - 必需表头：`学号`、`日期`（缺失则整体拒绝导入并提示缺少表头）。可选表头：`姓名`、`状态`、`备注`。
  - 状态映射：`mapImportStatus` 支持空值（默认 `present`）、中文「出勤/缺勤/迟到/请假」与英文 `present/absent/late/leave`；无法识别的非空状态返回 `null`，该行进入跳过列表。
  - 日期归一化：`normalizeImportDate` 支持日期字符串前缀（含 `2026/12/3` 与 ISO 前后缀）与 Excel 序列数（1–5 位整数，按 `Date.UTC(1899, 11, 30) + serial * 86400000` 换算，如 `45292` → `2024-01-01`），统一输出 `YYYY-MM-DD`。
  - 行号与跳过：空行静默跳过但仍占物理行号（`Excel 行号 = index + 2`）。5 种跳过原因 key：`importSkipMissingStudentNo`（缺学号且无法按同班唯一姓名回填）、`importSkipNameMismatch`（学号在本班存在但填写的非空姓名与该生不一致）、`importSkipDateMissing`、`importSkipDateInvalid`、`importSkipStatusInvalid`，这 5 个动态 key 在 `locales.test.ts` 中有显式双语存在性断言防误删。不在 `students` 中的未知学号不在前端拦截，而是发给后端由 `/batch` 计入 `failed` 与 `errors`。
  - 批内同日去重（`dedupeAttendanceImportRows`）：发 POST 前对有效行按 `${student_no}|${date}` 去重，采用**后行覆盖前行**策略（内容取最后一行的 `status/remark/date` 及其物理行号 `row`，数组顺序保留首次出现的位置），被合并掉的条数记为 `mergedCount` 并通过独立的 `<Alert variant="info">`（`importDedupMergedNotice`）告知用户。`mergedCount` 不混入 `skipped`，后端只收到去重后的 `submittedRows`，因此 `failed + skipped.length` 不重复计数的语义保持不变。
  - 错误行号映射与全跳过展示：
    - 后端 `errors` 是字符串数组，其中 `第N行` 的 `N` 是**提交 JSON 数组的 1-based 下标**而非 Excel 物理行号。前端用 `/^第(\d+)行[:：]\s*(.*)$/` 解析出 `N`，映射到本次实际提交的 `submittedRows[N - 1]`，按 `importBackendRowError` 展示该行真实 Excel 物理行号 `row`、学号 `studentNo` 与后端错误消息 `message`；匹配不到 `第N行` 的全局错误（如数据库回滚说明、没有有效数据说明）原文保留在单独列表中展示，不误挂到某一行。
    - 当 `parsed.rows.length === 0 && parsed.skipped.length > 0`（全部数据行被前端跳过）时不发 POST，内联 `<Alert variant="warning">` 以 `noValidImportRows` 为标题并逐条列出所有 `parsed.skipped` 的物理行号与跳过原因。文件只有表头完全无数据行时仍显示 `noValidImportRows` 内联错误并弹一次 warning。
- 导出协议口径：表头固定 `['学生姓名', '班级', '日期', '考勤状态', '备注']`，工作表名 `考勤记录`，文件名 `考勤记录_YYYY-MM-DD.xlsx`（日期取 `new Date().toISOString().slice(0, 10)`，与旧版一致）。`class_name` 为空时前端用 `classes` 列表按 `class_id` 回填班级名。**导出文件不能直接作为导入模板回导**（导出无 `学号` 列且状态列名为 `考勤状态`，而导入必需 `学号` 且状态列名为 `状态`，与旧版固有协议差异一致，详见第 10 节第 7 条）。

## 6. 前端交互与状态流

- 初始化与并发安全：页面挂载时用一个 `useEffect`（`Promise.all`）加载班级与全部学生（`page_size: 1000`）填充下拉与名称映射；记录查询、月度班级统计、Analysis 专用数据集分别由独立 `useEffect` 拉取，均使用 `cancelled` 清理标记避免组件卸载或参数变化后旧请求晚到写入过期状态。项目未为本模块引入额外的数据缓存库，表单与查询状态均用 `useState`。
- 视图切换与查询参数：
  - 默认 `viewMode = 'calendar'`，`calendarMonth` 为当前本地月份 `YYYY-MM`。日历视图下查询参数由 `buildCalendarQueryParams` 生成：`{ start_date: 月初YYYY-MM-DD, end_date: 月末YYYY-MM-DD, page: 1, page_size: 10000 }`，并按非空 `class_id`、`student_id`、`status` 附加过滤；月份控件提供月份输入框、上一月、下一月、回到本月（切换月份同时清除 `pageError`）。
  - 列表视图下查询参数由 `buildListQueryParams` 生成：分页参数 `page`（1-based，默认 1）与 `page_size`（默认 20，`Pagination` 默认可选 10/20/50/100），附加非空的 `class_id`、`student_id`、`status`、`start_date`、`end_date`（列表视图显示起止日期输入框）。后端返回按 `date desc` 排序。
  - 任何筛选变更（`updateFilters`）、重置筛选、切换视图、修改每页条数都会把页码重置为 `1` 并触发重新查询。列表状态保存 `{ key: JSON.stringify(listParams), items, total }`，只有 `listState.key` 与当前 `listQueryKey` 完全一致时才视为 `listReady`。
  - 列表越界空页与失败重试：只要 `listReady && !listError`，当 `listState.total > 0` 时**始终渲染 `Pagination`**（当前页无数据时表格位置单独显示 `Empty`）；此外列表响应满足 `items.length === 0 && total > 0 && page > 1`（如删掉末页最后一条）时自动 `setPage(Math.max(1, Math.ceil(total / page_size)))` 回退到最后有效页并重新请求。列表请求失败时在列表 Card 内显示错误 `<Alert>` 与「重试」（`common:retry`）按钮（点击清除 `listError` 并递增 `refreshKey` 重拉），不会只剩空白 Card。
  - 日历记录 key 隔离：`calendarState` 为 `{ key, items }`（key 含月份与全部日历查询参数）。仅当 `calendarState.key === calendarQueryKey` 时才把 `items` 作为 `calendarRecords` 渲染日格徽标并传给 DayDialog；切班/切月挂起期间或请求失败时 `calendarRecords` 立即为空数组，不残留上一班徽标。日格汇总额外传 `filters.class_id` 过滤。
  - 错误提示清除：查询（日历或列表）开始与成功时均清除查询类 `pageError`；导入/导出/删除开始时也清除 `pageError`，列表查询错误写入独立的 `listError` 供列表 Card 内展示与重试。
  - 班级/学生筛选联动：班级筛选 `onChange` 同时更新 `class_id` 与 `student_id: null`（不携带旧班学生去查新班）；学生 `<select>` 的 options 为当前 `class_id` 过滤后的学生，受控 `value` 若不在当前 options 中则回退为 `''`。
- 月度统计卡片：独立于视图切换，只要 `class_id`（非空时调接口）、`calendarMonth` 或 `refreshKey` 变化即重新拉取所选班级的月度统计（参数仅 `start_date`/`end_date`，不带 `status/student_id`）；切换班级（无论在日历还是列表视图）都会刷新为对应班级的统计，未选班时立即清零。卡片接口失败时回退显示 0（全局拦截器已统一弹一次错误 toast，不重复弹错也不覆盖页面 `pageError`）。
- 日历交互：星期表头为周一到周日（Monday-first），月初前置空白格渲染为无按钮占位 `div`；当月每一天渲染为 `<button type="button">`，无障碍名称为 `日期 YYYY-MM-DD`，非零状态分别显示「出勤 n / 缺勤 n / 迟到 n / 请假 n」徽标。点击日期格：非 `canManage` 忽略；未选班级弹出 `toast.warning('请先选择班级')` 且不打开弹窗；已选班级则记录 `dayDate` 并打开 `AttendanceDayDialog`。
- 单条新增与编辑：
  - 点击头部「录入考勤」打开新增弹窗（`defaultClassId` 取当前班级筛选），填写班级、学生、日期、状态（默认 `present`）、备注；点击行内「编辑」打开编辑弹窗并预填该行，班级/学生/日期输入框禁用。
  - 表单校验失败时在对应 `FormField` 下方内联显示本地化错误（`请选择班级` / `请选择学生` / `请选择日期` / 日期格式无效 / `请选择状态`），不发请求、不弹 `toast.error`。
  - 提交精确 payload：新增 `{ student_id, class_id, date: 'YYYY-MM-DD', status, remark }` 调 `createAttendance`；编辑仅 `{ status, remark }` 调 `updateAttendance`。成功分别 `toast.success('创建成功')` / `toast.success('修改成功')`，关闭弹窗并通过 `onSaved` 递增 `refreshKey` 刷新当前视图与月度统计卡。失败时弹窗保持打开并内联 `<Alert variant="error">` 展示后端字符串 `detail` 或 `saveFailed`（「保存失败」）兜底。
- 删除流程：点击行内「删除」调用异步 `confirmDialog({ title: t('common:info'), message: t('deleteConfirmMessage'), confirmText, cancelText, danger: true })`（消息「确定删除该考勤记录吗?」）。取消不发请求；确认后调 `deleteAttendance` → `toast.success(t('common:deleteSuccess'))` 并递增 `refreshKey` 刷新当前视图、月度卡片与打开中的分析数据；失败写入 `pageError` 内联 `Alert`（不额外调用 `toast.error`）。若删除后当前页变成越界空页，由列表自动回退机制拉回有效页码。
- 当日考勤（`AttendanceDayDialog`）：
  - 本地花名册与补查合并：仅在弹窗打开、`date` 或 `classId` 变化时重置会话并先用 `students` 与父组件 `attendances` 生成初始行，再异步拉取 `listAttendances({ class_id, start_date: date, end_date: date, page: 1, page_size: 10000 })`。effect 不依赖父组件 `attendances` 或 `students` 数组引用，编辑中途父级刷新引用不会重置整表。
  - dirty 合并保护：按 `student_id` 用 `dirtyIdsRef` 记录手动改过状态或备注的行。补查 resolve 时用服务端当日记录重建基础行，但 dirty 行保留本地 `status`/`remark`，非 dirty 行更新为服务端值；补查失败则保留当前本地行继续编辑。
  - 同生同日多条历史记录：`buildDayRows` 对同一 `student_id` 确定性取首条生成一行可编辑行（保持每生一行）；若当日记录中存在同生多条，弹窗显示本地化提示 `dayDuplicateRecordsNotice` 说明每生展示一条、保存将更新当日已有记录而非新增。后端 `/batch` 已按日历日区间 upsert，保存会更新当日已有记录。
  - 保存与部分成功刷新：构造 `{ attendances: [...] }`（每行 `{ student_no, class_id, date, status, remark }`）调 `POST /api/attendance/batch`。完全成功（`success > 0 && failed === 0`）时 `toast.success`（`daySaveSuccess`）、复位刷新标记、关闭弹窗并调用一次 `onSaved`；其他结果（部分成功或全部失败）不弹成功 toast、不关闭弹窗，内联 `<Alert variant="warning">` 以 `batchPartialWarning`（「部分保存失败：成功 {success} 条，失败 {failed} 条」）计数摘要为标题、下方列出 `errors` 明细。部分成功只要 `success > 0` 就置 `needsRefreshRef` 为 `true`，在弹窗关闭时（取消按钮、右上角关闭、Esc 或外部关闭触发的 `open=false`）恰好触发一次 `onSaved()` 并复位标记（避免与完全成功路径重复刷新），同时不清空未保存的本地行修改。班级无学生时显示 `Empty` 并禁用保存按钮（未选班级/日期时保存可点击并内联提示「缺少必要参数」）。
- 全班批量登记（`AttendanceBatchDialog`）：
  - `loadedKey` 隔离加载：记录 `rows` 对应的 `${classId}|${date}`。切换班级或日期时立即清空旧 `rows`、置 `loadedKey = null` 并清空状态 dirty 集合；`loadingRows` 期间只渲染 `LoadingState`，不渲染可编辑旧表。提交按钮 `disabled` 包含 `submitting`、`loadingRows` 以及已选班级时 `loadedKey !== currentKey`；`submitBatch` 开头同样守卫 `loadingRows`/`submitting`，并校验 `classId`、非空 `date`、合法日历日（`isValidIsoDateOnly`，否则提示 `dateInvalid`）及 `loadedKey === `${classId}|${date}``，杜绝旧班/旧日名单写入新 `class_id`/新日期。请求失败兜底用当前 key 的空记录默认行并置 `loadedKey` 为该 key（不属于旧班残留），同时内联显示加载错误。
  - 默认状态与手动 dirty 标记：打开时默认状态为 `present`。默认状态单选变更只更新 `hasRecord === false` **且未被手动改过状态**（不在 `statusDirtyRef` 中）的行；无记录行一旦手动改状态即加入 dirty 集合，之后再切默认状态 radio 不会覆盖它（`FormField` hint `defaultStatusHint` 说明该规则）。「应用默认状态到全班」按钮显式把 `defaultStatus` 覆盖到所有行并清空 dirty 标记。
  - 统一备注：新增「统一备注」输入框（`batchUniformRemarkLabel`）与「应用到全班备注」按钮（`applyRemarkToAll`，`rosterReady` 时可用），点击后通过 `applyRemarkToAllRows` 把该备注写入当前所有目标行的 `remark` 并进入提交 payload；每行仍可单独修改备注。
  - 提交结果：`failed === 0 && success > 0` → `toast.success`（「成功设置 {count} 名学生」）、`onSaved`、关闭弹窗；部分或全部失败（含 `success === 0` 但有 `failed` 或 `errors`）→ 内联 `<Alert variant="warning">` 汇总标题与错误行列表，同时发一次 `toast.warning`（`batchPartialWarning`），调用 `onSaved` 刷新已入库部分但不关闭弹窗；HTTP 异常走内联 `<Alert variant="error">`。
  - 与旧版差异：旧版弹窗只支持全班统一一个状态并裸 `fetch` `/api/attendance/class-batch`；为满足「默认状态/逐人调整」需求，本实现改为复用 `/attendance/batch` 逐人 upsert 接口。`createClassAttendanceBatch`（`/attendance/class-batch`）仍完整封装在 `api.ts` 中并有单元测试。
- 导入流程（`handleImportChange`）：
  - 隐藏 `<input type="file" accept=".csv,.xlsx">`（`sr-only`，`aria-label` 为「导入考勤文件」）。选择文件后先同步清空 `input.value` 并清空旧的 `importResult` 与 `importDedupCount` 以便重复选同一文件；未选择班级时只弹一次 `toast.warning('请先选择班级')` 且不解析、不发 POST。
  - 解析分流：文件名小写后缀为 `.csv` 时走本地 CSV 解析（不调共享 `readExcelRows`）：优先 `file.arrayBuffer()`（缺失时回退 `FileReader.readAsArrayBuffer`），`decodeCsvText` 先用 `TextDecoder('utf-8')` 解码，若出现 `\ufffd` 替换符再尝试 `TextDecoder('gbk')` 并按替换符更少或汉字更多择优；随后用 `XLSX.read(text, { type: 'string', raw: true })` 与 `sheet_to_json(..., { defval: '', raw: true, blankrows: true })` 解析，`raw: true` 保证 `'001'` 不会被转成数字 `1` 而丢失前导零。非 `.csv`（如 `.xlsx`）走共享 `readExcelRows`。
  - 分流结果反馈：解析抛异常 → 内联 `pageError`（`importParseFailed`）；缺必需表头 → 内联 `pageError` 加一次 `toast.warning`（`importMissingHeaders`）；全部有效行数为 0 且有跳过明细 → 不发 POST，内联列出每条跳过原因与物理行号（标题 `noValidImportRows`）；有效行数大于 0 → 先 `dedupeAttendanceImportRows` 去重（有合并则显示独立 `importDedupMergedNotice` 信息条）再调 `createAttendancesBatch` 发送 `submittedRows`（日期均为 `YYYY-MM-DD`，`class_id` 统一取当前选中班级）。
  - 导入结果 Alert 与 toast：`failed === 0 && skipped.length === 0 && success > 0` → 一次 `toast.success`（`importSuccessCount`），否则一次 `toast.warning`（`importPartialWarning`，其中 `failed` 参数为后端 `failed + skipped.length`）。内联 `<Alert>` 标题为 `importResultTitle`（成功 `{success}` / 失败 `{failed}` / 跳过 `{skipped}`），内容分三块：映射到 Excel 物理行号的后端行错误列表、未匹配 `第N行` 的后端全局错误原文列表、前端 `skipped` 跳过原因列表（互不重复计数）。`success > 0` 时递增 `refreshKey` 刷新当前视图、月度卡片与分析数据。HTTP 失败由内联 `pageError` 显示字符串 `detail` 或 `importFailed`。
- 导出流程（`handleExport`）：调 `listAttendances(buildExportListParams(filters.class_id))`，参数严格为 `{ page_size: 1000 }`（未选班级）或 `{ page_size: 1000, class_id }`（与旧版一致只导出前 1000 条，不带日期/学生/状态筛选）。空结果弹一次 `toast.warning('没有考勤数据可导出')` 且不调用 `downloadExcel`；非空调用 `downloadExcel(rows, filename, '考勤记录')` 并 `toast.success('成功导出 {count} 条考勤记录')`。
- 考勤分析弹窗（`AttendanceAnalysisDialog`）：
  - 专用数据集来源：前 4 个页签（`statistics`、`abnormal`、`comparison`、`trend`）使用页面专门拉取并传入的 `analysisRecords`（`analysisState.key` 与当前 `analysisParams` 匹配时才传入，否则为空数组，避免切班期间残留旧班分析数据）。页面在 `analysisOpen` 打开、`filters.class_id` 变化或 `refreshKey` 变化时调用 `listAttendances({ page_size: 1000, ...(class_id ? { class_id } : {}) })`：只跟随当前班级筛选（与列表/日历视图共用页面 `class_id`），**不带** `status`、`student_id`、起止月份或分页参数，拉取跨全部日期的最近最多 1000 条记录。弹窗顶部以显著 `<p>` 展示 `analysisDatasetScope` 文案标明该统计范围。
  - 图表与详情：`Tabs` 组件同时挂载所有页签内容，因此 3 个共享 `EChart` 实例在弹窗打开且数据集非空时即挂载，切换页签只显隐 DOM，不重新 `init`；`option` 经 `useMemo` 保持稳定引用，仅在记录或语言变化时触发 `setOption` 更新，弹窗关闭卸载时由 `EChart` 自动 `dispose` 并清理 `ResizeObserver` 与 `resize` 监听。无记录时图表位置渲染 `<Empty description={t('noChartData')} />`。「考勤异常」页签点击「查看详情」调用 `alertDialog`，`message` 传 ReactNode（学生姓名、缺勤、迟到、请假次数），不使用 HTML 字符串拼接。
  - 「班级统计」与「学生统计」页签：分别选择班级/学生与起止日期，调 `getClassAttendanceStats` / `getStudentAttendanceStats`，仅在有日期时传 `start_date`/`end_date`（`YYYY-MM-DD`）；`total > 0` 展示 6 项指标并在上方用 `statsResultScope` 标注本次查询的班级/学生名称与日期范围（未填起止日期时范围显示 `statsRangeAll`「全部日期」），`total === 0` 显示 `Empty`，失败内联 `<Alert variant="error">` 且不调用 `toast.error`。切换班级/学生下拉、修改起止日期或在弹窗重新打开重置块中，均同步清空对应的 `stats`、`error`、`meta`、`loading` 并递增 `classStatsReqRef`/`studentStatsReqRef` 序号，使晚到的旧请求响应被忽略，避免「下拉选了 A 却展示 B 的旧统计卡片」。
- 错误处理统一契约：`apiClient` 的全局响应拦截器对非 2xx 响应只调用一次 `toast.error`（字符串 `detail` 直接作为内容；数组形式的 422 `detail` 或纯文本 500 响应则回退为 `common:requestFailed`），网络层无响应时提示 `common:networkError`。因此本模块所有组件与页面的 HTTP `catch` 分支**均不再调用 `toast.error`**，只把 `err.response.data.detail`（非空字符串且非网络错误原文）或本地化 fallback 写入内联 `<Alert>`，绝不向用户展示原始 `Network Error` 字符串。纯前端校验或业务提示（未选班级、空导出、批量部分失败、导入部分失败）使用 `toast.warning` 或 `FormField` error。

## 7. 跨模块依赖

- HTTP 与认证：`@web/app/apiClient`（`apps/web/src/app/apiClient.ts`，底层为 `packages/shared/src/http.ts` 的 `createHttpClient`）；`@web/app/authStore`（`apps/web/src/app/authStore.ts` 的 zustand 状态与 `isAdmin` / `isClassTeacher` / `isTeacher` 布尔标记）。本模块组件不直接 import `axios`，也不裸写 `fetch` 或拼接 `/api`。
- 应用骨架：`apps/web/src/app/router.tsx`（`ROUTE_MODULE_PATHS` 映射 `/attendance`）、`apps/web/src/app/navigation.ts`（`PAGE_REGISTRY`、`PROTECTED_ROUTE_PATHS`、`ROUTE_TITLES`）、`apps/web/src/app/guards.ts`（`routeAccessDecision`）。这些文件归基础骨架所有，本任务不修改。
- UI 与图表：`@teacher-desk/ui`（`PageHeader`、`Card`、`Button`、`Input`、`Select`、`RadioGroup`、`FormField`、`Table/THead/TBody/TR/TH/TD`、`Badge`、`Alert`、`Empty`、`LoadingState`、`Pagination`、`Dialog`、`Tabs`、`EChart`、`toast`、`confirmDialog`、`alertDialog`）。`EChart` 内部负责 `echarts.init`、`ResizeObserver`、窗口 resize 和卸载 `dispose`。
- Excel 解析与导出：`xlsx`（本模块直接用于 CSV 文本 `type: 'string'` 解析及 `.xlsx` 测试构造）与 `@teacher-desk/shared` 的 `readExcelRows`、`downloadExcel`（`packages/shared/src/excel.ts`）。
- 国际化：`react-i18next` 的 `useTranslation('attendance')`，跨命名空间通用文案使用 `t('common:...')`（如 `common:cancel`、`common:confirm`、`common:reset`、`common:edit`、`common:delete`、`common:status`、`common:actions`、`common:deleteSuccess`、`common:retry`）。`packages/i18n` 通过 `import.meta.glob` 自动聚合 `locales/{zh-CN,en-US}/*.json`，新增 `attendance.json` 无需改动 `packages/i18n/src/index.ts` 或 `packages/i18n/src/i18n.ts`。两份语言文件各 153 个扁平 key，key 集合与 ICU `{param}` 变量签名完全一致，无未引用死 key。
- 后端与其他模块接口：依赖 classes 模块的 `GET /api/classes` 与 students 模块的 `GET /api/students` 作为下拉和名单来源（本模块不 import 其他 feature 目录的内部文件，只调用对应后端 HTTP 接口）；后端复用 `app/core/security.py`、`app/core/dependencies.py`、`app/core/database.py`。
- 被其他模块依赖：后端 `Attendance` 被 classes 模块删除班级时的级联清理逻辑引用（删除空班会清理其考勤记录）；仪表盘或统计模块若需考勤汇总，应调用后端统计接口而非引用本前端 feature 内部文件。

## 8. 测试与验收

- 测试文件与用例数（共 9 个测试文件、115 个用例）：
  - `apps/web/src/features/attendance/api.test.ts`（13 个）：全部 10 个 `api.ts` 函数的路径（不带 `/api`）、HTTP 方法、query/body 透传与错误原样抛出。
  - `apps/web/src/features/attendance/calendar.test.ts`（8 个）：闰年/非闰年/世纪年天数、`YYYY-MM` 起止日期与跨年平移、周一为起始的前置空格、日期键提取与伪日期拒绝、按日汇总与出勤率计算。
  - `apps/web/src/features/attendance/logic.test.ts`（12 个）：列表/日历/导出/统计查询参数构造与空值省略、表单校验各分支、创建 5 字段与更新 2 字段 payload、花名册行初始化与同生同日多条取首条及 `hasDuplicateDayRecords` 检测、不可变状态/统一备注更新、`isValidIsoDateOnly` 日历日校验、批量 payload 精确键集合。
  - `apps/web/src/features/attendance/excelSchema.test.ts`（12 个）：UTF-8 与真实 GBK 字节 CSV 解码且不乱码、`'001'` 前导零保留、`.csv` 走本地解析而 `.xlsx` 走共享 `readExcelRows`、Excel 序列日期换算、表头缺失、5 类跳过原因与行号、按姓名回填学号、`dedupeAttendanceImportRows` 后行覆盖前行去重与 `mergedCount`、导出列顺序/中文状态/文件名。
  - `apps/web/src/features/attendance/analysis.test.ts`（4 个）：按学生分桶（同名不合并）、异常学生排序与请假计入异常、按学生去重后的连续缺勤判定、空数据边界。
  - `apps/web/src/features/attendance/chartOptions.test.ts`（4 个）：饼图固定顺序与格式化、柱状图班级名回填与颜色阈值、趋势图排序与双 y 轴配置。
  - `apps/web/src/features/attendance/locales.test.ts`（5 个）：两份 JSON key 集合一致、ICU 参数签名一致、无未插值占位/英文无汉字残留、运行时 i18n 解析 `attendance` 与 `common` 跨命名空间文案，以及 5 个动态 `importSkip*` key 在双语包中显式存在的防误删断言。
  - `apps/web/src/features/attendance/AttendancePage.test.tsx`（28 个）：原有用例（日历闰平年天数与徽标、点日期选班逻辑、列表分页与筛选重置、空列表 `Empty`、新增/编辑入口、删除确认与删除失败真实拦截器单次 toast、列表 400 内联 `detail`、角色权限、UTF-8/GBK CSV 与真实 `.xlsx` 导入、部分失败行号映射后展示与单次警告刷新、导入 HTTP 403 单次 toast、导出参数与空导出警告、打开分析弹窗）以及 Review Fix Round 1 新增回归（I4 换班清 `student_id` 且 select DOM value 回退空、I3 状态筛选下 6 卡片仍按后端班级月统计且列表视图切班刷新卡片、I3 Analysis 独立 1000 条跨月数据集忽略状态筛选并识别跨年连续缺勤与切班刷新、I2 CSV `2026/12/3` 与 `2026-12-03` 合并为 1 条且有独立合并提示、M2 前端跳过第 2 行而后端报第 1 项时页面显示 Excel 第 3 行并单独列出回滚全局错误、M2 全行跳过不发 POST 且逐条显示原因、M3 第 2 页删最后一条后自动回第 1 页且分页器保留、M4 下一月后红 Alert 消失、M4 切班挂起期间旧班徽标消失、M4 列表失败 Card 内重试恢复）。
  - `apps/web/src/features/attendance/components/AttendanceDialogs.test.tsx`（29 个）：原有用例（FormDialog 校验/payload/禁用/失败内联；BatchDialog 初始化/默认状态/应用到全班/逐人调整/部分失败/HTTP 失败；DayDialog 默认与回填/无学生禁用/缺参提示/全部失败内联；AnalysisDialog 3 图表 init/setOption/dispose 生命周期、空数据 Empty、异常详情 `alertDialog`、班级/学生统计查询与 Empty/错误）以及新增回归（I1 deferred 挂起切班与切日期时旧表消失、提交禁用且 form submit 也不发 `/batch`，resolve 后按新班新日期提交；M5 手改未落库 `leave` 不被默认 radio 覆盖、「应用到全班」显式覆盖、统一备注进 payload；I5 deferred 慢补查 resolve 服务端 `present` 后本地 dirty 仍为 `late` 且保存发 `late`、非 dirty 行正常更新、父 `attendances` 引用变化不冲掉修改；I2 多条同日记录每生一行与重复提示；M1 部分成功显示计数摘要不弹成功 toast 不关窗、点取消关闭后 `onSaved` 恰好一次；M6 查 class1 后切 class2 旧卡片消失、以新 `defaultClassId` 重开不残留、学生下拉切换清旧结果）。图表测试使用 `vi.mock('echarts', () => import('/tests/frontend/echarts-mock'))` 并在每个用例后清理。
- 验收命令（在仓库根目录执行）：

```bash
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/attendance/api.test.ts apps/web/src/features/attendance/calendar.test.ts apps/web/src/features/attendance/logic.test.ts apps/web/src/features/attendance/excelSchema.test.ts apps/web/src/features/attendance/analysis.test.ts apps/web/src/features/attendance/chartOptions.test.ts apps/web/src/features/attendance/locales.test.ts apps/web/src/features/attendance/AttendancePage.test.tsx apps/web/src/features/attendance/components/AttendanceDialogs.test.tsx
node scripts/i18n_check.mjs --scope apps/web/src/features/attendance
npx tsc -p tsconfig.json --noEmit
```

- 初版 TDD 实测（2026-12-29 首轮实现时，历史记录）：
  - 初版 RED（实现为占位桩、语言文件为 `{}`）：`Test Files 9 failed (9)`、`Tests 91 failed | 2 passed (93)`，日志 `.cache/task11-red.txt`；初版 GREEN：`Test Files 9 passed (9)`、`Tests 93 passed (93)`，日志 `.cache/task11-green.txt`。
- Review Fix Round 1 实测（本轮审查修复 I1–I5、M1–M7，在仓库根目录单线程执行上述验收命令）：
  - TDD RED（先写 21 个新回归测试并把 1 个导入部分失败断言更新为物理行号语义，生产代码尚未改时执行上述 Vitest 命令）：退出码 1，`Test Files 4 failed | 5 passed (9)`、`Tests 22 failed | 93 passed (115)`（22 个失败恰为 21 个新行为测试 + 1 个更新后的行号断言；新加的 `importSkip*` 存在性守护测试在 RED 阶段即通过），日志保存在 `.cache/task11-fix1-red.txt`。
  - GREEN 首轮与最终 GREEN（同一 Vitest 命令）：实现完成后首轮运行为 113 passed / 2 failed，仅因 2 个新测试自身的 DOM 查询选择器歧义（`缺勤` 同时匹配状态下拉 option 与卡片标题、`关闭` 同时匹配右上角图标按钮与底部关闭按钮）；只调整这 2 处测试选择器（限定卡片标题 class 与取最后一个关闭按钮）、未放宽任何业务断言后重跑，最终 GREEN 退出码 0，`Test Files 9 passed (9)`、`Tests 115 passed (115)`，`act(...)` 警告 0 条，未生成根目录 junit-frontend.xml，日志保存在 `.cache/task11-fix1-green.txt`。
  - i18n 静态检查：`node scripts/i18n_check.mjs --scope apps/web/src/features/attendance` 输出 `[i18n:check] Checked 12 source files: OK (0 violations)`，退出码 0（日志 `.cache/task11-fix1-i18n.txt`）。
  - TypeScript：`npx tsc -p tsconfig.json --noEmit` 退出码 0，全仓库 0 错误（本模块 0 错误，日志 `.cache/task11-fix1-tsc.txt` 为空文件）。只读脚本核对两份 `attendance.json` 各 153 个 key、集合与 ICU 签名一致、非测试源码无未引用死 key、5 个动态 `importSkip*` key 均存在。
  - 文档自检：以只读 node 脚本 `.cache/task11-fix1-check-readme.mjs` 检查本篇 README 的 10 个二级标题字面与顺序、禁用字面量（旧组件文件扩展名、旧组件库名称、旧样式前缀）为 0、全部 Markdown 相对链接与反引号内仓库路径真实存在（含 `.cache` 内已落盘日志），结果写入 `.cache/task11-fix1-readme-check.txt`，退出码 0（未运行仓库尚未创建的 check_doc_links 脚本）。
- 手工冒烟建议（后端日期解析、同日区间查重与批量 upsert 修复后验证）：
  1. 班主任或管理员账号登录进入 `/attendance`，确认日历月格天数正确、未选班时 6 个统计卡片为 0；选择班级后 6 卡片显示该班当月后端统计，切换状态筛选（如「缺勤」）时日历徽标收窄但 6 卡片保持不变；切到列表视图改选另一班级，确认 6 卡片同步变为新班月度统计。
  2. 选择班级后点击某一天打开当日考勤弹窗（存在 `09:30` 历史记录也能正常显示），在慢网或请求未返回时先改某学生状态，确认补查返回后手改不被冲掉；保存后确认提示成功且日历徽标刷新。若部分成功，确认显示成功/失败条数标题且不自动关窗，关闭弹窗后父列表/日历自动刷新一次。
  3. 打开「批量设置」，手动把无记录学生改为「请假」后切换默认状态 radio 确认不被覆盖，用「应用默认状态到全班」显式覆盖，输入「统一备注」点「应用到全班备注」后提交，确认汇总与列表刷新；切换班级或日期后加载未完成时确认提交按钮禁用且不显示旧班表格。
  4. 准备含学号 `001` 的 UTF-8 与 GBK CSV 文件分别导入（确认前导零保留、无乱码）；若准备 `.xlsx` 验证前导零，学号单元格本身必须是**文本格式** `'001'`（注意：数值单元格即使把显示格式设为 `000`，经共享 `readExcelRows` 也会读出数字 `1` 而丢失前导零，不要用数值格式冒充文本学号）。另测含两行同学号不同日期写法（`2026/12/3` 与 `2026-12-03`）的 CSV 确认只提交 1 条并出现合并提示；部分行被前端跳过、部分行后端报错时确认后端错误显示在真实 Excel 物理行号上。执行导出确认文件名与 5 列表头，并注意导出文件不能直接回导（缺 `学号` 列且状态列名为 `考勤状态`）。
  5. 打开「考勤分析」切换 6 个页签，确认顶部统计范围说明可见、饼图/柱状图/趋势图渲染与缩放正常、跨月连续缺勤可识别；在「班级统计」「学生统计」页签查询后切换下拉或改日期确认旧结果立即清空、查询后结果上方标注对象与日期范围。

## 9. 常见修改指南

- 新增或调整界面文案：只修改 `packages/i18n/src/locales/zh-CN/attendance.json` 与 `packages/i18n/src/locales/en-US/attendance.json`，保持扁平 key、两文件 key 集合一致、ICU `{变量}` 签名一致，并清理不再被源码引用的死 key（但保留 5 个动态 `importSkip*` key 及其显式测试断言）；Excel 表头、导出列名、导入状态映射属于文件交换协议，改 `apps/web/src/features/attendance/excelSchema.ts` 的常量而非语言 JSON。不要在 JSX 或 toast 参数中硬编码中文，也不要用 `t(...) +` 拼接句子。
- 调整查询或筛选字段：同步修改 `types.ts` 的 `AttendanceFilters`/`AttendanceListParams`、`logic.ts` 的 `buildListQueryParams` 与 `buildCalendarQueryParams`、`AttendancePage.tsx` 的筛选控件与 memo 参数/请求 effect 依赖，以及 `logic.test.ts` 和 `AttendancePage.test.tsx` 中的精确参数断言；改班级筛选时保持同步清空或校验 `student_id` 的规则。
- 调整表单字段或校验：修改 `AttendanceFormDialog.tsx` 的 `FormField`/`Input`/`Select`/`RadioGroup` 布局与 `logic.ts` 的 `validateAttendanceForm`、`buildCreateAttendancePayload`、`buildUpdateAttendancePayload`。若后端放开编辑接口字段限制，需同步修改 `AttendanceUpdatePayload` 类型与 `AttendanceDialogs.test.tsx` 中「编辑仅发 status/remark」的断言。
- 调整批量或当日保存逻辑：当前二者统一走 `createAttendancesBatch`（`/api/attendance/batch`）传 `{ attendances: [...] }`，由后端按 `(student_id, 当天半开区间)` upsert。调整 BatchDialog 加载/提交流程时勿破坏 `loadedKey` 与 `loadingRows` 守卫；调整 DayDialog 合并逻辑时勿让 effect 重新依赖 `attendances`/`students` 引用而绕过 `dirtyIdsRef` 保护。若要切回全班统一设置 `/attendance/class-batch`，可改用 `api.ts` 已有的 `createClassAttendanceBatch` 和 `logic.ts` 的 `buildClassBatchPayload`，但会丢失逐人差异化调整能力，需同步更新 `AttendanceDialogs.test.tsx` 的 payload 断言。
- 调整导入模板、去重或跳过规则：改 `excelSchema.ts` 中的 `ATTENDANCE_IMPORT_HEADERS`、`ATTENDANCE_IMPORT_REQUIRED_HEADERS`、`mapImportStatus`、`normalizeImportDate`、`mapAttendanceImportRows` 或 `dedupeAttendanceImportRows`（保持 `excelSchema.ts` 文件名不变以符合 i18n 静态检查豁免约定），并在 `excelSchema.test.ts` 与 `AttendancePage.test.tsx` 补充真实字节与端到端导入测试；注意后端 `errors` 的 `第N行` 下标基于**实际提交的 `submittedRows`**，若改变提交数组构造需同步检查 `AttendancePage.tsx` 的 `importBackendRowError` 映射逻辑。
- 调整统计卡片或图表口径：6 张月度统计卡改 `AttendancePage.tsx` 中的 `getClassAttendanceStats` 月度统计 effect（后端统计字段口径见 `app/modules/attendance/router.py`）；Analysis 前 4 页签数据范围改 `AttendancePage.tsx` 的 `analysisParams`（保持不受状态/学生筛选与单月截断）与 `AttendanceAnalysisDialog.tsx` 的 `analysisDatasetScope` 说明；本地分析指标改 `analysis.ts`，图表样式改 `chartOptions.ts`（只 `import type` echarts 类型），同步更新 `analysis.test.ts` / `chartOptions.test.ts` 与页面集成测试。组件中继续使用共享 `EChart` 并用 `useMemo` 缓存 option 引用，不要直接调用 `echarts.init`。
- 新增后端调用：在 `api.ts` 增加导出函数并通过 `apiClient` 发起请求（路径不带 `/api`），组件只 import `../api` 或 `./api`，并在 `api.test.ts` 添加参数与路径用例。
- 修改页面视觉：遵循 `docs/architecture/ui-design-system.md`，使用语义色 token（`bg-card`、`text-foreground`、`text-muted-foreground`、`border-border`、`text-primary` 等）与既定的状态色值，不引入渐变色块。

## 10. 已知边界

以下边界均已按当前代码与后端契约核实并分类：**第 1、2 项**为原后端日期解析/入库缺陷（已由 controller 修复，本条记录修复后口径）；**第 3、6 项**为后端鉴权与批量响应协议边界；**第 4、5、7、8 项**为前端数据范围、导入导出协议或共享解析器边界（不应笼统归为后端缺陷）。后端相关回归用例位于 `tests/test_attendance_dates.py`。

1. **日期区间查询兼容纯日期与 ISO 日期时间（原 422 缺陷已修复，后端查询口径）**：`app/modules/attendance/router.py` 的 `get_attendances`、`get_class_attendance_stats`、`get_student_attendance_stats` 的 `start_date`/`end_date` 已为 `Optional[str]` 并统一经 `_parse_naive_datetime` / `_date_range_filters` 解析：纯日期 `start_date` 取当天 `00:00:00`、`end_date` 取当天 `time.max`（包含截止日非零时刻记录），ISO 字符串（含 `Z`）解析后去掉 tzinfo 比较；非法字符串显式返回 HTTP 422 字符串 `detail`。
   - 前端口径：前端发送 `YYYY-MM-DD` 本地日期键，日历月初至月末查询、列表区间筛选、当日补查、6 卡片月度统计与统计区间查询均直接返回 200。`AttendanceDayDialog` 保留补查失败时保留本地行的防御分支以应对网络异常。
   - 回归测试：`tests/test_attendance_dates.py` 覆盖纯日期区间包含截止日 09:30 记录、班级/学生统计纯日期参数、旧版带 `Z` ISO 区间、非法字符串 422。
2. **单条新增按日历日区间查重与日期解析入库（原字符串入 DateTime 列 500 缺陷已修复，后端写入契约）**：`create_attendance` 先用 `_parse_naive_datetime` 把 `AttendanceCreate.date`（`str`）解析为无时区 `datetime`，再按当天日历日半开区间 `[当天 00:00:00, 次日 00:00:00)` 查 `(student_id, date range)` 重复并赋给 ORM `Attendance.date`，状态枚举取 `.value`。
   - 当前行为：传 `YYYY-MM-DD` 或合法 ISO 字符串均可正常解析；同日已有任何时刻（含 `09:30:00`）的考勤记录时返回 400 `该日期已有考勤记录`（不再因旧记录是 `09:30` 而插入午夜 `00:00:00` 第二条）；学生不属于该班返回 400、越权班级返回 403、日期非法返回 422。前端新增成功后 `toast.success`、关闭弹窗并递增 `refreshKey` 刷新视图与月度卡片。
3. **权限模型前后端粒度差异（后端鉴权边界）**：前端 `canManage` 为管理员/班主任/任课教师即显示管理按钮；后端只按 `get_accessible_class_ids` 判定（管理员全部班级，非管理员仅 `user.class_id` 绑定的一个班级，未绑定班级则集合为空）。未绑定 `class_id` 的非管理员教职工账号虽然看到管理按钮，但在正常 UI 下 `/classes` 返回 200 空数组导致班级下拉无班可选、无显式 `class_id` 的列表查询返回空集（点日历格仅提示先选班级）；只有显式传入越权 `class_id` 查询或向越权班级写入时才收到 403。同时后端写接口不限制具体教职工角色名，非教职工角色若后端绑定了 `class_id`，直接调后端写接口仍会被放行（纯后端鉴权粒度现状）。此外前端 `authStore` 角色 flag 用严格小写比较而后端权限函数做 `.strip().lower()`，属共享 store 与后端的大小写容错差异，不在本模块单改。
4. **单次拉取条数上限与导出范围（前端数据范围边界，受后端分页上限约束）**：学生下拉固定一次拉 `page_size: 1000`（受 `/api/students` 的 `le=1000` 限制），全校学生超过 1000 人时超出部分不进入下拉与姓名/学号映射（按姓名回填学号、重名判断与 Day/Batch 花名册覆盖受前 1000 名学生限制，但导入显式提供 `student_no` 时后端仍按学号处理）；日历全月数据一次拉 `page_size: 10000`（后端 `le=10000` 上限）；导出固定只拉 `{ page_size: 1000, class_id? }`（与旧版一致），超过 1000 条的历史数据不进入导出文件，且导出不受页面日期/学生/状态筛选约束（只跟随当前选中的 `class_id`）。
5. **统计与分析的数据范围口径（前端数据范围与口径边界，非旧缓存混用）**：页面 6 个统计卡片已改为后端月度班级统计（按所选班级与月份汇总，不受状态/学生筛选缩窄，未选班清零）；因此若产品需要“跨全部班级混合出勤率”或“仅当前筛选子集的出勤率”需另行定义口径并改卡片文案，当前刻意遵循旧版“所选班级月度统计、未选班清零”。`AttendanceAnalysisDialog` 前 4 个页签固定使用当前班级筛选下最近最多 1000 条跨日期记录（不受状态/学生筛选、月份或列表翻页截断，能跨月算连续缺勤，但更早的超过 1000 条部分不在本地分析数据集内，弹窗顶部已明确标注范围）；若需全量无上限分析应改用后端统计/分析接口或循环分页扩展。日格徽标仍是当月日历查询结果的本地按条数汇总。
6. **`/api/attendance/batch` 响应与事务语义边界（后端批量协议现状，前端已适配）**：`/batch` 按 `(student_id, 当天半开区间)` upsert 并在请求内用内存映射去重（同生同日多行最后一次修改生效且 `success` 只计 1 次），但 `errors` 仍是**字符串数组**而非结构化 `{ row_index, message }` 对象——后端字符串 `第{i+1}行` 中的 `i` 是提交 JSON 数组下标，因此前端依赖 `/^第(\d+)行[:：]\s*(.*)$/` 解析映射回 `submittedRows[N - 1]`，若后端未来改错误文案前缀需同步前端正则（长期建议后端提供结构化 `row_index`/`student_no`/`message` 字段）。另外：部分行失败或全部行失败甚至整事务 rollback 时 HTTP 状态仍为 200（rollback 返回 `{ success: 0, failed: <提交行数>, errors: [..., '数据库错误，本次批量设置已回滚，未写入任何记录'] }`，不含 SQL 原文；解析后无有效行但有解析错误时 `errors` 保留具体解析错误并在末尾附 `'没有有效的考勤数据'`）。前端已按 `success`/`failed`/`errors` 分支处理，全局错误单独原文列出，DayDialog 部分成功在关闭时触发一次父刷新。
7. **导出文件不可直接回导与导入模板中文协议（前端导入导出协议边界，继承旧版固有差异）**：导出列固定为 `['学生姓名', '班级', '日期', '考勤状态', '备注']`（无 `学号` 列，状态列名为 `考勤状态`），而导入必需表头为 `学号`、`日期`，状态列名为 `状态`（可选 `姓名`、`备注`）。因此**导出的 `.xlsx` 不能直接作为导入模板回导**：直接回导会因缺 `学号` 必需表头触发 `importMissingHeaders` 整体拒绝。这是旧版导出与导入协议本就不同的固有差异，新实现为保持与旧教务 Excel 模板兼容而忠实保留，并非本轮新引入的错配。若产品希望“导出后改完直接导入”，需另开需求调整导出列或让导入兼容 `学生姓名`/`考勤状态` 并定义无学号匹配策略。Excel 表头、工作表名、导出文件名与状态中文协议值固定为中文不随界面语言切换（界面按钮、标题、提示均随 `zh-CN`/`en-US` 切换）。
8. **`.xlsx` 数值学号前导零与共享解析器行为（共享解析器边界）**：共享 `readExcelRows`（`packages/shared/src/excel.ts`）用 `sheet_to_json({ defval: '' })`（默认 `raw: true`）读取单元格原始值。只有学号单元格本身是**文本类型** `'001'` 时才能保留 `'001'`；若单元格是数值 `1` 仅设置显示格式 `000`，读出的是数字 `1`，前端 `cellText` 转为 `'1'`，前导零丢失（与旧版解析方式一致）。CSV 导入因本模块本地解析显式使用 `raw: true` 字符串模式可保留 `'001'`。本任务边界禁止修改共享包，因此如实披露而不在前端猜测补零（不同学校学号位数规则不同，盲目左补零可能误改真实学号）。
