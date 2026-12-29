# 积分系统模块（points）

## 1. 职责与边界

- 核心职责：面向教师端提供积分统计、积分排行、积分规则目录、积分商城、给学生加减积分、帮学生兑换与确认领取、兑换记录查询、按学生查询积分账户与积分流水；提供课堂投屏大字积分榜（`PointsDisplayPage`），支持班级切换、可配置自动刷新间隔、手动刷新与浏览器全屏切换。
- 本切片包含两个独立路由页面（同一后端域 `app/modules/points/router.py`，模型归属 `points` 域）：
  - 积分管理主页 `PointsPage`：统计卡、5 个业务标签页（积分排行、积分规则、积分商城、兑换记录、学生积分流水）、加减积分/兑换/规则/商品四类弹窗的编排与刷新。
  - 积分投屏页 `PointsDisplayPage`：只读投屏展示（无加减分、无规则/商品写操作），大字号高对比展示排行与前三名侧栏、统计卡、实时时钟（精确到秒），以及自动刷新与全屏生命周期管理。
- 前端边界：
  - 所有 HTTP 请求只能经 `apps/web/src/features/points/api.ts`（内部使用 `@web/app/apiClient`，`baseURL: '/api'`，返回解包后的数据）；组件内禁止直接 `axios`、裸 `fetch` 或拼 `/api` 前缀。
  - 跨域只读接口 `/classes`、`/students` 也在本切片 `apps/web/src/features/points/api.ts` 内直接请求，**绝不 import 其他 feature 目录的文件**。
  - **有意不调用 `GET /points/my`**：后端 `get_my_points` 对 `admin` 与 `class_teacher` 直接抛 400 `教师账号没有个人积分`，其他未关联学生档案（按 `teacher_id` 反查 `Student`）的教师抛 404 `未找到对应的学生账号`。该端点是给“绑定了学生档案的学生账号”查自己积分用的遗留接口，教师端应使用 `GET /points/students/{student_id}`（账户）与 `GET /points/records/{student_id}`（流水）查看指定学生积分。
  - 后端规则与商品**没有 DELETE 路由**，且 `GET /points/rules`、`GET /points/items` 只返回 `is_active == True` 的记录；因此“删除”语义用 `PUT` 传 `{ is_active: false }` 软停用/下架实现，停用后重新拉取即从列表消失。本模块不改动后端接口、表结构或路由。
  - 不负责学生档案维护（`students` 域）、班级维护（`classes` 域）、家长端积分展示（不在本模块）。旧版页面的独立 axios 实例、硬编码中文格式化与蓝紫渐变样式均已替换为统一 `apiClient`、i18n/ICU 与 Tailwind 语义 token。

## 2. 入口与角色

- 精确入口文件（均 `export default function`，已在 `apps/web/src/app/router.tsx` 的 `ROUTE_MODULE_PATHS` 中注册懒加载映射）：
  - `/points`：`apps/web/src/features/points/PointsPage.tsx`（`export default function PointsPage()`，相对导入键 `../features/points/PointsPage.tsx`；[源码直达](../../../apps/web/src/features/points/PointsPage.tsx)）。
  - `/points-display`：`apps/web/src/features/points/PointsDisplayPage.tsx`（`export default function PointsDisplayPage()`，相对导入键 `../features/points/PointsDisplayPage.tsx`；[源码直达](../../../apps/web/src/features/points/PointsDisplayPage.tsx)）。
- 菜单与路由元数据（`apps/web/src/app/navigation.ts`）：
  - `/points`：`PAGE_REGISTRY` 中 `inMenu: true, adminOnly: false`，`titleKey` 为 `layout:menuPoints`；路由 `name` 为 `Points`。
  - `/points-display`：`PAGE_REGISTRY` 中 `inMenu: false, adminOnly: false`（不直接出现在侧边栏，主要从 `/points` 页头“积分投屏”按钮跳入），`titleKey` 为 `layout:menuPointsDisplay`；路由 `name` 为 `PointsDisplay`。
  - 两个路径都在 `PROTECTED_ROUTE_PATHS` 中，均不在 `ADMIN_REQUIRED_PATHS` 中；守卫 `routeAccessDecision` 要求已登录，若页面访问配置（`page_access` 域）把对应路径放入当前用户 `hiddenPages` 则重定向 `/dashboard`。
- 角色与权限口径（前端 `useAuthStore` 与后端 `app/core/permissions.py` 对齐）：
  - 前端 `isStaff = canUseStaffPointsActions({ isAdmin, isClassTeacher, isTeacher })`，等价于后端 `is_staff(user)`（`admin`、`class_teacher`、`teacher` 三种角色之一；`useAuthStore` 的 `isTeacher` 仅表示 `role === 'teacher'`，所以必须三flag 或运算）。非教职工角色看不到加减积分、发放积分、立即兑换、确认领取按钮，handler 内同样有 `isStaff` 守卫。
  - 前端 `canWriteCatalog = canWritePointCatalog(isAdmin)`，等价于后端 `is_admin(user)`：只有 `admin` 能看到规则的新建/编辑/停用与商品的新建/编辑/下架按钮；对应 handler（`RuleFormDialog`、`ItemFormDialog`、`handleDeactivateRule`、`handleDeactivateItem`）首行也检查 `isAdmin` / `canWriteCatalog`。
  - 数据范围（后端 `get_accessible_class_ids`）：`admin` 可访问全部班级；非 `admin` 且 `user.class_id` 非空仅可访问本班；非 `admin` 且无 `class_id` 可访问班级为空 `[]`（排行/统计/兑换/流水结果为空，请求非本班 `class_id` 排行或学生账户/流水返回 403）。`GET /classes` 后端同样按角色返回可见班级，因此前端下拉天然只列可见班级。
- URL query 入口约定：
  - `/points` 读取初始 `class_id`（`parseClassIdParam`，仅正整数有效，否则 `null` 表示全部班级）作为初始排行班级筛选；`limit` 不在 URL 中，默认 `50`。
  - `/points-display` 读取 `class_id`（同上）与 `interval`（`parseRefreshIntervalSeconds`，0–3600 的整数秒有效，非法/缺省回退 `30`）；挂载后若外部导航（浏览器前进/后退或外部 `navigate`）改变 query，幂等 URL→state 反向同步 effect 会把解析值同步回 `classId`（同步 `classIdRef.current`）与 `refreshIntervalSec` state（仅在不等时 `setState`，不回写 URL，幂等不循环）。

## 3. 代码地图

