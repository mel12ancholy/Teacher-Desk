# 成绩分析模块（analytics）

## 1. 职责与边界

- 核心职责：围绕「考试报告」与「学生分析」两个标签页提供成绩分析能力。
  - 考试报告：按班级与学期列出可选考试场次并预选目标场次，展示核心指标卡、三率卡片、各科成绩指标表（满分、均分、得分率、年级均分(录入)、全校得分率及三率）、分数段分布柱状图、班级与年级科目均衡雷达图、优秀/及格临界生、按折算总分排名的进退步名次表（支持只看变化与列排序）、单科名次弹窗、本场满分设置弹窗（保存场次实例满分、清除实例满分回落默认），并提供本场年级单科均分录入/清空弹窗。
  - 学生分析：按学生查询个人成绩概览（历史最低、最高成绩、考试次数）、个人排名趋势折线图（支持多选考试纯前端筛选）、单次考试各科成绩柱状图、本学期科目对比表、薄弱科目列表，以及「单科多人趋势对比」折线图（科目单选 + 学生多选）。
- 前端职责：URL query 初始化筛选继承与容错、页面与组件状态编排、图表 option 纯函数构造、弹窗表单草稿与校验、错误内联展示与成功提示。
- 后端职责（不在本模块内修改，仅通过 REST 消费）：班级可访问范围鉴权、考试场次聚合、满分三层模型解析与得分率折算、排名与进退步计算、临界生区间筛选、学生个人统计与薄弱科目计算、年级均分持久化。后端实现见 `app/modules/analytics/router.py` 与 `app/modules/scores/router.py`。
- 边界约定：所有 HTTP 请求集中在 `apps/web/src/features/analytics/api.ts`，组件内不直接发起裸 HTTP、不拼接 `/api` 前缀；年级均分虽复用后端 scores 域的 `/scores/grade-averages` REST，但本模块不 import 其他前端 feature 的内部文件。本模块不修改学生档案、科目底表、考试类型默认满分配置（后者只读）。

## 2. 入口与角色

- 路由入口：`/analysis` 映射到 `apps/web/src/features/analytics/ScoreAnalysisPage.tsx`（`export default function ScoreAnalysisPage()`），在 `apps/web/src/app/router.tsx` 的显式映射表中注册，并通过 `import.meta.glob('../features/*/*Page.tsx')` 懒加载。
- 页内子组件：
  - 考试报告：`apps/web/src/features/analytics/components/ExamReport.tsx`，导出 `ExamReport`（named）与默认导出 `ExamReport`，props 为 `{ classId, semester, defaultExamType?, defaultExamDate? }`。
  - 学生分析：`apps/web/src/features/analytics/components/StudentAnalysis.tsx`，导出 `StudentAnalysis`（named）与默认导出 `StudentAnalysis`，props 为 `{ students, semester, classId, defaultSubjectId? }`。
- 菜单与导航（`apps/web/src/app/navigation.ts`）：`/analysis` 的 `inMenu: true`、`adminOnly: false`，菜单与标题 key 为 `layout:menuAnalysis`（中文“成绩分析”），路由 name 为 `Analysis`，已列入 `PROTECTED_ROUTE_PATHS`。
- 守卫与角色访问（`apps/web/src/app/guards.ts`）：`/analysis` 不在 `ADMIN_REQUIRED_PATHS` 内，所有已登录教职工角色（`admin`、`class_teacher`、`teacher` 等）均可访问；若页面访问配置已加载且该路径出现在当前用户 `hiddenPages` 中，非豁免情况下重定向到 `/dashboard`。
- 数据范围与角色差异（后端 `app/core/dependencies.py` 的 `get_accessible_class_ids`）：
  - `admin`：可访问全部班级，`GET /classes` 返回全部班级。
  - 非管理员且 `user.class_id` 非空：可访问班级仅为本人所在班，`GET /classes` 只返回本班。
  - 非管理员且 `user.class_id` 为空：可访问班级为 `[]`，`GET /classes` 返回 `[]`，前端班级下拉为空并显示 `请先选择班级和学期` 空态，不请求考试报告。
  - 跨班访问：后端对 `/analytics/exams`、`/analytics/exam-report`、`PUT`/`DELETE /analytics/exam-full-score`、`/analytics/subject-trend`、`GET /students` 中不在 `class_ids` 内的 `class_id` 返回 403；`/analytics/student/{student_id}` 对学生所在班级不可访问返回 403。前端原样内联展示后端 `detail`。
- 按钮显隐：与旧版一致，不按角色隐藏考试报告、满分设置、单科名次、学生对比等按钮。可写性由可访问班级与后端鉴权决定（`/subjects/exam-type-full-scores` 的 GET 对所有登录用户开放，POST/DELETE 仅管理员可用，本模块只调用 GET）。

## 3. 代码地图

非测试生产源码共 10 个文件：

- `apps/web/src/features/analytics/ScoreAnalysisPage.tsx`：页面容器。挂载时并行拉取班级与学期，随后一次性读取 URL query 初始化班级、学期、考试类型、考试日期、对比科目与激活 tab；按选定班级拉取学生列表（`page: 1, page_size: 1000`）；渲染 `PageHeader`（班级/学期下拉）、内联错误提示、`Tabs`（`report`/`student` 两个面板）或缺前置条件空态。
- `apps/web/src/features/analytics/components/ExamReport.tsx`：考试报告全部交互与 3 个弹窗（单科名次、本场满分设置、年级均分录入）。用 `reloadToken` 在满分或年级均分变更成功后重拉报告且保持满分弹窗打开；用局部 `cancelled` 与挂载 ref 保证卸载后安全。
- `apps/web/src/features/analytics/components/StudentAnalysis.tsx`：学生个人分析与单科多人趋势。个人分析按 `[selectedStudentId, semester]` 请求；趋势考试多选仅在前端过滤 `rank_trend`，不发额外请求；多人趋势在班级、科目、至少一名学生、学期均就绪时请求 `/analytics/subject-trend`。
- `apps/web/src/features/analytics/components/MetricCard.tsx`：指标展示卡（值在上、label 在下，`MetricTone` 支持 `default`/`primary`/`success`/`warning`/`destructive`/`muted`）。
- `apps/web/src/features/analytics/components/MultiSelectDropdown.tsx`：本 feature 自研的多选下拉（trigger 按钮 + `role="group"` 弹层，含全选、清空工具按钮与原生 `Checkbox` 列表；支持 Tab 聚焦、Space 勾选与 Escape 关闭回焦 trigger，亦支持外部点击关闭；方向键与更细 ARIA 未增强，见 §10 deferred）。用于趋势考试多选与对比学生多选。
- `apps/web/src/features/analytics/api.ts`：本域唯一 HTTP 出口，全部经 `@web/app/apiClient` 的 `apiClient` 调用。
- `apps/web/src/features/analytics/types.ts`：本域 TypeScript 接口（`ClassItem`、`SemesterItem`、`StudentItem`、`SubjectItem`、`ExamTypeFullScoreItem`、`ClassExamItem`、`ExamReportData`、`ExamFullScoreMutationResponse`、`StudentAnalysisData`、`SubjectTrendData`、`GradeAverageItem` 等）。
- `apps/web/src/features/analytics/logic.ts`：纯逻辑（query/下拉数字解析、ISO 日期校验、考试 key 构造与解析、`pickInitialExam` 场次预选、`getRankChangeMeta`/`filterVisibleRankings`/`sortRankings`、颜色类、单科名次构造、满分与得分率格式化、趋势过滤、单次考试柱状数据项、满分回落参考计算）。
- `apps/web/src/features/analytics/chartOptions.ts`：全部 ECharts option 纯函数，仅 `import type { EChartsOption } from 'echarts'`（运行时无 echarts 依赖、无中文字面量），导出 `CHART_COLORS`、`getScoreRateColor`、`formatPercentValue` 与 5 个图表 option 构造函数。
- `apps/web/src/features/analytics/errorDetail.ts`：`extractErrorDetail` 仅提取 `error.response.data.detail` 非空字符串，绝不回退到 `err.message`。

