import * as XLSX from 'xlsx'

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

function readFileBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (result !== null && typeof result !== 'string') {
        resolve(result)
      } else {
        reject(new Error('Failed to read Excel file'))
      }
    }
    reader.onerror = () => {
      reject(reader.error ?? new Error('Failed to read Excel file'))
    }
    reader.readAsArrayBuffer(file)
  })
}

/**
 * Reads the first worksheet of an Excel/CSV-compatible file into row objects.
 * Missing cells are filled with `''` via `sheet_to_json` `defval`. Note: date cells may come back
 * as Excel serial numbers or formatted strings depending on the cell type; normalize explicitly.
 */
export async function readExcelRows(
  file: File,
): Promise<Record<string, unknown>[]> {
  const buffer = await readFileBuffer(file)
  const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' })
  const firstSheetName = workbook.SheetNames[0]
  if (!firstSheetName) {
    return []
  }
  const sheet = workbook.Sheets[firstSheetName]
  if (!sheet) {
    return []
  }
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
}

/**
 * Builds a single-sheet `.xlsx` workbook from a 2D array and triggers a browser download.
 * Sheet names replace Excel-invalid characters (`: \ / ? * [ ]`) with `_` and are truncated to 31 chars.
 * Object URLs are revoked after a 1000ms delay so browsers finish starting the download.
 * Callers in non-DOM environments are no-ops.
 */
export function downloadExcel(
  rows: unknown[][],
  filename: string,
  sheetName = 'Sheet1',
): void {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return
  }

  const worksheet = XLSX.utils.aoa_to_sheet(rows)
  const workbook = XLSX.utils.book_new()
  const normalizedSheetName =
    sheetName
      .trim()
      .replace(/[:\\/?*[\]]/g, '_')
      .slice(0, 31) || 'Sheet1'
  XLSX.utils.book_append_sheet(workbook, worksheet, normalizedSheetName)

  const bytes: ArrayBuffer = XLSX.write(workbook, {
    bookType: 'xlsx',
    type: 'array',
  })
  const blob = new Blob([bytes], { type: XLSX_MIME })
  const url = URL.createObjectURL(blob)

  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  try {
    anchor.click()
  } finally {
    anchor.remove()
    setTimeout(() => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url)
      }
    }, 1000)
  }
}
