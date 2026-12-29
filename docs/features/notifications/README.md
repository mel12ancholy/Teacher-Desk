# 通知中心模块（notifications）

## 1. 职责与边界

- 核心职责：面向教师端提供通知列表（服务端分页、置顶优先、范围/优先级/置顶/未读样式展示）、单条标记已读、全部标记已读、未读总数徽标、查看通知详情（自动标记未读为已读并刷新未读数）、发布通知（区分全校与班级范围、优先级、置顶）、编辑通知、删除通知，以及仅当前页生效的范围/已读筛选。
- 本模块只有一个教师端路由页面：`NotificationsPage`（`/notifications`）。表单弹窗 `NotificationFormDialog` 承担“发布通知”（新建 POST）与“编辑通知”（编辑 PUT）两种模式；详情展示使用页面内只读 `Dialog`。
- 前端边界：
  - 所有 HTTP 请求只能经 `apps/web/src/features/notifications/api.ts`（使用 `@web/app/apiClient`，`baseURL: '/api'`，返回解包数据）；组件与弹窗内禁止裸 `axios`、`fetch` 或拼 `/api`。
  - `/classes` 字典请求也直接写在本切片 `api.ts`（`listClasses`）里，**绝不 import `classes`、`auth` 或其他 feature 目录的代码**。
  - **列表请求只传 `page` 和 `page_size`**：后端 `GET /notifications` 不支持 `scope`、`class_id`、`is_read` 等筛选参数，前端绝不往列表 query 里塞这些参数。
  - **绝不调用任何独立的未读数查询端点**：后端 `app/modules/notifications/router.py` 没有 `/notifications/unread-count` 之类的路由（若误发 `GET /notifications/unread-count` 会被路由匹配到 `/{notification_id}` 并把 `"unread-count"` 当整数解析，返回 422）。未读总数必须读列表响应里的 `unread_count` 字段。`api.ts` 源码与注释中连 `unread-count` 这个字符串都不出现，并由 `api.test.ts` 静态断言保证。
  - 编辑非 admin 只能改自己创建的（`created_by === userInfo.id`），admin 不受限；非 admin 只能发布到本班（`class_id` 强制为本班正整数，没有本班时拦截不发请求）。
  - 后端仍存在的怪癖由前端适配（不改后端），且后端非 admin 权限守卫已完成加固：
    1. `PUT /notifications/{id}` 更新“全校范围”必须传 `class_id: 0`（后端把 `0` 转成 `None`；传 `null` 会被 `if data.class_id is not None` 跳过而不更新）。
    2. `PUT` 成功响应硬编码 `is_read: False`（不代表真实已读状态），因此保存成功后必须重新拉列表恢复真实 `is_read` 与 `unread_count`（该适配在 Review Fix Round 1 后继续保留）。
    3. **后端非 admin 范围校验已加固落盘**（`app/modules/notifications/router.py`）：`POST` 对非 admin 直接强制 `data.class_id == current_user.class_id`（`null`/`0`/他班均 403 `只能发布本班级的通知`）；`PUT` 在 `"class_id" in data.model_fields_set` 时强制非 admin 的 `data.class_id` 等于本班（`None`/`0`/他班/无本班均 403）。因此前端非 admin 恒发正整数 `ownClassId` 属于**双保险**（防御前端表单 state 异常，且与后端校验完全兼容），前端这层守卫保留不删。
  - 不负责家长端通知页（家长端只读列表不在本模块）、班级维护、用户管理。不修改后端接口、ORM 表或共享包。

## 2. 入口与角色

- 精确入口文件：`apps/web/src/features/notifications/NotificationsPage.tsx`（[源码直达](../../../apps/web/src/features/notifications/NotificationsPage.tsx)），`export default function NotificationsPage()`，对应 URL `/notifications`。
  - 已在 `apps/web/src/app/router.tsx` 的 `ROUTE_MODULE_PATHS` 注册：`'/notifications': '../features/notifications/NotificationsPage.tsx'`。
  - 导航元数据（`apps/web/src/app/navigation.ts`）：`PAGE_REGISTRY` 中 `{ path: '/notifications', inMenu: true, adminOnly: false, titleKey: 'layout:menuNotifications' }`；`ROUTE_TITLES['/notifications']` 为 `{ name: 'Notifications', titleKey: 'layout:menuNotifications' }`。
  - 在 `PROTECTED_ROUTE_PATHS` 中，不在 `ADMIN_REQUIRED_PATHS` 中；守卫 `routeAccessDecision` 要求登录且未被 `page_access` 配置放入 `hiddenPages`（否则重定向 `/dashboard`）。
- 前端角色与字段来源（全部来自 `useAuthStore`）：
  - `isAdmin = useAuthStore((s) => s.isAdmin)`；`isStaff = isAdmin || isClassTeacher || isTeacher`（注意 `useAuthStore` 的 `isTeacher` 只代表 `role === 'teacher'`，三者或运算后等价于后端 `is_staff`：`admin`、`class_teacher`、`teacher`）。
  - `userInfo = useAuthStore((s) => s.userInfo)`；`userId = userInfo?.id`；`ownClassId = resolveOwnClassId(userInfo?.class_id)`（只有正整数才是有效本班 ID；`0`、负数、`null`、`undefined`、空串、非数字一律归一为 `null`）。
- 权限矩阵（与 `canManageNotification`、后端 `app/modules/notifications/router.py` 对齐）：

  | 角色 / 状态 | 查看列表/详情、标记单条/全部已读 | 发布通知按钮与提交 | 编辑/删除按钮显示条件（`canManageNotification`） | 非 admin 发布范围限制 |
  |---|---|---|---|---|
  | `admin`（`isAdmin=true, isStaff=true`） | 全部可见（列表返回所有通知） | 可发布全校（`class_id: null`）或任意班级（正整数 `class_id`）；范围下拉可选且含“全校通知”空值选项 | `userId != null` 时对全部通知显示（`isAdmin` 不受 `created_by` 限制） | 不限制，全校时 `class_id` 传 `null`（新建）或 `0`（编辑） |
  | `class_teacher` / `teacher`（`isStaff=true, isAdmin=false`） | 可见范围：全校通知（`class_id` 为 null）+ 本班通知（`class_id === userInfo.class_id`）；无本班时仅全校通知 | 仅 `isStaff` 显示发布按钮；弹窗范围下拉 `disabled` | 仅当 `item.created_by === userId`（且 `userId != null`）时显示编辑/删除；后端同样强制非 admin 只能改删 `created_by == current_user.id`（否则 403 `只能修改自己的通知` / `只能删除自己的通知`） | 只能发本班：`ownClassId` 非 null 时表单只有一个本班选项且提交强制 `class_id = ownClassId`（后端跨班返回 403 `只能发布本班级的通知`，班级不存在返回 404 `班级不存在`）；`ownClassId === null` 时前端返回 `errorOwnClassRequired` 拦截不发 POST |
  | 非 staff（如 `student` 角色） | 可见范围同上（后端 `_visible_query`） | 不显示发布按钮；`handleSubmit` 首行 `if (!isStaff) return` | 一律隐藏（`canManageNotification` 首行 `if (!ctx.isStaff) return false`），后端也返回 403 | 不能发布 |
  | `userInfo` 尚未加载（`userId` 为 null/undefined） | 列表与未读徽标仍由接口正常加载 | 若 `isStaff` 已为 true 仍显示发布按钮（`ownClassId` 取决于已加载的 `userInfo.class_id`） | **安全隐藏所有编辑/删除按钮**（`canManageNotification` 对 `ctx.userId == null` 返回 false，即使 `isAdmin` 为 true 也先等 `userId` 就绪，防止误显示后点击报 403） | `ownClassId === null` 时同样被 `errorOwnClassRequired` 拦截 |