语言与文档：

- 语言文件：`packages/i18n/src/locales/zh-CN/analytics.json` 与 `packages/i18n/src/locales/en-US/analytics.json`，namespace 为 `analytics`，各 **131** 个扁平 key，中英 key 集合与 ICU 参数签名完全一致（`en-US` 无汉字、无 `$t(`、无 `_one` 等复数后缀 key）。由 `packages/i18n/src/i18n.ts` 的 `import.meta.glob('./locales/*/*.json', { eager: true })` 自动聚合，无需修改 i18n 聚合代码。跨组件通用文案使用 `t('common:save')`、`t('common:clear')` 等 `common` key。
- 模块文档：`docs/features/analytics/README.md`（本文）；同任务关联文档见 [dashboard 模块 README](../dashboard/README.md)。

## 4. API 表

所有请求经 `apiClient`（`apps/web/src/app/apiClient.ts`，`baseURL: '/api'`），响应拦截器已解包为 `response.data`。请求失败时全局拦截器已弹一次 `toast.error`，因此本模块所有 `catch` **不再调用 `toast.error`**，只做内联 `<Alert variant="error">`（默认 `role="alert"`）展示 `extractErrorDetail(err)` 或本地化回退文案（不展示 `Network Error` / `Request failed...` 原文）。成功写入使用 `toast.success` 给出本地化提示；纯前端非法输入不发送请求（满分输入非法时保存按钮直接禁用）。

| 前端封装函数 | 方法与路径（相对 `/api`） | 参数 / Body | 成功响应关键字段 | 用途与错误回退 key |
|---|---|---|---|---|
| `listClasses()` | GET `/classes` | 无 | `ClassItem[]`：`id, name, grade, student_count` | 页面班级下拉；失败 `loadClassesFailed`（优先 `detail`） |
| `listSemesters()` | GET `/semesters` | 无 | `SemesterItem[]`：`id, name, year, is_active`；后端按 `year DESC, name DESC` 排序 | 页面学期下拉，默认 `semesters[0].name`；失败 `loadSemestersFailed` |
| `listStudents({ class_id, page, page_size })` | GET `/students` | query：`class_id, page=1, page_size=1000` | `{ total, data }`，取 `data[]` 的 `id, name, class_id` | 学生分析下拉与对比学生候选；失败 `loadStudentsFailed` |
| `listSubjects()` | GET `/subjects` | 无（后端按 `id` 升序，全部登录用户可读） | `SubjectItem[]`：`id, name, full_score` | 学生分析对比科目下拉；满分弹窗回落参考；失败时满分回落参考仅用类型默认或 100 |
| `listExamTypeFullScores(params?)` | GET `/subjects/exam-type-full-scores` | 可选 query：`subject_id`；不传参时不传 config | `ExamTypeFullScoreItem[]`：`id, subject_id, subject_name, exam_type, full_score` | 满分弹窗「默认满分（回落参考）」列；懒加载失败静默保留科目默认/100 回落参考 |
| `getClassExams({ class_id, semester? })` | GET `/analytics/exams` | query：`class_id`（必填）、`semester`（空串时传 `undefined`） | `ClassExamItem[]`：`key, label, exam_type, date, student_count, record_count` | 考试下拉与初始场次预选；失败 `loadExamsFailed`；越权 403 显示后端 `detail` |
| `getExamReport({ class_id, semester, exam_key })` | GET `/analytics/exam-report` | query：`class_id, semester, exam_key`（`semester` 原样字符串传入） | `ExamReportData`：`exam`（`key, label, exam_type, date`）、`prev_exam`（可空）、`summary`、`subjects[]`、`segments[]`、`rankings[]`、`critical`（`excellence, pass`）、`balance` | 考试报告主体；404（该学期下未找到此考试）/403/网络错误内联 `detail` 或 `loadReportFailed` |
| `setExamFullScore({ class_id, subject_id, exam_type, exam_date, full_score })` | PUT `/analytics/exam-full-score` | **body 固定传 `null`**，全部参数走 query（后端 FastAPI Query 声明，`full_score` 要求 `gt=0`） | `{ message, full_score }` | 满分弹窗「保存」；前端限制 `0 < full_score <= 300`；成功 `fullScoreSaved`、重拉报告；失败弹窗内 `fullScoreSaveFailed`（优先 `detail`） |
| `clearExamFullScore({ class_id, subject_id, exam_type, exam_date })` | DELETE `/analytics/exam-full-score` | query：`class_id, subject_id, exam_type, exam_date` | `{ message, full_score }`（`full_score` 为回落后的生效满分） | 满分弹窗「还原默认」；成功 `fullScoreCleared`（带返回的回落满分）、草稿同步为该回落值、重拉报告；失败弹窗内 `fullScoreClearFailed` |
| `getStudentAnalysis(studentId, { semester })` | GET `/analytics/student/{student_id}` | path：`student_id`；query：`semester` | `StudentAnalysisData`：`student`（`id, name, class_id, class_name`）、`summary`（`total_exams, max_score, max_score_subject, min_score, min_score_subject, average_score`）、`exams`、`exam_details`、`rank_trend`、`subject_analysis`、`weak_subjects`；学生不存在时后端可能返回 HTTP 200 `{ error }` | 学生分析；`data.error` 非空时按错误态展示；请求 reject 内联 `detail` 或 `loadStudentAnalysisFailed` |
| `getSubjectTrend(params)` | GET `/analytics/subject-trend` | query：`class_id, semesters`（逗号分隔学期名）、`subject_id, student_ids`（逗号分隔学生 id） | `{ exams: [{ key, label }], students: [{ student_id, student_name, scores: (number\|null)[] }] }` | 单科多人趋势；序列化由 `serializeSubjectTrendParams` 完成；失败 `loadSubjectTrendFailed` |
| `getGradeAverages({ semester, exam_type, exam_date })` | GET `/scores/grade-averages` | query：`semester, exam_type, exam_date`（`YYYY-MM-DD`） | `GradeAverageItem[]`：`{ id, subject_id, avg_score }` | 年级均分弹窗打开时读取既有录入；失败 `gradeAvgLoadFailed`（并预填报告中的 `grade_avg_entered` 草稿） |
| `saveGradeAverages(body)` | POST `/scores/grade-averages` | body：`{ semester, exam_type, exam_date, items: [{ subject_id, avg_score }] }`（严格 2 参数调用 `apiClient.post`） | `{ saved, ... }` | 年级均分弹窗保存非空项（仅当 `items` 非空时调用）；失败弹窗内 `gradeAvgSaveFailed` |
| `deleteGradeAverage(avgId)` | DELETE `/scores/grade-averages/{avgId}` | path：`avg_id`（严格 1 参数调用 `apiClient.delete`） | `{ message }` | 删除本次被清空且已有 `id` 的录入记录；失败弹窗内 `gradeAvgSaveFailed` |

## 5. 数据模型与口径

