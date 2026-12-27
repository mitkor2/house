const STAFF = /^\/(admin|engineer|review|login|password|home)(\/|$)/

/**
 * Two addresses, one app: the public site for clients, the app address for the team.
 * Returns where a page belongs when it was opened on the wrong one, or null. Without a separate site address nothing moves.
 */
export function otherHost(host: string | null, path: string, appUrl: string, siteUrl?: string): string | null {
  if (!siteUrl) return null
  const [app, site] = [new URL(appUrl), new URL(siteUrl)]
  if (app.host === site.host) return null
  if (host === `www.${site.host}`) return new URL(path, STAFF.test(path) ? app : site).toString()
  if (host === site.host && STAFF.test(path)) return new URL(path, app).toString()
  if (host === app.host && path === '/') return new URL('/home', app).toString()
  if (host === app.host && !STAFF.test(path) && !path.startsWith('/dev/')) return new URL(path, site).toString()
  return null
}
