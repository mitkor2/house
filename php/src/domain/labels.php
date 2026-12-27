<?php
namespace HC\domain\labels;

/** Same texts as src/domain/labels.ts (tests/php/labels.test.ts compares them). */
const ACCESS_LABEL = ['client' => 'Клиентът', 'broker' => 'Брокер', 'owner' => 'Собственик'];
const CALL_OUTCOME_LABEL = ['talked' => 'Говорихме', 'no_answer' => 'Не вдига', 'call_later' => 'Да звънна по-късно', 'declined' => 'Отказва се'];
const CONSTRUCTION_LABEL = ['panel' => 'Панел', 'epk' => 'ЕПК', 'brick' => 'Тухла', 'monolith' => 'Монолит', 'wood_beam' => 'Гредоред', 'unknown' => 'Не знам'];
const CONTACT_ROLE_LABEL = ['buyer' => 'Купувач', 'broker' => 'Брокер', 'agency' => 'Агенция', 'credit_consultant' => 'Кредитен консултант', 'other' => 'Друго'];
const DAY_PART_LABEL = ['morning' => 'Сутрин', 'noon' => 'Обед', 'afternoon' => 'Следобед'];
const DUE_LABEL = ['before_signing' => 'Преди подписване', 'before_moving_in' => 'Преди нанасяне', 'within_month' => 'До един месец', 'at_renovation' => 'При ремонт'];
const NOT_A_CERTIFICATE = 'Докладът описва видимото състояние на достъпните части в деня на огледа. Той не е конструктивно становище или сертификат.';
const NOT_CHECKED_LABEL = ['no_access' => 'Няма достъп', 'behind_furniture' => 'Зад мебели', 'no_device' => 'Няма уред', 'no_plan' => 'Няма чертеж', 'other' => 'Друго'];
const PROPERTY_LABEL = ['apartment' => 'Апартамент', 'house' => 'Къща'];
const ROLE_LABEL = ['admin' => 'Админ', 'engineer' => 'Инженер', 'reviewer' => 'Проверяващ'];
const SEVERITY_LABEL = ['red' => 'Червено', 'yellow' => 'Жълто', 'green' => 'Зелено', 'info' => 'Информация'];
const SEVERITY_MEANING = ['red' => 'Има сериозен проблем. Даваме препоръка какво да направите и какъв специалист да потърсите. Червеното не значи отказ от покупка.', 'yellow' => 'Има проблем, който иска внимание, наблюдение или допълнителна оценка.', 'green' => 'Няма установени съществени видими проблеми.'];
const STAGE_LABEL = ['old' => 'Старо строителство', 'new' => 'Ново строителство'];
const STATUS_LABEL = ['new' => 'Нова', 'calling' => 'За обаждане', 'no_answer' => 'Не вдига', 'scheduled' => 'Насрочен оглед', 'in_progress' => 'Оглед в ход', 'submitted' => 'Предаден оглед', 'in_review' => 'На проверка', 'returned' => 'Върнат за допълване', 'approved' => 'Одобрен доклад', 'sent' => 'Изпратен доклад', 'closed' => 'Приключена', 'cancelled' => 'Отказана'];