- 页面与弹窗：
  - `apps/web/src/features/points/PointsPage.tsx`：`PointsPage` 主页面。内部核心函数与状态：`bootstrap`（挂载并发初始化共享数据，不拉排行/兑换）、`loadRanking`（`rankSeqRef` + `mountedRef` 守卫）、`loadExchanges`（`exchangeSeqRef` + `mountedRef` 守卫，返回 `{ total, data } | null`）、`refreshOverview`（`statsSeqRef` 守卫统计 + 复用 `loadRanking`）、`reloadRules`、`reloadItems`、`reloadExchangesCurrent`（按 `exchangePageRef`/`exchangeStatusRef` 重拉并收敛越界 `exchangePage`）、加减积分回调 `handlePointsSaved`、兑换成功回调 `handleExchanged(studentId)`、规则/商品停用 `handleDeactivateRule` / `handleDeactivateItem`、确认领取 `handleCompleteExchange`。局部状态 `activeTab`（默认 `'ranking'`）、`classId`（初始读 URL `class_id`）、`rankLimit`（默认 `50`）、`selectedRuleId`（配合 `visibleRules` 派生 `selectedRule`）、`itemTypeFilter`（商品类型客户端筛选）、`exchangeStatusFilter`、`exchangeItemFilter` / `exchangePage`、`recordsStudentId` / `recordsPage`、`pageError`（页面唯一内联 `<Alert variant="error">`）。
  - `apps/web/src/features/points/PointsDisplayPage.tsx`：`PointsDisplayPage` 投屏页。内部 `formatClock`（`Intl.DateTimeFormat` 带 `hour/minute/second`）、`loadData(manual)`（`useCallback(..., [])` 稳定引用，通过 `classIdRef.current` 读取当前班级避免旧闭包）、`handleClassChange`、`handleIntervalChange`、`handleToggleFullscreen`；`classIdRef`、`mountedRef`、`openedByPageRef`、`tRef` 四个 ref 保证异步与 effect 安全；含幂等 URL→state 同步 effect 与统计卡上方 `displayStatsScopeHint` 范围提示；`openedByPageRef` 在按钮退出与 `fullscreenchange` 退出（`!document.fullscreenElement`）时均复位为 `false`。
  - `apps/web/src/features/points/components/AddPointsDialog.tsx`：加减积分弹窗 `AddPointsDialog`。Props：`{ open, presetRule, students, rules, isStaff, onOpenChange, onSaved(studentId) }`。含学生下拉、规则下拉（选中规则自动带出分值与理由，负数规则自动切扣分方向）、加减方向 `RadioGroup`、分值 `InputNumber`、理由 `Input`；学生空选项文案用 `tc('pleaseSelect')`（避免与字段错误 `errorStudentRequired` 文案撞车）。提交前 `if (!isStaff) return`。
  - `apps/web/src/features/points/components/ExchangeDialog.tsx`：帮学生兑换弹窗 `ExchangeDialog`。Props：`{ open, item, students, isStaff, onOpenChange, onExchanged(studentId) }`。选定学生后调 `getStudentPointAccount(studentId)` 拉取可用积分并展示；仅当 `quantity` 为 `>=1` 整数时按 `points_cost * quantity` 计算合计与对比 `available_points` 显示 `insufficientPointsHint` 警告、按 `stock`（`!== -1` 时）对比 `quantity` 显示 `insufficientStockHint` 警告；非法/空数量合计显示 `'—'` 且不显示积分不足警告（校验错误由提交时 `FormField error` 表达）（警告不锁死提交，最终以后端 400 校验为准并在弹窗内内联展示 `detail`）。
  - `apps/web/src/features/points/components/RuleFormDialog.tsx`：规则新建/编辑弹窗 `RuleFormDialog`。Props：`{ open, rule: PointRule | null, isAdmin, onOpenChange, onSaved }`。`rule === null` 为新建（POST），否则编辑（PUT 追加 `is_active: rule.is_active`）。当 `category !== ''` 且不在 `POINT_CATEGORIES` 预设中时，`<Select>` 额外渲染 `<option value={category}>{category}</option>`，避免受控原生 `<select>` 退化为空占位却按隐藏旧值提交。handler 首行 `if (!isAdmin) return`。
  - `apps/web/src/features/points/components/ItemFormDialog.tsx`：商品新建/编辑弹窗 `ItemFormDialog`。Props：`{ open, item: PointItem | null, isAdmin, onOpenChange, onSaved }`。新建默认 `item_type='physical'`、`stock=-1`、`points_cost=null`；编辑 PUT 追加 `is_active`。handler 首行 `if (!isAdmin) return`。
- 逻辑、HTTP、类型与错误解析：
  - `apps/web/src/features/points/pointsLogic.ts`：纯函数与常量。导出 `POINT_CATEGORIES`（`attendance/score/behavior/homework/competition`）、`CATEGORY_LABEL_KEYS`、`getCategoryLabelKey`、`getExchangeStatusMeta`、`formatSignedPoints`、`computeSignedPoints`、`validateAddPointsForm`、`buildAddPointsPayload`、`buildExchangePayload`、`validateRuleForm`、`validateItemForm`、`canWritePointCatalog`、`canUseStaffPointsActions`、`parseClassIdParam`、`parseRefreshIntervalSeconds`、`buildPointsDisplayUrl`、`buildPointsUrl`，以及常量 `DEFAULT_REFRESH_INTERVAL_SECONDS = 30`、`MAX_REFRESH_INTERVAL_SECONDS = 3600`、`DISPLAY_RANKING_LIMIT = 20`、`REFRESH_INTERVAL_OPTIONS = [0, 15, 30, 60, 120] as const`。
  - `apps/web/src/features/points/api.ts`：唯一 HTTP 出口（`apiClient`），导出 `getPointStats`、`getPointRanking`、`getPointRules`、`createPointRule`、`updatePointRule`、`getPointItems`、`createPointItem`、`updatePointItem`、`addStudentPoints`、`exchangePointItem`、`getPointExchanges`、`completePointExchange`、`getStudentPointAccount`、`getStudentPointRecords`、`listClasses`、`listStudents`。没有 `/points/my` 封装函数。
  - `apps/web/src/features/points/types.ts`：`ClassItem`、`StudentItem`、`StudentListResponse`、`PointRankingItem`、`PointStats`、`PointRule*`、`PointItem*`、`PointExchangeItem`、`PointExchangeListResponse`、`PointAddRequest`、`PointExchangeRequest`、`StudentPointAccount`、`PointRecordItem`、`PointRecordListResponse`、`ExchangeStatusMeta` 等类型。
  - `apps/web/src/features/points/errorDetail.ts`：`extractErrorDetail`（仅返回非空字符串 `error.response.data.detail`）、`extractHttpStatus`、`resolveErrorMessage(error, fallback)`（非字符串 detail 如 FastAPI 422 数组或网络错误统一回退 `fallback`，绝不直接渲染 `Network Error`）。
- 语言文件（扁平 key，`keySeparator: false`、`nsSeparator: ':'`，由 `packages/i18n/src/i18n.ts` 的 `import.meta.glob` 自动聚合）：
  - `packages/i18n/src/locales/zh-CN/points.json` 与 `packages/i18n/src/locales/en-US/points.json`：namespace 为 `points`，每种语言各 **159** 个 key（Review Fix Round 1 删除 6 个死 key `exchangeItemLabel`/`quantityColumn`/`operatorColumn`/`remarkColumn`/`selectStudentPlaceholder`/`studentAccountTitle`，新增统计卡范围提示 `displayStatsScopeHint`），zh/en key 集合完全一致、ICU `{param}` 签名一致，英文无汉字、无撇号、无 `$t()`。通用按钮/提示用 `useTranslation('common')` 的 `tc('...')`（如 `cancel`、`save`、`confirm`、`edit`、`pleaseSelect`、`actions` 等，均已在 `common.json` 中存在）。
