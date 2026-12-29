# 操作日志模块（logs）

## 1. 职责与边界

`logs` 领域负责操作日志审计查看页（`/logs`）：面向管理员展示系统审计统计（今日日志数、总日志数）、多维筛选（操作类型、操作对象类型、起止日期）、分页查询日志明细表格，并在请求失败时给出内联错误提示。

核心职责：

- 提供两张统计卡：`今日日志`（`stats.today`）与 `总日志数`（`stats.total`），与旧版页面统计卡数量和内容保持一致，不擅自扩充统计图或第三张卡。
- 提供操作类型下拉、操作对象类型下拉、开始/结束日期选择、查询与重置按钮；筛选或分页变化自动请求服务端。
- 以 8 列表格展示日志 ID、操作时间、操作人、操作类型、操作对象、操作详情、结果与 IP 地址，并提供分页与每页条数切换（`[10, 20, 50, 100]`）。

职责边界：

- 本模块是**只读审计展示端**，不提供日志的修改、删除、清空或导出按钮（后端本模块也只暴露 GET 接口）。写入日志由后端各业务模块调用 `LogService` 完成。
- 所有日志查询 HTTP 请求集中在 `apps/web/src/features/logs/api.ts`，统一使用 `@web/app/apiClient`；不使用组件内独立 axios 实例（避免脱离全局 Bearer/401/错误处理链路）。
- 审计日志正文（`details`、`target_name` 等）是后端写入数据库的中文业务记录，属于服务端数据而非前端静态 UI 文案；前端不对数据库正文做硬编码中文模板，只对筛选值与已知枚举标签做 i18n 映射。
- 页面访问权限配置管理属于 [页面访问管理模块文档](../page_access/README.md)；用户角色与账号管理属于 [用户管理模块文档](../users/README.md)。

## 2. 入口与角色

| 入口 | 文件与导出 | 允许角色 | 权限口径 |
|---|---|---|---|
| `/logs` | `apps/web/src/features/logs/LogsPage.tsx`，`export default function LogsPage()` | 仅管理员 `admin` | `/logs` 在 `ADMIN_REQUIRED_PATHS` 中，`routeAccessDecision` 对非 admin 重定向到 `/dashboard`。后端 `/api/logs` 下全部三个端点都通过 `require_admin` 依赖校验 `is_admin(current_user)`，非 admin 一律返回 `403`（`只有管理员可以查看操作日志`），因为日志含 IP、User-Agent 等敏感信息 |

补充说明：

- 本页面组件内不再区分角色渲染不同按钮（页面本身只有 admin 可进入）；若直接非 admin 挂载，接口返回 `403` 时页面走统一加载失败分支：全局拦截器 toast 一次 `detail`，列表区域上方显示内联 `<Alert variant="error" title={t('loadLogsFailed')}>`，统计卡保持 0。
- 审计记录中的“操作人”（`username`）与当前查看者角色无关：登录失败日志 `user_id` 为 `null` 但保留尝试输入的 `username`；系统/匿名写入导致 `username` 为空时显示 `t('systemUser')`（中文“系统”）。

## 3. 代码地图

前端（全部位于 `apps/web/src/features/logs/`）：

| 文件 | 作用 |
|---|---|
| `apps/web/src/features/logs/LogsPage.tsx` | 页面组件（默认导出 `LogsPage`）：2 张 `Statistic` 统计卡、筛选栏（2 个 `Select`、2 个 `type="date"` 的 `Input`、查询/重置 `Button`）、8 列日志 `Table`、空态 `Empty`、加载 `LoadingState`、失败 `Alert`、`Pagination` 分页；`useEffect` 拉取列表与统计 |
| `apps/web/src/features/logs/api.ts` | HTTP 与参数构造：`buildLogQueryParams(filters, page, pageSize)`（纯函数，仅拼非空筛选项）、`listLogs(params)`（GET `/logs`）、`getLogStats()`（GET `/logs/stats/summary`）、`readLogErrorDetail(error)` |
| `apps/web/src/features/logs/format.ts` | 本地时间格式化纯函数 `formatLogTime(value, locale)`：用 `Intl.DateTimeFormat` 输出含秒（`second: '2-digit'`）的日期时间；空串或非法日期返回 `''` |
| `apps/web/src/features/logs/labels.ts` | 协议值与 i18n 映射常量及纯函数：`ACTION_OPTIONS`（5 项）、`TARGET_TYPE_OPTIONS`（6 项）、`actionLabelKey(action)`、`targetTypeLabelKey(targetType)`、`actionBadgeVariant(action)` |
| `apps/web/src/features/logs/types.ts` | TypeScript 类型：`OperationLog`、`OperationLogListResponse`、`LogStatsResponse`、`LogFilters`、`LogQueryParams` |
| `apps/web/src/features/logs/LogsPage.test.tsx` | 页面组件测试（统计卡、列表渲染与空值回退、筛选参数与中文协议值、日期参数、重置、分页与 pageSize 切换、400/403 失败内联 Alert 且不额外弹 toast、非 success 结果显示失败） |
| `apps/web/src/features/logs/api.test.ts` | `api.ts` 参数过滤逻辑与 `listLogs`/`getLogStats` 请求参数、URL 单测 |

