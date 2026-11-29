import { enqueueEvent, listQueuedEvents, removeQueuedEvent, updateQueuedEvent } from './db'
import type { Customer, Product, QueuedEvent, ScanAction, ScanHistoryItem, ScanPayload } from './types'

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  })
  const body = await response.json().catch(() => ({})) as {
    success?: boolean
    data?: T
    message?: unknown
    error?: { message?: unknown } | string
  }
  if (!response.ok || body.success === false) {
    const errorMessage = typeof body.error === 'object' && body.error !== null
      ? body.error.message
      : body.error
    throw new ApiError(
      typeof errorMessage === 'string'
        ? errorMessage
        : typeof body.message === 'string' ? body.message : `Request failed (${response.status})`,
      response.status,
    )
  }
  return body.data as T
}

export const api = {
  login(name: string, phone: string) {
    return request<{ worker?: { name?: string }; name?: string }>('/api/worker/login', {
      method: 'POST',
      body: JSON.stringify({ name, phone }),
    })
  },
  catalog() {
    return request<Product[] | { data?: Product[]; items?: Product[]; catalog?: Product[] }>('/api/worker/catalog')
  },
  history(cursor?: string, limit = 20) {
    const query = new URLSearchParams({ limit: String(limit) })
    if (cursor) query.set('cursor', cursor)
    return request<ScanHistoryItem[] | {
      data?: ScanHistoryItem[]
      items?: ScanHistoryItem[]
      nextCursor?: string | null
      hasMore?: boolean
    }>(
      `/api/worker/my-scans?${query}`,
    )
  },
  submitScan(payload: ScanPayload) {
    return request<unknown>('/api/worker/scan', { method: 'POST', body: JSON.stringify(payload) })
  },
}

export function extractProducts(result: Product[] | { data?: Product[]; items?: Product[]; catalog?: Product[] }) {
  return Array.isArray(result) ? result : result.data ?? result.items ?? result.catalog ?? []
}

export function extractHistory(result: ScanHistoryItem[] | {
  data?: ScanHistoryItem[]
  items?: ScanHistoryItem[]
  nextCursor?: string | null
  hasMore?: boolean
}) {
  return Array.isArray(result)
    ? { items: result, nextCursor: null }
    : {
      items: result.data ?? result.items ?? [],
      nextCursor: result.hasMore === false ? null : result.nextCursor ?? null,
    }
}

export async function submitOrQueue(
  action: ScanAction,
  code: string,
  extra: { note?: string; customer?: Customer; replacementForCode?: string } = {},
  location?: { latitude: number; longitude: number },
) {
  const payload: ScanPayload = {
    code: code.trim(),
    action,
    ...extra,
    ...location,
    clientEventId: crypto.randomUUID(),
    occurredAt: new Date().toISOString(),
  }
  try {
    if (!navigator.onLine) throw new TypeError('offline')
    const response = await api.submitScan(payload)
    return { queued: false, response }
  } catch (error) {
    if (error instanceof ApiError) throw error
    const queued: QueuedEvent = { ...payload, queuedAt: new Date().toISOString(), attempts: 0 }
    await enqueueEvent(queued)
    return { queued: true }
  }
}

function outcomeFor(response: unknown, id: string): { accepted: boolean; message: string } {
  if (!response || typeof response !== 'object') return { accepted: false, message: 'Server did not return an action outcome' }
  const data = response as Record<string, unknown>
  const outcomes = Array.isArray(data.outcomes) ? data.outcomes : Array.isArray(data.results) ? data.results : []
  const matchingEntry = outcomes.find((item) => item && typeof item === 'object' &&
    ((item as Record<string, unknown>).clientEventId === id ||
      (item as Record<string, unknown>).eventId === id ||
      (item as Record<string, unknown>).event_id === id ||
      (item as Record<string, unknown>).id === id)) as Record<string, unknown> | undefined
  const entry = matchingEntry ?? (outcomes.length === 1 ? outcomes[0] as Record<string, unknown> : undefined)
  if (outcomes.length > 0 && !entry) {
    return { accepted: false, message: 'Server response did not include this action' }
  }
  const result = entry ?? data
  const status = String(result.status ?? result.outcome ?? '').toLowerCase()
  const rejected = result.success === false || result.accepted === false ||
    ['rejected', 'failed', 'invalid', 'error'].includes(status)
  const message = String(result.message ?? result.error ?? result.reason ?? (rejected ? 'Server rejected this event' : 'Synced'))
  const accepted = result.success === true || result.accepted === true ||
    ['accepted', 'synced', 'success', 'ok'].includes(status)
  return { accepted: accepted && !rejected, message: accepted ? 'Synced' : message === 'Synced' ? 'Server did not confirm this action' : message }
}

let replaying = false

export async function replayQueue() {
  if (replaying || !navigator.onLine) return { synced: 0, pending: (await listQueuedEvents()).length }
  replaying = true
  let synced = 0
  try {
    const events = await listQueuedEvents()
    for (const event of events) {
      try {
        const response = await api.submitScan({
          code: event.code,
          action: event.action,
          latitude: event.latitude,
          longitude: event.longitude,
          replacementForCode: event.replacementForCode,
          clientEventId: event.clientEventId,
          occurredAt: event.occurredAt,
          note: event.note,
          customer: event.customer,
        })
        const outcome = outcomeFor(response, event.clientEventId)
        if (outcome.accepted) {
          await removeQueuedEvent(event.clientEventId)
          synced += 1
        } else {
          await updateQueuedEvent({
            ...event,
            attempts: event.attempts + 1,
            lastOutcome: outcome.message,
          })
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Sync failed'
        const status = error instanceof ApiError ? `HTTP ${error.status}: ` : ''
        await updateQueuedEvent({ ...event, attempts: event.attempts + 1, lastOutcome: `${status}${message}` })
        if (!(error instanceof ApiError)) break
      }
    }
  } finally {
    replaying = false
  }
  return { synced, pending: (await listQueuedEvents()).length }
}