- 考试场次 key 与解析：
  - 后端考试 key 形如 `${exam_type}|${YYYY-MM-DD}`（如 `期中考试|2026-11-20`）。`buildExamKey` 负责拼接，`parseExamKeyParts` 使用 `lastIndexOf('|')` 拆分以兼容 `exam_type` 内含 `|` 的情况；若传入的是 `exam` 对象，优先取其中非空 `exam_type` / `date` 字段。
  - `list_class_exams` 后端按 `_exam_sort_tuple`（日期、考试类型）排序返回；前端约定数组**末位**为最近一场。`exam_date` 为空的极端记录后端 `_exam_key` 会回退用 `created_at` 日期，而满分解析仍按 `s.exam_date` 查场次实例（见第 10 节边界）。
- 满分三层模型（优先级从高到低）：本场 `ExamFullScore` 实例满分（`class_id + subject_id + exam_type + exam_date`）> `ExamTypeFullScore`「科目 × 考试类型」默认满分 > `Subject.full_score` 科目默认满分 > 兜底 `100`。报告中的 `subjects[].full_score` 与 `summary` 折算均由后端按此口径计算，前端不自行重算报告三率。
  - 满分弹窗「默认满分（回落参考）」列由 `resolveFallbackFullScore` 在前端展示类型默认 > 科目默认 > 100（不含场次实例），与后端清除实例后的回落口径一致；真正保存/清除后的生效满分以后端返回并重拉报告为准。
- 核心指标与三率（全部来自后端 `summary`，基于个人折算平均分 `norm_avg`，即 0–100 得分率口径）：
  - 6 个核心指标卡：`metricStudentCount`（参考人数 `student_count`）、`metricAvgRate`（平均得分率 `avg%`）、`metricMedian`（中位数 `median%`）、`metricStdDev`（标准差 `std_dev` 原值）、`metricMaxAvgRate`（最高平均得分率 `max%`）、`metricMinAvgRate`（最低平均得分率 `min%`）。
  - 三率卡：优秀率（个人平均得分率 ≥90%）、及格率（≥60%）、低分率（<40%）。`formatPercentMetric` 对 `null`/`undefined`/非有限数返回 `-`，否则原值拼 `%`（不额外四舍五入）。
- 各科指标表字段：`subject_name`、`full_score`、`avg`（原始均分）、`grade_avg_entered`（原始年级均分，空显示「待录入」）、`score_rate`（本班得分率 %）、`grade_avg`（全校得分率 %，非原始分，空显示 `-`）、`max/min/std_dev`（原始分口径）、`excellent_rate/pass_rate/low_rate`（各科得分率口径三率）。
  - 全校得分率对照颜色 `gradeComparisonClassName`：`grade_avg` 或 `score_rate` 为 null 时不着色；`score_rate >= grade_avg`（大于时）加 `text-success font-semibold`，小于时加 `text-destructive font-semibold`，相等不着色。
- 进退步名次表：
  - 后端按折算总分（`norm_total`）排名，`rank_change = prev_rank - rank`：**正数表示名次数字变小即进步**（显示 `↑ 进步 X 名`，色类 `text-success`），负数表示退步（显示 `↓ 退步 |X| 名`，色类 `text-destructive`），`0` 显示 `持平`，`null`（本学期首场或上一场缺考）显示 `—`（`text-muted-foreground`）。
  - `prev_exam` 存在时标题为 `名次与进退步（按折算总分排名；对比 {label}）` 并显示「只看有变化的学生」复选框（`onlyChanged` 过滤掉 `rank_change` 为 `0`、`null`、`undefined` 的行）；无 `prev_exam` 时无复选框，标题提示本学期首场无对照。手动通过考试下拉切场时 `onChange` 同时重置 `onlyChanged = false`，且排名计算用 `effectiveOnlyChanged = onlyChanged && Boolean(report?.prev_exam)` 兜底传入 `filterVisibleRankings`，保证切到无上一场的第一场后仍显示全班排名而非残留过滤后的空表。
  - 表头点击排序支持 `rank`、`total_score`（原始总分）、`norm_total`（折算总分）三列在升序/降序间切换，纯函数 `sortRankings` 不改原数组。
- 单科名次弹窗：`buildSubjectRankings` 从 `report.rankings` 的 `subject_scores[subject_name]` 提取非空成绩并按分数降序生成 `{ student_name, score }`（不含名次字段，行号 `index + 1` 即名次），过滤 `null`/`undefined` 缺考项。前 4 名 Badge variant 依次为 `destructive`、`warning`、`success`、`secondary`（第 5 名起沿用 `secondary`）。成绩用 `formatScoreWithFullScore`：满分非空且不等于 100 时显示 `分数/满分`（如 `145/150`），满分 100 时只显示分数，空分显示 `-`。
- 临界生：完全展示后端 `critical.excellence` 与 `critical.pass` 字段，**前端不另造公式**。后端口径为个人折算平均分距线 ≤5 个百分点：优秀组区间 `[85, 90)`（标题文案 `优秀临界生（平均得分率 85-89.9，距优秀线 ≤5）`），及格组区间 `[55, 60)`。每项展示 `criticalTag` = `{name} {score}（差 {gap}）`（`avg_score` 与 `gap = line - norm_avg` 原样插值），优秀组 Badge `warning`、及格组 Badge `destructive`；空数组分别显示 `本场无优秀临界生` / `本场无及格临界生`。
- 分数段柱状图：`report.segments`（后端固定 10 段：`90-100`、`80-90` … `0-10` 风格标签，按个人平均得分率归档）直接映射 label 与 `count`；按段下限 90/80/60 分档着色，空数组不挂载 `EChart` 而显示 `Empty`（`暂无分数段数据`）。
- 科目均衡雷达图（按任务要求改为原始均分 × 生效满分刻度，区别于旧版固定 100 刻度）：
  - 数据来自 `report.subjects`（非 `report.balance`）：`buildSubjectBalanceRadarOption` 的 `radar.indicator` 每轴 `name` 为科目名，`max` 取该科有效 `full_score`（无效或缺失回落 `100`）。
  - 固定 2 条 series data：本班 value 取原始均分 `avg`（缺失时按 `score_rate × full/100` 兜底），年级 value **优先**取原始录入年级均分 `grade_avg_entered`，未录入时按库内全校得分率 `grade_avg × full / 100` 折算为原始分，两者皆无该轴 value 占位 `0` 且 tooltip 显示「无成绩」。
  - tooltip 同时展示各科原始分（`值/生效满分`）与得分率百分比（`formatPercentValue` 保留最多 1 位小数，如 `88.3%`、`90%`）；**年级 tooltip 得分率与年级多边形取值同源**：有录入原始均分 `grade_avg_entered` 且生效满分 `> 0` 时按 `grade_avg_entered / 生效满分 × 100` 折算（除零保护），未录入时才取库内全校得分率 `grade_avg`（本班线同理保持本班口径），避免「录入原始分 + 库内得分率」两套口径混显。图例固定为 `本班`、`年级`。
