import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from 'idb'
import type { PhotoMeta, SyncOp } from '@/domain/sync'
import type { Base, KnownAnswer, OpenConflict } from './fold'

export type Failure = { code: string; message: string }
export type OpRow = { seq?: number; inspectionId: string; op: SyncOp; attempts: number; failure: Failure | null }
export type PhotoRow = PhotoMeta & {
  inspectionId: string
  takenAt: string
  createdAt: number
  uploaded: boolean
  /** The picture is on this device (store `blobs`). */
  local: boolean
  /** Removed here, the server does not know yet. */
  deleted: boolean
  attempts: number
  failure: Failure | null
}
export interface HouseCheckDb extends DBSchema {
  /** Last state confirmed by the server. */
  inspections: { key: string; value: Base }
  answers: { key: [string, string, string]; value: KnownAnswer & { inspectionId: string }; indexes: { inspection: string } }
  /** Changes made here and not confirmed yet, in the order they were made. */
  ops: { key: number; value: OpRow; indexes: { inspection: string } }
  photos: { key: string; value: PhotoRow; indexes: { inspection: string } }
  /** ArrayBuffer, not Blob: older Safari versions lose stored blobs. */
  blobs: { key: string; value: ArrayBuffer }
  conflicts: { key: [string, string, string]; value: OpenConflict & { inspectionId: string }; indexes: { inspection: string } }
  kv: { key: string; value: string }
}
export type Name = StoreNames<HouseCheckDb>
export type WriteTx = IDBPTransaction<HouseCheckDb, Name[], 'readwrite'>

/** One database per person: another account on the same device never opens it. */
export const databaseName = (userId: string) => `housecheck-${userId}`

export class Local {
  private db: Promise<IDBPDatabase<HouseCheckDb>> | null = null
  constructor(private userId: string) {}

  private open() {
    return (this.db ??= openDB<HouseCheckDb>(databaseName(this.userId), 1, {
      upgrade(db) {
        db.createObjectStore('inspections', { keyPath: 'id' })
        db.createObjectStore('answers', { keyPath: ['inspectionId', 'scope', 'questionKey'] }).createIndex('inspection', 'inspectionId')
        db.createObjectStore('ops', { keyPath: 'seq', autoIncrement: true }).createIndex('inspection', 'inspectionId')
        db.createObjectStore('photos', { keyPath: 'id' }).createIndex('inspection', 'inspectionId')
        db.createObjectStore('blobs')
        db.createObjectStore('conflicts', { keyPath: ['inspectionId', 'scope', 'questionKey'] }).createIndex('inspection', 'inspectionId')
        db.createObjectStore('kv')
      },
      blocking: (_cur, _next, e) => { (e.target as IDBDatabase).close(); this.db = null },
      terminated: () => { this.db = null },
    }).catch((e) => { this.db = null; throw e }))
  }
  /** iOS drops the connection when the app sleeps: reopen once. */
  private async withDb<T>(fn: (db: IDBPDatabase<HouseCheckDb>) => Promise<T>): Promise<T> {
    try {
      return await fn(await this.open())
    } catch (e) {
      if (!(e instanceof DOMException) || !['InvalidStateError', 'UnknownError'].includes(e.name)) throw e
      this.db = null
      return fn(await this.open())
    }
  }
  read<T>(fn: (db: IDBPDatabase<HouseCheckDb>) => Promise<T>) {
    return this.withDb(fn)
  }
  /** Resolves only after the data is on disk (strict durability where the browser supports it). */
  write<T>(stores: Name[], fn: (tx: WriteTx) => Promise<T>): Promise<T> {
    return this.withDb(async (db) => {
      const tx = db.transaction(stores, 'readwrite', { durability: 'strict' })
      const done = tx.done
      // Observed below; this only avoids an unhandled rejection when fn throws first.
      done.catch(() => {})
      let out: T
      try {
        out = await fn(tx)
      } catch (e) {
        try { tx.abort() } catch { /* already finished */ }
        throw tx.error ?? e
      }
      await done
      return out
    })
  }
  async close() {
    const db = this.db
    this.db = null
    ;(await db?.catch(() => null))?.close()
  }
}
export const isQuota = (e: unknown) => e instanceof DOMException && e.name === 'QuotaExceededError'
