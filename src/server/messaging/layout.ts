import 'server-only'
import { env } from '../env'

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** Only our own addresses become links: text typed by a visitor must not turn into a clickable URL. */
const own = (url: string) => { try { return new URL(url).origin === new URL(env().APP_URL).origin } catch { return false } }

function line(raw: string): string {
  const button = /^(.{2,60}?):\s*(https?:\/\/\S+)$/.exec(raw)
  if (button && own(button[2]!))
    return `<a href="${escapeHtml(button[2]!)}" style="display:inline-block;background:#0B2239;color:#ffffff;text-decoration:none;font-weight:600;padding:14px 24px;border-radius:6px">${escapeHtml(button[1]!)}</a>`
  return raw.split(/(https?:\/\/\S+)/).map((part) => (/^https?:\/\//.test(part) && own(part) ? `<a href="${escapeHtml(part)}" style="color:#80592F">${escapeHtml(part)}</a>` : escapeHtml(part))).join('')
}

/** Branded layout around the plain text. Everything is escaped; the text itself carries no markup. */
export function emailHtml(subject: string, text: string): string {
  const paragraphs = text.split(/\n{2,}/).map((p) => `<p style="margin:0 0 18px">${p.split('\n').map(line).join('<br>')}</p>`).join('\n')
  const logo = new URL('/brand/logo.png', env().APP_URL).toString()
  return `<!doctype html>
<html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#FAF7F3">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF7F3"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #DCD5CC;border-top:4px solid #A97C50">
<tr><td style="padding:28px 28px 8px"><img src="${escapeHtml(logo)}" alt="House Check" width="97" height="40" style="display:block;height:40px;width:97px;border:0;font:700 22px Arial,sans-serif;color:#0B2239"></td></tr>
<tr><td style="padding:16px 28px 12px;font-family:Manrope,Arial,sans-serif;font-size:16px;line-height:1.55;color:#3B4A5A">
${paragraphs}
</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid #DCD5CC;font-family:Manrope,Arial,sans-serif;font-size:13px;line-height:1.5;color:#80592F">House Check. Независим технически оглед на жилище преди покупка.<br>housecheck.bg</td></tr>
</table></td></tr></table>
</body></html>`
}
