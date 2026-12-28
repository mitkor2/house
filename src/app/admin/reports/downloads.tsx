import { buttonClass } from '@/components/ui'

/** Plain links, not the client router: the answer is a file. Put them in a wrapping row. */
export function Downloads({ href, pdf = true, word, of }: { href: string; pdf?: boolean; word?: boolean; of?: string }) {
  const label = (kind: string) => (of ? `Свали ${kind}, ${of}` : undefined)
  return (
    <>
      {pdf ? <a className={buttonClass('secondary')} href={`${href}/pdf`} aria-label={label('PDF')} download>Свали PDF</a> : <span className="self-center text-sm">PDF се прави</span>}
      {word && <a className={buttonClass('secondary')} href={`${href}/docx`} aria-label={label('Word')} download>Свали Word</a>}
    </>
  )
}
