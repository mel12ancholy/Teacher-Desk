# 学期管理（semesters）领域文档

## 1. 职责与边界

本领域负责教师端「学期管理」页面，维护全校学期字典 `Semester`，功能包括：

- 学期列表查询（含状态徽章、创建时间与口径说明）。
- 新增学期（默认年份为当前自然年）、编辑学期（修改名称与年份）。
- 删除学期（真实确认弹窗；有超行分明细引用时展示后端 400 原因；无明细时后端连带清理孤儿汇总行）。
- 初始化默认学期（`POST /api/semesters/init`）：真实 `confirmDialog` 先确认，只补缺不覆盖已有数据，成功后提示当前学期总数。

**明确不负责**：

- 「当前学期 / 当前启用学期」的切换与指定：后端 `Semester` 只有 `is_active` 字段，且**没有任何接口可以修改 `is_active` 或切换当前学期**（`SemesterCreate.is_current` 会被后端忽略），因此本页面把状态作为只读徽章展示，并在说明条中写明口径，不提供虚假的切换开关。
- 成绩、考试记录上的学期文本字段维护：成绩表里的 `semester` 字段在成绩域（`app/modules/scores`）中按字符串存取，不由本页面直接读写；本页面删除学期校验关联的是超行分表 `DetailConductScore.term_id` / `SummaryConductScore.term_id`。
- 超行分明细与汇总记录本身的增删改（归超行分领域页面）。
- 后端接口、数据模型、共享 UI/i18n 包的修改。

## 2. 入口与角色

| 项目 | 说明 |
|---|---|
| 页面路由 | `/semesters`（懒加载映射见 `apps/web/src/app/router.tsx`：`../features/semesters/SemestersPage.tsx`） |
| 页面导出 | `apps/web/src/features/semesters/SemestersPage.tsx` 默认导出 `export default function SemestersPage()` |
| 路由级权限 | 在 `apps/web/src/app/navigation.ts` 的 `ADMIN_REQUIRED_PATHS` 中包含 `'/semesters'`，故 `apps/web/src/app/guards.ts` 的 `routeAccessDecision` 会把非管理员访问重定向到 `/dashboard`；同时受 `pageAccess.hiddenPages` 规则约束 |
| 管理员（`isAdmin === true`） | 可查看列表、新增学期、编辑学期、删除学期（有明细引用会被后端 400 拒绝）、点击「初始化默认学期」并经确认后执行初始化 |
| 非管理员 | 正常路由导航下不可进入本页（守卫重定向）；即使组件被单独挂载渲染，页面自身也做防御式只读处理：隐藏「初始化默认学期」「新增学期」与每行「编辑/删除」按钮及操作列，`is_active` 仅以只读徽章展示（后端写接口同样强制 `require_admin` 返回 403） |

## 3. 代码地图

本领域源码、测试与文案文件：

| 路径 | 职责 |
|---|---|
| `apps/web/src/features/semesters/SemestersPage.tsx` | 默认导出页面组件：列表加载、状态说明 Alert、`is_active` 徽章、新增/编辑弹窗、删除确认、初始化确认与内联错误展示 |
| `apps/web/src/features/semesters/api.ts` | `listSemesters`、`createSemester`、`updateSemester`、`deleteSemester`、`initSemesters`、`extractErrorDetail` |
| `apps/web/src/features/semesters/types.ts` | `Semester`、`SemesterPayload`、`SemesterInitResponse` 类型定义 |
| `apps/web/src/features/semesters/validation.ts` | `MIN_SEMESTER_YEAR = 2020`、`MAX_SEMESTER_YEAR = 2030`、`validateSemesterForm`（名称 trim 非空、年份为 2020..2030 整数） |
| `apps/web/src/features/semesters/SemestersPage.test.tsx` | 页面 Testing Library 测试（7 例） |
| `apps/web/src/features/semesters/api.test.ts` | `apiClient` 请求 URL/方法/请求体与解包断言（4 例） |
| `apps/web/src/features/semesters/validation.test.ts` | 年份边界与名称校验测试（1 例） |
| `packages/i18n/src/locales/zh-CN/semesters.json` | 简体中文文案（24 个扁平 key） |
| `packages/i18n/src/locales/en-US/semesters.json` | 英文文案（24 个扁平 key） |

