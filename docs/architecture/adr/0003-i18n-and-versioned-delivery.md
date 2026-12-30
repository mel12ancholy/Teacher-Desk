# ADR 0003：采用 i18next + ICU 扁平 key、AST 文案门禁、`en-XA` 伪本地化与 SemVer 版本化交付

- **状态（Status）**：Accepted（已接受）
- **日期（Date）**：2026-12-29
- **决策范围**：前端国际化技术选型与 key/命名空间契约、自动化文案提取与质量门禁策略、伪本地化 QA、2.0.0 语义化版本定位、CHANGELOG 格式与链接块约束、版本与 tag 一致性校验、GitHub Actions 最小权限与幂等发布、禁止自动化 git 写操作的原则。

## 1. 上下文（Context）

### 1.1 国际化方面的背景

重构前的 Vue 教师端与家长端**完全没有国际化体系**：22 个页面 + 14 个业务组件 + 5 个家长视图里的中文全部硬编码在模板文本、属性（`placeholder`、`label`、`title`）、`ElMessage`/`ElMessageBox` 调用、校验提示和 ECharts option 中；日期/数字格式直接手拼字符串，部分地方还有 `t` 类似的自定义标签或字符串 `+` 拼接句子。由此带来：

- 想做英文界面或英文伪本地化测试无从下手——纯文本搜中文会误伤注释、Excel 导入中文表头匹配协议、测试断言与 i18n 字典本身，且无法知道某段中文是不是用户可见文案；
- 若简单引入 i18n 库而放任字符串拼接（如 `` t('共') + count + t('条') ``），英语语序无法正确表达，复数形式也无从处理；
- 多代理并行迁移 20 个业务域时，如果全项目共用一个巨大的 `zh-CN.json` / `en-US.json` 字典文件，所有子代理都会修改同一个文件，造成大面积 git 合并冲突、互相覆盖译文，甚至破坏正在进行中的并行任务；
- 伪本地化（把英文变成带重音符号并加边界的假翻译）如果直接用粗暴正则替换字母，很容易把 ICU 消息里的 `{count}` 参数名、`plural` 分支关键字（`one`/`other`/`=0`）或 HTML 标签名改坏，导致运行时渲染报错或参数丢失。

### 1.2 版本与交付方面的背景

2.0 是一次跨技术栈的大重构（见 [ADR 0001](0001-domain-monorepo-react-tailwind.md) 与 [ADR 0002](0002-software-package-acceptance.md)）：

- 项目从「无版本元数据的源码目录」变成有正式 Python wheel（`pyproject.toml` 版本）、Python 包内版本常量（`app/__init__.py` 的 `__version__`）、以及 6 个 `package.json`（根目录、`apps/web`、`apps/parent`、`packages/ui`、`packages/shared`、`packages/i18n`）外加 `package-lock.json` 的多清单 Monorepo。这么多版本号分散在不同文件里，手工升级必然漏改其中一两个，导致装出来的 wheel 是 2.0.0 而内嵌前端 `package.json` 写的是别的版本，或 `FastAPI(version=...)` 与 wheel 版本不一致。
- 旧仓库没有标准化的 `CHANGELOG.md`，用户升级无法快速判断「这一版有没有破坏我的部署方式、有没有数据库迁移、安全默认值有没有变」。
- 发布流程要接入 GitHub Actions CI/CD（见 `.github/workflows/`），如果直接沿用网上常见的「workflow 默认全权 `permissions` + 配置 PyPI/npm 发布 token（`secrets.*`）+ 流水线自动 commit 改版本号并打 tag push」模板，会带来分支保护绕过、机器人提交循环触发 CI、多代理工作区 git index 争抢和凭证泄露风险。本项目的测试明确约束 CI/Release 不得引用 `secrets.` 且最小权限运行。

## 2. 决策（Decision）

### 2.1 i18n 技术选型：i18next 27 + `i18next-icu`（`intl-messageformat`）+ `react-i18next`

1. **核心库组合**（集中在共享包 `@teacher-desk/i18n` 的 `package.json` 声明，`packages/i18n` 为唯一维护者）：
   - `i18next` `^27` 负责核心语言状态机、namespace 路由与 fallback 链；
   - `i18next-icu` `^2.7` + `intl-messageformat` `^11` 提供标准 **ICU MessageFormat** 解析与插值（变量 `{name}`、复数 `{count, plural, ...}`、选择 `{gender, select, ...}`、`#` 数字占位），让不同语言的语序与复数规则由译文模板自己决定，代码只传数据对象；
   - `react-i18next` `^18`（peer `react: ^19`）提供 `useTranslation`、`I18nextProvider` 等 React 绑定。
2. **ICU 错误安全兜底**：实例化 `ICU` 插件时传入 `parseErrorHandler`：开发模式（`import.meta.env.DEV`）用 `console.error` 输出出错 key 与原因，返回 `res` 原文回退值，避免单条坏格式文案把整棵 React 组件树搞崩（同时保持 `react: { useSuspense: false }`，内联资源同步就绪不挂起渲染）。
3. **HTML 转义交给 React**：i18next 配置 `interpolation: { escapeValue: false }`，因为 React JSX 默认对文本插值做 HTML 转义，防止双重转义导致 `&amp;` 等乱码；配置 `returnEmptyString: false` 避免空串译文造成空白 UI 元素。

### 2.2 扁平 key、`keySeparator: false` 与 namespace 文件自治

