-- CreateEnum
CREATE TYPE "BillSeriesMode" AS ENUM ('shared', 'per_zone');

-- AlterTable
ALTER TABLE "outlets" ADD COLUMN "phone" TEXT NOT NULL DEFAULT '';
ALTER TABLE "outlets" ADD COLUMN "gstin" TEXT NOT NULL DEFAULT '';
ALTER TABLE "outlets" ADD COLUMN "fssai" TEXT NOT NULL DEFAULT '';
ALTER TABLE "outlets" ADD COLUMN "paper_width_chars" INTEGER NOT NULL DEFAULT 42;
ALTER TABLE "outlets" ADD COLUMN "bill_series_mode" "BillSeriesMode" NOT NULL DEFAULT 'shared';
ALTER TABLE "outlets" ADD COLUMN "bill_prefix" TEXT NOT NULL DEFAULT '';
ALTER TABLE "outlets" ADD COLUMN "bill_start_number" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "outlets" ADD COLUMN "zone_bill_prefixes" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "menu_categories" ADD COLUMN "hsn_sac" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "room_types" ADD COLUMN "hsn_sac" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "guest_name" TEXT;

-- AlterTable
ALTER TABLE "stays" ADD COLUMN "guest_gstin" TEXT;

-- AlterTable
ALTER TABLE "bills" ADD COLUMN "zone_code" TEXT NOT NULL DEFAULT '';
ALTER TABLE "bills" ADD COLUMN "template_version_id" UUID;

-- AlterTable
ALTER TABLE "bill_sequences" ADD COLUMN "series_key" TEXT NOT NULL DEFAULT 'shared';

-- DropIndex
DROP INDEX "bill_sequences_outlet_id_financial_year_key";

-- CreateIndex
CREATE UNIQUE INDEX "bill_sequences_outlet_id_financial_year_series_key_key" ON "bill_sequences"("outlet_id", "financial_year", "series_key");

-- CreateTable
CREATE TABLE "bill_template_versions" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "template_id" UUID,
    "version_number" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "created_by_user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bill_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_templates" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "current_version_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bill_templates_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "print_jobs" ADD COLUMN "template_version_id" UUID;
ALTER TABLE "print_jobs" ADD COLUMN "zone_code" TEXT;
ALTER TABLE "print_jobs" ADD COLUMN "render_document" JSONB;

-- CreateIndex
CREATE UNIQUE INDEX "bill_template_versions_outlet_id_version_number_key" ON "bill_template_versions"("outlet_id", "version_number");

-- CreateIndex
CREATE INDEX "bill_template_versions_outlet_id_idx" ON "bill_template_versions"("outlet_id");

-- CreateIndex
CREATE UNIQUE INDEX "bill_templates_outlet_id_key" ON "bill_templates"("outlet_id");

-- CreateIndex
CREATE UNIQUE INDEX "bill_templates_current_version_id_key" ON "bill_templates"("current_version_id");

-- AddForeignKey
ALTER TABLE "bill_template_versions" ADD CONSTRAINT "bill_template_versions_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_template_versions" ADD CONSTRAINT "bill_template_versions_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_templates" ADD CONSTRAINT "bill_templates_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_templates" ADD CONSTRAINT "bill_templates_current_version_id_fkey" FOREIGN KEY ("current_version_id") REFERENCES "bill_template_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_template_versions" ADD CONSTRAINT "bill_template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "bill_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_template_version_id_fkey" FOREIGN KEY ("template_version_id") REFERENCES "bill_template_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_template_version_id_fkey" FOREIGN KEY ("template_version_id") REFERENCES "bill_template_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill bill zone from the order zone
UPDATE "bills" AS b
SET "zone_code" = z."code"
FROM "orders" AS o
JOIN "zones" AS z ON z."id" = o."zone_id"
WHERE b."order_id" = o."id" AND b."zone_code" = '';
