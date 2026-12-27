'use client'
import { unstable_isUnrecognizedActionError as isOldPage, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button, buttonClass, cx, Field, inputClass, Notice, Ruler } from '@/components/ui'
import { ACCESS_LABEL, CONSTRUCTION_LABEL, CONTACT_ROLE_LABEL, DAY_PART_LABEL, PROPERTY_LABEL, STAGE_LABEL } from '@/domain/labels'
import { quote } from '@/domain/pricing'
import { CALL_TIMES, firstInvalidStep, HOUR_NOT_RESERVED, stepErrors, stepOfField, type FormErrors, type FormFacts, type RequestDraft } from '@/domain/request-form'
import { fromPrice, internationalPhone } from '@/domain/site'
import { formatEuro, parseArea } from '@/domain/units'
import type { PublicPackage } from '@/server/site/data'
import { REF_KEY } from '../ref-keeper'
import { submit } from './actions'
import { store, type Done } from './draft-store'

const TITLES = ['Пакет', 'Имот', 'Кога', 'Контакт']
const useHydrated = () => useSyncExternalStore(() => () => {}, () => true, () => false)
type Set = (p: Partial<RequestDraft>) => void

/** The final price for what is filled in so far, or null when it cannot be calculated yet. */
function indicativePrice(d: RequestDraft, packages: PublicPackage[]): number | null {
  const tiers = packages.find((p) => p.level === d.package)?.tiers
  const area = parseArea(d.area)
  if (!tiers || !d.propertyType || !area) return null
  // Tiers already hold final prices, so no VAT is added here.
  return quote(tiers.map((t) => ({ ...t, netCents: t.grossCents })), d.propertyType, area, 0)?.grossCents ?? null
}