- handler 内部权限守卫（防“绕过 UI 隐藏直接触发”）：
  - `NotificationFormDialog` 的 `handleSubmit` 首行 `if (!isStaff) return`，且 payload 构造函数对非 admin 强制覆盖 `class_id`（即使表单 `classId` 被篡改成别的班或 `null` 也不信任）。
  - `NotificationsPage` 的 `handleEdit(item)` 与 `handleDelete(item)` 首行均执行 `if (!canManage(item)) return`。

## 3. 代码地图

- 页面与弹窗：
  - `apps/web/src/features/notifications/NotificationsPage.tsx`：`NotificationsPage` 主页面（模块内常量 `PAGE_SIZE = 20`）。
    - 列表与状态函数：`loadList(targetPage)`（`useCallback` 依赖 `[t]`，`listSeqRef` + `mountedRef` 守卫，成功返回 `{ total, data }`、否则 `null`）、`reloadCurrentPage()`（按 `pageRef.current` 重拉并收敛越界 `page`）、`scopeText(n)`（列表范围列与详情范围徽标共用的班级名/全校文案解析）、`canManage(item)`（`useCallback` 调 `canManageNotification`）、`handleView(item)`（`detailSeqRef` 守卫）、`handleMarkRead(item)`、`handleMarkAllRead()`、`handleEdit(item)`（`editSeqRef` 守卫）、`handleDelete(item)`。
    - 状态与 ref：`classes`、`items`、`total`、`unreadCount`、`page`（默认 1）、`scopeFilter`（`'all' | 'school' | 'class'`，默认 `'all'`）、`readFilter`（`'all' | 'unread' | 'read'`，默认 `'all'`）、`pageError`、`markingAll`、`formOpen`/`editingNotification`、`detailOpen`/`detailItem`；ref 含 `listSeqRef`、`detailSeqRef`、`editSeqRef`、`mountedRef`、`pageRef`（渲染期 `pageRef.current = page`）。
  - `apps/web/src/features/notifications/components/NotificationFormDialog.tsx`：`NotificationFormDialog`（默认导出）。
    - Props（`NotificationFormDialogProps`）：`{ open, notification: NotificationItem | null, classes: readonly ClassItem[], isAdmin: boolean, ownClassId: number | null, isStaff: boolean, onOpenChange(open), onSaved() }`。`notification === null` 为新建，否则编辑。
    - 表单 state：`title`、`content`、`priority`（默认 `'normal'`）、`isPinned`（默认 `false`）、`scopeValue`（字符串形式的 `class_id` 或 `''`）、`titleError`（boolean）、`submitError`（string | null）、`submitting`（boolean）。
    - UI 组件：`Dialog`（带 `onSubmit` 与 `footer`）、`FormField`、`Input`、`Select`、`Switch`（`checked`/`onCheckedChange`，由 `FormField` 注入 `id` 与 `Label htmlFor` 关联，`getByLabelText(t('pinnedLabel'))` 可达）、`Textarea`、`Alert`（`data-testid="notification-form-error"`）、`Button`、`toast`。
- 逻辑、HTTP、类型与错误解析：
  - `apps/web/src/features/notifications/notificationsLogic.ts`：纯函数模块。导出常量 `SCHOOL_WIDE_UPDATE_CLASS_SENTINEL = 0`，以及函数 `getPriorityMeta`、`canManageNotification`、`resolveOwnClassId`、`buildNotificationCreatePayload`、`buildNotificationUpdatePayload`、`filterNotifications`；另有内部 `NotificationFormValues` 接口与内部 `normalizePriority`。
  - `apps/web/src/features/notifications/api.ts`：唯一 HTTP 出口。导出 `listNotifications`、`getNotification`、`createNotification`、`updateNotification`、`markNotificationRead`、`markAllNotificationsRead`、`deleteNotification`、`listClasses`。
  - `apps/web/src/features/notifications/types.ts`：`ClassItem`、`NotificationPriority`（`'normal' | 'important' | 'urgent'`）、`PriorityMeta`、`NotificationItem`、`NotificationListResponse`（`{ total, unread_count, data }`）、`NotificationCreateBody`、`NotificationUpdateBody`（含 `class_id?: number | null` 以容纳哨兵 `0`）、`ScopeFilter`、`ReadFilter`、`NotificationFilters`、`NotificationErrorKey`（`'errorTitleRequired' | 'errorOwnClassRequired'`）、判别联合 `BuildNotificationResult<TBody>`（`{ ok: true; body: TBody } | { ok: false; errorKey: NotificationErrorKey }`）。
  - `apps/web/src/features/notifications/errorDetail.ts`：`extractErrorDetail`（只返回非空字符串 `response.data.detail`）、`extractHttpStatus`、`resolveErrorMessage(error, fallback)`（数组 detail、网络错误等回退 `fallback`，绝不返回 `Network Error`）。