语言资源：

- `packages/i18n/src/locales/zh-CN/logs.json`（29 个 key）
- `packages/i18n/src/locales/en-US/logs.json`（29 个 key）

后端与后端服务文件（只读参考，未修改）：

| 路径 | 作用 |
|---|---|
| `app/modules/logs/router.py` | `APIRouter(prefix="/api/logs", tags=["操作日志"])`：`require_admin` 依赖、`_parse_range`/`_apply_range` 日期解析、`get_logs`、`get_log`、`get_log_stats` |
| `app/modules/logs/schemas.py` | `OperationLogResponse`（12 个字段）与 `OperationLogListResponse`（`total` + `data`） |
| `app/modules/logs/models.py` | `OperationLog` ORM 模型（表 `operation_logs`） |
| `app/modules/logs/service.py` | `LogService`：`log`、`log_login`、`log_create`、`log_update`、`log_delete`、`log_export`，统一生成中文审计 `action`/`target_type`/`details` 与 `result`（`success`/`failed`） |
| `app/core/security.py` / `app/core/permissions.py` | `get_current_active_user` 与 `is_admin` 权限判定基础函数 |

应用壳层与共享包（只读依赖）：

- `apps/web/src/app/apiClient.ts`（`apiClient`：`baseURL='/api'`、10s 超时、Bearer 注入、401 处理、`onError` 全局 toast）。
- `apps/web/src/app/navigation.ts`（`ADMIN_REQUIRED_PATHS` 含 `/logs`）、`apps/web/src/app/guards.ts` 与 `apps/web/src/app/router.tsx`（懒加载映射 `'/logs': '../features/logs/LogsPage.tsx'`）。
- `packages/i18n`（`useFormatters()` 提供当前 `locale` 与 `formatNumber` 等；时间列由本模块 `format.ts` 的 `formatLogTime` 格式化以保留秒）与 `packages/ui/src/components/`（`Card`、`Statistic`、`Select`、`Input`、`FormField`、`Label`、`Button`、`Table`、`Badge`、`Empty`、`LoadingState`、`Alert`、`Pagination`）。

## 4. API 表

以下路径已逐一核对 `app/modules/logs/router.py` 装饰器与 `APIRouter(prefix="/api/logs")`，包含 `/api` 前缀。前端 `logs/api.ts` 传给 `apiClient` 的路径为 `/logs` 与 `/logs/stats/summary`。

| 方法 | 完整路径 | 权限要求 | Query 参数 | 成功响应（HTTP 200） | 主要错误码与 detail | 前端调用情况 |
|---|---|---|---|---|---|---|
| GET | `/api/logs` | 仅管理员（`require_admin`，非 admin `403`） | `user_id?: int`（默认 `None`）；`action?: string`；`target_type?: string`；`start_date?: string`（`YYYY-MM-DD`）；`end_date?: string`（`YYYY-MM-DD`）；`page: int`（默认 `1`，`ge=1`）；`page_size: int`（默认 `20`，`ge=1, le=100`） | `OperationLogListResponse`：`{ total: number, data: OperationLogResponse[] }`（`total` 为满足筛选的总条数，`data` 按 `created_at DESC` 排序后的当前页切片） | `403` `只有管理员可以查看操作日志`；`422`（`page < 1`、`page_size < 1` 或 `> 100`、`user_id` 非整数等 FastAPI 参数校验失败）；`401` 未登录 | `logs/api.ts` `listLogs(params)`：页面传 `{ page, page_size, ...(非空 action/target_type/start_date/end_date) }`；**不传 `user_id`**（与旧版一致，页面无按用户 ID 筛选输入框） |
| GET | `/api/logs/stats/summary` | 仅管理员（`require_admin`，非 admin `403`） | `start_date?: string`、`end_date?: string`（均默认 `None`） | `{ total: number, today: number, action_stats: Array<{ action: string, count: number }>, target_stats: Array<{ type: string, count: number }> }` | `403` `只有管理员可以查看操作日志`；`401` 未登录 | `logs/api.ts` `getLogStats()`：页面仅挂载时不带参数调用一次，只消费 `today` 与 `total`（`action_stats`、`target_stats` 保留在类型中供扩展，当前界面不渲染） |
| GET | `/api/logs/{log_id}` | 仅管理员（`require_admin`，非 admin `403`） | 路径参数 `log_id: int` | `OperationLogResponse`（单条日志对象） | `404` `日志不存在`；`403` `只有管理员可以查看操作日志` | 本模块前端未调用（列表已展示全部主要字段，`api.ts` 未封装该详情接口；在此列出以保证 router 端点覆盖完整） |

