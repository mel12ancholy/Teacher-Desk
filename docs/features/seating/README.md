# 座位管理模块（seating）

## 1. 职责与边界

- 核心职责：按班级维护当天（服务端 `date.today()`）的学生座位表，支持行列规模配置、未排座学生池与座位矩阵之间的拖拽排座、座位互换、点击式放置、随机排座、保存当天座位表、二次确认后清除当天座位表、历史座次只读查看与返回今天、按旧版导出协议导出/导入 Excel。
- 前端职责：页面与交互状态管理（`SeatingPage.tsx`）、纯座位矩阵变换（`seatMatrix.ts`）、Excel 中文协议序列化与解析（`excelSchema.ts`）、REST 请求封装（`api.ts`）、错误文案提取（`errorDetail.ts`）、座位矩阵与未排池展示子组件（`components/` 下两个组件）。
- 后端职责：按可访问班级鉴权；行列范围与坐标合法性、学生归属、重复学生/重复姓名/座位冲突校验；同班同天先删后插（仅写当天 `created_date`）；按日期降序返回去重日期列表；仅删除当天记录（历史日期服务端强制保护）。
- 不负责：学生主数据与班级的创建维护（本模块只读取班级与学生列表）、学期字典、操行分加减分（见 [conduct 模块说明](../conduct/README.md)）。座位记录本身不关联学期字段，仅按 `class_id + created_date` 区分。
- 中文 Excel 协议（sheet 名 `座位表`、首行 `第N列`、行首 `第N行`、名单表头 `姓名` / `学生姓名` / `名字`、文件名前缀 `座位表_`）属于固定数据格式，集中在 `apps/web/src/features/seating/excelSchema.ts`，不随界面语言切换改变；界面所有可见文案均走 `seating` 命名空间 i18n。

## 2. 入口与角色

- 路由地址：`/seating`。懒加载映射配置在 `apps/web/src/app/router.tsx`（`'/seating'` 映射 `apps/web/src/features/seating/SeatingPage.tsx`），页面组件位于 `apps/web/src/features/seating/SeatingPage.tsx`，导出方式为 `export default function SeatingPage()`。
- 菜单与标题注册：`apps/web/src/app/navigation.ts` 的 `PAGE_REGISTRY` 中 `/seating` 配置 `inMenu: true, adminOnly: false`，菜单文案 key 为 `layout:menuSeating`（中文“换座位”，英文“Seating”），路由 name 为 `Seating`。
- 路由守卫：`/seating` 属于 `apps/web/src/app/navigation.ts` 中 `PROTECTED_ROUTE_PATHS`（受登录保护），不在 `ADMIN_REQUIRED_PATHS`（6 个仅管理员路径）内。守卫函数 `apps/web/src/app/guards.ts` 的 `routeAccessDecision` 规则：未登录跳登录页；若是管理员专属路径且非管理员跳 `/dashboard`；若页面访问配置已加载且 `/seating` 出现在当前用户 `hiddenPages` 中则跳 `/dashboard`。
- 数据范围（`app/core/dependencies.py` 的 `get_accessible_class_ids`）：
  - 管理员（`admin`）：可访问全部班级。
  - 非管理员且账号绑定 `class_id`（如班主任、绑定班级的教师）：可访问班级仅为 `[class_id]`。访问未授权班级返回 403 `无权访问该班级`。
  - 非管理员且无 `class_id`：`/classes` 返回空数组，前端展示本地化提示 `noClassesAvailable`（暂无可管理的班级，请联系管理员创建班级），保存/清除/随机/导入按钮禁用，且不发起 `/seating` 请求。
- 页面按钮不按角色隐藏：管理员、班主任、任课教师及其他拥有页面访问权的角色看到同一套工具栏，具体能否读写由“可访问班级列表 + 后端鉴权”共同决定。前端额外按状态禁用写操作：
  - 历史只读态（`viewingHistory`）：班级、行数、列数下拉禁用；随机、保存、导入、导出、清除按钮全部禁用；所有座位格与未排池 chip 的 `draggable` 为 `false`；拖拽、放置、点击选择均不改写状态。
  - 导入按钮额外受 `canImport = !viewingHistory && 总人数 === 0 && classId !== null` 约束（沿用旧版“座位与未排池完全无学生才允许导入”规则）。
  - 随机按钮额外受 `canRandom = !viewingHistory && 总人数 > 0` 约束；保存与清除还要求 `classId !== null`。

## 3. 代码地图

本域前端生产文件（共 8 个非测试源码文件）：