- 语言文件与测试：
  - `packages/i18n/src/locales/zh-CN/notifications.json` 与 `packages/i18n/src/locales/en-US/notifications.json`：namespace `notifications`，扁平 key（`keySeparator: false`），每种语言各 **55** 个 key（Review Fix Round 1 删除 3 个死 key `markReadSuccess`、`scopePlaceholder`、`pinnedStatusLabel`；详情发布人/发布时间复用已有 `creatorColumn`/`createdAtColumn`），zh/en key 集合与 ICU `{param}` 变量签名完全一致，英文无汉字无撇号无 `$t()`；由 `packages/i18n/src/i18n.ts` 自动聚合。通用按钮/提示用 `useTranslation('common')` 的 `tc(...)`（`cancel/save/confirm/edit/delete/deleteSuccess/status/actions/empty` 等）。
  - 测试共 4 个文件、**34** 个用例（与文件内 `it` 一一对应）：
    - `apps/web/src/features/notifications/notificationsLogic.test.ts`（7 个）：① 优先级映射与未知值回退 `normal` 不泄露原始 key；② `canManageNotification`（仅创建者、admin 不限、`userInfo` 未加载安全隐藏、非 staff 拒绝）；③ `resolveOwnClassId` 只接受正整数、拒绝 0/负数/nullish；④ 非 admin 新建即使表单 `classId` 被篡改为 `null` 或其他班级也强制 `ownClassId`，无本班返回 `errorOwnClassRequired`；⑤ 编辑 admin 全校用 `class_id=0` 哨兵、非 admin 强制本班；⑥ `filterNotifications` 客户端范围/已读过滤并保持服务端原顺序；⑦ `buildNotificationUpdatePayload` 把空/纯空白 `content` 序列化为 `''`（可清空）而 `buildNotificationCreatePayload` 对空正文仍输出 `null`。
    - `apps/web/src/features/notifications/api.test.ts`（3 个）：① 静态源码检查只用 `apiClient`、无 axios/裸 fetch、无 `unread-count` 字符串；② `listNotifications` 只传 `page`/`page_size` 与按 id GET 详情；③ POST 新建、PUT 更新、DELETE、单条 `/read` 与 `/mark-all-read` 路径和方法精确（无额外 body 参数）。
    - `apps/web/src/features/notifications/NotificationsPage.test.tsx`（20 个，前 13 个同初版，⑭–⑳ 为 Review Fix Round 1 新增回归）：① 按服务端顺序（置顶优先）渲染列表、读取 `unread_count` 徽标、从不请求独立未读数路由；② 范围与已读筛选仅作用于当前已加载列表；③ 查看未读详情标记已读并刷新 `unread_count`，查看已读跳过 `/read`；④ 单条已读按钮标记已读且不打开详情弹窗（阻止冒泡）；⑤ 全部已读调 `POST /notifications/mark-all-read`、刷新未读数并把按钮置为 disabled；⑥ 非 admin 发布弹窗只有本班选项、body 强制 `class_id=本班`，切到无本班账号时拦截并报 `errorOwnClassRequired`；⑦ admin 发布全校（`class_id=null`）或班级、带置顶与优先级字段；⑧ 空标题触发 `FormField error` 且不发 POST；⑨ 非创建者隐藏编辑/删除、admin 全显、`userInfo` 未加载安全隐藏；⑩ admin 编辑先 GET 详情再 PUT，改全校时发送 `class_id=0` 哨兵且保存后列表重拉恢复真实 `is_read`；⑪ 删除自己的通知需 `confirmDialog` 确认后 DELETE 并刷新列表与未读数；⑫ 编辑/删除按钮阻止行点击冒泡（不误开详情、不误标已读）；⑬ 更新/删除/发布失败时后端 403 字符串 `detail` 内联 `<Alert variant="error">` 展示且不重复 `toast.error`；⑭ 范围列在 admin 下分别显示 `class_name`（`一年级1班`/`二年级3班`）、`class_name` 为 null 时按 `classes` 字典兜底（`初一2班`）、全校显示 `schoolScopeBadge`，非 admin 本班行也显示具体班级名而非笼统 `classScopeBadge`；⑮ 详情弹窗显示班级范围徽标、`creator_name`（`孙老师`）及格式化 `created_at`；⑯ 编辑清空正文 PUT 发送 `content: ''` 且重开正文为空（PUT mock 与后端一致跳过 `null`）；⑰ 第 2 页删除最后一条（21→20）自动收敛回第 1 页；⑱ 慢 `/read` 未完成时关闭弹窗并翻到第 2 页，resolve 后按 `pageRef.current` 重拉第 2 页、`unread_count` 更新为 24 且不覆盖回第 1 页；⑲ 快速连点查看 A/B，`getNotification` 乱序返回时只显示后点的 B（`detailSeqRef`）；⑳ 快速连点编辑 A/B，乱序返回时只打开 B 的编辑表单（`editSeqRef`）。
    - `apps/web/src/features/notifications/locales.test.ts`（4 个）：① 双语 key 集合与 ICU 参数签名一致；② 英文无中文、`$t` 嵌套、复数后缀与裸 key 值；③ 全量消息 smoke format 不抛错；④ 运行时 i18n 注册 `notifications` namespace 且动态优先级 key 可解析。

## 4. API 表

路径均相对 `apiClient` 的 `baseURL: '/api'`（后端路由前缀 `/api/notifications` 见 `app/modules/notifications/router.py`）。所有非 2xx 由全局 HTTP 拦截器 `toast.error` 一次；本模块组件/弹窗 `catch` **绝不再次 `toast.error`**，而是写入页面级唯一 `<Alert variant="error" data-testid="notification-page-error">` 或弹窗级 `<Alert variant="error" data-testid="notification-form-error">`。