关联只读文件（本任务不修改）：

- 后端：`app/modules/semesters/router.py`、`app/modules/semesters/schemas.py`、`app/modules/semesters/models.py`、`app/modules/conduct/models.py`（`SummaryConductScore`、`DetailConductScore` 外键引用）。
- 前端共享与测试：`apps/web/src/app/apiClient.ts`、`apps/web/src/app/authStore.ts`、`apps/web/src/app/router.tsx`、`apps/web/src/app/guards.ts`、`apps/web/src/app/navigation.ts`、`packages/i18n/src/locales/zh-CN/common.json`、`packages/i18n/src/locales/en-US/common.json`、`tests/frontend/setup.tsx`。
- 跨领域 parity 测试：`apps/web/src/features/subjects/localeParity.test.ts`（统一读取并校验 semesters 的两个 JSON）。

## 4. API 表

下表路径均含 `/api` 前缀（与后端 `APIRouter(prefix="/api/semesters")` 及路由装饰器一致）；前端 `api.ts` 传给 `apiClient` 的 URL 不带 `/api`，返回值已是解包后的 body。

| 完整路径 | 方法 | 权限 | 参数 / 请求体 | 成功响应 | 典型错误与说明 |
|---|---|---|---|---|---|
| `/api/semesters` | GET | 登录用户（`get_current_active_user`） | 无 | `SemesterResponse[]`：`{ id, name, year, is_active, created_at }`，按 `year` 降序、`name` 降序排列 | **空表副作用**：若查询结果为空且当前用户是管理员，后端先调用 `init_default_semesters` 补齐 4 个默认学期再返回；非管理员空表不会触发初始化，返回 `[]` |
| `/api/semesters` | POST | 仅管理员（`require_admin`） | body `SemesterCreate`：`{ name: string, year: int, is_current?: bool }`（前端只发 `{ name, year }`） | `SemesterResponse`（后端固定写入 `is_active=True`） | 403 `只有管理员可以管理学期`；400 `学期名称已存在` |
| `/api/semesters/{semester_id}` | PUT | 仅管理员（`require_admin`） | path `semester_id`；body 后端声明为 `SemesterCreate`（前端发 `{ name, year }`） | `SemesterResponse`（后端只更新 `name` 和 `year`） | 403；404 `学期不存在`；400 `学期名称已存在`（排除自身 ID 后重名）；后端忽略 `is_current` 且不修改 `is_active` |
| `/api/semesters/{semester_id}` | DELETE | 仅管理员（`require_admin`） | path `semester_id` | `{ message: '学期删除成功' }` | 403；404 `学期不存在`；400 `该学期已有 N 条超行分明细记录，请先在「超行分管理」中删除该学期的记录后再删除学期`；500 其他删除异常。若无明细，后端在同一事务中先删除 `SummaryConductScore.term_id == id` 的孤儿汇总行再删除学期 |
| `/api/semesters/init` | POST | 仅管理员（`require_admin`） | **无请求体**（前端 `apiClient.post('/semesters/init')` 单参调用，不传 body） | `{ message: '初始化成功', count: number, semesters: SemesterResponse[] }` | 403。`init_default_semesters` 按 `name` 查重补缺 `2024-1`、`2024-2`、`2025-1`、`2025-2`（年份分别为 2024、2024、2025、2025，`is_active=True`），不修改、不删除已有学期。注意 **`count` 是初始化后的学期总数 `len(semesters)`**，不是本次新增条数 |

说明：后端还存在 `SemesterUpdate` schema 定义于 `app/modules/semesters/schemas.py`，但 `PUT /api/semesters/{semester_id}` 装饰器与函数签名实际使用的请求模型是 `SemesterCreate`（以 `router.py` 源码为准），且仅落库 `name` 和 `year`。

## 5. 数据模型与口径