- `apps/web/src/features/seating/SeatingPage.tsx`：默认导出页面组件。负责班级/行列下拉与工具栏、横幅与内联 Alert、文件输入、历史日期选择，编排初始加载、当天表加载（404 时拉取班级学生入未排池）、历史日期拉取、拖拽与点击两套交互、随机/保存/清除/导入/导出/查看历史/返回今天。
- `apps/web/src/features/seating/seatMatrix.ts`：纯函数模块，不依赖 React 或 DOM。导出范围常量 `MIN_ROWS=4`、`MAX_ROWS=12`、`MIN_COLUMNS=4`、`MAX_COLUMNS=16`，默认值 `DEFAULT_ROWS=6`、`DEFAULT_COLUMNS=8`，选项列表 `ROW_OPTIONS`、`COLUMN_OPTIONS`，以及 `isValidRowCount`、`isValidColumnCount`、`clampRowCount`、`clampColumnCount`、`isValidSeatCoord`、`studentKey`、`buildSeatMatrixState`、`buildSeatGrid`、`seatAt`、`applySeatDrop`、`resizeSeatMatrix`、`randomizeSeating`、`buildSaveStudents`、`isSeatMatrixEmpty`。
- `apps/web/src/features/seating/excelSchema.ts`：中文 Excel 协议与导入导出纯函数（`scripts/i18n_check.mjs` 按文件名白名单豁免 `excelSchema.ts`）。导出 `SEATING_SHEET_NAME`、`SEATING_FILENAME_PREFIX`、`buildSeatingExportRows`、`buildSeatingExportFilename`、`readSeatingExcelAoa`、`parseSeatingAoa` 及错误码类型 `SeatingImportErrorCode`（`noSheet` / `emptyFile` / `emptyGrid` / `emptyList` / `duplicateSeat`）。
- `apps/web/src/features/seating/api.ts`：本域唯一 HTTP 出口，统一从 `@web/app/apiClient` 导入 `apiClient`。导出 `listClasses`、`listStudents`、`getSeatingChart`、`saveSeatingChart`、`getSeatingDates`、`clearSeatingChart`。
- `apps/web/src/features/seating/types.ts`：`ClassItem`、`StudentListItem`、`StudentListResponse`、`SeatingStudent`、`SeatingChartResponse`、`SeatingSaveRequest`、`ClearSeatingResponse`、`StudentRef`、`SeatedStudent`、`SeatMatrixState`、`DragSource`、`DropTarget`。
- `apps/web/src/features/seating/errorDetail.ts`：`extractErrorDetail`、`extractHttpStatus`、`resolveErrorMessage`（只读 `response.data.detail` 非空字符串，绝不回退到 `error.message`，因此不会把原始 `Network Error` 显示给用户）。
- `apps/web/src/features/seating/components/SeatGrid.tsx`：默认导出 `SeatGrid`。渲染讲台标识与 `rowCount × columnCount` 网格（`role="grid"` / `role="gridcell"`，格位 `data-testid="seat-cell-{r}-{c}"`），外层 `overflow-x-auto` 横向滚动容器，列宽用 `minmax(72px, 1fr)` 保证多列时可横向滚动；松石色占用格、虚线空位、拖拽悬停与点击选中高亮；键盘支持 Enter/Space 放置与 Escape 取消选择。
- `apps/web/src/features/seating/components/UnseatedPool.tsx`：默认导出 `UnseatedPool`。渲染未排座人数卡片、`draggableTag`/`readonlyTag` 徽标、空态与 chip 列表；容器 `data-testid="unseated-pool"` 作为座位拖回池的放置目标；“移回未排座”按钮放在该容器之外，避免被误当作池内学生项。

语言文件与测试文件：

- `packages/i18n/src/locales/zh-CN/seating.json` 与 `packages/i18n/src/locales/en-US/seating.json`：扁平 key（`keySeparator: false`），各 **58** 个 key，集合完全对齐，ICU 参数签名一致，英文无汉字。由 `packages/i18n/src/i18n.ts` 的 `import.meta.glob` 自动聚合，无需修改聚合代码。
- 测试共 5 个文件、**68** 个用例：
  - `apps/web/src/features/seating/seatMatrix.test.ts`（24 个）：范围常量与校验、clamp、坐标校验、初始构建去重与冲突退回池、座位查找、全部拖拽源/目标分支、越界/负数/非整数/重复 ID 防护、只读拦截、行列缩放、Fisher-Yates 随机、保存载荷组装。
  - `apps/web/src/features/seating/excelSchema.test.ts`（11 个）：导出 AOA 结构、文件名与 sheet 名、AOA 与真实 `.xlsx` 二进制往返、超界 clamp 与退池、下限 4×4、网格去重、名单表头与去重、重复行标签导致同座位坐标冲突判为 `duplicateSeat`（非重叠列单元格不误拒）、错误码。
  - `apps/web/src/features/seating/api.test.ts`（5 个）：REST 路径（不带 `/api` 前缀）与 query/body 序列化。
  - `apps/web/src/features/seating/SeatingPage.test.tsx`（23 个）：页面集成、HTML5 DnD、点击式放置、行列调整、随机与座位不足、保存/清空确认、历史只读与草稿恢复（含真实切入历史断言导出按钮禁用）、历史 D1 请求未返回即清空下拉/切班/晚 reject 时迟到响应与过期错误不落地（`historyReqRef` 守卫）、导入导出、错误内联与 `Network Error` 回退。
  - `apps/web/src/features/seating/locales.test.ts`（5 个）：双语 key parity、ICU 签名、英文质量、全量消息 smoke format、运行时 i18n 注册插值、旧版可见中文标签核对。