- 测试文件（共 5 个文件、**53** 个用例）：
  - `apps/web/src/features/points/pointsLogic.test.ts`（9 个，对应 9 个 `it`）：① 类别 key 映射与未知类别回退 `null`；② 兑换状态映射 variant 且未知状态不泄露原始 key；③ `formatSignedPoints` 与方向+数值计算正负号；④ 加减分表单校验（非零整数与必填理由）；⑤ 加减分与兑换精确 payload 构建；⑥ 规则与商品表单校验（对齐后端 schema 约束）；⑦ 仅 admin 可写目录、仅 staff 可操作积分；⑧ `class_id` 与刷新间隔 query 参数安全解析；⑨ `/points` 与 `/points-display` 闭环 URL 构建。
  - `apps/web/src/features/points/api.test.ts`（6 个）：源码静态检查（只用 `apiClient`、无裸 axios/fetch、无 `/points/my` 调用）与各接口 HTTP 方法、路径、params/body 精确序列化。
  - `apps/web/src/features/points/PointsPage.test.tsx`（20 个，与文件内 `it` 顺序一一对应，前 15 个见下，⑯–⑳ 为 Review Fix Round 1 新增回归）：① 4 统计卡与排行 `limit=50` 且从不请求 `/points/my`；② 读取初始 URL `class_id` 并按班级筛选排行；③ 非 admin 的 staff（班主任）看不到规则/商品写按钮但保留 staff 操作；④ 非 staff 角色看不到发放积分与确认领取；⑤ 从规则预设扣减方向加减分、精确 payload 并刷新统计与排行；⑥ 校验学生必选、非零整数分值与必填理由（不发 POST）；⑦ 直接输入负整数按负数扣分发送；⑧ 兑换精确 payload 并刷新兑换记录、统计与商城商品（库存文本更新）；⑨ 兑换后端 400 `detail` 内联展示、余额不足提示且不重复 `toast.error`；⑩ 仅 `pending` 可确认领取、兑换状态筛选与分页重置；⑪ 按学生打开积分账户与流水分页；⑫ admin 规则新建/编辑/软停用精确 POST/PUT body；⑬ admin 商品新建/编辑/下架精确 POST/PUT body；⑭ 排行 403 `detail` 内联展示且组件不 `toast.error`；⑮ 从 `/points` 跳 `/points-display` 携带 `class_id` query 且投屏页加载对应班级排行（跨页闭环集成测试）；⑯ 类别筛选后 `selectedRule` 从 `visibleRules` 派生（高亮与发放预设切到可见规则）、空筛选时工具栏发放/编辑/停用均禁用；⑰ `pending` 筛选第 2 页确认领取最后一条后 `exchangePage` 收敛回有效页且请求参数正确；⑱ 初始慢排行响应在切班后被 `rankSeqRef` 忽略，挂载时排行与兑换各只请求 1 次（`bootstrap` 不重复拉取）；⑲ `ExchangeDialog` 对 `0`/空数量显示 `'—'` 合计、不显示积分不足警告且提交不发 POST；⑳ `RuleFormDialog` 非预设类别 `custom` 渲染对应 `<option>` 且 PUT 保留 `category: 'custom'`。
  - `apps/web/src/features/points/PointsDisplayPage.test.tsx`（14 个，与文件内 `it` 顺序一一对应，前 10 个见下，⑪–⑭ 为 Review Fix Round 1 新增回归）：① 投屏大字号、`limit=20`、TOP 3 侧栏（不含第 4 名）与统计卡；② 时钟每秒走字不触发 HTTP、默认 30s 触发刷新；③ 修改刷新间隔清理旧定时器，旧定时器不再触发请求；④ `interval=0` 手动模式不建刷新定时器，手动点击按钮刷新；⑤ unmount 清理全部定时器（推进时间零新请求、`vi.getTimerCount()` 归零）；⑥ 切换班级无旧闭包，后续 tick 只请求新 `class_id`；⑦ 从 URL query 读取 `class_id`/`interval` 并把班级变更写回 URL；⑧ `requestFullscreen` reject 时降级 `toast.warning`；⑨ 未实现 `requestFullscreen` 时降级 `toast.warning`；⑩ 全屏进出切换、`fullscreenchange` 同步按钮状态以及由本页打开时 unmount 触发 `exitFullscreen`；⑪ 渲染本地化统计卡范围提示 `displayStatsScopeHint`；⑫ Esc（`fullscreenchange` 且 `fullscreenElement=null`）退出后 `openedByPageRef` 复位，后续外部元素全屏在 unmount 时不被误退；⑬ 按钮退出后即使未触发 `fullscreenchange` 也复位归属，后续外部全屏在 unmount 时不重复调用 `exitFullscreen`；⑭ 外部 `navigate` 改 URL query 幂等同步 `classId`/`interval` state、切到手动间隔且推进 600s 定时器无额外班级请求。
  - `apps/web/src/features/points/locales.test.ts`（4 个）：zh/en key parity 与 ICU 变量签名、英文无中文无撇号、全量消息 smoke format、运行时 i18n 资源注册与动态 key 插值。

## 4. API 表

以下 URL 均相对 `apiClient` 的 `baseURL: '/api'`（故代码里写 `/points/...`，完整服务端前缀为 `/api/points/...`）。后端实现见 `app/modules/points/router.py` 与 `app/modules/points/schemas.py`。所有非 2xx 响应已由全局 HTTP 拦截器弹一次 `toast.error`；本模块组件和弹窗的 `catch` **绝不再次调用 `toast.error`**，只把字符串 `detail`（或本地化回退文案）写入内联 `<Alert variant="error">`（页面级 `points-page-error` 或弹窗级 `*-form-error`），且不展示 `Network Error`。

| 方法 | 路径（相对 baseURL `/api`） | 请求参数 / Body | 成功响应 | 前端使用与权限/错误处理 |
|---|---|---|---|---|
| GET | `/points/stats` | 无 | `PointStats`：`total_students`、`active_students`、`total_points_distributed`、`total_points_exchanged`、`top_students[]` | `PointsPage` 与 `PointsDisplayPage` 统计卡；按可访问学生范围统计 |
| GET | `/points/ranking` | query：`limit`（1–100，管理页默认 50 可选 10/20/50/100，投屏固定 `DISPLAY_RANKING_LIMIT=20`）、`class_id`（可选正整数，null/undefined 时 `api.ts` 省略该键） | `PointRankingItem[]`：`student_id/student_name/class_name/total_points/rank`（数组非 `{data}` 包装） | 排行按 `total_points DESC` 排序，`rank` 从 1 重排；非可访问 `class_id` 返回 403 字符串 detail 内联展示 |
| GET | `/points/rules` | query：`category`（可选，空则省略） | `PointRule[]`（**后端只返回 `is_active == True`**） | 规则 tab 与加减分弹窗规则下拉 |
| POST | `/points/rules` | body 精确 6 键：`{ name, description: string\|null, category, points, condition_type, condition_value: string\|null }` | `PointRule` | 仅 admin（`RuleFormDialog` UI 隐藏 + handler `isAdmin` 守卫）；重名 400 `规则名称已存在` 内联显示；成功 `toast.success` + `reloadRules()` |
| PUT | `/points/rules/{id}` | body：编辑时 6 字段 + `is_active`（停用只发 `{ is_active: false }`） | `PointRule` | 仅 admin；后端 `exclude_unset=True` 局部更新；停用先 `confirmDialog` |
| GET | `/points/items` | query：`item_type`（可选；页面类型筛选为客户端 `visibleItems` 过滤，列表请求传 `null`） | `PointItem[]`（**后端只返回 `is_active == True`**，按 `points_cost` 升序） | 商城 tab 商品卡 |
| POST | `/points/items` | body 精确 6 键：`{ name, description: string\|null, item_type, points_cost, stock, image_url: null }` | `PointItem` | 仅 admin；成功 `reloadItems()` |
| PUT | `/points/items/{id}` | body：编辑时 6 字段 + `is_active`（下架只发 `{ is_active: false }`） | `PointItem` | 仅 admin；下架先 `confirmDialog` |
| POST | `/points/students/{student_id}/add` | path `student_id`；body 由 `buildAddPointsPayload` 生成：`{ student_id, points, description: trim后字符串, source_type: 'manual' }`，选了规则时附加 `rule_id`（精确无 `source_id` 等多余键） | `{ message: string, current_points: number }` | `isStaff` 且学生在本可访问班级内（后端否则 403）；`points` 为非零整数（正加负扣），`description` 必填非空；成功后 `handlePointsSaved` 经 `refreshOverview` 刷新统计与当前筛选排行（读取 `classIdRef`/`rankLimitRef`），若当前流水 tab 正查看某生同时刷新其账户与流水 |
| POST | `/points/exchange` | body 精确 3 键（`buildExchangePayload`）：`{ item_id, quantity, student_id }` | `{ message: string, exchange_id: number }` | `isStaff` 必须传 `student_id` 且学生可访问；商品须 `is_active`（否则 404 `商品不存在或已下架`）；`stock !== -1 && stock < quantity` 返回 400 `库存不足`；`available_points < points_cost * quantity` 返回 400 `积分不足，需要X积分，当前可用Y积分`；成功后 `handleExchanged` 重拉商品库存、统计、排行、兑换记录及该生账户/流水 |
| GET | `/points/exchanges` | query：`page`（≥1）、`page_size`（1–100，固定 `PAGE_SIZE=20`）、`status`（`pending/completed/cancelled` 之一，全部时省略 `status`） | `{ total, data: PointExchangeItem[] }`（含 `student_name/item_name/operator_name/exchange_time/pickup_time`） | 兑换记录服务端分页（按 `exchange_time DESC`），按可访问学生过滤；变更状态筛选重置 `exchangePage=1` |
| PUT | `/points/exchanges/{id}/complete` | 默认 `apiClient.put(path)` 无 body（`remark` 可选走 query params，页面按钮不传） | `{ message: string }` | 仅 `isStaff` 且 `status === 'pending'` 显示“确认领取”按钮，`handleCompleteExchange` 内也检查；后端幂等设 `status='completed'`、`pickup_time=now`、`operator_id`；成功后经 `reloadExchangesCurrent` 按最新 `exchangePageRef`/`exchangeStatusRef` 刷新兑换列表（越界自动收敛 `exchangePage`）并经 `refreshOverview` 刷新统计与排行 |
| GET | `/points/students/{student_id}` | path `student_id` | `StudentPointAccount`：`total_points`、`available_points`、`total_earned`、`total_spent`、`student_name`、`class_name` 等 | 流水 tab 账户卡片与兑换弹窗学生可用积分展示；不存在或无权限返回 404/403；无账户行时后端自动建 0 分行 |
| GET | `/points/records/{student_id}` | path `student_id`；query：`page`、`page_size=20` | `{ total, data: PointRecordItem[] }`（`points`、`balance_after`、`source_type`、`source_id`、`description`、`operator_name`、`created_at`） | 学生积分流水服务端分页（按 `created_at DESC`）；注意加减分记录的 `balance_after` 写的是 `total_points`，而兑换扣款记录的 `balance_after` 写的是扣后 `available_points`（后端既有口径，前端原样展示） |
| GET | `/classes` | 无（`api.ts` 的 `listClasses()` 单参调用） | `ClassItem[]`（`id/name`） | 排行班级筛选与投屏班级选择器；后端只返回当前用户可见班级 |
| GET | `/students` | query：`page_size=1000`（可选 `class_id`，页面初始化传 `{ page_size: 1000 }`） | `{ total, data: StudentItem[] }` | 加减分/兑换学生下拉与流水学生下拉；后端限制在可访问班级内 |
| （不调用）GET | `/points/my` | 无 | `StudentPointResponse` | **有意跳过**：后端对 admin/班主任抛 400 `教师账号没有个人积分`，对无绑定学生的其他教师抛 404；`api.ts` 不提供该函数，测试断言源码不含 `/points/my` |