- `Semester`（对应 `SemesterResponse`）：
  - `id: number`：主键。
  - `name: string`：学期名称，全局唯一（后端按字符串精确判重，如 `2024-1`）。前端表单提交前做 `.trim()`。
  - `year: number`：年份整数；前端 `validateSemesterForm` 限定 `2020..2030` 且必须为整数（`MIN_SEMESTER_YEAR`/`MAX_SEMESTER_YEAR`），后端 schema 本身未限制年份区间。
  - `is_active: boolean`：后端 `Semester` 模型布尔字段；通过 `POST` 新建、`/init` 补缺、管理员空表自动初始化创建的学期**全部为 `true`**。`PUT` 不修改它，后端也没有启用/停用接口。页面上方常驻 `<Alert variant="info">{t('statusHint')}</Alert>` 解释这一口径，并同时说明「管理员查询空学期表自动生成 4 个默认学期（删到最后一个后列表立即重现）」与「学期名称以文本写入成绩记录，重命名不会自动改写已有成绩的学期名称（超行分按学期 ID 关联）」；表格用 `Badge`（`true` 为 `success` 显示 `activeLabel`「已启用」，`false` 为 `secondary` 显示 `inactiveLabel`）只读展示。
  - `is_current` 陷阱：`SemesterCreate` schema 带有 `is_current: bool = False` 字段，但后端 `POST`、`PUT` 均未读取它。前端类型 `SemesterPayload` 刻意只声明 `{ name: string; year: number }`，不发送无效字段，避免误导用户以为能设置「当前学期」。
  - `created_at`：`SemesterResponse` 必返 datetime，前端用 `formatDateTime` 格式化，空值兜底 `-`。
  - 年份显示口径：表格年份用 `formatNumber(row.year, undefined, { useGrouping: false })`，确保显示 `2024` 而非 `2,024`。
- 排序口径：后端按 `year.desc(), name.desc()` 排序（如 `2025-2` 在 `2025-1` 前、`2024-2` 在 `2024-1` 前），前端原样渲染后端顺序，不二次排序。
- 关联数据口径：
  - 超行分明细 `DetailConductScore.term_id` 引用学期。存在任意条明细时删除被后端提前以 400 拦截（避免外键约束 500），错误文案中携带具体明细条数并指引先去超行分管理清理。
  - 超行分汇总 `SummaryConductScore.term_id` 也是非空外键；当某学期只剩无明细支撑的孤儿汇总行时，后端删除接口会自动清理这些汇总行再删学期，不会误删仍有明细的其他数据。
  - 成绩表（`app/modules/scores/models.py`）的 `semester` 列是 `Column(String, nullable=False)` **文本列**，按学期名称字符串写入，与 `Semester.id` 无外键约束，删除学期不由成绩表拦截；`PUT /api/semesters/{id}` 只更新 `Semester.name`/`year`，重命名学期不会自动改写已有成绩记录里的 `semester` 文本。`semesters.json` 的 `pageDescription` 与 `statusHint` 均已按此口径描述（`pageDescription` 已去掉考勤/attendance 关联暗示，改为「成绩等业务按学期名称文本记录学期信息」；超行分则明确按 `term_id` 外键关联）。

## 6. 前端交互与状态流

1. **挂载加载**：
   - `useEffect` 内使用 `void (async () => { try { ... } catch { ... } finally { ... } })()` 配合 `cancelled` 标志，使数据、错误与 `loading=false` 在同一微任务批处理内更新，避免卸载后 setState 和异步分片更新引发的竞态。
   - 成功写入 `semesters`；失败用 `extractErrorDetail(err, t('loadFailed'))` 写页级 `error`（后端 `detail` 已由 `apiClient` 拦截器 `toast.error` 提示一次，页面只做内联展示，不重复 toast）。
   - `semesters.length === 0 && !loading` 时显示 `<Empty description={t('emptySemesters')} />`（非管理员空库或异常清空时可见）。