| 方法 | 路径（相对 baseURL `/api`） | 请求参数 / Body | 成功响应 | 前端使用与权限/错误处理 |
|---|---|---|---|---|
| GET | `/notifications` | query **严格只有**：`page`（≥1，默认 1）、`page_size`（固定 `20`） | `{ total: number, unread_count: number, data: NotificationItem[] }` | 唯一列表数据源；`unread_count` 是当前用户**全部可见范围**的未读总数（不是当前页未读条数）；后端按 `is_pinned DESC, created_at DESC` 排序，前端不重排；列表 `api.ts` 注释与代码均不含独立未读数端点字样 |
| GET | `/notifications/{id}` | 仅 path `id`（`apiClient.get` 单参） | `NotificationItem`（含该用户真实 `is_read`） | 查看详情（`handleView`）和打开编辑前（`handleEdit`）都会调用；不可见班级通知返回 403 `无权访问该通知`，不存在返回 404 `通知不存在` |
| POST | `/notifications` | body 精确 5 键：`{ title: trim后字符串, content: string\|null, priority: 'normal'\|'important'\|'urgent', is_pinned: boolean, class_id: number\|null }` | `NotificationItem`（`is_read: false`） | 仅 `isStaff`（后端 403 `只有教师或管理员可以发布通知`）。非 admin 前端强制 `class_id = ownClassId`（双保险；后端同样强制非 admin `data.class_id == current_user.class_id`，否则 403 `只能发布本班级的通知`）；admin 全校传 `class_id: null`。成功 `toast.success(t('createSuccess'))` + 关弹窗 + 重拉列表；失败内联 `detail` 或 `saveFailed` |
| PUT | `/notifications/{id}` | body 精确 5 键：`{ title, content: string, priority, is_pinned, class_id }`（`content` 空正文传 `''`；admin 改全校时 `class_id` 为哨兵 **`0`**） | `NotificationItem`（**后端硬编码 `is_read: false`**） | `isStaff` 且（`isAdmin` 或 `created_by === current_user.id`），否则后端 403 `只能修改自己的通知`；非 admin 显式带 `class_id` 时后端强制等于本班（`null`/`0`/他班 403），前端恒传 `ownClassId` 双保险。`class_id: 0` 后端置为 `None`（全校）；非 null 非 0 改为指定班级；**`null` 会被后端忽略**。`content` 传 `''` 后端写入空串清空。保存成功后前端 `reloadCurrentPage` 重拉列表覆盖后端硬编码的 `is_read:false` |
| DELETE | `/notifications/{id}` | 仅 path `id` | `{ message: string }`（`通知已删除`） | `isStaff` 且（`isAdmin` 或本人创建），否则 403 `只能删除自己的通知`；后端先删该通知所有 `NotificationRead` 记录再删通知。前端 `confirmDialog` 确认后调用，`toast.success(tc('deleteSuccess'))` + 重拉列表 |
| POST | `/notifications/{id}/read` | 仅 path `id`，**无 body**（`apiClient.post(url)` 单参） | `{ message: string }`（`已标记为已读`） | 任意可见该通知的用户；后端 upsert `NotificationRead(user_id, notification_id, is_read=True, read_at=utcnow)`。`markNotificationRead` 只在未读时由前端触发（`handleMarkRead` / `handleView` 内检查），成功后重拉列表更新行 `is_read` 和 `unread_count` |
| POST | `/notifications/mark-all-read` | 无 path 参数，**无 body**（`apiClient.post('/notifications/mark-all-read')`） | `{ message: string, marked_count: number }` | 后端把当前用户**所有可见通知**（跨全部页，不只当前页）标为已读并返回本次新标记条数 `marked_count`。`unreadCount === 0` 时按钮 disabled 且 handler 内直接 return；成功 `toast.success(t('markAllReadSuccess'))` + 重拉当前页列表 |
| GET | `/classes` | 无（`listClasses()` 单参调用） | `ClassItem[]` | 弹窗班级下拉（admin 的班级选项）与本班名称显示 `ownClassName`；后端按角色过滤（非 admin 返回本班） |
| （不存在，禁止调用） | `/notifications/unread-count` 等未读计数端点 | 无 | 后端未实现 | **故意不封装、不调用**：后端 `/{notification_id}` 会把它当 id 解析并抛 422。未读数只取 `GET /notifications` 响应的 `unread_count` |

## 5. 数据模型与口径

- 后端 ORM 表（`app/modules/notifications/models.py`）：
  - `Notification`（表 `notifications`）：`id`、`title`、`content`（可空）、`priority`（字符串，默认 `'normal'`）、`is_pinned`（布尔，默认 `False`）、`class_id`（可空 FK `classes.id`，`None` 表示全校通知）、`created_by`（FK `users.id`）、`created_at`、`updated_at`。
  - `NotificationRead`（表 `notification_reads`）：按 `(notification_id, user_id)` 记录**每个用户各自**的已读状态（`is_read`、`read_at`）。未读判定不能只看 `Notification` 表自身字段：后端 `_read_ids` 查出当前用户 `is_read == True` 的记录集合，列表里每条的 `is_read` = `n.id in read_ids`；`unread_count` = 当前用户全部可见通知 ID 集合减去已读 ID 集合的差集大小。
- 范围（全校 vs 班级）口径：
  - `class_id` 为 `null`（或 `undefined`）=> 全校通知；`class_id` 为正整数 => 班级通知。
  - 后端 `_visible_query`：`admin` 看全部；非 `admin` 且 `user.class_id` 非空看 `class_id IS NULL OR class_id == user.class_id`；非 `admin` 且无 `class_id` 只能看 `class_id IS NULL` 的全校通知。
  - 列表“范围”列 Badge 与详情弹窗顶部范围徽标统一调用 `scopeText(n)`：`class_id` 为 nullish 时返回 `t('schoolScopeBadge')`（zh“全校”，`Badge variant="secondary"`）；`class_id` 非空时返回 `n.class_name ?? classes.find(c => c.id === n.class_id)?.name ?? t('classScopeBadge')`（`Badge variant="outline"`）。因此 admin 跨班列表与非 admin 本班列表都直接显示具体班级名（如“一年级1班”“初一1班”），仅在 `class_name` 与 `/classes` 字典均缺失时才回退笼统“班级”标签。
  - 详情弹窗字段：顶部徽标行（范围徽标 + 优先级 Badge + 可选 `pinnedBadge`）、标题 `detailItem.title`、发布人（标签复用 `t('creatorColumn')`，值 `detailItem.creator_name ?? '—'`）、发布时间（标签复用 `t('createdAtColumn')`，值 `detailItem.created_at ? formatDateTime(detailItem.created_at) : '—'`）、正文（`whitespace-pre-wrap` 保留换行，`detailItem.content ?? ''`）。
- 优先级映射（`getPriorityMeta(priority)`，`hasOwn` 防原型键污染）：

  | `priority` 值 | `labelKey`（namespace `notifications`） | zh-CN 文案 | `Badge` `variant` |
  |---|---|---|---|
  | `normal` | `priorityNormal` | 普通 | `secondary` |
  | `important` | `priorityImportant` | 重要 | `warning` |
  | `urgent` | `priorityUrgent` | 紧急 | `destructive` |

  - 未知值（含 `null`/`undefined`/原型属性名）回退 `{ labelKey: 'priorityNormal', variant: 'secondary' }`，不渲染裸英文 key。`buildNotification*Payload` 内的 `normalizePriority` 同样把未知 `priority` 归一化为 `'normal'` 再提交。
- 未读/置顶样式与 DOM 属性口径：
  - 每行 `<TR>` 带 `data-pinned={n.is_pinned ? 'true' : 'false'}` 与 `data-read={n.is_read ? 'true' : 'false'}`，点击整行触发 `handleView(n)`（`cursor-pointer`）。
  - 标题单元格是一个 flex 容器，内部依次是：未读圆点（仅 `!n.is_read` 渲染，`<span className="inline-block h-2 w-2 ... rounded-full bg-primary" aria-label={t('unreadStatus')}>`）、标题 `<button type="button">`（文本**只包含 `{n.title}`**，便于按标题精确定位；class 未读 `font-semibold`、已读 `font-normal`）、置顶 Badge（仅 `n.is_pinned` 渲染，`<Badge variant="default">{t('pinnedBadge')}</Badge>`，**放在 button 外面作为兄弟节点**，所以标题 button 的可访问名称就是标题原文）。
  - “状态”列（`tc('status')` 表头）显示文本 `n.is_read ? t('readStatus') : t('unreadStatus')`；“操作”列对未读项多渲染一个 `t('markReadButton')` 按钮。
