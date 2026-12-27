import 'server-only'
import { z } from 'zod'

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  /** Where the team signs in, e.g. https://app.housecheck.bg */
  APP_URL: z.url(),
  /** Public site and client links when they live on another address, e.g. https://housecheck.bg */
  SITE_URL: z.preprocess((v) => v || undefined, z.url().optional()),
  /** 'phone' shows the phone instead of the request form, for a copy of the site without the platform behind it. */
  SITE_BOOKING: z.enum(['form', 'phone']).default('form'),
  /** Only for a private test copy: GitHub Codespaces rewrites the browser's Origin to this address. Never set it in production. */
  TEST_ORIGIN: z.url().optional(),
  APP_SECRET: z.string().min(32),
  STORAGE_DRIVER: z.enum(['s3', 'local']).default('s3'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('eu-central-1'),
  S3_BUCKET: z.string().default('housecheck'),
  S3_ACCESS_KEY: z.string().default(''),
  S3_SECRET_KEY: z.string().default(''),
  LOCAL_STORAGE_DIR: z.string().default('.data/storage'),
  MAIL_DRIVER: z.enum(['smtp', 'file']).default('smtp'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default('House Check <noreply@housecheck.invalid>'),
  SMS_DRIVER: z.enum(['fake']).default('fake'),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
})
let cached: z.infer<typeof schema> | undefined
/** Read lazily so `next build` does not need secrets. */
export const env = () => (cached ??= schema.parse(process.env))