## 5. 数据模型与口径

- 后端 ORM 表（`app/modules/points/models.py`，模型归属 `points` 域）：`PointRule`（`point_rules`）、`StudentPoint`（`student_points`）、`PointRecord`（`point_records`）、`PointItem`（`point_items`）、`PointExchange`（`point_exchanges`）。前端不直接操作 ORM，只消费 schema。
- 账户与积分字段口径（极易混淆，改代码前必读）：
  - `total_points`：累计当前持有口径的总分（加减分都会改变它，排行按 `total_points` 排序）。`GET /points/ranking` 与排行 tab、投屏表格显示的都是 `total_points`。
  - `available_points`：可用余额（加分增加、扣分减少、兑换扣减）。兑换弹窗的“积分是否足够”判断与流水 tab 账户卡用的是 `available_points`，**不是 `total_points`**。
  - `total_earned`：累计获得（后端 `add_points` 直接 `+= data.points`，扣分也会扣减该值）；`total_spent`：累计消费（兑换成功 `+= total_cost`）。
  - 4 张统计卡字段映射（`PointsPage`）：
    - `stat-total-students`（`stat-total-students` testid）：`stats.total_students`（可访问学生总数）。
    - `stat-active-students`：`stats.active_students`（后端定义：`StudentPoint.total_points > 0` 的学生人数）。
    - `stat-distributed`：`stats.total_points_distributed`（`SUM(StudentPoint.total_earned)`，coalesce 0）。
    - `stat-exchanged`：`stats.total_points_exchanged`（`SUM(PointExchange.points_spent)`，**后端未按 `status` 过滤**，pending/completed 均计入）。
  - 投屏页 3 张统计卡使用 `total_students`、`total_points_distributed`、`total_points_exchanged`（不显示 `active_students`），数值使用 `tabular-nums`；3 张卡上方渲染本地化小字 `displayStatsScopeHint`（zh：“统计卡为可访问范围总览（不随班级筛选变化）”），说明 `/points/stats` 不支持 `class_id` 参数、统计卡口径不受班级筛选影响。
- 加减积分口径：
  - 方向辅助：`RadioGroup` `direction` 为 `'add'` 或 `'deduct'`；`computeSignedPoints(direction, magnitude)` 对扣分取 `-Math.abs(magnitude)`、加分取 `Math.abs(magnitude)`；用户直接在 `InputNumber` 输入负数时，`AddPointsDialog` 自动把方向切为 `deduct` 并显示绝对值。
  - 校验（`validateAddPointsForm`）：学生必选（`errorStudentRequired`）；分值必填且 `Number.isInteger` 且 `!== 0`（`errorPointsRequired` / `errorPointsNonZeroInteger`，允许负数整数值，不限旧版 min=1 max=1000）；理由 trim 后非空（`errorReasonRequired`）。字段错误放在各 `FormField error`（JS 校验，不给原生控件加 `FormField required` 属性以免触发浏览器原生校验拦截 `onSubmit`）。
  - payload（`buildAddPointsPayload`）：`{ student_id, points: 带正负号的整数, description: trim后字符串, source_type: 'manual' }`；仅当 `ruleId` 非 nullish 时附加 `rule_id`。`student_id` 同时出现在 path 与 body（后端 `PointAddRequest` 要求 body 里也有 `student_id: int`）。
- 规则与商品字段口径：
  - `POINT_CATEGORIES`：`attendance`、`score`、`behavior`、`homework`、`competition`，对应 `CATEGORY_LABEL_KEYS`（`categoryAttendance` 等）；表格遇到未知类别时 `getCategoryLabelKey` 返回 `null`，界面显示 `'—'` 而非原始 key（`hasOwn` 防原型链键污染）；但 `RuleFormDialog` 编辑非预设 `category` 的已有规则时会额外渲染该值的 `<option>` 以忠实显示和提交。规则分值展示用 `formatSignedPoints`（正数带 `+`，负数/0 原样字符串）。
  - 规则表单校验（`validateRuleForm`）：`name` 非空、`category` 非空、`points` 为整数（可正可负，但不允许非整数/null）、`condition_type` 非空（新建默认 `'manual'`）。
  - 商品类型 `item_type`：如 `'physical'`（实物）/`'virtual'`（虚拟），类型筛选 `itemTypeFilter` 为客户端对当前 `items` 的过滤（`getPointItems` 初始化请求不带 `item_type`）。`stock === -1` 表示无限库存（界面显示 `unlimitedStock`），否则显示 `stockCount`（ICU `{count}`）；`validateItemForm` 要求 `points_cost` 为非负整数、`stock` 为 `>= -1` 的整数。
  - 新建 POST body 精确键集合不含 `is_active`（后端默认 `True`）；编辑 PUT body 显式带 `is_active: item/rule.is_active`。
