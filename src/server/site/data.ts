import 'server-only'
import { cache } from 'react'
import { grossFromNet } from '@/domain/pricing'
import { db } from '../db'
import { getSetting } from '../settings'

/** What the public site may know about a package: final prices only. */
export type PublicTier = { propertyType: 'apartment' | 'house'; areaOverDm2: number | null; areaUpToDm2: number | null; grossCents: number }
export type PublicPackage = {
  level: 'basic' | 'detailed' | 'full'
  name: string; audience: string; durationLabel: string; includes: string[]; featured: boolean
  tiers: PublicTier[]
}

export const publicPackages = cache(async (): Promise<PublicPackage[]> => {
  const [vat, rows] = await Promise.all([
    getSetting('vatRateBp'),
    db.package.findMany({
      where: { active: true }, orderBy: { sortOrder: 'asc' },
      select: {
        level: true, name: true, audience: true, durationLabel: true, includes: true, featured: true,
        priceRules: { select: { propertyType: true, areaOverDm2: true, areaUpToDm2: true, netCents: true } },
      },
    }),
  ])
  return rows.map(({ priceRules, ...p }) => ({
    ...p,
    tiers: priceRules
      .map(({ netCents, ...t }) => ({ ...t, grossCents: grossFromNet(netCents, vat) }))
      .sort((a, b) => a.propertyType.localeCompare(b.propertyType) || (a.areaOverDm2 ?? 0) - (b.areaOverDm2 ?? 0)),
  }))
})
export const siteSettings = cache(async () => {
  const [phone, company, hours, vatRateBp, retentionMonths] = await Promise.all([
    getSetting('contactPhone'), getSetting('company'), getSetting('workingHours'), getSetting('vatRateBp'), getSetting('retentionMonths'),
  ])
  return { phone, company, hours, vatRateBp, retentionMonths }
})