路由匹配与参数细节核对：

- 后端文件中 `@router.get("/{log_id}")` 写在 `@router.get("/stats/summary")` 之前，但 `/{log_id}` 只匹配**一个**路径段，而 `/stats/summary` 是 `stats/summary` **两个**路径段，路径段数不同不会互相抢占；`/api/logs/stats/summary` 正常命中统计接口（前端测试与实际 URL 均为 `/logs/stats/summary`）。
- 日期解析口径（`app/modules/logs/router.py` `_parse_range`）：
  - 用 `datetime.strptime(value, "%Y-%m-%d")` 解析；若格式非法抛出 `ValueError`，后端**静默忽略该日期条件**（按未传处理），不会返回 400/422。
  - `start_date` 作为下界：`OperationLog.created_at >= start_dt`（当天 `00:00:00` 起，含边界）。
  - `end_date` 先 `replace(hour=23, minute=59, second=59)` 再作为上界：`OperationLog.created_at <= end_dt`（覆盖结束日当天到 `23:59:59`）。
  - 两者同时传入时同时生效（闭区间 `[start_date 00:00:00, end_date 23:59:59]`）；若 `start_date > end_date`，区间无交集返回 `total=0, data=[]`，后端不报错。

## 5. 数据模型与口径

### 5.1 数据表 `operation_logs` 与响应字段

表归属 `logs` 域（`app/modules/logs/models.py` `OperationLog`，`__tablename__ = "operation_logs"`）：

| 字段 | 类型 / 约束 | 含义与口径 |
|---|---|---|
| `id` | Integer，主键、索引 | 日志唯一 ID，表格首列直接显示 |
| `user_id` | Integer，外键 `users.id`，可空 | 操作者用户 ID；删除用户时后端把 `operation_logs.user_id` 批量置为 `NULL` 以保留日志（`username` 字符串仍保留快照）。登录失败时 `user_id` 也为 `None` |
| `username` | String，可空 | 操作人账号名快照（不随用户后续改名而回溯变更）；为空时前端显示“系统” |
| `action` | String，非空 | 操作类型协议值，由 `LogService` 写入中文枚举：`'登录'`、`'创建'`、`'修改'`、`'删除'`、`'导出'`（基础 `log()` 方法也允许其他调用方传任意字符串） |
| `target_type` | String，非空 | 操作对象类型协议值，中文写入，常见值：`'用户'`、`'学生'`、`'成绩'`、`'考勤'`、`'班级'`、`'认证'`；此外个人中心资料修改会写入 `'个人中心'`（不在下拉 6 项内） |
| `target_id` | Integer，可空 | 目标对象主键 ID（如用户 ID、学生 ID），前端表格当前不单独成列展示 |
| `target_name` | String，可空 | 目标对象可读名称快照（如 `'张三(zhangsan)'`），非空时在“操作详情”列第一行加粗显示 |
| `details` | String，可空 | 变更描述文本，如 `修改 用户：张三(zhangsan)，变更：角色: teacher -> admin` 或 `用户 admin 登录成功`，非空时在“操作详情”列第二行小字显示 |
| `ip_address` | String，可空 | 客户端 IP（登录日志由 `request.client.host` 记录，业务 `log_create/update/delete` 多数未传 IP 则为 `None`）；为空时显示 `'-'` |
| `user_agent` | String，可空 | 客户端 UA 字符串（`OperationLogResponse` 返回该字段，但前端表格不单独渲染 UA 列，与旧版一致） |
| `result` | String，默认 `'success'` | 结果标记：成功写入 `'success'`；登录失败由 `LogService.log_login` 写入 `'failed'`。前端判断口径为 `row.result === 'success'` 视为成功，其余任何值都视为失败 |
| `created_at` | DateTime(timezone=True)，服务端默认 `now()` | 日志产生时间；列表按 `desc(created_at)` 倒序排列 |