## 4. API 表

所有请求经 `apps/web/src/features/seating/api.ts` 调用 `apiClient`（`baseURL: '/api'`，拦截器已解包 `response.data` 并返回 `Promise<T>`），因此代码里路径写 `/seating` 而非 `/api/seating`。`apiClient` 失败拦截器已全局 `toast.error` 一次（网络错误也映射为本地化文案），所以本模块 `catch` 只设置内联 `Alert`（优先后端字符串 `detail`，否则本地化回退文案）或纯前端校验 `toast.warning`，绝不重复 `toast.error`。

| 方法 | 路径（相对 baseURL `/api`） | 请求参数 / Body | 成功响应 | 主要错误与前端处理 |
|---|---|---|---|---|
| GET | /classes | 无 | `ClassItem[]`（`id`、`name` 等，仅含当前用户可访问班级） | 失败内联展示 `detail` 或 `loadFailed`；空数组展示 `noClassesAvailable` |
| GET | /students | query：`class_id`（必填数字）、`page_size`（固定 `1000`，后端上限 `le=1000`） | `{ total, data }`，本模块取 `data[].id/name` | 404 加载学生入池失败或导入关联失败时容错：入池失败展示内联错误，导入姓名映射失败降级为空映射继续解析 |
| GET | /seating | query：`class_id`（必填）、`date`（可选 `YYYY-MM-DD`；查今天不传 `date` 键） | `{ class_id, date, row_count, column_count, students: [{ student_id, student_name, seat_row, seat_column }] }` | 404 `该日期暂无座位表数据`：查今天时转拉 `/students` 入池；查历史时内联 `historyNotFound`、清空历史下拉值并回到今天。其他错误内联 `detail` 或 `loadFailed` / `historyLoadFailed` |
| POST | /seating/save | body：`{ class_id, row_count, column_count, students }`，`students` 含已排（坐标整数）与未排（`seat_row: null, seat_column: null`） | `SeatingChartResponse`（`date` 为服务端当天） | 400/403 展示后端 `detail`（行数/列数越界、姓名空、学生不存在或不属于该班、重复 ID/姓名、行列不同时空、坐标越界、座位冲突）；成功 `toast.success(saveSuccess)` 并刷新 `/seating/dates` |
| GET | /seating/dates | query：`class_id` | `string[]`（`created_date` 去重、降序 `YYYY-MM-DD`） | 失败保持空列表或旧列表（初始加载失败置 `[]`，保存/清除后刷新失败静默保留） |
| DELETE | /seating | query：`class_id`（仅删服务端当天记录） | `{ message, deleted }` | 二次确认通过后才调用；失败内联 `detail` 或 `clearFailed`，成功清空两座区并刷新日期 |

## 5. 数据模型与口径

- 行列范围与默认值：行数整数 `4 ~ 12`（默认 `6`），列数整数 `4 ~ 16`（默认 `8`），与后端 `app/modules/seating/router.py` 常量 `MIN_ROWS/MAX_ROWS/MIN_COLUMNS/MAX_COLUMNS` 完全一致。下拉选项分别为 4–12（9 项）和 4–16（13 项）。`isValidRowCount` / `isValidColumnCount` 拒绝负数、0、浮点数、`NaN`、`Infinity`、字符串数字与布尔值。
- 坐标口径：座位坐标 1-based，`seat_row` 范围 `1..rowCount`，`seat_column` 范围 `1..columnCount`。`seat_row` 与 `seat_column` 必须同时为 `null`（未排）或同时为合法整数坐标。
- `SeatMatrixState` 结构：`{ rowCount, columnCount, seated: SeatedStudent[], unseated: StudentRef[] }`。`SeatedStudent` = `{ student_id: number | null, student_name: string, seat_row: number, seat_column: number }`；`StudentRef` = `{ student_id: number | null, student_name: string }`。
- 学生身份去重键（`studentKey`）：有 `student_id` 用 `id:{student_id}`，无 `student_id`（Excel 导入的未关联学生）用 `name:{trim 后姓名}`。`buildSeatMatrixState` 按此键去重学生，并避免把两个学生放进同一座位（冲突或越界坐标项退回 `unseated`，保证不丢学生）。
- 保存口径：`buildSaveStudents` 输出顺序为已排学生在前、未排学生在后，未排学生显式写 `seat_row: null, seat_column: null`。后端对 `student_id !== null` 的项校验学生存在、属于该班且 ID 不重复（姓名不一致时以主数据 `Student.name` 为准），对 `student_id === null` 的项仅按姓名去重（支持 Excel 导入的外班/未关联姓名保存）。
- 日期口径：`created_date` 为后端服务器本地日期（`date.today()`）。前端显示“今天”日期用浏览器本地日历日期（`getFullYear/getMonth/getDate` 拼 `YYYY-MM-DD`，避免旧版 `toISOString().slice(0, 10)` 在 UTC+8 凌晨 0–8 点偏到昨天的偏差）。历史日期参数与文件名直接使用 `YYYY-MM-DD` 字符串，不经时区换算。