- 时间格式化：`created_at` 用 `@teacher-desk/i18n` 的 `formatDateTime(n.created_at)`（按当前 locale 格式化，后端 `created_at` 为无时区本地时间字符串）；不用硬编码 `'zh-CN'` 的 `toLocaleString`。

## 6. 前端交互与状态流

- 列表加载与分页：
  - `loadList(targetPage)`（`useCallback` 依赖 `[t]`）调用 `listNotifications({ page: targetPage, page_size: PAGE_SIZE })`（`PAGE_SIZE = 20`）。
  - 单调序号守卫 `listSeqRef`：每次请求前 `const seq = ++listSeqRef.current`，响应成功或失败回来后先 `if (seq !== listSeqRef.current || !mountedRef.current) return null` 再写 state，防止连续翻页/操作后较慢的旧响应覆盖新页数据。成功时 `setItems(Array.isArray(res?.data) ? res.data : [])`、`setTotal(...)`、`setUnreadCount(res.unread_count)`、`setPageError(null)`；失败时清空 `items/total/unreadCount` 并 `setPageError(resolveErrorMessage(error, t('listLoadFailed')))`。
  - 挂载与翻页：`useEffect(() => { void loadList(page) }, [page, loadList])` 在首次挂载与 `page` 变化时触发；`Pagination` 的 `onPageChange` 调 `setPage(nextPage)`。挂载另一个 effect 调 `listClasses()`（`cancelled` 标志清理），供表单弹窗班级选项与名称解析使用。
- 服务端顺序与当前页筛选：
  - 前端**不重排** `items`，保持后端 `is_pinned DESC, created_at DESC` 顺序。
  - 工具区两个 `Select`：`scopeFilter`（`scopeFilterLabel`，选项 `all`/`school`/`class` 对应 `scopeAll`/`scopeSchool`/`scopeClass`）与 `readFilter`（`readFilterLabel`，选项 `all`/`unread`/`read` 对应 `readAll`/`readUnread`/`readRead`）。
  - `visibleItems = filterNotifications(items, { scope: scopeFilter, read: readFilter })` **只过滤当前已加载的这一页 `items`**：`scope === 'school'` 要求 `class_id` nullish，`scope === 'class'` 要求 `class_id` 非 nullish；`read === 'unread'` 要求 `!item.is_read`，`read === 'read'` 要求 `item.is_read`。
  - 工具区右侧固定展示提示 `currentPageFilterHint`（“范围与已读筛选仅作用于当前页列表；分页与未读总数以后端返回为准。”）。分页器 `total` 始终是后端总数，`unreadCount` 也始终是后端全范围未读数，不随这两个本地筛选变化。`visibleItems.length === 0` 时表格下方显示 `tc('empty')`。
- 查看详情与自动标已读（`handleView`，由整行 `onClick` 或标题 `<button>` `onClick` 触发）：
  1. 进入 `handleView` 先 `const seq = ++detailSeqRef.current`，再 `await getNotification(item.id)`；返回后必须满足 `seq === detailSeqRef.current && mountedRef.current` 才 `setDetailItem(detail)`、`setDetailOpen(true)`。因此快速连点 A、B 而 A 的详情更晚返回时，A 会被序号守卫丢弃，不会把弹窗从 B 覆盖回 A。
  2. 若 `!detail.is_read`：在 `try` 中 `await markNotificationRead(item.id)`（POST `/notifications/{id}/read`），成功后先检查 `mountedRef.current`，用函数式 `setDetailItem(prev => prev && prev.id === item.id ? { ...prev, is_read: true } : prev)` 更新（若用户已关弹窗或切看其他条，`prev` 为 null 或其他 id 则不动弹窗），再 `await reloadCurrentPage()`（**不检查 `detailSeqRef`**，保证即使用户已关弹窗/连点其他条，`unread_count` 和列表仍会刷新）。若标已读失败且仍挂载：错误写入页面级 `notification-page-error`（`markReadFailed` 兜底）。外层 `getNotification` 失败只在 `seq === detailSeqRef.current` 且挂载时写 `detailLoadFailed`（或后端 `detail`），不打开详情。
  3. 若 `detail.is_read` 已为 true：**跳过** `POST .../read`，也**不重复**调 `loadList`（避免多余请求和闪烁）。
  4. 无 `setTimeout`：旧版页面用 `setTimeout(fetchNotifications, 100)` 延迟刷新，本实现改为显式 `await` 顺序执行，卸载无悬挂定时器、测试可确定性断言。
- 显式单条已读与全部已读：
  - 单条按钮 `markReadButton` 仅在该行 `!n.is_read` 时渲染；`onClick` 先 `event.stopPropagation()`（不触发整行 `handleView`），再调 `handleMarkRead(n)`：`if (item.is_read) return` 幂等守卫 -> `await markNotificationRead(n.id)` -> `reloadCurrentPage()`（挂载守卫 + `pageRef.current`）；单条按钮操作不弹 `toast.success`，失败写 `notification-page-error`。
  - 页头 `markAllReadButton`：`disabled={unreadCount === 0 || markingAll}`。`handleMarkAllRead` 先检查 `if (unreadCount === 0 || markingAll) return`，置 `markingAll = true`，调 `markAllNotificationsRead()` -> `toast.success(t('markAllReadSuccess'))` -> `await reloadCurrentPage()` -> `finally` 里（若仍挂载）`setMarkingAll(false)`；失败写 `notification-page-error`（`markAllReadFailed` 兜底）。
- 标题按钮、编辑/删除按钮的事件冒泡处理：
  - 标题 `<button type="button">` 的 `onClick` 调 `event.stopPropagation()` 后 `void handleView(n)`（阻止再触发外层 `<TR onClick>` 导致重复请求两次详情/两次已读）。
  - 操作列所有按钮（`markReadButton`、`tc('edit')`、`tc('delete')`）都在 `onClick` 第一行 `event.stopPropagation()`，保证点编辑/删除/标已读**不会**打开详情弹窗或误标该条为已读（有专门测试用例覆盖）。