- 学生个人分析口径（均直接消费后端 `StudentAnalysisData` 字段，不在前端重算）：
  - 概览三卡：`min_score`（`min_score_subject`）、`max_score`（`max_score_subject`）、`total_exams`；横幅 `studentBanner` = `{name} - {className} - {semester}`。
  - 薄弱科目：`weak_subjects` 由后端按「得分率低于个人平均 5 个百分点以上」筛选排序；前端首项加 `重点关注` Badge（`destructive`），展示 `avg_score`/`score_rate`/`gap`（`{score}分 / 得分率 {rate}%`、`低于个人平均 {gap} 个百分点`）。
  - 排名趋势折线：`yAxis.inverse: true`、`minInterval: 1`（名次越小越靠上），`series.data` 为纯数字名次数组，点标签 `第 {rank} 名`；按 `trendExamKeys` 通过 `filterRankTrendByExamKeys` 过滤（保持原数组顺序），不触发 HTTP。
  - 单次考试科目柱状图：从 `exam_details` 找到 `selectedExamKey` 对应项的 `subject_scores` 键序，`fullScore` 按科目名从 `subject_analysis` 匹配（缺失回落 100），`scoreRate` 为 `(score/full*100)` 保留 1 位小数的数值，`yAxis.min = 0`，按得分率分档着色。
  - 单科多人趋势折线：`connectNulls: false` 保留缺考 null 断点，`boundaryGap: false`，`yAxis` 为科目名、`min: 0`，tooltip 中 null 显示「无成绩」。`student_ids` 为空时后端返回空 `exams`/`students`；前端在最后一个学生被取消勾选后直接清空对比图并发请求拦截（不再发送 `student_ids: ''` 的 HTTP 请求）。
- URL query 契约（仅在页面挂载初始化时读取一次，`ScoreAnalysisPage` 不把后续手动切换写回 URL）：

  | 键名 | 合法性规则 | 作用与优先级 |
  |---|---|---|
  | `class_id` | 正整数且在 `GET /classes` 返回列表内 | 预选班级；非法（如 `abc`、`999` 越权/不存在）忽略并保持未选班级 |
  | `semester` | 非空字符串且在 `GET /semesters` 返回列表内 | 预选学期；缺失或未知时回落 `semesters[0].name` |
  | `exam_type` | 任意非空字符串 | 传给 `ExamReport.defaultExamType`，无匹配日期时预选该类型最近一场 |
  | `exam_date` | 合法 `YYYY-MM-DD`（`isValidIsoDate` 排除 `2026-02-30` 等进位日期） | 传给 `ExamReport.defaultExamDate`，存在该日期场次时优先按日期精确预选（日期命中优先于 `exam_type`） |
  | `subject_id` | 正整数 | 传给 `StudentAnalysis.defaultSubjectId` 作为「单科多人趋势对比」初始科目；不在科目底表内时回落第一个科目 |
  | `tab` | 仅识别 `'student'`，其余值视为 `'report'` | 初始激活标签页（默认 `report` 考试报告） |
  | `classId` | 同 `class_id` | 兼容别名，仅当 `class_id` 缺失时读取 |
  | `examDate` | 同 `exam_date` | 兼容别名，仅当 `exam_date` 缺失时读取 |
  | `subjectId` | 同 `subject_id` | 兼容别名，仅当 `subject_id` 缺失时读取 |

  本页对外跳转产生的目标页参数：不生成 URL（由 `dashboard` 域生成 `/analysis?class_id=...&semester=...&exam_type=...&exam_date=...`）。本模块内部弹窗不写 URL。

## 6. 前端交互与状态流

- 初始化顺序（`ScoreAnalysisPage`）：
  1. 挂载时保存 `location.search` 快照到 `initialSearchRef`，并行调用 `listClasses()` 与 `listSemesters()`；任一失败单独记录对应内联 `Alert` 并继续，不阻塞另一字典。
  2. 两份字典 settle 后按第 5 节 query 规则一次性写入 `selectedClass`、`semester`、`inheritedExamType`、`inheritedExamDate`、`inheritedSubjectId`、`activeTab`，并置 `dictReady = true`。
  3. `dictReady` 后若 `selectedClass !== null` 且 `semester` 非空，渲染 `Tabs`；否则显示 `<Empty description="请先选择班级和学期" />`。
  4. 学生列表 effect 依赖 `[selectedClass]`：`selectedClass` 为 null 时清空 `students` 不发请求；否则请求 `/students` 并取 `res.data`。
- 标签页：`Tabs` 非激活面板保持挂载但带 `hidden` 属性（切到「学生分析」时考试报告仍挂载，切回「考试报告」时学生分析仍挂载），切换 tab 不重建组件状态。
- 考试报告状态流（`ExamReport`）：
  - 考试列表 effect 依赖 `[classId, semester, defaultExamType, defaultExamDate, t]`：进入时先重置 `selectedExamKey`、`report`、关闭并清理弹窗状态，请求 `getClassExams` 后用 `pickInitialExam(list, defaultExamType, defaultExamDate)` 计算初始场次并设置 `selectedExamKey`。`pickInitialExam` 顺序：有效 `defaultExamDate` 按日期精确匹配（不看 `exam_type` 是否一致）→ 按 `defaultExamType` 从后往前匹配 → 数组末位。
  - 报告 effect 依赖 `[classId, semester, selectedExamKey, reloadToken, t]`：`selectedExamKey` 非空时调 `getExamReport`；失败清空 `report` 并内联 `Alert`。
  - 无考试列表时显示 `emptyNoExamsInSemester`（`该班级本学期暂无成绩数据`）且不请求报告；有考试但尚未选中且无报告且无错误时显示 `请选择一场考试查看报告`。
  - 切换考试下拉立即更新 `selectedExamKey` 并重拉报告，同时 `setOnlyChanged(false)` 重置「只看有变化的学生」（配合 `effectiveOnlyChanged` 兜底，切到首场 `prev_exam: null` 后仍渲染全班排名）；切换顶部班级或学期会触发上述考试列表 effect 全量重置（亦重置 `onlyChanged`、关闭满分/年级均分弹窗并使在途年级均分 GET 序号失效）。
- 满分弹窗状态流：
  - 打开时把当前 `report.subjects` 的 `full_score` 写入 `fullScoreDrafts`（受控 `InputNumber` 的 `value` 用 `drafts[id] ?? null`，清空保持 `''` 不回跳），并懒加载 `listSubjects()` 与 `listExamTypeFullScores()` 计算回落参考列。
  - 「保存」按钮禁用条件：`anyFullScoreBusy || invalid || unchanged`（`invalid` 为 `draft` 为 null/非有限数/`<=0`/`>300`；`unchanged` 为 `draft === s.full_score`）。保存用 `PUT`（`null` body + query params），成功后 `toast.success`、`setFullScoreDrafts` 保持新值、`reloadToken + 1` 重拉报告并更新「当前生效」列，**弹窗保持打开**以便连续修改多科。
  - 「还原默认」按钮仅受 `anyFullScoreBusy` 禁用（避免无实例时永久禁用导致无法清除既有实例；幂等 DELETE 由后端处理）。成功后 `toast.success` 带后端返回的回落满分、草稿同步为该满分、重拉报告，**弹窗同样保持打开**。
  - 保存/还原失败在弹窗内 `<Alert variant="error">` 内联展示后端 `detail`（或 `保存本场满分失败` / `还原本场满分失败`），不关闭弹窗、不二次 toast。弹窗内说明条 `Alert` 显式设置 `role="note"`，避免与错误的 `role="alert"` 混淆。
