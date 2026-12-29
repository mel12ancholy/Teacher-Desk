# 科目管理（subjects）领域文档

## 1. 职责与边界

本领域负责教师端「科目管理」页面及班级科目共享缓存 hook，覆盖三块业务：

1. **标准科目字典**：全校科目底表的查询、新增、改名、修改默认满分与删除；改名只更新 `Subject.name`，成绩与班级配置均按 `subject_id` 外键关联，因此所有引用处自动显示新名称。
2. **班级科目配置**：按班级维护「班级 × 标准科目」配置（`ClassSubject`），包括任课教师（仅限在职教师）、是否授课（`is_teaching`）、是否成绩相关（`is_score_related`）两个互相独立的开关，以及新增与删除。
3. **考试类型满分配置**：维护「科目 × 考试类型」全局默认满分（`ExamTypeFullScore`），同一组合重复保存为覆盖（upsert），删除后该组合回落到科目默认满分。

同时提供模块级共享的 `useClassSubjects` hook，供成绩录入、批量导入、成绩分析等其他领域按班级读取「成绩相关科目」下拉选项（接口签名保持稳定，供 Task 9 等切片直接消费）。

**明确不负责**：

- 单场考试在特定班级、特定考试日期下的满分实例（`ExamFullScore`）的增删改：该能力属于成绩分析/考试报告领域，后端接口为 `/api/analytics/exam-full-score`（见 `app/modules/analytics/router.py`），本页面只做优先级说明，不调用该接口。
- 年级平均分阈值或按平均分配置满分相关弹窗（归成绩切片 Task 9），本领域不创建、不引用相关组件，也不修改成绩领域（`scores`）目录。
- 任课教师档案与在职状态的维护（归 `teachers` 领域），本页面只读取教师列表并筛选在职教师。
- 后端路由、模型与共享 UI/i18n 包的修改。

## 2. 入口与角色

| 项目 | 说明 |
|---|---|
| 页面路由 | `/subjects`（懒加载注册见 `apps/web/src/app/router.tsx`，路径键为 `../features/subjects/SubjectsPage.tsx`） |
| 页面导出 | `apps/web/src/features/subjects/SubjectsPage.tsx` 默认导出 `export default function SubjectsPage()` |
| 路由守卫 | `apps/web/src/app/guards.ts` 的 `routeAccessDecision`：未登录跳 `/login`；`/subjects` 不在 `apps/web/src/app/navigation.ts` 的 `ADMIN_REQUIRED_PATHS` 中，但受 `pageAccess.hiddenPages` 控制（被配置隐藏时非豁免角色跳 `/dashboard`） |
| 默认 Tab | `standard`（标准科目）；另两个 Tab 值为 `class`（班级科目配置）、`exam-full-scores`（考试类型满分） |
| 管理员（`isAdmin === true`） | 三个 Tab 全部可读；标准科目可新增/编辑/删除；考试类型满分可 upsert/删除；班级科目可配置任意可访问班级 |
| 非管理员（普通教师等登录用户） | 三个 Tab 均可只读查看标准科目与考试类型满分（隐藏写按钮与操作列）；班级科目 Tab 可查看并操作后端授权的班级（后端 `/api/classes` 仅返回可访问班级，非管理员跨班写会被 `_validate_class_access` 以 403 拒绝） |

## 3. 代码地图

前端源码与测试（均位于本领域目录内）：

| 路径 | 职责 |
|---|---|
| `apps/web/src/features/subjects/SubjectsPage.tsx` | 页面入口，组合三个 Tab；挂载时并发拉取班级、标准科目、教师；按 `filterClassId` 拉取班级科目并同步写入共享缓存 |
| `apps/web/src/features/subjects/api.ts` | 全部 HTTP 调用（经 `@web/app/apiClient` 的 `apiClient`，URL 不带 `/api` 前缀、返回值已解包）与 `extractErrorDetail` |
| `apps/web/src/features/subjects/types.ts` | `Subject`、`ClassSubject`、`ExamTypeFullScore`、`SchoolClass`、`Teacher`、`SubjectOption` 及各 Payload/Query 类型 |
| `apps/web/src/features/subjects/constants.ts` | `COMMON_EXAM_TYPES`（后端协议字符串常量）、`ACTIVE_TEACHER_STATUS = '在职'`、`examTypeDisplayLabel`（协议值 → i18n 显示文案） |
| `apps/web/src/features/subjects/validation.ts` | 纯前端校验 `validateSubjectForm`（满分 1..300）与 `validateClassSubjectForm`（科目必选、授课时教师必填 `teacherRequiredWhenTeaching`、纯函数非授课教师不变量 `teacherWhenNotTeaching`） |
| `apps/web/src/features/subjects/useClassSubjects.ts` | 模块级缓存 hook 与纯函数/缓存工具（`useSyncExternalStore` 订阅） |
| `apps/web/src/features/subjects/components/StandardSubjectsPanel.tsx` | Tab 1：标准科目表格、改名提示弹窗、删除确认与引用拦截错误内联展示 |
| `apps/web/src/features/subjects/components/ClassSubjectsPanel.tsx` | Tab 2：班级筛选、行内教师选择与两个独立开关、增改弹窗、删除确认 |
| `apps/web/src/features/subjects/components/ExamTypeFullScoresPanel.tsx` | Tab 3：考试类型满分 upsert 表单、科目筛选、优先级与回落说明、删除 |
| `apps/web/src/features/subjects/SubjectsPage.test.tsx` | 页面 Testing Library 集成测试（14 例） |
| `apps/web/src/features/subjects/api.test.ts` | `apiClient` 调用 URL/参数/请求体序列化测试（5 例） |
| `apps/web/src/features/subjects/validation.test.ts` | 表单校验与协议常量测试（3 例） |
| `apps/web/src/features/subjects/useClassSubjects.test.tsx` | 共享缓存 hook 行为测试（10 例） |
| `apps/web/src/features/subjects/localeParity.test.ts` | 三个领域（subjects、semesters、settings）共 6 个语言 JSON 的 parity 与死 key/动态 key 覆盖测试（5 例） |
| `packages/i18n/src/locales/zh-CN/subjects.json` | 简体中文文案（67 个扁平 key） |
| `packages/i18n/src/locales/en-US/subjects.json` | 英文文案（67 个扁平 key） |

