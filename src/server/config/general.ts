import 'server-only'
import { audit } from '../audit'
import { db } from '../db'
import { getSetting, setSetting, type SettingKey, type SettingValue } from '../settings'
import { changedFields } from './common'

/** Saves only what differs and records which settings changed, never their values. */
export async function saveSettings(actorId: string, values: { [K in SettingKey]?: SettingValue<K> }) {
  await db.$transaction(async (tx) => {
    const keys = Object.keys(values) as SettingKey[]
    const before = Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await getSetting(k, tx)])))
    for (const k of changedFields(before, values) as SettingKey[]) {
      await setSetting(k, values[k] as never, tx)
      await audit({ actorId, action: 'setting.update', entity: 'setting', entityId: k }, tx)
    }
  })
}