1. **扁平 key + `keySeparator: false`**：所有语言 JSON 文件都是单层扁平对象（`{ "keyName": "译文" }`），不嵌套。这样 key 名里即便含 `.` 也只被视为普通字符，不受层级路径解析歧义影响；key 统一用 camelCase 命名（如 `batchDeleteConfirmTitle`）。
2. **namespace 分隔符 `nsSeparator: ':'` 与默认 namespace `defaultNS: 'common'`**：
   - 完整键格式固定为 `'namespace:key'`（如 `'scores:scoreFormTitle'`），例如 `navigation.ts` 的 `titleKey` 存 `'layout:menuDashboard'`，UI 统一用 `t(item.titleKey)` 解析；
   - `useTranslation('scores')` 后用短 key `'scoreFormTitle'`；无参 `useTranslation()` 默认落到 `common`；
   - 因此 **key 内部不得再包含冒号 `:`**，避免被当成 namespace 分隔符切错。
3. **23 个 namespace 按文件拆分 + `import.meta.glob` 自动聚合**（具体机制与 namespace 全表见 [国际化架构](../i18n.md)）：
   - 20 个业务域 namespace（与后端域命名高度对齐，含 `page_access` 下划线形式）+ 3 个壳/通用 namespace（`common`、`layout`、`parent_shell`）；
   - 所有 locale JSON 统一放在 `packages/i18n/src/locales/<locale>/<ns>.json`（`zh-CN` 与 `en-US` 目录各 23 个 JSON），**不分散到各 feature 目录下**——理由是可以用一条 `import.meta.glob('./locales/*/*.json', { eager: true, import: 'default' })` 在 `packages/i18n/src/i18n.ts` 中一次静态内联全部资源，无需任何动态 `fetch`、无需后端翻译接口、离线内网首屏零额外请求；
   - **消除并行冲突的机制设计**：把 20 个业务域拆成 23 个独立 JSON 文件，子代理 A 改成绩页只编辑 `scores.json`、子代理 B 改考勤只编辑 `attendance.json`，物理上不写同一个文件；壳文案集中在 `common.json`/`layout.json`/`parent_shell.json`，约定只有改壳才碰它们；新增 namespace 只需放新文件，由 glob 自动收编，**不用修改 `i18n.ts` 的注册代码**（`i18n.ts` 本身在并行开发中几乎不被触碰）。

### 2.3 语言集合契约、检测优先级与伪本地化开关

1. **正式语言 vs 运行时语言类型分离**：
   - `SUPPORTED_LOCALES = ['zh-CN', 'en-US'] as const` 只列正式对外支持的中英两种语言；
   - `AppLocale = 'zh-CN' | 'en-US' | 'en-XA'` 类型包含伪本地化语言，内部 `supportedLngs` 包含三者；
   - 持久化键 `LOCALE_STORAGE_KEY = 'app_locale'`，登出/家长码清除会话时均保留该键。
2. **语言检测优先级（`detectInitialLocale`）**：URL `?lang=`（严格白名单归一：`zh`/`zh-cn` → `zh-CN`，`en`/`en-us` → `en-US`，`en-xa` → `en-XA`）> localStorage `app_locale`（严格白名单优先，再宽松前缀 `zh*`→`zh-CN`、`en*`→`en-US`）> 浏览器 `navigator.language`（同样宽松前缀归一）> 默认 `'zh-CN'`。
   - URL 显式语言在初始化时会通过 `persistUrlLocaleIfPresent()` 写回 localStorage（前提是未显式传参覆盖），使用户分享 `?lang=en` 链接后对方后续访问保持语言一致；用户手动切换走 `changeAppLocale` 总是写 localStorage 并同步 `<html lang>`（`en-US` 映射为 `'en'`）。localStorage 写入包 try/catch 忽略隐私模式异常，保证内存切换仍成功。
3. **非对称回退 `fallbackLng: { 'en-XA': ['en-US'], default: ['zh-CN'] }`**：`en-XA` 来自 `en-US` 转换，缺词只回退 `en-US` 不跳中文；正式语言缺词回退 `zh-CN`。
4. **`en-XA` 伪本地化仅在显式启用环境注入资源**：
   - `isPseudoLocaleEnabled()` 为真（`import.meta.env.DEV`、`MODE === 'test'` 或 `VITE_ENABLE_PSEUDO_LOCALE` 严格等于 `true`/`'true'`）时 `buildIcuResources()` 才包含 `en-XA`；正式生产构建默认不含 `en-XA` 运行资源（生产用户即便手敲 `?lang=en-XA` 也只会回退到 `en-US` 英文显示，`Layout` 下拉在非伪启用时若当前是 `en-XA` 显示为 `en-US` 项）。
   - 生成工具 `scripts/build_pseudolocale.mjs`（`npm run i18n:pseudo`）**用 ICU AST 解析 `en-US` 值，只转换 `TYPE.literal` 文本节点**：去首尾空白后对含 ASCII 字母的核心加 `⟦...⟧` 边界并把字母映射为带重音字符；不动 `{参数名}`、不动 `plural`/`select` 的分支键、不动 `#` 与标签名；生成到 `locales/en-XA/<ns>.json` 并清理多余陈旧 `.json`。生成的文件提交入库供测试/离线构建使用，不手工编辑。

### 2.4 AST 源码门禁与 `en-US` 资源质量门禁（而非依赖开发者自觉）

我们决定写两个基于 **TypeScript Compiler API AST** 的 Node `.mjs` 脚本（不依赖 ESLint 大型插件生态，启动快、规则精确可控、Windows/Linux 行为一致），并通过 `package.json` 脚本与 CI 强制执行：

