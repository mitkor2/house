/** RFC 5545 / 5546. Pure. */
export type IcsEvent = {
  method: 'REQUEST' | 'CANCEL'
  uid: string
  sequence: number
  startsAt: Date
  endsAt: Date
  stamp: Date
  summary: string
  location: string
  description: string
  organizer: { name: string; email: string }
  attendee: string
}
const utc = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '')
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n')
const param = (s: string) => `"${s.replace(/["\r\n]/g, ' ')}"`
const mailto = (s: string) => `mailto:${s.replace(/[\s;,]/g, '')}`

/** Lines are at most 75 octets; a UTF-8 character is never split. */
function fold(line: string): string {
  const out: string[] = []
  let cur = '', size = 0
  for (const ch of line) {
    const n = Buffer.byteLength(ch)
    if (size + n > 75) {
      out.push(cur)
      cur = ' '
      size = 1
    }
    cur += ch
    size += n
  }
  return [...out, cur].join('\r\n')
}

export function buildIcs(e: IcsEvent): string {
  return [
    'BEGIN:VCALENDAR', 'PRODID:-//House Check//Platform//BG', 'VERSION:2.0', 'CALSCALE:GREGORIAN', `METHOD:${e.method}`,
    'BEGIN:VEVENT', `UID:${e.uid}`, `SEQUENCE:${e.sequence}`, `DTSTAMP:${utc(e.stamp)}`, `DTSTART:${utc(e.startsAt)}`, `DTEND:${utc(e.endsAt)}`,
    `SUMMARY:${esc(e.summary)}`, `LOCATION:${esc(e.location)}`, `DESCRIPTION:${esc(e.description)}`,
    `ORGANIZER;CN=${param(e.organizer.name)}:${mailto(e.organizer.email)}`,
    `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=FALSE:${mailto(e.attendee)}`,
    `STATUS:${e.method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`, 'TRANSP:OPAQUE',
    'END:VEVENT', 'END:VCALENDAR',
  ].map(fold).join('\r\n') + '\r\n'
}