## 6. 前端交互与状态流

- 初始加载与切班：
  - 挂载时加载 `/classes` 一次。初始 `classId` 优先取 `authStore` 的 `classId`（若存在于可访问班级中），否则取 `classes[0].id`；班级列表为空则 `classId = null`。
  - `classId` 变化触发当天数据加载：并行拉 `GET /seating/dates` 与 `GET /seating?class_id=...`（今天不带 `date`）。当天有记录则按 `row_count/column_count` 与 `students` 恢复矩阵（`seat_row == null` 或越界项进未排池）；当天 404 则拉 `/students` 全部班级学生放入未排池（保留当前已选行列）。
  - 切换班级时退出历史查看态、清空历史下拉选中与拖拽/点击选中状态，重置提示横幅；用 `cancelled` 标志与 `classIdRef` 防止竞态覆盖与卸载后 setState；同时递增 `historyReqRef` 使任何在途的历史日期请求失效。
- 拖拽（HTML5 DnD）：拖拽源类型 `DragSource` 为 `{ from: 'unseated', index }` 或 `{ from: 'seat', row, col }`。`dragstart` 写入 `dataTransfer.setData('text/plain', 'pool' | 'seat')` 并设 `effectAllowed = 'move'`，同时写入 `dragSourceRef` 与 state；`dragover` 调 `event.preventDefault()` 并设置 `dropEffect`；`drop` 先 `preventDefault()`，从 `dragSourceRef.current ?? dragSource` 取源后统一调用 `applySeatDrop`。
- 拖放分支规则（与旧版一致）：
  - 池 → 空座：学生从池按原索引移除，落座到目标格。
  - 池 → 已占座：目标格原学生退回**未排池尾部**，拖拽学生入座（不是与池内其他槽位互换）。
  - 座位 → 空座：移动坐标。
  - 座位 → 已占座：两名学生坐标互换。
  - 座位 → 未排池（`unseated-pool` 容器 `dragover`/`drop`）：移除座位项并把学生追加到池尾（若池中已存在同键学生则不重复追加）。
  - 池 → 池、同格落同格、源/目标坐标越界/负数/非整数、源学生不存在、外部污染导致目标学生已在座位列表、`readOnly: true`：均忽略并返回原状态引用（不可变更新，不丢学生、不复制）。
- 点击式与键盘备选交互（增强项，不破坏拖拽）：
  - 点击池内学生选中该池项（再次点击同一项取消），再点击目标座位格执行与拖拽相同的放置逻辑并清除选中。
  - 点击已占座位格选中该座位；此时未排池区域出现“移回未排座”按钮（`moveToUnseatedButton`），点击将选中座位学生退回池尾；若已选中其他源再点击目标格则执行放置。
  - 座位格与池 chip 支持 Tab 聚焦，Enter/Space 等价点击，Escape 取消选中。历史只读下全部点击/键盘/拖拽入口直接返回。