2. **新增学期**：
   - 点击 `新增学期` 打开弹窗（`editing = null`），`name = ''`、`year = new Date().getFullYear()`，清空 `fieldErrors` 与 `formError`。
   - 弹窗字段：学期名称 `Input`（placeholder `semesterNamePlaceholder`）、年份 `InputNumber`（`min=2020 max=2030`）。前端不用原生 `required`（避免浏览器原生拦截），由 `validateSemesterForm` 统一校验并在 `FormField error`（`<p role="alert">`）展示 `semesterNameRequired` 或 `yearInvalid`。
   - 提交：`Dialog onSubmit` 触发表单提交（防默认刷新），发 `POST /semesters` body `{ name: trim 后名称, year }`；成功 `toast.success(semesterCreated)`、关闭弹窗并调用 `loadSemesters()` 重新拉取后端排序列表；失败保留弹窗，在弹窗内 `<Alert variant="error">` 显示后端 `detail`（如 `学期名称已存在`），无重复 toast。
3. **编辑学期**：
   - 行内 `编辑` 按钮打开同一弹窗（`editing = row`），预填 `row.name`、`row.year`，标题为 `editSemester`。
   - 提交发 `PUT /semesters/{row.id}` body `{ name: trim 后名称, year }`（不含 `is_active`、`is_current`）；成功 `toast.success(semesterUpdated)`、关窗刷新；400/404 在弹窗内联展示并保留输入。
4. **删除学期**：
   - 点击行内 `删除` 调真实 `confirmDialog({ title: t('common:info'), message: t('deleteSemesterConfirm'), confirmText: t('common:delete'), cancelText: t('common:cancel'), danger: true })`（标题即「提示」）。
   - 用户取消（resolve `false`）直接 return，不发请求。
   - 用户确认后调 `deleteSemester(row.id)`（`DELETE`），期间 `mutating` 防止重复点击；成功清空 `error`、`toast.success(t('common:deleteSuccess'))` 并刷新列表。
   - 失败（典型为 400 超行分明细引用拦截）把后端 `detail` 写入页级 `<Alert variant="error">` 保留在表格上方，受影响学期行保留在列表中，不弹额外错误 toast。
5. **初始化默认学期**：
   - 页头 `初始化默认学期` 按钮（`variant="outline"`）点击后先 `await confirmDialog({ title: t('initSemestersTitle'), message: t('initSemestersConfirm'), confirmText: t('common:confirm'), cancelText: t('common:cancel') })`，确认文案明确说明将补充缺失的 2024-1、2024-2、2025-1、2025-2 且不修改不删除已有学期。
   - 取消不发请求；确认后只发一次无 body 的 `POST /semesters/init`，成功 `toast.success(t('initSuccess', { count: res.count }))`（文案为「初始化成功，当前共 {count} 个学期」，准确对应后端返回的总数口径）并重新加载列表；失败在页级内联 Alert 显示 `detail`。
6. **关闭弹窗清理**：`closeDialog` 重置 `dialogOpen`、`formError`、`fieldErrors`；下次 `openCreate`/`openEdit` 重新初始化表单值，不残留上一次错误。

## 7. 跨模块依赖

