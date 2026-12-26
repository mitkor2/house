'use client'
import { useId, useState } from 'react'
import { Button, Card, Notice } from '@/components/ui'
import type { InspectionContext, Room } from '@/domain/checklist/types'
import { activeKinds, generateRooms, initialSetup, MAX_PER_KIND, roomKindName } from '@/domain/checklist/rooms'
import { CONSTRUCTION_LABEL, PROPERTY_LABEL, STAGE_LABEL } from '@/domain/labels'
import { useCtx } from './ctx'
import { Icon } from '@/components/icons'
import { Options } from './inputs'
import { PlanCard } from './plan'

function Choice<T extends string>({ label, options, value, onChange, columns }: { label: string; options: Record<T, string>; value: T; onChange: (v: T) => void; columns?: string }) {
  const id = useId()
  return (
    <div className="space-y-1.5">
      <p id={id} className="font-semibold text-navy">{label}</p>
      <Options labelledBy={id} options={(Object.entries(options) as [T, string][]).map(([v, l]) => ({ value: v, label: l }))} selected={[value]} onPick={onChange} columns={columns} />
    </div>
  )
}
function Counter({ label, value, onChange, min = 0, max }: { label: string; value: number; onChange: (n: number) => void; min?: number; max: number }) {
  const btn = 'grid size-12 place-items-center rounded-md border border-navy bg-white text-navy disabled:opacity-40'
  return (
    <div role="group" aria-label={label} className="flex min-h-14 items-center justify-between gap-3 border-b border-line py-1 last:border-0">
      <span className="font-semibold text-navy">{label}</span>
      <span className="flex items-center gap-1">
        <button type="button" className={btn} disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`${label}: по-малко`}><Icon name="minus" /></button>
        <output className="w-10 text-center text-lg font-bold text-navy">{value}</output>
        <button type="button" className={btn} disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`${label}: повече`}><Icon name="plus" /></button>
      </span>
    </div>
  )
}
const YES_NO = { yes: 'Да', no: 'Не' }
const yn = (b: boolean) => (b ? 'yes' : 'no')

function ContextFields({ c, set, terrace }: { c: InspectionContext; set: (p: Partial<InspectionContext>) => void; terrace: boolean }) {
  return (
    <div className="space-y-5">
      <Choice label="Вид имот" options={PROPERTY_LABEL} value={c.propertyType} onChange={(propertyType) => set({ propertyType })} />
      <Choice label="Строителство" options={{ old: 'Старо', new: 'Ново' } satisfies Record<keyof typeof STAGE_LABEL, string>} value={c.stage} onChange={(stage) => set({ stage })} />
      <Choice label="Конструкция" options={CONSTRUCTION_LABEL} value={c.construction} onChange={(construction) => set({ construction })} columns="grid-cols-3" />
      {c.propertyType === 'apartment' && <Counter label="Етаж" value={c.floor ?? 0} min={-5} max={100} onChange={(floor) => set({ floor })} />}
      {c.propertyType === 'apartment' && c.floor === null && <p className="text-sm">Етажът не е посочен. Изберете го с плюс.</p>}
      {terrace && <Choice label="Тераса: приблизителна кота" options={{ no: 'Под 20 м', yes: 'Над 20 м' }} value={yn(c.above20m)} onChange={(v) => set({ above20m: v === 'yes' })} />}
      <div className="grid grid-cols-2 gap-3">
        <Choice label="Газ" options={YES_NO} value={yn(c.hasGas)} onChange={(v) => set({ hasGas: v === 'yes' })} />
        <Choice label="Има чертеж" options={YES_NO} value={yn(c.hasPlan)} onChange={(v) => set({ hasPlan: v === 'yes' })} />
      </div>
    </div>
  )
}