- 行列调整（`resizeSeatMatrix`）：非 4–12 / 4–16 整数拒绝并 `toast.warning` 提示范围（同时恢复下拉 DOM 值）；合法缩放保留 `seat_row <= rowCount && seat_column <= columnCount` 的学生，超界学生按原顺序追加到未排池尾部（按 `studentKey` 防重），有学生退池时内联提示 `resizeMovedToUnseated`；扩大行列不自动把池内学生排回座位。
- 随机排座（`randomizeSeating`）：合并已排+未排学生并按 `studentKey` 去重，Fisher-Yates 洗牌（`random` 函数可注入，纯函数测试可复现），按行优先填满座位（`seat_row = floor(idx/columnCount)+1`，`seat_column = idx%columnCount+1`）。总人数为 0 不执行；总人数 > `行×列` 时 `toast.warning(randomNotEnoughSeats, { total, seats })` 且不改动矩阵；成功清空未排池、`toast.success(randomDone)`（“随机排序完成，请检查后保存”），**不自动保存**。
- 保存：点击“保存”组装 `buildSaveStudents(matrix)`（含未排 `null` 坐标），学生数为 0 时 `toast.warning(saveEmptyStudents)` 不发请求；成功 `POST /seating/save` 后 `toast.success(saveSuccess)` 并重新拉取历史日期；失败内联 `Alert` 显示 `detail` 或 `saveFailed`。只保存到服务端“今天”（不接受前端指定历史日期保存）。
- 清除：`confirmDialog({ title: t('clearConfirmTitle'), message: t('clearConfirmMessage', { date: today }), confirmText: t('clearConfirmButton'), cancelText: t('cancelButton'), danger: true })`，取消不发请求；确认后 `DELETE /seating?class_id=...`，将已排区与未排池**都清空为空**（与旧版一致，这样清除后立即可导入 Excel），刷新历史日期并 `toast.success(clearSuccess)`。
- 历史只读与返回今天：
  - 历史下拉列出 `GET /seating/dates` 返回的日期。选择日期后 `GET /seating?class_id=...&date=...` 拉取历史表，存入独立的 `historyRowCount/historyColumnCount/historyRawStudents` 状态并置 `viewingHistory = true`；**不覆盖今天内存草稿 `matrix`**。
  - 只读态横幅 `historyReadonlyBanner` 含具体日期；非历史态显示 `todayBanner`（含 `today` 日期）。历史态下班级/行/列下拉及随机/保存/导入/导出/清除按钮全部禁用，矩阵格和池 chip `draggable="false"`。
  - 点击“返回编辑今天”（`backToToday`）清空历史下拉选择并切回今天视图，**完整保留进入历史前的未保存今天草稿**。若历史日期接口返回 404，内联展示 `historyNotFound`（“该日期暂无座位表数据”），历史下拉重置为 `''`，保持今天可编辑态，不发 `toast.error`。
  - 历史请求序号守卫（`historyReqRef`）：`handleHistoryChange`、`backToToday`、`handleClassChange` 均递增 `historyReqRef.current`；`handleHistoryChange` 内 `getSeatingChart` 的异步 resolve 与 catch 只在 `seq === historyReqRef.current` 时才写 `historyDate`/`historyRawStudents`/`viewingHistory` 或 `errorMessage`。因此选 D1 未返回前清空下拉/返回今天/改选其他日期/切换班级后，迟到的 D1 响应或错误提示会被忽略，不会误入历史只读态或弹过期错误，保持今天编辑态且 `selectedHistoryDate === ''`。
- Excel 导出（`buildSeatingExportRows` + `downloadExcel`）：
  - 第 1 行：`['', '第1列', ..., '第N列']`；第 `r+1` 行首列为 `'第{r}行'`，其余列对应该格学生姓名或空字符串 `''`；仅导出座位格（不含未排池学生，与旧版一致）。
  - 调用 `downloadExcel(rows, '座位表_' + 日期 + '.xlsx', '座位表')`（`packages/shared/src/excel.ts` 的 `downloadExcel` 触发浏览器下载），成功后 `toast.success(exportSuccess)`。导出按钮在历史态 `disabled`，且 `handleExport` 首行有 `if (viewingHistory) return` 函数级早退守卫（与保存/清除/随机/导入 handler 双重守卫风格一致）；正常界面只导出今天的文件名，`buildSeatingExportFilename(dateStr)` 纯函数本身支持传入任意日期字符串（单测覆盖）。
- Excel 导入（`readSeatingExcelAoa` + `parseSeatingAoa`）：
  - 按钮仅在 `canImport`（非历史、当前座位表与未排池总人数均为 0、已选班级）时可用；点击后触发隐藏文件输入（`accept=".xlsx,.xls,.csv"`，`data-testid="seating-file-input"`）。
  - 读取首个工作表为二维数组（`XLSX.utils.sheet_to_json(sheet, { header: 1 })`；无 `arrayBuffer` 环境的测试 `File` 用 `FileReader` 兜底）；导入前尽力调用 `listStudents({ class_id, page_size: 1000 })` 建立 `姓名 → 学生 id` 映射，失败时按空映射继续。
  - 网格模式（存在首格匹配 `第N行` 的数据行）：按姓名去重（保留首次出现位置），`maxRow` 取出现的最大行标签数字，`maxCol` 取**非空且首次出现姓名**的最大列下标（沿用旧版口径，因此导出的右侧全空列在导入时会被收敛到最右有学生列，最小收敛到 4；行数同理按最大行标签收敛并夹在 4–12）；`rowCount = clamp(maxRow, 4, 12)`、`columnCount = clamp(maxCol, 4, 16)`；落在缩放后范围内的进已排格，超出范围的进 `unseated`。`student_id` 通过姓名映射填入（匹配不到为 `null`）。**重复座位坐标直接判解析失败**：网格解析用 `occupiedCoords: Set<string>` 记录已排入的 `(seat_row, seat_column)`（key 为 `row:col`），若手工文件出现两行 `第1行` 等非空单元格在缩放后网格内落到同一坐标，直接返回 `{ ok: false, error: 'duplicateSeat' }`（不静默移位、不把冲突项转入未排池、不产出任何部分 `seated`），同一坐标绝不重复，从源头避免界面只显示第一个而保存时后端 400 坐标冲突；同一行标签下位于不同列的非重叠单元格不视为冲突。
  - 名单模式（无 `第N行` 行）：取每行首个非空单元格作为姓名，跳过空行，仅在第一条非空记录处识别并跳过一次表头 `姓名` / `学生姓名` / `名字`，按姓名去重后全部进入未排池，已排区清空，行列保持当前设置。
  - 导入结果**只更新本地状态，不自动调用保存接口**；页面弹出 `importSaveReminder` 内联提醒以及已关联人数/超界退池人数提示，用户确认后需手动点击“保存”。解析错误（无工作表 `importErrorNoSheet`、空文件 `importErrorEmptyFile`、空网格 `importErrorEmptyGrid`、无有效姓名 `importErrorEmptyList`、座位坐标冲突 `importErrorDuplicateSeat`）经 `keyMap[parsed.error]` 映射走 `toast.warning` 展示对应本地化文案（不改已加载的矩阵/未排池 state，也不发 POST），文件解析异常走 `toast.warning(importParseFailed)`，均不调用 `toast.error`。

