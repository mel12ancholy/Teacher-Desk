# 学生管理模块（students）

## 1. 职责与边界

- 职责：维护学生档案（姓名、班级内唯一学号、性别、班级、电话、家长电话、地址），提供学生分页查询、高级筛选与本地已保存筛选条件、新增/编辑/单个删除/批量删除、Excel/CSV 批量导入与结果明细导出、学生名单导出，以及家长查询码（家长码）的单个生成/复制/重置/吊销与批量生成。
- 前端职责：管理列表与表单状态，组合共享 UI 组件与 4 个学生业务弹窗，按教职工身份控制家长码操作入口；中文 Excel 表头、示例数据、sheet 名、文件名作为固定导入导出协议集中在 `excelSchema.ts`，界面提示文案走 `students` 命名空间 i18n。
- 后端职责：按 `get_accessible_class_ids` 限定可访问班级范围；按班级可访问性校验学生增删改查；保证 `(class_id, student_no)` 数据库唯一约束并在冲突时返回 400 `该班级中学号已存在`；删除学生时在同一事务中级联清理其成绩、考勤、操行、座位与积分数据；批量导入接口逐条处理并汇总成功/失败/重复计数与 `failed_data`；家长码接口校验教职工身份（`is_staff`）与班级归属。
- 不负责：班级字典本身的增删改（归 `docs/features/classes/README.md`，本模块只读取班级下拉）；任课教师字典（归 `docs/features/teachers/README.md`）；家长端凭码查询成绩/作业/通知的验证、限流与统计逻辑（归 `parent` 后端模块与家长端应用，见 `docs/features/parent/README.md`）；系统登录账号管理（归 users 模块）。学生记录上的 `teacher_id` 指向 `users.id`，不是 `teachers.id`。

## 2. 入口与角色

- 前端路由：`/students`，在 `apps/web/src/app/router.tsx` 的 `ROUTE_MODULE_PATHS` 中映射到懒加载页面 `../features/students/StudentsPage.tsx`，默认导出组件为 `export default function StudentsPage()`。
- 菜单入口：`apps/web/src/app/navigation.ts` 的 `PAGE_REGISTRY` 中 `/students` 配置 `inMenu: true, adminOnly: false`（标题 key `layout:menuStudents`），不在 `ADMIN_REQUIRED_PATHS` 中。
- 路由守卫：属于 `PROTECTED_ROUTE_PATHS`。`apps/web/src/app/guards.ts` 的 `routeAccessDecision` 要求已登录（未登录跳 `/login`）；若页面访问配置已加载且 `/students` 位于当前用户 `hiddenPages` 中则重定向到 `/dashboard`。`hiddenPages` 来源于后端页面访问配置（page_access 领域，经登录态与 `apiClient` 的会话缓存管理）。
- 数据范围（所有角色共用后端规则，`app/core/dependencies.py` 的 `get_accessible_class_ids`）：
  - 管理员（`is_admin`）：可访问全部班级。
  - 非管理员但 `user.class_id` 非空（如班主任或绑定班级的任课教师）：可访问班级仅为 `[user.class_id]`。请求其他 `class_id` 列表返回 403 `无权访问该班级`；访问/修改/删除其他班学生返回 403；移动学生到无权限班级返回 403 `无权移动到该班级`。
  - 非管理员且 `user.class_id` 为空：可访问班级列表为 `[]`（列表为空，向任何班级新增学生返回 403 `无权在该班级添加学生`）。
- 前端按钮可见性（`StudentsPage.tsx` 中 `isStaff = isAdmin || isClassTeacher || isTeacher`，三个布尔值分别订阅自 `useAuthStore`）：

| 功能入口 | `isStaff`（管理员 / 班主任 / 任课教师） | 非 `isStaff`（但路由与页面访问配置允许进入） |
|---|---|---|
| 顶部「新增学生」「批量导入」「导出学生」 | 显示 | 显示（后端再按可访问班级鉴权） |
| 顶部「批量修改 (N)」「批量删除 (N)」 | 显示，未选中学生时 `disabled` | 显示，未选中学生时同样 `disabled` |
| 顶部「批量生成家长码」 | 显示，未选中学生时 `disabled` 且 `batchCodeLoading` 时 `loading` | **隐藏**（后端对应接口也会返回 403 `只有教师可以操作`） |
| 行内「编辑」「删除」 | 显示 | 显示（后端按学生所在班级是否可访问鉴权） |
| 行内家长码「生成家长码」 | 显示，仅当 `isStaff && !row.parent_code` | **隐藏** |
| 行内家长码「重置」（`common:reset`）与「吊销」（`revokeParentCode`） | 显示，仅当 `isStaff && row.parent_code` | **隐藏** |
| 家长码列本身（显示码按钮或「未生成」徽标）与点击复制 | 显示 | 显示（点击复制也开放） |

- 后端家长码三个写接口均独立执行 `if not is_staff(current_user): raise HTTPException(403, '只有教师可以操作')`，前端隐藏不是唯一防线。`is_staff` 定义见 `app/core/permissions.py`（角色字符串 trim + 小写后属于 `admin/class_teacher/teacher`）。

## 3. 代码地图

前端生产文件（均在 `apps/web/src/features/students/` 下）：

- `StudentsPage.tsx`：默认导出页面组件 `StudentsPage`；包含筛选状态（草稿 `filterForm` 与已生效 `appliedClassId`/`appliedName`）、分页、行选择、保存条件、家长码操作、单个/批量删除、名单导出以及 4 个弹窗的挂载与回调。
- `api.ts`：本 feature 全部 HTTP 调用唯一出口（从 `@web/app/apiClient` 导入 `apiClient`）。导出 `listClasses`、`listStudents`、`getStudent`、`createStudent`、`updateStudent`、`deleteStudent`、`batchCreateStudents`、`generateParentCode`、`batchGenerateParentCodes`、`revokeParentCode`。
- `types.ts`：类型定义 `GenderValue`、`ClassItem`、`Student`、`StudentPayload`、`StudentUpdatePayload`、`StudentListParams`、`StudentListResponse`、`BatchImportStudentItem`、`FailedImportItem`、`ImportResult`、`GenerateParentCodeResponse`、`BatchGenerateCodesResponse`、`StudentFilterForm`、`SavedStudentSearch`。
- `excelSchema.ts`：中文 Excel 协议常量与纯函数（检查器 `scripts/i18n_check.mjs` 的 `isWhitelistedFile` 按文件名 `excelSchema.ts` 将该文件列入白名单豁免源码扫描）。导出：
  - 常量：`STUDENT_IMPORT_HEADERS`、`STUDENT_IMPORT_TEMPLATE_ROWS`、`STUDENT_IMPORT_TEMPLATE_FILENAME`、`STUDENT_IMPORT_SHEET_NAME`、`STUDENT_EXPORT_HEADERS`、`STUDENT_EXPORT_SHEET_NAME`、`STUDENT_FAILED_EXPORT_HEADERS`、`STUDENT_FAILED_EXPORT_FILENAME`、`STUDENT_FAILED_EXPORT_SHEET_NAME`。
  - 函数与类型：`parseExcelObjectRows`、`parseCsvImportBuffer`、`readCsvImportFile`、`buildBatchImportPayload`、`buildStudentExportRows`、`studentExportFilename`、`buildFailedExportRows`，类型 `ParsedImportStudent`、`ParseExcelResult`。其中 `parseCsvImportBuffer` 与 `readCsvImportFile` 只处理 CSV 文件（编码嗅探与字符串保真解析），不涉及 React 状态。
- `batchEdit.ts`：`BatchEditFormValues` 类型与 `buildBatchUpdatePayload`（批量修改非空字段挑选规则）。
- `validation.ts`：`validateStudentForm` 与类型 `StudentFormErrorKey`、`StudentFormErrorKeys`（返回 i18n key 名而非硬编码文案）。
- `savedSearches.ts`：`STUDENT_SEARCHES_STORAGE_KEY = 'studentSearches'`、`readSavedSearches`、`writeSavedSearches`。
- `errorDetail.ts`：`extractErrorDetail(error): string | null`（提取非空字符串 `response.data.detail`）。

前端弹窗（`components/` 子目录，均同时提供 named export 与 default export）：

- `components/StudentFormDialog.tsx`：`StudentFormDialog`（props：`open, onOpenChange, isEdit, student, classes, onSubmit`），内部调用 `validation.ts` 与 `errorDetail.ts`，自身不直接发 HTTP（通过 `await onSubmit(payload)` 交给页面）。
- `components/StudentBatchEditDialog.tsx`：`StudentBatchEditDialog`（props：`open, onOpenChange, classes, selectedStudents, onDone`）与 `BatchEditDoneResult` 类型；直接 import 上层 `../api` 的 `updateStudent` 循环提交。
- `components/StudentBatchImportDialog.tsx`：`StudentBatchImportDialog`（props：`open, onOpenChange, classes, onImported`）；非 `.csv` 文件使用 `@teacher-desk/shared` 的 `readExcelRows`，`.csv` 文件使用 `../excelSchema` 的 `readCsvImportFile`，模板下载用 `downloadExcel`，提交用 `../api` 的 `batchCreateStudents`；文件上传 `<Label htmlFor>` 与 `FileUpload id` 关联同一个 `useId()` 生成的 id。
- `components/ImportResultDialog.tsx`：`ImportResultDialog`（props：`open, onOpenChange, result`）；只负责结果展示与失败数据导出，不请求列表接口。

前端测试文件（同目录或 `components/` 下，共 9 个文件、84 个用例）：

- `api.test.ts`（11）、`excelSchema.test.ts`（11）、`logic.test.ts`（7）、`locales.test.ts`（5，覆盖 `classes/students/teachers` 三个命名空间的双语 parity、运行时格式化及 `listSeparator`/`rowError` 契约）、`StudentsPage.test.tsx`（20）。
- `components/StudentFormDialog.test.tsx`（7）、`components/StudentBatchEditDialog.test.tsx`（6）、`components/StudentBatchImportDialog.test.tsx`（12）、`components/ImportResultDialog.test.tsx`（5）。

后端与共享文件：

- `app/modules/students/router.py`、`schemas.py`、`models.py`：`/api/students` 路由、`Student*` schema 与 `Gender` 枚举、`Student` 模型（表 `students`）。
- `app/modules/parent/router.py`：`/api/parent` 下 3 个家长码管理接口（`generate_parent_code` 辅助函数生成 `secrets.token_hex(4).upper()` 的 8 位大写十六进制码）。
- `app/core/dependencies.py`（`get_accessible_class_ids`）、`app/core/permissions.py`（`is_staff`、`is_teacher`）。
- `packages/i18n/src/locales/zh-CN/students.json`、`packages/i18n/src/locales/en-US/students.json`：`students` 命名空间扁平词条（各 131 个 key；Review Fix Round 1 删除冗余列表专用的 `rowError`、新增分隔符 `listSeparator`，净变化为 0）。
- `packages/shared/src/excel.ts`：`readExcelRows`（读取首个 sheet 为 `Record<string, unknown>[]`，`sheet_to_json` 传 `{ defval: '' }`；本模块仅对非 `.csv` 文件调用）与 `downloadExcel`（二维数组生成 `.xlsx` 并触发浏览器下载，sheet 名清洗非法字符 `[:\\/?*[\]]` 并截断到 31 字符）。
- `packages/ui/src/components/`：`Dialog`、`FileUpload`、`FormField`、`RadioGroup`、`Input`、`Select`、`Textarea`、`Checkbox`、`Progress`、`Statistic`、`Badge`、`Alert`、`Table`、`Pagination`、`LoadingState`、`Label` 等。

