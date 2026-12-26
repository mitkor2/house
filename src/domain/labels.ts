/** Bulgarian labels for every enum shown in the UI. A status names the thing it describes, so it reads right on its own. */
export const STATUS_LABEL = {
  new: 'Нова', calling: 'За обаждане', no_answer: 'Не вдига', scheduled: 'Насрочен оглед', in_progress: 'Оглед в ход',
  submitted: 'Предаден оглед', in_review: 'На проверка', returned: 'Върнат за допълване', approved: 'Одобрен доклад', sent: 'Изпратен доклад',
  closed: 'Приключена', cancelled: 'Отказана',
} as const
export const ROLE_LABEL = { admin: 'Админ', engineer: 'Инженер', reviewer: 'Проверяващ' } as const
export const SEVERITY_LABEL = { red: 'Червено', yellow: 'Жълто', green: 'Зелено', info: 'Информация' } as const
export const SEVERITY_MEANING = {
  red: 'Има сериозен проблем. Даваме препоръка какво да направите и какъв специалист да потърсите. Червеното не значи отказ от покупка.',
  yellow: 'Има проблем, който иска внимание, наблюдение или допълнителна оценка.',
  green: 'Няма установени съществени видими проблеми.',
} as const
export const DUE_LABEL = {
  before_signing: 'Преди подписване', before_moving_in: 'Преди нанасяне', within_month: 'До един месец', at_renovation: 'При ремонт',
} as const
export const PROPERTY_LABEL = { apartment: 'Апартамент', house: 'Къща' } as const
export const STAGE_LABEL = { old: 'Старо строителство', new: 'Ново строителство' } as const
export const CONSTRUCTION_LABEL = {
  panel: 'Панел', epk: 'ЕПК', brick: 'Тухла', monolith: 'Монолит', wood_beam: 'Гредоред', unknown: 'Не знам',
} as const
export const DAY_PART_LABEL = { morning: 'Сутрин', noon: 'Обед', afternoon: 'Следобед' } as const
export const ACCESS_LABEL = { client: 'Клиентът', broker: 'Брокер', owner: 'Собственик' } as const
export const CONTACT_ROLE_LABEL = {
  buyer: 'Купувач', broker: 'Брокер', agency: 'Агенция', credit_consultant: 'Кредитен консултант', other: 'Друго',
} as const
export const CALL_OUTCOME_LABEL = {
  talked: 'Говорихме', no_answer: 'Не вдига', call_later: 'Да звънна по-късно', declined: 'Отказва се',
} as const
export const NOT_CHECKED_LABEL = {
  no_access: 'Няма достъп', behind_furniture: 'Зад мебели', no_device: 'Няма уред', no_plan: 'Няма чертеж', other: 'Друго',
} as const
export const NOT_A_CERTIFICATE =
  'Докладът описва видимото състояние на достъпните части в деня на огледа. Той не е конструктивно становище или сертификат.'
