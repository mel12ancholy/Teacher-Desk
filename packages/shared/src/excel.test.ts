import { afterEach, describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'
import { downloadExcel, readExcelRows } from './index'

function readBlobBytes(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer || (reader.result && typeof reader.result !== 'string')) {
        resolve(reader.result as ArrayBuffer)
      } else {
        reject(new Error('Expected ArrayBuffer from FileReader'))
      }
    }
    reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'))
    reader.readAsArrayBuffer(blob)
  })
}

const originalCreateDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
const originalRevokeDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')

function restoreUrlStatics(): void {
  if (originalCreateDescriptor) {
    Object.defineProperty(URL, 'createObjectURL', originalCreateDescriptor)
  } else {
    Reflect.deleteProperty(URL, 'createObjectURL')
  }
  if (originalRevokeDescriptor) {
    Object.defineProperty(URL, 'revokeObjectURL', originalRevokeDescriptor)
  } else {
    Reflect.deleteProperty(URL, 'revokeObjectURL')
  }
}

afterEach(() => {
  restoreUrlStatics()
  vi.restoreAllMocks()
})

describe('readExcelRows', () => {
  it('reads the first sheet into records, keeping numbers and filling missing cells with empty string', async () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['Name', 'Score', 'Note'],
        ['Alice', 95, 'ok'],
        ['Bob'],
      ]),
      'FirstSheet',
    )
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet([
        ['Other'],
        ['should not appear'],
      ]),
      'SecondSheet',
    )
    const bytes: ArrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    const file = new File([bytes], 'students.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })

    const rows = await readExcelRows(file)
    expect(rows).toEqual([
      { Name: 'Alice', Score: 95, Note: 'ok' },
      { Name: 'Bob', Score: '', Note: '' },
    ])
  })

  it('rejects cleanly when FileReader fails or yields a non-binary result', async () => {
    const file = new File(['data'], 'broken.xlsx')

    vi.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementationOnce(function (
      this: FileReader,
    ) {
      this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>)
    })
    await expect(readExcelRows(file)).rejects.toThrow('Failed to read Excel file')

    vi.spyOn(FileReader.prototype, 'readAsArrayBuffer').mockImplementationOnce(function (
      this: FileReader,
    ) {
      this.onload?.(new ProgressEvent('load') as ProgressEvent<FileReader>)
    })
    await expect(readExcelRows(file)).rejects.toThrow('Failed to read Excel file')
  })

  it('returns an empty array for a workbook with zero sheets when constructible', async () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([]), 'Empty')
    const bytes: ArrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' })
    const file = new File([bytes], 'empty.xlsx')
    await expect(readExcelRows(file)).resolves.toEqual([])
  })
})

describe('downloadExcel', () => {
  it('writes rows and sheet name into an xlsx Blob and triggers browser download via object URL', async () => {
    let capturedBlob: Blob | undefined
    const createObjectURL = vi.fn((blob: Blob) => {
      capturedBlob = blob
      return 'blob:mock-excel'
    })
    const revokeObjectURL = vi.fn()
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    })

    let clickedDownload = ''
    let clickedHref = ''
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clickedDownload = this.download
        clickedHref = this.href
      })

    vi.useFakeTimers()
    try {
      downloadExcel(
        [
          ['ColumnA', 'ColumnB'],
          ['alpha', 7],
        ],
        'export.xlsx',
        'Scores',
      )

      expect(createObjectURL).toHaveBeenCalledTimes(1)
      expect(clickedDownload).toBe('export.xlsx')
      expect(clickedHref).toContain('blob:mock-excel')
      expect(capturedBlob).toBeDefined()
      expect(revokeObjectURL).not.toHaveBeenCalled()
      vi.advanceTimersByTime(999)
      expect(revokeObjectURL).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-excel')
    } finally {
      vi.useRealTimers()
    }

    const bytes = await readBlobBytes(capturedBlob as Blob)
    const workbook = XLSX.read(new Uint8Array(bytes), { type: 'array' })
    expect(workbook.SheetNames[0]).toBe('Scores')
    const sheet = workbook.Sheets[workbook.SheetNames[0]]
    expect(XLSX.utils.sheet_to_json(sheet, { header: 1 })).toEqual([
      ['ColumnA', 'ColumnB'],
      ['alpha', 7],
    ])
    expect(clickSpy).toHaveBeenCalledTimes(1)
  })

  it('replaces invalid Excel sheet name characters with underscore and truncates to 31 chars', async () => {
    let capturedBlob: Blob | undefined
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn((blob: Blob) => {
        capturedBlob = blob
        return 'blob:invalid-sheet'
      }),
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)

    expect(() => downloadExcel([['H']], 'bad-sheet.xlsx', 'A/B:C*D?E[F]G\\H-I')).not.toThrow()
    const bytes = await readBlobBytes(capturedBlob as Blob)
    const workbook = XLSX.read(new Uint8Array(bytes), { type: 'array' })
    expect(workbook.SheetNames[0]).toBe('A_B_C_D_E_F_G_H-I')
    expect(workbook.SheetNames[0]).not.toMatch(/[:\\/?*[\]]/)

    capturedBlob = undefined
    downloadExcel(
      [['H']],
      'long.xlsx',
      'Sheet/Name:With?Bad*Chars[And]More\\ThatExceedsLimit',
    )
    const bytes2 = await readBlobBytes(capturedBlob as unknown as Blob)
    const workbook2 = XLSX.read(new Uint8Array(bytes2), { type: 'array' })
    expect(workbook2.SheetNames[0]).toBe('Sheet_Name_With_Bad_Chars_And_M')
    expect(workbook2.SheetNames[0].length).toBe(31)
  })

  it('uses default sheet name and does not throw when createObjectURL is unavailable', () => {
    Reflect.deleteProperty(URL, 'createObjectURL')
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined)

    expect(() => downloadExcel([['A'], [1]], 'plain.xlsx')).not.toThrow()
    expect(clickSpy).not.toHaveBeenCalled()
  })

  it('accepts custom sheet names longer than 31 characters safely', () => {
    const createObjectURL = vi.fn(() => 'blob:mock-long-sheet')
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    })
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined)

    expect(() =>
      downloadExcel([['A'], [1]], 'long-sheet.xlsx', 'VeryLongSheetNameThatExceedsThirtyOneCharacters'),
    ).not.toThrow()
    expect(clickSpy).toHaveBeenCalledTimes(1)
  })
})