只读参考的后端与共享契约文件（本任务不修改）：

- `app/modules/subjects/router.py`、`app/modules/subjects/schemas.py`、`app/modules/subjects/models.py`：科目、班级科目、考试类型满分接口与约束。
- `app/modules/scores/service.py`、`app/modules/scores/router.py`：满分三层回落解析、场次满分物化与成绩相关资格校验。
- `app/modules/analytics/router.py`：场次满分实例接口 `/api/analytics/exam-full-score`（本领域不调用）。
- `app/modules/classes/router.py`、`app/modules/teachers/router.py`：下拉数据源 `/api/classes`、`/api/teachers`。
- `apps/web/src/app/apiClient.ts`、`apps/web/src/app/authStore.ts`、`apps/web/src/app/router.tsx`、`apps/web/src/app/guards.ts`、`apps/web/src/app/navigation.ts`：HTTP client、登录态、路由与守卫契约。
- `tests/frontend/setup.tsx`：测试渲染辅助 `renderWithProviders`。

## 4. API 表

所有路径均为后端完整路径（含 `/api` 前缀）；前端 `api.ts` 中传给 `apiClient` 的 URL 省略 `/api`（由 `apiClient` 的 `baseURL: '/api'` 拼接）。除 `GET /api/bing-background` 等公开端点外，下表接口均要求登录（`get_current_active_user`），并返回 JSON（前端已解包为 body 本身）。

### 4.1 本页面直接调用的接口

| 完整路径 | 方法 | 权限 | 参数 / 请求体 | 成功响应 | 典型错误 |
|---|---|---|---|---|---|
| `/api/subjects` | GET | 登录用户 | 无 | `SubjectResponse[]`：`{ id, name, teacher_id, full_score }` | 401 |
| `/api/subjects` | POST | 仅管理员 | body `SubjectCreate`：`{ name, full_score?, teacher_id? }`（前端发 `{ name, full_score }`，默认满分 100） | `SubjectResponse` | 403 非管理员；400 `科目名称不能为空`、`科目已存在`、`满分必须大于 0` |
| `/api/subjects/{subject_id}` | PUT | 仅管理员 | body `SubjectUpdate`：`{ name?, full_score?, teacher_id? }`（前端发 `{ name, full_score }`） | `SubjectResponse` | 403；404 `科目不存在`；400 `满分必须大于 0`、`科目「…」已存在，不能重命名为相同名称` |
| `/api/subjects/{subject_id}` | DELETE | 仅管理员 | path `subject_id` | `{ message: '科目删除成功' }` | 403；404；400 `该科目已有 N 条成绩数据引用，禁止删除以保护历史数据` 或 `该科目已被 N 条班级科目配置引用，请先删除相关班级科目配置` |
| `/api/subjects/class/{class_id}` | GET | 登录用户 + 可访问该班级（`_validate_class_access`） | path `class_id` | `ClassSubjectResponse[]` | 403 `无权访问该班级` |
| `/api/subjects/class` | POST | 登录用户 + 可访问目标班级 | body `ClassSubjectCreate`：`{ class_id, subject_id, teacher_id?, is_teaching?, is_score_related? }`（后端默认 `is_teaching=true`、`is_score_related=true`） | `ClassSubjectResponse` | 403；404 `标准科目不存在`；400 `任课教师不存在`、`只能选择在职教师`、`不授课时不能选择任课教师`、`该班级已配置此科目，不能重复配置` |
| `/api/subjects/class/{cs_id}` | PUT | 登录用户 + 该配置所属班级的可访问权限 | body `ClassSubjectUpdate`：`{ teacher_id?, is_teaching?, is_score_related? }`（三字段均可选；**只要携带非 null `teacher_id` 就校验在职，省略键才跳过**） | `ClassSubjectResponse` | 403；404 `班级科目配置不存在`；400 `任课教师不存在`、`只能选择在职教师` |
| `/api/subjects/class/{cs_id}` | DELETE | 登录用户 + 该配置所属班级的可访问权限 | path `cs_id` | `{ message: '班级科目配置删除成功' }` | 403；404；400 `该班级该科目已有 N 条成绩数据，禁止删除；可将「是否授课/是否成绩相关」改为否` |
| `/api/subjects/exam-type-full-scores` | GET | 登录用户 | query `subject_id`（可选整数） | `ExamTypeFullScoreResponse[]`：`{ id, subject_id, subject_name, exam_type, full_score }` | 401 |
| `/api/subjects/exam-type-full-scores` | POST | 仅管理员（`_admin_only`） | body `ExamTypeFullScoreCreate`：`{ subject_id, exam_type, full_score }` | `ExamTypeFullScoreResponse`（存在同组合则覆盖 `full_score`） | 403 `只有管理员可以管理满分配置`；404 `科目不存在`；400 `考试类型不能为空`、`满分必须大于 0` |
| `/api/subjects/exam-type-full-scores/{config_id}` | DELETE | 仅管理员 | path `config_id` | `{ message: '已删除，该科该考试类型回落到科目默认满分' }` | 403；404 `配置不存在` |
| `/api/classes` | GET | 登录用户（按 `get_accessible_class_ids` 过滤） | 无 | `ClassResponse[]`：`{ id, name, grade, created_at, student_count }` | 401 |
| `/api/teachers` | GET | 登录用户 | query `employment_status`（`在职`/`离职`）、`keyword` 均可选（前端当前无参拉全量后本地筛在职） | `TeacherResponse[]`（含 `id, teacher_name, course, phone, employment_status` 等） | 401 |

### 4.2 跨领域关联但本页面不直接调用的接口

