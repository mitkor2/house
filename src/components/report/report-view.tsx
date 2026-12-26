import type { ReactNode } from 'react'
import { SEVERITY_MEANING } from '@/domain/labels'
import type { ReportFinding, ReportPhoto, ReportSnapshot } from '@/domain/report/types'
import { byRoom, companyRows, facts, firstSteps, GREEN_MEANING, isShort, NO_FINDINGS, noteRows, NOTES_INTRO, notCheckedGroups, orToFill, reportSubtitle, reportTitle, roomRows, severityWord } from '@/domain/report/view'
import { cx, Logo, Ruler, SeverityBadge } from '@/components/ui'

type PhotoUrl = (p: ReportPhoto) => string
const TILE = { red: 'bg-sev-red text-white', yellow: 'bg-sev-yellow text-navy', green: 'bg-sev-green text-white' }

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-4 space-y-3"><h2 id={`${id}-h`} className="text-xl sm:text-2xl">{title}</h2>{children}</section>
}
function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="divide-y divide-line border-y border-line">
      {rows.map(([k, v], i) => (
        <div key={i} className="py-2 sm:flex sm:gap-4"><dt className="font-semibold text-navy sm:w-52 sm:shrink-0">{k}</dt><dd className="min-w-0 whitespace-pre-line break-words">{v}</dd></div>
      ))}
    </dl>
  )
}
function Photo({ p, url, alt }: { p: ReportPhoto; url: PhotoUrl; alt: string }) {
  return (
    <figure>
      <a href={url(p)} target="_blank" rel="noreferrer">
        {/* eslint-disable-next-line @next/next/no-img-element -- private, short-lived address */}
        <img src={url(p)} alt={p.caption ?? alt} width={p.width} height={p.height} loading="lazy" className="h-auto max-h-[70vh] w-full rounded bg-warm-2 object-contain" />
      </a>
      {p.caption && <figcaption className="mt-1 text-sm">{p.caption}</figcaption>}
    </figure>
  )
}
function Finding({ f, url }: { f: ReportFinding; url: PhotoUrl }) {
  return (
    <article id={`f${f.number}`} className="scroll-mt-4 overflow-hidden rounded-card border border-line bg-white shadow-card">
      <div className={cx('px-4 py-1.5 font-semibold', TILE[f.severity])}>{severityWord(f.severity)}</div>
      <div className="space-y-3 p-4">
        <div><h3 className="break-words text-lg">{f.number}. {f.title}</h3><p className="text-sm text-sand-dark">{f.room}</p></div>
        {f.photos.length > 0 && <div className={cx('grid gap-3', f.photos.length > 1 && 'sm:grid-cols-2')}>{f.photos.map((p) => <Photo key={p.id} p={p} url={url} alt={f.title} />)}</div>}
        <p className="whitespace-pre-line break-words">{f.observed}</p>
        {f.measurement && <p><strong className="text-navy">Измерено:</strong> {f.measurement}</p>}
        {f.norm && <p><strong className="text-navy">Норма:</strong> {f.norm}</p>}
        <p className="whitespace-pre-line break-words"><strong className="text-navy">Препоръка:</strong> {f.recommendation || <em>липсва препоръка</em>}</p>
        {f.specialist && <p><strong className="text-navy">Специалист:</strong> {f.specialist}</p>}
      </div>
    </article>
  )
}

