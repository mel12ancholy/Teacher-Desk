import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parse, TYPE } from '@formatjs/icu-messageformat-parser'
import IntlMessageFormat from 'intl-messageformat'
import { compile } from '@tailwindcss/node'
import { describe, expect, it } from 'vitest'
import {
  checkSources,
  collectSourceFiles,
  isWhitelistedFile,
  USER_VISIBLE_ATTRS,
} from '../../scripts/i18n_check.mjs'
import {
  extractTranslations,
  humanizeKey,
  planExtraction,
  runExtractCli,
} from '../../scripts/i18n_extract.mjs'
import {
  buildPseudoResources,
  pseudoMessage,
  writePseudoLocales,
} from '../../scripts/build_pseudolocale.mjs'

const REPO_ROOT = path.resolve(__dirname, '../..')

function findPython(): string {
  const venvPy = path.join(REPO_ROOT, '.venv', 'Scripts', 'python.exe')
  if (fs.existsSync(venvPy)) return venvPy
  const venvPosix = path.join(REPO_ROOT, '.venv', 'bin', 'python')
  if (fs.existsSync(venvPosix)) return venvPosix
  return 'python'
}

type AstNode = {
  type: number
  value?: string
  options?: Record<string, { value: AstNode[] }>
  children?: AstNode[]
}

function nonLiteralStructure(msg: string): unknown {
  const walk = (nodes: AstNode[]): unknown[] =>
    nodes.map((n) => {
      if (n.type === 0) return { kind: 'text' }
      const out: Record<string, unknown> = { type: n.type }
      if (n.type >= 1 && n.type <= 6 && n.value !== undefined) out.value = n.value
      if (n.type === 8) out.value = n.value
      if (n.options) {
        out.optionKeys = Object.keys(n.options).sort()
        out.options = Object.fromEntries(
          Object.entries(n.options).map(([k, v]) => [k, walk(v.value)]),
        )
      }
      if (n.children) out.children = walk(n.children)
      return out
    })
  return walk(parse(msg) as unknown as AstNode[])
}

