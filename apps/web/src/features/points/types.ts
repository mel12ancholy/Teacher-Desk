import type { BadgeVariant } from '@teacher-desk/ui'

export interface ClassItem {
  id: number
  name: string
  grade?: string | number | null
}

export interface StudentItem {
  id: number
  name: string
  class_id: number
  class_name?: string | null
  student_no?: string | null
}

export interface StudentListResponse {
  total: number
  data: StudentItem[]
}

export interface PointRankingItem {
  student_id: number
  student_name: string
  class_name: string
  total_points: number
  rank: number
}

export interface PointStats {
  total_students: number
  active_students: number
  total_points_distributed: number
  total_points_exchanged: number
  top_students?: PointRankingItem[]
}

export interface PointRule {
  id: number
  name: string
  description?: string | null
  category: string
  points: number
  condition_type: string
  condition_value?: string | null
  is_active: boolean
  created_at?: string
}

export interface PointRuleCreateBody {
  name: string
  description?: string | null
  category: string
  points: number
  condition_type: string
  condition_value?: string | null
}

export interface PointRuleUpdateBody {
  name?: string
  description?: string | null
  category?: string
  points?: number
  condition_type?: string
  condition_value?: string | null
  is_active?: boolean
}

export interface PointItem {
  id: number
  name: string
  description?: string | null
  item_type: string
  points_cost: number
  stock: number
  image_url?: string | null
  is_active: boolean
  created_at?: string
}

export interface PointItemCreateBody {
  name: string
  description?: string | null
  item_type: string
  points_cost: number
  stock?: number
  image_url?: string | null
}

export interface PointItemUpdateBody {
  name?: string
  description?: string | null
  item_type?: string
  points_cost?: number
  stock?: number
  image_url?: string | null
  is_active?: boolean
}

export interface PointExchangeItem {
  id: number
  student_id: number
  item_id: number
  points_spent: number
  quantity: number
  status: string
  exchange_time: string
  pickup_time?: string | null
  operator_name?: string | null
  remark?: string | null
  student_name?: string | null
  item_name?: string | null
}

export interface PointExchangeListResponse {
  total: number
  data: PointExchangeItem[]
}

export interface PointAddRequest {
  student_id: number
  points: number
  description: string
  source_type?: string
  source_id?: number | null
  rule_id?: number | null
}

export interface PointExchangeRequest {
  item_id: number
  quantity?: number
  student_id?: number
}

export interface StudentPointAccount {
  id: number
  student_id: number
  total_points: number
  available_points: number
  total_earned: number
  total_spent: number
  student_name?: string | null
  class_name?: string | null
}

export interface PointRecordItem {
  id: number
  student_id: number
  rule_id?: number | null
  points: number
  balance_after: number
  source_type: string
  source_id?: number | null
  description?: string | null
  operator_name?: string | null
  created_at: string
}

export interface PointRecordListResponse {
  total: number
  data: PointRecordItem[]
}

export interface ExchangeStatusMeta {
  labelKey: string
  variant: BadgeVariant
}