1. **`scripts/i18n_check.mjs`（`npm run i18n:check`，只读检查）**：
   - **四类源码规则**：`jsx-chinese`（JSX 文本与 JSX 表达式中的汉字字面量/模板串）、`attr-chinese`（17 个可见属性 `USER_VISIBLE_ATTRS` 及属性内对象 `label/title/text` 的汉字值）、`feedback-chinese`（`toast.*`/`toast(...)`/`confirmDialog`/`alertDialog`/`promptDialog` 参数及选项对象的汉字消息/标题字段）、`t-concat`（`t(...)` 参与 `+` 拼接，去重内层嵌套 `+` 防重复误报）。要求动态文本一律走 ICU 参数插值。
   - **明确的白名单豁免（把「协议性中文」与「UI 文案中文」分开）**：测试文件（`.test.`/`.spec.` 或 `isTest`）、`node_modules`/`dist`/`.cache`、`scripts/`、`docs/`、`locales/*.json`、`packages/i18n/` 内部文件，以及 **`excelSchema.ts`**。豁免 `excelSchema.ts` 是关键决策：导入模板必须匹配教师现有的中文 Excel 表头（这是外部文件格式契约，不是界面文案），如果把表头 key 改成英文或要求翻译，老教师手里的中文成绩模板就导不进来了。
   - **`en-US` 语言包质量门禁**（`checkEnglishResources`）：值含汉字报 `en-us-chinese`；或 `value === key && value.length > 2` 且不在精确白名单 `['ID', 'OK', 'Excel', 'Logo', 'GitHub', 'Gitee', 'Bing', 'cpolar']` 内时报 `en-us-key-placeholder`（拦截把 key 名或自动提取占位值原样当英文译文的偷懒做法）。非字符串值跳过此检查（扁平契约由规范约束）。
   - **`--scope` 的范围隔离语义**：不传 `--scope` 时默认扫 `apps/web/src`、`apps/parent/src`、`packages/ui/src`、`packages/shared/src` 并执行 `en-US` locale 检查；**一旦传了 `--scope`（含 `--scope=...`）就只查指定目录源码、跳过 `en-US` 检查**。这让并行子代理在局部开发自查时不被其他代理正在写的 `en-US` 半成品卡住；而 CI、Release 与提交前验收统一跑**不带 `--scope`** 的 `npm run i18n:check` 做全量把关。
2. **`scripts/i18n_extract.mjs`（`npm run i18n:extract`，辅助脚手架）**：
   - 用 AST 解析真实 `t(...)` 调用并追踪 `useTranslation('ns')` 的词法绑定（支持解构别名 `t: alias`、跳过被局部变量 shadow 的 `t`、支持 `i18n.t`/`xxxI18n.t`、无参默认 `common`），只提取字符串字面量 key；跳过动态表达式、拼接模板与 `defaultValue`；
   - **非破坏合并（`planExtraction`）**：已存在的 key 一律不覆盖（保护人工译文），只对缺失 key 生成新增项；
   - **显式承认自动占位只是半成品**：新增 key 在 `zh-CN` 填的是 key 原字符串、`en-US` 填 `humanizeKey(key)`（取最后 `.` 段 → 拆 camelCase/snake_case → 去非 ASCII → 首字母大写，空则 `'Label'`）。我们刻意不让 extract 调机器翻译 API（避免不可控外部服务、网络依赖与术语乱译），并在规范中强制「extract 后必须人工补写自然中文和地道英文再跑 check」，工具链的 `en-us-key-placeholder` 门禁则兜底拦截那些连人工补写都省略、直接留原 key 提交的漏网之鱼。支持 `--dry-run`（只预览不写盘）与 `--scope`、`--locales-dir` 参数。

### 2.5 版本号策略：遵循 SemVer 2.0.0，当前版本定为 `2.0.0`（MAJOR 升级）

1. **遵循 Semantic Versioning 2.0.0**：版本格式 `MAJOR.MINOR.PATCH`（可带预发布标识如 `-rc.1`），`sync_or_check_version.py` 的 `SEMVER_RE` 为 `^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$` 并对预发布标识做数值/字符串分段排序比较（避免 int 与 str 直接比较抛 TypeError）。
2. **为什么本次是 `2.0.0`（MAJOR 主版本号 +1）而不是 `1.x` 的 MINOR/PATCH**：
   - SemVer 的 MAJOR 定义是「当你做了不兼容的变更时递增」，这里的「兼容性」面向整个产品的使用者与部署/集成契约，**不只是 HTTP 接口参数**。
   - 虽然我们刻意保证了 **HTTP API（139 个 `(method, path)` 对）与数据库表结构（26 张表）向后兼容、旧库数据无损迁移**，对纯 API 调用方是友好的；但对**部署者、运维者和二次开发者**而言，旧版本的运行与交付契约被实质打破：
     1. **交付与启动契约改变**：旧版靠源码目录手工装依赖跑三个服务，新版改为安装 Python wheel 并使用 `teacher-desk` console script（单端口 8001 同时托管双 SPA，或独立 tgz `serve.mjs`）；运维脚本、进程守护配置、端口转发规则必须按新契约重写；
     2. **目录与开发契约改变**：旧 `frontend/`、`parent-portal/`、`app/routers/` 目录与旧 `app/` 根下的 `models.py`、`schemas.py` 扁平文件等全部移除或改包（旧 Python import 路径如 `app.auth`、`app.scoring`、`app.routers.*` 不再存在——依赖旧内部模块路径的二次开发脚本/自定义插件会 ImportError）；
     3. **配置与安全默认值收紧**：`.env` 查找优先级规则化（`TEACHER_DESK_ENV_FILE` > `TEACHER_DESK_DATA_DIR/.env` > `cwd/.env`），弱/默认 `SECRET_KEY` 从「能跑但不安全」改为**直接拒绝启动**（沿用旧模板密钥的环境升级后必须更换密钥才能启动——这是有意的安全破坏性行为变更，必须在 MAJOR 中显式告知）；
     4. **前端栈替换**：Vue 组件/主题定制不再适用于 React/Tailwind 新界面。
   - 在 `CHANGELOG.md` 中如实把这些破坏性部署/开发变更写进 `Changed` / `Removed` / `Security` 分类，同时注明 API 与数据库兼容性承诺及 Alembic 自动升级路径，让运维者一眼明白升级影响与回退注意事项。
