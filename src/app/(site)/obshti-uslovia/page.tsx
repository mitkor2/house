import type { Metadata } from 'next'
import { NOT_A_CERTIFICATE } from '@/domain/labels'
import { formatRate } from '@/domain/site'
import { siteSettings } from '@/server/site/data'
import { CompanyData, FILL, LegalPage } from '../legal'

export const metadata: Metadata = { title: 'Общи условия', robots: { index: false } }

export default async function Page() {
  const { company, vatRateBp } = await siteSettings()
  return (
    <LegalPage title="Общи условия" sections={[
      ['Кои сме ние', <CompanyData key="c" company={company} />],
      ['Каква е услугата', <><p key="u">Правим технически оглед на жилище и описваме видимото състояние на достъпните части в писмен доклад.</p><p>{NOT_A_CERTIFICATE}</p></>],
      ['Заявка и час', <p key="z">Заявката не запазва час. Часът е запазен, когато го потвърдим по телефона и с имейл или SMS.</p>],
      ['Цена', <p key="p">Цените на сайта са крайни и включват {formatRate(vatRateBp)} ДДС. За пакет „По запитване“ казваме цената преди огледа. Цената към деня на заявката не се променя. Начин и срок на плащане: {FILL}.</p>],
      ['Достъп до имота', <p key="d">Клиентът осигурява достъп и съгласие на собственика за огледа. Каквото не е достъпно, се описва като непроверено.</p>],
      ['Доклад', <p key="r">Докладът се преглежда и одобрява преди издаване и обикновено е готов на следващия ден. Изпращаме го само на клиента, с личен линк.</p>],
      ['Отказ и преместване', <p key="o">Условия: {FILL}.</p>],
      ['Отговорност и спорове', <p key="s">Условия: {FILL}.</p>],
    ]} />
  )
}