- 兑换状态与展示口径：
  - `getExchangeStatusMeta(status)`：`pending` -> `{ labelKey: 'statusPending', variant: 'warning' }`；`completed` -> `{ labelKey: 'statusCompleted', variant: 'success' }`；`cancelled` -> `{ labelKey: 'statusCancelled', variant: 'secondary' }`；未知状态 -> `{ labelKey: 'statusUnknown', variant: 'secondary' }`（不直接渲染原始英文状态字符串）。
  - 兑换记录表格商品列渲染 `` `${ex.item_name ?? ''} × ${ex.quantity}` ``（包含数量，避免同名商品 20 行产生完全相同的纯文本节点）；工具栏商品下拉选项单独显示商品名，作为客户端筛选（当前已加载页内按 `item_id` 过滤），不额外改变 `GET /points/exchanges` 请求参数。
  - 兑换后端事务：校验通过后扣 `available_points`、扣 `stock`（仅非 -1）、加 `total_spent`，写入 `PointExchange(status='pending')` 和一条负数 `PointRecord(source_type='exchange')`；确认领取只把状态改为 `completed` 并记录 `pickup_time`，**不会再次扣分或扣库存**。

## 6. 前端交互与状态流

- `PointsPage` 挂载初始化与独立数据源加载（`bootstrap` 与筛选 effect 职责分离，无重复首拉）：
  - 挂载 effect 的 `bootstrap` 用 `Promise.allSettled` 只并发发起 **5** 个共享数据请求：`getPointStats()`、`getPointRules(null)`、`getPointItems(null)`、`listClasses()`、`listStudents({ page_size: 1000 })`；**不再请求、也不写入 `ranking` 或 `exchanges`**（避免晚到的初始请求覆盖用户已切换的班级/状态筛选）。stats 写入同时受 `initialStatsSeq === statsSeqRef.current` 守卫。若部分共享请求失败：成功部分正常展示，第一个 rejected reason 写入页面级 `pageError`（唯一 `<Alert variant="error" data-testid="points-page-error">`），不额外 `toast.error`。
  - 排行与兑换各有独立 effect 并**在挂载时各执行首次加载**（不再用 `filterMountedRef`/`exchangeFilterMountedRef` 跳过首次）：排行 effect `[classId, rankLimit, loadRanking]` 挂载时即调 `loadRanking(classId, rankLimit)`（默认 `limit=50` 加初始 `classId`），之后班级或 `rankLimit` 变化只重拉排行；兑换 effect `[exchangeStatusFilter, exchangePage, loadExchanges]` 挂载时调 `loadExchanges('' , 1)`（`status` 省略），之后状态或页码变化重拉兑换。因此挂载时 `/points/ranking` 与 `/points/exchanges` 各恰好请求 1 次。
- 筛选、分页、页码收敛与防过期响应：
  - 序号与挂载守卫：`loadRanking` 用 `rankSeqRef` + `mountedRef`（过期响应与卸载后响应均不写 state 也不写错误）；`loadExchanges` 用 `exchangeSeqRef` + `mountedRef`；`refreshOverview` 用 `statsSeqRef` + `mountedRef` 守卫 `getPointStats()`，排行直接复用带守卫的 `loadRanking(classIdRef.current, rankLimitRef.current)`；`reloadRules`/`reloadItems` 写 state 前也检查 `mountedRef`。
  - 兑换记录：`exchangeStatusFilter`（`''`/`pending`/`completed`/`cancelled`）变更先重置 `exchangePage=1` 再触发上述 effect 调 `loadExchanges`；分页器 `Pagination` 为 1-based，`pageSize=PAGE_SIZE=20`，`total` 传服务端总条数 `exchangeTotal`。商品筛选 `exchangeItemFilter` 为当前页客户端过滤。
  - 确认领取页码收敛（`reloadExchangesCurrent`）：`handleCompleteExchange` 与 `handleExchanged` 都调用它而非闭包参数。它在调用时读取最新 `exchangePageRef.current` 与 `exchangeStatusRef.current` 调 `loadExchanges`，回来后若 `exchangePageRef.current`/`exchangeStatusRef.current` 未再变化，按 `maxPage = Math.max(1, Math.ceil(res.total / PAGE_SIZE))` 判定：若 `targetPage > maxPage` 则 `setExchangePage(maxPage)`；否则若 `targetPage > 1 && res.data.length === 0 && res.total > 0` 则 `setExchangePage(Math.max(1, targetPage - 1))`。**只 `setExchangePage` 不手动再拉一次**，由 `[exchangeStatusFilter, exchangePage]` effect 恰好发起一次有效页请求。因此在 `status=pending` 下确认领取第 2 页最后一条（total 21→20）会自动回到第 1 页并展示 20 条数据，不会停留在空页。
  - 积分流水 `records` tab：学生下拉选项文本使用 `` `${student.name} - ${className}` `` 格式（`studentOptionLabel`）避免裸姓名与排行文本重复。选中学生后 effect 并发请求 `getStudentPointAccount(id)` 与 `getStudentPointRecords(id, { page: recordsPage, page_size: 20 })`；切换学生重置 `recordsPage=1`；从排行行点击 `viewRecordsButton` 会设定 `recordsStudentId`、重置 `recordsPage=1` 并切换到 `records` tab。
  - Tabs 行为：`Tabs` 的 `items[].label` 传纯字符串保证 tabpanel accessible name 精确；本页按 `activeTab === key ? (...) : null` 计算各面板内容，非当前 tab 面板内容不渲染（避免隐藏面板里的重复文案/按钮被 `getByText`/`getByRole` 命中，也减少无意义渲染）。
- 规则面板“选中行 + 工具栏唯一操作”模式：
  - 点击规则行切换 `selectedRuleId`；`selectedRule` 从当前可见集合 `visibleRules` 派生：`visibleRules.find(r => r.id === selectedRuleId) ?? visibleRules[0] ?? null`（`visibleRules` 按 `ruleCategoryFilter` 过滤）。切换类别筛选后若原 `selectedRuleId` 不在可见集中，自动回退到可见首行并高亮，工具栏发放/编辑/停用与发放弹窗 preset 均作用于可见规则；当 `visibleRules` 为空（筛选无匹配）时 `selectedRule` 为 `null`，已有 `disabled={!selectedRule}` 自动禁用“发放积分/编辑/停用”按钮。选中行高亮、工具栏与 preset 统一使用同一个 `selectedRule`：工具栏固定渲染一组按钮：`grantPointsButton`（`isStaff`，用当前 `selectedRule` 作 `presetRule` 打开 `AddPointsDialog`）、`createRuleButton`（admin）、`tc('edit')`（admin，编辑 `selectedRule`）、`deactivateRuleButton`（admin，停用 `selectedRule`）。
  - 行内不再重复渲染多个“编辑”按钮，保证任意时刻工具栏 `编辑` 按钮唯一。新建规则成功后 `reloadRules()` 刷新列表，`selectedRuleId` 不变则继续选中原规则。
  - 停用规则/下架商品流程：`confirmDialog`（标题/消息均走 `t()`）确认后调 `updatePointRule(id, { is_active: false })` 或 `updatePointItem(id, { is_active: false })` -> `toast.success` -> `reloadRules()` / `reloadItems()`；后端 `GET` 只返回 active 项，所以停用项刷新后消失。取消 `confirmDialog` 则不发请求。
