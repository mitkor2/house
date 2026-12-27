import { ROLE_LABEL, SEVERITY_LABEL, STATUS_LABEL } from '@/domain/labels'
import { formatEuro } from '@/domain/units'

export const ENTITY_LABEL: Record<string, string> = {
  request: 'Заявка', user: 'Човек', setting: 'Настройка', package: 'Пакет', checklist_version: 'Въпросник', recommendation: 'Препоръка',
  inspection: 'Оглед', report: 'Доклад', report_link: 'Линк към доклад', appointment: 'Час', client: 'Клиент', partner: 'Партньор',
  finding: 'Констатация', photo: 'Снимка',
}
/** An action without a label is shown by its code. */
export const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Вход', 'auth.mfa_enrolled': 'Включена втора стъпка', 'request.transition': 'Смяна на състояние',
  'user.create': 'Нов профил', 'user.update': 'Промяна на профил', 'user.activate': 'Пуснат профил', 'user.deactivate': 'Спрян профил', 'auth.password_changed': 'Сменена парола', 'user.password_reset': 'Нова временна парола', 'user.mfa_reset': 'Нулирана втора стъпка',
  'setting.update': 'Промяна на настройка', 'package.update': 'Промяна на пакет', 'price_rules.update': 'Промяна на цени',
  'recommendation.create': 'Нова препоръка', 'recommendation.update': 'Промяна на препоръка', 'recommendation.delete': 'Изтрита препоръка',
  'checklist.draft_create': 'Нова чернова', 'checklist.draft_discard': 'Изтрита чернова', 'checklist.publish': 'Публикувана версия', 'checklist.approve': 'Одобрение', 'checklist.item': 'Промяна на въпрос',
  'checklist.section': 'Промяна на раздел', 'checklist.add': 'Нов въпрос', 'checklist.rule': 'Промяна на правило',
  'request.added': 'Заявка от обаждане', 'request.details': 'Уточнени данни', 'request.internal': 'Промяна на вътрешни данни', 'request.price_applied': 'Нова цена', 'request.price_agreed': 'Договорена цена', 'request.keep_calling': 'Решение: продължаваме с обажданията',
  'appointment.confirmed': 'Потвърден час', 'appointment.moved': 'Преместен час', 'client.update': 'Промяна на клиент',
  'inspection.open': 'Отворен оглед', 'photo.remove': 'Изтрита снимка', 'photo.original': 'Отворен оригинал на снимка',
  'finding.create': 'Нова констатация', 'finding.edit': 'Промяна на констатация', 'finding.dismiss': 'Отхвърлена констатация', 'finding.restore': 'Върната констатация',
  'review.take_over': 'Поета проверка', 'review.summary_saved': 'Записано обобщение', 'review.summary_confirmed': 'Потвърдено обобщение',
  'report.version': 'Одобрена версия', 'report.resend': 'Повторно изпратен доклад', 'report.link_extended': 'Удължен срок на линк', 'report.link_revoked': 'Спрян линк',
  'report.share': 'Клиентът сподели доклада', 'report.share_revoked': 'Клиентът спря линк',
  'partner.created': 'Нов партньор', 'partner.updated': 'Промяна на партньор', 'partner.deleted': 'Изтрит партньор',
  'privacy.exported': 'Свалено копие на данни', 'privacy.erased': 'Изтрити лични данни', 'privacy.retention': 'Изтекъл срок за пазене',
}
const FIELD_LABEL: Record<string, string> = {
  name: 'име', email: 'имейл', phone: 'телефон', feeCents: 'възнаграждение', roles: 'роли', active: 'активност', code: 'код', kind: 'вид', contact: 'контакт', discountCents: 'отстъпка',
  type: 'вид', city: 'населено място', district: 'квартал', address: 'адрес', area: 'площ', floor: 'етаж', entranceBell: 'вход и звънец', accessPerson: 'кой отваря', parkingNote: 'паркиране',
  hasGas: 'газ', hasTerrace: 'тераса', terraceEnclosed: 'усвоена тераса', basementAccess: 'достъп до мазето', roofAccess: 'достъп до покрива', hasPlan: 'чертеж', accessBy: 'достъп', packageId: 'пакет',
  internalNote: 'вътрешна бележка', engineerFee: 'възнаграждение на инженера', partnerDiscount: 'партньорска отстъпка',
  title: 'заглавие', observed: 'описание', recommendation: 'препоръка', specialist: 'специалист', due: 'срок', severity: 'ниво', noPhotoReason: 'причина без снимка', photos: 'снимки', text: 'текст', matchKey: 'кога се предлага',
  audience: 'за кого', durationLabel: 'време на сайта', durationMin: 'време в графика', includes: 'какво включва', featured: 'основен пакет',
  label: 'текст', minPackage: 'пакет', onNo: 'при отговор „Не“', options: 'отговори', enabled: 'дали се пита', approved: 'одобрение', norm: 'норма', confirmed: 'потвърждение на нормата', params: 'числа',
}
const SETTING_LABEL: Record<string, string> = {
  vatRateBp: 'ДДС', workingHours: 'работно време', travelMinutes: 'време за път', regions: 'региони', retentionMonths: 'срок за пазене на данни', reportLinkDays: 'валидност на линка',
  contactPhone: 'телефон на сайта', company: 'данни на фирмата', teamEmail: 'имейл на екипа', reportScopeText: 'обхват на доклада', aiSuggestions: 'предложения от AI', messageTemplates: 'съобщения',
}
const VALUE: Record<string, string> = { ...STATUS_LABEL, ...SEVERITY_LABEL }
const money = (v: unknown) => (typeof v === 'number' ? formatEuro(v) : 'по запитване')

/** Details as readable lines. Ids stay in the database and are not shown. */
export function auditDetails(entity: string, entityId: string | null, details: unknown): string[] {
  const d = (details ?? {}) as Record<string, unknown>
  const words = (v: unknown, map: Record<string, string>) => (Array.isArray(v) ? v.map((x) => map[String(x)] ?? String(x)).join(', ') : '')
  const fields = words(d.fields ?? d.changed, FIELD_LABEL)
  const roles = words(d.roles, ROLE_LABEL)
  const [from, to] = [VALUE[String(d.from)], VALUE[String(d.to)]]
  return [
    entity === 'setting' && entityId && (SETTING_LABEL[entityId] ?? entityId), fields && `Променено: ${fields}`, roles && `Роли: ${roles}`,
    from && to && `${from} → ${to}`, 'toGrossCents' in d && `${money(d.fromGrossCents)} → ${money(d.toGrossCents)}`,
    typeof d.version === 'number' && `Версия ${d.version}`, typeof d.rows === 'number' && `Редове: ${d.rows}`, typeof d.target === 'string' && `Код: ${d.target}`,
  ].filter((x) => typeof x === 'string' && x !== '') as string[]
}
