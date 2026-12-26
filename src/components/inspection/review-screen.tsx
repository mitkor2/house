'use client'
import { buttonClass, Card, Notice } from '@/components/ui'
import type { MissingItem } from '@/domain/checklist/completeness'
import type { VisibleScope } from '@/domain/checklist/visibility'
import type { Draft } from './ctx'
import { useCtx } from './ctx'
import { Icon } from '@/components/icons'
import { scopeHash } from './route'

/** Everything here is computed on the device, so it works without a connection. */
export function ReviewScreen({ scopes, open, badDrafts }: { scopes: VisibleScope[]; open: MissingItem[]; badDrafts: [string, Draft][] }) {
  const { state, go } = useCtx()
  const waiting = state.save.kind === 'saved' ? 0 : state.save.count
  const row = 'flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left text-navy'
  const ready = state.online && !waiting
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 pb-10">
      <div>
        <h1 className="text-2xl">Преглед преди предаване</h1>
        <p>{open.length ? `Остават ${open.length}. Докоснете ред, за да го попълните.` : 'Всички задължителни въпроси имат отговор.'}</p>
      </div>
      {badDrafts.length > 0 && (
        <Card className="!border-sev-red !p-4">
          <h2 className="text-lg">Незаписани числа</h2>
          <ul className="divide-y divide-line">
            {badDrafts.map(([id, d]) => { const [scope, key] = id.split('|'); return <li key={id}><button type="button" className={row} onClick={() => go(scopeHash(scope!, key))}><span>{scopes.find((s) => s.scope === scope)?.title}: {d.label} „{d.text}“</span><Icon name="next" /></button></li> })}
          </ul>
        </Card>
      )}
      {scopes.map((s) => {
        const mine = open.filter((m) => m.scope === s.scope)
        if (!mine.length) return null
        return (
          <Card key={s.scope} className="!p-4">
            <h2 className="text-lg">{s.title} <span className="text-base font-normal text-ink">({mine.length})</span></h2>
            <ul className="divide-y divide-line">
              {mine.map((m) => <li key={`${m.questionKey}-${m.label}`}><button type="button" className={row} onClick={() => go(scopeHash(m.scope, m.questionKey))}><span className="[overflow-wrap:anywhere]">{m.label}</span><Icon name="next" /></button></li>)}
            </ul>
          </Card>
        )
      })}
      <Card className="space-y-3 !p-4">
        <h2 className="text-lg">Констатации и предаване</h2>
        <p>Там потвърждавате нивото на всяка констатация и предавате огледа. Нужна е връзка с интернет.</p>
        {state.conflicts.length > 0 && <Notice tone="error">Първо изберете верните отговори от двете устройства.</Notice>}
        {!state.online ? <Notice tone="warn">В момента няма връзка. Всичко е запазено на устройството.</Notice> : waiting > 0 && <Notice tone="warn">Чакат изпращане: {waiting}. Изчакайте да се появи „Записано“.</Notice>}
        {ready && !state.conflicts.length
          ? <a href={`/engineer/inspections/${state.id}/findings`} className={buttonClass('primary', 'w-full')}>Към констатациите<Icon name="next" className="size-4" /></a>
          : <span aria-disabled="true" role="link" className={buttonClass('primary', 'w-full opacity-50')}>Към констатациите</span>}
      </Card>
    </div>
  )
}