- 编辑流（`handleEdit` + `NotificationFormDialog` 编辑模式）：
  1. 按钮仅对 `canManage(n)` 为 true 的行渲染；`handleEdit` 首行 `if (!canManage(item)) return`，先 `const seq = ++editSeqRef.current`，再 `const detail = await getNotification(item.id)` 拉最新详情；仅当 `seq === editSeqRef.current && mountedRef.current` 时 `setEditingNotification(detail)`、`setFormOpen(true)`（失败同样在守卫通过时写 `notification-page-error`）。既保证预填字段最新，也防止快速连点编辑 A/B 时慢响应 A 覆盖 B 的编辑表单。
  2. 弹窗打开时 `useEffect` 初始化表单：非 admin 的 `scopeValue` 强制设为 `ownClassId !== null ? String(ownClassId) : ''`（即使编辑的是一条全校通知或他班通知，也只会落在本班，提交时 `class_id` 被强制为本班——同时非 admin 本来也只能编辑自己创建的通知）；admin 按 `notification.class_id` 设 `scopeValue`（`''` 代表全校，或班级 id 字符串）。
  3. 提交时组装 `formValues = { title, content, priority, is_pinned: isPinned, classId: scopeValue === '' ? null : Number(scopeValue) }`，调 `buildNotificationUpdatePayload(formValues, { isAdmin, ownClassId })`：
     - `title` trim 后为空 -> 返回 `{ ok: false, errorKey: 'errorTitleRequired' }`，弹窗设 `setTitleError(true)` 并在标题 `FormField error` 显示 `t('errorTitleRequired')`（`submitError` 保持 null）。
     - 非 admin 且 `ownClassId === null` -> 返回 `{ ok: false, errorKey: 'errorOwnClassRequired' }`，弹窗设 `setTitleError(false)`、`setSubmitError(t('errorOwnClassRequired'))`，只显示在单一 `<Alert variant="error" data-testid="notification-form-error">` 中（与 `FormField error` 分离，同一文案绝不重复出现）。
     - 成功构建 body：`{ title: trim后字符串, content: trim后非空则原字符串否则''（编辑可清空）, priority: 归一化值, is_pinned: Boolean, class_id }`。注意与新建区分：`buildNotificationCreatePayload` 空正文输出 `null`，`buildNotificationUpdatePayload` 空正文输出 `''`。其中 admin 选“全校通知”（`form.classId` 为 null）时 `class_id` 输出 **`SCHOOL_WIDE_UPDATE_CLASS_SENTINEL`（`0`）**；admin 选某班输出该班 id；非 admin 恒为 `ownClassId`。
  4. 调 `updateNotification(notification.id, result.body)`（PUT `/notifications/{id}`）；成功 `toast.success(t('updateSuccess'))` -> `onOpenChange(false)` -> `try { await onSaved() } catch {}`（`onSaved` 即 `reloadCurrentPage` -> 按 `pageRef.current` 调 `loadList` 并收敛越界 `page`，重新拉列表用真实 `is_read` 与 `unread_count` 覆盖后端 PUT 响应硬编码的 `is_read: false`）；失败 `setSubmitError(resolveErrorMessage(error, t('saveFailed')))` 内联展示，弹窗保持打开，不 `toast.error`。
- 发布流（`publishButton` + 新建模式）：
  - `publishButton`（文案 `t('publishButton')`）只在 `isStaff` 时渲染在 `PageHeader` 的 `actions` 中（与未读徽标 `unread-count-badge`、全部已读按钮并排）；点击时 `if (!isStaff) return`、`setEditingNotification(null)`、`setFormOpen(true)`。
  - 弹窗标题为 `t('createDialogTitle')`（编辑为 `t('editDialogTitle')`）；范围 `FormField`（`scopeLabel`）的 `Select`：
    - admin：`disabled={false}`，第一个选项 `<option value="">{t('schoolScopeOption')}</option>`（“全校通知”），后面列出 `classes.map` 的班级选项。
    - 非 admin：`disabled={true}`，**没有空值（`value=""`）选项**（也没有“全校通知”选项）：`ownClassId !== null` 时仅一个 `<option value={ownClassId}>{ownClassName}</option>`，`ownClassId === null` 时没有任何选项；`FormField` 的 `hint` 相应显示 `ownClassOnlyHint`（“只能发布本班级通知”）或 `noOwnClassHint`（“当前账号未分配本班，无法发布班级通知”）。
  - 提交逻辑与编辑共用同一套 `result` 处理（`buildNotificationCreatePayload`），新建时 admin 选全校输出 `class_id: null`（**不是 0**，0 用于 PUT 更新哨兵），POST `/notifications`；成功 `toast.success(t('createSuccess'))` + 关闭 + `reloadCurrentPage()` 重拉列表（新发布的通知若未置顶且非最新页可能不在第 1 页，未读数会相应增加——因为发布者自己新建的通知默认尚未标已读）。
- 删除流（`handleDelete`）：
  - 按钮 `tc('delete')`（`variant="destructive"`）仅 `canManage(n)` 显示；`onClick` `event.stopPropagation()`；`handleDelete` 首行 `if (!canManage(item)) return`。
  - `await confirmDialog({ title: t('deleteConfirmTitle'), message: t('deleteConfirmMessage', { title: item.title }), confirmText: tc('confirm'), cancelText: tc('cancel'), danger: true })`；取消（`false`）直接 `return` 不发请求。
  - 确认后 `await deleteNotification(item.id)` -> `toast.success(tc('deleteSuccess'))` -> `await reloadCurrentPage()` 重拉最新页并收敛越界页码（同步刷新 `total`、`unread_count` 与分页）；失败写 `notification-page-error`（`deleteFailed` 兜底）。
- 删除后页码自动收敛（`reloadCurrentPage`）：捕获 `targetPage = pageRef.current` 调 `loadList`，返回后确认 `mountedRef.current` 且 `pageRef.current === targetPage`，计算 `maxPage = Math.max(1, Math.ceil(res.total / PAGE_SIZE))`：若 `targetPage > maxPage` 则 `setPage(maxPage)`；否则若 `targetPage > 1 && res.data.length === 0 && res.total > 0` 则 `setPage(Math.max(1, targetPage - 1))`。**只 `setPage` 不手动重拉新页**，由 `[page, loadList]` effect 恰好发起一次新页请求。因此第 2 页删最后一条（total 21→20）会自动回到第 1 页并显示数据，绝不进入 `totalPages=1` 且上一页/下一页全禁用的空页死锁；mutation `/read` 或 `await` 期间用户已翻页时，`pageRef.current` 也保证按用户当前页重拉。
- 表单提交与弹窗按钮约定：
  - `NotificationFormDialog` 使用 `<Dialog onSubmit={...} footer={...}>`：UI 组件会包 `<form onSubmit={preventDefault}>`，因此 footer 提交按钮显式 `type="submit"`（带 `loading={submitting}`），取消按钮显式 `type="button"` 且文案 `tc('cancel')`（`disabled={submitting}`）。**取消按钮绝不用 `tc('close')`**，因为 `Dialog` 头部固定渲染 `aria-label = common:close`（“关闭”）的 X 按钮。
  - 纯详情 `Dialog` **不传 footer**，直接复用头部 X 按钮关闭；`onOpenChange` 里在 `open === false` 时同时 `setDetailItem(null)` 清理详情数据。
  - Radix modal Dialog 打开时背景容器会被加上 `aria-hidden="true"`：测试在弹窗打开期间要查背景表格/行时需用 `screen.getByRole('table', { hidden: true })`（已在测试 helper `rowFor` 中处理）。