- 弹窗提交与错误流：
  - 所有带 `onSubmit` 的 `Dialog` 由 UI 包一层 `<form onSubmit={preventDefault}>`，footer 提交按钮必须显式 `type="submit"`、取消按钮显式 `type="button"`。取消按钮统一 `tc('cancel')`（**绝不使用 `tc('close')`**，因为 `Dialog` 头部已固定有 `aria-label = common:close` 的关闭按钮，重名会造成可访问性查询匹配 2 个）。
  - 表单字段级校验错误只写对应 `FormField error`；后端/提交级错误只写弹窗底部单一 `<Alert variant="error">`（精确 `data-testid` 分别为：`AddPointsDialog` 是 `add-points-error`，`ExchangeDialog` 是 `exchange-form-error`，`RuleFormDialog` 是 `rule-form-error`，`ItemFormDialog` 是 `item-form-error`），错误文本用 `resolveErrorMessage(error, t('<nsFallbackKey>'))`，因此同一错误文案不会在页面出现两次。
  - 成功路径：弹窗内部 `toast.success(...)` -> 调用 `onOpenChange(false)` 关闭 -> `await props.onSaved(...)` 或 `onExchanged(studentId)` 由 `PointsPage` 重拉相关列表/统计/排行/记录（回调内部有 try/catch 兜底）。
- `PointsDisplayPage` 数据加载、定时器与全屏生命周期（改动前务必逐条对照）：
  - 稳定引用与防卸载 setState：`loadData` 是 `useCallback(..., [])`（依赖数组为空，永不重建），内部从 `classIdRef.current` 读取最新班级、从 `tRef.current` 读取最新翻译函数；`classIdRef.current` 在渲染期、`handleClassChange` 与 URL→state 反向同步 effect 中同步更新；`mountedRef` 在卸载 cleanup 置 `false`，所有 `await` 回来后先检查 `mountedRef.current` 再 `setState`。
  - 挂载并发请求：挂载时 effect 调 `listClasses()` 填充班级下拉（`cancelled` 标志防卸载后 setState）；`[classId, loadData]` effect 在挂载与每次 `classId` 变化时立即执行 `void loadData(false)`（并发 `getPointStats()` 和 `getPointRanking({ class_id: cid, limit: 20 })`），失败写 `loadError`（页面 `<Alert variant="error">`），成功清 `loadError`。
  - 自动刷新定时器：`useEffect(..., [refreshIntervalSec, classId, loadData])`：
    - 当 `refreshIntervalSec <= 0`（`0` 即手动模式）直接 `return undefined`，**不创建刷新定时器**。
    - 否则 `window.setInterval(() => { void loadData(false) }, refreshIntervalSec * 1000)`，cleanup 调用 `window.clearInterval(timer)`。
    - 结果：**unmount、切换班级、修改间隔**都会先执行上一个 effect 的 `clearInterval` 再按新参数重建；因为定时器回调调用的是稳定 `loadData` 并读取 `classIdRef.current`，不存在捕获旧 `classId` 的闭包。仅修改 `interval` 不会立即发请求，要等下一个周期；切班级或手动刷新会立即发请求。
  - 本地时钟定时器：独立 `useEffect(..., [])` 建立 `window.setInterval(() => setNow(new Date()), 1000)`，只更新 `now` state 刷新时钟（`display-clock`，`text-3xl tabular-nums`），**绝不触发 HTTP 请求**；unmount 时 `clearInterval(clockTimer)` 清理。配合刷新 interval，正常模式（如 30s）下页面共 2 个 interval（时钟 1s + 刷新 30s），手动模式（`interval=0`）只有 1 个时钟 interval，unmount 后 `vi.getTimerCount() === 0`。
  - 手动刷新：`manualRefreshButton` 调 `loadData(true)`；`loadData` 仅在请求成功且 `manual === true` 时 `toast.success(t('dataRefreshed'))`（请求失败只显示内联 `loadError` 并已由全局拦截器 toast 一次，不弹成功提示）。
  - URL 同步（`setSearchParams(..., { replace: true })`，不新增历史栈记录）：
    - `handleClassChange`：更新 `classId` 与 `classIdRef.current`，把 `class_id` 写回 URL（全部班级时 `delete('class_id')`），保留 URL 中已有的 `interval` 等其他参数。
    - `handleIntervalChange`：更新 `refreshIntervalSec`（空串按 `'0'` 处理），把 `interval`（秒数字符串，如 `'0'`、`'15'`、`'30'`、`'60'`、`'120'`）写入 URL，保留 `class_id`。
    - 若 URL `interval` 是 0–3600 内但不在 `[0,15,30,60,120]` 预设中的整数（例如 `interval=45`），`intervalOptions` 会自动并入并排序该值，保证原生 `Select` 能正确选中显示。
    - 幂等 URL→state 反向同步：`useEffect(..., [searchParams, classId, refreshIntervalSec])` 解析 `parseClassIdParam(searchParams.get('class_id'))` 与 `parseRefreshIntervalSeconds(searchParams.get('interval'))`，仅在解析值与当前 state 不等时调用 `setClassId`（并先同步 `classIdRef.current`）/ `setRefreshIntervalSec`；**该 effect 绝不调用 `setSearchParams`**，因此外部 `navigate('/points-display?class_id=2&interval=0', { replace: true })` 后 URL 原样保留、state 同步更新且只触发一次新班级请求，页内 handler 写 URL 后反向 effect 因值相等成为 no-op，不会死循环。
  - 全屏切换（`handleToggleFullscreen` 与按钮 `data-testid="fullscreen-button"`，`aria-pressed={isFullscreen}`）：
    - 退出全屏：若 `document.fullscreenElement` 存在，检查 `document.exitFullscreen` 函数存在后 `await document.exitFullscreen()`；成功后立即置 `openedByPageRef.current = false` 复位本页全屏归属标记，若仍挂载则同步 `setIsFullscreen(Boolean(document.fullscreenElement))`。
    - 进入全屏：检查 `document.documentElement.requestFullscreen` 为函数（可选 API 缺失时走 `toast.warning(t('fullscreenUnsupported'))` 直接返回，**不调用 `toast.error`**）；`await rootEl.requestFullscreen.call(rootEl)` 成功后置 `openedByPageRef.current = true` 并同步 `isFullscreen`。
    - 降级：任何 `requestFullscreen` / `exitFullscreen` 同步抛错或返回 Promise reject（如浏览器权限策略拒绝）都被 `try/catch` 捕获，执行 `toast.warning(t('fullscreenFailed'))` 并把 `isFullscreen` 对齐到真实 `document.fullscreenElement`；**绝不 `toast.error`，也绝不产生未捕获 rejection**。
    - 外部同步与卸载退出：effect 注册 `document.addEventListener('fullscreenchange', handleFullscreenChange)`：当 `!document.fullscreenElement`（如用户按 Esc 退出或外部退出）时先把 `openedByPageRef.current = false`，并同步 `setIsFullscreen(Boolean(document.fullscreenElement))`，cleanup 先移除监听。因此“本页按钮进出全屏 -> 外部脚本再置入全屏”的路径下 `openedByPageRef.current` 为 `false`，本页 unmount 不会误退外部元素的全屏。另一个独立的卸载 effect（**声明在 `fullscreenchange` 监听 effect 之后**，因此 React 按声明顺序执行 cleanup 时会先移除监听再执行它）检查 `openedByPageRef.current && document.fullscreenElement` 时 best-effort 调 `document.exitFullscreen()` 并对返回 Promise `.catch(() => {})`、外层 `try/catch` 兜底，**cleanup 内绝不调用 `setState`**。
  - 投屏视觉与文案规范：根容器 `min-h-screen space-y-6 bg-background p-6 text-foreground`；标题 `text-4xl font-bold`；统计数值 `text-4xl font-bold tabular-nums`；排行表 `data-testid="display-ranking-table"`，排名/姓名/积分单元格 `text-3xl`，积分列额外用 `text-primary`；TOP 3 侧栏 `top-three-list` 仅渲染 `ranking.slice(0, 3)`。全部颜色使用语义 token（`bg-background`、`text-foreground`、`text-muted-foreground`、`text-primary`、`border-border` 等），**禁止紫/蓝渐变或硬编码色值渐变**。

## 7. 跨模块依赖

