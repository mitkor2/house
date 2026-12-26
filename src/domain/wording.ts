/** Words the company must never use about itself or a report (CLAUDE.md). */
const FORBIDDEN = ['сертифициран', 'гарантираме', 'патентован']
export function forbiddenWord(text: string): string | null {
  const t = text.toLowerCase()
  return FORBIDDEN.find((w) => t.includes(w)) ?? null
}