| 依赖项 | 位置 | 使用方式与说明 |
|---|---|---|
| HTTP client | `apps/web/src/app/apiClient.ts`（`@web/app/apiClient`） | 所有请求经 `apiClient`，路径不带 `/api`；非 2xx 字符串 `detail` 由拦截器统一 `toast.error` 一次，页面只内联展示 `detail`，不重复报错 |
| 登录与权限状态 | `apps/web/src/app/authStore.ts`（`useAuthStore`） | 订阅 `isAdmin` 决定写按钮与操作列显隐（防御式只读兜底）；路由级管理员拦截由 `apps/web/src/app/navigation.ts`、`apps/web/src/app/guards.ts`、`apps/web/src/app/router.tsx` 完成（本任务未改这些文件） |
| UI 组件库 | `packages/ui`（`@teacher-desk/ui`） | `PageHeader, Button, Alert, Table, THead, TBody, TR, TH, TD, Badge, Empty, Dialog, FormField, Input, InputNumber, confirmDialog, toast`；`Dialog` 传入 `onSubmit` 时自动包裹 `<form>` 且确认按钮 `type="submit"` |
| 国际化与格式化 | `react-i18next`、`@teacher-desk/i18n`（`useFormatters`）、`packages/i18n/src/locales/zh-CN/semesters.json`、`packages/i18n/src/locales/en-US/semesters.json`、`common` 命名空间 | 本领域文案 `useTranslation('semesters')`；通用按钮/状态/提示用 `t('common:save')`、`t('common:confirm')`、`t('common:cancel')`、`t('common:edit')`、`t('common:delete')`、`t('common:info')`、`t('common:status')`、`t('common:deleteSuccess')` 等；`formatNumber`（关千分位）、`formatDateTime` |
| 超行分模块（后端关联） | `app/modules/conduct/models.py` 及超行分管理页面 | 删除拦截文案提示用户前往「超行分管理」清理该学期明细；本页面只做链接性文案说明，不跨页直接改数据 |
| 成绩模块（文本口径关联） | `app/modules/scores`（后端，只读参考） | 成绩的 `semester` 字符串字段不由本页面写入；修改学期 `name` 不会自动批量改写历史成绩中的学期文本 |

## 8. 测试与验收

本领域包含 3 个测试文件共 12 个测试用例（另有共享的 `apps/web/src/features/subjects/localeParity.test.ts` 5 例覆盖其语言 JSON parity、ICU 签名、英文无中文与无死 key）：

| 测试文件 | 用例数 | 覆盖内容 |
|---|---|---|
| `apps/web/src/features/semesters/SemestersPage.test.tsx` | 7 | 列表渲染、年份无千分位（有 `2024` 无 `2,024`）、状态徽章、管理员写按钮；新增默认当前年与空名前端拦截、POST body `{ name, year }`；编辑 PUT 精确 body 与重名 400 `'学期名称已存在'` 弹窗内展示且无重复 `toast.error`/成功 toast；初始化真实 `confirmDialog` 取消不发请求/确认只发一次单参 `POST /semesters/init` 并提示 `{count}` 总数；删除取消/超行分 400 detail 内联保留行/确认成功删除；非管理员只读无写按钮；`en-US` 英文渲染 smoke |
| `apps/web/src/features/semesters/api.test.ts` | 4 | `listSemesters`、`createSemester`、`updateSemester`、`deleteSemester`、`initSemesters`（单参无 body）对 `apiClient` 的调用 URL/方法/参数断言；`extractErrorDetail` 提取与回退 |
| `apps/web/src/features/semesters/validation.test.ts` | 1 | 名称 trim 必填、年份整数 2020..2030 边界与非法值（小数、null、越界） |

验收命令（仓库根目录执行）：

```bash
# 与 subjects、settings 一起跑 GREEN（严格限定目录）
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/subjects apps/web/src/features/semesters apps/web/src/features/settings

# 本领域 i18n AST 检查
node scripts/i18n_check.mjs --scope apps/web/src/features/semesters

# 根类型检查（完整输出存 .cache/task8-tsc.txt）
npx tsc -p tsconfig.json --noEmit
```

最近实测（Review Fix Round 1 后）：三个目录合并 Vitest `11 passed (11)` 文件 / `72 passed (72)` 用例、exit 0、`stderr` 为 0、零 `act(...)` 警告；`i18n_check --scope apps/web/src/features/semesters` 检查 4 个源文件 `0 violations`、exit 0；根 `npx tsc -p tsconfig.json --noEmit` exit 0（全仓 0 error，本目录 0 error，输出存 `.cache/task8-tsc.txt`）。测试均使用 `tests/frontend/setup.tsx` 的 `renderWithProviders` 与真实 `confirmDialog`（依赖 `FeedbackHost`）走真实确认/取消分支，未 mock 确认框返回值；每个用例后先 `act` 排空定时器与微任务再卸载、清理 store/localStorage/mocks。

## 9. 常见修改指南