export function RequestForm({ packages, phone, facts, places }: { packages: PublicPackage[]; phone: string; facts: FormFacts; places: string[] }) {
  const { draft, done } = useSyncExternalStore(store.subscribe, store.get, store.server)
  const hydrated = useHydrated()
  const params = useSearchParams()
  const [errors, setErrors] = useState<FormErrors>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const trap = useRef<HTMLInputElement>(null)

  const wanted = Math.min(4, Math.max(1, Number(params.get('stapka')) || 1)) - 1
  const step = Math.min(wanted, firstInvalidStep(draft, facts), 3)

  const chosen = params.get('paket')
  useEffect(() => {
    if (!chosen) return
    if (chosen === 'unsure' || packages.some((p) => p.level === chosen)) store.patch({ package: chosen as RequestDraft['package'] })
    window.history.replaceState(null, '', '/zayavi')
  }, [chosen, packages])

  const go = (n: number) => {
    window.history.pushState(null, '', `/zayavi?stapka=${n + 1}`)
    window.scrollTo({ top: 0 })
    requestAnimationFrame(() => heading.current?.focus())
  }
  const showErrors = (e: FormErrors) => {
    setErrors(e)
    // After React has painted the messages.
    requestAnimationFrame(() => {
      const el = form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid="true"] input')
      el?.focus({ preventScroll: true })
      el?.closest('[data-field]')?.scrollIntoView({ block: 'center' })
    })
  }
  const set: Set = (p) => {
    store.patch(p)
    const touched = Object.keys(p)
    if (Object.keys(errors).length) setErrors(Object.fromEntries(Object.entries(errors).filter(([k]) => !touched.includes(k.split('.')[0]!))))
  }

  async function next() {
    if (sending) return
    setFailure(null)
    const e = stepErrors(step, draft, facts)
    if (Object.keys(e).length) return showErrors(e)
    setErrors({})
    if (step < 3) return go(step + 1)
    setSending(true)
    try {
      let ref = ''
      try { ref = sessionStorage.getItem(REF_KEY) ?? '' } catch { /* storage is blocked */ }
      const r = await submit({ ...draft, ref, extra: trap.current?.value ?? '' })
      if (r.ok) {
        window.history.replaceState(null, '', '/zayavi?gotovo=1')
        store.finish(r.data)
        window.scrollTo({ top: 0 })
      } else {
        const fields = Object.entries(r.fields ?? {})
        const first = Math.min(...fields.map(([k]) => stepOfField(k)))
        if (fields.length && first < step) go(first)
        if (fields.length) showErrors(Object.fromEntries(fields))
        setFailure(r.error)
      }
    } catch (e) {
      // The site was updated while this tab was open: trying again from the old page can never work.
      setFailure(isOldPage(e) ? 'Обновихме сайта, докато попълвахте. Въведеното е запазено в този раздел. Презаредете страницата и изпратете отново.' : 'Няма връзка. Въведеното е запазено в този раздел. Опитайте отново.')
    } finally {
      setSending(false)
    }
  }

  if (hydrated && params.get('gotovo') && done) return <Confirmation done={done} phone={phone} />

  const price = indicativePrice(draft, packages)
  const pkg = packages.find((p) => p.level === draft.package)
  return (
    <div className="-mb-16 bg-page pb-16 pt-8 sm:-mb-20 sm:pb-20 sm:pt-12">
      <div className="mx-auto max-w-2xl px-4">
      <h1 className="text-3xl sm:text-4xl">Заяви оглед</h1>
      <noscript><p className="mt-4 border-l-4 border-sand bg-warm p-4">Формата иска включен JavaScript. Може и да ни се обадите: {internationalPhone(phone)}.</p></noscript>
      <form ref={form} noValidate data-ready={hydrated} onSubmit={(e) => { e.preventDefault(); void next() }} className="mt-6 rounded-2xl border border-line bg-white p-4 shadow-card sm:p-8">
        <div className="mb-8">
          <h2 ref={heading} tabIndex={-1} className="text-xl outline-none">Стъпка {step + 1} от 4: {TITLES[step]}</h2>
          <div aria-hidden className="mt-3 grid grid-cols-4 gap-1.5">{TITLES.map((t, i) => <span key={t} className={cx('border-t-4 pt-1.5 text-sm', i < step ? 'border-navy' : i === step ? 'border-sand font-semibold text-navy' : 'border-line')}><span className="hidden sm:inline">{t}</span></span>)}</div>
        </div>
        {failure && <div className="mb-6"><Notice tone="error">{failure} Може и да ни се обадите: <a className="whitespace-nowrap font-semibold underline" href={`tel:${phone}`}>{internationalPhone(phone)}</a>.</Notice></div>}
        <fieldset disabled={!hydrated || sending} className="min-w-0 space-y-7">
          {step === 0 && <PackageStep d={draft} set={set} errors={errors} packages={packages} />}
          {step === 1 && <PropertyStep d={draft} set={set} errors={errors} places={places} />}
          {step === 2 && <WhenStep d={draft} set={set} errors={errors} facts={facts} />}
          {step === 3 && <ContactStep d={draft} set={set} errors={errors} />}
          {/* Trap for bots: off screen, out of the tab order and of autofill. */}
          <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label>Оставете празно<input ref={trap} name="extra_info" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
          </div>
          {step > 0 && (
            <div aria-live="polite" className="rounded-card border border-line bg-warm px-5 py-4" data-testid="price">
              {price !== null ? (
                <><p>Ориентировъчна крайна цена</p><p className="text-2xl font-bold text-navy">{formatEuro(price)} <span className="text-base font-normal text-ink">с ДДС</span></p></>
              ) : draft.package === 'unsure' ? <p>Ще Ви кажем цената, когато изберем заедно пакета.</p>
                : pkg?.tiers.length ? <p>Цената ще се появи, когато изберете вид имот и площ. {fromPrice(pkg.tiers)} с ДДС.</p>
                  : <p>Пакет „{pkg?.name}“: цена по запитване. Ще Ви я кажем по телефона.</p>}
            </div>
          )}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            {step > 0 ? <Button variant="secondary" onClick={() => { setErrors({}); setFailure(null); go(step - 1) }}>Назад</Button> : <span />}
            <Button type="submit" className="px-10">{step < 3 ? 'Напред' : sending ? 'Изпращаме…' : 'Изпратете заявката'}</Button>
          </div>
        </fieldset>
      </form>
      </div>
    </div>
  )
}