`OperationLogResponse` 字段（`app/modules/logs/schemas.py`）：`id, user_id, username, action, target_type, target_id, target_name, details, ip_address, user_agent, result, created_at`（12 个字段）；前端 `OperationLog` 接口与之对应（`user_agent` 标为可选兼容）。

### 5.2 中文协议值与 i18n 显示分离口径（重要）

- **协议/数据库值必须保持中文原值**：`labels.ts` 中 `ACTION_OPTIONS` 的 `value` 为 `'登录' | '创建' | '修改' | '删除' | '导出'`，`TARGET_TYPE_OPTIONS` 的 `value` 为 `'用户' | '学生' | '成绩' | '考勤' | '班级' | '认证'`。因为后端查询条件是 `OperationLog.action == action`、`OperationLog.target_type == target_type` 精确匹配数据库字符串，若把 `Select` 的 `value` 改成英文 `'login'`，切到英文界面后将永远查不到数据。
- **界面展示标签走 i18n**：每个 option 对象带 `labelKey`（如 `actionLogin`、`targetUser`），JSX 渲染 `{t(option.labelKey)}`，英文环境下显示 `'Login'`、`'User'` 等英文，但提交给后端的 query `action`/`target_type` 仍是中文 `'登录'`/`'用户'`。
- 表格单元格显示回退：`actionLabelKey(row.action)` / `targetTypeLabelKey(row.target_type)` 命中已知枚举时渲染翻译文本（`t(key)`），未命中（如后端写入 `'个人中心'` 或未知自定义 `target_type`）回退渲染原始 `row.action` / `row.target_type` 字符串（来自后端变量，非 JSX 硬编码文案，能通过 i18n AST 检查）。

### 5.3 统计口径（`GET /api/logs/stats/summary`）

- 前端 `getLogStats()` 不带日期参数调用，因此：
  - `total` 为全表日志总数（`db.query(OperationLog)` 未加日期过滤时的 count）；
  - `today` 为 `created_at >= datetime.now().replace(hour=0, minute=0, second=0)` 的条数（按**服务器本地时间**当天零点起算，不受 `start_date`/`end_date` 参数约束）；
  - `action_stats` / `target_stats` 是按 `action` / `target_type` 分组 count（同受可选日期范围约束），前端当前未展示。
- 统计只在页面挂载时获取一次；后续用户修改筛选、翻页或改每页条数时**不会重新拉取统计卡**，这与旧版 `onMounted` 只调一次 `fetchStats` 的行为一致。

### 5.4 徽章颜色映射

- 操作类型 `actionBadgeVariant(action)`：
  - `'登录'` → `success`
  - `'创建'` → `default`
  - `'修改'` → `warning`
  - `'删除'` → `destructive`
  - `'导出'` → `outline`
  - 其他值 → `secondary`
- 操作对象 `Badge`：统一 `variant="outline"`。
- 操作人 `Badge`：`variant="secondary"`。
- 结果 `Badge`：`row.result === 'success'` → `variant="success"` + `t('common:success')`（成功）；否则 `variant="destructive"` + `t('failedResult')`（失败）。

## 6. 前端交互/状态流

### 6.1 状态结构与数据加载

- 状态（全部 `useState`）：
  - `logs: OperationLog[]`（初始 `[]`）、`loading: boolean`（初始 `false`）、`total: number`（初始 `0`）；
  - `stats: { today: number; total: number }`（初始 `{ today: 0, total: 0 }`）；
  - `filters: LogFilters`（初始 `{ action: '', target_type: '', start_date: '', end_date: '' }`）；
  - `page: number`（初始 `1`，1-based）、`pageSize: number`（初始 `20`）；
  - `loadFailed: boolean`、`errorDetail: string | null`（初始 `false`、`null`）。