| 完整路径 | 方法 | 权限 | 说明 |
|---|---|---|---|
| `/api/analytics/exam-full-score` | PUT / DELETE | 登录用户 + 可访问该班级 | 设置/清除场次满分实例 `ExamFullScore`（query：`class_id, subject_id, exam_type, exam_date, full_score(PUT 必填)`）；归成绩分析领域页面使用 |

## 5. 数据模型与口径

### 5.1 核心类型（`apps/web/src/features/subjects/types.ts`）

- `Subject`：`{ id: number; name: string; teacher_id?: number | null; full_score?: number | null }`。注意后端 `SubjectResponse` **不包含 `created_at`**（见 `app/modules/subjects/schemas.py`），因此标准科目表格只展示 ID、科目名称、默认满分（`full_score ?? 100`）和操作列，不渲染恒为空的创建时间列。
- `ClassSubject`：必填 `id, class_id, subject_id, is_teaching, is_score_related`；可选可空 `class_name, subject_name, teacher_id, teacher_name, teacher_phone, teacher_status, created_at, updated_at`（与后端 `ClassSubjectResponse` 对齐）。
- `ExamTypeFullScore`：`{ id, subject_id, subject_name?, exam_type, full_score }`。
- `SubjectOption`：`{ id: number; name: string }`（其中 `id` 为 `subject_id`，供成绩下拉框直接作为 `subject_id` 值使用）。

### 5.2 `is_teaching` 与 `is_score_related` 口径

- **`is_score_related`（是否成绩相关）**：决定该科目能否参与该班成绩管理。后端 `app/modules/scores/router.py` 的 `_check_subject_score_config` 要求班级存在该 `ClassSubject` 且 `is_score_related=True`，否则录入/导入成绩返回 400（`该班级未配置此科目，请先在科目管理中配置` 或 `该科目未开启「是否成绩相关」，不能参与成绩管理`）。`useClassSubjects` 的 `scoreSubjectsFor` 也只按此标志过滤。
- **`is_teaching`（是否授课）**：表示任课关系，与是否录入成绩**完全独立**（例如某科目由外聘/其他老师授课但不纳入成绩统计，或行政配置成绩相关但暂标非授课均由两个独立开关表达）。后端硬约束：
  - `is_teaching=false` 时后端强制 `teacher_id = None`（POST 与 PUT 均如此）；
  - `POST /api/subjects/class` 若同时传 `is_teaching=false` 和非空 `teacher_id`，直接返回 400 `不授课时不能选择任课教师`。前端弹窗提交前计算 `effectiveTeacherId = form.is_teaching ? form.teacher_id : null`（非授课归一为 `null`），用 `{ ...form, teacher_id: effectiveTeacherId }` 调 `validateClassSubjectForm`：非授课 POST 发归一后的 `teacher_id: null`，绝不触发该 400，也不因表单里残留的 `form.teacher_id` 死锁；纯函数 `validateClassSubjectForm` 自身仍保留 `!is_teaching && teacher_id != null` → `teacherWhenNotTeaching` 分支作为不变量防御，并有单元测试覆盖；
  - `PUT /api/subjects/class/{cs_id}` 中 `teacher_id` 为 `null`（或省略键）时后端**沿用旧教师**（见 `teacher_id = data.teacher_id if data.teacher_id is not None else cs.teacher_id`），随后 `if not is_teaching: teacher_id = None` 强制清空非授课教师；
  - **关键后端规则（离职教师 400 根因）**：PUT 只要 body 携带**非 null** 的 `teacher_id`（无论 `is_teaching` 是 true 还是 false、无论该字段本次有没有改），都会执行「教师存在且 `employment_status == '在职'`」校验，否则返回 400 `任课教师不存在` 或 `只能选择在职教师`；**省略 `teacher_id` 键**则完全跳过该校验并沿用 `cs.teacher_id`。因此前端遵循「只在教师实际变更时携带 `teacher_id`」原则，避免历史绑定离职教师的配置行在切换无关开关时误触发 400。

### 5.3 满分优先级链与物化口径

满分解析以 `app/modules/scores/service.py` 的 `resolve_full_score` 为唯一权威口径，优先级由高到低共四层（前三层对应代码注释的「三层模型」，第四层为兜底）：

1. **场次满分实例** `ExamFullScore(class_id, subject_id, exam_type, exam_date)`：按班级 + 科目 + 考试类型 + 考试日期精确匹配，仅在有 `class_id` 和有效日期时命中，按班级隔离，优先级最高。
2. **考试类型满分** `ExamTypeFullScore(subject_id, exam_type)`：本页面 Tab 3 配置，按「科目 × 考试类型」**全校全局生效**，不区分班级、不区分考试日期。
3. **科目默认满分** `Subject.full_score`：本页面 Tab 1 的默认满分（新建默认 100，数据库非空时生效）。
4. **100 分兜底** `DEFAULT_FULL_SCORE = 100.0`：以上均未命中时使用。

相关规则：

