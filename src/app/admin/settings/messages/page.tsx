import type { Metadata } from 'next'
import { Badge } from '@/components/ui'
import { requirePage } from '@/server/auth/session'
import { db } from '@/server/db'
import { getSetting } from '@/server/settings'
import { ActionForm, AreaField, TextField } from '../action-form'
import { saveTemplate } from '../actions'
import { MESSAGE_NAMES } from './catalog'

export const metadata: Metadata = { title: 'Съобщения' }

export default async function Page() {
  await requirePage('admin')
  const [own, used] = await Promise.all([getSetting('messageTemplates'), db.messageLog.findMany({ distinct: ['template'], select: { template: true } })])
  const keys = [...new Set([...Object.keys(MESSAGE_NAMES), ...used.map((m) => m.template), ...Object.keys(own)])]
  return (
    <div className="space-y-6">
      <h1 className="text-2xl">Съобщения</h1>
      <p>Всяко съобщение има готов текст. Напишете свой само ако искате да го смените.</p>
      <div className="rounded-card border border-line bg-white">
        {keys.map((k) => (
          <details key={k} className="border-b border-line px-5 last:border-b-0">
            <summary className="flex gap-4 after:ml-auto after:shrink-0 after:text-2xl after:font-normal after:text-sand-dark after:content-['+'] min-h-14 items-center py-2 font-semibold text-navy">{MESSAGE_NAMES[k] ?? k}{own[k] && <Badge>Ваш текст</Badge>}</summary>
            <div className="space-y-5 pb-6">
              <ActionForm action={saveTemplate.bind(null, k)}>
                <TextField name="subject" label="Тема на имейла" optional defaultValue={own[k]?.subject} />
                <AreaField name="body" label="Текст" rows={8} defaultValue={own[k]?.body} />
              </ActionForm>
              {own[k] && <ActionForm action={saveTemplate.bind(null, k)} submit="Върнете готовия текст" variant="quiet" confirm="Вашият текст се изтрива. Продължавате ли?"><input type="hidden" name="mode" value="default" /></ActionForm>}
            </div>
          </details>
        ))}
      </div>
    </div>
  )
}