- 统计副作用：独立的 `useEffect(..., [])` 挂载时调用一次 `getLogStats()`；成功且 `res` 存在时取 `typeof res.today === 'number' ? res.today : 0` 和 `res.total` 更新 `stats`；失败保留 `{0, 0}`（全局拦截器 toast 一次），`active` 标志防止卸载后 setState。
- 列表副作用：`useEffect` 依赖数组为 `[filters, page, pageSize]`，任一变化即执行：
  1. `setLoading(true)`、清除 `loadFailed` 与 `errorDetail`；
  2. `listLogs(buildLogQueryParams(filters, page, pageSize))`；`buildLogQueryParams` 生成 `{ page, page_size }` 并仅把非空字符串的 `action`、`target_type`、`start_date`、`end_date` 加入 query 参数对象（空筛选绝不会以 `action=''` 形式发给后端）；
  3. 成功（且未被清理标记 `cancelled`）：`setLogs(res && Array.isArray(res.data) ? res.data : [])`、`setTotal(typeof res.total === 'number' ? res.total : 0)`；
  4. 失败：`setLogs([])`、`setTotal(0)`、`setLoadFailed(true)`、`setErrorDetail(readLogErrorDetail(err))`，页面显示 `<Alert variant="error" title={t('loadLogsFailed')}>{errorDetail}</Alert>`；
  5. `finally`（未取消时）`setLoading(false)`；effect cleanup 设置 `cancelled = true`，快速连续切换筛选/翻页时过期响应不会覆盖最新请求结果（避免竞态错乱）。

### 6.2 筛选、日期与重置交互

- 操作类型 `Select`：`placeholder={t('common:all')}`（共享 `Select` 自动插入 `<option value="">全部</option>`），选项来自 `ACTION_OPTIONS`。`onChange` 中 `setPage(1)` + `setFilters((prev) => ({ ...prev, action: value }))`——选“全部”即把 `action` 设为 `''`（等价于旧版 `clearable` 清空），因 `filters` 产生新对象引用自动触发 `useEffect` 重新请求第 1 页。
- 操作对象 `Select`：同理绑定 `filters.target_type`，选项来自 `TARGET_TYPE_OPTIONS`。
- 日期范围：外层 `<Label>{t('dateRange')}</Label>` 标示区域，内部左 `FormField label={t('startDate')}` 包 `<Input type="date" value={filters.start_date}>`，中间分隔文案 `{t('dateRangeTo')}`（“至”），右 `FormField label={t('endDate')}` 包 `<Input type="date" value={filters.end_date}>`。浏览器原生日期控件输出 `YYYY-MM-DD` 字符串；`handleDateChange(field, value)` 同时 `setPage(1)` 并更新对应字段（清空某一侧日期只把该侧设为 `''`，发送请求时不带该 query 参数），立即触发查询。
- 查询按钮（`handleFilter`）：`setPage(1)` 并 `setFilters((prev) => ({ ...prev }))`（浅拷贝生成新引用），即使筛选值与页码完全没变也能强制重新请求一次列表（相当于手动刷新当前筛选）。
- 重置按钮（`resetFilter`）：`setFilters({ action: '', target_type: '', start_date: '', end_date: '' })` + `setPage(1)`；新对象字面量保证引用变化，立即触发一次不带筛选条件的第 1 页请求。

### 6.3 分页与表格渲染

- `Pagination` props：`page={page}`、`pageSize={pageSize}`、`total={total}`、`onPageChange={handlePageChange}`、`onPageSizeChange={handleSizeChange}`、`pageSizeOptions={[10, 20, 50, 100]}`。
  - 翻页 `handlePageChange(nextPage)`：仅 `setPage(nextPage)`，保留当前筛选条件请求对应页。
  - 改每页条数 `handleSizeChange(size)`：`setPageSize(size)` 并 `setPage(1)`，回到第一页重新查询。
