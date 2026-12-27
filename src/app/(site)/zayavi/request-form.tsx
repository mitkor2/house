'use client'
import { unstable_isUnrecognizedActionError as isOldPage, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Icon } from '@/components/icons'
import { Button, buttonClass, Field, inputClass, Notice, Ruler } from '@/components/ui'
import { formErrors, type FormErrors } from '@/domain/form-errors'
import { siteRequestSchema } from '@/domain/request-form'
import { formatDays, fromPrice, internationalPhone } from '@/domain/site'
import type { PublicPackage } from '@/server/site/data'
import type { Submitted } from '@/server/requests/submit'
import { REF_KEY } from '../ref-keeper'
import { submit } from './actions'

const useHydrated = () => useSyncExternalStore(() => () => {}, () => true, () => false)
type Hours = { days: number[]; from: string; to: string }

/** Two ways to reach us: call, or leave a phone and we call back. Everything about the property is asked in the call. */
export function RequestForm({ packages, phone, hours }: { packages: PublicPackage[]; phone: string; hours: Hours }) {
  const hydrated = useHydrated()
  const chosen = useSearchParams().get('paket')
  const pkg = packages.find((p) => p.level === chosen)
  const [errors, setErrors] = useState<FormErrors>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [done, setDone] = useState<Submitted | null>(null)
  const form = useRef<HTMLFormElement>(null)

  const showErrors = (e: FormErrors) => {
    setErrors(e)
    // After React has painted the messages.
    requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
  }
  async function send() {
    if (sending) return
    setFailure(null)
    const f = new FormData(form.current!)
    const text = (k: string) => String(f.get(k) ?? '')
    let ref = ''
    try { ref = sessionStorage.getItem(REF_KEY) ?? '' } catch { /* storage is blocked */ }
    const input = { name: text('name'), phone: text('phone'), note: text('note'), consent: f.has('consent'), package: pkg?.level ?? '', ref, extra: text('extra_info') }
    const problems = formErrors(siteRequestSchema, input)
    if (Object.keys(problems).length) return showErrors(problems)
    setErrors({})
    setSending(true)
    try {
      const r = await submit(input)
      if (r.ok) {
        setDone(r.data)
        window.scrollTo({ top: 0 })
      } else {
        if (r.fields) showErrors(r.fields)
        setFailure(r.error)
      }
    } catch (e) {
      // The site was updated while this tab was open: trying again from the old page can never work.
      setFailure(isOldPage(e) ? 'Обновихме сайта, докато попълвахте. Презаредете страницата и изпратете отново.' : 'Няма връзка. Опитайте отново.')
    } finally {
      setSending(false)
    }
  }
  if (done) return <Confirmation done={done} phone={phone} />

  const clear = (k: string) => () => { if (errors[k]) setErrors(Object.fromEntries(Object.entries(errors).filter(([x]) => x !== k))) }
  const field = (k: string) => ({ id: k, name: k, 'aria-invalid': !!errors[k], 'aria-describedby': `${k}-d`, className: inputClass, onChange: clear(k) })
  return (
    <div className="-mb-16 bg-page pb-16 pt-8 sm:-mb-20 sm:pb-20 sm:pt-12">
      <div className="mx-auto max-w-5xl px-4">
        <h1 className="text-3xl sm:text-4xl">Заяви оглед</h1>
        <p className="mt-3 text-lg">Обадете се или оставете телефон и ще Ви звъннем. Адреса, цената и часа уточняваме в разговора.</p>
        <div className="mt-6 grid items-start gap-5 lg:grid-cols-[1fr_1.35fr] lg:gap-8">
          <section className="rounded-2xl bg-navy p-5 text-white sm:p-8">
            <h2 className="text-xl !text-white">Обадете се</h2>
            <a href={`tel:${phone}`} className="mt-4 flex min-h-16 items-center justify-center gap-3 whitespace-nowrap rounded-lg bg-white px-4 text-xl font-bold text-navy sm:text-2xl lg:text-xl xl:text-2xl"><Icon name="phone" className="size-6" />{internationalPhone(phone)}</a>
            <p className="mt-4">На линия сме {formatDays(hours.days)}, от {hours.from} до {hours.to}.</p>
          </section>
          <section className="rounded-2xl border border-line bg-white p-5 shadow-card sm:p-8">
            <h2 className="text-xl">Или оставете телефон, ще Ви звъннем</h2>
            <noscript><p className="mt-4 border-l-4 border-sand bg-warm p-4">Формата иска включен JavaScript. Обадете се на {internationalPhone(phone)}.</p></noscript>
            {failure && <div className="mt-5"><Notice tone="error">{failure} Може и да ни се обадите: <a className="whitespace-nowrap font-semibold underline" href={`tel:${phone}`}>{internationalPhone(phone)}</a>.</Notice></div>}
            <form ref={form} noValidate data-ready={hydrated} onSubmit={(e) => { e.preventDefault(); void send() }} className="mt-5">
              <fieldset disabled={!hydrated || sending} className="min-w-0 space-y-5">
                {pkg && <p className="rounded-lg bg-warm px-4 py-3">Избран пакет: <strong className="text-navy">{pkg.name}</strong>{pkg.tiers.length > 0 && `. ${fromPrice(pkg.tiers)} с ДДС`}</p>}
                <Field id="name" label="Име" error={errors.name}><input {...field('name')} maxLength={120} autoComplete="name" /></Field>
                <Field id="phone" label="Телефон" error={errors.phone}><input {...field('phone')} type="tel" inputMode="tel" maxLength={40} autoComplete="tel" /></Field>
                <Field id="note" label="Какво искате да огледаме?" optional hint="Например: апартамент в Младост, оглед до края на седмицата." error={errors.note}>
                  <textarea {...field('note')} rows={3} maxLength={2000} />
                </Field>
                <div>
                  <label className="flex cursor-pointer items-start gap-3 rounded-card border border-control bg-white p-4 transition-colors duration-150 hover:border-navy has-[:checked]:border-navy has-[:checked]:bg-warm has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-sand">
                    <input type="checkbox" name="consent" onChange={clear('consent')} aria-invalid={!!errors.consent} aria-describedby="consent-d" className="mt-0.5 size-5 shrink-0 accent-navy focus-visible:outline-none" />
                    <span>Давам съгласие House Check да обработва данните ми, за да се свърже с мен и да направи огледа, според <a href="/poveritelnost" target="_blank" className="font-semibold text-navy underline underline-offset-4">политиката за поверителност</a>.</span>
                  </label>
                  <div id="consent-d">{errors.consent && <p role="alert" className="mt-1.5 text-sm font-semibold text-sev-red">{errors.consent}</p>}</div>
                </div>
                {/* Trap for bots: off screen, out of the tab order and of autofill. */}
                <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
                  <label>Оставете празно<input name="extra_info" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
                </div>
                <Button type="submit" className="min-h-14 w-full text-lg">{sending ? 'Изпращаме…' : 'Звъннете ми'}</Button>
              </fieldset>
            </form>
          </section>
        </div>
      </div>
    </div>
  )
}

function Confirmation({ done, phone }: { done: Submitted; phone: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <Ruler className="mb-10" />
      <h1 ref={heading} tabIndex={-1} className="text-3xl outline-none">Благодарим Ви. Ще Ви звъннем.</h1>
      <p className="mt-4 text-lg">В разговора ще уточним адреса, цената и часа на огледа.</p>
      <p className="mt-6">Номер на заявката: <strong className="text-navy" data-testid="request-number">{done.number}</strong></p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <a href={`tel:${phone}`} className={buttonClass('primary')}><Icon name="phone" />{internationalPhone(phone)}</a>
        <a href={done.trackPath} className={buttonClass('secondary')} data-testid="track-link">Вижте заявката</a>
      </div>
    </div>
  )
}
