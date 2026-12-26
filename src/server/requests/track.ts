import 'server-only'
import type { Status } from '@/domain/workflow'
import { hashToken } from '../crypto'
import { db } from '../db'

/** Steps a client can see. Internal states (returned for rework, second opinion) look the same from outside. */
const STAGE: Record<Status, number> = {
  new: 0, calling: 1, no_answer: 1, scheduled: 2, in_progress: 3, submitted: 4, in_review: 4, returned: 4, approved: 4, sent: 5, closed: 5, cancelled: -1,
}
export const TRACK_STEPS = ['Заявка', 'Обаждане', 'Уговорен час', 'Оглед', 'Проверка на доклада', 'Доклад'] as const
const TEXT: Record<Status, [title: string, text: string]> = {
  new: ['Получихме заявката', 'Ще Ви се обадим, за да уточним точния час.'],
  calling: ['Предстои обаждане', 'Ще Ви се обадим, за да уточним точния час.'],
  no_answer: ['Търсихме Ви', 'Не успяхме да се чуем. Ще опитаме пак. Може и Вие да ни се обадите.'],
  scheduled: ['Часът е потвърден', 'Инженерът ще дойде на адреса в уговореното време.'],
  in_progress: ['Огледът е в ход', 'Инженерът проверява имота.'],
  submitted: ['Подготвяме доклада', 'Огледът е направен. Втори експерт проверява доклада, преди да го получите.'],
  in_review: ['Подготвяме доклада', 'Огледът е направен. Втори експерт проверява доклада, преди да го получите.'],
  returned: ['Подготвяме доклада', 'Огледът е направен. Втори експерт проверява доклада, преди да го получите.'],
  approved: ['Докладът е готов', 'Ще го получите съвсем скоро на имейла си.'],
  sent: ['Докладът е изпратен', 'Изпратихме Ви личен линк. Ако не го намирате, обадете ни се.'],
  closed: ['Заявката е приключена', 'Благодарим Ви. При въпроси по доклада ни се обадете.'],
  cancelled: ['Заявката е отказана', 'Ако искате нов оглед, подайте нова заявка или ни се обадете.'],
}
/** Without an address the report waits for the office to ask for one (D23). */
const NO_EMAIL = 'Нужен ни е Ваш имейл, за да го изпратим. Обадете ни се или изчакайте обаждане от нас.'

export type TrackView = {
  number: string; title: string; text: string
  /** -1 = cancelled */
  stage: number
  submittedAt: Date
  property: { type: 'apartment' | 'house'; areaDm2: number | null; place: string }
  packageName: string | null
  grossCents: number | null
  visit: { startsAt: Date; endsAt: Date } | null
}
/** Client-safe view of one request, or null for an unknown link. */
export async function trackRequest(token: string): Promise<TrackView | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null
  const r = await db.request.findUnique({
    where: { trackTokenHash: hashToken(token) },
    select: {
      number: true, status: true, createdAt: true, grossCents: true, client: { select: { email: true } },
      package: { select: { name: true } },
      property: { select: { type: true, areaDm2: true, city: true, district: true } },
      appointments: { where: { status: 'active' }, select: { startsAt: true, endsAt: true }, take: 1 },
    },
  })
  if (!r) return null
  const [title, text] = r.status === 'approved' && !r.client.email ? [TEXT.approved[0], NO_EMAIL] : TEXT[r.status]
  const stage = STAGE[r.status]
  return {
    number: r.number, title, text, stage, submittedAt: r.createdAt,
    property: { type: r.property.type, areaDm2: r.property.areaDm2, place: [r.property.city, r.property.district].filter(Boolean).join(', ') },
    packageName: r.package?.name ?? null, grossCents: r.grossCents,
    // A visit is shown only once the hour is confirmed.
    visit: stage >= 2 ? (r.appointments[0] ?? null) : null,
  }
}
