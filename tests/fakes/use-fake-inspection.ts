'use client'
import { useMemo, useState } from 'react'
import raw from '../../checklist.json'
import type { InspectionActions, InspectionState, LocalPhoto, UseInspection } from '@/client/inspection/types'
import type { Checklist, Room } from '@/domain/checklist/types'

/** In-memory stand-in for the offline store. Development and browser tests only. */
export type FakeOptions = { ready?: boolean; save?: 'waiting' | 'error'; conflict?: boolean; status?: InspectionState['status']; failing?: boolean }

export function fakeChecklist(): Checklist {
  const c = structuredClone(raw) as unknown as Checklist
  c.rooms.storage!.approved = true
  return c
}
export const FAKE_ROOMS: Room[] = [
  ['corridor', 'Коридор'], ['kitchen_living', 'Кухня с всекидневна'], ['bedroom', 'Спалня 1'], ['bedroom', 'Спалня 2'], ['bath_toilet', 'Баня с тоалетна'], ['toilet', 'Тоалетна'], ['terrace', 'Тераса'],
].map(([kind, name], i) => ({ id: `00000000-0000-4000-8000-00000000000${i}`, kind: kind!, name: name!, sortOrder: i }))

export function fakeState(o: FakeOptions = {}): InspectionState {
  return {
    id: 'fake', requestNumber: 'HC-2026-0001', status: o.status ?? 'in_progress', returnNote: o.status === 'returned' ? 'Добавете снимка на таблото и проверете височината в коридора.' : null,
    address: 'София, кв. Примерен, ул. Измислена 1', checklist: fakeChecklist(), packageLevel: 'detailed',
    context: { propertyType: 'apartment', stage: 'old', construction: 'panel', floor: 3, above20m: false, hasGas: false, hasPlan: false },
    setupConfirmed: !!o.ready, rooms: o.ready ? FAKE_ROOMS : [], answers: o.conflict ? [{ scope: 'general', questionKey: 'rcd', value: { t: 'check', v: 'yes' } }] : [], photos: [], looseNotes: [],
    conflicts: o.conflict ? [{ id: 'c1', scope: 'general', questionKey: 'rcd', mine: { value: { t: 'check', v: 'yes' }, note: null }, theirs: { value: { t: 'check', v: 'no' }, note: 'Няма ДТЗ в таблото', answeredAt: '2026-12-26T08:15:00Z' } }] : [],
    save: o.save === 'waiting' ? { kind: 'waiting', count: 12 } : o.save === 'error' ? { kind: 'error', count: 3, message: 'Сървърът не отговаря.' } : { kind: 'saved' },
    online: o.save !== 'waiting',
  }
}

export const makeFakeHook = (o: FakeOptions): UseInspection => () => {
   
  const [state, setState] = useState<InspectionState>(() => fakeState(o))
   
  const actions = useMemo<InspectionActions>(() => {
    const patch = (fn: (s: InspectionState) => Partial<InspectionState>) => setState((s) => ({ ...s, ...fn(s) }))
    const upsert = (scope: string, questionKey: string, p: object) => patch((s) => {
      const old = s.answers.find((a) => a.scope === scope && a.questionKey === questionKey)
      const next = { scope, questionKey, value: null, note: null, ...old, ...p } as unknown as InspectionState['answers'][number]
      return { answers: [...s.answers.filter((a) => a !== old), next] }
    })
    return {
      confirmSetup: async (context, rooms) => patch(() => ({ context, rooms, setupConfirmed: true })),
      addRoom: async (kind, name) => { const room = { id: crypto.randomUUID(), kind, name, sortOrder: Date.now() }; patch((s) => ({ rooms: [...s.rooms, room] })); return room },
      renameRoom: async (id, name) => patch((s) => ({ rooms: s.rooms.map((r) => (r.id === id ? { ...r, name } : r)) })),
      removeRoom: async (id) => patch((s) => ({ rooms: s.rooms.filter((r) => r.id !== id) })),
      setAnswer: async (scope, key, value) => {
        if (o.failing) throw new Error('quota')
        // Like a slow device: the state arrives a little after the tap.
        await new Promise((r) => setTimeout(r, 60))
        upsert(scope, key, { value })
      },
      setNote: async (scope, key, note) => upsert(scope, key, { note }),
      addPhotos: async (files, t) => {
        const added: LocalPhoto[] = files.map((f) => ({ id: crypto.randomUUID(), scope: t.scope, questionKey: t.questionKey ?? null, entryId: t.entryId ?? null, kind: t.kind ?? 'photo', caption: null, annotations: [], url: URL.createObjectURL(f), uploaded: false }))
        patch((s) => ({ photos: [...s.photos, ...added] }))
        return added
      },
      updatePhoto: async (id, p) => patch((s) => ({ photos: s.photos.map((x) => (x.id === id ? { ...x, ...p } : x)) })),
      removePhoto: async (id) => patch((s) => ({ photos: s.photos.filter((x) => x.id !== id) })),
      createManualFinding: async (f) => { (window as unknown as { fakeFindings: unknown[] }).fakeFindings = [...((window as unknown as { fakeFindings?: unknown[] }).fakeFindings ?? []), f] },
      resolveConflict: async (id, keep) => {
        patch((s) => {
          const c = s.conflicts.find((x) => x.id === id)!
          return { conflicts: s.conflicts.filter((x) => x.id !== id), answers: s.answers.map((a) => (a.scope === c.scope && a.questionKey === c.questionKey ? { ...a, value: c[keep].value!, note: c[keep].note } : a)) }
        })
      },
      retrySync: async () => patch(() => ({ save: { kind: 'saved' }, online: true })),
    }
  }, [])
  return { state, actions, error: null }
}
