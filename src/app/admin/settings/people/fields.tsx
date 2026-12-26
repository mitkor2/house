import type { Role } from '@/domain/workflow'
import { ChecksField, TextField } from '../action-form'

export function PersonFields({ value }: { value?: { name: string; email: string; phone: string; fee: string; roles: Role[] } }) {
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField name="name" label="Име" defaultValue={value?.name} autoComplete="off" hint="Излиза в доклада." />
        <TextField name="email" label="Имейл за вход" type="email" defaultValue={value?.email} autoComplete="off" />
        <TextField name="phone" label="Телефон" optional type="tel" defaultValue={value?.phone} autoComplete="off" />
        <TextField name="fee" label="Възнаграждение за оглед, €" optional inputMode="decimal" defaultValue={value?.fee} hint="Вижда се само от админ." />
      </div>
      <ChecksField name="roles" legend="Роли" options={[['admin', 'Админ'], ['engineer', 'Инженер'], ['reviewer', 'Проверяващ']]} defaults={value?.roles ?? []} />
    </>
  )
}