## 7. 跨模块依赖

- 全局 HTTP 与拦截器：`apps/web/src/app/apiClient.ts`（`@web/app/apiClient`），基于 `packages/shared/src/http.ts` 的 `createHttpClient`（`baseURL: '/api'`、`response.data` 解包、错误回调、401 会话清理）。本域不 import 其他 feature 目录内部文件；班级与学生列表在本域 `api.ts` 直接调用后端 `/classes`、`/students`。
- 认证状态：`apps/web/src/app/authStore.ts`（`useAuthStore`）仅订阅 `s.classId` 用于默认班级，不依赖角色做按钮隐藏。
- 共享包：
  - `@teacher-desk/ui`（源码 `packages/ui/src/index.ts`）：`Alert`、`Badge`、`Button`、`Card`、`Empty`、`LoadingState`、`PageHeader`、`Select`、`Table` 系列未用（矩阵用 CSS Grid）、`confirmDialog`、`toast`、`cn`。视觉遵循松石色设计体系（`docs/architecture/ui-design-system.md`）：松石色边框/底色/文字（`border-teal-200 bg-teal-50 text-teal-950` 等）与 `primary` 高亮环，无紫蓝渐变。
  - `@teacher-desk/shared`：`downloadExcel`（`packages/shared/src/excel.ts`）。
  - `@teacher-desk/i18n`：`packages/i18n/src/i18n.ts` 通过 `import.meta.glob` 自动聚合本域 2 个 JSON；`i18n` 配置 `keySeparator: false`、ICU 插件格式化 `{param}` 变量。
  - `xlsx`：用于二进制 `.xlsx` 读取与二维数组解析（仅 `excelSchema.ts` 使用，测试构造文件亦用 `xlsx`）。
- 后端接口依赖：座位 4 个接口归属 `app/modules/seating/router.py`（模型 `app/modules/seating/models.py`、schema `app/modules/seating/schemas.py`）；辅助接口 `/classes` 归属 `app/modules/classes/router.py`，`/students` 归属 `app/modules/students/router.py`（只读）。本任务未改动任何后端文件。
- 其他模块对本域的引用：删除学生/学期等后端级联逻辑可能清理座位数据（后端域内行为），前端本模块不依赖其他 feature 组件。

## 8. 测试与验收

- TDD 执行方式：先编写 5 个测试文件并运行严格参数 Vitest（`--reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1`），确认 RED 后再写实现到 GREEN；未执行裸 `npx vitest run`、未运行 `packages/i18n` 测试、未运行 `i18n:extract` 或伪本地化构建脚本。
- RED 真实结果（日志 `.cache/task12-red.txt`，末尾记录 `VITEST_EXIT_CODE=1`）：
  - `Test Files 10 failed (10)`、`Failed Suites 8`、`Tests 10 failed (10)`（两域合计 10 文件 RED；本域 5 个文件全部失败：3 个测试文件因 `apps/web/src/features/seating/seatMatrix.ts`、`apps/web/src/features/seating/excelSchema.ts`、`apps/web/src/features/seating/api.ts`、`apps/web/src/features/seating/SeatingPage.tsx` 尚不存在而套件加载失败计 0 用例，`locales.test.ts` 收集 5 个用例全部因 locale JSON 不存在失败）。本域 RED 收集到的用例为 5 个失败，其余用例待模块存在后执行。
- GREEN 真实结果（日志 `.cache/task12-green.txt`，末尾记录 `VITEST_EXIT_CODE=0`）：
  - 两域合计 `Test Files 10 passed (10)`、`Tests 103 passed (103)`；其中本域 **5 个测试文件、64 个用例全部通过**（`SeatingPage.test.tsx` 20、`seatMatrix.test.ts` 24、`excelSchema.test.ts` 10、`api.test.ts` 5、`locales.test.ts` 5）。
  - 日志无 `act(...)` 警告、无未捕获异常与真实 XHR 报错 stderr（测试 `afterEach` 先 `cleanup()` 并等待异步收尾再 `vi.restoreAllMocks()`，页面测试 `beforeEach` 先 `ensureI18nInitialized('zh-CN')`）。
  - 复现命令（仓库根执行）：

