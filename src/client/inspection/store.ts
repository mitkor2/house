'use client'
import { useCallback, useContext, useMemo, useSyncExternalStore } from 'react'
import { EngineContext } from './offline-root'
import type { InspectionActions, UseInspection } from './types'

const none = { state: null, error: null }

/** Local-first state of one inspection. Works under src/app/engineer/layout.tsx, which provides the signed-in person's engine. */
export const useInspection: UseInspection = (id) => {
  const engine = useContext(EngineContext)
  const { state, error } = useSyncExternalStore(
    useCallback((listener) => engine?.subscribe(id, listener) ?? (() => {}), [engine, id]),
    () => engine?.snapshot(id) ?? none,
    () => none,
  )
  const actions = useMemo<InspectionActions>(() => {
    const e = () => {
      if (!engine) throw new Error('useInspection needs OfflineRoot')
      return engine
    }
    return {
      confirmSetup: async (context, rooms) => e().confirmSetup(id, context, rooms),
      addRoom: async (kind, name) => e().addRoom(id, kind, name),
      renameRoom: async (roomId, name) => e().renameRoom(id, roomId, name),
      removeRoom: async (roomId) => e().removeRoom(id, roomId),
      setAnswer: async (scope, questionKey, value) => e().setAnswer(id, scope, questionKey, value),
      setNote: async (scope, questionKey, note) => e().setNote(id, scope, questionKey, note),
      addPhotos: async (files, target) => e().addPhotos(id, files, target),
      updatePhoto: async (photoId, patch) => e().updatePhoto(id, photoId, patch),
      removePhoto: async (photoId) => e().removePhoto(id, photoId),
      createManualFinding: async (f) => e().createManualFinding(id, f),
      resolveConflict: async (conflictId, keep) => e().resolveConflict(id, conflictId, keep),
      retrySync: async () => e().retry(id),
    }
  }, [engine, id])
  return { state, actions, error }
}