describe('i18n AST checker (scripts/i18n_check.mjs)', () => {
  it('flags JSX Chinese text and visible attribute Chinese with accurate 1-based line/column', () => {
    const text = [
      "import { t } from 'react-i18next'",
      'export function Demo() {',
      '  return (',
      '    <div>',
      '      <button>保存</button>',
      '      <Input placeholder="请输入姓名" title={t(\'ok\')} />',
      '      <Input placeholder={`备注`} />',
      '      <Input placeholder={"姓名"} />',
      '    </div>',
      '  )',
      '}',
    ].join('\n')

    const findings = checkSources([{ filePath: 'apps/web/src/features/x/Demo.tsx', text }])
    const jsxFindings = findings.filter((f) => f.rule === 'jsx-chinese')
    const attrFindings = findings.filter((f) => f.rule === 'attr-chinese')

    expect(jsxFindings).toHaveLength(1)
    expect(jsxFindings[0].filePath).toBe('apps/web/src/features/x/Demo.tsx')
    expect(jsxFindings[0].line).toBe(5)
    expect(Number.isInteger(jsxFindings[0].column)).toBe(true)
    expect(jsxFindings[0].column).toBeGreaterThan(0)
    expect(typeof jsxFindings[0].message).toBe('string')

    expect(attrFindings).toHaveLength(3)
    expect(attrFindings.map((f) => f.line)).toEqual([6, 7, 8])
    expect(USER_VISIBLE_ATTRS).toContain('placeholder')
  })

  it('flags toast and dialog Chinese options without flagging plain metadata objects', () => {
    const text = [
      "const meta = { title: '数据仪表盘', description: '中文说明' }",
      "toast.error('保存失败')",
      "toast.success(t('saveSuccess'))",
      "confirmDialog({ title: '删除确认', message: t('x') })",
      "confirmDialog({ title: t('title'), message: '纯中文提示' })",
      "alertDialog({ title: `警告`, message: t('m') })",
      "promptDialog({ title: t('p'), placeholder: '输入名称' })",
    ].join('\n')

    const findings = checkSources([{ filePath: 'src/comp.tsx', text }])
    expect(findings.every((f) => f.rule === 'feedback-chinese')).toBe(true)
    expect(findings.map((f) => f.line)).toEqual([2, 4, 5, 6, 7])
  })

  it('flags t-concat across lines and mixed literal concatenation', () => {
    const text = [
      "const a = t('first') +",
      "  t('second')",
      "const b = t('hello') + '世界'",
      "const c = i18n.t('x') + suffix",
      "const ok1 = t('a', { name })",
      "const ok2 = `${t('a')} ${t('b')}`",
    ].join('\n')

    const findings = checkSources([{ filePath: 'src/concat.ts', text }])
    expect(findings.every((f) => f.rule === 't-concat')).toBe(true)
    expect(findings.map((f) => f.line)).toEqual([1, 3, 4])
  })

  it('returns [] for clean code and skips test, whitelist, i18n and legacy Vue paths', () => {
    const clean = [
      "const el = <div><button>{t('save')}</button><Input placeholder={t('namePlaceholder')} /></div>",
      "toast.success(t('saveSuccess'))",
      "confirmDialog({ title: t('delete'), message: t('deleteConfirm') })",
    ].join('\n')
    expect(checkSources([{ filePath: 'apps/web/src/app/Clean.tsx', text: clean }])).toEqual([])

    const bad = '<div>中文测试</div>'
    for (const filePath of [
      'apps/web/src/app/foo.test.tsx',
      'apps/web/src/app/foo.spec.tsx',
      'apps/web/src/features/students/excelSchema.ts',
      'packages/i18n/src/i18n.ts',
      'node_modules/pkg/index.tsx',
      'docs/examples/demo.tsx',
      'scripts/gen.tsx',
      'frontend/src/views/Old.tsx',
      'parent-portal/src/views/Old.tsx',
    ]) {
      expect(checkSources([{ filePath, text: bad }]), filePath).toEqual([])
    }
  })

  it('CLI exits 0 on clean scope and 1 on violating scope with file:line:column output', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-check-cli-'))
    try {
      const badFile = path.join(tmp, 'Bad.tsx')
      const goodFile = path.join(tmp, 'Good.tsx')
      fs.writeFileSync(badFile, 'export const A = () => (\n  <span>硬编码</span>\n)\n', 'utf8')
      fs.writeFileSync(goodFile, "export const B = () => <span>{t('ok')}</span>\n", 'utf8')

      const badRun = spawnSync(process.execPath, ['scripts/i18n_check.mjs', '--scope', badFile], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      })
      expect(badRun.status).toBe(1)
      expect(badRun.stdout).toMatch(/Bad\.tsx:2:\d+ \[jsx-chinese\]/)

      const goodRun = spawnSync(process.execPath, ['scripts/i18n_check.mjs', '--scope', goodFile], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      })
      expect(goodRun.status).toBe(0)

      // Multiple --scope flags supported.
      const bothRun = spawnSync(
        process.execPath,
        ['scripts/i18n_check.mjs', '--scope', goodFile, '--scope', badFile],
        { cwd: REPO_ROOT, encoding: 'utf8' },
      )
      expect(bothRun.status).toBe(1)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('flags Chinese string/template literals inside JSX child expression containers (and reports literal line/column)', () => {
    const text = [
      'export function Demo({ flag, x }: { flag: boolean; x: string }) {', // 1
      '  return (', // 2
      '    <>', // 3
      "      <span>{'保存'}</span>", // 4
      '      <button>{`保存${x}`}</button>', // 5
      "      <em>{flag ? '保存' : t('cancel')}</em>", // 6
      "      <strong>{x + '后缀中文'}</strong>", // 7
      '    </>', // 8
      '  )', // 9
      '}', // 10
    ].join('\n')

    const findings = checkSources([{ filePath: 'apps/web/src/app/ExprDemo.tsx', text }])
    expect(findings).toHaveLength(4)
    expect(findings.every((f) => f.rule === 'jsx-chinese')).toBe(true)
    expect(findings.map((f) => f.line)).toEqual([4, 5, 6, 7])
    const firstLineText = text.split('\n')[3]
    expect(findings[0].column).toBe(firstLineText.indexOf("'保存'") + 1)
  })

  it('flags Chinese label/title/text object properties inside JSX attribute initializers with exact line numbers', () => {
    const text = [
      'export const Demo = () => (', // 1
      '  <Dropdown', // 2
      '    items={[', // 3
      "      { label: '删除', onSelect: () => {} },", // 4
      "      { value: 'a', label: '中文选项' },", // 5
      '    ]}', // 6
      '  />', // 7
      ')', // 8
      "const extra = <RadioGroup options={[{ value: 'a', label: '中文选项' }]} />", // 9
      "const tabs = <Tabs items={[{ label: `中文${x}页签`, key: 'k' }]} />", // 10
      "const mixed = <Comp config={{ title: '标题甲', text: '正文乙', other: '非目标属性不在这规则报' }} />", // 11
    ].join('\n')

    const findings = checkSources([{ filePath: 'apps/web/src/app/OptionsDemo.tsx', text }])
    const attrFindings = findings.filter((f) => f.rule === 'attr-chinese')
    expect(attrFindings).toHaveLength(6)
    expect(attrFindings.map((f) => f.line)).toEqual([4, 5, 9, 10, 11, 11])
    expect(findings).toHaveLength(6)
  })

  it('does not flag t()-based options, translated JSX expressions, or plain non-JSX metadata objects in .ts files', () => {
    const cleanTsx = [
      "const a = <span>{t('save')}</span>",
      "const b = <span>{flag ? t('a') : t('b')}</span>",
      "const c = <Dropdown items={[{ label: t('delete'), onSelect }]} />",
      "const d = <RadioGroup options={[{ label: t(`ns:opt`), value: 'a' }]} />",
      "const e = <Tabs items={[{ label: t('tab'), children: <span>{t('x')}</span> }]} />",
      'const f = <span>{`plain ${x}`}</span>',
      'const g = <Comp items={[{ label: flag ? t(\'yes\') : t(\'no\') }]} />',
    ].join('\n')
    expect(checkSources([{ filePath: 'apps/web/src/app/CleanExpr.tsx', text: cleanTsx }])).toEqual([])

    const plainMeta = [
      "export const meta = { title: '中文标题', label: '中文标签', text: '中文文本' }",
      "export function buildMeta() { return { items: [{ title: '标题配置', label: '标签配置' }] } }",
    ].join('\n')
    expect(checkSources([{ filePath: 'apps/web/src/app/meta.ts', text: plainMeta }])).toEqual([])
  })

  it('supports .js/.mjs/.cjs extensions in checker and file collection (foo.js with JSX Chinese flagged)', () => {
    for (const filePath of ['foo.js', 'apps/web/src/foo.mjs', 'apps/web/src/foo.cjs']) {
      const findings = checkSources([
        { filePath, text: 'export const el = <button>保存</button>\n' },
      ])
      expect(findings, filePath).toHaveLength(1)
      expect(findings[0].rule).toBe('jsx-chinese')
      expect(findings[0].line).toBe(1)
    }

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-exts-'))
    try {
      const names = ['a.js', 'b.mjs', 'c.cjs', 'd.jsx', 'e.tsx', 'f.ts', 'g.mts', 'h.cts']
      for (const n of names) fs.writeFileSync(path.join(tmp, n), "t('k')\n", 'utf8')
      fs.writeFileSync(path.join(tmp, 'skip.css'), 'body {}\n', 'utf8')
      fs.writeFileSync(path.join(tmp, 'types.d.ts'), 'export type X = string\n', 'utf8')

      const collected = collectSourceFiles([tmp], REPO_ROOT)
      expect(collected.map((p) => path.basename(p)).sort()).toEqual([...names].sort())
      expect(collectSourceFiles([path.join(tmp, 'a.js')], REPO_ROOT)).toEqual([
        path.join(tmp, 'a.js'),
      ])
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('anchors scripts/docs/frontend/parent-portal whitelist to repository root prefixes only', () => {
    const chineseJsx = 'export const A = () => <div>硬编码中文</div>\n'
    for (const filePath of [
      'apps/web/src/features/scripts/a.tsx',
      'apps/web/src/features/docs/a.tsx',
      'apps/web/src/features/frontend/a.tsx',
      'apps/web/src/features/parent-portal/a.tsx',
    ]) {
      expect(isWhitelistedFile(filePath), filePath).toBe(false)
      const findings = checkSources([{ filePath, text: chineseJsx }])
      expect(findings.length, filePath).toBe(1)
      expect(findings[0].rule).toBe('jsx-chinese')
    }

    for (const filePath of [
      'scripts/foo.tsx',
      'docs/a.tsx',
      'frontend/src/x.js',
      'parent-portal/src/a.tsx',
      path.join(REPO_ROOT, 'scripts/foo.tsx'),
      path.join(REPO_ROOT, 'docs/nested/a.tsx'),
    ]) {
      expect(isWhitelistedFile(filePath), filePath).toBe(true)
      expect(checkSources([{ filePath, text: chineseJsx }]), filePath).toEqual([])
    }

    // Windows drive letter casing differences must not break repo-relative anchoring.
    const rootScriptAbs = path.join(REPO_ROOT, 'scripts/foo.tsx')
    const lowerDriveAbs = rootScriptAbs.replace(/^([a-zA-Z]):/, (_m, d: string) => `${d.toLowerCase()}:`)
    const upperDriveAbs = rootScriptAbs.replace(/^([a-zA-Z]):/, (_m, d: string) => `${d.toUpperCase()}:`)
    expect(isWhitelistedFile(lowerDriveAbs)).toBe(true)
    expect(isWhitelistedFile(upperDriveAbs)).toBe(true)

    // excelSchema.ts exact basename exemption unchanged.
    expect(isWhitelistedFile('apps/web/src/features/students/excelSchema.ts')).toBe(true)
    expect(isWhitelistedFile('excelSchema.ts')).toBe(true)
    expect(isWhitelistedFile('apps/web/src/excelSchemaCopy.ts')).toBe(false)
  })
})

describe('i18n extract (scripts/i18n_extract.mjs)', () => {
  it('extractTranslations resolves namespaces from useTranslation and ns:key prefix', () => {
    const files = [
      {
        filePath: 'src/a.tsx',
        text: "const { t } = useTranslation('scores'); t('save'); t('common:ok'); t('dynamic.' + k); t(`tpl.${x}`);",
      },
      {
        filePath: 'src/b.tsx',
        text: "const { t } = useTranslation(); t('save'); t('empty');",
      },
      {
        filePath: 'src/c.tsx',
        text: "const { t: tr } = useTranslation('auth'); tr('login'); i18n.t('common:close');",
      },
    ]
    const extracted = extractTranslations(files)
    expect(extracted.scores).toEqual(['save'])
    expect(extracted.auth).toEqual(['login'])
    expect(extracted.common).toEqual(['close', 'empty', 'ok', 'save'])
  })

  it('planExtraction never overwrites existing keys, does not mutate input and writes ASCII English', () => {
    const existing = {
      'zh-CN': { scores: { existing: '已有成绩' }, common: { save: '保存' } },
      'en-US': { scores: { existing: 'Existing score' }, common: { save: 'Save' } },
    }
    const snapshot = JSON.parse(JSON.stringify(existing))
    const plan = planExtraction(existing, {
      scores: ['existing', 'newKeyLabel'],
      brandNewNs: ['helloWorld'],
      common: ['save', 'onlyNew'],
    })

    expect(existing).toEqual(snapshot)
    expect(plan.updated['zh-CN'].scores.existing).toBe('已有成绩')
    expect(plan.updated['en-US'].scores.existing).toBe('Existing score')
    expect(plan.updated['zh-CN'].common.save).toBe('保存')
    expect(plan.updated['en-US'].common.save).toBe('Save')

    expect(plan.updated['en-US'].scores.newKeyLabel).toBeTruthy()
    expect(plan.updated['en-US'].brandNewNs.helloWorld).toBeTruthy()
    expect(plan.updated['zh-CN'].brandNewNs.helloWorld).toBeTruthy()
    for (const ns of Object.keys(plan.updated['en-US'])) {
      for (const [k, v] of Object.entries(plan.updated['en-US'][ns])) {
        expect(v).not.toMatch(/[\u4e00-\u9fff]/)
        expect(v.length).toBeGreaterThan(0)
        expect(typeof k).toBe('string')
      }
    }
    expect(humanizeKey('newKeyLabel')).not.toBe('newKeyLabel')
    expect(plan.addedCounts['zh-CN']).toBe(3)
    expect(plan.addedCounts['en-US']).toBe(3)
    expect(plan.addedCounts.total).toBe(6)
  })

  it('runExtractCli writes missing keys into temp locales dir without touching existing translations', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-extract-cli-'))
    try {
      const localesDir = path.join(tmp, 'locales')
      fs.mkdirSync(path.join(localesDir, 'zh-CN'), { recursive: true })
      fs.mkdirSync(path.join(localesDir, 'en-US'), { recursive: true })
      fs.writeFileSync(
        path.join(localesDir, 'zh-CN', 'common.json'),
        JSON.stringify({ save: '保存' }, null, 2) + '\n',
      )
      fs.writeFileSync(
        path.join(localesDir, 'en-US', 'common.json'),
        JSON.stringify({ save: 'Save' }, null, 2) + '\n',
      )

      const scopeDir = path.join(tmp, 'src')
      fs.mkdirSync(scopeDir, { recursive: true })
      fs.writeFileSync(
        path.join(scopeDir, 'Sample.tsx'),
        "const { t } = useTranslation('scores'); const a = t('submitExam'); const b = t('common:refreshNow');\n",
        'utf8',
      )

      runExtractCli(['--locales-dir', localesDir, '--scope', scopeDir])

      const zhCommonText = fs.readFileSync(path.join(localesDir, 'zh-CN', 'common.json'), 'utf8')
      expect(zhCommonText.endsWith('\n')).toBe(true)
      const zhCommon = JSON.parse(zhCommonText)
      const enCommon = JSON.parse(fs.readFileSync(path.join(localesDir, 'en-US', 'common.json'), 'utf8'))
      expect(zhCommon.save).toBe('保存')
      expect(enCommon.save).toBe('Save')
      expect(enCommon.refreshNow).toBeTruthy()
      expect(enCommon.refreshNow).not.toMatch(/[\u4e00-\u9fff]/)

      const zhScores = JSON.parse(
        fs.readFileSync(path.join(localesDir, 'zh-CN', 'scores.json'), 'utf8'),
      )
      const enScores = JSON.parse(
        fs.readFileSync(path.join(localesDir, 'en-US', 'scores.json'), 'utf8'),
      )
      expect(zhScores.submitExam).toBeTruthy()
      expect(enScores.submitExam).toBeTruthy()
      expect(enScores.submitExam).not.toMatch(/[\u4e00-\u9fff]/)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('extractTranslations only accepts known i18n instances for .t(...) and ignores arbitrary obj.t(...)', () => {
    const extracted = extractTranslations([
      {
        filePath: 'src/obj.ts',
        text: "obj.t('prop'); obj.t('ns:propNs'); obj.t('propOnly'); i18n.t('i18nDirect'); i18n.t('common:close'); authI18n.t('auth:login');",
      },
    ])
    expect(extracted.common ?? []).not.toContain('prop')
    expect(extracted.common ?? []).not.toContain('propOnly')
    expect(extracted.ns ?? []).not.toContain('propNs')
    expect(extracted.common).toEqual(['close', 'i18nDirect'])
    expect(extracted.auth).toEqual(['login'])
  })

  it('extractTranslations stops at parameter/local shadowing of t (and aliases) instead of misattributing to outer namespace', () => {
    const text = [
      "const { t } = useTranslation('scores');",
      "function withParam(t) { t('paramShadow'); }",
      "function withInnerFn() { function t(x) { return x } t('fnShadow'); }",
      "function withInnerConst() { const t = other; t('varShadow'); }",
      "function withParamObj({ t }) { t('objParamShadow'); }",
      "t('outerScoresKey');",
      "const { t: tr } = useTranslation('auth');",
      "function withAliasParam(tr) { tr('aliasShadow'); }",
      "tr('outerAuthKey');",
    ].join('\n')

    const extracted = extractTranslations([{ filePath: 'src/shadow.tsx', text }])
    expect(extracted.scores).toEqual(['outerScoresKey'])
    expect(extracted.auth).toEqual(['outerAuthKey'])
    expect(extracted.common).toBeUndefined()
    const allKeys = Object.values(extracted).flat()
    for (const k of ['paramShadow', 'fnShadow', 'varShadow', 'objParamShadow', 'aliasShadow']) {
      expect(allKeys).not.toContain(k)
    }
  })

  it('extractTranslations still skips defaultValue strings as keys (left for Task 15 manual real translations)', () => {
    const extracted = extractTranslations([
      {
        filePath: 'src/dv.tsx',
        text: "t('realKey', { defaultValue: '默认中文文案' });",
      },
    ])
    expect(extracted).toEqual({ common: ['realKey'] })
  })

  it('runExtractCli only reads and writes MANAGED_LOCALES (zh-CN, en-US), never touches other locale dirs or en-XA', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-managed-locales-'))
    try {
      const localesDir = path.join(tmp, 'locales')
      for (const lng of ['zh-CN', 'en-US', 'en-XA', 'fr-FR', 'de-DE']) {
        fs.mkdirSync(path.join(localesDir, lng), { recursive: true })
      }
      const zhCommonPath = path.join(localesDir, 'zh-CN', 'common.json')
      const enCommonPath = path.join(localesDir, 'en-US', 'common.json')
      const xaCommonPath = path.join(localesDir, 'en-XA', 'common.json')
      const frCommonPath = path.join(localesDir, 'fr-FR', 'common.json')
      const deExtraPath = path.join(localesDir, 'de-DE', 'extra.json')

      fs.writeFileSync(zhCommonPath, JSON.stringify({ save: '保存' }, null, 2) + '\n', 'utf8')
      fs.writeFileSync(enCommonPath, JSON.stringify({ save: 'Save' }, null, 2) + '\n', 'utf8')
      fs.writeFileSync(xaCommonPath, JSON.stringify({ save: '⟦Save⟧' }, null, 2) + '\n', 'utf8')
      // Invalid JSON on purpose: if readLocaleTree reads fr-FR it would throw.
      fs.writeFileSync(frCommonPath, '{ broken-json-not-to-be-read', 'utf8')
      fs.writeFileSync(deExtraPath, JSON.stringify({ untouched: 'ja' }, null, 2) + '\n', 'utf8')

      const scopeDir = path.join(tmp, 'src')
      fs.mkdirSync(scopeDir, { recursive: true })
      fs.writeFileSync(
        path.join(scopeDir, 'Sample.tsx'),
        "const { t } = useTranslation('scores'); t('submitExam');\n",
        'utf8',
      )

      const result = runExtractCli(['--locales-dir', localesDir, '--scope', scopeDir])

      expect(fs.readFileSync(frCommonPath, 'utf8')).toBe('{ broken-json-not-to-be-read')
      expect(fs.readFileSync(deExtraPath, 'utf8')).toBe(
        JSON.stringify({ untouched: 'ja' }, null, 2) + '\n',
      )
      expect(JSON.parse(fs.readFileSync(xaCommonPath, 'utf8'))).toEqual({ save: '⟦Save⟧' })
      expect(fs.existsSync(path.join(localesDir, 'en-XA', 'scores.json'))).toBe(false)
      expect(fs.existsSync(path.join(localesDir, 'fr-FR', 'scores.json'))).toBe(false)
      expect(fs.existsSync(path.join(localesDir, 'de-DE', 'scores.json'))).toBe(false)

      expect(JSON.parse(fs.readFileSync(zhCommonPath, 'utf8')).save).toBe('保存')
      expect(JSON.parse(fs.readFileSync(enCommonPath, 'utf8')).save).toBe('Save')
      expect(
        JSON.parse(fs.readFileSync(path.join(localesDir, 'zh-CN', 'scores.json'), 'utf8')).submitExam,
      ).toBeTruthy()
      expect(
        JSON.parse(fs.readFileSync(path.join(localesDir, 'en-US', 'scores.json'), 'utf8')).submitExam,
      ).toBeTruthy()
      for (const changed of result.changedFiles) {
        const rel = path.relative(localesDir, changed).replace(/\\/g, '/')
        expect(/^(?:zh-CN|en-US)\//.test(rel), rel).toBe(true)
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('runExtractCli scans .js/.mjs/.cjs targets for t() keys', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-extract-js-exts-'))
    try {
      const localesDir = path.join(tmp, 'locales')
      const scopeDir = path.join(tmp, 'src')
      fs.mkdirSync(scopeDir, { recursive: true })
      fs.writeFileSync(path.join(scopeDir, 'a.js'), "t('fromJsFile')\n", 'utf8')
      fs.writeFileSync(path.join(scopeDir, 'b.mjs'), "t('fromMjsFile')\n", 'utf8')
      fs.writeFileSync(path.join(scopeDir, 'c.cjs'), "t('fromCjsFile')\n", 'utf8')

      runExtractCli(['--locales-dir', localesDir, '--scope', scopeDir])

      const enCommon = JSON.parse(
        fs.readFileSync(path.join(localesDir, 'en-US', 'common.json'), 'utf8'),
      ) as Record<string, string>
      for (const k of ['fromJsFile', 'fromMjsFile', 'fromCjsFile']) {
        expect(enCommon[k]).toBeTruthy()
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})

describe('app theme CSS tokens (apps/web & apps/parent index.css)', () => {
  it('compiles bg-success, text-warning and border-info utilities via @tailwindcss/node in memory', async () => {
    for (const relCss of ['apps/web/src/index.css', 'apps/parent/src/index.css']) {
      const cssPath = path.join(REPO_ROOT, relCss)
      const css = fs.readFileSync(cssPath, 'utf8')
      const compiler = await compile(css, {
        base: path.dirname(cssPath),
        onDependency: () => {},
        shouldRewriteUrls: false,
      })
      const out = compiler.build(['bg-success', 'text-warning', 'border-info'])
      expect(out, relCss).toMatch(/\.bg-success\s*\{[^}]*background-color:\s*var\(--success\)/)
      expect(out, relCss).toMatch(/\.text-warning\s*\{[^}]*color:\s*var\(--warning\)/)
      expect(out, relCss).toMatch(/\.border-info\s*\{[^}]*border-color:\s*var\(--info\)/)
    }
  })
})

describe('pseudo locale generator (scripts/build_pseudolocale.mjs)', () => {
  it('pseudoMessage preserves ICU args, plural keywords, pound tokens, tag names and formats cleanly', () => {
    const msg = 'Hello {name}, {count, plural, one {# item} other {# items}}'
    const pseudo = pseudoMessage(msg)
    expect(pseudo).toContain('⟦')
    expect(pseudo).not.toBe(msg)
    expect(nonLiteralStructure(pseudo)).toEqual(nonLiteralStructure(msg))
    expect(TYPE.literal).toBe(0)

    const mf = new IntlMessageFormat(pseudo, 'en-US', undefined, { ignoreTag: true })
    const out2 = String(mf.format({ name: 'Bob', count: 2 }))
    expect(out2).toContain('⟦')
    expect(out2).toContain('Bob')
    expect(out2).toContain('2')
    const out1 = String(mf.format({ name: 'Bob', count: 1 }))
    expect(out1).toContain('1')
  })

  it('pseudoMessage leaves rich-text tag names intact and transforms text inside tags', () => {
    const msg = 'Click <b>bold</b> and <tag>bold</tag>'
    const pseudo = pseudoMessage(msg)
    expect(pseudo).toContain('<b>')
    expect(pseudo).toContain('</b>')
    expect(pseudo).toContain('<tag>')
    expect(pseudo).toContain('</tag>')
    expect(pseudo).not.toContain('<bóld')
    expect(nonLiteralStructure(pseudo)).toEqual(nonLiteralStructure(msg))
    expect(() =>
      new IntlMessageFormat(pseudo, 'en-US', undefined, { ignoreTag: true }).format({}),
    ).not.toThrow()
  })

  it('buildPseudoResources preserves namespace key sets and supports --locales-dir CLI writing', () => {
    const input = {
      common: {
        save: 'Save',
        assigned: '{name} has {count, plural, one {# item} other {# items}}',
      },
    }
    const pseudo = buildPseudoResources(input)
    expect(Object.keys(pseudo.common).sort()).toEqual(Object.keys(input.common).sort())

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pseudo-cli-'))
    try {
      const localesDir = path.join(tmp, 'locales')
      fs.mkdirSync(path.join(localesDir, 'en-US'), { recursive: true })
      fs.writeFileSync(path.join(localesDir, 'en-US', 'demo.json'), JSON.stringify(input.common), 'utf8')
      const result = writePseudoLocales(localesDir)
      expect(result.namespaces).toContain('demo')
      const written = JSON.parse(
        fs.readFileSync(path.join(localesDir, 'en-XA', 'demo.json'), 'utf8'),
      )
      expect(Object.keys(written).sort()).toEqual(Object.keys(input.common).sort())
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('generated on-disk en-XA files match en-US namespace sets, key sets and ICU signatures', () => {
    const localesDir = path.join(REPO_ROOT, 'packages/i18n/src/locales')
    const enFiles = fs.readdirSync(path.join(localesDir, 'en-US')).filter((f) => f.endsWith('.json')).sort()
    const xaFiles = fs.readdirSync(path.join(localesDir, 'en-XA')).filter((f) => f.endsWith('.json')).sort()
    expect(xaFiles).toEqual(enFiles)

    for (const file of enFiles) {
      const enObj = JSON.parse(fs.readFileSync(path.join(localesDir, 'en-US', file), 'utf8')) as Record<
        string,
        string
      >
      const xaObj = JSON.parse(fs.readFileSync(path.join(localesDir, 'en-XA', file), 'utf8')) as Record<
        string,
        string
      >
      expect(Object.keys(xaObj).sort()).toEqual(Object.keys(enObj).sort())
      for (const key of Object.keys(enObj)) {
        expect(() => new IntlMessageFormat(xaObj[key], 'en-US', undefined, { ignoreTag: true })).not.toThrow()
        expect(nonLiteralStructure(xaObj[key]), `${file} ${key}`).toEqual(
          nonLiteralStructure(enObj[key]),
        )
      }
    }
  })
})

describe('scripts/dev.py', () => {
  it('--help exits 0 without side effects and build_commands returns the 3 expected commands', () => {
    const py = findPython()
    const helpOut = execFileSync(py, [path.join(REPO_ROOT, 'scripts/dev.py'), '--help'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    })
    expect(helpOut.toLowerCase()).toContain('usage')

    const pyScript = [
      'import importlib.util, json',
      "spec = importlib.util.spec_from_file_location('dev_script', 'scripts/dev.py')",
      'mod = importlib.util.module_from_spec(spec)',
      'spec.loader.exec_module(mod)',
      "print(json.dumps({'default': mod.build_commands(), 'custom': mod.build_commands('py-x', 'npm-y')}))",
    ].join('; ')
    const raw = execFileSync(py, ['-c', pyScript], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    })
    const parsed = JSON.parse(raw.trim()) as { default: string[][]; custom: string[][] }

    expect(parsed.default).toHaveLength(3)
    expect(parsed.default[0]).toHaveLength(3)
    expect(parsed.default[0][0].toLowerCase()).toContain('python')
    expect(parsed.default[0].slice(1)).toEqual(['run.py', '--reload'])

    expect(parsed.default[1].slice(1)).toEqual(['-w', '@teacher-desk/web', 'run', 'dev'])
    expect(path.basename(parsed.default[1][0]).toLowerCase()).toMatch(/^npm(\.cmd)?$/)

    expect(parsed.default[2].slice(1)).toEqual(['-w', '@teacher-desk/parent', 'run', 'dev'])
    expect(path.basename(parsed.default[2][0]).toLowerCase()).toMatch(/^npm(\.cmd)?$/)

    expect(parsed.custom[0]).toEqual(['py-x', 'run.py', '--reload'])
    expect(parsed.custom[1][0]).toBe('npm-y')
    expect(parsed.custom[2][0]).toBe('npm-y')
  })
})
