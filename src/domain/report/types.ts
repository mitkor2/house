import type { Package, Severity } from '../checklist/types'

/**
 * Frozen at approval and the only source for the PDF, the web page and the .docx.
 * CLIENT-SAFE BY CONSTRUCTION: never add fees, margins, partner data, phones, e-mails or internal notes.
 */
export type ReportSnapshot = {
  schema: 1
  number: string
  version: number
  versionReason: string | null
  issuedAt: string
  packageLevel: Package
  packageName: string
  property: { type: 'apartment' | 'house'; stage: 'old' | 'new'; construction: string | null; areaDm2: number | null; floor: number | null; city: string; district: string | null; address: string | null }
  inspectedAt: string
  engineerName: string
  reviewerName: string
  /** Empty strings are printed as "за попълване". */
  company: { name: string; uic: string; address: string; phone: string; email: string }
  counts: { red: number; yellow: number; green: number }
  summary: string
  plan: { photo: ReportPhoto; points: { findingNumber: number; x: number; y: number }[] } | null
  /** red first, then yellow; numbered 1..n */
  findings: ReportFinding[]
  /** severity 'info' notes, e.g. height in an old building */
  notes: { room: string; text: string }[]
  rooms: ReportRoom[]
  measurements: { room: string; device: string; place: string; value: string; /** null = the engineer did not mark it */ problem: boolean | null; photo: ReportPhoto | null }[]
  inventory: { room: string; name: string; qty: number | null; mount: string | null; condition: string | null; works: string | null; note: string | null }[]
  ok: { room: string; items: string[] }[]
  /** Rooms/sections counted as green (decision D14). */
  greenScopes: string[]
  notChecked: { room: string; item: string; reason: string }[]
  /** Parts outside the package and unapproved question groups, stated as not checked. */
  outOfScope: string[]
  texts: { scope: string; disclaimer: string }
}
export type ReportPhoto = { id: string; storageKey: string; caption: string | null; width: number; height: number }
export type ReportFinding = {
  number: number
  room: string
  title: string
  observed: string
  measurement: string | null
  recommendation: string
  specialist: string | null
  due: 'before_signing' | 'before_moving_in' | 'within_month' | 'at_renovation' | null
  severity: Extract<Severity, 'red' | 'yellow'>
  norm: string | null
  photos: ReportPhoto[]
}
export type ReportRoom = {
  name: string
  kind: string
  dimensions: string | null
  area: string | null
  surfaces: { label: string; value: string }[]
  windows: string[]
  doors: string[]
  outlets: { label: string; value: string }[]
  other: { label: string; value: string }[]
  /** Client-visible text written by the engineer or the reviewer (inspection.textOverrides). */
  conclusion?: string
}