- 单科名次弹窗状态流：点击科目表行内「单科名次」按钮记录目标科目并打开 `Dialog`，数据由 `useMemo(buildSubjectRankings)` 即时派生；`Escape` 或右上角「关闭」按钮触发 `onOpenChange(false)`。
- 年级均分录入弹窗状态流：
  - 打开条件：报告、`semester`、`exam_type`、`exam_date` 均非空（`exam_date` 取自解析后的考试日期，非空才允许录入）。先用报告中的 `grade_avg_entered` 填草稿并打开弹窗，再调 `getGradeAverages` 用服务端 `id/avg_score` 覆盖草稿与 `gradeAvgExistingIds` 映射。
  - 慢请求与跨场次失效保护：每次 `handleOpenGradeAvg` 记录自增序号 `const seq = ++gradeAvgSeqRef.current` 并置 `gradeAvgOpenRef.current = true`；`getGradeAverages` 的 `then`/`catch` 只有在组件已挂载（`mountedRef.current`）、`seq === gradeAvgSeqRef.current` 且 `gradeAvgOpenRef.current` 为 true（弹窗仍打开）时才写入草稿、`gradeAvgExistingIds` 或错误。统一关闭函数 `closeGradeAvgDialog()` 递增 `gradeAvgSeqRef`、`gradeAvgOpenRef.current = false`、`setGradeAvgOpen(false)` 并重置 loading/error；`Dialog` 的 `onOpenChange` 关闭分支（Escape/遮罩/右上关闭，受 `!gradeAvgSaving` 门控）与 Cancel 按钮均走 `closeGradeAvgDialog()`，切班/切学期重置 effect 也递增序号并关闭弹窗，使任何在途旧响应立即作废，不会把 A 场均分或 A 的记录 `id` 写入 B 场弹窗。
  - 输入校验：非 `null` 时必须为不小于 0 的有限数字，否则内联提示 `年级平均分必须为不小于 0 的数字` 不发请求（保存按钮在非法值时亦禁用）。
  - 保存串行与失败状态同步（避免并发 `Promise.all` 多失败弹多次全局 toast 及重试重复删除已删 id）：非空草稿组成 `items`（按 `subject_id` 排序），一次 `saveGradeAverages` POST 提交；被清空的既有记录 `id` 收集进 `clearedIds` 并升序排序。**严格串行**执行：先 `await saveGradeAverages`（若 `items` 非空），再按序逐个 `await deleteGradeAverage(recordId)`；一旦某一步 reject 立即停止后续所有写操作，并记录此前已确认删除成功的 `confirmedDeletedIds`。串行保证一次失败只触发拦截器的一次全局错误 toast。
  - 部分失败收尾：捕获失败时先保存原错误文案（`extractErrorDetail(err) ?? t('gradeAvgSaveFailed')`），随后重新调用 `getGradeAverages(query)` 拉取服务端最新记录并据此刷新 `gradeAvgExistingIds` 与 `gradeAvgDrafts`；若重拉 GET 也失败，保留原内联错误文案并从 `gradeAvgExistingIds` 中剔除本次 `confirmedDeletedIds` 已确认删除的 `id`。最后只设置这一条内联 `<Alert variant="error">`、弹窗保持打开、**不弹成功 toast**；用户重试时不会再次 DELETE 已删除成功的记录 id。
  - 两者皆空时直接经 `closeGradeAvgDialog()` 关闭弹窗不发任何请求；全部写步骤成功后 `toast.success('年级均分已保存')`、经 `closeGradeAvgDialog()` 关闭弹窗、`reloadToken + 1` 重拉报告以刷新 `grade_avg_entered` 列、全校得分率对照与雷达图年级线。底部主按钮文案为 `保存（{count} 科）`（`gradeAvgSaveCount`），另配 `common:cancel` 取消按钮（`gradeAvgSaving` 期间禁用）。
- 学生分析状态流（`StudentAnalysis`）：
  - 挂载拉 `listSubjects()`，成功后若 `defaultSubjectId` 在科目列表内则预选之，否则选第一个科目。
  - 班级 `classId` 变化时同时重置 `selectedStudentId` 为 `null` 与 `compareStudentIds` 为 `[]`（并在渲染期按上一次 `classId` 同步清空对比学生，避免 effect 顺序导致一次带旧班 `student_ids` 的过渡请求），保留 `compareSubjectId` 不变；学生下拉候选随父组件 `students` 更新，多选 trigger 恢复 placeholder（`compareStudentPlaceholder`），清空后不再发出带旧班 `student_ids` 的 `/analytics/subject-trend` 请求。
  - 选中学生且 `semester` 非空时请求 `getStudentAnalysis`，成功后默认 `selectedExamKey` 为 `exams` 末场、`trendExamKeys` 为全部考试 key；后端 0 场考试时排名趋势与科目图分别显示 `暂无考试数据` / `暂无科目成绩数据` 空态（不挂载 `EChart`）。
  - 趋势考试多选（trigger `aria-label` 为「筛选趋势考试」）与对比学生多选（trigger `aria-label` 为「选择对比学生」）共用 `MultiSelectDropdown`：trigger 在无勾选时显示 placeholder、有勾选时显示 `已选 {count} 项`；弹层内含「全选」「清空」（`common:clear`）按钮与逐项 checkbox。
  - 多人趋势请求前置条件：`effectiveCompareClassId`（`classId` 或首个学生的 `class_id`）、`compareSubjectId`、`compareStudentIds.length > 0`、`semester` 同时满足；未满足时不发请求并显示引导文案 `请选择科目和学生后查看多人单科成绩对比`；已发请求但返回 `students` 为空时显示 `所选学生在当前条件下暂无该科成绩`。
- 图表生命周期：全部图表使用共享 `EChart`（`packages/ui/src/charts/EChart.tsx`），组件负责容器挂载与卸载时自动 `echarts.init` / `dispose`；option 引用变化时 `setOption(option, { notMerge: true })`。空数据分支统一渲染 `Empty` 替代 `EChart`，因此空态下不会有残留图表实例。`EChart` 自身支持 ResizeObserver 与窗口 resize 自适应。

## 7. 跨模块依赖

- 共享 UI（`packages/ui/src/index.ts`）：`PageHeader`、`Card`、`Select`、`Button`、`InputNumber`、`Checkbox`、`Badge`、`Alert`、`Table`/`THead`/`TBody`/`TR`/`TH`/`TD`、`Tabs`、`Dialog`、`Empty`、`LoadingState`（本域间接）、`EChart`、`toast`。注意 `Alert` 默认带 `role="alert"`（含 `variant="info"`），非错误提示必须显式覆盖为 `role="note"`；`Badge` 不支持自定义颜色 class 覆盖 variant 时需用共享 variant（`text-red-700`、`text-amber-700`、`bg-green-50` 等来自 `Badge` 内置 variant）。
- 应用层（只读依赖，未修改）：
  - `apps/web/src/app/apiClient.ts`：教师端 `apiClient`（`baseURL: '/api'`、解包 `response.data`、全局错误 toast 一次、401 处理）。
  - `apps/web/src/app/router.tsx`、`apps/web/src/app/navigation.ts`、`apps/web/src/app/guards.ts`：路由懒加载映射、菜单与守卫配置。
- i18n（`packages/i18n/src/i18n.ts`）：`react-i18next` 的 `useTranslation('analytics')`，key 扁平（`keySeparator: false`），`t('common:...')` 使用 `nsSeparator: ':'` 引用 `common` namespace（`common` 文件由基础任务维护，本任务未修改）。
- 后端模块（只读消费，未修改）：
  - `app/modules/analytics/router.py`：`/analytics/exams`、`/analytics/exam-report`、`/analytics/exam-full-score`、`/analytics/student/{student_id}`、`/analytics/subject-trend`。
  - `app/modules/scores/router.py`：`/scores/grade-averages` 的 GET/POST/DELETE（`GradeSubjectAverage` 表）。
  - `app/modules/subjects/router.py`：`/subjects`、`/subjects/exam-type-full-scores`（只读 GET）。
  - `app/modules/classes/router.py`、`app/modules/semesters/router.py`、`app/modules/students/router.py`：字典与学生列表。
  - `app/core/dependencies.py`：`get_accessible_class_ids` 权限口径。