- **保存覆盖**：`POST /api/subjects/exam-type-full-scores` 按 `(subject_id, trim(exam_type))` 查重，已存在则更新 `full_score`，不存在则插入，幂等 upsert。
- **删除回落**：删除某条 `ExamTypeFullScore` 后，该「科目 × 考试类型」在**未生成场次实例**时回落到 `Subject.full_score`（若也未设置则 100）；**已经存在的 `ExamFullScore` 场次实例不受影响**，因为 `resolve_full_score` 第 1 层优先命中实例。
- **物化不覆盖**：成绩批量导入调用 `materialize_exam_full_scores` 时，只为 `(class_id, subject_id, exam_type, exam_date)` 尚不存在的场次实例写入当前解析出的满分；已存在的实例（含教师手工改过的）一律保留不覆盖。因此事后修改 Tab 1 或 Tab 3 的默认值**不会追溯改写已物化的场次实例满分**。
- **得分率分档**（`app/modules/scores/service.py` 的 `rate_band`）：得分率 = `score / full_score * 100%`，`>= 90%` 为 `excellent`（优秀），`>= 60%` 为 `pass`（及格），`< 40%` 为 `low`（低分），其余为 `middle`。满分同时是成绩录入/导入的单科上限校验依据（`0..full_score`）。前端标准科目与考试类型满分的输入范围与旧版一致限定为 `1..300`（后端仅强制 `> 0`）。
- **协议字符串与显示翻译分离**：`COMMON_EXAM_TYPES = ['期中考试', '期末考试', '月考', '测验', '模拟考试']` 存于 `apps/web/src/features/subjects/constants.ts`，下拉 `<option>` 的 `value` 与提交给后端的 `exam_type` 始终是这些中文协议值或用户自定义原串；表格与下拉显示文案经 `examTypeDisplayLabel` 映射到 `subjects:examTypeMidterm` 等 i18n key，未知自定义类型原样显示。`ACTIVE_TEACHER_STATUS = '在职'` 同样是后端 `Teacher.employment_status` 协议值，不做翻译。
- **在职教师口径**：新增/修改配置选择任课教师时只允许选 `employment_status === '在职'` 的教师（`activeTeachers` 过滤 + 后端双重校验）。若历史配置行绑定的 `teacher_id` 不在 `activeTeachers` 中（离职教师或历史遗留），行内下拉与编辑弹窗教师下拉都会额外渲染**唯一一个** `<option value={teacher_id}>` 用于正确回显，文案为 `{教师姓名}{t('inactiveTeacherSuffix')}`（zh `（已离职）`、en 带前导空格的 ` (Former)`，用 JSX 相邻表达式渲染而非字符串 `+` 拼接，不会与在职选项重复）；用户不能改选其他离职教师，改选在职教师后提交才会携带新 `teacher_id`。

## 6. 前端交互与状态流

### 6.1 页面级数据流（`SubjectsPage.tsx`）

1. 挂载执行 `Promise.allSettled([listClasses(), listSubjects(), listTeachers()])`，单个接口失败不拖垮其他数据源；失败项把首个后端 `detail` 写入页级 `<Alert variant="error">`。
2. 班级列表返回后确定默认 `filterClassId`：若 `useAuthStore.getState().classId` 在班级列表中则优先选它（与教师本人班级一致），否则选第一个班级；无班级时为 `null`。
3. `filterClassId` 变化触发 `getClassSubjects(filterClassId)`：用 `cancelled` 标志防止切换班级时乱序覆盖和卸载后 setState；成功结果同时 `setClassSubjects` 并调用 `writeClassSubjectsCache` 同步到 `useClassSubjects` 共享缓存。
4. 标准科目新增/编辑/删除成功后调用 `handleStandardChanged`，并发刷新标准科目与当前班配置（因改名会影响班级行 `subject_name`）；班级科目行内操作与弹窗保存后调用 `handleClassSubjectsRefresh` 重拉当前班配置并写回共享缓存。
5. Tab 3 的 `ExamTypeFullScoresPanel` 三个面板保持挂载（`Tabs` 非激活面板隐藏不卸载），靠 `active={activeTab === 'exam-full-scores'}` 控制惰性请求：未激活时不请求 `/subjects/exam-type-full-scores`，首次激活及之后 `subjectFilter` 变化时才请求。

### 6.2 Tab 1：标准科目（`StandardSubjectsPanel.tsx`）

- 卡片标题 `standardSubjectsCount`（含 `{count}`），上方说明 `defaultFullScoreTip` 并作为表头 tooltip（`title` 属性）。
- 新增/编辑弹窗：科目名 `Input`（默认空）+ 默认满分 `InputNumber`（`min=1 max=300 step=10`，默认 100），`FormField` 内联 `error` 显示前端校验错误；编辑模式顶部显示 `<Alert variant="info">` 改名同步提示（`renameSyncTip`）。
- 提交：前端校验失败不发请求；成功发 `POST /subjects` 或 `PUT /subjects/{id}`（body `{ name: trim 后名称, full_score }`），分别 `toast.success(standardSubjectCreated / renameSuccess)`，关闭弹窗并刷新。
- 删除：`confirmDialog`（`danger: true`，确认文案 `common:delete`）→ 确认后 `DELETE` → 成功 `toast.success(standardSubjectDeleted)` 并刷新；400 引用拦截把后端 `detail` 显示在卡片内 `<Alert variant="error">`。

### 6.3 Tab 2：班级科目配置（`ClassSubjectsPanel.tsx`）

- 卡片右上：班级 `Select`（`filterClassId`）+ `新增班级科目` 按钮（`disabled={!filterClassId}`，所有角色可见；后端负责越权 403）。
- 表格列：科目名称、任课教师（行内 `Select`，非授课或行更新中时禁用）、电话、是否授课 `Switch`、是否成绩相关 `Switch`、配置时间（`formatDateTime` 或 `-`）、编辑/删除按钮。操作列对所有角色显示（后端按班级权限控制）。
- **行内教师下拉选项规则（避免重名/假选项）**：
  - 仅在 `row.teacher_id == null` 时渲染 `<option value="">{t('selectActiveTeacher')}</option>`；当 `row.teacher_id != null` 时**不渲染**空 option（既不制造可点的假空选项，也避免空 option 曾显示 `row.teacher_name` 与真实教师 option 同名重复）；
  - 其后渲染全部 `activeTeachers`（有 `course` 用 `teacherWithCourse`），最后仅在 `row.teacher_id != null` 且不在 `activeTeachers` 中时补一个带 `inactiveTeacherSuffix` 后缀的兜底 option（不重复）；
  - 选择在职教师 `value` 时提交 `{ teacher_id: Number(rawValue), is_teaching: row.is_teaching, is_score_related: row.is_score_related }`（所选教师必为在职，不会触发 400）。