3. **版本号单一事实源与自动同步检查**：版本号必须同时一致地存在于以下全部位置，由 `scripts/sync_or_check_version.py`（stdlib，兼容 Python 3.10 无 `tomllib` 时的 `tomli` 回退）统一读取核对：
   - `pyproject.toml` 的 `project.version`；
   - `app/__init__.py` 的 `__version__`（`FastAPI(version=__version__)` 直接用它，因此 OpenAPI 版本也随之自动一致）；
   - 根 `package.json` 的 `version`；
   - `apps/` 与 `packages/` 下全部子包的 `package.json` `version`（共 5 个：web、parent、ui、shared、i18n）；
   - `package-lock.json` 顶层 `version` 及 `packages[""].version`。
   本仓库脚本只使用其 **`--check` 只读校验模式**（脚本 docstring 明确承诺 "Never mutates files or runs git write commands"）：版本升级动作由开发者在本地编辑各 manifest 并跑 `npm install --package-lock-only` 等更新 lockfile 后，用 `--check` 验证全部一致；CI 与 Release 也只跑 `--check`，绝不让机器人在流水线里自动改版本文件再提交。

### 2.6 CHANGELOG 规范：Keep a Changelog 格式与严格的链接块末尾约束

`CHANGELOG.md` 遵循 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) 与 SemVer 声明，并由 `sync_or_check_version.py` 的 `check_changelog`（及 `tests/test_docs_and_versions.py` 的 9 种变异测试）强制约束以下结构细节：

1. **段落顺序固定**：
   - 顶部标题 `# Changelog` 与格式/版本规范说明；
   - 紧跟 `## [Unreleased]` 段——**当准备发布某个版本（如打 tag `v2.0.0`）时，`Unreleased` 段内容必须为空**（待发布的变更已经归入下方正式版本段，不允许一边标 2.0.0 已发布、一边 `Unreleased` 里还堆着一堆 bullet 不知道属于哪个版本；日常开发新变更可写入 Unreleased，但正式打 tag 发布前必须归入新版本段并清空 Unreleased）；
   - 随后是按**版本从新到旧严格降序**排列的正式版本段（不能升序），每个正式版本标题格式严格为 `## [X.Y.Z] - YYYY-MM-DD`（必须带 ISO 发布日期，`HEADING_RE` 解析后校验日期非空且格式合法）；
2. **当前发布版本段的类别要求**：`check_changelog` 要求当前版本（被校验的那个版本，如 `2.0.0`）段落中必须包含规定类别集合 `("Added", "Changed", "Removed", "Security")` 的 `### ` 小节且**至少有一条 bullet 项**（用 `- ` 列表项）——2.0 是大型重构，`Added`（新增 React Monorepo、i18n、打包验收等）、`Changed`（技术栈与目录变更）、`Removed`（移除旧 Vue 前端/旧扁平后端模块）、`Security`（弱密钥守卫、公开注册收权、限流与随机重置密码等）四类恰好都有实质内容；后续小版本若某一类别确实无内容，注意按当前校验器规则确认是否允许——写文档/写 CHANGELOG 前应先以 `check_changelog` 实测为准（当前 `REQUIRED_NONEMPTY_CATEGORIES` 包含这 4 个类别名，测试中的合法 fixture 也包含全部 4 类 bullet），因此发版时确保当前版本段在这四个类别下均有 bullet（若无某类变更可写明该类的兼容性保持/无破坏性移除说明项，或直接以脚本检查通过为准调整文案）。其他 Keep a Changelog 类别（`Deprecated`、`Fixed`）允许按需添加。
3. **链接引用块必须在文件最末尾、且所有版本段落都在链接块之前**：
   - 链接定义（形如 `[Unreleased]: https://github.com/<owner>/<repo>/compare/v2.0.0...HEAD` 与 `[2.0.0]: https://github.com/<owner>/<repo>/releases/tag/v2.0.0` 的 Markdown reference 定义行，行首匹配 `LINK_REF_RE = ^\[([^\]]+)\]:\s+\S+`）集中放在文件末尾；
   - 链接块中**必须存在 `[Unreleased]` 引用链接与当前版本（如 `[2.0.0]`）引用链接**（缺失即报错）；
   - 链接块出现之后再出现任何版本标题（如把旧 `## [1.0.0]` 追加到了链接块下面）或追加任何非链接的普通正文段落/空行后的说明文字，都会被判为非法（测试专门覆盖了「旧版本段放在链接块之后」和「链接块后有尾随正文段落」两种失败用例）。这样设计的理由是保证任何脚本/读者在文件末尾看到的链接引用区是封闭完整的块，且所有人类可读的 changelog 正文都在上面连续排列。
   - 示例骨架（仅示意结构，URL 以项目实际远端仓库地址为准）：

     ```markdown
     # Changelog

     All notable changes to Teacher Desk are documented in this file.

     The format is based on Keep a Changelog, and this project adheres to Semantic Versioning.

     ## [Unreleased]

     ## [2.0.0] - 2026-12-29

     ### Added

     - ...（真实变更条目）

     ### Changed

     - ...

     ### Removed

     - ...

     ### Security

     - ...

     [Unreleased]: https://github.com/OWNER/REPO/compare/v2.0.0...HEAD
     [2.0.0]: https://github.com/OWNER/REPO/releases/tag/v2.0.0
     ```

   注意上面代码块里的 URL 只是示意，真实文件 `CHANGELOG.md` 内已按项目实际链接写好并通过了 `check_changelog` 校验。