## 7. 跨模块依赖

- HTTP 与登录态：`apps/web/src/app/apiClient.ts`（`apiClient`）；`apps/web/src/app/authStore.ts`（`useAuthStore` 的 `isAdmin`、`isClassTeacher`、`isTeacher`、`userInfo`）。只读订阅，不修改 store 结构。
- 路由与页面访问控制：`apps/web/src/app/router.tsx`（`ROUTE_MODULE_PATHS` 懒加载映射）、`apps/web/src/app/navigation.ts`（`PAGE_REGISTRY`、`PROTECTED_ROUTE_PATHS`、`ROUTE_TITLES`）、`apps/web/src/app/guards.ts`（`routeAccessDecision` 与 `page_access` 隐藏配置）。页面本身不使用 `useSearchParams`。
- UI 组件库：`@teacher-desk/ui`（`packages/ui/src/`）的 `PageHeader`、`Badge`、`Button`、`Select`、`Switch`、`Table`/`THead`/`TBody`/`TR`/`TH`/`TD`、`Pagination`、`Dialog`、`FormField`、`Input`、`Textarea`、`Alert`、`confirmDialog`、`toast`。
- i18n 与日期格式化：`react-i18next` 的 `useTranslation('notifications')` 与 `useTranslation('common')`；`@teacher-desk/i18n` 的 `formatDateTime`（实现在 `packages/i18n/src/format.ts`）；`packages/i18n/src/i18n.ts` 的 `import.meta.glob` 自动聚合 `packages/i18n/src/locales/zh-CN/notifications.json` 与 `packages/i18n/src/locales/en-US/notifications.json` 注册 namespace `notifications`。
- 跨域后端接口（只读，经本切片 `api.ts`）：`GET /classes`（后端 `app/modules/classes/router.py`）。不 import `features/classes/**` 的任何文件。
- 后端契约文件（只读参考）：`app/modules/notifications/router.py`、`app/modules/notifications/schemas.py`、`app/modules/notifications/models.py`、`app/core/permissions.py`、`app/core/security.py`（`get_current_active_user`）。
- 测试基础设施：`tests/frontend/setup.tsx` 的 `renderWithProviders`。

## 8. 测试与验收

- 严格 Vitest 命令（单线程、关闭文件并行，**禁止裸 `vitest run`**）：
  ```bash
  npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/notifications/locales.test.ts apps/web/src/features/notifications/notificationsLogic.test.ts apps/web/src/features/notifications/api.test.ts apps/web/src/features/notifications/NotificationsPage.test.tsx
  ```
  本切片实际结果（Review Fix Round 1 后复跑实测）：**4 个测试文件全部通过，34 个用例通过**（`NotificationsPage.test.tsx` 20、`notificationsLogic.test.ts` 7、`locales.test.ts` 4、`api.test.ts` 3）。全 Task 13 合并 GREEN 为 **13 文件 / 123 用例全部通过、exit 0、0 `act(...)` 警告、0 unhandled rejection**（日志见 `.cache/task13-fix1-green.txt`）。
- i18n 静态检查：`node scripts/i18n_check.mjs --scope apps/web/src/features/notifications` -> `[i18n:check] Checked 6 source files: OK (0 violations)`（`NotificationsPage.tsx`、`NotificationFormDialog.tsx`、`api.ts`、`notificationsLogic.ts`、`types.ts`、`errorDetail.ts` 共 6 个源文件）。
- 类型检查：`npx tsc -p tsconfig.json --noEmit` 退出码 0。
- 测试注意事项（后续维护避免踩坑）：
  - 在已渲染页面挂载期间调用 `useAuthStore.setState`（例如测试中切换 `seedAuth` 模拟换账号）必须用 `act(() => { ... })` 包裹（从 `@testing-library/react` 导入 `act`），否则 React 会输出 `An update to NotificationsPage inside a test was not wrapped in act(...)` 警告，破坏 GREEN 日志 0 警告的验收要求。
  - 测试 `t` helper 需转发 ICU 参数：`const t = (key: string, vars?: Record<string, string | number>) => String(vars ? i18n.t(\`notifications:${key}\`, vars) : i18n.t(\`notifications:${key}\`))`，以支持 `unreadCountBadge` 的 `{count}` 断言，并满足 i18next 类型重载。
  - 详情弹窗打开后背景表格被 Radix 标记 `aria-hidden`，测试 helper `rowFor` 使用 `screen.getByRole('table', { hidden: true })` 定位表格；行内定位按钮用 `within(row)`。
  - `locales.test.ts` 额外断言英文不含复数后缀（如 `_one`/`_other` 这类 key 后缀模式）与裸 key 值，因此新增文案统一用普通 ICU `{count}` 变量，不要写 i18next 复数后缀 key。

## 9. 常见修改指南