```bash
npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/seating/seatMatrix.test.ts apps/web/src/features/seating/excelSchema.test.ts apps/web/src/features/seating/api.test.ts apps/web/src/features/seating/SeatingPage.test.tsx apps/web/src/features/seating/locales.test.ts apps/web/src/features/conduct/conductLogic.test.ts apps/web/src/features/conduct/api.test.ts apps/web/src/features/conduct/ConductScoresPage.test.tsx apps/web/src/features/conduct/ConductDetailsPage.test.tsx apps/web/src/features/conduct/locales.test.ts
```

- i18n AST 检查（日志 `.cache/task12-i18n.txt`）：`node scripts/i18n_check.mjs --scope apps/web/src/features/seating` 输出 `Checked 7 source files: OK (0 violations)`，退出码 0（`excelSchema.ts` 白名单豁免，测试文件不参与检查）。本域源码 0 硬编码中文 JSX/属性/toast、0 `t(...) +` 拼接、0 顿号 join 拼接；所有 `confirmDialog` 字段走 `t()`。英文质量额外由 `locales.test.ts` 验证无汉字、无 `$t(`、非裸 key，ICU 参数签名与中文一致。
- 类型检查（日志 `.cache/task12-tsc.txt`）：`npx tsc -p tsconfig.json --noEmit` 中 `apps/web/src/features/seating` 目录 **0 错误**（同时 `conduct` 目录也是 0 错误；全量退出码非 0 来自其他并行 slice 目录的瞬时错误，详见实现报告）。
- Review Fix Round 1 最新真实结果（覆盖审查 M-3/M-4 第 2 点及导出测试标题修正；上方为初轮历史记录）：
  - 最新复现命令与上方代码块完全相同（同一 10 个测试文件路径与单线程参数）。RED（日志 `.cache/task12-fix1-red.txt`，`VITEST_EXIT_CODE=1`）：两域 `Test Files 4 failed | 6 passed (10)`、`Tests 11 failed | 104 passed (115)`（本域新增 4 个用例全部 RED：3 个历史请求竞态 + 1 个重复坐标 Excel 冲突）。GREEN（日志 `.cache/task12-fix1-green.txt`，`VITEST_EXIT_CODE=0`）：两域 `Test Files 10 passed (10)`、`Tests 115 passed (115)`；本域 **5 文件 68 用例全部通过**（`SeatingPage.test.tsx` 23、`seatMatrix.test.ts` 24、`excelSchema.test.ts` 11、`api.test.ts` 5、`locales.test.ts` 5），GREEN 日志无 `act(...)` 警告、无根目录 `junit-frontend.xml`。
  - 本域 key 数更新为 **58**（新增 `importErrorDuplicateSeat`，在 `SeatingPage.tsx` 的 `keyMap[parsed.error]` 动态引用，`SeatingPage.test.tsx` 历史导出用例名已补真实切历史断言使名实相符）；`npx tsc -p tsconfig.json --noEmit` 退出码 0、本域 0 错误（日志 `.cache/task12-fix1-tsc.txt`）；`i18n_check` 两个 scope 均 0 violations 退出码 0（日志 `.cache/task12-fix1-i18n.txt`）。
- 页面验收核对点：4–12/4–16 行列限制与超界退池、四类拖拽与点击放置、随机人数校验、空学生禁保存、二次确认清空两座区、历史只读全套禁用与今天草稿保留、导出文件名含日期、仅空表可导入且导入不自动保存、404/400/403 与 `Network Error` 内联处理且不双 `toast.error`，均有对应单测或页面测试断言。

## 9. 常见修改指南

- 调整行列上下限：必须前后端同步修改。前端改 `apps/web/src/features/seating/seatMatrix.ts` 的 `MIN_ROWS/MAX_ROWS/MIN_COLUMNS/MAX_COLUMNS`（`ROW_OPTIONS`、`COLUMN_OPTIONS` 与 clamp 自动跟随），后端改 `app/modules/seating/router.py` 对应常量，并同步更新 `seatMatrix.test.ts`、`SeatingPage.test.tsx` 中的范围断言。
- 调整矩阵初始默认尺寸：改 `DEFAULT_ROWS`（当前 6）、`DEFAULT_COLUMNS`（当前 8），同时检查 `clampRowCount`/`clampColumnCount` 非整数回退期望值与页面默认测试。
- 修改拖放规则：只改 `seatMatrix.ts` 的 `applySeatDrop` 纯函数并补充 `seatMatrix.test.ts` 分支用例；页面拖拽与点击放置都复用这一个入口，不要在 `SeatGrid.tsx` 或 `SeatingPage.tsx` 里另写一套交换逻辑。若改拖拽 `dataTransfer` 协议，同步检查 `DRAG_MIME` 常量与测试 `dataTransfer.setData` 断言。
- 新增/修改界面文案：
  1. 在 `packages/i18n/src/locales/zh-CN/seating.json` 与 `packages/i18n/src/locales/en-US/seating.json` 同时添加**同名扁平 key**（嵌套对象不可用），英文值中若含 ICU 参数 `{xxx}` 必须与中文参数名完全一致；英文不要写撇号 `'` 包裹 ICU 标记，避免 ICU 引号转义歧义。
  2. 组件中用 `useTranslation('seating')` 的 `t('key', { ... })` 引用，禁止字符串 `+` 拼接翻译；需要多个提示行时用数组逐项渲染多个 `<p>`。
  3. 改完运行两个 scope 的 `scripts/i18n_check.mjs` 和 `locales.test.ts`；若 key 数量变化，同步更新本文第 3、8 节中的数量。