type StepProps = { d: RequestDraft; set: Set; errors: FormErrors }

function PackageStep({ d, set, errors, packages }: StepProps & { packages: PublicPackage[] }) {
  const options = [
    ...packages.map((p) => ({ v: p.level as string, name: p.name, price: fromPrice(p.tiers), text: `${p.audience}. ${p.durationLabel}.`, main: p.featured })),
    { v: 'unsure', name: 'Не съм сигурен, посъветвайте ме', price: null, text: 'Ще изберем заедно по телефона.', main: false },
  ]
  return (
    <Group legend="Кой пакет искате?" error={errors.package}>
      <div className="space-y-3">
        {options.map((o) => (
          <label key={o.v} className={CHOICE}>
            <input type="radio" name="package" checked={d.package === o.v} onChange={() => set({ package: o.v as RequestDraft['package'] })} className={cx(DOT, 'mt-1')} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline justify-between gap-x-4">
                <span className="text-lg font-semibold text-navy">{o.name}</span>
                {o.v !== 'unsure' && <span className="font-semibold text-navy">{o.price ? `${o.price} с ДДС` : 'По запитване'}</span>}
              </span>
              <span className="block">{o.text}{o.main && ' Основният ни пакет.'}</span>
            </span>
          </label>
        ))}
      </div>
    </Group>
  )
}

function PropertyStep({ d, set, errors, places }: StepProps & { places: string[] }) {
  return (
    <>
      <Chips name="propertyType" legend="Вид имот" labels={PROPERTY_LABEL} value={d.propertyType} onPick={(v) => set({ propertyType: v })} error={errors.propertyType} />
      <Text k="city" label="Град или село" d={d} set={set} errors={errors} list="places" hint="За село добавете и областта." autoComplete="off" />
      <datalist id="places">{places.map((p) => <option key={p} value={p} />)}</datalist>
      <Text k="district" label="Квартал" d={d} set={set} errors={errors} hint="Ако няма квартал, оставете празно." />
      <Text k="address" label="Адрес" optional d={d} set={set} errors={errors} hint="Може да го кажете и по телефона." autoComplete="off" />
      <div className="grid gap-7 sm:grid-cols-3 sm:gap-4">
        <Text k="area" label="Площ, кв.м" d={d} set={set} errors={errors} inputMode="decimal" />
        {d.propertyType !== 'house' && <Text k="floor" label="Етаж" d={d} set={set} errors={errors} />}
        <Text k="rooms" label="Брой стаи" d={d} set={set} errors={errors} inputMode="numeric" />
      </div>
      <Chips name="stage" legend="Строителство" labels={{ old: 'Старо', new: 'Ново' } satisfies Record<keyof typeof STAGE_LABEL, string>} value={d.stage} onPick={(v) => set({ stage: v })} error={errors.stage} />
      <Chips name="construction" legend="Конструкция" labels={CONSTRUCTION_LABEL} value={d.construction} onPick={(v) => set({ construction: v })} error={errors.construction} />
      <Text k="listingUrl" label="Линк към обява" optional d={d} set={set} errors={errors} type="url" inputMode="url" />
    </>
  )
}