## 4. API 表

`apiClient` 的 `baseURL` 为 `/api`（`apps/web/src/app/apiClient.ts`），请求自动携带 `Authorization: Bearer <token>`（从 `localStorage.getItem('token')` 读取）；超时时间 10 秒。`api.ts` 中函数路径不带 `/api`。下表为完整路径：

| 方法 | 完整路径 | 后端权限与数据范围 | 参数 / 请求体 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/classes` | 登录用户；返回 `get_accessible_class_ids` 内班级 | 无 | `ClassResponse[]`（前端取 `id/name`） | 401 |
| GET | `/api/students` | 登录用户；限定可访问班级；传 `class_id` 时须属于可访问范围 | query：`class_id?: int`、`name?: str`（`contains` 子串匹配）、`page: int = 20`（`ge=1`，默认 `1`）、`page_size: int = 20`（`1..1000`）。**后端不声明 `student_no/gender/phone` query 参数** | `{ total: number, data: StudentResponse[] }` | 401；403 `无权访问该班级`；422 分页越界 |
| POST | `/api/students` | 登录用户，且 `class_id` 在可访问范围内 | JSON `StudentCreate`：`{ name, student_no, gender: 'male'\|'female', phone?, parent_phone?, address?, class_id }`（前端总是发送完整 7 字段） | `StudentResponse`（含 `class_name`、`parent_code`、`teacher_id` 等） | 403 `无权在该班级添加学生`；400 `该班级中学号已存在`；422 参数非法 |
| GET | `/api/students/{student_id}` | 登录用户；学生所在班须在可访问范围内（先查学生再判班级权限） | 路径 `student_id: int` | `StudentResponse` | 404 `学生不存在`；403 `无权访问该学生` |
| PUT | `/api/students/{student_id}` | 登录用户；原班级须在可访问范围内；若改 `class_id` 目标班级也须在范围内 | JSON `StudentUpdate` 全字段可选：`{ name?, student_no?, gender?, phone?, parent_phone?, address?, class_id? }` | `StudentResponse` | 404 `学生不存在`；403 `无权修改该学生` 或 `无权移动到该班级`；400 `该班级中学号已存在` |
| DELETE | `/api/students/{student_id}` | 登录用户；学生所在班须在可访问范围内 | 路径 `student_id: int` | `{ "message": "学生删除成功" }` | 404 `学生不存在`；403 `无权删除该学生`；500 `删除学生失败: ...` |
| POST | `/api/students/batch` | 登录用户；逐条要求 `class_id` 属于可访问范围，不可访问行计入失败而不整批 403 | JSON 对象体 `{ "students": [ { name, student_no, gender?, phone?, parent_phone?, address?, class_id, ... } ] }`（后端同时兼容裸数组，前端固定发送 `{ students }`） | 正常 `{ success, failed, total, duplicate, names: string[], errors: string[], failed_data: [{ row, name, student_no, error }] }`；当解析后 `students_list` 为空（含 JSON 解析失败被捕获后）时返回 HTTP 200 的 `{ success: 0, failed: 0, names: [], errors: ['没有有效的学生数据'] }`（缺 `total/duplicate/failed_data` 字段；前端 `ImportResult` 类型声明 `total` 为必需，但导入弹窗与结果弹窗对此类分支通过 `?? 0` 等兜底处理，`ImportResultDialog` 的 `total` 也做了 `?? 0` 防御） | 非唯一约束类数据库提交异常重新抛出返回 500；若 `students` 数组元素为非 dict 原始值，后端非 dict 分支误调 `.get()` 会触发未捕获异常返回 500 |
| POST | `/api/parent/students/{student_id}/generate-code` | 教职工 `is_staff` + 学生所在班在可访问范围 | 路径 `student_id: int`；JSON body `{}`（前端传空对象 `{}`） | `{ student_id, student_name, parent_code, expires_at }` | 403 `只有教师可以操作` 或 `只能操作自己班级的学生`；404 `学生不存在` |
| POST | `/api/parent/students/batch-generate-codes` | 教职工 `is_staff`；逐生过滤，跳过不存在或不在可访问班级的 ID（不报错） | JSON **裸数组**：`[1, 2]`（**不是** `{ student_ids: [...] }`） | `{ generated_count: number, students: [{ student_id, student_name, parent_code }] }`（无 `expires_at` 字段） | 403 `只有教师可以操作`；422 body 非整数数组 |
| DELETE | `/api/parent/students/{student_id}/revoke-code` | 教职工 `is_staff` + 学生所在班在可访问范围 | 路径 `student_id: int` | `{ "message": "家长码已撤销" }` | 403 `只有教师可以操作` 或 `只能操作自己班级的学生`；404 `学生不存在` |

补充说明：

- 前端 `api.ts` 中 `listStudents(params)` 原样透传 `{ params }`，不做键值清洗。因此页面初次/重置查询传 `{ class_id: null, name: '', page: 1, page_size: 20 }`（axios 序列化时 `null` 与 `undefined` query 参数会被忽略，`name=''` 作为空串参数处理），导出时传 `{ class_id: appliedClassId || undefined, page: 1, page_size: 1000 }`（`undefined` 被 axios 省略）。`api.test.ts` 专门断言这两种原样透传形态。
- 学生 `POST` / `PUT` 新建与更新成功时，后端把 `teacher_id` 设为 `current_user.id`（仅当 `is_teacher(current_user)` 为真，即纯 `teacher` 角色；管理员和 `class_teacher` 新建学生时 `teacher_id` 为 `None`），更新接口不修改 `teacher_id`（schema `StudentUpdate` 也不含该字段）。
- `PUT /api/students/{id}` 的 `StudentUpdate` 中字段只有 `is not None` 才会覆盖原值，因此 `null` 不会清空字符串列（传空字符串 `''` 才会写成空串）。批量修改工具 `buildBatchUpdatePayload` 正是利用这一点：空串 `''` 会被跳过（表示不修改），而非空字符串会发送给后端覆盖。

## 5. 数据模型与口径

### 5.1 数据库表与 ORM

`Student`（`app/modules/students/models.py`，表 `students`）：

| 列 | 类型 / 约束 | 说明 |
|---|---|---|
| `id` | `Integer` PK, index | 学生主键 |
| `name` | `String`, 非空 | 姓名（后端 schema 只要求 `str`，不强制 trim；前端校验 `trim()` 非空但提交原值） |
| `student_no` | `String`, index，可空列定义但业务必填 | 学号；与 `class_id` 组成唯一约束 `uq_student_class_no`（`UniqueConstraint('class_id', 'student_no', name='uq_student_class_no')`），即**班级内学号唯一，跨班级可重复** |
| `gender` | `SQLEnum(Gender)` | Python 枚举 `Gender`（`app/modules/students/models.py` 与 `schemas.py` 各自定义同值 `str, Enum`：`MALE='male'`, `FEMALE='female'`） |
| `phone` | `String`, nullable | 学生电话 |
| `parent_phone` | `String`, nullable | 家长电话 |
| `address` | `String`, nullable | 地址 |
| `class_id` | `Integer`, `ForeignKey("classes.id")`, 非空 | 所属班级 |
| `teacher_id` | `Integer`, `ForeignKey("users.id")`, nullable | 关联登录用户（教师账号），不是 `teachers` 表 ID |
| `parent_code` | `String`, unique=True, nullable, index | 家长码（全局唯一可空列） |
| `parent_code_expires` | `DateTime(timezone=True)`, nullable | 家长码到期时间；生成/批量生成时设为 `datetime.now() + timedelta(days=365)`（365 天） |
| `created_at` | `DateTime(timezone=True)`, server_default `func.now()` | 创建时间 |

关系：`class_obj`（`Class`）、`teacher`（`User`）、`scores`（`Score`）、`attendances`（`Attendance`）。`StudentResponse` 额外携带非表列字段 `class_name`（后端查询 `Class` 后填充，班级不存在时为 `None`）与 `parent_code`。后端 `StudentResponse` 还包含 `teacher_id` 字段，但 `parent_code_expires` **不在** `StudentResponse` 中（前端无法从列表接口读取到期时间，只有生成/重置接口返回 `expires_at`）。

删除级联口径（`app/modules/students/router.py` `delete_student` 同一事务）：依次物理删除该生的 `DetailConductScore`、`SummaryConductScore`、`SeatingChart`、`PointExchange`、`PointRecord`、`StudentPoint`、`Attendance`、`Score`，再删除 `Student`；异常整体 rollback 并抛 500。因此前端删除确认文案明确警告「将同时清除其成绩、考勤、超行分、座位与积分数据，操作不可恢复！」。

### 5.2 前端类型与状态口径

- `Student`（`types.ts`）：必需字段 `id/name/student_no/gender/class_id`；`class_name/phone/parent_phone/address/teacher_id/parent_code` 允许 `null` 或缺省，`created_at` 可选字符串（便于测试精简夹具，后端 `StudentResponse` 正常总是返回 `created_at` 与 `teacher_id`）。
- `StudentPayload`：`{ name: string; student_no: string; gender: string; class_id: number; phone: string; parent_phone: string; address: string }`（7 字段全字符串除 `class_id`）；`StudentUpdatePayload = Partial<StudentPayload>`。
- `StudentFilterForm`：`{ class_id: number | null, name: string, student_no: string, gender: string, phone: string }`；默认值 `DEFAULT_FILTER` 为 `{ class_id: null, name: '', student_no: '', gender: '', phone: '' }`。
- `ImportResult`：`{ total: number, success: number, failed: number, duplicate?: number, names?: string[], errors?: string[], failed_data?: FailedImportItem[] }`；`FailedImportItem` 为 `{ row: number, name: string, student_no: string, error: string }`。
- 家长码格式：后端 `generate_parent_code()` 返回 `secrets.token_hex(4).upper()`，即 **8 位大写十六进制字符**（字符集 `0-9A-F`，如 `A1B2C3D4`）；生成与重置调用同一函数覆盖 `student.parent_code` 并刷新 `parent_code_expires`。家长码有效性、过期判断 `_code_expired` 与限流验证归家长端接口（`app/modules/parent/router.py` 的 `/verify/{parent_code}` 等，文档见 `docs/features/parent/README.md`）。

### 5.3 批量导入后端判定口径（`/api/students/batch`）

后端 `create_students_batch` 读取原始 request body 并尝试 UTF-8（去 `\x00`/BOM `\ufeff`），含乱码特征时再尝试 GBK 解码后 `json.loads`；兼容 `{ students: [...] }` 或裸数组。对 `students_list` 逐条处理（循环下标 `i` 从 0 开始）：

1. 元素非 dict：`error='数据格式错误'`。
2. `class_id` 转 `int` 失败：`error='班级ID格式错误'`。
3. `class_id` 不在当前用户可访问班级集合内：`error='无权在该班级添加学生'`。
4. `student_no` 转字符串并 strip 后为空：`error='学号不能为空，请补全后重新导入'`。
5. 本批次内存集合 `batch_seen` 已含 `(class_id, student_no)`：`error='学号在本批次中重复'`，`duplicate_count += 1`（内存集合解决 `autoflush=False` 下本批未提交记录查重不可见的问题）。
6. 数据库该班已存在同学号学生：`error='学号已存在'`，`duplicate_count += 1`。
7. 其余加入 session（`gender` 默认 `'male'`，`phone/parent_phone/address` 默认 `''`，`teacher_id` 按纯教师角色写入 `current_user.id`），成功姓名放入 `results`。
8. 最后统一 `db.commit()`；若提交触发唯一约束类异常则整批 rollback 并返回 `success: 0, failed: len(students_list)` 及提示本批已全部回滚的 `errors`；非唯一约束异常重新抛出。

## 6. 前端交互与状态流

### 6.1 列表加载、筛选与分页

- 挂载初始化：`useEffect` 执行一次 `loadStudents({ class_id: null, name: '', page: 1, page_size: 20 })`，并异步调用 `listClasses()` 后将 `Boolean(c?.id)` 为真的项写入 `classes`（供高级筛选、表单、批量导入、批量修改下拉复用）。`listClasses` 失败不阻塞学生列表展示（全局拦截器已弹错误 toast）。
- 显式参数加载：`loadStudents(params: StudentListParams)` 用 `useCallback([t])` 包装，所有触发点（分页、改每页条数、应用筛选、重置筛选、加载已保存条件、增删改/导入/批量修改完成回调）都显式构造参数对象调用它，不用 `useEffect` 监听筛选变量重复发请求，避免闭包旧值或双重请求。
  - 已生效查询条件由 `appliedClassId`（`number | null`）与 `appliedName`（`string`）记录，分页 `page`（初始 1）与 `pageSize`（初始 20）单独维护；`reloadCurrentPage()` 用 `{ class_id: appliedClassId, name: appliedName, page, page_size: pageSize }` 重载当前页。
  - 分页组件 `Pagination` 配置 `pageSizeOptions={[10, 20, 50]}`：`onPageChange(nextPage)` 先执行 `setSelectedIds([])` 清空选择，再更新 `page` 并按新页码请求；`onPageSizeChange(nextSize)` 同样先执行 `setSelectedIds([])`，再更新 `pageSize`、把页码重置为 1 并请求（单页选择口径，避免跨页残留 id）。
- 高级筛选展开/收起：`showAdvancedFilter` 默认 `false`；切换按钮 `aria-expanded={showAdvancedFilter}`，文案在 `expandFilter`（展开高级筛选）与 `collapseFilter`（收起筛选）间切换。
- 展开区内 5 个 `FormField`（label 依次为 `className` 班级、`name` 姓名、`studentNo` 学号、`gender` 性别、`phone` 电话）：
  - 班级：`Select`，`value` 为 `filterForm.class_id ?? ''`，清空时设 `null`，选中时 `Number(e.target.value)`。
  - 性别：`Select`，值为 `''`（占位 `allGenderPlaceholder`）、`'male'`、`'female'`，显示文案走 `genderMale/genderFemale`。
  - 姓名、学号、电话：`Input` 受控绑定字符串。
- 三个操作按钮：
  - `筛选`（`applyFilterButton`）：把草稿中的 `filterForm.class_id`、`filterForm.name` 写入 `appliedClassId/appliedName`，`page` 归 1，清空 `selectedIds`，立即以 `{ class_id: filterForm.class_id, name: filterForm.name, page: 1, page_size: pageSize }` 请求。
  - `重置筛选`（i18n key `resetFilterButton`，中文值 `'重置筛选'`）：将 `filterForm` 恢复 `DEFAULT_FILTER`、清空已生效条件与选择、`page` 归 1 并请求，**保留当前 `pageSize`**。文案特意与行内家长码「重置」按钮（`common:reset`，中文 `'重置'`）区分开，避免同名按钮歧义。
  - `保存条件`（`saveFilterButton`）：`disabled={!hasFilterCondition}`（`hasFilterCondition = activeFilterCount > 0`）。
- 筛选计数徽标：`activeFilterCount` 对 `filterForm` 的 5 个值执行 `.filter(Boolean).length`，大于 0 时在展开按钮旁显示 `Badge`：`t('activeFilterCountText', { count: activeFilterCount })`（locale 值为 `{count, plural, other {已设置 # 个筛选条件}}`，输出如「已设置 2 个筛选条件」）。
- **重要口径（与旧版一致）**：草稿 `filterForm.student_no`、`filterForm.gender`、`filterForm.phone` 只参与计数徽标、`hasFilterCondition` 与保存条件，**不会发送给后端**；`GET /api/students` 后端也只接收 `class_id/name/page/page_size`。同时 `activeFilterCount` 统计的是草稿 `filterForm`（用户一改控件就会变化），而列表数据只有在点击「筛选」或加载已保存条件后才按 `class_id/name` 刷新。详见第 10 节。
- 加载与空态：`loading && students.length === 0` 显示 `LoadingState`；`!loading && students.length === 0` 在表格末尾渲染 `colSpan={10}` 的空提示行（`t('common:empty')`）。URL query 不承载筛选参数。

### 6.2 已保存筛选条件（localStorage）

- 存储 key：`STUDENT_SEARCHES_STORAGE_KEY = 'studentSearches'`（与旧版完全一致，是全局 key，不按用户或班级隔离）。
- 数据结构：JSON 字符串数组，元素类型 `SavedStudentSearch`：

```json
[
  {
    "name": "搜索条件 1",
    "filters": {
      "class_id": 1,
      "name": "张",
      "student_no": "",
      "gender": "",
      "phone": ""
    },
    "timestamp": 1767000000000
  }
]
```

- 读写与容错（`savedSearches.ts`）：
  - `readSavedSearches` 在组件 `useState` 初始化时调用一次；读取异常、无数据、非数组 JSON 均安全返回 `[]`（不抛错也不 `console.error`），并过滤掉非对象/数组/null 元素；不深度校验 `filters` 子字段（加载时用 `{ ...DEFAULT_FILTER, ...search.filters }` 合并兜底）。
  - `writeSavedSearches` 用 `JSON.stringify` 覆盖写 `localStorage.setItem`；写满配额或隐私模式异常被静默捕获（内存 state 已更新），空数组也正常写入 `'[]'`。
- 保存流程（`handleSaveSearchCondition`）：无条件时仅 `toast.warning(t('setFilterFirstWarning'))`；有条件时调 `promptDialog({ title: t('saveFilterTitle'), message: t('saveFilterMessage'), defaultValue: t('defaultSearchName', { index: savedSearches.length + 1 }), confirmText: t('common:save'), cancelText: t('common:cancel') })`（默认名称 `'搜索条件 {index}'`）。返回 `null`/`undefined`（取消）不保存；确认后追加 `{ name: value, filters: { ...filterForm }, timestamp: Date.now() }`，同步更新 state、写 localStorage 并 `toast.success(t('filterSaved'))`。
- 已保存条件区渲染在高级筛选折叠区**外部**（收起高级筛选时依然可见），仅当 `savedSearches.length > 0` 显示。每项包含两个按钮：
  - 应用按钮：文本为 `search.name || t('defaultSavedSearchLabel', { index: index + 1 })`（空名称回退 `'条件 {index}'`）。点击后合并默认值到 `filterForm`、更新 `appliedClassId/appliedName`、页码归 1、清空选择并立即按新条件查询，`toast.success(t('filterLoaded'))`。
  - 删除按钮：`aria-label={t('removeSavedFilter', { name: label })}`（中文「删除筛选条件 {name}」），内文 `'×'`。点击后按 index 过滤移除、写回 localStorage 并 `toast.success(t('filterRemoved'))`。删除不弹 confirmDialog（与旧版直接移除一致）。

### 6.3 行选择与批量按钮状态

- 表头复选框：`Checkbox`，`aria-label={t('selectAllPage')}`（中文「全选本页」），`checked = students.length > 0 && students.every(s => selectedIds.includes(s.id))`。点击 `handleToggleSelectAll`：本页全选时清空 `selectedIds`（`[]`），否则把 `selectedIds` 设为当前页全部 `students.map(s => s.id)`。
- 行复选框：`Checkbox`，`aria-label={t('selectStudent', { name: row.name })}`（中文「选择学生 {name}」），切换 `selectedIds` 中该 ID 的增减。
- 派生选中项：`selectedStudents = students.filter((s) => selectedIds.includes(s.id))`，`selectedCount = selectedStudents.length`。所有批量按钮计数、批量修改/删除/批量生成家长码的目标集合都是 `selectedStudents`（即当前页可见行中的选中项）。
- 单页选择口径：切换页码（`onPageChange`）或修改每页条数（`onPageSizeChange`）时均先执行 `setSelectedIds([])`，因此翻页/改 pageSize 后复选框立即取消勾选、批量按钮计数同步归零（恢复 disabled），回翻原页也不会恢复之前勾选；与旧版表格只保留当前页选中项的语义一致。
- 「批量修改 (N)」（`batchEditButton`）与「批量删除 (N)」（`batchDeleteButton`）在 `selectedCount === 0` 时禁用；「批量生成家长码」（`batchGenerateCodeButton`）在非 `isStaff` 时隐藏，在 `selectedCount === 0` 或 `batchCodeLoading` 时禁用/加载中。

### 6.4 新增 / 编辑学生弹窗（`StudentFormDialog` + `handleSubmitForm`）

- 页面打开入口：`handleAdd` 设 `isEdit=false, editingStudent=null, formDialogOpen=true`；`handleEdit(row)` 设 `isEdit=true, editingStudent=row, formDialogOpen=true`。
- 弹窗初始化（`StudentFormDialog.tsx` 的 `useEffect([open, isEdit, student])`）：每次 `open` 变为 true 或切换编辑目标时重建表单并重置校验错误、`serverError`、`submitting`；刻意不把 `classes` 放入依赖数组，避免父组件异步刷新班级数组时覆盖正在填写的输入。
  - 编辑态（`isEdit && student`）：填充学生字段，可空文本字段用 `?? ''` 归一，性别兜底 `'male'`，班级 `student.class_id ?? null`。
  - 新增态：`name=''`, `student_no=''`, `gender='male'`, `class_id=classes[0]?.id ?? null`（默认选中可访问班级列表第一个班级；班级尚未加载完时 `classes` 稍后到达也不会覆盖默认值——若打开时 `classes` 为空则保持 `null`，用户需手动选班）, 其余电话/家长电话/地址为 `''`。
- 表单控件与提示：
  - 姓名 `Input`（必填 `FormField`）；学号 `Input`（编辑态 `disabled={isEdit}`，`hint={t('studentNoUniqueHint')}` 提示班级内学号唯一）；性别 `RadioGroup`（选项 `male/female`，标签 `genderMale/genderFemale`）；班级原生 `Select`（占位 `selectClassPlaceholder`）；电话与家长电话 `Input`；地址 `Textarea`（`rows={2}`）。
- 校验（`validateStudentForm`）：`name`、`student_no` trim 后为空分别返回 `'nameRequired'`、`'studentNoRequired'`；`!class_id` 返回 `'classRequired'`。错误 key 通过 `t(errorKeys.name)` 等翻译成当前语言，显示在 `FormField` 的 `error` 中（内部 `<p role="alert">`），不发请求。`handleSubmit` 额外检查 `form.class_id === null` 防止漏拦。
- 提交契约：弹窗 `Dialog` 传 `onSubmit`（包 `<form>`），确认按钮 `type="submit"`、`loading={submitting}`、文案 `t('common:confirm')`（「确认」）。校验通过后构造完整 7 字段 `StudentPayload`（含 `student_no`，编辑时即使输入框 disabled 也照常放入 payload）：
  - 调用 `await onSubmit(payload)`（即页面 `handleSubmitForm`）：编辑时 `updateStudent(editingStudent.id, payload)` 后 toast `updateSuccess`（「修改成功」）；新增时 `createStudent(payload)` 后 toast `createSuccess`（注意：学生新增成功文案 key 是 `createSuccess`，中文值为「创建成功」，以 `zh-CN/students.json` 为准）→ 调 `reloadCurrentPage()` 刷新当前页列表。
  - `onSubmit` resolve 后弹窗执行 `onOpenChange(false)` 关闭；`onSubmit` reject（例如后端 400 `该班级中学号已存在`）时不向外抛给页面未处理拒绝，而在弹窗内 `catch` 设置 `serverError = extractErrorDetail(err) ?? t('saveFailed')` 显示 `<Alert variant="error">` 且**弹窗保持打开**；`finally` 恢复 `submitting=false` 使按钮重新可点。`submitting` 期间再次触发提交会被函数开头 `if (submitting) return` 拦截。

### 6.5 学生列表列、删除与家长码流

- 表格列（共 10 列，含复选框与操作列）：复选框、`ID`（ASCII 字面量表头）、姓名、学号、性别（`male`→`genderMale`，`female`→`genderFemale`，其他→`'-'`）、班级（`row.class_name || '-'`）、电话、家长电话、家长码、操作（`common:actions`）。空值电话/家长电话/班级统一显示 `'-'`。地址列不在表格中显示（在编辑表单、导入预览和导出文件中体现，与旧版列表一致）。
- 家长码列与复制（`copyParentCode`）：
  - 有 `row.parent_code` 时渲染 `variant="outline"` 的 `Button`，按钮文本即家长码字符串；点击立即调用 `navigator.clipboard.writeText(code)`（fire-and-forget，`.catch(() => undefined)` 忽略拒绝 Promise）并同步 `toast.success(t('parentCodeCopied', { code }))`（中文「家长码 {code} 已复制到剪贴板」）。
  - 无码时显示 `Badge variant="secondary"`（`t('parentCodeNotGenerated')`，中文「未生成」），不可点击。
- 生成家长码（`handleGenerateParentCode`）：无需确认，直接 `generateParentCode(row.id)` → `POST /api/parent/students/{id}/generate-code` body `{}` → 成功后 toast `parentCodeGenerated`（带新码 `{code}`）并 `reloadCurrentPage()`。期间 `generatingIds`（`Set<number>`）记录该行 ID 使行内生成/重置按钮 `loading`；失败设置 `pageError`（`detail` 或 `generateCodeFailed`），`finally` 移除 loading ID。
- 重置家长码（`handleResetParentCode`）：仅在有码且 `isStaff` 的行显示按钮，文案为 `common:reset`（「重置」）。先 `confirmDialog`（标题 `common:info`「提示」，消息 `resetCodeConfirmMessage`「确定要重置家长码吗？重置后旧码将失效！」，`danger` 未开启）；取消直接返回；确认后**复用同一个** `generateParentCode(row.id)` 接口（后端生成新随机码覆盖旧码），成功 toast `parentCodeResetSuccess`（「家长码已重置为：{code}」）并重载列表；失败 `pageError` 显示 `resetCodeFailed` 兜底或 `detail`。
- 吊销家长码（`handleRevokeParentCode`）：仅在有码且 `isStaff` 的行显示「吊销」按钮（`revokeParentCode` key，zh 值为「吊销」，弹窗标题用 `revokeCodeConfirmTitle`「吊销家长码」）。`confirmDialog` 带 `danger: true`、消息含 `{name}`（`revokeCodeConfirmMessage`），确认后调 `revokeParentCode(row.id)`（`DELETE /api/parent/students/{id}/revoke-code`）→ 后端把 `parent_code` 与 `parent_code_expires` 都置 `None` → 前端 toast `parentCodeRevoked`（「家长码已撤销」）并重载列表，之后该行重新出现「生成家长码」按钮。失败内联 `pageError`。
- 批量生成家长码（`handleBatchGenerateCodes`）：仅 `isStaff` 可见；`selectedCount === 0` 或正在加载时不执行，也无需 confirmDialog。把当前页选中项 `map` 为 ID 数组调用 `batchGenerateParentCodes(ids)`（body 为裸数组），成功 toast `batchParentCodeGenerated`（参数为后端返回的 `generated_count`，因后端会静默跳过无效/越权 ID，该值不一定等于前端选中的数量），随后清空 `selectedIds` 并 `reloadCurrentPage()`。失败内联 `pageError`。
- 单个删除（`handleDelete`）：先 `confirmDialog`（标题 `common:info`，消息 `deleteConfirmMessage` 完整级联警告长文案，`danger: true`）。确认后 `deleteStudent(row.id)` → toast `deleteSuccess`（「删除成功」）并 `reloadCurrentPage()`；失败设置 `pageError`（`detail` 或 `deleteFailed`），不额外 `toast.error`。
- 批量删除（`handleBatchDelete`）：`selectedCount === 0` 时 `toast.warning(t('selectToDeleteFirst'))` 防御返回（按钮平时已 disabled）。先 `confirmDialog({ title: t('batchDeleteConfirmTitle'), message: t('batchDeleteConfirmMessage', { count: selectedCount }), confirmText: t('batchDeleteConfirmOk'), cancelText: t('common:cancel'), danger: true })`（消息「确定要删除选中的 N 名学生吗？此操作不可恢复！」，`confirmText` 为「确定删除」）。
  - 确认后顺序 `for...of` 循环调用 `deleteStudent(student.id)`（串行而非并发，避免瞬间打满后端与保持顺序可预测），分别累计 `successCount`/`failCount` 并收集 `studentErrorItem`（`'{name}: {message}'`，`message` 为 `detail` 或 `unknownError`）到 `errorMessages`。
  - 循环结束后清空 `selectedIds`、结束 `loading` 并重载列表。全部成功：`toast.success(t('batchDeleteSuccess', { count: successCount }))`；存在失败：`toast.error(t('batchDeletePartialError', { successCount, failCount, reasons: errorMessages.join('; ') }))` 汇总展示成功数、失败数与原因。
  - 说明：单条删除失败时 `apiClient` 全局 `onError` 已经对该失败请求弹过一次错误 toast，最后的汇总 `toast.error` 是批量任务汇总报告（对应旧版的汇总 `ElMessage.error`），并非单条 catch 重复报错；单个删除接口本身没有后端 `/batch-delete` 原子事务，中途失败不回滚已删除的学生。

### 6.6 批量修改弹窗（`StudentBatchEditDialog`）

- 可编辑的 4 个字段（label 分别为 `batchEditClassLabel` 修改班级、`batchEditPhoneLabel` 修改电话、`batchEditParentPhoneLabel` 修改家长电话、`batchEditAddressLabel` 修改地址）：
  - 修改班级：原生 `Select`，占位 `noChangePlaceholder`（「不修改」），空值为 `null`，选中为数值 ID；不提供「修改姓名/学号/性别」。
  - 电话、家长电话、地址：`Input`，占位 `leaveEmptyPlaceholder`（「不修改请留空」）。地址在此处也是单行 `Input`。
- 顶部 `Alert variant="info"` 显示 `selectedStudentsInfo`（中文「已选择 {count} 名学生」，复数参数走 ICU `count`）。
- 每次弹窗 `open` 变为 true 时 `resetForm()` 把 4 个字段重置为空（`class_id: null`，三个字符串 `''`）并清空 `validationError`。
- 提交校验（`handleSubmit`）顺序：
  1. `selectedStudents.length === 0` → 内联 `Alert variant="warning"` 显示 `t('batchEditNoSelection')`（「请先选择要修改的学生」），不发请求也不弹 confirm。
  2. 用 `buildBatchUpdatePayload(form)` 构造更新对象，规则为：`class_id` 仅 truthy 时加入；`phone`、`parent_phone`、`address` 仅在 `!== ''` 时加入（纯空格字符串会被保留发送，与旧版一致）。结果为空对象时显示 `batchEditNoFields` 警告，不弹 confirm。
  3. 通过后 `confirmDialog({ title: t('batchEditConfirmTitle'), message: t('batchEditConfirmMessage', { count }), confirmText: t('batchEditConfirmOk'), cancelText: t('common:cancel') })`（标题「批量修改确认」，确认按钮「确定修改」）；返回 false 不执行。
- 执行与回调：确认后 `submitting=true`（提交按钮 `loading`，确认按钮文案 `batchEditSubmitButton` 为「确认修改 (N)」，按钮本身在非 loading 时不因选中 0 人 disabled），顺序循环对每个选中学生调用 `updateStudent(student.id, updateData)`（同一 `updateData` 引用），成功累加 `successCount`，失败累加 `failCount` 并记录 `{name}: {detail ?? unknownError}`。循环完成后调 `onDone({ successCount, failCount, errorMessages })`（组件自身**不**关闭弹窗，由页面回调关闭），`finally` 恢复 `submitting`。
- 页面回调 `handleBatchEditDone`：`setBatchEditOpen(false)`、清空 `selectedIds`、`reloadCurrentPage()`，全成功 `toast.success(t('batchEditSuccess', { count: successCount }))`，有失败则汇总 `toast.error(t('batchEditPartialError', { successCount, failCount, reasons }))`（同样存在单条失败全局 toast + 一次汇总 toast 的架构现象）。批量修改只做逐生 `PUT`，后端无批量修改专用端点，因此也非整体原子操作。

### 6.7 Excel / CSV 导入协议（`excelSchema.ts` + `StudentBatchImportDialog`）

**固定中文协议常量（不随 UI locale 变化，`i18n_check.mjs` 白名单放行）：**

| 用途 | 常量名 | 精确值 |
|---|---|---|
| 模板表头（6 列，顺序固定） | `STUDENT_IMPORT_HEADERS` | `['姓名', '学号', '性别', '电话', '家长电话', '地址']` |
| 模板完整二维数组（含 3 行示例） | `STUDENT_IMPORT_TEMPLATE_ROWS` | 表头行 + `['张三', '001', '男', '13800138000', '13900139000', '北京市']`、`['李四', '002', '女', '13800138001', '13900139001', '上海市']`、`['王五', '003', '男', '13800138002', '13900139002', '广州市']` |
| 模板文件名 | `STUDENT_IMPORT_TEMPLATE_FILENAME` | `'学生导入模板.xlsx'` |
| 模板 sheet 名 | `STUDENT_IMPORT_SHEET_NAME` | `'学生信息'` |
| 名单导出表头（7 列） | `STUDENT_EXPORT_HEADERS` | `['姓名', '学号', '性别', '班级', '电话', '家长电话', '地址']` |
| 名单导出 sheet 名 | `STUDENT_EXPORT_SHEET_NAME` | `'学生名单'` |
| 失败数据导出表头（4 列） | `STUDENT_FAILED_EXPORT_HEADERS` | `['行号', '姓名', '学号', '失败原因']` |
| 失败数据导出文件名 | `STUDENT_FAILED_EXPORT_FILENAME` | `'导入失败数据.xlsx'` |
| 失败数据导出 sheet 名 | `STUDENT_FAILED_EXPORT_SHEET_NAME` | `'导入失败数据'` |

- 模板下载：`downloadTemplate` 调用 `downloadExcel(STUDENT_IMPORT_TEMPLATE_ROWS, STUDENT_IMPORT_TEMPLATE_FILENAME, STUDENT_IMPORT_SHEET_NAME)`，直接下载示例模板，不弹 toast。
- 弹窗说明与布局：打开（`open` 变 true）时 `resetForm()` 把班级、解析行、错误/警告文本清空。顶部信息提示 `Alert variant="info" title={t('importInstructionsTitle')}` 含 4 条 `<li>`（依次 `importTipTemplate/importTipFormat/importTipGender/importTipSteps`）+ 推荐 `.xlsx` 的 `Alert variant="success"`（`excelFormatHint`）。`FormField label={t('importClassLabel')} required`（「选择班级」）包班级 `Select`（占位 `importClassPlaceholder`）。文件选择区域用 `<Label htmlFor={fileInputId}>{t('uploadFileLabel')}</Label>` 配合 `<FileUpload id={fileInputId} accept=".csv,.xlsx" buttonText={t('common:chooseFile')} ...>`（`fileInputId` 由 `useId()` 生成）：共享 `FileUpload` 的 `id` prop 直接赋给其内部原生 `<input type="file">` 的 `id`，因此 label 与 input 通过 `htmlFor`/`id` 显式关联（辅助技术与 `getByLabelText('上传文件')` 均可定位该 input；无需修改共享包，input 自带的 `aria-label` 是按钮文案 `选择文件`）。共享 `FileUpload` 是按钮 + 隐藏原生 file input，不是拖拽区。
- 文件解析（`handleFileSelect`）：
  1. 选择文件后立即清空 `errorText`、`warningText` 和旧 `rows`，按扩展名分流：
     - **`.csv`（正则 `/\.csv$/i`，不区分大小写）**：调用 `readCsvImportFile(file)`（`excelSchema.ts`）。内部读取二进制：优先 `await file.arrayBuffer()`；在不支持 `Blob.arrayBuffer()` 的环境（如 jsdom 25 测试环境）自动回退 `FileReader.readAsArrayBuffer(file)`（与共享 `excel.ts` 的 `readFileBuffer` 同款机制）。随后 `parseCsvImportBuffer(buffer)`：
       - 编码嗅探 `decodeCsvText`：先 `new TextDecoder('utf-8').decode(bytes)`（默认剥离 UTF-8 BOM），若文本不含替换字符 `'\ufffd'` 直接采用 UTF-8（纯 ASCII 也走此分支，零误判）；若含 `'\ufffd'`，再用 `new TextDecoder('gbk').decode(bytes)`（去前导 `\ufeff`），比较两解码结果的替换字符数与中文字符（`[\u4e00-\u9fff]`）数，GBK 替换字符更少（或相等但汉字更多）时采用 GBK；运行时无 `gbk` 解码器时 `try/catch` 回退 UTF-8 文本。
       - 字符串保真解析：`XLSX.read(text, { type: 'string', raw: true })` 后用 `XLSX.utils.sheet_to_json(sheet, { defval: '', raw: true, blankrows: true })` 取首个工作表。因单元格已按字符串类型（`t: 's'`）存储且 `raw: true`，`'001'`、`'1'`、`'01'` 保持互不相同的原始字符串，前导零不被推断为数字；GBK 字节 CSV 的中文表头（`姓名`/`学号` 等）解码正确。`blankrows: true` 保留 CSV 空白行占位，使后续 `row = index + 2` 与常规单行记录的物理行号对齐（全空行随后由 `parseExcelObjectRows` 过滤）。
     - **非 `.csv`（如 `.xlsx`）**：调用共享 `readExcelRows(file)`（内部 `FileReader` 读 buffer 后 `XLSX.read` 首个工作表，`sheet_to_json` 传 `{ defval: '' }`），再 `parseExcelObjectRows(rawRows)`。xlsx 本身的字符串单元格 `'001'` 仍保留前导零（数字格式单元格则按数值转字符串，与旧版一致）。
  2. `parseExcelObjectRows(rawRows)`（CSV 与非 CSV 分支共用，签名与错误报告格式不变）：
     - 输入不是非空数组：返回 `{ rows: [], missingHeaders: [], empty: true }`。
     - 必需表头：`['姓名', '学号']`。以第一个对象 `Object.keys(firstRow).map(k => k.trim())` 判断是否存在这两个 key（不依赖跨行并集）；缺失任一或全部时返回 `{ rows: [], missingHeaders: [...], empty: false }`，弹窗显示 `Alert variant="error"`（`excelMissingHeaders`，`headers` 为 `parsed.missingHeaders.join(t('listSeparator'))`，分隔符取 locale key `listSeparator`：中文 `'、'`、英文 `', '`，英文句子不再混入中文顿号；中文完整文案为「Excel 表头缺少必需列：{headers}。请使用「下载模板」生成的文件格式」）并**不弹 toast.warning/success**，预览保持空。
     - 遍历 `rawRows`：先把每条对象的 key trim 后映射到规范化对象；若该行所有 value 都为 `undefined/null` 或 `String(value).trim() === ''` 则跳过（视为全空行）；否则生成 `ParsedImportStudent`，`row = index + 2`（`index` 是 `rawRows` 数组下标，加 2 对应表头占第 1 行后的行号口径），各单元格 `cellText` 执行 `String(value).trim()`（null/undefined→`''`）。
     - 字段映射：`name ← '姓名'`，`student_no ← '学号'`，`gender` 仅当 `'性别'` trim 后严格等于 `'女'` 时为 `'female'`，其余（包括 `'男'`、空串、未知值）都为 `'male'`；`phone ← '电话'`、`parent_phone ← '家长电话'`、`address ← '地址'`（列不存在或空值时为 `''`）。
  3. 解析结果为空（`parsed.empty` 或 `parsed.rows.length === 0`）：设置内联 `warningText` 为 `excelNoData` 并 `toast.warning(message)`（中文「Excel文件中没有数据」），导入按钮保持 disabled。
  4. 解析有行：写入 `rows`；筛出 `student_no` 为空的行，若存在则设置内联 `warningText` 并 `toast.warning(t('excelEmptyStudentNo', { rows: emptyNoRows.map(x => x.row).join(t('listSeparator')) }))`（分隔符同样走 `listSeparator`：zh `、` / en `, `；提示具体行号、这些行将无法导入，**并不在前端拦截这些行**，提交时仍会带上由后端判失败）；随后 `toast.success(t('excelParseSuccess', { count: parsed.rows.length }))`（中文「Excel文件解析成功，共{count}条数据」）。缺表头或空数据返回时不弹解析成功 toast。
  5. 文件读取或解析抛异常（`readCsvImportFile` 或 `readExcelRows` 拒绝/`XLSX.read` 抛错）：清空 `rows` 并在内联 `Alert variant="error"` 显示 `excelParseFailed`（组件 `catch` 不重复 `toast.error`；注意该错误来自本地文件读取/解析而非 HTTP，所以不会有拦截器 toast）。
- 预览与导入按钮：
  - `rows.length > 0` 时显示 `previewCountTitle`（中文「数据预览（共 {count} 条）」，plural 写法）文本与 6 列预览表格（姓名、学号、性别徽标——`female` 用 `destructive` 徽标显示「女」、`male` 用 `default` 显示「男」、电话、家长电话、地址）。
  - 底部按钮均为 `type="button"`（防止误触 form submit）：「下载模板」（`downloadTemplateButton`）、「重置」（`common:reset`，调 `resetForm` 清空班级、预览行与错误/警告提示；共享 `FileUpload` 每次 `change` 后已自行清空 `input.value`，故重选同一文件也会重新触发 `onFileSelect`）、「取消」（`common:cancel`）、导入按钮。
  - 导入按钮 `loading={importing}`，`disabled={!classId || rows.length === 0}`（未选班级或预览行数为 0 时禁用；点击时也有 `if (importing || !classId || rows.length === 0) return` 防御）。按钮文案 `t('importSubmitButton', { count: rows.length })`：`rows.length === 0` 时为「导入」，大于 0 时为「导入 (N条)」（ICU plural 表达式 `{count, plural, =0 {导入} other {导入 (#条)}}`，`#` 不包花括号）。
- 导入提交（`handleImport`）：调用 `batchCreateStudents(buildBatchImportPayload(rows, classId))` → `POST /api/students/batch`，body 形如 `{ students: [{ row, name, student_no, gender, phone, parent_phone, address, class_id }, ...] }`（每条都带上弹窗当前选择的同一个 `class_id`，以及 `row` 字段）。
  - HTTP 成功 resolve：若 `result.success > 0` 则 `toast.success(t('importSuccessToast', { count: result.success }))`（中文「成功导入 N 名学生」）；无论 `success` 是否为 0（例如全部行学号重复/为空导致 HTTP 200 但 `success=0, failed=N`），都会调用 `onImported(result)` 并 `onOpenChange(false)` 关闭导入弹窗。
  - 页面 `handleImported(result)`：把 `importResult` 设为该结果、`setResultOpen(true)` 打开导入结果弹窗并 `reloadCurrentPage()` 刷新学生列表。
  - HTTP 非 2xx reject（注意：这里与旧版裸 `fetch` 不检查 `response.ok` 不同，非 2xx 会被 axios 拦截器 reject）：内联 `Alert variant="error"` 显示 `detail` 或 `batchImportFailed`，弹窗保持打开，不调用 `onImported`、不打开结果弹窗、不重复 `toast.error`，`finally` 恢复 `importing=false`。

### 6.8 导入结果弹窗（`ImportResultDialog`）与失败导出

- 对话框属性：`title` 为 `importResultTitle`（「导入结果」）；传 `onInteractOutside={(event) => event.preventDefault()}` 禁止点击遮罩层关闭（对应旧版禁止点击弹窗外关闭行为）；仍可通过右上角关闭按钮（`common:close`）或「确定」按钮关闭。
- `result === null` 安全兜底：只渲染弹窗外壳与底部「确定」按钮，不访问 null 字段、不崩溃（`total/success/failed/duplicate` 内部均用 `?? 0` 兜底）。
- `result` 非空时内容：
  - 4 个 `Statistic`：`statTotal`（`total`）、`statSuccess`（`success`）、`statFailed`（`failed`）、`statDuplicate`（`duplicate ?? 0`）。
  - `Progress value={percent}`，其中 `percent = total ? Math.round((success / total) * 100) : 0`；下方文本：`failed === 0` 时显示 `t('allImportSuccess')`（「全部导入成功！」），否则显示 `t('successRateText', { rate: percent })`（「成功率 {rate}%」）。
  - `failed > 0` 时显示 `Alert variant="warning"`：`t('importFailedWarning', { count: failed })`（含失败条数提示）。
  - `failedData = result.failed_data ?? []`；当 `failedData.length > 0` 时依次渲染（Review Fix Round 1 已删除原先重复渲染行错误的 `<ul>` 摘要列表，不再使用 `<li>` 行级摘要，locale key `rowError` 也已从 `zh-CN` 与 `en-US` `students.json` 双语移除）：
    1. 最大高度滚动容器（`max-h-72 overflow-y-auto`）内的 4 列失败表格（表头 `rowNumber` 行号、`name` 姓名、`studentNo` 学号、`failureReason` 失败原因），每行 `<TR>` 对应一个失败项：`<TD>{item.row}</TD>`、`<TD>{item.name}</TD>`、`<TD>{item.student_no}</TD>`、`<TD><Badge variant="destructive">{item.error}</Badge></TD>`。所有失败明细只在这张表格中展示一次（失败原因文本在弹窗内仅出现 1 次，无 `<ul>`/`role="list"` 列表重复）。
    2. 提示 `Alert variant="info"`：`t('exportFailedHint')`（引导点击导出失败数据修正后重新导入）。
- 底部按钮：
  - 「导出失败数据」（`exportFailedDataButton`）：仅当 `failedData.length > 0` 时显示。点击 `handleExportFailed`（内部有防御：若空则 `toast.warning(t('noFailedData'))`），调用 `downloadExcel(buildFailedExportRows(result.failed_data), STUDENT_FAILED_EXPORT_FILENAME, STUDENT_FAILED_EXPORT_SHEET_NAME)`，即表头 `['行号', '姓名', '学号', '失败原因']` 加各失败项 `[row, name, student_no, error]`，导出为 `导入失败数据.xlsx`（sheet 名 `导入失败数据`），随后 `toast.success(t('exportFailedDataSuccess'))`（「失败数据已导出」）。
  - 「确定」按钮（`resultConfirmOk`，中文 `'确定'` / 英文 `'OK'`）：点击调用 `onOpenChange(false)` 关闭弹窗，不重新发请求。

### 6.9 导出学生名单（`handleExportStudents`）

- 点击「导出学生」（`exportStudentsButton`）后若 `exportLoading` 已为真直接忽略；否则置 `exportLoading=true` 并请求 `listStudents({ class_id: appliedClassId || undefined, page: 1, page_size: 1000 })`（只带已生效的班级筛选，不带姓名筛选，也不带学号/性别/电话）。
- 若返回 `data` 为空数组：`toast.warning(t('noStudentsToExport'))`（「没有学生数据可导出」），不调用 `downloadExcel`，`finally` 关闭 loading。
- 否则调用 `buildStudentExportRows(list)` 生成二维数组：第一行 7 列中文表头，后续每行 `[s.name || '', s.student_no || '', s.gender === 'male' ? '男' : s.gender === 'female' ? '女' : '', s.class_name || '', s.phone || '', s.parent_phone || '', s.address || '']`（性别映射为中文 `'男'/'女'` 以符合导入模板口径，未识别性别写 `''`）。
- 文件名由 `studentExportFilename()` 生成：`'学生名单_' + date.toISOString().slice(0, 10) + '.xlsx'`（日期取 UTC ISO 前 10 位 `YYYY-MM-DD`，与旧版 `toISOString().slice(0,10)` 完全一致；在北京时间 0:00–8:00 之间文件名日期会是前一天 UTC 日期，见第 10 节）。
- 调用 `downloadExcel(rows, filename, STUDENT_EXPORT_SHEET_NAME)` 后 `toast.success(t('exportSuccess', { count: list.length }))`（「成功导出 {count} 名学生」）。请求失败在 `catch` 中设置内联 `pageError`（`detail` 或 `exportFailed`），不重复 `toast.error`。

## 7. 跨模块依赖

- 应用骨架（只读引用，不修改）：
  - `@web/app/apiClient`（`apps/web/src/app/apiClient.ts`）：基于 `@teacher-desk/shared` `createHttpClient` 的教师端实例，`baseURL='/api'`，请求注入 `token`，401 调用 `handleUnauthorized`（触发 `authStore` 注册的会话清理并跳转 `/login`，不弹 toast），其他非 2xx 与网络错误通过 `onError` 弹 `toast.error`（优先 `detail`，无 detail 时用 `common:requestFailed` / `common:networkError`）。
  - `@web/app/authStore`（`apps/web/src/app/authStore.ts`）：订阅 `isAdmin`、`isClassTeacher`、`isTeacher` 三个布尔状态计算 `isStaff`。登录态本身由 `token`/`userInfo`/`isLoggedIn` 维护。
  - 路由与导航：`apps/web/src/app/router.tsx`（懒加载映射）、`navigation.ts`（菜单与 `PROTECTED_ROUTE_PATHS`/`ADMIN_REQUIRED_PATHS`）、`guards.ts`（`routeAccessDecision` 与 `hiddenPages` 页面访问控制）；`hidden_pages` 数据由 page_access 相关模块提供。
- 共享包：
  - `@teacher-desk/ui`：页面/弹窗组件、`FileUpload`（隐藏的原生 file input + 触发按钮，change 后清空 `input.value`）、`Dialog`（基于 Radix，modal 打开时 Portal 渲染并把外部内容设为不可访问；`onSubmit` 包裹 `<form>`；关闭按钮 `aria-label` 为 `common:close`）、`FormField`（向 `forwardRef` 子控件注入 `id` 与 `aria-*` 关联属性，不注入原生 `required`）、`Select`（原生 `<select>` + `placeholder` 空值 `<option>`）、`Pagination`、`confirmDialog`/`promptDialog`/`toast`（由全局挂载的 `FeedbackHost` 承载）。
  - `@teacher-desk/shared`：`readExcelRows`、`downloadExcel`（`packages/shared/src/excel.ts`）。
  - `@teacher-desk/i18n` 与 `react-i18next`：本模块使用 `useTranslation('students')` 并跨命名空间使用 `t('common:...')`（`i18n` 配置 `nsSeparator: ':'`、`keySeparator: false` 与 ICU 插件）。`packages/i18n/src/i18n.ts` 通过 `import.meta.glob('./locales/*/*.json', { eager: true })` 自动收集 `zh-CN` 和 `en-US` 下的 `classes.json`、`students.json`、`teachers.json`，无需修改 `packages/i18n/src/*.ts` 或运行 extract 脚本。`locales.test.ts` 验证运行时资源已包含这三个命名空间且英文环境不出现中文。
- 后端跨模块关联：
  - `students.class_id` → `classes.id`；`students.teacher_id` → `users.id`；列表接口逐行查询 `Class` 拼 `class_name`。
  - 删除学生时跨表清理 `scores`、`attendance`、`conduct`、`seating`、`points` 模块的模型数据（`Score`、`Attendance`、`DetailConductScore`、`SummaryConductScore`、`SeatingChart`、`PointExchange`、`PointRecord`、`StudentPoint`）。
  - 家长码生成逻辑位于 `app/modules/parent/router.py`（与 `/api/students` 分属不同 router prefix）；前端在 `features/students/api.ts` 中统一封装这 3 个 `/parent/students/...` 管理接口，避免在页面里裸写 URL。家长端凭码访问端（`apps/parent/`）消费的是 `parent_code`，与本管理页面的状态通过数据库 `students.parent_code` / `parent_code_expires` 耦合：吊销或重置后家长端旧码立即无法通过验证（过期/撤销判定与失败限流见 `docs/features/parent/README.md`）。
  - 本模块未实现也不依赖 `useClassSubjects` hook：全量核对旧版使用点后，学生页面与 4 个弹窗均不使用班级科目配置；`useClassSubjects` 由 subjects slice（Task 8）维护于 `apps/web/src/features/subjects/useClassSubjects.ts`，成绩 slice（Task 9）如需消费从 subjects 引入。Task 7 刻意不重复创建同名 hook 以免跨 slice 冲突。

## 8. 测试与验收

### 8.1 自动化测试清单与精确用例分布

本模块（含覆盖 3 个命名空间的 `locales.test.ts`）共 9 个测试文件、84 个测试用例：

| 测试文件（相对 `apps/web/src/features/students/`） | 用例数 | 覆盖点 |
|---|---|---|
| `api.test.ts` | 11 | `listClasses`、`listStudents` 序列化（含 `class_id:null,name:''`、导出 `{ class_id: undefined, page: 1, page_size: 1000 }` 原样透传）、`createStudent` 精确 body、`updateStudent` 部分/完整 body、`getStudent`/`deleteStudent`、`batchCreateStudents` `{ students }`、`generateParentCode` 空对象 body、`batchGenerateParentCodes` 裸 ID 数组、`revokeParentCode` 路径 |
| `excelSchema.test.ts` | 11 | 模板表头/3 行示例/文件名/sheet 名精确值；名单导出 2D 行与中文性别映射；ISO 日期文件名；中文表头映射、单元格 trim、`'女'→female` 其余→`male`；带空白的表头 key trim；全空行过滤与行号 `index+2` 保留；缺失 `姓名`/`学号` 单列或双列报告；空输入 `empty` 标志；`buildBatchImportPayload` 附加 `class_id`；失败导出 2D 行精确表头与数据 |
| `logic.test.ts` | 7 | `buildBatchUpdatePayload` 仅含非空字段、空白字符串保留而空串剔除、`null` class_id 剔除、全空返回 `{}`；`validateStudentForm` 合法表单通过、trim 后姓名/学号/班级必填及精确错误 key；`STUDENT_SEARCHES_STORAGE_KEY === 'studentSearches'` 与读写结构保留、损坏 JSON 返回 `[]` 不抛错 |
| `locales.test.ts` | 5 | `classes/students/teachers` 三个 ns 的 zh/en key 集合一致、值为非空扁平字符串、ICU 变量名与类型签名一致；en-US 无中文字符、无 key 占位、无 `$t(` 嵌套，两个语言均无 `_one`/`_other` 后缀 key；全部消息在 `count=1` 与 `count=2` 下 smoke format 不抛错；运行时 `i18n` 资源注册三 ns 且 ICU 插值输出正确（含按钮计数文案精确断言）；`students` 的 `listSeparator` 精确值（zh `'、'` / en `', '`）与 `rowError` key 已移除断言 |
| `StudentsPage.test.tsx` | 20 | 挂载加载班级/学生并渲染列与性别/家长码状态；高级筛选（`class_id`+`name`）请求参数与页码归 1、重置筛选；行选/全选与批量按钮禁用态；翻页（`onPageChange` 到第 2 页）与改 pageSize（`onPageSizeChange` 到 50 且页码归 1）后清空 `selectedIds`、复选框取消勾选、批量修改/删除/生成家长码按钮恢复 disabled；新增弹窗精确 `POST` payload 并刷新；编辑禁用学号与精确 `PUT` payload；重复学号 400 detail 内联在弹窗且不关窗不重复 `toast.error`；单删确认完整级联文案、取消不删；批量删除串行执行与部分失败汇总 `toast.error`；单个生成家长码免确认、重置需确认警告、吊销走 DELETE revoke-code 需确认、批量生成发送裸 ID 数组；点击家长码复制剪贴板；导出调 `listStudents(page=1,page_size=1000)` 与 `downloadExcel` 固定列；导出 0 条时 warning 不下载；保存/应用/删除已保存条件（`promptDialog` 与精确 localStorage 结构）、挂载读取已有 `studentSearches` 且 prompt 取消忽略；打开导入弹窗及 `imported` 后展示结果弹窗；非 staff 角色隐藏家长码操作按钮但列表仍可见 |
| `components/StudentFormDialog.test.tsx` | 7 | 新增默认首班+`male` 与精确 payload；姓名/学号/班级必填校验及清空默认班级后必填拦截；编辑禁用 `student_no` 并提交完整 7 字段；`onSubmit` reject 时内联显示后端 400 detail 且保持打开；提交 pending 期间 `loading` 并防重复提交；关闭重开重置脏表单 |
| `components/StudentBatchEditDialog.test.tsx` | 6 | 显示选中人数、初始不额外禁用但空字段提交给警告；确认后只提交非空修改字段；收集逐生失败并回调 `onDone` 的 `successCount/failCount/errorMessages`；confirm 拒绝时不调 update API；空 `selectedStudents` 警告；关闭重开重置表单字段 |
| `components/StudentBatchImportDialog.test.tsx` | 12 | 模板下载参数精确；真实构造 xlsx File 经 `readExcelRows` 解析、预览与 `POST` payload；缺必需表头内联报错并清空预览；Excel 无数据行 warning 且导入禁用；空学号行给出精确行号 warning；班级与解析行齐备才启用导入且「重置」清空；批量接口 reject 时内联报错且弹窗不关；关闭重开重置班级与预览；UTF-8（带 BOM）`.csv` 前导零 `'001'`/`'1'`/`'01'` 不碰撞、电话 `'01380000001'` 保真、含空行时物理行号 `row` 为 2/4/5 并随 POST 发送；预生成 GBK 字节数组构造 `.csv` File（不用仅支持 UTF-8 的 `TextEncoder` 伪造 GBK）成功识别 `姓名/学号` 等中文表头、无乱码无 missingHeaders 错误且预览与 `POST` payload 正确；`getByLabelText('上传文件')` 关联到原生 `input[type=file]`；`en-US` 下缺表头与空学号提示用 `, ` 连接（`姓名, 学号`、`3, 4`）且 warning 文本不含 `、` |
| `components/ImportResultDialog.test.tsx` | 5 | 4 项统计、进度与失败表格渲染（断言表头 4 列、数据行各 `<td>` 精确数组、弹窗内无 `role="list"`/`<ul>`、`第 2 行：学号已存在` 等摘要文本不存在、失败原因各只出现 1 次）；失败导出 2D 行/文件名/sheet 名精确断言；`failed=0` 显示全部成功且不显示失败导出按钮；外部点击（`onInteractOutside`）不关闭；`result=null` 安全渲染不崩溃 |

相邻模块测试数量：`classes` 为 `api.test.ts`（6）+ `ClassesPage.test.tsx`（12）= 18；`teachers` 为 `api.test.ts`（7）+ `TeachersPage.test.tsx`（10）= 17；两模块合计 35，与 students 的 84 相加为 **13 个文件、119 个测试用例**（`84 + 18 + 17 = 119`）。

### 8.2 验收命令与实测结果

在仓库根目录执行：

```bash
# Scoped 单元与组件测试（本任务实际使用的稳定单线程参数）
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/classes apps/web/src/features/students apps/web/src/features/teachers

# i18n AST 违规检查（三个领域分别执行）
node scripts/i18n_check.mjs --scope apps/web/src/features/classes
node scripts/i18n_check.mjs --scope apps/web/src/features/students
node scripts/i18n_check.mjs --scope apps/web/src/features/teachers

# 类型检查（输出到忽略目录便于筛查自有文件）
npx tsc -p tsconfig.json --noEmit > .cache/task7-tsc.txt 2>&1

# 变更范围核查（不执行 git add/commit）
git diff --cached --stat
git diff --check
git status --short --untracked-files=all
```

实测结果（2026-12-29）：

**初版迁移阶段（Review Fix Round 1 前，保留作历史基线）：**

- TDD RED（实现前）：exit `1`，`Test Files 13 failed (13)`、`Failed Suites 12`（均为生产模块尚不存在的 `Failed to resolve import`）与 `Failed Tests 4`（`locales.test.ts` 因 6 个 locale JSON 尚不存在/未注册而失败），完整日志在 `.cache/task7-red.txt`。
- TDD GREEN（初版最终复跑）：exit `0`，`Test Files 13 passed (13)`，`Tests 110 passed (110)`，日志 grep `stderr|Warning:|not wrapped in act|FAIL ` 零匹配（0 stderr、0 `act(...)` 警告），完整日志在 `.cache/task7-green.txt`。页面测试在 `afterEach` 中先 `cleanup()` 卸载再 `useAuthStore.getState().logout()`，避免 zustand 通知仍挂载组件在 `act` 外重渲染。

**Review Fix Round 1（当前最终状态）：**

- R1 TDD RED（写/改测试后、改生产与 locale 前，严格单线程 Vitest 参数）：exit `1`，`Test Files 5 failed | 8 passed (13)`，`Tests 9 failed | 110 passed (119)`，9 个失败恰好对应 5 项 reviewer 反馈的目标行为（CSV `'001'` 变成 `'1'`、GBK CSV 不出现预览、翻页后复选框仍勾选、年级清空跳回 `'1'` 与非法年级触发 `post`、失败结果仍出现 `<ul>` 与 `第 2 行：学号已存在`、en-US 分隔符为 `、`、`上传文件` label 无关联控件、`listSeparator` 缺失与 `rowError` 仍存在），日志 0 `act(...)` 警告，完整日志在 `.cache/task7-r1-red.txt`。
- R1 TDD GREEN（实现修复后复跑）：exit `0`，`Test Files 13 passed (13)`，`Tests 119 passed (119)`，日志 grep `stderr|act(` 匹配数为 **0**（0 stderr、0 `act(...)` 警告），完整日志在 `.cache/task7-r1-green.txt`。各文件用例数：`StudentsPage.test.tsx` 20、`StudentBatchImportDialog.test.tsx` 12、`ClassesPage.test.tsx` 12、`TeachersPage.test.tsx` 10、`StudentFormDialog.test.tsx` 7、`locales.test.ts` 5、`StudentBatchEditDialog.test.tsx` 6、`excelSchema.test.ts` 11、`ImportResultDialog.test.tsx` 5、`api.test.ts`（students）11、`api.test.ts`（teachers）7、`logic.test.ts` 7、`api.test.ts`（classes）6。
- i18n 检查：`node scripts/i18n_check.mjs --scope apps/web/src/features`（用户要求的完整 features scope）exit `0`，输出 `Checked 49 source files: OK (0 violations)`（`.cache/task7-r1-i18n-full.txt`）；本切片三个目录单独 scope 也全部 exit `0`：`classes` 3 files、`students` 11 files、`teachers` 3 files，均 `0 violations`（`.cache/task7-r1-i18n-{classes,students,teachers}.txt`）。`checkEnglishResources()` 全量 findings 为 `0`（自有 3 个 en namespace 也是 `0`）。
- Locale parity 与 key 数：`classes.json` zh/en 各 **18** keys（新增 `gradeInvalid`），`students.json` zh/en 各 **131** keys（删除 `rowError`、新增 `listSeparator`，净变化 0），`teachers.json` zh/en 各 **33** keys；三 ns 的 zh/en key 集合完全一致（`missingInEn=[]`、`extraInEn=[]`），en-US 汉字匹配 key 数为 0，`listSeparator` 值为 zh `'、'` / en `', '`，`rowError` 在两个语言中均不存在（`locales.test.ts` 同步验证 ICU 签名一致）。
- TypeScript：`npx tsc -p tsconfig.json --noEmit` 本次全量 **exit `0`，0 个 `error TS`**（`apps/web/src/features/classes`、`students`、`teachers` 下均为 **0** 错误；全量 0 错说明并行 slice 此前的测试 mock 类型错误也已被各自代理修复），完整输出在 `.cache/task7-r1-tsc.txt`。
- `scripts/check_doc_links.py` 当前仓库尚不存在（由 Task 15 建立），故未运行；本 README 中引用的文件路径均已按实际存在路径核对。R1 全程未执行任何 git 写操作，未读取或修改 `.env`。

### 8.3 手工冒烟步骤

1. 以班主任（绑定某班 `class_id`）登录 `/students`：确认只能看到本班学生与班级下拉本班项；跨班调 `GET /api/students?class_id=<他班ID>` 返回 403；确认「批量生成家长码」与行内家长码按钮可见，重置/吊销需确认。
2. 展开高级筛选：设置「班级」和「姓名」点击「筛选」，确认页码回到第 1 页且请求只带 `class_id/name/page/page_size`；再输入「学号」查看计数徽标变为 3 并点击「保存条件」，在 `promptDialog` 中确认后刷新页面（F5），确认 `localStorage.studentSearches` 中保留了含 `student_no` 的条件且 tag 在收起筛选状态下也可见；点击 tag 加载条件，点击 `×` 删除条件并检查 localStorage 同步更新。
3. 点击「新增学生」，学号留空提交出现「请输入学号」；填入本班已存在学号提交，确认弹窗内出现内联红框提示「该班级中学号已存在」、弹窗不关闭、按钮恢复可点击（全局拦截器另有 1 次 toast）。换用新学号提交成功并提示「创建成功」。
4. 点击「批量导入」→「下载模板」，用 Excel 打开 `学生导入模板.xlsx`（sheet `学生信息`），删除或改写其中一行学号为已存在值并保存；在弹窗中选择班级、上传文件，确认预览行数、缺表头/空学号提示行为；点击「导入 (N条)」后弹出「导入结果」弹窗，查看统计、成功率、失败明细，点击「导出失败数据」得到 `导入失败数据.xlsx`；点击遮罩空白处确认结果弹窗不会关闭，点击「确定」关闭。
5. 勾选两行学生执行「批量修改 (2)」：不填任何字段点击确认出现内联警告；填入「修改电话」确认执行，检查两个学生电话都被更新；再对其中无家长码学生点「生成家长码」、点击家长码按钮确认剪贴板内容与复制提示；最后对有码学生执行「重置」与「吊销」，确认旧码失效与「未生成」徽标恢复。

## 9. 常见修改指南

- 修改导入模板列或映射：
  1. 只改 `excelSchema.ts` 中的 `STUDENT_IMPORT_HEADERS` / `STUDENT_IMPORT_TEMPLATE_ROWS` 与 `parseExcelObjectRows` 内的映射键名（协议中文常量必须继续放在 `excelSchema.ts` 这个被检查器整文件白名单豁免的文件中，不要挪到普通 `.tsx` 组件里，否则会触发 i18n 硬编码中文违规）。
  2. 同步确认后端 `/api/students/batch` 读取的字段键名（`name/student_no/gender/phone/parent_phone/address/class_id`）是否匹配；若新增字段需同步扩展 `ParsedImportStudent`、`BatchImportStudentItem`、`types.ts` 的 `StudentPayload`、表单弹窗与后端 schema/模型。
  3. 同步更新 `excelSchema.test.ts` 与 `StudentBatchImportDialog.test.tsx` 中对精确表头与示例行的断言。改完务必运行 `node scripts/i18n_check.mjs --scope apps/web/src/features/students`。
- 修改导入结果或失败导出格式：改 `excelSchema.ts` 的 `STUDENT_FAILED_EXPORT_*` 与 `buildFailedExportRows`，以及 `ImportResultDialog.tsx`；若希望失败文件可直接无损重新导入，需把 `性别/电话/家长电话/地址` 等列一并纳入失败导出列（同时改表头常量、`buildFailedExportRows` 与 `ImportResultDialog.test.tsx` 的精确断言）。
- 修改高级筛选参数发送口径（例如让 `student_no` 真正参与后端筛选）：必须前后端一起改——后端 `app/modules/students/router.py` 的 `get_students` 增加对应 `Optional[str]` query 参数与过滤逻辑（归后端变更流程）；前端扩展 `types.ts` 的 `StudentListParams`、在 `StudentsPage.tsx` 中把对应草稿字段同步到已生效查询状态并在 `loadStudents` params 中传入；同时更新 `api.test.ts`（当前断言精确透传给定 params）与 `StudentsPage.test.tsx` 的筛选参数断言，以及本 README 第 6、10 节。
- 修改新增/编辑表单字段或校验：改 `StudentFormDialog.tsx`（表单 state、`buildInitialForm`、payload 与 JSX）、`validation.ts`（错误 key 名）、`types.ts` 的 `StudentPayload`、`zh-CN/students.json` 和 `en-US/students.json`（新增 key 双语同步、扁平 camelCase、ICU 变量签名一致），并更新 `validation` 所在 `logic.test.ts` 与 `StudentFormDialog.test.tsx`。
- 修改家长码操作权限：前端改 `StudentsPage.tsx` 的 `isStaff` 派生或按钮 JSX 条件，后端必须同步核对 `app/modules/parent/router.py` 的 `is_staff` 与 `get_accessible_class_ids` 检查；任何只在前端隐藏而后端不鉴权的做法都不可取。若改批量生成请求体格式，必须同步改后端 `batch_generate_student_parent_codes(student_ids: List[int], ...)` 的入参声明（当前是裸数组）。
- 新增 locale key 注意事项：扁平 key（`keySeparator: false`），禁止 `_one`/`_other` 后缀 key；plural 使用 `{count, plural, other {#...}}` 且 **`#` 绝不包成 `{#}`**（会触发 ICU `MALFORMED_ARGUMENT` 解析异常）；`en-US` 值中不能含中文（测试提示里也不要写汉字），不能含 `$t(`；写完后运行 `locales.test.ts` 与 `i18n_check.mjs` 验证，不要运行 `npm run i18n:extract` 或伪语言生成脚本（禁止改动非本任务 locale 文件）。
- 调整批量操作并发方式：当前批量删除与批量修改都是 `for...of await` 串行循环（与旧版一致，进度平稳、失败顺序稳定）。若改为并发 `Promise.allSettled`，需注意后端 SQLite/连接池并发写入压力以及部分失败汇总顺序变化，并同步更新测试中按顺序 `toHaveBeenNthCalledWith` 的断言。

## 10. 已知边界

1. **高级筛选三项字段仅计数与保存，不发给后端**：`student_no`、`gender`、`phone` 在 `filterForm` 中可填写，会计入 `activeFilterCount` 徽标并随已保存条件持久化，但点击「筛选」只把 `class_id` 和 `name` 应用到后端查询。后端 `get_students` 也未声明这三个参数。这完全复刻了旧版行为（旧版 `applyFilter` 同样只同步 `name` 和 `filterClassId`），因此用户设置了「性别=女」看到「已设置 1 个筛选条件」时，列表仍返回全部性别学生。同时徽标统计的是未提交的草稿 `filterForm`，修改草稿未点「筛选」时徽标已经变化。
2. **已保存筛选不随分页/导出全量展开，且按浏览器全局 key 存储**：`studentSearches` 存在 `localStorage` 中，同一浏览器不同账号共享同一份列表（不区分用户或租户），清空浏览器数据即丢失；`readSavedSearches` 只过滤非对象元素，若手动篡改 `filters.class_id` 为字符串 `'1'`，传给后端的参数类型可能变为字符串（FastAPI 对可转 int 的字符串会自动转换）。另外加载已保存条件只将 `filters` 合并进表单并立即查询 `class_id/name`，`student_no/gender/phone` 同样只是回填到筛选控件中。
3. **选择状态采用单页口径（翻页/改 pageSize 清空）**：`onPageChange` 与 `onPageSizeChange` 均先执行 `setSelectedIds([])`，因此切换页码或修改每页条数会立即清空所有勾选与批量计数，回翻原页不会恢复之前的勾选（与旧版表格只保留当前页选中项的语义一致，消除了 `selectedIds` 残留 id 与当前页派生计数不一致的问题）。应用筛选、重置筛选、加载已保存条件、批量修改完成、批量生成家长码成功、全选取消时同样会清空 `selectedIds`；唯一不显式清空 `selectedIds` 的刷新是**单个删除后的 `reloadCurrentPage()`**：若被删行原本处于选中状态，因自增主键不复用，该 id 不再出现在新 `students` 中，故不会计入 `selectedStudents` 或批量操作目标，其余未删学生的勾选则继续保留（当前仅按 reviewer 要求最小化修改分页回调）。
4. **批量导入的行号 `row` 前后端口径差异**：前端解析时每行携带 `row = index + 2`（基于 `rawRows` 数组下标；`.csv` 分支用 `sheet_to_json` 的 `blankrows: true` 保留空白行占位，因此常规单行记录 CSV 的 `row` 与文件物理行号一致，`.xlsx` 分支则与 `readExcelRows` 的 `defval` 行数组下标一致）。虽然 `buildBatchImportPayload` 把 `row` 一并发送给 `/api/students/batch`，但**后端组装 `failed_data` 时并未读取请求里的 `row`，而是写入后端循环位置 `i + 1`**（即该条在提交 `students` 数组中的 1-based 序号，不含表头的 2 行偏移）。所以导入预览行与前端空学号警告中的「第 X 行」与导入结果弹窗表格行号列、失败导出表中的行号在文件含空行/过滤行时可能不一致——这一后端行为在迁移前即存在，前端原样展示后端返回的 `item.row`。
5. **失败导出文件不适合直接一键原样重导，且后端非 dict 元素分支有既有缺陷**：`导入失败数据.xlsx` 的表头是 `['行号', '姓名', '学号', '失败原因']`，缺少 `性别`、`电话`、`家长电话`、`地址` 列。虽然它的表头包含必需列 `姓名` 和 `学号`，技术上能被 `parseExcelObjectRows` 识别（`行号`/`失败原因` 列会被忽略），但若直接把它重新导入，缺失的性别会全部默认成 `'male'`、电话和地址会变成空字符串。正确流程是按提示参考失败原因回原模板修正后重新导入。另外，后端 `create_students_batch` 在 `if not isinstance(student_data, dict)` 分支中仍然调用了 `student_data.get(...)`（`app/modules/students/router.py` 第 327 行附近），若请求 `students` 里混入纯数字等非对象元素，后端会抛 `AttributeError` 走 500 而非计入该条失败；前端导入弹窗只提交结构化学生对象，正常文件导入不会触发该分支。
6. **CSV 编码嗅探与分流边界**：`.csv`（正则 `/\.csv$/i`，不区分大小写）在 feature 内 `excelSchema.ts` 解析（UTF-8/GBK `TextDecoder` 嗅探 + `XLSX.read(text, { type: 'string', raw: true })` 字符串解析），已恢复旧版对无 BOM GBK/ANSI 中文 CSV 的支持，并保证 `'001'`、`'01'` 等学号前导零不丢失、不与 `'1'` 碰撞（优于旧版手写 `line.split(',')` 之处在于同时支持按表头名定位列、带引号逗号字段以及统一复用 `parseExcelObjectRows` 的表头/空行/性别校验）。仍有以下边界：嗅探规则是「UTF-8 解码不含 `\ufffd` 即采用 UTF-8」，因此合法 UTF-8 中文 CSV 永远不会误判为 GBK、纯 ASCII CSV 也零误判，但极端构造的字节流若恰好能被 UTF-8 完整解码（不产生 `\ufffd`）仍会被当作 UTF-8；`row = index + 2` 基于 `sheet_to_json` 记录数组下标，若单个带引号单元格内部含换行符（多行字符串字段），其后记录的行号偏移以记录为单位而非物理换行符数（常规单行记录 CSV 完全对应物理行号）；非 `.csv` 扩展名一律走共享 `readExcelRows`（例如把 GBK CSV 改名为 `.xlsx` 仍会走 xlsx/二进制推断路径）；`FileUpload` 的 `accept=".csv,.xlsx"` 只是系统文件选择对话框过滤，代码未在 JS 中拒绝其他扩展名。推荐用户优先使用按模板生成的 `.xlsx`，CSV 支持 UTF-8 或 GBK。另外 jsdom 25 的 `File` 未实现 `Blob.arrayBuffer()`，所以 `readCsvImportFile` 在 `typeof file.arrayBuffer !== 'function'` 时回退 `FileReader.readAsArrayBuffer`（浏览器中始终走原生 `file.arrayBuffer()`）。
7. **文件选择控件不支持拖拽上传**：共享 `FileUpload`（`packages/ui/src/components/FileUpload.tsx`）渲染的是 `className="sr-only"`、带 `tabIndex={-1}` 的原生 file input 和一个带图标的触发按钮，没有旧版上传组件的拖拽区域与文件列表展示，也没有 `onDrop` 处理。它的 `handleChange` 在调用 `onFileSelect(file)` 后立即执行 `event.target.value = ''`，因此清空重选同一文件没有问题；由于界面不显示已选文件名，用户选择文件后的确认反馈主要来自解析后的预览表格、警告或解析成功提示（若解析失败则看内联错误 Alert）。未修改共享组件是因为 `packages/ui` 属于冻结依赖。
8. **名单导出上限 1000 条且只按班级过滤**：后端 `page_size` 上限为 `le=1000`，前端导出固定请求 `page=1, page_size=1000` 且只传 `appliedClassId`（忽略当前 `name` 筛选与页码）。因此未按班级筛选且全校可访问学生超过 1000 人时，导出文件只包含前 1000 名学生。文件名日期取 `toISOString()` 的 UTC 日期，在北京时间 UTC+8 凌晨 0–8 点导出时文件名中的日期会比本地日期早一天（与旧版相同）。
9. **家长码复制与到期时间展示**：`copyParentCode` 调用 `navigator.clipboard.writeText(code)` 后没有 `await` 其结果就立即弹出「已复制到剪贴板」成功 toast（writeText 的 rejection 被静默吞掉）。在非 HTTPS 非 localhost 环境或浏览器拒绝剪贴板权限时，用户会看到成功提示但剪贴板实际未写入。另外列表接口不返回 `parent_code_expires`，所以表格中看不到家长码的到期时间（只有生成/重置接口响应里临时有 `expires_at`，页面仅 toast 新码不展示到期时间，365 天有效期需查阅后端规则）。
10. **批量部分失败会出现多条 toast**：`apiClient` 的全局 `onError` 对每一个失败的单条请求都会弹一次 `toast.error(detail)`，批量删除/批量修改/批量导入的失败在循环或请求结束时又按业务汇总再弹一次汇总 `toast.error`（部分失败时）或显示内联 Alert。单条 CRUD 请求本身前端 `catch` 已保证不再调 `toast.error`（只有「全局 1 次 toast + 1 处内联 Alert」），但批量部分失败受旧版汇总反馈需求与全局拦截器共同作用，通知条数会多于 1。批量删除/批量修改均为逐条 HTTP 循环，非服务端事务，已成功的条目不会因后续条目失败而回滚。
11. **导入结果进度条无分档颜色**：旧版结果弹窗的进度条按成功率 ≥90%、≥70%、其余分别使用绿/橙/红色；共享包 `packages/ui/src/components/Progress.tsx` 的 `Progress` 只接受 `value/max/min`（固定 `bg-primary` 填充色，无 `color` 属性），在共享 UI 包禁止修改的约束下，当前进度条统一使用主题主色，成功率数值与文案仍按原口径精确显示。
12. **学号编辑禁用但仍随完整表单提交**：编辑弹窗中学号输入框 `disabled`，但 `StudentPayload` 会带上原 `student_no` 一起 PUT；后端 `update_student` 对非 `None` 的 `student_no` 会执行同学号查重（排除自身 `Student.id != student_id`），正常不改学号可通过。若因外部并发数据异常导致该生当前学号已与同班另一学生重复，提交其他字段也会因携带了原学号而触发 400 `该班级中学号已存在`（此时需先由后端/管理员清理重复学号）。