### 2.7 Tag 命名与版本一致性

- **Tag 格式固定为 `v<version>`**：例如 `v2.0.0`（预发布如 `v2.1.0-rc.1`）。`v` 前缀是 Release 工作流触发器 `on.push.tags: ['v*']` 的前提；不带 `v` 的 tag（如 `2.0.0`）不会触发 tag push 发布流程（手动 dispatch 也会被 `RELEASE_TAG` 正则拒绝）。
- **Release 工作流的 tag 校验**：`release.yml` 的 `build` job 先校验 `RELEASE_TAG` 匹配 Bash 正则 `^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$`，再执行 `python scripts/sync_or_check_version.py --check --tag "$RELEASE_TAG"`——`--tag` 会剥掉前缀 `v` 后要求 tag 版本与上述全部 manifest 版本完全一致，同时校验 `CHANGELOG.md` 存在对应 `[X.Y.Z]` 发布段并通过 `check_changelog`。手动 `workflow_dispatch` 触发时必须填 `tag`（`required: true`），`build` job 的 checkout `ref` 使用 `inputs.tag`（push 时用 `github.ref`），保证「你输入哪个 tag，就检出哪个 tag 的代码来构建，而不是拿 main 最新代码冒充旧 tag」。

### 2.8 GitHub Actions 最小权限与幂等发布设计

1. **默认 `contents: read`，写权限最小化到唯一 job**：
   - `ci.yml` 顶层声明 `permissions: { contents: read }`，`backend`、`frontend`、`package` 三个 job 全部只读——它们只跑测试、构建与验收、用 `actions/upload-artifact@v4` 上传产物，没有任何理由写仓库内容或发 Release；
   - `release.yml` 顶层同样声明 `permissions: { contents: read }`，`build`（Linux）与 `portable`（Windows，`needs: build`）job 均显式声明 `permissions: { contents: read }`（测试、构建、跑黑盒验收、上传 artifact 全在只读权限下完成）；
   - **只有 `publish` job**（且 `needs: [build, portable]`）声明 `permissions: { contents: write }`。`test_workflows.py` 用断言锁定：`write_blocks` 遍历所有 job 后必须恰好等于 `["publish"]`——防止有人图省事把顶层权限直接改成 `contents: write` 让 build/test 步骤也拿到写权限。
2. **只使用临时 `GITHUB_TOKEN`，禁止依赖外部发布 secrets（`secrets.*`）**：
   - CI 与 Release 全流程都**不引用 `secrets.`**（由测试断言）：发布目标只有 GitHub Releases（不是 PyPI、不是 npm registry），所以不需要 `PYPI_API_TOKEN` / `NPM_TOKEN` 这类长期有效的第三方凭证；`publish` job 调 `gh` CLI 时通过步骤级 `env` 显式传 `GH_TOKEN: ${{ github.token }}`（job 结束即失效的临时令牌，且权限受 job `permissions` 限制）。
   - `test_workflows.py` 还断言所有含 `gh release` 的 `publish` 步骤必须在 `env` 中包含 `GH_TOKEN`，防止漏配环境变量导致 `gh` 在非交互 CI 环境报认证失败。
3. **幂等发布（可安全重跑）与白名单公开附件收敛**（2.0.1 起调整：普通用户更需要开箱即用的绿色 zip，而非 wheel/tgz 开发产物）：`portable` job 在 `windows-latest`（Python 3.11）构建内置运行时的绿色 zip 并通过 `verify_portable.py` 6 步黑盒验收，产出交接 artifact `release-portable`；`publish` job 下载 `release-assets` 到 `internal-assets`、下载 `release-portable` 到 `upload`，只把 `internal-assets/acceptance-report.json` 与便携 zip 放入 `upload/`，重新生成覆盖这 2 项的公共 `SHA256SUMS.txt` 并运行 `sha256sum -c`（2 项 OK），再执行幂等发布逻辑：
   - 若 `gh release view "$TAG"` 判断远端已存在该 tag 对应的 Release → 不重复 `create`，保留原标题与说明（保护人工编辑）；
   - 若不存在 → `gh release create "$TAG" --title "Teacher Desk $TAG" --notes-file "$NOTES_FILE"` 创建并写入面向普通用户的中文使用说明（替代原来的 `--generate-notes`）；
   - 先列出远端资产并用 `gh release delete-asset` 清理不在白名单中的旧附件，再统一 `gh release upload "$TAG" ./* --clobber` 上传 3 个公开文件：Windows 绿色免安装 zip、公共 `SHA256SUMS.txt`、`acceptance-report.json`（`.whl`、`.tgz`、内部验收 zip、`manifest.json` 仅保留在内部构建与交接 artifact 中，不再公开）。
   - 由此，如果 `publish` job 在上传了一半资产时因网络抖动失败，直接在 GitHub 上 **Re-run failed jobs** 即可安全补齐收敛，不会出现「Release 已存在导致第二次 create 失败」或「非白名单旧附件残留」。若仓库启用 Immutable Releases，覆盖/删附件会被拒绝，应发布新的 PATCH 版本 tag。
