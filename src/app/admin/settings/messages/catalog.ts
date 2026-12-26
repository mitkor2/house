/** Names of the messages the platform sends; `notify` looks up the override by the same name. */
export const MESSAGE_NAMES: Record<string, string> = {
  'request.received': 'Клиент: получихме заявката',
  'request.received.team': 'Екип: нова заявка',
  'appointment.confirmed': 'Клиент: часът е потвърден',
  'appointment.moved': 'Клиент: часът е преместен',
  'appointment.cancelled': 'Клиент: огледът е отказан',
  'appointment.reminder': 'Клиент: напомняне ден по-рано',
  'inspection.submitted': 'Проверяващ: доклад за проверка',
  'inspection.returned': 'Инженер: върнат оглед',
  'report.ready': 'Клиент: докладът е готов',
}
