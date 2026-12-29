export interface OperationLog {
  id: number
  user_id: number | null
  username: string | null
  action: string
  target_type: string
  target_id: number | null
  target_name: string | null
  details: string | null
  ip_address: string | null
  user_agent?: string | null
  result: string
  created_at: string
}

export interface OperationLogListResponse {
  total: number
  data: OperationLog[]
}

export interface LogStatsResponse {
  total: number
  today: number
  action_stats?: Array<{ action: string; count: number }>
  target_stats?: Array<{ type: string; count: number }>
}

export interface LogFilters {
  action: string
  target_type: string
  start_date: string
  end_date: string
}

export interface LogQueryParams {
  page: number
  page_size: number
  action?: string
  target_type?: string
  start_date?: string
  end_date?: string
}