function WhenStep({ d, set, errors, facts }: StepProps & { facts: FormFacts }) {
  const setSlot = (i: number, p: Partial<RequestDraft['slots'][number]>) => set({ slots: d.slots.map((s, j) => (j === i ? { ...s, ...p } : s)) })
  return (
    <>
      <Notice>{HOUR_NOT_RESERVED}</Notice>
      <label className={CHOICE}>
        <input type="checkbox" checked={d.asap} onChange={(e) => set({ asap: e.target.checked })} className={DOT} />
        <span className="font-semibold text-navy">Възможно най-скоро</span>
      </label>
      {!d.asap && (
        <div className="space-y-5">
          <p className="font-semibold text-navy">Или посочете до 3 удобни интервала</p>
          {d.slots.map((s, i) => (
            <div key={i} role="group" aria-label={`Интервал ${i + 1}`} className="space-y-4 rounded-card border border-line p-4">
              <div className="flex items-end justify-between gap-4">
                <div data-field className="flex-1">
                  <Field id={`slot-${i}`} label="Дата" error={errors[`slots.${i}.date`]}>
                    <input id={`slot-${i}`} type="date" min={facts.today} value={s.date} onChange={(e) => setSlot(i, { date: e.target.value })} aria-invalid={!!errors[`slots.${i}.date`]} aria-describedby={`slot-${i}-d`} className={inputClass} />
                  </Field>
                </div>
                {d.slots.length > 1 && <Button variant="quiet" onClick={() => set({ slots: d.slots.filter((_, j) => j !== i) })} aria-label={`Махнете интервал ${i + 1}`}>Махнете</Button>}
              </div>
              <Chips name={`part-${i}`} legend="Част от деня" labels={DAY_PART_LABEL} value={s.part} onPick={(v) => setSlot(i, { part: v })} error={errors[`slots.${i}.part`]} />
            </div>
          ))}
          {d.slots.length < 3 && <Button variant="secondary" onClick={() => set({ slots: [...d.slots, { date: '', part: '' }] })}>Добавете интервал</Button>}
        </div>
      )}
      <Text k="signingDeadline" label="Срок за подписване" optional type="date" min={facts.today} d={d} set={set} errors={errors} hint="Ако вече имате дата за договор." />
      <Chips name="accessBy" legend="Кой ще отвори имота?" labels={{ ...ACCESS_LABEL, client: 'Аз' }} value={d.accessBy} onPick={(v) => set({ accessBy: v })} error={errors.accessBy} />
    </>
  )
}

function ContactStep({ d, set, errors }: StepProps) {
  return (
    <>
      <Text k="name" label="Име" d={d} set={set} errors={errors} autoComplete="name" />
      <Text k="phone" label="Телефон" d={d} set={set} errors={errors} type="tel" inputMode="tel" autoComplete="tel" />
      <Text k="email" label="Имейл" optional d={d} set={set} errors={errors} type="email" inputMode="email" autoComplete="email" hint="Ще ни трябва, преди да изпратим доклада." />
      <Chips name="callTime" legend="Кога да Ви се обадим?" optional labels={Object.fromEntries(CALL_TIMES.map((t) => [t, t])) as Record<(typeof CALL_TIMES)[number], string>} value={d.callTime} onPick={(v) => set({ callTime: v })} />
      <Chips name="contactRole" legend="Вие сте" labels={CONTACT_ROLE_LABEL} value={d.contactRole} onPick={(v) => set({ contactRole: v })} error={errors.contactRole} />
      <Field id="note" label="Бележка" optional error={errors.note}>
        <textarea id="note" rows={4} maxLength={2000} value={d.note} onChange={(e) => set({ note: e.target.value })} aria-describedby="note-d" className={inputClass} />
      </Field>
      <div data-field data-invalid={!!errors.consent}>
        <label className={CHOICE}>
          <input type="checkbox" checked={d.consent} onChange={(e) => set({ consent: e.target.checked })} aria-invalid={!!errors.consent} aria-describedby="consent-d" className={cx(DOT, 'mt-0.5')} />
          <span>Давам съгласие House Check да обработва данните ми, за да се свърже с мен и да направи огледа, според <a href="/poveritelnost" target="_blank" className="font-semibold text-navy underline underline-offset-4">политиката за поверителност</a>.</span>
        </label>
        <div id="consent-d">{errors.consent && <p role="alert" className="mt-1.5 text-sm font-semibold text-sev-red">{errors.consent}</p>}</div>
      </div>
    </>
  )
}

const CHOICE = 'flex cursor-pointer items-start gap-3 rounded-card border border-control bg-white p-4 transition-colors duration-150 hover:border-navy has-[:checked]:border-navy has-[:checked]:bg-warm has-[:checked]:shadow-[inset_0_0_0_1px_var(--color-navy)] has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-sand'
const DOT = 'size-5 shrink-0 accent-navy focus-visible:outline-none'