- 表格固定 8 列：`ID`、`logTime`（`formatLogTime(row.created_at, locale) || '-'`）、`operator`、`actionType`、`targetType`、`operationDetail`、`resultColumn`、`ipAddress`。
  - 时间格式由本模块 `format.ts` 的 `formatLogTime(row.created_at, locale)` 生成：内部使用 `new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })`（不带固定 `timeZone`，按运行时本地时区解析与格式化），跟随当前 locale 且**包含秒**（修正首轮使用共享 `formatDateTime` 只到分钟、丢失秒数的偏差）；空串或非法日期（`Number.isNaN(date.getTime())`）返回 `''`，单元格兜底显示 `'-'`。
  - 操作详情单元格：`row.target_name` 非空才渲染加粗 `<div>`，`row.details` 非空才渲染描述 `<div>`，两者皆空时单元格为空 div 块（不输出占位文本）。
  - 首次/无旧数据加载时显示 `LoadingState`；加载完成但 `logs.length === 0` 时渲染 `Empty`（`colSpan={8}`）；加载中若已有旧数据则保留旧表格直至新数据返回（`loading && logs.length === 0` 才切 LoadingState），减少翻页闪烁。
- 全程组件内**不调用 `toast.error`**：所有 HTTP 错误 toast 由 `apiClient` 的全局 `onError` 统一负责一次，页面只负责内联错误 `Alert` 与空态清理。

## 7. 跨模块依赖

- `@web/app/apiClient`：共享 `apiClient` 自动携带 Bearer token（`localStorage.getItem('token')`），因此本页不再像旧版那样自建 `axios.create` 手动写拦截器；非 2xx 时由全局 `onError` toast `detail`（如 `403` 的 `只有管理员可以查看操作日志`）一次，401 由 `handleUnauthorized` 清理会话并跳转 `/login`。
- `@teacher-desk/i18n`：`useTranslation('logs')` 读取本域 29 个 key；`useFormatters()` 提供当前 `locale`（传给本地 `formatLogTime` 格式化含秒时间列）与 `formatNumber`（统计卡千分位数字）。本模块不改动共享 `packages/i18n/src/format.ts`。日期范围显示分隔符、列头等均使用本域 key，公共词复用 `common`（`common:all`、`common:reset`、`common:success` 均已确认存在于 `common.json`）。
- `@teacher-desk/ui`：
  - `Statistic`（`title`、`value`、`prefix`）；`Select`（原生 `value`/`onChange` + `placeholder` 自动空选项）；`Input`（原生 `type="date"`）；`FormField`（label 关联注入 `id`）；`Pagination`（1-based `page` 等受控 props）；`Table` 系列、`Badge`、`Card`、`Empty`、`LoadingState`、`Alert`（`role` 默认 `'alert'`）。未修改共享包。
- `lucide-react`：`Calendar`、`FileText` 图标作为两张统计卡的 `prefix`（均 `aria-hidden="true"`）。旧版第二张卡用 `Document` 图标，此处使用语义等价的 `lucide-react` `FileText`。
- 后端数据写入方（本模块只读，不直接调用）：
  - `app/modules/logs/service.py` `LogService` 被 `auth`（登录成功/失败写 `action='登录'`、`target_type='认证'`、`result='success'|'failed'`；资料改密写 `target_type='个人中心'`）、`users`（创建/修改/删除/重置密码写 `target_type='用户'`）以及 `students`、`scores`、`attendance`、`classes` 等其他业务模块调用。各业务页行为变化会反映在本审计列表中（见 [用户管理模块文档](../users/README.md)、[认证与个人中心模块文档](../auth/README.md)）。

## 8. 测试与验收

测试文件与覆盖场景：

