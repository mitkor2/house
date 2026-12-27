import type { Metadata } from 'next'
import { Badge } from '@/components/ui'
import { requirePage } from '@/server/auth/session'
import { getSetting } from '@/server/settings'
import { ActionForm, AreaField, TextField } from '../action-form'
import { saveTemplate } from '../actions'
import { TEMPLATES } from '@/server/messaging/templates'

export const metadata: Metadata = { title: 'Съобщения' }

export default async function Page() {
  await requirePage('admin')
  const own = await getSetting('messageTemplates')
  return (
    <div className="space-y-6">
      <h1 className="text-2xl sm:text-3xl">Съобщения</h1>
      <p>Всяко съобщение има готов текст. Променете го само ако искате друг. Думите в скоби { } се попълват сами.</p>
      <div className="rounded-card border border-line bg-white shadow-card">
        {Object.entries(TEMPLATES).map(([k, t]) => (
          <details key={k} className="border-b border-line px-5 last:border-b-0">
            <summary className="flex gap-4 after:ml-auto after:shrink-0 after:text-2xl after:font-normal after:text-sand-dark after:content-['+'] min-h-14 items-center py-2 font-semibold text-navy">{t.label}{own[k] && <Badge>Ваш текст</Badge>}</summary>
            <div className="space-y-5 pb-6">
              <p className="text-sm">Може да ползвате: {t.placeholders.join(' ')}</p>
              <ActionForm action={saveTemplate.bind(null, k)}>
                {t.channel === 'email' && <TextField name="subject" label="Тема на имейла" defaultValue={own[k]?.subject ?? t.subject} />}
                <AreaField name="body" label="Текст" rows={t.channel === 'sms' ? 3 : 10} defaultValue={own[k]?.body ?? t.body} />
              </ActionForm>
              {own[k] && <ActionForm action={saveTemplate.bind(null, k)} submit="Върни готовия текст" variant="quiet" confirm="Вашият текст се изтрива. Продължавате ли?"><input type="hidden" name="mode" value="default" /></ActionForm>}
            </div>
          </details>
        ))}
      </div>
    </div>
  )
}
