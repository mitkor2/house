import type { Metadata } from 'next'
import { Notice, Ruler, SeverityBadge } from '@/components/ui'
import { NOT_A_CERTIFICATE, SEVERITY_MEANING } from '@/domain/labels'
import { Book } from '../book'
import { SAMPLE } from '../sample'
import { SampleCounts, SampleFinding } from '../sample-parts'

export const metadata: Metadata = { title: 'Примерен доклад', description: 'Така изглежда докладът след оглед: констатации, препоръки и какво не е проверено.', alternates: { canonical: '/primeren-doklad' } }

export default function Page() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl sm:text-4xl">Примерен доклад</h1>
      <div className="mt-5"><Notice>Това е пример. Имотът и констатациите са измислени. В истинския доклад до всяка констатация стоят снимки от имота.</Notice></div>
      <div className="mt-8 overflow-hidden rounded-2xl border border-line bg-white shadow-lift">
        <Ruler />
        <div className="space-y-10 p-5 sm:p-9">
          <div>
            <h2 className="text-2xl">{SAMPLE.title}</h2>
            <p className="mt-2">{SAMPLE.property} (примерен)</p>
          </div>
          <section><h2 className="mb-4 text-xl">Накратко</h2><SampleCounts /><p className="mt-5">{SAMPLE.summary}</p></section>
          <section>
            <h2 className="mb-2 text-xl">Какво да направите първо</h2>
            <dl>{SAMPLE.steps.map(([t, d]) => <div key={t} className="gap-6 border-b border-line py-4 sm:grid sm:grid-cols-[11rem_1fr]"><dt className="font-semibold text-navy">{t}</dt><dd>{d}</dd></div>)}</dl>
          </section>
          <section><h2 className="text-xl">Констатации и препоръки</h2>{SAMPLE.findings.map((f) => <SampleFinding key={f.n} f={f} />)}</section>
          <section><h2 className="mb-2 text-xl">Какво не е проверено</h2><p>{SAMPLE.notChecked}</p></section>
          <section>
            <h2 className="mb-2 text-xl">Какво означават нивата</h2>
            <ul className="space-y-4">{(['green', 'yellow', 'red'] as const).map((s) => <li key={s} className="gap-6 sm:grid sm:grid-cols-[7rem_1fr]"><span><SeverityBadge severity={s} /></span><p className="mt-1 sm:mt-0">{SEVERITY_MEANING[s]}</p></li>)}</ul>
          </section>
          <section><h2 className="mb-2 text-xl">Обхват на доклада</h2><p>{NOT_A_CERTIFICATE}</p></section>
        </div>
      </div>
      <Book className="mt-8 w-full px-8 sm:w-auto" />
    </div>
  )
}