- `apps/web/src/features/logs/api.test.ts`（4 个用例）：① `listLogs` 把精确 params 传给 GET `/logs`（`{ params }`）并返回解包后的 `{ total, data }`；② `getLogStats` 调用 `/logs/stats/summary` 并返回统计对象；③ `buildLogQueryParams` 省略空筛选 key、保留 `page`/`page_size`（非空筛选原样保留）；④ 400 rejection 原样透传不吞错。
- `apps/web/src/features/logs/LogsPage.test.tsx`（8 个用例）：
  1. 挂载渲染恰好两张统计卡（`todayLogs`、`totalLogs`，数值 `5` 与 `120`）与日志行（含 `张三(zhangsan)`、空操作人显示 `systemUser`、IP `127.0.0.1`），且第一行（`created_at: '2026-03-01T09:30:45'`）所在 `<tr>` 文本包含 `09:30:45`（秒数完整），第二行（`result: 'failed'`、`ip_address: null`）用 `within(row)` 断言显示 `failedResult` 文案与 IP `'-'` 且行文本不含 `'null'`/`'undefined'`；请求 `/logs/stats/summary` 一次且初始 `/logs` 参数精确为 `{ page: 1, page_size: 20 }`；
  2. `formatLogTime` 纯函数单测：`'2026-03-01T09:30:45'` 在 `'zh-CN'` 下格式化结果包含 `'2026'` 与 `'09:30:45'`，`'not-a-date'` 与 `''` 均返回 `''`；
  3. 依次切换操作类型下拉为 `'登录'`、操作对象下拉为 `'认证'`、开始/结束日期为 `'2026-03-01'`/`'2026-03-31'` 并点击查询，最后一次 `/logs` 请求参数精确等于 `{ page: 1, page_size: 20, action: '登录', target_type: '认证', start_date: '2026-03-01', end_date: '2026-03-31' }`（中文协议值原样发送、页码重置为 1）；
  4. 单独设置日期 `'2026-04-10'` 至 `'2026-04-20'` 并查询时，`/logs` 参数只含 `page`、`page_size` 与这两个 `YYYY-MM-DD` 日期键，不夹带 `action`/`target_type`；
  5. 先选 `action: '删除'` 再点重置按钮，操作类型 `<select>` 的值恢复 `''` 且重新请求参数回到仅 `{ page: 1, page_size: 20 }`；
  6. 点击分页按钮 `'2'` 后请求 `{ page: 2, page_size: 20 }`；切换页大小下拉（label 为 `zhCommon.pageSize`）为 `50` 后请求 `{ page: 1, page_size: 50 }`；
  7. 列表接口返回 `{ total: 0, data: [] }` 时渲染空态文案（`common:empty`）；
  8. `/logs` 返回 400（`detail: 'invalid filter'`）时页面显示内联 `loadLogsFailed` 提示，且 `role="alert"` 元素中包含 detail 文本 `'invalid filter'`，同时 `toast.error` 未被页面额外调用。

验收命令（仓库根目录执行）：

```bash
# 1. 本任务四个 feature 的 Vitest（精确 flags）
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/auth apps/web/src/features/users apps/web/src/features/page_access apps/web/src/features/logs

# 2. logs 目录 i18n AST 检查
node scripts/i18n_check.mjs --scope apps/web/src/features/logs

# 3. locale parity（含 logs namespace 的 ICU/参数/en 无中文验证）
npx vitest run --no-file-parallelism --poolOptions.threads.maxThreads=1 apps/web/src/features/auth/locales.test.ts

# 4. 根 TypeScript 类型检查
npx tsc -p tsconfig.json --noEmit
```

实测结果：首轮交付时 `logs` 目录 2 个测试文件共 11 个用例全部通过、合并 4 个 feature 12 文件 67 用例全绿。审查后 Minor 清理轮复核实测：`logs` 目录 2 个测试文件共 **12** 个用例全部通过（`api.test.ts` 4 + `LogsPage.test.tsx` 8）；合并运行 4 个 feature 共 **12 文件 70 用例**全绿、`stderr` 为 0 字节（无 `act(...)` 警告）；`node scripts/i18n_check.mjs --scope apps/web/src/features/logs` 输出 `Checked 5 source files: OK (0 violations)`（新增 `format.ts` 后源文件数为 5）、exit 0；`logs.json` zh-CN 与 en-US 均为 29 个 key、集合一致，en-US 中文汉字为 0（`ACTION_OPTIONS`/`TARGET_TYPE_OPTIONS` 的中文 `value` 只存在于 TS 协议常量代码中，不写入 en-US JSON）。

## 9. 常见修改指南

- 后端新增一种操作类型或操作对象类型（例如新增 `action='归档'` 或 `target_type='通知'`）：
  1. 在 `labels.ts` 的 `ACTION_OPTIONS` 或 `TARGET_TYPE_OPTIONS` 追加 `{ value: '归档', labelKey: 'actionArchive' }`（`value` 必须与后端 `LogService` 写入的中文完全一致）；
  2. 在 `zh-CN/logs.json` 与 `en-US/logs.json` 同时添加 `actionArchive` 翻译；
  3. 若新类型需要在表格徽章上区分颜色，在 `actionBadgeVariant` 补 `case`；新类型也要在 `actionLabelKey`/`targetTypeLabelKey` 自动命中（二者基于 options 数组 `find` 派生，无需额外改函数体）；
  4. 在 `LogsPage.test.tsx` 增加筛选该值时 query 传中文原值、显示翻译 label 的断言。
