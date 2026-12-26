export const ENTITY_LABEL: Record<string, string> = {
  request: 'Заявка', user: 'Човек', setting: 'Настройка', package: 'Пакет', checklist_version: 'Въпросник', recommendation: 'Препоръка',
  inspection: 'Оглед', report: 'Доклад', report_link: 'Линк към доклад', appointment: 'Час', client: 'Клиент', partner: 'Партньор',
}
/** An action without a label is shown by its code. */
export const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Вход', 'auth.mfa_enrolled': 'Включена втора стъпка', 'request.transition': 'Смяна на състояние',
  'user.create': 'Нов профил', 'user.update': 'Промяна на профил', 'user.activate': 'Пуснат профил', 'user.deactivate': 'Спрян профил', 'auth.password_changed': 'Сменена парола', 'user.password_reset': 'Нова временна парола', 'user.mfa_reset': 'Нулирана втора стъпка',
  'setting.update': 'Промяна на настройка', 'package.update': 'Промяна на пакет', 'price_rules.update': 'Промяна на цени',
  'recommendation.create': 'Нова препоръка', 'recommendation.update': 'Промяна на препоръка', 'recommendation.delete': 'Изтрита препоръка',
  'checklist.draft_create': 'Нова чернова', 'checklist.draft_discard': 'Изтрита чернова', 'checklist.publish': 'Публикувана версия', 'checklist.approve': 'Одобрение', 'checklist.item': 'Промяна на въпрос',
  'checklist.section': 'Промяна на раздел', 'checklist.add': 'Нов въпрос', 'checklist.rule': 'Промяна на правило',
}
