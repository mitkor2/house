-- CreateTable
CREATE TABLE `users` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NULL,
    `password_hash` TEXT NOT NULL,
    `totp_secret_enc` TEXT NULL,
    `totp_enabled_at` DATETIME(3) NULL,
    `totp_last_step` INTEGER NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `must_change_password` BOOLEAN NOT NULL DEFAULT false,
    `fee_cents` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `roles` (
    `user_id` CHAR(36) NOT NULL,
    `role` ENUM('admin', 'engineer', 'reviewer') NOT NULL,

    PRIMARY KEY (`user_id`, `role`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `sessions` (
    `id` CHAR(36) NOT NULL,
    `token_hash` VARCHAR(191) NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `mfa_passed` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sessions_token_hash_key`(`token_hash`),
    INDEX `sessions_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `rate_limits` (
    `key` VARCHAR(191) NOT NULL,
    `count` INTEGER NOT NULL,
    `window_ends_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `clients` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `anonymized_at` DATETIME(3) NULL,

    UNIQUE INDEX `clients_phone_key`(`phone`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `partners` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(191) NOT NULL DEFAULT 'other',
    `contact` TEXT NULL,
    `discount_cents` INTEGER NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `partners_code_key`(`code`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `packages` (
    `id` CHAR(36) NOT NULL,
    `level` ENUM('basic', 'detailed', 'full') NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `audience` TEXT NOT NULL,
    `duration_label` VARCHAR(191) NOT NULL,
    `duration_min` INTEGER NOT NULL,
    `includes` JSON NOT NULL,
    `sort_order` INTEGER NOT NULL,
    `featured` BOOLEAN NOT NULL DEFAULT false,
    `active` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `packages_level_key`(`level`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `price_rules` (
    `id` CHAR(36) NOT NULL,
    `package_id` CHAR(36) NOT NULL,
    `property_type` ENUM('apartment', 'house') NOT NULL,
    `area_over_dm2` INTEGER NULL,
    `area_up_to_dm2` INTEGER NULL,
    `net_cents` INTEGER NOT NULL,

    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `properties` (
    `id` CHAR(36) NOT NULL,
    `type` ENUM('apartment', 'house') NOT NULL,
    `city` VARCHAR(191) NOT NULL,
    `district` VARCHAR(191) NULL,
    `address` TEXT NULL,
    `area_dm2` INTEGER NULL,
    `floor` INTEGER NULL,
    `stage` ENUM('old', 'new') NULL,
    `construction` VARCHAR(191) NULL,
    `rooms_count` INTEGER NULL,
    `listing_url` TEXT NULL,
    `has_gas` BOOLEAN NULL,
    `has_terrace` BOOLEAN NULL,
    `terrace_enclosed` BOOLEAN NULL,
    `has_plan` BOOLEAN NULL,
    `basement_access` BOOLEAN NULL,
    `roof_access` BOOLEAN NULL,
    `entrance_bell` VARCHAR(191) NULL,
    `access_person` TEXT NULL,
    `parking_note` TEXT NULL,

    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `requests` (
    `id` CHAR(36) NOT NULL,
    `number` VARCHAR(191) NOT NULL,
    `status` ENUM('new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned', 'approved', 'sent', 'closed', 'cancelled') NOT NULL DEFAULT 'new',
    `client_id` CHAR(36) NOT NULL,
    `property_id` CHAR(36) NOT NULL,
    `package_id` CHAR(36) NULL,
    `partner_id` CHAR(36) NULL,
    `net_cents` INTEGER NULL,
    `vat_rate_bp` INTEGER NULL,
    `gross_cents` INTEGER NULL,
    `price_manual` BOOLEAN NOT NULL DEFAULT false,
    `engineer_fee_cents` INTEGER NULL,
    `partner_discount_cents` INTEGER NULL,
    `preferred_slots` JSON NOT NULL,
    `asap` BOOLEAN NOT NULL DEFAULT false,
    `signing_deadline` DATE NULL,
    `access_by` VARCHAR(191) NULL,
    `call_time` VARCHAR(191) NULL,
    `contact_role` VARCHAR(191) NOT NULL DEFAULT 'buyer',
    `client_note` TEXT NULL,
    `internal_note` TEXT NULL,
    `consent_at` DATETIME(3) NOT NULL,
    `consent_version` VARCHAR(191) NOT NULL,
    `out_of_region` BOOLEAN NOT NULL DEFAULT false,
    `duplicate_of_id` CHAR(36) NULL,
    `source` VARCHAR(191) NULL,
    `track_token_hash` VARCHAR(191) NOT NULL,
    `no_answer_count` INTEGER NOT NULL DEFAULT 0,
    `needs_decision` BOOLEAN NOT NULL DEFAULT false,
    `call_at` DATETIME(3) NULL,
    `cancel_reason` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `requests_number_key`(`number`),
    UNIQUE INDEX `requests_property_id_key`(`property_id`),
    UNIQUE INDEX `requests_track_token_hash_key`(`track_token_hash`),
    INDEX `requests_status_idx`(`status`),
    INDEX `requests_client_id_created_at_idx`(`client_id`, `created_at`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `request_events` (
    `id` CHAR(36) NOT NULL,
    `request_id` CHAR(36) NOT NULL,
    `actor_id` CHAR(36) NULL,
    `from_status` ENUM('new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned', 'approved', 'sent', 'closed', 'cancelled') NULL,
    `to_status` ENUM('new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned', 'approved', 'sent', 'closed', 'cancelled') NOT NULL,
    `note` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `request_events_request_id_created_at_idx`(`request_id`, `created_at`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `call_attempts` (
    `id` CHAR(36) NOT NULL,
    `request_id` CHAR(36) NOT NULL,
    `actor_id` CHAR(36) NOT NULL,
    `outcome` ENUM('talked', 'no_answer', 'call_later', 'declined') NOT NULL,
    `callback_at` DATETIME(3) NULL,
    `note` TEXT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `call_attempts_request_id_created_at_idx`(`request_id`, `created_at`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `appointments` (
    `id` CHAR(36) NOT NULL,
    `request_id` CHAR(36) NOT NULL,
    `engineer_id` CHAR(36) NOT NULL,
    `starts_at` DATETIME(3) NOT NULL,
    `ends_at` DATETIME(3) NOT NULL,
    `blocked_until` DATETIME(3) NOT NULL,
    `status` ENUM('active', 'moved', 'cancelled') NOT NULL DEFAULT 'active',
    `sequence` INTEGER NOT NULL DEFAULT 0,
    `reminder_sent_at` DATETIME(3) NULL,
    `created_by_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `appointments_engineer_id_starts_at_idx`(`engineer_id`, `starts_at`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `checklist_versions` (
    `id` CHAR(36) NOT NULL,
    `version` INTEGER NOT NULL AUTO_INCREMENT,
    `label` VARCHAR(191) NOT NULL,
    `content` JSON NOT NULL,
    `published_at` DATETIME(3) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `checklist_versions_version_key`(`version`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `inspections` (
    `id` CHAR(36) NOT NULL,
    `request_id` CHAR(36) NOT NULL,
    `engineer_id` CHAR(36) NOT NULL,
    `reviewer_id` CHAR(36) NULL,
    `checklist_version_id` CHAR(36) NOT NULL,
    `package_level` ENUM('basic', 'detailed', 'full') NOT NULL,
    `context` JSON NOT NULL,
    `setup_confirmed_at` DATETIME(3) NULL,
    `started_at` DATETIME(3) NULL,
    `submitted_at` DATETIME(3) NULL,
    `approved_at` DATETIME(3) NULL,
    `summary` TEXT NULL,
    `summary_confirmed_at` DATETIME(3) NULL,
    `return_note` TEXT NULL,
    `plan_photo_id` CHAR(36) NULL,
    `text_overrides` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `inspections_request_id_key`(`request_id`),
    INDEX `inspections_engineer_id_idx`(`engineer_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `inspection_rooms` (
    `id` CHAR(36) NOT NULL,
    `inspection_id` CHAR(36) NOT NULL,
    `kind` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `sort_order` INTEGER NOT NULL,
    `deleted_at` DATETIME(3) NULL,
    `rev` INTEGER NOT NULL DEFAULT 1,

    INDEX `inspection_rooms_inspection_id_idx`(`inspection_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `answers` (
    `id` CHAR(36) NOT NULL,
    `inspection_id` CHAR(36) NOT NULL,
    `scope` VARCHAR(191) NOT NULL,
    `question_key` VARCHAR(191) NOT NULL,
    `value` JSON NOT NULL,
    `note` TEXT NULL,
    `rev` INTEGER NOT NULL DEFAULT 1,
    `last_op_id` CHAR(36) NOT NULL,
    `device_id` VARCHAR(191) NOT NULL,
    `answered_at` DATETIME(3) NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `answers_inspection_id_scope_question_key_key`(`inspection_id`, `scope`, `question_key`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `sync_ops` (
    `id` CHAR(36) NOT NULL,
    `inspection_id` CHAR(36) NOT NULL,
    `result` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `sync_ops_inspection_id_idx`(`inspection_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `measurements` (
    `id` CHAR(36) NOT NULL,
    `inspection_id` CHAR(36) NOT NULL,
    `scope` VARCHAR(191) NOT NULL,
    `entry_id` VARCHAR(191) NOT NULL,
    `device` TEXT NULL,
    `place` TEXT NULL,
    `value` TEXT NULL,
    `unit` TEXT NULL,
    `problem` BOOLEAN NOT NULL DEFAULT false,
    `photo_id` CHAR(36) NULL,

    UNIQUE INDEX `measurements_inspection_id_scope_entry_id_key`(`inspection_id`, `scope`, `entry_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `photos` (
    `id` CHAR(36) NOT NULL,
    `inspection_id` CHAR(36) NOT NULL,
    `scope` VARCHAR(191) NOT NULL,
    `question_key` VARCHAR(191) NULL,
    `entry_id` VARCHAR(191) NULL,
    `kind` VARCHAR(191) NOT NULL DEFAULT 'photo',
    `original_key` VARCHAR(191) NOT NULL,
    `report_key` VARCHAR(191) NOT NULL,
    `annotated_key` VARCHAR(191) NULL,
    `annotations` JSON NOT NULL,
    `caption` TEXT NULL,
    `width` INTEGER NOT NULL,
    `height` INTEGER NOT NULL,
    `size_bytes` INTEGER NOT NULL,
    `sha256` VARCHAR(191) NOT NULL,
    `taken_at` DATETIME(3) NOT NULL,
    `deleted_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `photos_inspection_id_idx`(`inspection_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `findings` (
    `id` CHAR(36) NOT NULL,
    `inspection_id` CHAR(36) NOT NULL,
    `dedupe_key` VARCHAR(191) NOT NULL,
    `scope` VARCHAR(191) NOT NULL,
    `question_key` VARCHAR(191) NULL,
    `rule_key` VARCHAR(191) NULL,
    `entry_id` VARCHAR(191) NULL,
    `source` VARCHAR(191) NOT NULL,
    `title` TEXT NOT NULL,
    `observed` TEXT NOT NULL,
    `measurement` TEXT NULL,
    `recommendation` TEXT NULL,
    `specialist` TEXT NULL,
    `due` ENUM('before_signing', 'before_moving_in', 'within_month', 'at_renovation') NULL,
    `severity` ENUM('red', 'yellow', 'green', 'info') NOT NULL,
    `suggested_severity` ENUM('red', 'yellow', 'green', 'info') NOT NULL,
    `severity_reason` TEXT NULL,
    `edited_fields` JSON NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `dismissed_reason` TEXT NULL,
    `no_photo_reason` TEXT NULL,
    `plan_x` DOUBLE NULL,
    `plan_y` DOUBLE NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `findings_inspection_id_dedupe_key_key`(`inspection_id`, `dedupe_key`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `finding_photos` (
    `finding_id` CHAR(36) NOT NULL,
    `photo_id` CHAR(36) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY (`finding_id`, `photo_id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `recommendation_templates` (
    `id` CHAR(36) NOT NULL,
    `match_key` VARCHAR(191) NULL,
    `title` TEXT NOT NULL,
    `text` TEXT NOT NULL,
    `specialist` TEXT NULL,
    `due` ENUM('before_signing', 'before_moving_in', 'within_month', 'at_renovation') NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    INDEX `recommendation_templates_match_key_idx`(`match_key`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `reports` (
    `id` CHAR(36) NOT NULL,
    `inspection_id` CHAR(36) NOT NULL,
    `number` VARCHAR(191) NOT NULL,
    `due_at` DATETIME(3) NULL,
    `sent_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `reports_inspection_id_key`(`inspection_id`),
    UNIQUE INDEX `reports_number_key`(`number`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `report_versions` (
    `id` CHAR(36) NOT NULL,
    `report_id` CHAR(36) NOT NULL,
    `version` INTEGER NOT NULL,
    `snapshot` JSON NOT NULL,
    `snapshot_sha` VARCHAR(191) NOT NULL,
    `pdf_key` VARCHAR(191) NULL,
    `pdf_sha` VARCHAR(191) NULL,
    `reason` TEXT NULL,
    `approved_by_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `report_versions_report_id_version_key`(`report_id`, `version`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `report_links` (
    `id` CHAR(36) NOT NULL,
    `report_id` CHAR(36) NOT NULL,
    `kind` ENUM('client', 'share') NOT NULL,
    `token_hash` VARCHAR(191) NOT NULL,
    `label` VARCHAR(191) NULL,
    `expires_at` DATETIME(3) NULL,
    `revoked_at` DATETIME(3) NULL,
    `opened_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `report_links_token_hash_key`(`token_hash`),
    INDEX `report_links_report_id_idx`(`report_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `message_log` (
    `id` CHAR(36) NOT NULL,
    `request_id` CHAR(36) NULL,
    `channel` ENUM('email', 'sms') NOT NULL,
    `template` VARCHAR(191) NOT NULL,
    `recipient` VARCHAR(191) NOT NULL,
    `subject` TEXT NULL,
    `body` TEXT NOT NULL,
    `status` ENUM('queued', 'sent', 'failed') NOT NULL DEFAULT 'queued',
    `error` TEXT NULL,
    `dedupe_key` VARCHAR(191) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `sent_at` DATETIME(3) NULL,

    UNIQUE INDEX `message_log_dedupe_key_key`(`dedupe_key`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `settings` (
    `key` VARCHAR(191) NOT NULL,
    `value` JSON NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `audit_log` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `actor_id` CHAR(36) NULL,
    `action` VARCHAR(191) NOT NULL,
    `entity` VARCHAR(191) NOT NULL,
    `entity_id` VARCHAR(191) NULL,
    `details` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_log_entity_entity_id_idx`(`entity`, `entity_id`),
    INDEX `audit_log_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- CreateTable
CREATE TABLE `number_sequences` (
    `year` INTEGER NOT NULL,
    `last` INTEGER NOT NULL,

    PRIMARY KEY (`year`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;

-- AddForeignKey
ALTER TABLE `roles` ADD CONSTRAINT `roles_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `price_rules` ADD CONSTRAINT `price_rules_package_id_fkey` FOREIGN KEY (`package_id`) REFERENCES `packages`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requests` ADD CONSTRAINT `requests_client_id_fkey` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requests` ADD CONSTRAINT `requests_property_id_fkey` FOREIGN KEY (`property_id`) REFERENCES `properties`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requests` ADD CONSTRAINT `requests_package_id_fkey` FOREIGN KEY (`package_id`) REFERENCES `packages`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requests` ADD CONSTRAINT `requests_partner_id_fkey` FOREIGN KEY (`partner_id`) REFERENCES `partners`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `requests` ADD CONSTRAINT `requests_duplicate_of_id_fkey` FOREIGN KEY (`duplicate_of_id`) REFERENCES `requests`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `request_events` ADD CONSTRAINT `request_events_request_id_fkey` FOREIGN KEY (`request_id`) REFERENCES `requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `call_attempts` ADD CONSTRAINT `call_attempts_request_id_fkey` FOREIGN KEY (`request_id`) REFERENCES `requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_request_id_fkey` FOREIGN KEY (`request_id`) REFERENCES `requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `appointments` ADD CONSTRAINT `appointments_engineer_id_fkey` FOREIGN KEY (`engineer_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspections` ADD CONSTRAINT `inspections_request_id_fkey` FOREIGN KEY (`request_id`) REFERENCES `requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspections` ADD CONSTRAINT `inspections_engineer_id_fkey` FOREIGN KEY (`engineer_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspections` ADD CONSTRAINT `inspections_reviewer_id_fkey` FOREIGN KEY (`reviewer_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspections` ADD CONSTRAINT `inspections_checklist_version_id_fkey` FOREIGN KEY (`checklist_version_id`) REFERENCES `checklist_versions`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inspection_rooms` ADD CONSTRAINT `inspection_rooms_inspection_id_fkey` FOREIGN KEY (`inspection_id`) REFERENCES `inspections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `answers` ADD CONSTRAINT `answers_inspection_id_fkey` FOREIGN KEY (`inspection_id`) REFERENCES `inspections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `measurements` ADD CONSTRAINT `measurements_inspection_id_fkey` FOREIGN KEY (`inspection_id`) REFERENCES `inspections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `photos` ADD CONSTRAINT `photos_inspection_id_fkey` FOREIGN KEY (`inspection_id`) REFERENCES `inspections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `findings` ADD CONSTRAINT `findings_inspection_id_fkey` FOREIGN KEY (`inspection_id`) REFERENCES `inspections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `finding_photos` ADD CONSTRAINT `finding_photos_finding_id_fkey` FOREIGN KEY (`finding_id`) REFERENCES `findings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `finding_photos` ADD CONSTRAINT `finding_photos_photo_id_fkey` FOREIGN KEY (`photo_id`) REFERENCES `photos`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `reports` ADD CONSTRAINT `reports_inspection_id_fkey` FOREIGN KEY (`inspection_id`) REFERENCES `inspections`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `report_versions` ADD CONSTRAINT `report_versions_report_id_fkey` FOREIGN KEY (`report_id`) REFERENCES `reports`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `report_links` ADD CONSTRAINT `report_links_report_id_fkey` FOREIGN KEY (`report_id`) REFERENCES `reports`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `message_log` ADD CONSTRAINT `message_log_request_id_fkey` FOREIGN KEY (`request_id`) REFERENCES `requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