- HTTP 与鉴权基础设施：`apps/web/src/app/apiClient.ts`（`apiClient` 实例，注入 Bearer token、处理 401、非 2xx 全局 `toast.error` 一次、解包 `response.data`）；`apps/web/src/app/authStore.ts`（`useAuthStore` 提供 `isAdmin`、`isClassTeacher`、`isTeacher`、`userInfo`）。本切片只读这些 store/客户端，不修改它们。
- 路由与导航：`react-router-dom` 的 `useNavigate`、`useSearchParams`；`apps/web/src/app/router.tsx`（`ROUTE_MODULE_PATHS` 与 `import.meta.glob` 懒加载）；`apps/web/src/app/navigation.ts`（`PAGE_REGISTRY`、`PROTECTED_ROUTE_PATHS`、`ROUTE_TITLES`）；`apps/web/src/app/guards.ts`（`routeAccessDecision` 与页面访问隐藏配置 `page_access`）。`PointsPage` 与 `PointsDisplayPage` 之间通过 `useNavigate` 跳转，不直接 import 彼此组件。
- UI 组件库：`@teacher-desk/ui`（源码在 `packages/ui/src/`）的 `PageHeader`、`Card`、`Statistic`、`Badge`、`Button`、`Select`、`Input`、`InputNumber`、`RadioGroup`、`Tabs`、`Table`/`THead`/`TBody`/`TR`/`TH`/`TD`、`Pagination`、`Dialog`、`FormField`、`Alert`、`Empty`、`confirmDialog`、`toast`（`PointsPage` 未用 `Dialog`/`InputNumber` 等弹窗内控件，具体由各弹窗文件导入）。本模块不修改 `packages/ui`。
- i18n 与格式化：`@teacher-desk/i18n` 的 `useTranslation('points')` / `useTranslation('common')`；`packages/i18n/src/i18n.ts`（`initI18n` 与 `import.meta.glob` 资源聚合，namespace `points` 自动注册，无需改 `packages/i18n/src/index.ts`）；`packages/i18n/src/format.ts` 的 `formatDateTime` / `formatDate`（流水与兑换时间格式化走 i18n 格式化函数，不用硬编码 `'zh-CN'` 的 `toLocaleString`）。语言文件位于 `packages/i18n/src/locales/zh-CN/points.json` 与 `packages/i18n/src/locales/en-US/points.json`。
- 跨域只读数据：本模块通过自身 `apps/web/src/features/points/api.ts` 请求 `/classes` 与 `/students`（后端分别归属 `app/modules/classes/router.py` 与 `app/modules/students/router.py`）。**严禁** `import ... from '../classes/...'`、`'../students/...'` 或 `'../auth/...'` 等跨 feature 引用，保持切片可独立测试与演进。
- 测试基础设施：`tests/frontend/setup.tsx` 的 `renderWithProviders(ui, { route })`（包装 MemoryRouter、QueryClientProvider、I18nextProvider 与 FeedbackHost）。

## 8. 测试与验收

- 严格 Vitest 运行命令（单线程、关闭文件并行，**禁止裸 `vitest run`**）：
  ```bash
  npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/points/locales.test.ts apps/web/src/features/points/pointsLogic.test.ts apps/web/src/features/points/api.test.ts apps/web/src/features/points/PointsPage.test.tsx apps/web/src/features/points/PointsDisplayPage.test.tsx
  ```
  本切片实际结果（Review Fix Round 1 后复跑实测）：5 个测试文件全部通过，共 **53** 个用例（`PointsPage` 20、`PointsDisplayPage` 14、`pointsLogic` 9、`api` 6、`locales` 4）。全 Task 13（points + homework + notifications 共 13 个文件）合并 GREEN 为 **13 文件通过、123 用例通过、exit 0、0 条 `act(...)` 警告、0 条 unhandled rejection**（完整日志见 `.cache/task13-fix1-green.txt` 与 Task 13 实施报告 `## Review Fix Round 1`）。
- 投屏页 fake timers 测试约束（`PointsDisplayPage.test.tsx`）：
  - Vitest 环境没有全局 `jest` 对象，且 `vi.useFakeTimers()` 下 RTL 的 `waitFor`/`findBy*` 容易因定时器不前进挂起；因此全部使用 `vi.useFakeTimers()` + `await act(async () => { vi.advanceTimersByTime(ms); await flushMicrotasks() })` 推进时间并冲刷微任务，断言用同步 `screen.getBy*` / `queryBy*` 和 `vi.getTimerCount()`。
  - 时钟显示含秒（`hour12: false` 的 `HH:mm:ss`），推进 5 秒即可观察到 `display-clock` 文本变化，同时断言 `apiClient.get` 调用次数未因时钟跳动而增加。
- i18n 静态检查（各 0 违规）：
  - `node scripts/i18n_check.mjs --scope apps/web/src/features/points` -> `[i18n:check] Checked 10 source files: OK (0 violations)`，退出码 0。
  - 禁止事项：JSX 文本中文、JSX 表达式中文字符串、中文属性、`label/title/text` 中文对象字面量、中文 `toast`/`confirmDialog` 参数、`t(...) +` 字符串拼接。所有 `t()` 动态文案使用扁平 key，ICU 参数用普通 `{var}`（如 `stockCount` 的 `{count}`、`rankLimitOption` 的 `{limit}`、`refreshEverySeconds` 的 `{seconds}`、`pointsValue` 的 `{points}`、`insufficientPointsHint` 的 `{available}`/`{required}`）。
- 类型检查：`npx tsc -p tsconfig.json --noEmit` 退出码 0（Task 13 基线即为 0，交付保持 0 新增错误）。
- 语言文件质量约束（由 `locales.test.ts` 固化）：扁平 key、`zh-CN` 与 `en-US` key 集合完全一致（各 **159** 个）、ICU 变量签名完全一致、英文无汉字、无英文撇号、无 `$t()`；不要运行 `i18n:extract` 或伪本地化生成脚本（并行开发时它们会重写其他未完成 namespace）。

## 9. 常见修改指南

- 新增/修改积分规则字段或校验：
  1. 改 `apps/web/src/features/points/types.ts` 的 `PointRule*` 类型与 `app/modules/points/schemas.py` 对齐（先确认后端已支持，本任务禁止擅改后端）。
  2. 改 `apps/web/src/features/points/pointsLogic.ts` 的 `validateRuleForm` / `RuleFormValues` 与 `components/RuleFormDialog.tsx` 的表单 state、受控输入和精确 POST/PUT body；保持 `isAdmin` 守卫与 `FormField error` / 表单级 `Alert` 分离。
  3. 新文案同步加到 `packages/i18n/src/locales/zh-CN/points.json` 与 `en-US/points.json`（扁平 key、zh/en 完全同 key 同 ICU 参数、英文翻译无撇号），补充 `pointsLogic.test.ts` / `PointsPage.test.tsx` 用例并跑 `locales.test.ts`。
- 修改积分规则/商品的“删除”行为：后端没有 DELETE，列表接口只返回 `is_active == True`。若要恢复已停用项或做物理删除，必须由后端先新增/开放对应接口，不能在前端伪造请求；当前软停用入口在 `PointsPage` 的 `handleDeactivateRule` / `handleDeactivateItem`。
- 调整排行或投屏默认条数/间隔选项：
  - 管理页默认 limit 只需改 `PointsPage.tsx` 的 `rankLimit` 初始值（默认 `50`，首屏排行由 `[classId, rankLimit]` effect 统一发起，`bootstrap` 不再请求排行）；下拉选项在 `RANK_LIMIT_OPTIONS`（`10/20/50/100`）。
  - 投屏固定拉取条数改 `pointsLogic.ts` 的 `DISPLAY_RANKING_LIMIT`（后端上限 100）；自动刷新秒数选项改 `REFRESH_INTERVAL_OPTIONS`，默认秒数改 `DEFAULT_REFRESH_INTERVAL_SECONDS`（同步检查 `parseRefreshIntervalSeconds` 的单测）。
