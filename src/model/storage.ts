import { decodeProject, encodeProject } from './serialization'
import type { Project } from './project'

const DATABASE = 'glyph-studio'
const STORE = 'projects'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  })
}

export async function restoreProject(): Promise<Project | null> {
  const database = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(STORE).objectStore(STORE).get('current')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        try { resolve(typeof request.result === 'string' ? decodeProject(request.result) : null) }
        catch (error) { reject(error) }
      }
    })
  } finally { database.close() }
}

export async function saveProject(project: Project) {
  const database = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      transaction.onerror = () => reject(transaction.error)
      transaction.objectStore(STORE).put(encodeProject(project, false), 'current')
    })
  } finally { database.close() }
}
