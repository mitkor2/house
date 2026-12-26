import { Notice } from '@/components/ui'

export const FILL = 'за попълване'
export function CompanyData({ company }: { company: { name: string; uic: string; address: string; phone: string; email: string } }) {
  const rows = [['Фирма', company.name], ['ЕИК', company.uic], ['Адрес', company.address], ['Телефон', company.phone], ['Имейл', company.email]]
  return <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">{rows.map(([k, v]) => <div key={k} className="contents"><dt>{k}</dt><dd className="font-semibold text-navy">{v || <mark className="bg-warm-2 px-2 text-navy">{FILL}</mark>}</dd></div>)}</dl>
}
export function LegalPage({ title, sections }: { title: string; sections: [string, React.ReactNode][] }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl sm:text-4xl">{title}</h1>
      <div className="mt-5"><Notice tone="warn"><strong>Чернова, за преглед от юрист.</strong> Текстът още не е окончателен.</Notice></div>
      {sections.map(([h, body], i) => (
        <section key={h} className="mt-10 space-y-3 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6">
          <h2 className="text-xl">{i + 1}. {h}</h2>
          {body}
        </section>
      ))}
    </div>
  )
}
