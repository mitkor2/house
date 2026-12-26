/** Normalises Bulgarian and international numbers to E.164; null when it cannot be a phone number. */
export function normalizePhone(input: string): string | null {
  let s = input.trim().replace(/[\s\-./()]/g, '')
  if (s.startsWith('00')) s = `+${s.slice(2)}`
  if (/^0[1-9]\d{6,8}$/.test(s)) s = `+359${s.slice(1)}`
  else if (/^359\d{7,9}$/.test(s)) s = `+${s}`
  // "+359 0877..." is a common typo
  s = s.replace(/^\+3590/, '+359')
  if (s.startsWith('+359')) return /^\+359[1-9]\d{6,8}$/.test(s) ? s : null
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null
}

/** +359877190023 -> 0877 190 023 */
export function formatPhone(e164: string): string {
  const m = /^\+359(\d{3})(\d{3})(\d{3})$/.exec(e164)
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : e164
}