- 调整统计卡内容或增加统计图：产品要求保持 2 张基础统计卡时只改样式；若新增 `action_stats`/`target_stats` 分布展示，后端 `GET /api/logs/stats/summary` 已经返回这两个数组且支持 `start_date`/`end_date` 参数（注意 `today` 始终是不受日期限制的今日数），可在 `api.ts` 扩展 `getLogStats(params?)` 并保持原有无参调用测试兼容。
- 增加“按用户筛选”（`user_id`）：后端 `GET /api/logs` 已支持 `user_id?: number` query；需在 `LogFilters` 和 `buildLogQueryParams` 加入 `user_id`（注意 `0` 是合法数值但后端 `if user_id:` 会忽略 `0`，正常用户 ID 均 `>=1`），在 `types.ts` 更新 `LogQueryParams` 并补测试。
- 增加详情弹窗调用 `GET /api/logs/{log_id}`：在 `api.ts` 增加 `getLog(id: number)`（写 `apiClient.get<OperationLog>(\`/logs/${id}\`)`）并在 `api.test.ts` 测 URL，再于 `LogsPage.tsx` 加行点击/查看按钮与 `Dialog`；注意 `OperationLog` 字段在列表响应中其实已经全部返回，仅在需要刷新单条最新状态时才必须调详情接口。
- 调整时间展示格式：不要写死 `toLocaleString('zh-CN')`，统一改本模块 `format.ts` 的 `formatLogTime(value, locale)`（当前用 `Intl.DateTimeFormat(locale, { ..., second: '2-digit' })` 保留秒数，非法日期返回 `''`），并同步更新 `LogsPage.test.tsx` 中的秒数断言；共享 `packages/i18n/src/format.ts` 的 `formatDateTime` 不输出秒，若需统一全站固定时区或调整全站精度，应由 `@teacher-desk/i18n` 包负责人统一调整，不在本模块私改共享包。

## 10. 已知边界

- 数据库审计正文为中文，不随界面语言切换翻译：`details`（如 `修改 用户：张三，变更：角色: teacher -> admin`）、`target_name` 由后端 `LogService` 在写入时拼接成中文存库，前端只负责展示，无法在英文界面把这些历史字符串自动翻成英文（这是审计日志不可篡改/快照语义的常见取舍）。此外 `target_type='个人中心'` 不在前端 6 项下拉筛选范围内，未筛选时能正常看到该行（label 原样回退显示），但无法用下拉单独过滤它（如需单独过滤可在 `TARGET_TYPE_OPTIONS` 增加 `{ value: '个人中心', ... }`）。
- 分页跳转输入框（jumper）缺失：旧版分页布局包含页码跳转输入框（`jumper`），共享 `@teacher-desk/ui` 的 `Pagination` 组件只提供总数、每页条数、上一页/页码/下一页等标准控件且没有 `jumper` 插槽或 prop；遵守不改共享包的约束，本页使用共享 `Pagination` 标准交互，未在 feature 内另造一套分页栏。
- 日期区间是双输入框而非单弹层日历范围组件，且单边清空粒度更细：旧版单个日期范围选择器清空时会同时清空 `start_date` 和 `end_date`；本实现使用两个 `<Input type="date">`，清空“开始日期”只清除 `start_date`（变成“从某天起”单边过滤），清空“结束日期”只清除 `end_date`（变成“截至某天”单边过滤）。后端对此口径完全兼容（各自非空才加过滤条件）。
- 非法日期格式被后端静默忽略：`type="date"` 正常交互只会产出 `YYYY-MM-DD` 或空串，但若有调用方手动构造非法 `start_date` 字符串，后端 `_parse_range` 会静默按“未传日期”返回全量（可能让用户误以为过滤生效），前端不对这种非法字符串做额外 400 提示。
- 统计卡不随筛选/翻页刷新且“今日”按服务器时区计算：`today` 由后端 `datetime.now()`（服务器本地时区）零点起算，若浏览器用户与服务器跨时区，“今日日志”可能与本地日历日略有差异；手动查询后想刷新统计总数需刷新页面（与旧版一致）。此外后端 `today` 与 `stats.total` 在筛选后不会变成“当前筛选结果数”（当前筛选总数显示在 `Pagination` 的 `total` 中）。
- 列表未展示 `target_id` 与 `user_agent`：后端响应包含这两个字段，但表格沿用旧版 8 列设计未为其单独设列；排查 UA 或精确目标 ID 时需通过接口或数据库查看。
