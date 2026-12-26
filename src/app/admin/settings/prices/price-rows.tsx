'use client'
import { useState } from 'react'
import { Button, cx, inputClass } from '@/components/ui'
import { grossFromNet } from '@/domain/pricing'
import { formatEuro, parseScaled } from '@/domain/units'

type Row = { type: string; over: string; upTo: string; net: string }
export function PriceRows({ rows: initial, vatRateBp }: { rows: Row[]; vatRateBp: number }) {
  const [rows, setRows] = useState(initial.map((r, i) => ({ ...r, id: i })))
  const [next, setNext] = useState(initial.length)
  const set = (id: number, p: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...p } : r)))
  const small = cx(inputClass, 'min-w-0')
  return (
    <div className="space-y-4">
      {!rows.length && <p>Няма цени. На сайта пише „По запитване“.</p>}
      {rows.map((r, i) => {
        const net = parseScaled(r.net, 2)
        const name = `Ред ${i + 1}`
        return (
          <div key={r.id} role="group" aria-label={name} className="grid grid-cols-2 items-end gap-3 border-b border-line pb-4 sm:grid-cols-[1.3fr_1fr_1fr_1fr_1fr_auto]">
            <label className="col-span-2 text-sm sm:col-span-1">Вид<select name="propertyType" value={r.type} onChange={(e) => set(r.id, { type: e.target.value })} className={small}><option value="apartment">Апартамент</option><option value="house">Къща</option></select></label>
            <label className="text-sm">Над, кв.м<input name="over" inputMode="decimal" value={r.over} onChange={(e) => set(r.id, { over: e.target.value })} className={small} /></label>
            <label className="text-sm">До, кв.м вкл.<input name="upTo" inputMode="decimal" value={r.upTo} onChange={(e) => set(r.id, { upTo: e.target.value })} className={small} /></label>
            <label className="text-sm">Без ДДС, €<input name="net" inputMode="decimal" value={r.net} onChange={(e) => set(r.id, { net: e.target.value })} className={small} /></label>
            <p className="text-sm">С ДДС<span className="flex min-h-12 items-center text-base font-semibold text-navy">{net ? formatEuro(grossFromNet(net, vatRateBp)) : 'няма'}</span></p>
            <Button variant="quiet" className="col-span-2 sm:col-span-1" onClick={() => setRows((all) => all.filter((x) => x.id !== r.id))} aria-label={`Махнете ред ${i + 1}`}>Махнете</Button>
          </div>
        )
      })}
      <Button variant="secondary" onClick={() => { setRows((all) => [...all, { type: 'apartment', over: '', upTo: '', net: '', id: next }]); setNext(next + 1) }}>Добавете ред</Button>
    </div>
  )
}