- 修改优先级标签或新增优先级：先确认后端 `NotificationCreate.priority` 与前端类型 `NotificationPriority` 是否扩展；改 `notificationsLogic.ts` 的 `PRIORITY_META`、`NotificationFormDialog` 优先级 `Select` 的 `<option>` 列表与两份 locale JSON 的 `priority*` key；补充 `notificationsLogic.test.ts` 与 `locales.test.ts`（动态 key 注册断言）。
- 调整编辑/删除权限规则（例如班主任也能改本班所有通知）：前后端必须同步改——前端改 `notificationsLogic.ts` 的 `canManageNotification`（所有按钮显隐、`handleEdit`/`handleDelete` 守卫都走它，只需改这一处）与 `notificationsLogic.test.ts` / `NotificationsPage.test.tsx`；后端需同步改 `router.py` 里 `update_notification` / `delete_notification` 的 `notification.created_by != current_user.id` 检查，否则前端放行后会被后端 403 拒绝（此时 403 `detail` 会在 `notification-page-error` 内联展示）。
- 若后端修复了 `PUT` 全校范围改 `class_id` 的写法（让 `null` 也能清空班级，或改用显式 `clear_class` 字段）：同步修改 `notificationsLogic.ts` 的 `SCHOOL_WIDE_UPDATE_CLASS_SENTINEL` 与 `buildNotificationUpdatePayload`，以及 `notificationsLogic.test.ts` 和 `NotificationsPage.test.tsx` 中关于 `class_id: 0` 的断言。同理若后端 `PUT` 响应不再硬编码 `is_read: false`，前端“保存后重拉列表”的行为也建议保留（可同时刷新 `updated_at`、排序位置和他人/其他页数据）。
- 若后端给 `GET /notifications` 增加了服务端范围/已读筛选参数（如 `class_id` / `is_read`）：才能移除 `currentPageFilterHint` 提示并把 `scopeFilter`/`readFilter` 移入 `listNotifications` 的 query（注意改动 `api.ts` 参数序列化并在变更筛选时重置 `page=1`）。在此之前，**不要**擅自把筛选塞进 query（后端会忽略未声明参数，造成“看起来筛选了其实只过滤了当前页却以为跨页生效”的错觉）。
- 新增文案 key：在 `packages/i18n/src/locales/zh-CN/notifications.json` 与 `en-US/notifications.json` 同步添加扁平 key（当前各 **55** 个），ICU 参数签名一致、英文无汉字无撇号无 `$t`；运行 `locales.test.ts` 与 `node scripts/i18n_check.mjs --scope apps/web/src/features/notifications`。
- 改表格行结构或按钮文案：注意标题 `<button>` 内**只放 `{n.title}`**（置顶 Badge 与未读圆点都放在它旁边作为兄弟节点），这样按标题文本查找按钮/元素的测试与辅助技术都稳定；通用按钮继续用 `tc('edit')`/`tc('delete')` 保证与 `common` 一致。

## 10. 已知边界

- **范围与已读筛选只作用于当前页**：后端列表接口只有 `page`/`page_size` 参数，前端 `filterNotifications` 只在当前 20 条数据内过滤。因此筛选后 `Pagination` 的总页数（由后端 `total` 决定）不会变小，切到其他页看到的是该页中符合筛选的子集（可能为空并显示 `tc('empty')`）。页面已通过 `currentPageFilterHint` 向用户明示这一点。
- **`unread_count` 是全可见范围口径且依赖列表请求刷新**：页头未读徽标只在 `loadList` 成功后更新（翻页、查看未读、标已读、全部已读、增删改保存后都会触发 `loadList`）；若用户停留在页面不动，其他教师新发布的通知不会实时推送（无 WebSocket/SSE 轮询机制），需手动翻页或执行一次操作刷新列表。筛选为“仅未读”时标已读某项后重拉当前页，该项会从当前筛选结果中消失而总未读数减少，属预期行为。
- **非 admin 编辑自己发布的历史全校通知会被归为本班（数据口径边界，非越权风险）**：如果数据库里存在某非 admin 用户创建但 `class_id` 为 `null` 的历史通知（旧版 bug 可能产生），本前端非 admin 编辑该通知时 `class_id` 会被强制改为其本班 `ownClassId`（因为非 admin 不允许维护全校范围）。非 admin 无本班时编辑/发布都会被 `errorOwnClassRequired` 拦截。**后端权限已加固**：后端 `POST` 强制非 admin `class_id == current_user.class_id`，`PUT` 对显式传 `class_id` 的非 admin 同样强制等于本班（`null`/`0`/他班均 403），所以直接调 API 绕过前端也不再能越权发布他班或把通知改成全校（后端 `is_staff`、`created_by` 校验与 `class_id` 校验都在服务端生效）。前端 `ownClassId` 强制是双保险。后端 `PUT` 响应硬编码 `is_read: false` 仍存在，保存后重拉列表的适配必须保留。
- **PUT 只有传 `null` 才跳过 `content` 更新，传 `''` 可清空（已按此实现）**：后端 `update_notification` 用 `if data.content is not None:` 判断，`''` 满足 `is not None` 会真实写入空串清空正文；只有显式传 `null`（如绕过前端直接调 API 传 `null`）才会保留旧值。前端 `buildNotificationUpdatePayload` 已把空/纯空白正文序列化为 `''`，所以用户在编辑弹窗清空正文保存即可真正清空；新建空正文仍存 `null`（`buildNotificationCreatePayload`）。
- **`class_id: 0` 哨兵仅限 PUT 更新**：新建时若误把全校 `class_id` 传 `0`，后端 `if data.class_id:` 为假会落成 `None`（碰巧也是全校），但语义不规范；`buildNotificationCreatePayload` 明确输出 `null`，`buildNotificationUpdatePayload` 才输出 `0`，两者不要混用。
- **删除/全部已读/归档类操作无乐观更新**：所有写操作都是等接口成功后再经 `reloadCurrentPage()`（`pageRef.current`）重拉，网络慢时按钮在 `markingAll`/`submitting` 期间有 loading/disabled，但列表行数据短暂保持旧状态直到刷新完成；单条已读按钮未加独立 `pending` 锁，极快连点会发出多次幂等的 `/read` POST（后端幂等 upsert，不会产生脏数据，由 `listSeqRef` 保证最终界面只反映最新一次列表响应）。
- **服务端分页页码在写操作后自动收敛（原“点上一页即可恢复”描述已更正删除）**：删除、查看未读后标已读、单条/全部已读、编辑/发布保存后都走 `reloadCurrentPage()`，基于最新 `total` 计算 `maxPage` 并把越界 `page` `setPage(maxPage)`（由 `[page]` effect 拉新页），因此不会因删光第 2 页最后一条而停在空页死锁（共享 `Pagination.tsx` 未改动，且 `totalPages=1` 时其“上一页”按钮本来就 disabled，旧“点上一页恢复”说法不成立）。注意：本地 `scopeFilter`/`readFilter` 筛选仍只过滤当前已加载页（见上一条边界），若因本地筛选条件在当前页无匹配项而显示空态 `tc('empty')`，分页器本身仍按后端 `total` 工作，属客户端筛选口径而非页码越界死锁。
- **分页每页条数固定 20**：`Pagination` 的 `pageSize` 固定 `PAGE_SIZE = 20`，不提供每页条数切换器（旧版支持 10/20/50/100，但后端 `page_size` 1–100 均支持，需要时可在 `Pagination` 上补 `onPageSizeChange`）。
- **范围列显示具体班级名的兜底边界**：列表与详情的范围徽标已通过 `scopeText` 优先显示 `class_name`、再用 `/classes` 返回的 `classes` 字典按 `class_id` 查找名称；只有在后端未返回 `class_name`（null）且 `classes` 中也找不到该 `class_id` 的极端情况下，才会回退显示笼统的 `t('classScopeBadge')`（“班级”）。正常情况下 admin 与非 admin 都能直接看到具体班级名（全校通知显示 `schoolScopeBadge`“全校”）。
