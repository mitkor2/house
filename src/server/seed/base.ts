import 'server-only'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { parseChecklist } from '@/domain/checklist/schema'
import type { Checklist } from '@/domain/checklist/types'
import type { PrismaClient } from '@/generated/prisma/client'
import { seedRecommendations } from './recommendations'

/** checklist.json as shipped, plus the one approval the owner already gave (DECISIONS.md D11). */
export async function shippedChecklist(): Promise<Checklist> {
  const c = parseChecklist(JSON.parse(await readFile(path.resolve('checklist.json'), 'utf8')))
  c.rooms.storage!.approved = true
  return c
}

/** Safe to run repeatedly and in production: fills what is missing, never overwrites edits. */
export async function seedBase(db: PrismaClient) {
  const packages = [
    { level: 'basic', name: 'Основна', audience: 'Малък апартамент, бърза преценка', durationLabel: '45 до 60 мин', durationMin: 60, includes: ['Стандартен чек-лист', 'Снимки на дефектите', 'Кратък доклад'], sortOrder: 1 },
    { level: 'detailed', name: 'Детайлна', audience: 'Апартамент или къща, включително панел', durationLabel: '90 до 120 мин', durationMin: 120, includes: ['Конструкция и влага', 'Видими инсталации', 'Подробен доклад', 'Кратка консултация'], sortOrder: 2, featured: true },
    { level: 'full', name: 'Цялостна', audience: 'Когато искате и покрив, мазе и общи части', durationLabel: '2 до 3 часа', durationMin: 180, includes: ['Разширена проверка', 'Приоритети за ремонт', 'Последваща консултация'], sortOrder: 3 },
  ] as const
  for (const p of packages) {
    if (await db.package.findUnique({ where: { level: p.level } })) continue
    await db.package.create({
      data: {
        ...p, includes: [...p.includes],
        priceRules: p.level !== 'detailed' ? undefined : {
          create: [
            { propertyType: 'apartment', areaUpToDm2: 15_000, netCents: 15_000 },
            { propertyType: 'apartment', areaOverDm2: 15_000, netCents: 17_000 },
            { propertyType: 'house', areaUpToDm2: 25_000, netCents: 17_000 },
            { propertyType: 'house', areaOverDm2: 25_000, netCents: 20_000 },
          ],
        },
      },
    })
  }
  if ((await db.checklistVersion.count()) === 0) {
    const content = await shippedChecklist()
    await db.checklistVersion.create({ data: { label: `${content.source} (${content.version})`, content: JSON.parse(JSON.stringify(content)), publishedAt: new Date() } })
  }
  await seedRecommendations(db)
}
