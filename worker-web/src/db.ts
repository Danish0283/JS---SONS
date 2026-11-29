import { openDB } from 'idb'
import type { IDBPDatabase } from 'idb'
import type { QueuedEvent } from './types'

interface WorkerDB {
  queue: {
    key: string
    value: QueuedEvent
    indexes: { 'by-queued-at': string }
  }
}

let database: Promise<IDBPDatabase<WorkerDB>> | undefined

function getDB() {
  database ??= openDB<WorkerDB>('js-sons-worker', 1, {
    upgrade(db) {
      const store = db.createObjectStore('queue', { keyPath: 'clientEventId' })
      store.createIndex('by-queued-at', 'queuedAt')
    },
  })
  return database
}

export async function listQueuedEvents() {
  return (await getDB()).getAllFromIndex('queue', 'by-queued-at')
}

export async function enqueueEvent(event: QueuedEvent) {
  await (await getDB()).put('queue', event)
}

export async function updateQueuedEvent(event: QueuedEvent) {
  await (await getDB()).put('queue', event)
}

export async function removeQueuedEvent(id: string) {
  await (await getDB()).delete('queue', id)
}