- **两个开关独立提交**：
  - 切 `is_teaching`：切为 `false` 提交 `{ teacher_id: null, is_teaching: false, is_score_related: row.is_score_related }`（关闭授课清空教师但保留 `is_score_related`）；切回 `true` 提交 `{ is_teaching: true, is_score_related: row.is_score_related }`（省略 `teacher_id`，后端沿用原值且不重新校验历史教师）；
  - 切 `is_score_related`：**只提交 `{ is_score_related: next }`**（省略 `teacher_id` 和 `is_teaching`），即使该行绑定的是离职教师也不会 400；
  - 每次提交用 `busyIds` 防同一行重复并发操作，失败显示面板 `<Alert variant="error">`（后端 `detail`，拦截器已统一 `toast.error` 一次）。
- 新增/编辑弹窗：
  - 班级只读输入框；科目 `Select` 使用 `availableSubjects`（全部标准科目减去本班已配置科目；编辑时补回当前科目且 `Select` 禁用）；
  - 是否授课、是否成绩相关用 `RadioGroup`（`common:yes`/`common:no`）；任课教师 `Select` 在 `!form.is_teaching` 时整体禁用；**不传 `placeholder`**（`packages/ui` 的 `Select` 在传 `placeholder` 时会生成不带 `disabled` 的空 option），而是自绘空 option：`is_teaching=true` 时 `<option value="" disabled>`、`!is_teaching` 时 `<option value="">`（文案均为 `selectActiveTeacher`），随后是在职教师与编辑态离职兜底 option（`editing?.teacher_id != null` 且不在 `activeTeachers` 时渲染一次，带 `inactiveTeacherSuffix`）；
  - **清除教师按钮只在非授课出现**：仅 `!form.is_teaching && form.teacher_id != null` 时渲染 `清除教师` 按钮（点击把本地 `form.teacher_id` 置 `null`）；`is_teaching=true` 时无清除按钮、空 option 也 `disabled`，杜绝「以为清空教师、实际后端忽略 `teacher_id=null` 保留原教师」的假成功；
  - **提交校验与无死锁归一**：`effectiveTeacherId = form.is_teaching ? form.teacher_id : null`，校验 `validateClassSubjectForm({ ...form, teacher_id: effectiveTeacherId })`——未选科目 `subjectRequired`、授课但未选教师 `teacherRequiredWhenTeaching` 时 `toast.warning` 且不发请求；`!form.is_teaching` 时 `effectiveTeacherId` 恒为 `null`，因此切到非授课后**不点清除按钮直接保存**也能一次成功（后端强制清教师，不会卡在 `teacherWhenNotTeaching` 死锁）；
  - **弹窗 PUT/POST body**：
    - 编辑 PUT 固定带 `is_teaching`、`is_score_related`，仅当 `effectiveTeacherId !== (editing.teacher_id ?? null)` 时携带 `teacher_id`（例如未改教师的离职绑定行只切 `is_score_related` 时 body 为 `{ is_teaching: true, is_score_related: false }`；关闭授课使有效教师从非空变为 `null` 时 body 为 `{ is_teaching: false, is_score_related, teacher_id: null }`）；
    - 新增 POST 发送 `{ class_id, subject_id, teacher_id: effectiveTeacherId, is_teaching, is_score_related }`；
    - 成功分别 `toast.success(classSubjectCreated / classSubjectUpdated)`、关窗并刷新。
- 删除：`confirmDialog`（文案含班级名与科目名）→ `DELETE /subjects/class/{id}` → 成功 `toast.success(common:deleteSuccess)`；若已有成绩被后端 400 拒绝，面板内 `<Alert variant="error">` 原样展示 `detail`（含建议改为不授课/不成绩相关的可执行提示）。

### 6.4 Tab 3：考试类型满分（`ExamTypeFullScoresPanel.tsx`）

- 顶部 `<Alert variant="info">`（`examTypeFullScoreTip`）完整说明四层优先级与「已物化实例不被覆盖」，下方 `fallbackHint` 说明删除回落规则。
- 管理员可见 upsert 表单：科目 `Select`（默认第一个科目）、考试类型 `Select`（`COMMON_EXAM_TYPES` 五项，`placeholder` 为空值选项）、自定义考试类型 `Input`（非空时优先于下拉选择，等价于旧版下拉自由创建）、满分 `InputNumber`（默认 100，范围 1..300）、保存按钮。非管理员只显示筛选与只读表格。
- 保存校验：缺科目或最终考试类型为空 `toast.warning(selectSubjectAndExamType)`；满分不在 1..300 `toast.warning(fullScoreRangeError)`。成功 `toast.success(examTypeFullScoreSaved)`、清空自定义输入并重拉列表。
- 列表上方另有独立的科目筛选 `Select`（含「全部科目」空值项），对应 `GET /subjects/exam-type-full-scores?subject_id=` 参数；不传筛选时单参数调用无 query。
- 删除与旧版一致**不弹确认框**，直接 `DELETE /subjects/exam-type-full-scores/{id}`，成功 `toast.success(examTypeFullScoreDeleted)`，失败显示面板内联 `Alert`。`examTypeFullScoreDeleted` 与页面下方 `fallbackHint` 文案均明确区分：删除后**未生成场次实例**的组合回落到科目默认满分（未设置按 100 兜底），而**已生成场次满分实例的考试保持原满分不变，可在成绩页按场次调整**，避免用户误以为删配置会改写已建场次满分。

### 6.5 `useClassSubjects.ts` 共享缓存状态流

- 模块级单例状态 `{ cache: Record<string, ClassSubject[]>, loadingCount: number }`，通过 `useSyncExternalStore` 订阅不可变快照，所有 hook 实例共享同一份缓存。
- `ensureClassSubjects(classId)`：
  - `classId` 为空（`null`/`undefined`/`0`/`''`）直接 `Promise.resolve([])`，不发 HTTP；
  - `cache` 已有该 key（`hasOwnProperty` 判断，缓存 `[]` 也视为已加载，与旧版缓存语义一致）直接返回缓存；
  - 有同 key 在途请求（`inFlight: Map<string, Promise<ClassSubject[]>>`）直接复用该 Promise，并发去重；
  - 请求成功写数组缓存；失败吞错写 `[]` 并 resolve `[]`（**绝不 reject**，与旧版行为一致；错误 toast 由 `apiClient` 拦截器统一负责）；
  - 缓存读写与 `loadingCount` 增减不依赖组件挂载状态，因此组件卸载后请求完成也不会触发 React setState 警告。
