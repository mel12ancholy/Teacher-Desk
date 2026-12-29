export type AppRole = 'admin' | 'class_teacher' | 'teacher'

export interface PageAccessItem {
  role: string
  page_path: string
  is_visible: boolean
}

export interface PageAccessConfigItem extends PageAccessItem {
  id: number
  updated_at: string
}

export interface PageAccessBatchUpdate {
  configs: PageAccessItem[]
}

export interface PageAccessRow {
  path: string
  titleKey: string
  inMenu: boolean
  adminOnly: boolean
  admin: boolean
  class_teacher: boolean
  teacher: boolean
}
