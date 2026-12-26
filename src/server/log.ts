import 'server-only'
import pino from 'pino'

/** Never log names, phones, e-mails, addresses or tokens: log ids. The redaction is a safety net only. */
const PII = ['name', 'phone', 'email', 'address', 'recipient', 'token', 'password', 'body', 'note']
export const log = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: { paths: [...PII, ...PII.map((k) => `*.${k}`)], censor: '[скрито]' },
  serializers: {
    // Driver messages quote row values, so only the class and code are kept.
    err: (e: unknown) => {
      const x = e as { name?: string; code?: string; stack?: string }
      return { name: x?.name, code: x?.code, at: x?.stack?.split('\n').filter((l) => l.trim().startsWith('at ')).slice(0, 5) }
    },
  },
})
