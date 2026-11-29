export type ScanAction = 'check' | 'sell' | 'claim' | 'replace'

export interface Customer {
  name: string
  phone: string
  address: string
}

export interface ScanPayload {
  code: string
  action: ScanAction
  latitude?: number
  longitude?: number
  replacementForCode?: string
  clientEventId: string
  occurredAt: string
  note?: string
  customer?: Customer
}

export interface QueuedEvent extends ScanPayload {
  queuedAt: string
  lastOutcome?: string
  attempts: number
}

export interface Product {
  code?: string
  name?: string
  productName?: string
  category?: string
  model?: string
  stock?: number
  quantity?: number
  [key: string]: unknown
}

export interface ScanHistoryItem {
  code?: string
  action?: string
  status?: string
  createdAt?: string
  occurredAt?: string
  note?: string
  customer?: Customer
  [key: string]: unknown
}
