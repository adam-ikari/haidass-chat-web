export interface AttachmentMeta {
  id: string
  name: string
  type: string
  size: number
  createdAt: number
}

interface StoredAttachment extends AttachmentMeta {
  blob: Blob
}

const DB_NAME = 'haidass-attachments-v1'
const DB_VERSION = 1
const STORE = 'attachments'
export const MAX_ATTACHMENT_BYTES = 12 * 1024 * 1024
export const MAX_ATTACHMENTS = 4

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'))
  })
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'))
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })
}

function newAttachmentId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/** Validate and store an image attachment in IndexedDB; returns metadata only. */
export async function saveAttachment(file: File): Promise<AttachmentMeta> {
  if (!file.type.startsWith('image/')) throw new Error('not an image')
  if (file.size <= 0) throw new Error('empty image')
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error('image too large')
  const meta: AttachmentMeta = {
    id: newAttachmentId(),
    name: file.name || 'image',
    type: file.type,
    size: file.size,
    createdAt: Date.now(),
  }
  const db = await openDb()
  const tx = db.transaction(STORE, 'readwrite')
  tx.objectStore(STORE).put({ ...meta, blob: file } satisfies StoredAttachment)
  await txDone(tx)
  db.close()
  return meta
}

export async function loadAttachmentBlob(id: string): Promise<Blob | null> {
  try {
    const db = await openDb()
    const tx = db.transaction(STORE, 'readonly')
    const item = await reqToPromise(tx.objectStore(STORE).get(id) as IDBRequest<StoredAttachment | undefined>)
    db.close()
    return item?.blob ?? null
  } catch {
    return null
  }
}

export async function deleteAttachment(id: string): Promise<void> {
  try {
    const db = await openDb()
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(id)
    await txDone(tx)
    db.close()
  } catch {
    // ignore missing DB
  }
}

export async function clearAttachments(): Promise<void> {
  try {
    const db = await openDb()
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).clear()
    await txDone(tx)
    db.close()
  } catch {
    // ignore missing DB
  }
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
