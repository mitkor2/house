import { SeverityBadge } from '@/components/ui'
import { SAMPLE } from './sample'

export function SampleCounts() {
  return (
    <dl className="grid grid-cols-3 divide-x divide-line border-y border-line">
      {(['red', 'yellow', 'green'] as const).map((s) => (
        <div key={s} className="flex flex-col-reverse items-start gap-2 px-3 py-4 first:pl-0 sm:px-5">
          <dt><SeverityBadge severity={s} /></dt>
          <dd className="text-4xl font-bold leading-none text-navy">{SAMPLE.counts[s]}</dd>
        </div>
      ))}
    </dl>
  )
}
export function SampleFinding({ f }: { f: (typeof SAMPLE.findings)[number] }) {
  return (
    <article className="border-b border-line py-5 last:border-b-0">
      <div className="flex items-start justify-between gap-4">
        <h3 className="text-lg">{f.n}. {f.title}</h3>
        <SeverityBadge severity={f.severity} />
      </div>
      <p className="mt-2">{f.seen}</p>
      {f.advice && <p className="mt-2"><strong className="text-navy">Препоръка:</strong> {f.advice}</p>}
    </article>
  )
}
