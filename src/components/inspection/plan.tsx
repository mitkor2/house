'use client'
import { Card } from '@/components/ui'
import { useCtx } from './ctx'
import { AddPhotos, PhotoStrip } from './photos'

export function PlanCard() {
  const { state } = useCtx()
  const plans = state.photos.filter((p) => p.kind === 'plan')
  return (
    <Card className="space-y-3 !p-4">
      <div><h2 className="text-lg">Чертеж</h2><p className="text-sm">{plans.length ? 'Точките на констатациите се поставят при предаването.' : 'По желание. Снимка или изображение на плана.'}</p></div>
      <PhotoStrip photos={plans} />
      <AddPhotos target={{ scope: 'general', kind: 'plan' }} />
    </Card>
  )
}