4. **CI 上传步骤必须有显式 `if` 条件**：测试强制所有 `actions/upload-artifact` 步骤声明 `if`（测试报告类用 `always()` 保证失败也上传，正式产物类用 `success()`），避免 CI 红灯时连 junit、覆盖率与 `acceptance-failure-logs/` 都拿不到，开发者只能对着一行退出码干瞪眼。

### 2.9 为什么自动化流程（构建脚本、CI、Release、子代理）绝不执行 `git commit` / `git tag` / `git push`

本决策同时适用于本地工具脚本、CI 流水线和参与重构的子代理：

- **工具脚本自身声明不写 git**：`sync_or_check_version.py` docstring 明确「Only standard library is used. Never mutates files or runs git write commands」；`build_release.py` docstring 明确「Never runs any git write command」——它唯一调用的 git 命令是只读的 `git rev-parse HEAD`（用来在 `manifest.json` 里记录源码 commit SHA，失败回退 `"unknown"`），且捕获所有异常不影响非 git 环境构建。
- **版本升级与 CHANGELOG 编辑走人工评审 PR**：人在分支上改版本号与 CHANGELOG，跑 `sync_or_check_version.py --check` 自检，提交 PR 通过 CI 评审合并；发布者在合并后的目标 commit 上**人工执行 `git tag v2.0.0` 与 `git push origin v2.0.0`**（或在确认远端已有目标 tag 后用 `workflow_dispatch` 输入该 tag 触发）。
- **坚持这一纪律的五个理由**：
  1. **避免 CI 自触发死循环与分支保护失效**：如果 CI 在 `push` 到 `main` 时自动 commit「bump version」或改 CHANGELOG 再 push 回 `main`，每次 push 又触发新一轮 workflow，处理不当会形成无限提交循环（虽然可用 `[skip ci]` 缓解，但本质是坏味道）；同时机器人直接 push 到 `main` 绕过了分支保护的人工 review 规则。
  2. **多代理/多人共享工作区的 git 安全**：本项目采用多子代理并行改代码的 SDD 模式，任何子代理或自动化脚本执行 `git add`/`git mv`/`git commit` 都会争抢 `.git/index.lock` 或把其他代理尚未完成、未通过测试的改动一起卷进提交，造成难以拆解的污染。自动化只操作普通文件，git 状态收口由唯一的负责人显式完成。
  3. **供应链安全与最小爆炸半径**：在 CI 构建环境里跑 `build_release.py` 会执行构建工具和代码，若构建脚本/依赖被篡改，而 workflow 又持有能 `git push` 写仓库的长期 PAT 或自动 commit 权限，攻击就能自我复制进主干分支（经典的 CI 供应链蠕虫路径）。我们的 `build` 与 `portable` job 只有 `contents: read`，即使构建脚本完全被攻破也**无法往仓库里推任何 commit 或 tag**，只能污染当次未发布成功的构建产物——而构建 job 与 `publish` 之间通过交接 artifact 传递、publish 只取白名单文件且上传前还有公共清单哈希自验，把风险压缩到最小范围。
  4. **构建可复现性与清晰的 commit 溯源**：发布产物应当来自**仓库中已存在、已评审、不可变的一个 commit**，`manifest.json` 里的 `git_sha` 就是这个真实 commit。如果 CI 在构建前还自动 commit 一次改文件，那么产物的 `git_sha` 指向的将是用户克隆 tag 时**不存在于源码里的另一个提交**（tag 指 A 提交，包内代码却是 A + 机器人提交 B 的内容），导致「按 tag checkout 源码永远构建不出字节级相同的产物」。不改文件只构建才能保证 tag 源码与发布包内容严格对应。
  5. **幂等与权责清晰**：tag 一旦由人推送就代表「对这个 commit 的发布意图已确认」，之后的 CI/Release 只是这个意图的执行者；失败了用 `gh release upload --clobber` 幂等重试，而不是让机器人反复生成新 commit 和新 tag 号掩盖失败原因。

## 3. 备选方案（Alternatives Considered）

### 方案 A：i18next 默认配置（`keySeparator: '.'` 嵌套 JSON）+ 按 feature 目录各自存放 locales

- **优点**：嵌套 JSON  visually 分组直观，符合 i18next 官方文档默认示例；locale 跟组件放一起看似内聚。
- **不选原因**：
  - 默认 `.` 分隔下，中文译文里带英文缩写点号或 key 分段深都会增加解析歧义；嵌套对象合并（深合并 `deepmerge`）逻辑复杂，容易把子代理浅拷贝的部分对象覆盖掉别人的子键。扁平 key 合并只是简单的键值字典 union，非破坏合并逻辑十行就能写明白且无深合并陷阱。
  - locale 分散在各 feature 目录下时，共享包 `packages/i18n` 要收集各 app 的分散文件（跨包反向依赖 `apps/` 路径，破坏 `packages` 不依赖 `apps` 的方向）；集中放 `packages/i18n/src/locales/<locale>/<ns>.json` 后按 namespace 拆文件，既保住了「20+ 个独立小文件并行不冲突」，又只用一条 `import.meta.glob` 在同一包内聚合，架构方向干净。

### 方案 B：使用 `react-intl`（FormatJS 官方 React 绑定）替代 i18next + `i18next-icu`

