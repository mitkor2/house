/**
 * Every message the platform sends. An admin edits subject and body through setting `messageTemplates` (same keys).
 * `placeholders` are the exact tokens to type, braces included. Pure data: safe to import anywhere.
 * {линк} is replaced only while sending; message_log keeps LINK_MARK instead.
 */
export type MessageTemplate = { label: string; channel: 'email' | 'sms'; subject: string; body: string; placeholders: string[] }

export const LINK_MARK = '[личен линк]'

const VISIT = ['{номер}', '{име}', '{дата}', '{час}', '{адрес}', '{инженер}', '{телефон}']
const ENGINEER = ['{номер}', '{име}', '{дата}', '{час}', '{край}', '{адрес}', '{имот}', '{достъп}', '{линк}']

export const TEMPLATES: Record<string, MessageTemplate> = {
  'client.request_received': {
    label: 'Клиент: получена заявка', channel: 'email',
    subject: 'Получихме заявка {номер}',
    body: 'Здравейте, {име}!\n\nПолучихме Вашата заявка за оглед. Номерът ѝ е {номер}.\n\nЩе Ви се обадим, за да уточним точния час. Часът не е запазен, докато не го потвърдим.\n\nВижте заявката: {линк}\n\nВъпроси: {телефон}',
    placeholders: ['{номер}', '{име}', '{имот}', '{линк}', '{телефон}'],
  },
  'team.request_received': {
    label: 'Екип: нова заявка', channel: 'email',
    subject: 'Нова заявка {номер}',
    body: 'Нова заявка {номер}.\n\nКлиент: {име}\nТелефон: {телефон_клиент}\nИмот: {имот}\nУдобно за обаждане: {обаждане}\n\nОтворете заявката: {линк}',
    placeholders: ['{номер}', '{име}', '{телефон_клиент}', '{имот}', '{обаждане}', '{линк}'],
  },
  'client.appointment_confirmed': {
    label: 'Клиент: потвърден час', channel: 'email',
    subject: 'Потвърден оглед на {дата} в {час}',
    body: 'Здравейте, {име}!\n\nОгледът Ви е потвърден.\n\nДата: {дата}\nЧас: {час}\nАдрес: {адрес}\nИнженер: {инженер}\n\nПрикачили сме файл за Вашия календар.\n\nВижте заявката: {линк}\n\nАко нещо се промени, обадете ни се: {телефон}',
    placeholders: [...VISIT, '{линк}'],
  },
  'client.appointment_confirmed_sms': {
    label: 'Клиент: потвърден час (SMS)', channel: 'sms', subject: '',
    body: 'House Check: оглед на {дата} в {час}, {адрес}. Инженер: {инженер}. Тел. {телефон}',
    placeholders: VISIT,
  },
  'client.appointment_moved': {
    label: 'Клиент: преместен час', channel: 'email',
    subject: 'Нов час за огледа: {дата} в {час}',
    body: 'Здравейте, {име}!\n\nПреместихме огледа Ви. Предишният час беше {стара_дата} в {стар_час}.\n\nНова дата: {дата}\nНов час: {час}\nАдрес: {адрес}\nИнженер: {инженер}\n\nПрикачили сме обновен файл за Вашия календар.\n\nВижте заявката: {линк}\n\nАко часът не Ви е удобен, обадете ни се: {телефон}',
    placeholders: [...VISIT, '{стара_дата}', '{стар_час}', '{линк}'],
  },
  'client.appointment_moved_sms': {
    label: 'Клиент: преместен час (SMS)', channel: 'sms', subject: '',
    body: 'House Check: огледът е преместен за {дата} в {час}, {адрес}. Инженер: {инженер}. Тел. {телефон}',
    placeholders: [...VISIT, '{стара_дата}', '{стар_час}'],
  },
  'client.appointment_cancelled': {
    label: 'Клиент: отменен оглед', channel: 'email',
    subject: 'Огледът на {дата} е отменен',
    body: 'Здравейте, {име}!\n\nОгледът на {дата} в {час} е отменен.\n\nЗа нов час или въпрос се обадете: {телефон}',
    placeholders: VISIT,
  },
  'client.appointment_cancelled_sms': {
    label: 'Клиент: отменен оглед (SMS)', channel: 'sms', subject: '',
    body: 'House Check: огледът на {дата} в {час} е отменен. Тел. {телефон}',
    placeholders: VISIT,
  },
  'client.appointment_reminder': {
    label: 'Клиент: напомняне ден по-рано', channel: 'email',
    subject: 'Напомняне: оглед утре в {час}',
    body: 'Здравейте, {име}!\n\nНапомняме Ви за огледа утре, {дата}, в {час}.\n\nАдрес: {адрес}\nИнженер: {инженер}\n\nМоля, осигурете достъп до всички помещения.\n\nВижте заявката: {линк}\n\nАко нещо се промени, обадете ни се: {телефон}',
    placeholders: [...VISIT, '{линк}'],
  },
  'client.appointment_reminder_sms': {
    label: 'Клиент: напомняне ден по-рано (SMS)', channel: 'sms', subject: '',
    body: 'House Check: утре, {дата}, в {час} е огледът Ви, {адрес}. Инженер: {инженер}. Тел. {телефон}',
    placeholders: VISIT,
  },
  'client.report_ready': {
    label: 'Клиент: готов доклад', channel: 'email',
    subject: 'Докладът Ви {номер} е готов',
    body: 'Здравейте, {име}!\n\nДокладът от огледа е готов.\n\nВижте доклада: {линк}\n\nЛинкът е личен. Който го има, може да види доклада. Ако искате да го покажете на друг, ползвайте бутона „Сподели“ на страницата.\n\nВъпроси: {телефон}',
    placeholders: ['{номер}', '{име}', '{линк}', '{телефон}'],
  },
  'engineer.appointment_confirmed': {
    label: 'Инженер: нов оглед', channel: 'email',
    subject: 'Нов оглед на {дата} в {час}',
    body: 'Здравейте, {име}!\n\nИмате нов оглед {номер}.\n\nДата: {дата}\nЧас: {час} до {край}\nАдрес: {адрес}\nИмот: {имот}\nДостъп: {достъп}\n\nОтворете огледите: {линк}',
    placeholders: ENGINEER,
  },
  'engineer.appointment_moved': {
    label: 'Инженер: преместен оглед', channel: 'email',
    subject: 'Преместен оглед: {дата} в {час}',
    body: 'Здравейте, {име}!\n\nОглед {номер} е преместен. Предишният час беше {стара_дата} в {стар_час}.\n\nНова дата: {дата}\nНов час: {час} до {край}\nАдрес: {адрес}\nИмот: {имот}\nДостъп: {достъп}\n\nОтворете огледите: {линк}',
    placeholders: [...ENGINEER, '{стара_дата}', '{стар_час}'],
  },
  'engineer.appointment_cancelled': {
    label: 'Инженер: отпаднал оглед', channel: 'email',
    subject: 'Отпаднал оглед на {дата} в {час}',
    body: 'Здравейте, {име}!\n\nОглед {номер} на {дата} в {час}, {адрес}, вече не е във Вашия график.\n\nОтворете огледите: {линк}',
    placeholders: ENGINEER,
  },
  'engineer.inspection_returned': {
    label: 'Инженер: върнат оглед', channel: 'email',
    subject: 'Оглед {номер} е върнат за допълване',
    body: 'Здравейте, {име}!\n\nПроверяващият върна оглед {номер}.\n\nБележка: {бележка}\n\nОтворете огледите: {линк}',
    placeholders: ['{номер}', '{име}', '{бележка}', '{линк}'],
  },
  'reviewer.inspection_submitted': {
    label: 'Проверяващ: предаден оглед', channel: 'email',
    subject: 'Оглед {номер} чака проверка',
    body: 'Здравейте, {име}!\n\nОглед {номер} е предаден и чака проверка.\n\nОтворете проверките: {линк}',
    placeholders: ['{номер}', '{име}', '{линк}'],
  },
}

const TOKEN = /\{[\p{L}_]+\}/gu
/** Tokens typed by an admin that this template does not know (they would be printed as they are). */
export const unknownPlaceholders = (name: string, text: string): string[] =>
  [...new Set(text.match(TOKEN) ?? [])].filter((t) => !TEMPLATES[name]?.placeholders.includes(t))

/** One pass, so a value that looks like a token is never expanded. */
export const fill = (text: string, values: Record<string, string>): string => text.replace(TOKEN, (t) => values[t] ?? t)
