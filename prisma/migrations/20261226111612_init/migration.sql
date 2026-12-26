-- CreateEnum
CREATE TYPE "RoleName" AS ENUM ('admin', 'engineer', 'reviewer');

-- CreateEnum
CREATE TYPE "PackageLevel" AS ENUM ('basic', 'detailed', 'full');

-- CreateEnum
CREATE TYPE "PropertyType" AS ENUM ('apartment', 'house');

-- CreateEnum
CREATE TYPE "BuildStage" AS ENUM ('old', 'new');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('new', 'calling', 'no_answer', 'scheduled', 'in_progress', 'submitted', 'in_review', 'returned', 'approved', 'sent', 'closed', 'cancelled');

-- CreateEnum
CREATE TYPE "CallOutcome" AS ENUM ('talked', 'no_answer', 'call_later', 'declined');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('active', 'moved', 'cancelled');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('red', 'yellow', 'green', 'info');

-- CreateEnum
CREATE TYPE "FindingDue" AS ENUM ('before_signing', 'before_moving_in', 'within_month', 'at_renovation');

-- CreateEnum
CREATE TYPE "LinkKind" AS ENUM ('client', 'share');

-- CreateEnum
CREATE TYPE "MessageChannel" AS ENUM ('email', 'sms');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('queued', 'sent', 'failed');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "password_hash" TEXT NOT NULL,
    "totp_secret_enc" TEXT,
    "totp_enabled_at" TIMESTAMPTZ,
    "totp_last_step" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "fee_cents" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "user_id" UUID NOT NULL,
    "role" "RoleName" NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("user_id","role")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "mfa_passed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limits" (
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "window_ends_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "clients" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anonymized_at" TIMESTAMPTZ,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partners" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'other',
    "contact" TEXT,
    "discount_cents" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "packages" (
    "id" UUID NOT NULL,
    "level" "PackageLevel" NOT NULL,
    "name" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "duration_label" TEXT NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "includes" TEXT[],
    "sort_order" INTEGER NOT NULL,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_rules" (
    "id" UUID NOT NULL,
    "package_id" UUID NOT NULL,
    "property_type" "PropertyType" NOT NULL,
    "area_over_dm2" INTEGER,
    "area_up_to_dm2" INTEGER,
    "net_cents" INTEGER NOT NULL,

    CONSTRAINT "price_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "properties" (
    "id" UUID NOT NULL,
    "type" "PropertyType" NOT NULL,
    "city" TEXT NOT NULL,
    "district" TEXT,
    "address" TEXT,
    "area_dm2" INTEGER,
    "floor" INTEGER,
    "stage" "BuildStage",
    "construction" TEXT,
    "rooms_count" INTEGER,
    "listing_url" TEXT,
    "has_gas" BOOLEAN,
    "has_terrace" BOOLEAN,
    "terrace_enclosed" BOOLEAN,
    "has_plan" BOOLEAN,
    "basement_access" BOOLEAN,
    "roof_access" BOOLEAN,
    "entrance_bell" TEXT,
    "access_person" TEXT,
    "parking_note" TEXT,

    CONSTRAINT "properties_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "requests" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'new',
    "client_id" UUID NOT NULL,
    "property_id" UUID NOT NULL,
    "package_id" UUID,
    "partner_id" UUID,
    "net_cents" INTEGER,
    "vat_rate_bp" INTEGER,
    "gross_cents" INTEGER,
    "engineer_fee_cents" INTEGER,
    "partner_discount_cents" INTEGER,
    "preferred_slots" JSONB NOT NULL DEFAULT '[]',
    "asap" BOOLEAN NOT NULL DEFAULT false,
    "signing_deadline" DATE,
    "access_by" TEXT,
    "call_time" TEXT,
    "contact_role" TEXT NOT NULL DEFAULT 'buyer',
    "client_note" TEXT,
    "internal_note" TEXT,
    "consent_at" TIMESTAMPTZ NOT NULL,
    "consent_version" TEXT NOT NULL,
    "out_of_region" BOOLEAN NOT NULL DEFAULT false,
    "duplicate_of_id" UUID,
    "source" TEXT,
    "track_token_hash" TEXT NOT NULL,
    "no_answer_count" INTEGER NOT NULL DEFAULT 0,
    "needs_decision" BOOLEAN NOT NULL DEFAULT false,
    "call_at" TIMESTAMPTZ,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_events" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "actor_id" UUID,
    "from_status" "RequestStatus",
    "to_status" "RequestStatus" NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "call_attempts" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "outcome" "CallOutcome" NOT NULL,
    "callback_at" TIMESTAMPTZ,
    "note" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "call_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "engineer_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "ends_at" TIMESTAMPTZ NOT NULL,
    "blocked_until" TIMESTAMPTZ NOT NULL,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'active',
    "sequence" INTEGER NOT NULL DEFAULT 0,
    "reminder_sent_at" TIMESTAMPTZ,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checklist_versions" (
    "id" UUID NOT NULL,
    "version" SERIAL NOT NULL,
    "label" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "published_at" TIMESTAMPTZ,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checklist_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspections" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "engineer_id" UUID NOT NULL,
    "reviewer_id" UUID,
    "checklist_version_id" UUID NOT NULL,
    "package_level" "PackageLevel" NOT NULL,
    "context" JSONB NOT NULL,
    "setup_confirmed_at" TIMESTAMPTZ,
    "started_at" TIMESTAMPTZ,
    "submitted_at" TIMESTAMPTZ,
    "approved_at" TIMESTAMPTZ,
    "summary" TEXT,
    "summary_confirmed_at" TIMESTAMPTZ,
    "return_note" TEXT,
    "plan_photo_id" UUID,
    "text_overrides" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inspection_rooms" (
    "id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "deleted_at" TIMESTAMPTZ,
    "rev" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "inspection_rooms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "answers" (
    "id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "question_key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "note" TEXT,
    "rev" INTEGER NOT NULL DEFAULT 1,
    "last_op_id" UUID NOT NULL,
    "device_id" TEXT NOT NULL,
    "answered_at" TIMESTAMPTZ NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sync_ops" (
    "id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "result" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_ops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "measurements" (
    "id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "entry_id" TEXT NOT NULL,
    "device" TEXT,
    "place" TEXT,
    "value" TEXT,
    "unit" TEXT,
    "problem" BOOLEAN NOT NULL DEFAULT false,
    "photo_id" UUID,

    CONSTRAINT "measurements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "photos" (
    "id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "scope" TEXT NOT NULL,
    "question_key" TEXT,
    "entry_id" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'photo',
    "original_key" TEXT NOT NULL,
    "report_key" TEXT NOT NULL,
    "annotated_key" TEXT,
    "annotations" JSONB NOT NULL DEFAULT '[]',
    "caption" TEXT,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "taken_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "findings" (
    "id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "question_key" TEXT,
    "rule_key" TEXT,
    "entry_id" TEXT,
    "source" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "observed" TEXT NOT NULL,
    "measurement" TEXT,
    "recommendation" TEXT,
    "specialist" TEXT,
    "due" "FindingDue",
    "severity" "Severity" NOT NULL,
    "suggested_severity" "Severity" NOT NULL,
    "severity_reason" TEXT,
    "edited_fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "dismissed_reason" TEXT,
    "no_photo_reason" TEXT,
    "plan_x" DOUBLE PRECISION,
    "plan_y" DOUBLE PRECISION,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finding_photos" (
    "finding_id" UUID NOT NULL,
    "photo_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "finding_photos_pkey" PRIMARY KEY ("finding_id","photo_id")
);

-- CreateTable
CREATE TABLE "recommendation_templates" (
    "id" UUID NOT NULL,
    "match_key" TEXT,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "specialist" TEXT,
    "due" "FindingDue",
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "recommendation_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "due_at" TIMESTAMPTZ,
    "sent_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_versions" (
    "id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshot_sha" TEXT NOT NULL,
    "pdf_key" TEXT,
    "pdf_sha" TEXT,
    "reason" TEXT,
    "approved_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_links" (
    "id" UUID NOT NULL,
    "report_id" UUID NOT NULL,
    "kind" "LinkKind" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "label" TEXT,
    "expires_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,
    "opened_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_log" (
    "id" UUID NOT NULL,
    "request_id" UUID,
    "channel" "MessageChannel" NOT NULL,
    "template" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "status" "MessageStatus" NOT NULL DEFAULT 'queued',
    "error" TEXT,
    "dedupe_key" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ,

    CONSTRAINT "message_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "number_sequences" (
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL,

    CONSTRAINT "number_sequences_pkey" PRIMARY KEY ("year")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "clients_phone_key" ON "clients"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "partners_code_key" ON "partners"("code");

-- CreateIndex
CREATE UNIQUE INDEX "packages_level_key" ON "packages"("level");

-- CreateIndex
CREATE UNIQUE INDEX "requests_number_key" ON "requests"("number");

-- CreateIndex
CREATE UNIQUE INDEX "requests_property_id_key" ON "requests"("property_id");

-- CreateIndex
CREATE UNIQUE INDEX "requests_track_token_hash_key" ON "requests"("track_token_hash");

-- CreateIndex
CREATE INDEX "requests_status_idx" ON "requests"("status");

-- CreateIndex
CREATE INDEX "requests_client_id_created_at_idx" ON "requests"("client_id", "created_at");

-- CreateIndex
CREATE INDEX "request_events_request_id_created_at_idx" ON "request_events"("request_id", "created_at");

-- CreateIndex
CREATE INDEX "call_attempts_request_id_created_at_idx" ON "call_attempts"("request_id", "created_at");

-- CreateIndex
CREATE INDEX "appointments_engineer_id_starts_at_idx" ON "appointments"("engineer_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "checklist_versions_version_key" ON "checklist_versions"("version");

-- CreateIndex
CREATE UNIQUE INDEX "inspections_request_id_key" ON "inspections"("request_id");

-- CreateIndex
CREATE INDEX "inspections_engineer_id_idx" ON "inspections"("engineer_id");

-- CreateIndex
CREATE INDEX "inspection_rooms_inspection_id_idx" ON "inspection_rooms"("inspection_id");

-- CreateIndex
CREATE UNIQUE INDEX "answers_inspection_id_scope_question_key_key" ON "answers"("inspection_id", "scope", "question_key");

-- CreateIndex
CREATE INDEX "sync_ops_inspection_id_idx" ON "sync_ops"("inspection_id");

-- CreateIndex
CREATE UNIQUE INDEX "measurements_inspection_id_scope_entry_id_key" ON "measurements"("inspection_id", "scope", "entry_id");

-- CreateIndex
CREATE INDEX "photos_inspection_id_idx" ON "photos"("inspection_id");

-- CreateIndex
CREATE UNIQUE INDEX "findings_inspection_id_dedupe_key_key" ON "findings"("inspection_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "recommendation_templates_match_key_idx" ON "recommendation_templates"("match_key");

-- CreateIndex
CREATE UNIQUE INDEX "reports_inspection_id_key" ON "reports"("inspection_id");

-- CreateIndex
CREATE UNIQUE INDEX "reports_number_key" ON "reports"("number");

-- CreateIndex
CREATE UNIQUE INDEX "report_versions_report_id_version_key" ON "report_versions"("report_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "report_links_token_hash_key" ON "report_links"("token_hash");

-- CreateIndex
CREATE INDEX "report_links_report_id_idx" ON "report_links"("report_id");

-- CreateIndex
CREATE UNIQUE INDEX "message_log_dedupe_key_key" ON "message_log"("dedupe_key");

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_id_idx" ON "audit_log"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "audit_log_created_at_idx" ON "audit_log"("created_at");

-- AddForeignKey
ALTER TABLE "roles" ADD CONSTRAINT "roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_rules" ADD CONSTRAINT "price_rules_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_property_id_fkey" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "packages"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_duplicate_of_id_fkey" FOREIGN KEY ("duplicate_of_id") REFERENCES "requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_events" ADD CONSTRAINT "request_events_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_attempts" ADD CONSTRAINT "call_attempts_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_engineer_id_fkey" FOREIGN KEY ("engineer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_engineer_id_fkey" FOREIGN KEY ("engineer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspections" ADD CONSTRAINT "inspections_checklist_version_id_fkey" FOREIGN KEY ("checklist_version_id") REFERENCES "checklist_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_rooms" ADD CONSTRAINT "inspection_rooms_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "answers" ADD CONSTRAINT "answers_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "measurements" ADD CONSTRAINT "measurements_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photos" ADD CONSTRAINT "photos_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "findings" ADD CONSTRAINT "findings_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finding_photos" ADD CONSTRAINT "finding_photos_finding_id_fkey" FOREIGN KEY ("finding_id") REFERENCES "findings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "finding_photos" ADD CONSTRAINT "finding_photos_photo_id_fkey" FOREIGN KEY ("photo_id") REFERENCES "photos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_versions" ADD CONSTRAINT "report_versions_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "report_links" ADD CONSTRAINT "report_links_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_log" ADD CONSTRAINT "message_log_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