- **同步读函数不受陈旧闭包影响（M-1）**：`scoreSubjectsFor`、`teachingSubjectsFor`、`classSubjectsFor` 函数体内部直接读取模块级最新的 `storeState.cache`，而不是闭包捕获的 `state.cache`；`useCallback` 的依赖数组仍保留 `[state.cache, subjectsSource]` / `[state.cache]` 以保证 React 订阅方在缓存更新时正常重渲染。因此即便调用方保存了**首次 render** 返回的旧函数引用，在 `await ensureClassSubjects(classId)` 完成后立即调用该旧引用，也能拿到刚写入缓存的最新 `{ id, name }[]` / `ClassSubject[]`。
- **失效与在途请求竞态防护（M-2，generation 机制）**：
  - 模块维护 `globalGeneration`（初始 0）与 `keyGenerations: Map<string, number>`；请求启动时捕获当前 `globalGeneration` 与该 key 的 `keyGenerations` 快照；
  - `invalidateClassSubjectsCache()`（无参全量失效）递增 `globalGeneration`、清空 `inFlight` 并清空 `cache`；`invalidateClassSubjectsCache(classId)`（单 key）递增该 key 的 generation、删除对应 `cache[key]` 与 `inFlight` 项；`writeClassSubjectsCache(classId, rows)` 也先递增该 key 的 generation 再写入（使手动写入不被旧在途响应覆盖）；
  - `.then` 与 `.catch`（写 `[]`）**仅当全局 generation 与该 key generation 均未变化时**才写缓存，过期请求的迟到成功响应或迟到失败都不会覆盖更新的缓存数据；
  - `.finally` **仅当 `inFlight.get(key) === 当前 request Promise`** 时才 `delete`，避免旧请求完成时误删新请求的 `inFlight` 记录；`loadingCount` 在每次启动时 +1、每个请求自身的 `finally` 中无条件 `-1`（`Math.max(0, ...)` 保护），保证并发失效/重发下计数配平。
- **失败缓存 `[]` 的重试契约（M-3）**：由于失败会缓存 `[]`（且 `hasOwnProperty` 命中即视为已缓存），后续直接调 `ensureClassSubjects(classId)` 不会重发请求，返回的 `[]` 也无法区分「该班确实未配置科目」与「上次请求失败」。因此**重试或重新进入页面刷新前，必须先调用 `invalidateClassSubjectsCache(classId)`（或 hook 返回的 `invalidateClassSubjects(classId)`）再调 `ensureClassSubjects(classId)`**，绝不能仅凭 `[]` 断定未配置科目。跨账号退出登录时的模块缓存统一清理由控制方安排在 Task 15（`authStore` 侧）处理，本任务不修改 `authStore.ts`。
- 外部可通过 `invalidateClassSubjectsCache(classId?)` 失效单个或全部缓存，或通过 `writeClassSubjectsCache(classId, rows)` 直接写入已拉取数据（`SubjectsPage` 正是用它保持 Tab 2 与共享缓存一致）。

## 7. 跨模块依赖

| 依赖方 / 被依赖方 | 路径或标识 | 使用方式与边界 |
|---|---|---|
| `@web/app/apiClient` | `apps/web/src/app/apiClient.ts` | 全部请求经 `apiClient.get/post/put/delete`，路径不带 `/api`，返回已解包数据；后端非 2xx 且含字符串 `detail` 时拦截器已统一调用一次 `toast.error(detail)`，组件 catch 内**不再**调用 `toast.error`，只把 `extractErrorDetail` 结果放进内联 `<Alert variant="error">`（纯前端表单校验才用 `toast.warning`），保证单一错误提示 |
| `@web/app/authStore` | `apps/web/src/app/authStore.ts` | 读取 `isAdmin` 控制写控件显隐；读取 `classId`（及 `getState()`）确定默认班级。不直接修改 store |
| 路由与守卫 | `apps/web/src/app/router.tsx`、`apps/web/src/app/guards.ts`、`apps/web/src/app/navigation.ts` | 显式映射 `/subjects` 默认导出页面；守卫控制登录与页面可见性（本领域未改动这些文件） |
| `@teacher-desk/ui` | `packages/ui`（源码位于 `packages/ui/src`） | 使用 `PageHeader, Tabs, Card, Table, Dialog, FormField, Input, InputNumber, Select, Switch, RadioGroup, Label, Button, Alert, Empty, confirmDialog, toast`；Dialog 传 `onSubmit` 时 footer `type="submit"` 走表单提交 |
| `@teacher-desk/i18n` 与 `react-i18next` | `packages/i18n/src/locales/zh-CN/subjects.json`、`packages/i18n/src/locales/en-US/subjects.json` | `useTranslation('subjects')` 读取本领域 key，`t('common:xxx')` 读取跨域按钮文案；`useFormatters().formatNumber`（满分格式化）与 `formatDateTime`（配置时间格式化）；不修改 `common.json`、不做 key 拼接 |
| 成绩切片（消费方，Task 9） | `scores` 领域目录（本任务不创建、不修改） | 消费 `useClassSubjects(subjectsSource)`：`await ensureClassSubjects(classId)` 后用 `scoreSubjectsFor(classId)` 取得 `SubjectOption[]`（`classSubjectsCache` 是普通对象 `Record<string, ClassSubject[]>`，无 `.value`；三个 `*For` 同步读函数均实时读模块缓存，旧闭包亦安全）；重试或重新进入需先 `invalidateClassSubjectsCache(classId)` 再 `ensureClassSubjects`；在成绩录入/批量导入弹窗中按 `is_score_related` 过滤科目，并理解满分三层解析口径 |
| 成绩分析切片（场次满分） | `/api/analytics/exam-full-score`（`app/modules/analytics/router.py`） | 单场考试满分实例的查看与修改由分析/报告页面负责，与本页 Tab 3 的全局类型默认满分互补 |
| 超行分与任课教师数据源 | `app/modules/teachers/router.py`、`app/modules/classes/router.py` | 只读消费 `GET /api/teachers`、`GET /api/classes` |