- **优点**：FormatJS 原生就是做 ICU MessageFormat 出身，`<FormattedMessage>` / `intl.formatMessage` 类型与 ICU 支持都很成熟。
- **不选原因**：项目需要的「namespace 懒/静态分组、URL `?lang` 与 localStorage 多优先级检测回退、`t('ns:key')` 与 `useTranslation('ns')` 两种惯用调用形态」在 i18next 生态里是内置开箱能力，而 `react-intl` 的 messages 扁平大对象模型下做 namespace 前缀与 fallback 需要自己封装一层，且 `react-intl` 的 `t` 惯用写法是 `formatMessage({ id: '...' })` 较长；另外伪本地化脚本本来就是基于 `@formatjs/icu-messageformat-parser` 解析 ICU AST 的，选 `i18next-icu` 后运行时格式化引擎（`intl-messageformat`）与伪本地化解析器同属 FormatJS 消息格式体系，语法完全兼容（plural/select/# 行为一致）。

### 方案 C：用 ESLint 插件（如 `eslint-plugin-i18next` / 自定义 ESLint 规则）替代独立 AST 检查脚本

- **优点**：与编辑器 ESLint 集成好，保存时就能红线提示。
- **不选原因**：项目前端当时未配置 ESLint 基础设施（`package.json` 无 eslint 依赖），为几条 i18n 规则引入整套 ESLint 9 flat config + typescript-eslint + eslint-plugin-react 依赖链会显著增加安装体积与配置维护成本；而 Node 直接 `import ts from 'typescript'` 用已有 devDependency TypeScript 的 AST API 写三个小 `.mjs` 脚本，零新增重量级依赖、毫秒级到秒级跑完、CI 里一条 `npm run i18n:check` 直接执行退出码。

### 方案 D：把 `en-US` 的 `i18n:check` 检查放进每次 `--scope` 局部检查中都跑

- **不选原因**：多代理并行开发时其他代理的语言包可能暂时处于「刚 extract 出来还没补翻译」的中间态，局部 scope 检查连带报别人文件的错会导致各代理互相误判自己的改动有问题，甚至跑去乱改别的代理负责的语言包文件引发写冲突。用「传 `--scope` 只查源码，不传 `--scope` 查全量源码 + `en-US`」 cleanly 分离了「本地快速自查」与「提交/CI 全量门禁」两个场景。

### 方案 E：采用「内部框架重构但 HTTP API 没变，所以只升 MINOR 到 1.1.0 / 2.0 内保持 1.x」的版本策略

- **不选原因**：如 §2.5 所述，部署者面对的启动命令、端口托管模型、密钥启动门禁、Python 内部导入路径和前端源码目录全部不兼容旧版脚本，定为 `1.1.0` 会让老用户误以为「小版本升级直接覆盖目录重启就行」，结果 `.env` 弱密钥拒绝启动或找不到旧路径而升级事故。定为 `2.0.0` 明确传达「有部署/集成契约变化，升级前请读 CHANGELOG」，同时在 2.x 生命周期内严守 HTTP API 139 对兼容承诺。

### 方案 F：CI 自动 bump PATCH 版本、自动 `git tag` 并推 tag 触发发布，或自动发布到 PyPI/npm

- **不选原因**：违背本项目「零 secrets、最小权限、tag 由人确认意图、构建可复现对应 tag commit」的原则；自动 tag 还容易把版本号打在未通过完整黑盒验收的 commit 上（而本方案是人先在分支改好版本，tag push 后 CI 验证版本一致且全测试+黑盒验收通过才允许 publish）。GitHub Releases 作为唯一发布渠道配合 `gh release upload --clobber` 与白名单收敛已满足班主任下载绿色免安装 zip 开箱即用的需求（服务器部署所需 wheel 也可本地 `build_release.py` 构建），无需引入 PyPI/npm 发布凭证与自动版本机器人。

## 4. 后果（Consequences）

### 4.1 正面影响

1. **多代理并行改文案几乎零合并冲突**：按 namespace 拆分 23 个独立 JSON 文件 + `import.meta.glob` 免注册自动收编 + `packages/i18n` 唯一共享实现，使并行子代理各写各域语言包而不抢同一个文件；extract 非破坏合并不冲掉人工润色译文。
2. **高质量可维护的译文与 ICU 表达**：扁平 key 无嵌套合并歧义；ICU 插件正确处理插值/复数且解析失败有 DEV 日志与原文兜底；`keySeparator:false` + `nsSeparator:':'` 规则简单明确，menu `titleKey` 等跨域引用用 `'ns:key'` 完整键直白可靠。
3. **硬编码文案与占位英文被机器拦截**：四类源码 AST 规则把 JSX、属性、toast/确认框、字符串拼接四类最常见的漏翻路径全部堵死，同时精准豁免 `excelSchema.ts` 中文导入表头契约；`en-US` 质量门禁 + 白名单保证英文包里既无中文也无「key 当译文」的占位残留；`--scope` 又照顾了局部并行开发的实际体验。
4. **伪本地化不破坏 ICU 语法且默认不进生产**：基于 ICU AST 只变换 literal 文本，参数名和分支键完好；`en-XA` 边界括号方便一眼看出截断/溢出；非启用环境不注入 `en-XA` 资源且语言下拉与 fallback 有优雅降级。
5. **版本、CHANGELOG、Tag 与 Release 全自动对账**：8 处版本字段（pyproject、`app/__init__.py`、根 package.json、5 个子包 package.json，外加 lockfile 项）由脚本统一核对；Keep a Changelog 结构与链接块末尾约束通过参数化测试覆盖，防止手工改 CHANGELOG 格式越写越乱；tag `v*` 与版本不一致在 CI build 阶段就被拦下，不会把错版本的包发出去。
6. **发布安全、无 secret 依赖且可幂等重跑**：默认全只读、仅 `publish` job `contents: write`，只用临时 `GITHUB_TOKEN` 发 GitHub Releases，仓库零长期发布 token；构建可复现对应 tag commit，`manifest.json` 的 `git_sha` 真实可信；失败重跑 `publish` 不会卡「Release 已存在」。

