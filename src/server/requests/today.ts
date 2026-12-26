import 'server-only'
import type { Prisma } from '@/generated/prisma/client'
import { BEFORE_APPROVAL, BEFORE_VISIT } from '@/domain/requests'
import { sofiaDay, sofiaToday, toSofia } from '@/domain/time'
import { db } from '../db'
import { rowSelect } from './list'

const LIMIT = 50
const todaySelect = {
  ...rowSelect,
  calls: { orderBy: { createdAt: 'desc' }, take: 1, select: { outcome: true, createdAt: true } },
  inspection: { select: { id: true, submittedAt: true, report: { select: { dueAt: true } } } },
} satisfies Prisma.RequestSelect
export type TodayRow = Prisma.RequestGetPayload<{ select: typeof todaySelect }>

/** The report is due by the end of the day after the visit, unless a due time is set on it. */
export function reportDue(row: Pick<TodayRow, 'inspection' | 'appointments'>): Date | null {
  const visit = row.appointments[0]?.startsAt
  return row.inspection?.report?.dueAt ?? (visit ? toSofia(visit).startOf('day').plus({ days: 2 }).toJSDate() : null)
}

export async function loadToday(now = new Date()) {
  const today = sofiaDay(sofiaToday(now))
  const yesterday = toSofia(today.start).minus({ days: 1 }).toJSDate()
  const find = async (where: Prisma.RequestWhereInput, orderBy: Prisma.RequestOrderByWithRelationInput[]) => {
    const [rows, total] = await Promise.all([db.request.findMany({ where, orderBy, select: todaySelect, take: LIMIT }), db.request.count({ where })])
    return { rows, total }
  }
  const [fresh, calls, visits, reviews, overdue, decisions] = await Promise.all([
    find({ status: 'new', callAt: null, needsDecision: false }, [{ createdAt: 'asc' }]),
    find(
      {
        needsDecision: false,
        OR: [
          // A promised hour counts also for booked visits; tomorrow's promises wait for tomorrow.
          { status: { in: BEFORE_VISIT }, callAt: { lt: today.end } },
          { status: { in: ['calling', 'no_answer'] }, callAt: null },
        ],
      },
      [{ callAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    ),
    db.appointment.findMany({
      where: { status: 'active', startsAt: { gte: today.start, lt: today.end } }, orderBy: { startsAt: 'asc' },
      select: { id: true, startsAt: true, endsAt: true, engineer: { select: { name: true } }, request: { select: rowSelect } },
    }),
    find({ status: { in: ['submitted', 'in_review'] } }, [{ inspection: { submittedAt: { sort: 'asc', nulls: 'last' } } }]),
    find(
      {
        status: { in: ['scheduled', 'in_progress', 'submitted', 'in_review', 'returned', 'approved'] },
        OR: [
          { inspection: { report: { dueAt: { lt: now } } } },
          {
            appointments: { some: { status: 'active', startsAt: { lt: yesterday } } },
            NOT: { inspection: { report: { dueAt: { not: null } } } },
          },
        ],
      },
      [{ createdAt: 'asc' }],
    ),
    find({ needsDecision: true, status: { in: BEFORE_APPROVAL } }, [{ updatedAt: 'asc' }]),
  ])
  return { fresh, calls, visits, reviews, overdue, decisions }
}