- 关联前端切片（无代码级 import，仅 URL 与数据契约关联）：
  - 从成绩管理 `/scores` 跳转 `/analysis` 时，基础链接携带 `class_id`、`semester`、`exam_type`、`subject_id` 共 4 个 query 键，本页消费后初始化筛选；当用户在 `/scores` 设置了考试日期筛选（`examDate`）时，Task 9 侧 `buildAnalysisUrl` 会额外携带 `exam_date`（未设置时仍为上述原 4 键）。本页 `ScoreAnalysisPage` 原生解析 `exam_date` 并经 `isValidIsoDate` 校验，`pickInitialExam` **日期优先精确命中**该日期场次（其次才按 `exam_type` 选类型最近一场），从而精确落到目标场次。
  - 与仪表盘模块互相跳转：仪表盘「成绩分析」与「查看完整报告」链接跳入本页并携带 `class_id`、`semester`、`exam_type`、`exam_date`；本文档与 [dashboard 模块 README](../dashboard/README.md) 对应同一任务切片。
  - 本模块不 import `apps/web/src/features/scores/` 下任何文件，也不 import `apps/web/src/features/dashboard/` 下文件。

## 8. 测试与验收

测试文件共 7 个（全部位于 `apps/web/src/features/analytics/` 内），合计 **78** 个 `it` 用例；其中 `locales.test.ts` 同时覆盖 `analytics` 与 `dashboard` 两个 namespace 的语言文件与两域源码 `t()` 扫描（跨域共享 1 个测试文件，统计时不重复计入 dashboard 的 30 个用例）。项目全部 11 个本任务测试文件合计 **108** 个用例（Review Fix Round 1 在原有 98 例基础上新增 10 例：analytics +8、dashboard +2）。

| 测试文件 | 用例数 | 覆盖点 |
|---|---:|---|
| `apps/web/src/features/analytics/api.test.ts` | 7 | 全部 api 函数的 URL、`get`/`put`/`delete` 参数形状（满分 PUT `null` body + `{ params }`、考试类型满分无参时不传 config、年级均分 POST 严格 2 参/DELETE 严格 1 参）、`serializeSubjectTrendParams` 数组逗号序列化 |
| `apps/web/src/features/analytics/logic.test.ts` | 13 | 正整数与 ISO 日期解析、考试 key 构造/含竖线类型解析、`pickInitialExam`（类型最新/日期优先/非法日期回落）、进退步元数据、`onlyChanged` 过滤、排序不可变、全校得分率颜色类、单科名次过滤排序、`formatScoreWithFullScore`/`formatPercentMetric`、趋势过滤、单次考试科目柱状项、满分回落计算 |
| `apps/web/src/features/analytics/chartOptions.test.ts` | 10 | `CHART_COLORS` 与 `getScoreRateColor` 90/80/60 分档、`formatPercentValue` 1 位小数与 null、分数段柱状 option、雷达 indicator max 取满分回落 100、本班/年级 value 与录入优先折算、tooltip 满分/得分率/无成绩文案、`gradeAvg` 与 `gradeRate` 同时非空不一致时年级 tooltip 与 `gradeValues` 同源（`90/150` 配 `60%` 而非 `70%`）、`fullScore` 为 0/缺失回落 100 不产生 `Infinity`/`NaN`、排名折线 `inverse`/`minInterval`/标签/tooltip、单次科目柱状着色、多人趋势 `boundaryGap=false`/`connectNulls=false`/null 保留与 tooltip |
| `apps/web/src/features/analytics/locales.test.ts` | 5 | `analytics` 与 `dashboard` 双语 key 100% parity 与非空扁平值、ICU parse 与参数签名一致、`en-US` 无汉字/裸 key/`$t`/复数后缀 key、count 1/2 smoke format 不抛错、运行时 `analytics`/`dashboard` bundle 注册与插值断言、扫描两域全部非测试 `.ts`/`.tsx` 源码禁止模板字符串 key 且所有字面量 `t('...')`（含 `common:`）在 JSON 中存在 |
| `apps/web/src/features/analytics/components/ExamReport.test.tsx` | 22 | 初始场次预选与报告请求参数、6 指标/三率/科目表字段与 `待录入`/全校得分率颜色/对照徽标、bar 与 radar option（满分刻度）与空数据 Empty 0 图表、组件映射下雷达年级 tooltip 用 `grade_avg_entered`（85%）而非 `grade_avg`（80%）、临界生标签与空文案、名次进退步文案/颜色/只看变化过滤/首场无对照标题、勾选「只看变化」后手动切到 `prev_exam: null` 首场仍显示全部学生行且不显示复选框/空态、单科名次弹窗排序/Badge 颜色/`/150` 后缀/Escape 关闭/空成绩、满分弹窗懒加载回落参考/清空禁用保存/PUT 参数/toast 成功且弹窗不关/还原 DELETE 与回落满分、连续失败 detail 后本地化回退且无 `Network Error` 无双 toast（`role="note"` 区分提示条）、空考试列表不发报告请求、切换考试与切换班级/学期重拉与卸载 dispose、报告 400 detail/网络错误内联、年级均分弹窗加载/清空删除既有记录/仅提交非空 items/成功关弹窗并重拉报告、慢 GET deferred 跨场次序号与关闭失效保护（Cancel 后开 B 场值 88，A 晚到 55 与 A 的 id 不污染输入也不 DELETE A 的 id）、串行保存部分失败停止后续写 + 重拉 GET 同步后重试不再 DELETE 已删 id 11 并成功收尾、重拉 GET 也失败时保留原内联错误并剔除已确认删除 id |
| `apps/web/src/features/analytics/components/StudentAnalysis.test.tsx` | 12 | 初始空态与 0 图表、`defaultSubjectId` 有效预选/无效回落首科目、选学生请求参数/横幅/三概览指标/薄弱科目与重点关注、默认最新考试科目柱状值与切换考试、排名折线配置、趋势多选纯前端过滤（勾选/已选计数/清空 Empty/全选恢复/Escape 关闭且 HTTP 次数不变）、多人趋势 `student_ids` 逗号拼接与 `connectNulls=false`、清空到最后一名不再发请求、切班清空 `compareStudentIds`（不发带旧班 `student_ids` 的 trend 请求、trigger 恢复 placeholder、保留 `compareSubjectId`）、后端 0 学生空态文案、400 detail 内联、HTTP 200 `{error}` 容错、网络错误 `加载个人成绩分析失败`、对比错误内联且不显 `Network Error`、学期变化重拉与卸载 dispose |
| `apps/web/src/features/analytics/ScoreAnalysisPage.test.tsx` | 9 | 路由 `/analysis?...` 下班级/学期/考试类型/日期/科目/tab 初始化、无 query 默认首学期与未选班级 Empty、`exam_type` 选类型最新场、`exam_date` 精确选中、tab 切换与可见 panel 断言、学生列表请求、非法 query 容错、别名 `classId`/`subjectId`/`examDate` 与 snake_case 优先、`tab=student` 初始激活、手动切班/清空班级、`/classes` `/semesters` `/students` 失败内联 detail 或本地化回退且无双 toast 无 `Network Error` |

已执行的验收命令与真实结果：

