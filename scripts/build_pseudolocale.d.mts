export type PseudoResources = Record<string, Record<string, string>>

export function accentLetters(text: string): string

export function pseudoLiteralValue(value: string): string

export function pseudoMessage(enText: string): string

export function buildPseudoResources(enUsResources: PseudoResources): PseudoResources

export function writePseudoLocales(localesDir: string): { namespaces: string[]; xaDir: string }

export function runPseudoCli(argv?: string[]): { namespaces: string[]; xaDir: string }