- 修改 Excel 格式：只改 `excelSchema.ts`（协议中文常量放这里才不会触发 `i18n_check` 违规），同步改 `excelSchema.test.ts` 与页面导入测试；切勿把中文 sheet 名、`第N列` 模板字符串写到 `SeatingPage.tsx` 里。导出如需列宽样式需扩展共享 `downloadExcel`（归共享包维护者），不要在本域绕过共享导出另写下载逻辑。
- 调整只读权限或角色可见性：当前后端按可访问班级鉴权，前端通过 `viewingHistory` 控制只读。若未来某角色只允许查看座位，优先在 `canRandom`/`canImport`/保存与清除按钮 `disabled` 及事件 handler 早退分支同时加判，并用页面测试断言按钮 disabled 且不发写请求。
- 后端改接口字段或新增参数：只改 `types.ts` 类型与 `api.ts` 序列化，保持组件内只从同目录 api 模块（`apps/web/src/features/seating/api.ts`）导入请求函数，并更新 `apps/web/src/features/seating/api.test.ts` 断言。

## 10. 已知边界

- 当天日期由服务端决定：`POST /seating/save` 与 `DELETE /seating` 后端固定写/删 `date.today()`，前端不能通过 API 保存或清除历史日期（历史查看态前端也已禁用保存和清除）。若浏览器本地日期与服务端时区跨日不一致，保存/清除作用的是服务端当天记录。
- 导出按钮历史态按旧版禁用：`buildSeatingExportFilename` 支持传入历史日期字符串，但页面上“导出”按钮在 `viewingHistory` 下为 disabled（与旧版模板一致），且 `handleExport` 首行也有 `if (viewingHistory) return` 守卫，因此界面正常操作只会导出今天的 `座位表_<today>.xlsx`。
- 重复行标签导致座位坐标冲突直接拒绝导入（M-4 第 2 点行为选择）：与旧版直接 push 所有匹配项不同，本实现对落入缩放后网格的同一 `(seat_row, seat_column)` 第二次出现判为 `duplicateSeat` 解析失败并 `toast.warning(importErrorDuplicateSeat)`，不更新本地座位状态、不静默移位、不转入未排池。该处理刻意偏离旧版未防坐标冲突的缺陷以避免保存时后端 400；除此外 M-4 其余三点保持旧版口径不动（下两条列数收敛与同名学生、以及共享下载列宽）。
- Excel 导入行列收敛口径：与旧版一致，网格模式 `columnCount` 取最右**非空去重姓名**所在列（最小 4、最大 16），不是首行列头 `第N列` 的最大列号；因此一个 8 列导出文件若最右有学生的列是第 5 列，导入后列数变为 5（已排坐标不受影响），另加超 4–16 列或 4–12 行的内容进未排池。名单模式保留当前行列。
- 未关联姓名（`student_id: null`）按姓名唯一：后端允许 `student_id: null` 的导入学生落库，但按姓名去重，且保存时不自动补建学生档案；若两个不同学生同名，Excel 网格去重也按姓名去重，只保留第一次出现。
- 导出不含未排池学生：与旧版 `handleExport` 一致，导出二维数组只包含 `rowCount × columnCount` 座位矩阵内的姓名；未排池中的学生不会出现在导出文件里，重新导入后也不会恢复这部分人（如需保留全员，可先将学生拖入座位）。
- 共享下载工具样式差异：`downloadExcel`（`packages/shared/src/excel.ts`）使用 `XLSX.utils.aoa_to_sheet` 默认列宽，未写入旧版手工设置的 `!cols` 列宽配置（sheet 名、单元格内容与文件名一致）。因 `packages/shared` 不在本任务可改范围内，保持调用共享函数。
- 历史日期下拉的跨标签页过期：若下拉中的历史日期刚在别处被删除（服务端正常只删当天，所以历史日期通常不会被删；若发生直接改库），请求返回 404 时前端内联提示 `historyNotFound` 并回退到今天，历史下拉选中值清空。
- 大规模班级矩阵性能：矩阵格数上限 `12 × 16 = 192` 格，未排池使用普通数组渲染；未做虚拟滚动，在本规模下足够。`page_size` 固定 `1000`（后端 `/students` 单页上限即 1000），单班人数超过 1000 的极端情形不在当前业务假设内。