1. 严格参数 Vitest（防止 `vitest.config.ts` 默认 junit reporter 改写根目录 `junit-frontend.xml`）：
   ```bash
   npx vitest run --reporter=default --no-file-parallelism --poolOptions.threads.maxThreads=1 --poolOptions.threads.minThreads=1 apps/web/src/features/analytics/api.test.ts apps/web/src/features/analytics/logic.test.ts apps/web/src/features/analytics/chartOptions.test.ts apps/web/src/features/analytics/locales.test.ts apps/web/src/features/analytics/components/ExamReport.test.tsx apps/web/src/features/analytics/components/StudentAnalysis.test.tsx apps/web/src/features/analytics/ScoreAnalysisPage.test.tsx apps/web/src/features/dashboard/api.test.ts apps/web/src/features/dashboard/logic.test.ts apps/web/src/features/dashboard/chartOptions.test.ts apps/web/src/features/dashboard/DashboardPage.test.tsx
   ```
   - 初版实现前 RED（原始 Task 10）：退出码 `1`，`Test Files 11 failed (11)`，日志见 `.cache/task10-red.txt`。
   - Review Fix Round 1 TDD RED（仅改测试，未改生产代码）：退出码 `1`，`Test Files 5 failed | 6 passed (11)`，`Tests 12 failed | 96 passed (108)`（12 个失败逐项对应 C1、I1、M1–M4 缺陷），无 `act(...)` 警告、未生成 `junit-frontend.xml`，日志见 `.cache/task10-fix1-red.txt`。
   - Review Fix Round 1 GREEN（最终代码）：退出码 `0`，`Test Files 11 passed (11)`，`Tests 108 passed (108)`（analytics 78 + dashboard 30），无任何 `act(...)` 警告（日志 `act(` 命中 0 次）、无 stderr 输出，未生成 `junit-frontend.xml`，日志见 `.cache/task10-fix1-green.txt`。
2. i18n AST 检查：
   - `node scripts/i18n_check.mjs --scope apps/web/src/features/analytics` → `Checked 10 source files: OK (0 violations)`（退出码 0）。
   - `node scripts/i18n_check.mjs --scope apps/web/src/features/dashboard` → `Checked 6 source files: OK (0 violations)`（退出码 0）。
   - `node scripts/i18n_check.mjs --scope apps/web/src/features/analytics --scope apps/web/src/features/dashboard` → `Checked 16 source files: OK (0 violations)`（退出码 0，日志 `.cache/task10-fix1-i18n.txt`）。
3. TypeScript 检查：`npx tsc -p tsconfig.json --noEmit`，本任务 `analytics` 与 `dashboard` 自有文件 0 错误（并行修复其他切片期间的跨目录瞬时错误与重试记录见 `task-10-report.md` 的 Review Fix Round 1 章节）。
4. 测试环境说明：ECharts 统一通过 `vi.mock('echarts', () => import('/tests/frontend/echarts-mock'))` 替换，并 mock `clientWidth` 为 800，断言读取 `tests/frontend/echarts-mock.ts` 的 `echartsMockInstances` 时跳过已 `dispose` 的实例；页面测试通过 `tests/frontend/setup.tsx` 的 `renderWithProviders` 挂载 MemoryRouter 与真实 i18n 实例。

## 9. 常见修改指南

- 新增或修改界面文案：
  - 同步编辑 `packages/i18n/src/locales/zh-CN/analytics.json` 与 `packages/i18n/src/locales/en-US/analytics.json`（当前各 131 键），保持扁平 key、中英键集合一致、ICU 参数签名一致；字符串内不要使用 ASCII 单引号 `'`（ICU 转义符），不要新增 `{count, plural}` 以保持中英结构一致。
  - 组件中 `t(...)` **必须写字面量字符串 key**（`locales.test.ts` 用正则提取静态校验），不要用模板字符串 `` t(`...`) `` 或变量拼接 key；需要按枚举映射文案时用 `switch` 分支写多个 `t('literalKey')`（参考 `homeworkStatusLabel` 的写法）。如需通用按钮优先复用 `common:save`、`common:cancel`、`common:clear`。
  - 非错误提示若使用 `Alert`，显式传 `role="note"`；错误提示保持默认 `role="alert"`。
- 修改指标卡、表格列或临界生展示：优先改 `components/ExamReport.tsx` 的 `metricCards` 与表格 JSX；指标口径若变更应先确认后端 `app/modules/analytics/router.py` 的 `/exam-report` 字段含义，不要在前端重算三率、折算总分或临界生区间。若增删指标，同步更新 `analytics.json` 的 `metric*` / `col*` key 与 `ExamReport.test.tsx` 断言。
- 修改满分范围、弹窗行为或回落参考：范围校验在 `ExamReport.tsx` 的 `renderFullScoreRow`（`invalid` 条件与 `InputNumber` 的 `min`/`max`/`step`）；回落参考计算在 `logic.ts` 的 `resolveFallbackFullScore`（只算类型默认与科目默认，实例级满分由后端合并）；保存/清除 API 参数在 `api.ts`，注意 FastAPI 的 `PUT`/`DELETE` 参数走 query 而非 body。
- 修改图表样式、颜色或刻度：
  - 只改 `chartOptions.ts` 中对应纯函数（保持 `import type` 纯函数、文案通过 `labels` 参数由组件 `t(...)` 注入，不在 `chartOptions.ts` 内写中文）。
  - 颜色档位统一走 `CHART_COLORS` 与 `getScoreRateColor`（≥90、≥80、≥60、其余），如改分档需同步改 `chartOptions.test.ts` 与 `logic.test.ts` 中相关断言。
  - 空数据分支在组件 JSX 中（`subjects.length > 0` / `segments.length > 0` 等条件渲染 `EChart` 或 `Empty`），不要在 `EChart` 外层用不可见 `display: none` 代替卸载。
- 修改 URL query 参数或默认值：
  - 读取入口在 `ScoreAnalysisPage.tsx` 的挂载初始化 effect（`initialSearchRef` 快照）与 `logic.ts` 的 `isValidIsoDate`/`parsePositiveInt`；若新增规范键，建议保持 snake_case 风格并与 `dashboard` 模块的 `buildQuerySearch` 输出键对齐。
  - 若希望后续手动切换同步回 URL，需额外引入 `useSearchParams` 并处理循环更新；当前设计与旧版一致仅在挂载时读取一次 query，改动前需评估外部跳入场景。
- 新增后端接口调用：只在 `api.ts` 增加封装函数并从 `@web/app/apiClient` 引入 `apiClient`（路径不带 `/api`），在 `api.test.ts` 补充精确参数序列化测试；组件内只调用 `api.ts` 函数并用 `extractErrorDetail` 处理错误，切勿再调 `toast.error`（会双弹）。

## 10. 已知边界

