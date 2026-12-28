'use client'
import { useState, useSyncExternalStore } from 'react'
import { askBrowser, hide, type InstallGuide, installGuide, isHidden, isInstalled, subscribe } from '@/client/install'
import { Sheet } from '@/components/inspection/sheet'
import { Icon } from '@/components/icons'
import { Button, buttonClass, cx } from '@/components/ui'

const STEPS: Record<InstallGuide, string[]> = {
  ios: ['Отворете тази страница в Safari.', 'Натиснете бутона за споделяне: квадрат със стрелка нагоре.', 'Изберете добавяне към началния екран (Add to Home Screen) и потвърдете.'],
  android: ['Отворете тази страница в Chrome.', 'Натиснете трите точки горе вдясно.', 'Изберете инсталиране на приложението или добавяне към началния екран и потвърдете.'],
  mac: ['Отворете менюто „File“ („Файл“) в Safari.', 'Изберете добавяне в Dock (Add to Dock) и потвърдете.'],
  firefox: ['Firefox не може да инсталира приложението.', 'Отворете тази страница в Chrome или Edge и натиснете отново „Свали приложението“.'],
  desktop: ['Отворете тази страница в Chrome или Edge.', 'Натиснете иконата за инсталиране в десния край на адресната лента.', 'Потвърдете. Иконата на House Check се появява при другите Ви програми.'],
}
const LOOK = {
  link: buttonClass('quiet', 'w-full'),
  button: buttonClass('secondary', 'w-full'),
  menu: 'hidden min-h-12 w-full items-center gap-3 rounded-lg px-3 text-sm font-semibold transition-colors duration-150 hover:bg-white/8 lg:flex',
}

/** „Свали приложението“. Absent inside the application itself. `bar` is a line for phones that can be put away. */
export function InstallApp({ look }: { look: keyof typeof LOOK | 'bar' }) {
  const show = useSyncExternalStore(subscribe, () => !isInstalled() && !(look === 'bar' && isHidden()), () => false)
  const [steps, setSteps] = useState<string[] | null>(null)
  if (!show) return null
  const start = async () => { if (!(await askBrowser().catch(() => false))) setSteps(STEPS[installGuide(navigator.userAgent, navigator.maxTouchPoints)]) }
  return (
    <>
      {look === 'bar' ? (
        <div className="mb-5 flex items-center gap-1 rounded-card border border-line bg-white py-1 pl-1 shadow-card lg:hidden print:hidden">
          <button type="button" onClick={start} className={buttonClass('quiet', 'flex-1 !justify-start !px-3')}><Icon name="download" />Свали приложението</button>
          <button type="button" onClick={hide} aria-label="Скрий предложението за приложението" className="grid size-12 shrink-0 place-items-center text-navy"><Icon name="close" /></button>
        </div>
      ) : <button type="button" onClick={start} className={cx(LOOK[look])}><Icon name="download" />Свали приложението</button>}
      {steps && (
        <Sheet title="Свали приложението" onClose={() => setSteps(null)} footer={<Button className="w-full" onClick={() => setSteps(null)}>Разбрах</Button>}>
          <ol className="list-decimal space-y-2 pl-6 text-ink">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <p className="text-sm text-ink">Ако вече е инсталирано, отворете го от иконата „House Check“.</p>
        </Sheet>
      )}
    </>
  )
}