function Group({ legend, optional, error, children }: { legend: string; optional?: boolean; error?: string; children: React.ReactNode }) {
  return (
    <fieldset data-field data-invalid={!!error} className="min-w-0">
      <legend className="mb-2 font-semibold text-navy">{legend}{optional && <span className="font-normal text-ink"> (по желание)</span>}</legend>
      {children}
      {error && <p role="alert" className="mt-1.5 text-sm font-semibold text-sev-red">{error}</p>}
    </fieldset>
  )
}
function Chips<K extends string>({ name, legend, labels, value, onPick, error, optional }: { name: string; legend: string; labels: Record<K, string>; value: K | ''; onPick: (v: K) => void; error?: string; optional?: boolean }) {
  return (
    <Group legend={legend} error={error} optional={optional}>
      <div className="flex flex-wrap gap-2">
        {(Object.entries(labels) as [K, string][]).map(([k, label]) => (
          <label key={k} className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-md border border-control bg-white px-4 text-navy has-[:checked]:border-navy has-[:checked]:bg-warm-2 has-[:checked]:shadow-[inset_0_0_0_1px_var(--color-navy)] has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-sand">
            <input type="radio" name={name} checked={value === k} onChange={() => onPick(k)} className={DOT} />{label}
          </label>
        ))}
      </div>
    </Group>
  )
}
type TextKey = 'city' | 'district' | 'address' | 'area' | 'floor' | 'rooms' | 'listingUrl' | 'signingDeadline' | 'name' | 'phone' | 'email'
const LIMIT: Record<TextKey, number> = { city: 80, district: 80, address: 200, area: 12, floor: 4, rooms: 3, listingUrl: 500, signingDeadline: 10, name: 120, phone: 40, email: 200 }
function Text({ k, label, optional, hint, d, set, errors, ...rest }: StepProps & { k: TextKey; label: string; optional?: boolean; hint?: string } & Omit<React.ComponentProps<'input'>, 'list'> & { list?: string }) {
  return (
    <div data-field>
      <Field id={k} label={label} optional={optional} hint={hint} error={errors[k]}>
        <input id={k} name={k} maxLength={rest.type === 'date' ? undefined : LIMIT[k]} value={d[k]} onChange={(e) => set({ [k]: e.target.value })} aria-invalid={!!errors[k]} aria-describedby={`${k}-d`} className={inputClass} {...rest} />
      </Field>
    </div>
  )
}

function Confirmation({ done, phone }: { done: Done; phone: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <Ruler className="mb-10" />
      <h1 ref={heading} tabIndex={-1} className="text-3xl outline-none">Получихме заявката Ви</h1>
      <p className="mt-6">Номер на заявката</p>
      <p className="text-3xl font-bold text-navy" data-testid="request-number">{done.number}</p>
      {done.grossCents !== null && <p className="mt-2">Цена: <strong className="text-navy">{formatEuro(done.grossCents)}</strong> с ДДС</p>}
      <div className="mt-8"><Notice>{HOUR_NOT_RESERVED}</Notice></div>
      <p className="mt-8">От личния си линк виждате докъде е стигнала заявката. Запазете го.</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <a href={done.trackPath} className={buttonClass('primary')} data-testid="track-link">Проследете заявката</a>
        <CopyLink path={done.trackPath} />
      </div>
      <p className="mt-8">Спешно е? Обадете се: <a href={`tel:${phone}`} className="inline-flex min-h-12 items-center font-semibold text-navy underline underline-offset-4">{internationalPhone(phone)}</a></p>
    </div>
  )
}
function CopyLink({ path }: { path: string }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  return (
    <div>
      <Button variant="secondary" className="w-full" onClick={() => navigator.clipboard.writeText(new URL(path, window.location.origin).toString()).then(() => setCopied('yes'), () => setCopied('no'))}>Копирайте линка</Button>
      <p role="status" className="mt-1 text-sm">{copied === 'yes' ? 'Линкът е копиран.' : copied === 'no' ? 'Копирането не стана. Отворете линка и го запазете от браузъра.' : ''}</p>
    </div>
  )
}