1. 年级均分录入后端权限与删除语义边界（`app/modules/scores/router.py`，本任务未改后端）：
   - `POST /scores/grade-averages` 与 `GET /scores/grade-averages` 在服务端仅要求登录（函数内调用了 `get_accessible_class_ids` 但未对班级逐项拦截），且年级均分按「学期 + 考试类型 + 日期 + 科目」全局共享（不按班级隔离）；`DELETE /scores/grade-averages/{id}` 同样未校验班级权限，记录不存在返回 404。
   - `POST /scores/grade-averages` 对 `avg_score: null` 是**跳过忽略**而非删除，因此本模块通过前端比对既有 `id` 并补调 `DELETE /scores/grade-averages/{id}` 实现清空；保存时先 POST 非空 `items`、再按 id 升序**串行** DELETE 清空项（一旦失败立即停止后续写操作，避免并发多失败弹多个全局 toast）。部分失败时已成功的写操作不会自动回滚，前端会立即重新 `getGradeAverages` 对齐 `gradeAvgExistingIds` 与草稿（重拉失败则保留原内联错误并剔除本次已确认删除的 id），弹窗保持打开并只显示一条内联错误，重试不会重复 DELETE 已删 id（如已被他人删除返回 404 的残余项经重拉后亦不再重复提交）。
   - `exam_date` 缺失（`report.exam.date` 为空）时无法打开年级均分录入弹窗（按钮禁用/不满足打开条件），因为后端 `GradeSubjectAverage` 必须存具体日期。
2. `exam_date` 为空的极端成绩记录：后端 `_exam_key` 在 `exam_date` 为空时回退用 `created_at` 日期构造考试 key，而满分解析 `resolve_full_score` 仍用 `s.exam_date`（None）查场次实例，可能导致实例满分匹配不到而回落类型/科目默认。这属于后端既有口径，本模块原样展示。
3. 雷达图口径与旧版的刻意差异：旧版雷达使用得分率（0–100）且 `indicator.max` 固定 100；按 Task 10 明确要求改为 `indicator.max = 生效满分` 并绘制原始均分（年级线优先录入原始均分，未录入按得分率折算原始分），tooltip 同时给出得分率百分比。阅读者若期望雷达各轴都是百分制，应看 tooltip 得分率而非轴值；tooltip 得分率与多边形取值严格同源（有录入均分按录入均分/生效满分折算，未录入才取库内 `grade_avg`）。
4. 学生不存在与空成绩的区分：`GET /analytics/student/{id}` 对学生 id 不存在返回 HTTP 200 `{ error: "学生不存在" }`，本模块已兼容为错误提示展示；对学生存在但当前学期无成绩则返回 `total_exams: 0` 与空数组，此时横幅与 0 值概览仍展示，三张图显示空态。
5. 学生列表分页上限：`ScoreAnalysisPage` 按 `page_size: 1000` 拉取本班学生，单个班级超过 1000 名学生时超出部分不出现在下拉与多选候选中（受后端 `page_size` 上限 `le=1000` 约束）。
6. 学期选择不允许为空：与旧版一致，`ScoreAnalysisPage` 学期下拉无「全部」选项，默认取 `semesters[0].name`；若库中无任何学期则 `semester` 为空并显示「请先选择班级和学期」。URL query 中的未知学期名会被忽略并回落首学期（不像旧版无校验地接受部分值，更安全）。
7. URL query 仅初始化读取一次：挂载后手动切换班级、学期或标签页不会回写 URL，也不监听浏览器前进/后退导致的 `location.search` 变化；如需响应同页面二次带参跳入（如已在 `/analysis` 又点击链接到 `/analysis?...`），当前组件因路由复用不会重新初始化，需离开路由后重新进入或手动切换下拉。
8. `Tabs` 面板保持挂载的副作用：两个标签页组件在激活过一次后持续挂载（初始在 `dictReady` 后即同时挂载在各自 panel 中），因此 `StudentAnalysis` 挂载即会请求 `/subjects` 科目底表，但不会在未选学生或未选齐对比条件时请求学生分析/多人趋势接口。
9. 满分设置弹窗「还原默认」对未设置过实例满分的科目也可点击：后端 DELETE 幂等处理（无实例行时直接返回回落后的 `full_score`），因此前端不再按旧版恒为 false 的 `instance` 标记禁用该按钮；点击后会触发一次 DELETE 与一次报告重拉。
10. 全校得分率 `grade_avg` 与录入年级均分 `grade_avg_entered` 是两个不同口径字段：`grade_avg` 是后端按全校成绩实时计算的**得分率（0–100）**，`grade_avg_entered` 是人工录入的**原始分**。表格「全校得分率」列用前者，「年级均分(录入)」列用后者；雷达图年级线优先用录入原始分，未录入才用 `grade_avg` 折算，且 tooltip 得分率与多边形取值同源（优先按 `grade_avg_entered / fullScore` 折算，缺失才用 `grade_avg`），避免单位混用与数值自相矛盾。
11. 【已裁决 deferred】学生单次考试科目柱状图满分取后端 `subject_analysis.full_score`：后端 `/analytics/student/{id}` 的 `subject_analysis[].full_score` 是该科目**最近一场**考试的生效满分（`app/modules/analytics/router.py` 明确注释），而 `exam_details[]` 只下发 `subject_scores` 原始分、未下发每场每科满分。因此 `buildStudentSubjectBarItems` 从 `subject_analysis` 按科目名取满分（缺失回落 100），柱高画原始分，但得分率颜色与 tooltip 按最近一场满分折算；若查看较早一场满分不同的考试，颜色/tooltip 比例可能与该场真实满分不同（与旧版口径一致，精确到每场需后端在 `exam_details` 补充满分字段）。
12. 【已裁决 deferred】`pickInitialExam` 在手工构造 `exam_date` 与 `exam_type` 不一致 URL 时日期优先：`apps/web/src/features/analytics/logic.ts` 的 `pickInitialExam` 只要 `defaultExamDate` 合法就仅按日期逆序匹配场次、不校验 `exam_type` 是否一致（日期无命中才按 `exam_type` 找最新一场，再回落列表末位）。正常链路不会构造矛盾 URL：Dashboard 跳入的 `exam_type`/`exam_date` 取自同一末场，`/scores` 仅在用户设置 `examDate` 筛选时额外携带与筛选一致的 `exam_date`；仅用户手工拼接指向不同场次的参数时触发，按日期命中属既定契约。
13. 【已裁决 deferred】`MultiSelectDropdown` 键盘与 ARIA 边界：trigger 为原生 `<button>`（带 `aria-expanded`、`aria-haspopup`）、选项为原生 `<input type="checkbox">`，支持 **Tab 遍历聚焦、Space 勾选、Escape 关闭并把焦点交还 trigger**（另支持外部点击 mousedown 关闭与全选/清空按钮）；未提供方向键上下移动选项、Home/End 快捷键、`aria-controls` 关联及更细的角色语义对齐（弹层用 `role="group"`）。后续若共享包 `@teacher-desk/ui` 提供标准多选组件，优先收敛到共享实现。
14. 【已裁决 deferred】雷达无数据轴以 `0` 占位并在 tooltip 显示无成绩：某科 `grade_avg_entered` 与 `grade_avg` 同时缺失时，年级 series 该轴 `value` 占位 `0`（多边形顶点向圆心收缩），tooltip 该行显示 `it.name: 无成绩`（`noScoreText`）而非分数/得分率；`0` 占位是避免断线/空洞的既定视觉取舍。
15. 【已裁决 deferred】年级均分为全校共享数据且后端未按角色限制编辑：`GradeSubjectAverage` 无 `class_id` 列（按「学期 + 考试类型 + 日期 + 科目」全局共享），后端 `GET`/`POST`/`DELETE /scores/grade-averages`（`app/modules/scores/router.py`）仅要求登录、未限制 admin 也未做班级隔离（`POST` 中计算的 `class_ids` 未参与校验）。前端「录入年级均分」按钮对所有角色常显（与旧版及 brief 一致），权限收敛属于后端权限模型议题而非前端自行隐藏按钮；「本场满分」`ExamFullScore` 则按班级隔离且有 `class_id in class_ids` 校验，两者权限模型不同。
