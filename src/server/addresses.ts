import 'server-only'
import { env } from './env'

/** Where clients go: the site, request tracking, reports. */
export const siteLink = (path: string) => new URL(path, env().SITE_URL ?? env().APP_URL).toString()
/** Where the team works. */
export const staffLink = (path: string) => new URL(path, env().APP_URL).toString()
export const ownOrigins = () => [env().APP_URL, env().SITE_URL, env().TEST_ORIGIN].flatMap((u) => (u ? [new URL(u).origin] : []))