1. **调整年份可选范围**：修改 `apps/web/src/features/semesters/validation.ts` 的 `MIN_SEMESTER_YEAR` / `MAX_SEMESTER_YEAR`（`SemestersPage.tsx` 的 `InputNumber min/max` 与 `validateSemesterForm` 共用这两个常量），并同步更新 `validation.test.ts`、`SemestersPage.test.tsx` 与 `semesters.json` 中的年份错误提示文案（如文案含具体数字）。后端当前无年份区间限制，若要强约束需由后端负责人另行评估。
2. **想支持「切换当前学期 / 启停学期」**：当前后端无此接口，**切勿**只在页面加一个本地开关假装保存成功。必须先由后端负责人新增受权限保护的写接口、明确 `is_active` 与成绩 `semester` 字符串的关系，再按新契约扩展 `api.ts`、`SemesterPayload`、UI 与测试。
3. **新增列表列或修改时间/数字显示**：后端 `SemesterResponse` 字段固定为 `id, name, year, is_active, created_at`；不要展示模型中不存在的字段。年份继续保持 `useGrouping: false`，避免 `2,024`。
4. **修改初始化默认值**：默认四个学期名称和年份写死在后端 `app/modules/semesters/router.py` 的 `init_default_semesters` 中。前端**不要**在确认文案或代码里另造一份会漂移的默认值列表逻辑——确认文案当前写明了这四个学期名，若后端调整默认列表，需同步更新 `zh-CN/semesters.json` 与 `en-US/semesters.json` 的 `initSemestersConfirm`。
5. **新增错误处理**：后端返回的 400 `detail` 已经由拦截器 toast 一次，组件 catch 中只调用 `extractErrorDetail(err, fallback)` 更新 `formError`（弹窗内）或 `error`（页级），禁止再写 `toast.error`，避免双重弹窗提示。前端纯表单格式问题用 `FormField error` 内联展示。
6. **修改文案**：所有可见文案走 `useTranslation('semesters')` 或 `t('common:...')`；新增 key 同步补齐 zh-CN/en-US 两个 `semesters.json`（扁平 camelCase、ICU 参数名一致、不加复数后缀、不写 `$t(`），然后跑 `i18n_check` 和 `localeParity.test.ts`。

## 10. 已知边界

1. **`is_active` 无写接口、`is_current` 被忽略**：当前所有新建/初始化出来的学期 `is_active` 恒为 `true`，数据库中若存在历史 `is_active=false` 行只能只读展示（`inactiveLabel`），无法在本页面重新启用；也无法通过界面指定唯一「当前学期」。
2. **管理员空表 GET 会自动写库**：`GET /api/semesters` 对空表的管理员请求有隐式初始化副作用（后端设计如此，为避免普通角色经读接口写库而只限管理员）。因此「删除全部学期（删到最后一个）」后管理员列表重新加载（`loadSemesters` 触发 `GET`）会立即自动重现 4 个默认学期——这是后端既定行为，`statusHint`（`statusHint` 文案已明确此点）和本文档均已解释，前端不绕过。
3. **`/init` 的 `count` 是总数不是新增数**：后端返回 `count = len(semesters)`，前端提示语已写明「当前共 {count} 个学期」，不要误读为「本次新增了 {count} 个」。
4. **学期改名不联动历史成绩文本**：`PUT /api/semesters/{id}` 只更新 `Semester.name`；成绩表中按字符串保存的 `semester` 值（如考试记录上的学期名称）不会被级联重命名，跨模块历史筛选口径需注意。
5. **删除拦截仅针对超行分明细**：成绩表、考试满分等不引用 `semester_id` 外键，因此删除学期不会因成绩记录而 400；引用明细的清理入口在超行分管理页面，本页只在错误 Alert 中展示后端给出的操作指引，未提供一键跳转按钮（保持旧版交互范围，后续如需增强可再加带学期参数的链接）。
6. **路由守卫使非管理员页面内只读分支通常不可见**：`/semesters` 属于 `ADMIN_REQUIRED_PATHS`，非管理员访问会被重定向；页面内的 `!isAdmin` 只读分支属于纵深防御和组件单测覆盖，正常浏览器导航下不会看到。