## 8. 测试与验收

本领域共 6 个测试文件、37 个测试用例（其中 `localeParity.test.ts` 为三个领域共享；连同 semesters 3 个文件 7+4+1=12 例、settings 3 个文件 15+3+5=23 例，合计 11 个测试文件 72 例）：

| 测试文件 | 用例数 | 覆盖重点 |
|---|---|---|
| `apps/web/src/features/subjects/SubjectsPage.test.tsx` | 14 | 三 Tab 渲染与考试满分惰性 GET；默认满分 100 与空名校验；改名提示与 PUT；标准删除取消/400 引用 detail 内联且无重复 `toast.error`/成功删除；默认选本人 `class_id` 与两个开关独立提交精确 payload（`is_score_related` 只发 `{ is_score_related }`）；行内下拉有教师时无空 option、无教师时空 option 文案为 `selectActiveTeacher`；离职教师行内 option 带 `inactiveTeacherSuffix` 后缀且不重复、切 `is_score_related` body 不含 `teacher_id` 且成功；弹窗 `availableSubjects` 过滤、授课无教师 `teacherRequiredWhenTeaching` 拦截不发 POST、`is_teaching=true` 无清除按钮且空 option disabled、切非授课后清除按钮可用并一次 POST 成功；编辑未改教师时 PUT 不含 `teacher_id`；离职教师弹窗回显后缀 option、只改 `is_score_related` 成功且不含 `teacher_id`、改选在职教师后 body 带新 `teacher_id`；关闭 `is_teaching` 不点清除按钮直接保存一次成功（无死锁）；班级删除确认与 400 成绩引用 detail；考试满分 upsert 常用/自定义类型、`subject_id` 筛选、删除回落提示与缺类型 warning；非管理员只读标准/满分但可配班级；`en-US` 英文渲染 |
| `apps/web/src/features/subjects/api.test.ts` | 5 | spy `apiClient` 校验 URL（无 `/api` 前缀）、`params`（无筛选时单参调用）与 body 精确序列化；`extractErrorDetail` 仅取字符串 `detail` |
| `apps/web/src/features/subjects/validation.test.ts` | 3 | `validateSubjectForm`、`validateClassSubjectForm` 全部分支（含 `teacherRequiredWhenTeaching` 与纯函数 `teacherWhenNotTeaching`），`COMMON_EXAM_TYPES` 与 `ACTIVE_TEACHER_STATUS` 协议值、`examTypeDisplayLabel` 回退 |
| `apps/web/src/features/subjects/useClassSubjects.test.tsx` | 10 | 纯过滤函数与 `SubjectOption` 映射；falsy `classId` 不发请求；模块缓存只拉一次与 `scoreSubjectsFor` 回退；失败缓存 `[]` 且不 reject；`loading` 响应式与卸载安全；单班/全量缓存失效；首次 render 旧闭包在 `ensure` 后立即读取最新模块缓存；invalidate 后旧在途 A 晚于新请求 B 返回不覆盖 B 且不破坏缓存命中；旧失败请求迟到 reject 不写 `[]` 覆盖新数据；手动 `writeClassSubjectsCache` 后旧迟到响应不覆盖 |
| `apps/web/src/features/subjects/localeParity.test.ts` | 5 | 直接 `fs.readFileSync` 读取 6 个 JSON：zh/en key 集合完全一致、非空字符串；`@formatjs/icu-messageformat-parser` `parse` 参数类型与 select/plural/tag 签名 parity；`intl-messageformat` 编译与带参 smoke format；英文零中文、非占位复制值；无 `$t(` 与 `_one` 等复数后缀 key；扫描三领域非测试源码 `t('literal')` 加 `subjects` 动态 key（`constants.ts` 考试类型 label 与 `validation.ts` `ClassSubjectValidationReason` 联合字面量），断言所有用到的 key 双语存在且 JSON **无未使用死 key** |

验收命令（在仓库根目录执行）：

```bash
# GREEN（严格限定本任务三个目录，单线程避免并发干扰）
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/subjects apps/web/src/features/semesters apps/web/src/features/settings

# 三个目录各自的 i18n AST 检查
node scripts/i18n_check.mjs --scope apps/web/src/features/subjects
node scripts/i18n_check.mjs --scope apps/web/src/features/semesters
node scripts/i18n_check.mjs --scope apps/web/src/features/settings

# 根 tsc（输出保存 .cache/task8-tsc.txt，本领域三目录须 0 error）
npx tsc -p tsconfig.json --noEmit
```

最近一次实测结果（Review Fix Round 1 后）：Vitest `Test Files 11 passed (11)`、`Tests 72 passed (72)`、exit 0、`stderr` 计数 0、无任何 `act(...)` 警告；三次 `i18n_check` 分别检查 9 / 4 / 3 个源文件，均 `0 violations`、exit 0；根 `npx tsc -p tsconfig.json --noEmit` exit 0（全仓 0 error，自有 `features/subjects`、`features/semesters`、`features/settings` 亦 0 error，输出保存于 `.cache/task8-tsc.txt`）。测试约定：统一用 `renderWithProviders`（来自 `tests/frontend/setup.tsx`）与 `userEvent.setup()`，每次渲染后 `flushAsync` 排空微任务，`afterEach` 先 drain 并 `cleanup()` 再恢复 mocks 和重置 `useAuthStore`/localStorage。

## 9. 常见修改指南

