import 'server-only'
import { db } from '../db'

/** Choices in the filters of /admin/requests, switched off ones included. */
export async function requestFilterLists() {
  const [packages, partners] = await Promise.all([
    db.package.findMany({ orderBy: { sortOrder: 'asc' }, select: { id: true, name: true } }),
    db.partner.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
  ])
  return { packages, partners }
}
