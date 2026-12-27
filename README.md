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
3. **Проверяващ** (или админ) отваря огледа, избира помещенията и отговаря. Работи и без интернет. Важно: отворете огледа веднъж, докато имате връзка.
4. Същият човек преглежда констатациите и предава.
5. **Друг проверяващ** или админ, който не е правил огледа, редактира, връща или одобрява.
6. Системата прави PDF и изпраща личен линк на клиента.

Ако клиентът няма имейл, докладът чака в „Доклади“, докато админ въведе адрес.

## Преди първия реален оглед

- [ ] Данни на фирмата, имейл на екипа и срок за пазене на данни в „Настройки“
- [ ] Инженер потвърждава нормите и въпросите „За одобрение“
- [ ] Юрист преглежда „Поверителност“ и „Общи условия“
- [ ] Избран е доставчик за имейл и SMS
- [ ] Поне двама души: никой не одобрява собствения си оглед

## Двата адреса

- `housecheck.bg`: сайтът за клиенти, проследяване на заявка и доклади.
- `app.housecheck.bg`: вход за админ, инженери и проверяващи.

Това е едно приложение. `APP_URL` е адресът на екипа, `SITE_URL` е сайтът. Ако `SITE_URL` е празно, всичко е на `APP_URL`.

## Пускане на споделен хостинг (SuperHosting)

Споделеният хостинг няма Node.js и PostgreSQL. За него има копие на сървърната част на PHP и MariaDB в папка `php/`. Екраните са същите. Как е направено: `docs/PHP.md`.

```bash
bash scripts/php-release.sh
```

Командата прави два архива в `.data/release`: `app.zip` се разархивира извън папките на сайта, `public.zip` в уеб папката. Настройките се попълват по `php/config.example.php` и не се качват в репото. На хостинга се пускат веднъж `php/bin/migrate.php`, `php/bin/seed.php` и `php/bin/admin.php <имейл> <име>`. Последната показва временната парола само веднъж. Във „Cron Jobs“ се добавя `php/bin/cron.php` на всеки 5 минути.

При `mail_driver` = `file` писмата не се изпращат, а се пазят във файл. За истинско изпращане: `smtp`.

Докато формата за заявка не е пусната, на `housecheck.bg` стои статично копие с телефон вместо форма:

```bash
node scripts/export-site.mjs http://localhost:3000 site-export
```

## Друга възможност: собствен сървър

Нужен е сървър в ЕС с Ubuntu 24.04, поне 2 ядра и 4 GB памет.

1. Попълнете копие на `deploy/cloud-init.example.yaml` и го сложете в полето „cloud-init“ при създаване на сървъра. Не го качвайте в репото.
2. Насочете DNS запис `app` от тип A към IPv4 адреса на сървъра. Не добавяйте запис AAAA. Сертификатът за https идва сам. Ако записът е направен след пускането на сървъра, изпълнете командата по-долу, за да не чакате.
3. Влезте с временната парола. Системата ще поиска нова парола и втора стъпка за вход.

На вече пуснат сървър същото прави (и при нова версия). Паролите и данните остават:

```bash
bash /opt/housecheck/deploy/install.sh
```

Ако инсталацията спре, причината е в `/var/log/housecheck-install.log`. Повторен опит: `bash /root/install.sh`.

Без имейл и временна парола в cloud-init първият админ се създава с:

```bash
cd /opt/housecheck && docker compose -f deploy/compose.yml --env-file deploy/.env run --rm web npm run -s admin:create
```

Когато и сайтът за клиенти се мести на сървъра: в `deploy/.env` сложете `DOMAINS='app.housecheck.bg, housecheck.bg, www.housecheck.bg'` и `SITE_URL=https://housecheck.bg`, насочете DNS записите и пуснете същата команда.

Без `SMTP_HOST` имейлите не се изпращат, а се пазят във файл на сървъра.

SMS доставчик още няма: добавя се в `src/server/messaging/providers.ts`. Дотогава SMS не стига до клиента.

### Снимки и PDF в Cloudflare R2

По избор, вместо на диска на сървъра. Решава се преди първата инсталация: качените файлове не се местят сами.

1. В R2 направете частно хранилище с юрисдикция „European Union“. После тя не може да се смени.
2. Направете ключ „Object Read & Write“ само за това хранилище.
3. Попълнете `S3_ENDPOINT` (`https://<номер на акаунта>.eu.r2.cloudflarestorage.com`), `S3_BUCKET`, `S3_ACCESS_KEY` и `S3_SECRET_KEY` в текста за cloud-init. Ключовете не се пазят в хранилището с кода.

Инсталаторът записва, отваря и изтрива един пробен файл и спира, ако ключът е грешен. Същата проверка по всяко време:

```bash
cd /opt/housecheck && docker compose -f deploy/compose.yml --env-file deploy/.env run --rm --no-deps web npm run -s storage:check
```

R2 не пази стари версии: изтрит файл не се връща, а нощният архив съдържа само базата.

## Архив и възстановяване

`scripts/backup.sh` прави шифрован архив на базата, проверява го и трие архивите над 30 дни. При `STORAGE_DRIVER=local` снимките и PDF файловете влизат в отделен архив, пази се за последните 3-4 дни. Архивите са на същия сървър, в `/var/backups/housecheck`: копирайте ги редовно и на друго място. При S3 хранилище с версии: задайте в него правило старите версии да се трият след 30 дни, иначе файловете на изтритите клиенти остават там. Ключът за S3 трябва да може и да изброява файловете: изтриването маха цели папки.

`install.sh` създава ключа и нощната задача сам. Пазете копие на `/root/housecheck-backup.key` извън сървъра. Без него архивите не се отварят. Ако сървърът не е пуснат с `install.sh`, веднъж създайте ключ:

```bash
test -f /root/housecheck-backup.key || (umask 077; openssl rand -base64 48 > /root/housecheck-backup.key)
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

Снимките и PDF файловете се връщат от архива със същата дата:

```bash
docker compose -f deploy/compose.yml --env-file deploy/.env run --rm -v housecheck-prod_files:/restore backup bash -o pipefail -c 'openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass file:$BACKUP_PASSPHRASE_FILE -in /backups/ИМЕ-НА-АРХИВА.files.tar.enc | tar -C /restore -xf -'
```

На нов сървър първо пуснете `install.sh`, после сложете стария ключ в `/root/housecheck-backup.key`, старата стойност на `APP_SECRET` в `deploy/.env` и архивите в `/var/backups/housecheck`.

После в `deploy/.env` сменете края на `DATABASE_URL` на `housecheck_restored` и пуснете `install.sh`. Пробвайте го веднъж на тримесечие. Пазете копие на `APP_SECRET` и на ключа за архива отделно. След възстановяване изтрийте отново клиентите, поискали изтриване след датата на архива.

## Проверки

```bash
npm run typecheck && npm run lint && npm test && npm run test:integration
```

Решенията са в `DECISIONS.md`, заданието е в `docs/PROMPT.md`.