1. **新增或调整考试类型显示文案**：不要修改 `COMMON_EXAM_TYPES` 中的协议值（否则数据库已有 `exam_type` 字符串无法匹配，导致考试类型满分查不到而错误回落到科目默认满分）。若要改界面显示文字，只改 `packages/i18n/src/locales/zh-CN/subjects.json` 与 `en-US/subjects.json` 中 `examTypeMidterm` 等 label key；若后端新增一种常用类型，再同步在 `constants.ts` 的 `COMMON_EXAM_TYPES` 与 `EXAM_TYPE_LABEL_KEYS` 中成对添加，并在两个 JSON 中加同名 key。
2. **修改满分上下限**：当前前端校验上限 300 定义在 `validation.ts`（`validateSubjectForm`）、`StandardSubjectsPanel.tsx`（`InputNumber max`）和 `ExamTypeFullScoresPanel.tsx`（校验与 `InputNumber`）三处；后端仅限制 `full_score > 0`。调整时需同步这三处及 `validation.test.ts`、`SubjectsPage.test.tsx`，并与成绩切片确认录入上限口径一致。
3. **修改 `useClassSubjects` 返回结构或过滤口径**：这是跨切片公共契约（成绩录入/导入依赖），改动前必须检查所有消费方并同步更新 `useClassSubjects.test.tsx`、本 README 第 5/6 节及 `task-8-report.md` 中的签名说明。切勿把 `ensureClassSubjects` 改成失败 reject（会破坏成绩页静默回退逻辑），勿让缓存 key 与 `String(classId)` 脱钩，勿删 generation 与 `inFlight.get(key) === request` 保护（防旧响应覆盖新缓存），也勿把同步 `*For` 函数改回读闭包快照（否则旧引用读不到新缓存）。消费方重试必须先 invalidate 再 ensure。
4. **给标准科目增加新列**：先确认后端 `app/modules/subjects/schemas.py` 的 `SubjectResponse` 确实返回该字段（例如后端当前不返回 `created_at`）；只改前端类型并假设字段存在会导致恒显示 `-`。
5. **新增 API 或改路径**：只在 `api.ts` 中封装并使用不带 `/api` 前缀的路径，组件内禁止裸 `fetch`/axios 或拼 `/api`；在 `api.test.ts` 中补 spy 参数断言。
6. **修改文案或按钮**：新增 key 必须同时写入 zh-CN 和 en-US 的 `subjects.json`（扁平 camelCase，参数名两边一致，避免英文撇号、尖括号标签与 `$t(`），运行本目录 `i18n_check` 与 `localeParity.test.ts`。弹窗表单如需 jsdom 提交校验，继续使用 `validate*` + `FormField error`，不要加原生 `required` 属性导致浏览器拦截自定义错误渲染。
7. **调整权限显隐**：标准科目与考试类型满分的写入口必须保持 `isAdmin` 门控（后端强制 admin）；班级科目写入口不要仅按 `isAdmin` 隐藏（教师可配置本人班级），越权防护依赖后端 `_validate_class_access`，前端展示后端返回的 403 `detail` 即可。

## 10. 已知边界

1. **已物化场次满分不被追溯更新**：修改标准科目默认满分或考试类型满分后，已经物化或手工设置过的 `ExamFullScore` 场次实例保持原值。若用户期望已录考场次按新默认值执行，需到成绩分析相关页面清除/修改场次满分实例（`DELETE /api/analytics/exam-full-score` 后会立即按上层默认回落）。
2. **删除考试类型满分配置仅影响未物化组合**：删除 Tab 3 配置后的成功 toast（`examTypeFullScoreDeleted`）与页面 `fallbackHint` 已同时写明「未生成场次实例回落默认满分、已生成场次实例保持原满分可在成绩页按场次调整」；已存在的 `ExamFullScore` 优先命中第 1 层，不回落。
3. **教师清空与离职绑定受后端 PUT 语义约束**：后端 PUT 中 `teacher_id: null` 本身不触发清空（沿用旧值），而 `is_teaching=false` 会强制清空教师；同时 PUT 携带非 null `teacher_id` 会校验在职。前端已对齐该语义：行内有教师时不渲染空 option，弹窗只在 `!is_teaching` 提供 `清除教师` 按钮与可选空占位，授课状态下无清除按钮且空 option disabled；关闭授课后直接保存通过 `effectiveTeacherId = null` 一次成功。后端目前没有「保持 `is_teaching=true` 但清空任课教师」的独立写协议，若业务后续要求「授课但暂不指定教师」，需后端调整校验与 `teacher_id` 语义。另：`useClassSubjects` 为模块级内存缓存，跨账号退出登录的统一缓存清理安排由 Task 15 在 `authStore` 处理（本任务未改 `authStore.ts`），在那之前若同 SPA 会话切换账号且未刷新页面，消费方可在班级切换/挂载时按需调用 `invalidateClassSubjectsCache()`。
4. **编辑已有配置不能更换科目**：`ClassSubject` 的唯一性为 `(class_id, subject_id)`，且已有成绩按 `subject_id` 关联，故编辑弹窗禁用科目下拉（与旧版一致）；换科目需先删除旧配置（无成绩引用时）再新增。
5. **行内删除考试类型满分无二次确认**：为保持与旧版一致的快速操作体验未加 `confirmDialog`（旧版即直接删除并 toast 提示回落），误删后可用相同「科目 × 类型」重新保存恢复。
6. **非管理员加载 `/api/classes` 只返回其可访问班级**：若学校未给普通教师分配班级（`class_id` 为空或不在可访问列表中），Tab 2 会显示空态/无班级可选，新增按钮禁用，属正常权限表现。
7. **`en-XA` 伪语言资源未生成**：按并行纪律本任务不运行伪语言生成脚本、不创建 `en-XA/*.json`，也不运行包含 `en-XA` 全量断言的 `packages/i18n` 测试包测试；统一由控制方在切片合并后生成。