/** First screen of a visit. Everything is prefilled from the request; the engineer confirms. */
export function Setup() {
  const { state, actions, run, readOnly } = useCtx()
  const [context, setContext] = useState(state.context)
  const [setup, setSetup] = useState(() => initialSetup(state.rooms))
  const [busy, setBusy] = useState(false)
  const kinds = activeKinds(state.checklist, setup)
  const total = kinds.reduce((n, k) => n + (setup.counts[k] ?? 0), 0)
  const count = (kind: string, n: number) => setSetup((s) => ({ ...s, counts: { ...s.counts, [kind]: n } }))
  const row = (kind: string) => kinds.includes(kind) && <Counter key={kind} label={roomKindName(state.checklist, kind)} value={setup.counts[kind] ?? 0} max={MAX_PER_KIND} onChange={(n) => count(kind, n)} />
  const known = ['kitchen', 'living', 'kitchen_living', 'bathroom', 'toilet', 'bath_toilet']
  async function confirm() {
    setBusy(true)
    const rooms: Room[] = generateRooms(state.checklist, setup, state.rooms, () => crypto.randomUUID())
    await run(actions.confirmSetup(context.propertyType === 'house' ? { ...context, floor: null } : context, rooms))
    setBusy(false)
  }
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 pb-28">
      <div>
        <h1 className="text-2xl">Потвърдете имота</h1>
        <p>Въпросите се подреждат според тези отговори.</p>
      </div>
      <fieldset disabled={readOnly} className="grid items-start gap-4 md:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="text-lg">Имот</h2>
          <ContextFields c={context} set={(p) => setContext((c) => ({ ...c, ...p }))} terrace={(setup.counts.terrace ?? 0) > 0} />
        </Card>
        <Card className="space-y-5">
          <h2 className="text-lg">Помещения</h2>
          <div>
            <Choice label="Кухня и всекидневна" options={{ separate: 'Отделни', joined: 'Обединени' }} value={setup.kitchenLiving ? 'joined' : 'separate'} onChange={(v) => setSetup((s) => ({ ...s, kitchenLiving: v === 'joined', counts: { ...s.counts, ...(v === 'joined' ? { kitchen_living: s.counts.kitchen_living || 1 } : { kitchen: s.counts.kitchen ?? 1, living: s.counts.living ?? 1 }) } }))} />
            {row('kitchen')}{row('living')}{row('kitchen_living')}
          </div>
          <div>
            <Choice label="Баня и тоалетна" options={{ together: 'Заедно', separate: 'Отделни' }} value={setup.bathToilet ? 'together' : 'separate'} onChange={(v) => setSetup((s) => ({ ...s, bathToilet: v === 'together', counts: { ...s.counts, ...(v === 'together' ? { bath_toilet: s.counts.bath_toilet || 1 } : { bathroom: s.counts.bathroom || 1, toilet: s.counts.toilet || 1 }) } }))} />
            {row('bath_toilet')}{row('bathroom')}{row('toilet')}
          </div>
          <div>
            <p className="font-semibold text-navy">Останалите</p>
            {kinds.filter((k) => !known.includes(k)).map(row)}
          </div>
        </Card>
      </fieldset>
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto max-w-xl"><Button className="w-full" disabled={busy || readOnly || total === 0} onClick={() => void confirm()}>{total === 0 ? 'Добавете помещение' : `Започни с ${total} ${total === 1 ? 'помещение' : 'помещения'}`}</Button></div>
      </div>
    </div>
  )
}

/** Corrections later in the visit. Rooms are changed from the room list. */
export function PropertyScreen() {
  const { state, actions, run, readOnly, go, notify } = useCtx()
  const [context, setContext] = useState(state.context)
  const save = async () => {
    const ok = await run(actions.confirmSetup(context.propertyType === 'house' ? { ...context, floor: null } : context, state.rooms).then(() => true))
    if (ok) { notify('Данните за имота са записани.'); go('') }
  }
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <h1 className="text-2xl">Данни за имота</h1>
      <Notice>Ако промяната скрие въпрос, отговорът му се пази, но не влиза в доклада.</Notice>
      <Card><fieldset disabled={readOnly}><ContextFields c={context} set={(p) => setContext((c) => ({ ...c, ...p }))} terrace={state.rooms.some((r) => r.kind === 'terrace')} /></fieldset></Card>
      <PlanCard />
      {!readOnly && <Button className="w-full" onClick={() => void save()}>Запиши</Button>}
    </div>
  )
}