### 4.2 负面代价与使用约束

1. **开发者需要改变写文案的习惯（约束成本）**：不能随手在 JSX 里写中文或 `toast.success('保存成功')`，必须同步维护两份 JSON 并写 `t(...)`；ICU 语法（复数 `plural` 的花括号配对）比纯字符串拼接略复杂，写错时生产环境会静默走 `parseErrorHandler` 回退原文。
   - *缓解*：清晰的新增文案 Checklist（见 [国际化架构 §7](../i18n.md)）、常用复数模板示例、`i18n:check` 秒级反馈；Vitest setup 默认 `zh-CN` 并让测试能方便断言翻译文本。
2. **`i18n:extract` 产物不可直接提交（心智负担）**：因为自动填的是 key 本身（zh-CN）和机械拆词 `humanizeKey`（en-US），如果新同学不知道限制直接跑 `npm run i18n:extract` 后提交，虽然大概率会被 `en-us-key-placeholder` 或英文残留问题拦住一部分，但部分碰巧 humanize 后与 key 不同且非中文的怪短语可能漏过门禁。
   - *缓解*：文档与代码注释反复强调 extract 只是「key 收集脚手架」，必须紧跟人工补译；日常新文案推荐**直接在 `zh-CN`/`en-US` 对应 namespace JSON 手写 key 与双语译文**（比跑 extract 再清理占位更快更准），extract 主要用于后期排查「代码里写了字面 `t('...')` 但语言包里漏了哪个 key」。
3. **`--scope` 跳过 `en-US` 检查的双刃剑**：开发者若只跑局部带 `--scope` 的检查看到通过，误以为全量 i18n 门禁已通过，提交后 CI 仍可能因为 `en-US` 问题失败。
   - *缓解*：在文档中显著标明该行为，提交前与 CI 只认无 `--scope` 的 `npm run i18n:check`；本地提交 checklist 明确写全量命令。
4. **CHANGELOG 结构校验较严格，手写需留意格式细节**：例如 `Unreleased` 发布时必须清空、`[Unreleased]` 与当前版本链接引用必须存在、链接块必须放在最后且后面不能加任何说明性备注、当前版本四个必需类别要有 bullet。手滑在链接块下加一行 `<!-- 备注 -->`（非链接引用行）或在旧版本后手动加段未发布段落都可能触发 `check_changelog` 失败。
   - *缓解*：所有约束都有对应的精确错误提示与参数化测试用例可参照（`tests/test_docs_and_versions.py` 的 `VALID_CHANGELOG` fixture 就是标准模板，改 CHANGELOG 时照它的结构填内容即可一次通过）；版本升级后同步跑 `npm run check:versions`（它跑的就是 `sync_or_check_version.py --check`）秒级验证。
5. **语言扩充成本与自包含测试夹具边界**：新增语言或 namespace 时需要同步补齐三语言 JSON 并保持 ICU 变量/类型/tag parity（由 `packages/i18n/src/i18n.test.ts` 强校验）。早期版本断言中写死 `2.0.0` 的耦合已在首发前解耦：`test_packaging_manifest.py`、`test_cli_and_packaging.py`、`test_docs_and_versions.py` 的真实版本断言均从 `pyproject.toml` 动态读取版本，CI/Release 的验收 zip 通过无 `--zip` 自动定位获取。
   - *风险与缓解*：升版本时无需全局盲替仓库中的 `2.0.0`（切勿误改 `test_packaging_tools.py` 与 `VALID_CHANGELOG` 中自包含的合成测试夹具，也不改动 ADR/changelog 历史记录）；只需按版本脚本更新 8 个版本真值文件与 CHANGELOG 新段落，再跑 `npm run check:versions`、`python scripts/check_doc_links.py --check-backticks` 与全量单进程 pytest 验证。

## 5. 相关链接

- 现行架构文档：[国际化架构](../i18n.md)、[测试与验收策略](../testing.md)、[目录与命名规范](../directory-conventions.md)、[架构总览](../overview.md)、[前端架构](../frontend-architecture.md)
- 交付流程文档：[版本号、CHANGELOG 与发布流程](../../delivery/versioning-and-releases.md)、[CI/CD 流水线说明](../../delivery/ci-cd.md)
- 项目记录文件：[CHANGELOG](../../../CHANGELOG.md)、[根 README](../../../README.md)
- 相关 ADR：[ADR 0001](0001-domain-monorepo-react-tailwind.md)、[ADR 0002](0002-software-package-acceptance.md)
- 核心实现与脚本：`packages/i18n/src/i18n.ts`、`packages/i18n/src/format.ts`、`scripts/i18n_extract.mjs`、`scripts/i18n_check.mjs`、`scripts/build_pseudolocale.mjs`、`scripts/sync_or_check_version.py`、`scripts/check_doc_links.py`、`.github/workflows/ci.yml`、`.github/workflows/release.yml`；测试 `packages/i18n/src/i18n.test.ts`、`tests/test_docs_and_versions.py`、`tests/test_workflows.py`。
