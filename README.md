# House Check

Платформа за заявки, огледи и доклади: сайт, админ, екран за инженера, проверка от втори човек и доклад за клиента.

## Проба в браузъра, без инсталация

[Отворете тестово копие в GitHub Codespaces](https://codespaces.new/mitkor2/house?ref=claude/sharp-goodall-op2aua) и натиснете „Create codespace“. Нужен е GitHub профил. Първото пускане отнема няколко минути.

Платформата се отваря сама, иначе е в раздел „Ports“ на порт 3000. Пощата е на порт 8025. Адресите се отварят само от Вашия GitHub профил. Въвеждайте само измислени данни. Демо профилите са по-долу.

## Стартиране на Вашия компютър

Нужни са Node.js 22, Docker и Git.

```bash
npm run setup
```

После в два терминала:

```bash
npm run dev
```

```bash
npm run worker
```

- Сайт: http://localhost:3000
- Вход за екипа: http://localhost:3000/login
- Локална поща (нищо не се изпраща навън): http://localhost:8025
- SMS-ите се записват във файлове в `.data/outbox`

Демо профили с парола `demo-parola-2026`: `admin@demo.invalid`, `engineer@demo.invalid`, `engineer2@demo.invalid`, `reviewer@demo.invalid`. Админът сканира QR код при първия вход. Лицата са измислени.

## Кой какво прави

1. **Админ** вижда новата заявка в „Днес“, звъни и записва резултата с едно докосване.
2. Избира инженер и час. Клиентът получава потвърждение, а ден по-рано и напомняне.
3. **Инженер** отваря огледа, избира помещенията и отговаря. Работи и без интернет. Важно: отворете огледа веднъж, докато имате връзка.
4. Инженерът преглежда констатациите и предава.
5. **Проверяващ**, който не е правил огледа, редактира, връща или одобрява.
6. Системата прави PDF и изпраща личен линк на клиента.

Ако клиентът няма имейл, докладът чака в „Доклади“, докато админ въведе адрес.

## Преди първия реален оглед

- [ ] Данни на фирмата, имейл на екипа и срок за пазене на данни в „Настройки“
- [ ] Инженер потвърждава нормите и въпросите „За одобрение“
- [ ] Юрист преглежда „Поверителност“ и „Общи условия“
- [ ] Избран е доставчик за имейл и SMS
- [ ] Поне двама души с различни роли: инженер и проверяващ

## Пускане на platform.housecheck.bg

Нужни са сървър в ЕС с Docker, частно S3 хранилище в ЕС с включени версии на файловете и SMTP доставчик.

1. DNS запис за `platform` към адреса на сървъра. Сегашният сайт на `housecheck.bg` не се променя.
2. Копирайте `deploy/.env.example` като `deploy/.env` и го попълнете.
3. Подготовка на базата и старт:

```bash
docker compose -f deploy/compose.yml --env-file deploy/.env run --rm migrate
```

```bash
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
```

4. Първи админ (паролата се въвежда скрито):

```bash
docker compose -f deploy/compose.yml --env-file deploy/.env run --rm web npm run admin:create
```

При нова версия повторете стъпка 3.

SMS доставчик още няма: добавя се в `src/server/messaging/providers.ts`. Дотогава SMS не стига до клиента.

## Архив и възстановяване

`scripts/backup.sh` прави шифрован архив на базата, проверява го и трие архивите над 30 дни. Снимките и PDF файловете се пазят от версиите на S3 хранилището, не от този архив. Задайте в хранилището правило старите версии да се трият след 30 дни, иначе файловете на изтритите клиенти остават там. Ключът за S3 трябва да може и да изброява файловете: изтриването маха цели папки.

Веднъж създайте ключ и пазете копие извън сървъра:

```bash
openssl rand -base64 48 > /root/housecheck-backup.key && chmod 600 /root/housecheck-backup.key
```

Ред за cron всяка нощ (сменете `/opt/housecheck` с Вашата папка):

```
40 2 * * * cd /opt/housecheck && docker compose -f deploy/compose.yml --env-file deploy/.env run --rm backup
```

Възстановяване в нова празна база:

```bash
docker compose -f deploy/compose.yml --env-file deploy/.env exec db createdb -U hc housecheck_restored
```

```bash
docker compose -f deploy/compose.yml --env-file deploy/.env run --rm backup bash -c 'DATABASE_URL="${DATABASE_URL%/*}/housecheck_restored" /scripts/restore.sh /backups/ИМЕ-НА-АРХИВА.dump.enc'
```

После насочете `DATABASE_URL` към нея и рестартирайте. Пробвайте го веднъж на тримесечие. Пазете копие на `APP_SECRET` и на ключа за архива отделно. След възстановяване изтрийте отново клиентите, поискали изтриване след датата на архива.

## Проверки

```bash
npm run typecheck && npm run lint && npm test && npm run test:integration
```

Решенията са в `DECISIONS.md`, заданието е в `docs/PROMPT.md`.
