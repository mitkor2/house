<?php
// Copy to config.php next to the php/ folder on the hosting (outside the web folder) and fill in. Never commit the copy.
return [
  'app_url' => 'https://app.example.bg',   // the team
  'site_url' => 'https://example.bg',      // clients
  'app_secret' => '',                      // openssl rand -hex 32. Keep it: changing it breaks second factors and links
  'db_dsn' => 'mysql:host=localhost;dbname=;charset=utf8mb4', 'db_user' => '', 'db_password' => '',
  // 'local' keeps files in ../storage; 's3' needs s3_endpoint, s3_bucket, s3_access_key, s3_secret_key (Cloudflare R2: region auto)
  'storage_driver' => 'local',
  // 'tmp_dir' => '/home/<account>/tmp-housecheck', // working files of the PDF maker; default ../tmp next to php/, never inside a web folder
  // 'trust_proxy' => true, // only when every visitor reaches PHP through a proxy of the hosting, which then writes X-Forwarded-For
  // 'file' keeps messages in mail_dir instead of sending them; 'smtp' sends. With a login the host must be the name on the mail server's certificate, not localhost.
  'mail_driver' => 'file', 'mail_dir' => '',
  'smtp_host' => 'mail.example.bg', 'smtp_port' => 587, 'smtp_user' => '', 'smtp_password' => '', 'mail_from' => 'House Check <...>',
];