/** The report on screen: the client's page and the staff preview draw the same snapshot. */
export function ReportView({ report: s, photoUrl, actions }: { report: ReportSnapshot; photoUrl: PhotoUrl; actions?: ReactNode }) {
  const steps = firstSteps(s)
  const unchecked = notCheckedGroups(s)
  return (
    <div className="space-y-10">
      <header className="space-y-4">
        <Logo className="h-14" />
        <div><h1 className="text-2xl sm:text-3xl">{reportTitle}</h1><p className="mt-1 text-sand-dark">{reportSubtitle(s)}</p></div>
        <Ruler />
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-card bg-warm p-4 sm:grid-cols-3 sm:p-6">
          {facts(s).map(([k, v], i) => <div key={i} className={cx('min-w-0', v.length > 40 && 'col-span-2')}><dt className="text-sm">{k}</dt><dd className="whitespace-pre-line break-words font-semibold text-navy">{v}</dd></div>)}
        </dl>
        {actions}
      </header>

      <Section id="nakratko" title="Накратко">
        <ul className="grid grid-cols-3 gap-2 text-center font-semibold">
          {(['red', 'yellow', 'green'] as const).map((k) => <li key={k} className={cx('rounded-card px-1 py-4', TILE[k])}><span className="block text-3xl font-bold">{s.counts[k]}</span>{severityWord(k)}</li>)}
        </ul>
        {!s.findings.length && <p>{NO_FINDINGS}</p>}
        {s.summary && <p className="whitespace-pre-line break-words">{s.summary}</p>}
      </Section>

      {steps.length > 0 && (
        <Section id="parvo" title="Какво да направите първо">
          {steps.map((g) => (
            <div key={g.due}>
              <h3 className="mb-1">{g.due}</h3>
              <ul className="divide-y divide-line border-y border-line">{g.findings.map((f) => <li key={f.number} className="break-words py-2"><strong className="text-navy">{f.number}. {f.title}</strong> ({f.room}). {f.recommendation}</li>)}</ul>
            </div>
          ))}
        </Section>
      )}

      {s.findings.length > 0 && (
        <Section id="kade" title="Къде са констатациите">
          {s.plan && (
            <div className="relative border border-line">
              {/* eslint-disable-next-line @next/next/no-img-element -- private, short-lived address */}
              <img src={photoUrl(s.plan.photo)} alt="Чертеж на жилището" width={s.plan.photo.width} height={s.plan.photo.height} className="block h-auto w-full" />
              {s.plan.points.map((p) => {
                const f = s.findings.find((x) => x.number === p.findingNumber)
                return f && <a key={p.findingNumber} href={`#f${f.number}`} aria-label={`${severityWord(f.severity)}: ${f.number}. ${f.title}`} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }} className={cx('absolute flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white text-sm font-bold', TILE[f.severity])}>{f.number}</a>
              })}
            </div>
          )}
          <ul className="divide-y divide-line border-y border-line">
            {byRoom(s.findings).map((g) => (
              <li key={g.room} className="py-2">
                <h3 className="text-base">{g.room}</h3>
                <ul>{g.rows.map((f) => <li key={f.number}><a href={`#f${f.number}`} className="flex min-h-12 items-center justify-between gap-3 text-navy underline-offset-4 hover:underline"><span className="min-w-0 break-words">{f.number}. {f.title}</span><SeverityBadge severity={f.severity} /></a></li>)}</ul>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {s.findings.length > 0 && <Section id="konstatacii" title="Констатации и препоръки">{s.findings.map((f) => <Finding key={f.number} f={f} url={photoUrl} />)}</Section>}
      {s.notes.length > 0 && <Section id="svedenie" title="За сведение"><p>{NOTES_INTRO}</p><Rows rows={noteRows(s)} /></Section>}

      {s.rooms.length > 0 && (
        <Section id="pomeshtenia" title="По помещения">
          {s.rooms.filter((r) => !isShort(s) || r.dimensions || r.surfaces.length).map((r) => (
            <details key={r.name} className="rounded-card border border-line bg-white shadow-card">
              <summary className="min-h-12 rounded-card px-4 py-3 font-semibold text-navy transition-colors duration-150 hover:bg-warm">{r.name}{r.area && <span className="font-normal text-ink">, {r.area}</span>}</summary>
              <div className="space-y-3 px-4 pb-4">
                <Rows rows={roomRows(isShort(s) ? { ...r, windows: [], doors: [], outlets: [], other: [], surfaces: r.surfaces.filter((x) => ['Стени', 'Таван', 'Под'].includes(x.label)) } : r)} />
                {!isShort(s) && r.conclusion && <p className="whitespace-pre-line break-words"><strong className="text-navy">Извод:</strong> {r.conclusion}</p>}
              </div>
            </details>
          ))}
        </Section>
      )}
      {s.measurements.length > 0 && (
        <Section id="izmervania" title="Измервания с уред">
          {s.measurements.map((m, i) => (
            <div key={i} className="space-y-2 border-t border-line pt-2">
              <p><strong className="text-navy">{m.room}{m.place && `, ${m.place}`}:</strong> {[m.device, m.value].filter(Boolean).join(', ') || '–'}. {m.problem === null ? 'Не е отбелязано дали показва проблем.' : m.problem ? 'Показва проблем.' : 'Не показва проблем.'}</p>
              {m.photo && <div className="max-w-xs"><Photo p={m.photo} url={photoUrl} alt="Показание на уреда" /></div>}
            </div>
          ))}
        </Section>
      )}
      {s.inventory.length > 0 && (
        <Section id="opis" title="Опис на мебели и уреди">
          <Rows rows={s.inventory.map((i): [string, string] => [`${i.name}${i.qty != null ? ` (${i.qty} бр.)` : ''}`, [i.room, i.mount, i.condition && `състояние: ${i.condition}`, i.works && `работи: ${i.works}`, i.note].filter(Boolean).join(', ')])} />
        </Section>
      )}
      {s.ok.length > 0 && (
        <Section id="nared" title="Какво е наред">
          {s.ok.map((o) => (
            <details key={o.room} className="rounded-card border border-line bg-white shadow-card">
              <summary className="min-h-12 rounded-card px-4 py-3 font-semibold text-navy transition-colors duration-150 hover:bg-warm">{o.room} <span className="font-normal text-ink">({o.items.length})</span></summary>
              <ul className="list-disc space-y-1 px-4 pb-4 pl-9">{o.items.map((t) => <li key={t}>{t}</li>)}</ul>
            </details>
          ))}
        </Section>
      )}
      {(unchecked.length > 0 || s.outOfScope.length > 0) && (
        <Section id="neprovereno" title="Какво не е проверено и защо">
          {unchecked.length > 0 && <Rows rows={unchecked.map((g): [string, string] => [g.room, g.reasons.map((r) => `Непроверено: ${r.items.join('; ')}. Причина: ${r.reason}.`).join('\n')])} />}
          {s.outOfScope.length > 0 && <ul className="list-disc space-y-1 pl-5">{s.outOfScope.map((t) => <li key={t}>{t}</li>)}</ul>}
        </Section>
      )}
      <Section id="niva" title="Какво означават нивата">
        <ul className="space-y-3">{(['red', 'yellow', 'green'] as const).map((k) => <li key={k} className="flex items-start gap-3"><span className="w-20 shrink-0"><SeverityBadge severity={k} /></span><span>{SEVERITY_MEANING[k]}{k === 'green' && ` ${GREEN_MEANING}`}</span></li>)}</ul>
      </Section>
      <Section id="obhvat" title="Обхват на доклада">
        {s.texts.scope && <p className="whitespace-pre-line">{s.texts.scope}</p>}
        <p className="font-semibold text-navy">{s.texts.disclaimer}</p>
      </Section>
      <Section id="podpis" title="Изготвили доклада"><Rows rows={[['Извършил огледа', `${orToFill(s.engineerName)}, инженер`], ['Проверил доклада', orToFill(s.reviewerName)], ...companyRows(s)]} /></Section>
    </div>
  )
}