- 修改加减分或兑换 payload 字段：`pointsLogic.ts` 的 `buildAddPointsPayload` / `buildExchangePayload` 是纯函数且有精确键断言测试，优先改纯函数再改弹窗与 `api.test.ts` / 页面测试；切勿在组件里内联拼一份不同结构的 body。
- 调整全屏或定时器行为：必须保持 `loadData` 的 `useCallback` 空依赖 + `classIdRef`/`tRef`/`mountedRef` 模式（一旦把 `classId` 或 `t` 加进 `loadData` 依赖，重建 interval 的 effect 依赖也要同步审视，避免每次渲染重建定时器）；卸载 `exitFullscreen` 的独立 effect 必须继续声明在 `fullscreenchange` 监听 effect 之后，且 cleanup 内不得 `setState`。修改后必须跑 `PointsDisplayPage.test.tsx`（fake timers + 全屏 mock）。
- 新增跨页跳转参数：使用 `pointsLogic.ts` 的 `buildPointsUrl` / `buildPointsDisplayUrl`（它们只输出合法正整数 `class_id` 与非负整数 `interval`），并在目标页用 `parseClassIdParam` / `parseRefreshIntervalSeconds` 解析，不要用字符串直接拼 query 后绕过校验。

## 10. 已知边界

- `PointsPage` 只在挂载初始化时读取一次 URL `class_id`（`useState` 惰性初始化 `parseClassIdParam(searchParams.get('class_id'))`），之后用户在页内切换班级筛选**不会**反向改写 `/points` 的 URL，外部在已挂载状态下仅改 query 也不会触发重读。`/points` 保持这一有意单向口径。注意 `/points-display` 投屏页不同：投屏页在 Review Fix Round 1 已实现双向同步（页内写 URL `replace: true` + 监听 `searchParams` 的幂等反向同步 effect），外部导航改 query 会即时反映到投屏班级与间隔。
- `PointsPage` 初始 `class_id` 若指向非当前用户可访问班级（如教师手动输入其他班 id），`/points/ranking` 会返回 403，页面在 `points-page-error` 内联展示后端 `detail` 字符串，不崩溃也不二次 toast。
- `/points/my` 在本模块完全不用：它面向绑定学生的账号，教师访问恒 400/404。若后续出现学生账号登录教师端的场景，也不应复用 `PointsPage` 调 `/points/my`。
- 规则与商品没有“恢复上架/启用”入口：列表接口只返回 `is_active == True`，一旦通过 `PUT { is_active: false }` 停用，当前 UI 列表里就看不到该条记录，无法再选中编辑把 `is_active` 改回 `true`（只能后端改库或后续给后端加“含停用”查询参数与恢复接口）。这是后端接口能力的边界，不是漏写按钮。
- 规则 `condition_type` / `condition_value` 目前仅作为字段保存与展示（默认 `'manual'`），后端 `add_points` 不会根据规则自动触发发放，规则只是加减分弹窗的预设模板与记录上的 `rule_id` 关联。
- 商品类型筛选 `itemTypeFilter` 与兑换记录商品下拉筛选都是**客户端对当前已加载列表的过滤**（商品列表接口无分页所以商品筛选覆盖全部 active 商品；兑换记录商品筛选只过滤当前 20 条所在页，后端总数 `exchangeTotal` 与分页器页数不会随商品筛选改变）。兑换状态筛选 `status` 才是服务端筛选并会重置到第 1 页。
- `GET /points/exchanges` 与 `GET /points/records/{student_id}` 的 `page_size` 固定为 20（`PAGE_SIZE`），前端 `Pagination` 不传 `onPageSizeChange`（每页条数不可在 UI 切换，与当前页面测试约定一致）。旧版下拉可搜索学生在原生 `Select` 中通过 `` `${name} - ${className}` `` 选项文本展示，无输入过滤搜索框。
- 后端 `balance_after` 字段口径不一致：加减分流水写的是 `total_points`（总积分），兑换流水写的是 `available_points`（可用积分）；前端如实渲染 `balance_after`，不做二次计算修正。后端 `total_points_exchanged` 统计也不区分兑换状态。
- 请求守卫覆盖范围（区分两页）：`PointsPage` 主页的排行、兑换、统计、规则/商品重拉与流水 tab effect 均已加序号或 `mountedRef`/`cancelled` 守卫，旧筛选响应不会覆盖新筛选，mutation 后按最新 ref 重拉；**仅 `PointsDisplayPage` 投屏页的 `loadData` 没有请求序号守卫**（每次渲染 interval tick 并发 `getPointStats` + `getPointRanking`），若上一次慢请求尚未返回就到了下一次刷新周期，理论上旧响应可能后到达短暂覆盖新数据（正常内网/30s 间隔下极少发生；手动连续点击也可能短暂重叠）。`listClasses` 失败仅依赖全局拦截器 toast，班级下拉为空时仍可显示全部班级排行。
- 兑换页码收敛基于服务端 `status` 筛选与 `total`：若同时设置了当前页客户端商品筛选 `exchangeItemFilter`，收敛判断使用服务端返回的 `res.data.length`/`res.total`（不受商品客户端筛选影响）；若当前页 20 条服务端数据中只有部分匹配商品筛选，界面可能只显示匹配子集，这是既有客户端商品筛选口径，不触发页码回退。
- 全屏行为受浏览器与运行环境限制：非用户手势触发、iframe 权限策略禁止（Permissions-Policy `fullscreen`）、部分移动端浏览器不支持 `requestFullscreen` 等都会导致 API 缺失或 Promise reject，此时页面按设计降级为 `toast.warning`（`fullscreenUnsupported` 或 `fullscreenFailed`）并继续在普通页面模式展示，不会阻断榜单刷新。投屏页时钟与数据刷新是两个独立定时器，`interval=0` 手动模式下时钟仍每秒走字但数据不自动请求。

### 给 Task 15 的 URL query 与跨页跳转闭环备忘

- 现有路由无需新增映射：`apps/web/src/app/router.tsx` 的 `ROUTE_MODULE_PATHS` 已包含 `'/points': '../features/points/PointsPage.tsx'` 与 `'/points-display': '../features/points/PointsDisplayPage.tsx'`，默认导出均为页面组件，`PROTECTED_ROUTE_PATHS` 与 `PAGE_REGISTRY` 也已包含这两个路径（`/points-display` `inMenu: false`）。
- 闭环链路（query key 精确为下划线 `class_id` 与小写 `interval`）：
  1. `/points` 页头按钮 `openDisplayButton` 执行 `navigate(buildPointsDisplayUrl({ classId }))`：当前选中具体班级时跳到 `/points-display?class_id=<id>`；全部班级（`classId === null`）时跳到 `/points-display`（不带 `class_id`）。管理页跳转时**不主动传 `interval`**，投屏页按默认 30s 或 URL 已有 `interval` 处理。
  2. `/points-display` 初始化及外部 query 变化（经幂等反向同步 effect）均把合法 `class_id` 与 `interval` 同步到 state；用户在投屏页切换班级或间隔时用 `replace: true` 同步到 URL（`class_id` 为全部班级时删除该键，`interval` 始终写为秒数字符串，手动模式为 `interval=0`）。
  3. `/points-display` 的 `backToPoints` 按钮执行 `navigate(buildPointsUrl(classId))`：回到 `/points?class_id=<id>` 或 `/points`，`PointsPage` 挂载时读取 `class_id` 恢复排行班级筛选。
- 若 Task 15 编写端到端验收脚本，建议覆盖 `/points` 选班后点“积分投屏” -> 校验投屏 URL 含 `class_id=N` 且排行请求带 `class_id=N` -> 切换 `interval=0` -> 点“返回积分系统”校验回到 `/points?class_id=N` 的完整链路。
