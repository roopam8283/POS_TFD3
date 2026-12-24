-- CreateEnum
CREATE TYPE "StayStatus" AS ENUM ('in_house', 'checked_out');

-- CreateEnum
CREATE TYPE "FolioLineKind" AS ENUM ('room_night', 'room_service', 'extra', 'discount');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "room_id" UUID;
ALTER TABLE "orders" ADD COLUMN "stay_id" UUID;
ALTER TABLE "orders" ADD COLUMN "posted_to_folio_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "stays" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "room_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "guest_name" TEXT NOT NULL,
    "guest_phone" TEXT NOT NULL,
    "id_type" TEXT NOT NULL,
    "id_last_four" TEXT NOT NULL,
    "guest_count" INTEGER NOT NULL,
    "checked_in_at" TIMESTAMP(3) NOT NULL,
    "expected_check_out_date" TEXT NOT NULL,
    "checked_out_at" TIMESTAMP(3),
    "tariff_paise" INTEGER NOT NULL,
    "tax_rate_bps" INTEGER NOT NULL,
    "status" "StayStatus" NOT NULL DEFAULT 'in_house',
    "folio_locked" BOOLEAN NOT NULL DEFAULT false,
    "discount_type" "DiscountType",
    "discount_value" INTEGER NOT NULL DEFAULT 0,
    "discount_reason" TEXT,
    "checkout_order_id" UUID,
    "bill_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "folio_lines" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "stay_id" UUID NOT NULL,
    "kind" "FolioLineKind" NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_paise" INTEGER NOT NULL,
    "tax_rate_bps" INTEGER NOT NULL,
    "night_date" TEXT,
    "order_id" UUID,
    "order_item_id" UUID,
    "menu_item_id" UUID,
    "removed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "folio_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_payments" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "stay_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "paid_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stay_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_refunds" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "stay_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "approved_by_user_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stay_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stay_credit_notes" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "stay_id" UUID NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "approved_by_user_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stay_credit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "orders_room_id_idx" ON "orders"("room_id");

-- CreateIndex
CREATE INDEX "orders_stay_id_idx" ON "orders"("stay_id");

-- CreateIndex
CREATE UNIQUE INDEX "stays_checkout_order_id_key" ON "stays"("checkout_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "stays_bill_id_key" ON "stays"("bill_id");

-- CreateIndex
CREATE INDEX "stays_outlet_id_idx" ON "stays"("outlet_id");

-- CreateIndex
CREATE INDEX "stays_room_id_idx" ON "stays"("room_id");

-- CreateIndex
CREATE INDEX "stays_checked_in_at_idx" ON "stays"("checked_in_at");

-- CreateIndex
CREATE UNIQUE INDEX "stays_one_in_house_per_room" ON "stays"("room_id") WHERE "status" = 'in_house';

-- CreateIndex
CREATE UNIQUE INDEX "folio_lines_order_item_id_key" ON "folio_lines"("order_item_id");

-- CreateIndex
CREATE INDEX "folio_lines_outlet_id_idx" ON "folio_lines"("outlet_id");

-- CreateIndex
CREATE INDEX "folio_lines_stay_id_idx" ON "folio_lines"("stay_id");

-- CreateIndex
CREATE INDEX "stay_payments_outlet_id_idx" ON "stay_payments"("outlet_id");

-- CreateIndex
CREATE INDEX "stay_payments_stay_id_idx" ON "stay_payments"("stay_id");

-- CreateIndex
CREATE INDEX "stay_payments_shift_id_idx" ON "stay_payments"("shift_id");

-- CreateIndex
CREATE INDEX "stay_refunds_outlet_id_idx" ON "stay_refunds"("outlet_id");

-- CreateIndex
CREATE INDEX "stay_refunds_stay_id_idx" ON "stay_refunds"("stay_id");

-- CreateIndex
CREATE INDEX "stay_credit_notes_outlet_id_idx" ON "stay_credit_notes"("outlet_id");

-- CreateIndex
CREATE INDEX "stay_credit_notes_stay_id_idx" ON "stay_credit_notes"("stay_id");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_stay_id_fkey" FOREIGN KEY ("stay_id") REFERENCES "stays"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stays" ADD CONSTRAINT "stays_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stays" ADD CONSTRAINT "stays_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stays" ADD CONSTRAINT "stays_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stays" ADD CONSTRAINT "stays_checkout_order_id_fkey" FOREIGN KEY ("checkout_order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stays" ADD CONSTRAINT "stays_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_lines" ADD CONSTRAINT "folio_lines_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_lines" ADD CONSTRAINT "folio_lines_stay_id_fkey" FOREIGN KEY ("stay_id") REFERENCES "stays"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_lines" ADD CONSTRAINT "folio_lines_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_lines" ADD CONSTRAINT "folio_lines_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folio_lines" ADD CONSTRAINT "folio_lines_menu_item_id_fkey" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_payments" ADD CONSTRAINT "stay_payments_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_payments" ADD CONSTRAINT "stay_payments_stay_id_fkey" FOREIGN KEY ("stay_id") REFERENCES "stays"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_payments" ADD CONSTRAINT "stay_payments_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_payments" ADD CONSTRAINT "stay_payments_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_refunds" ADD CONSTRAINT "stay_refunds_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_refunds" ADD CONSTRAINT "stay_refunds_stay_id_fkey" FOREIGN KEY ("stay_id") REFERENCES "stays"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_refunds" ADD CONSTRAINT "stay_refunds_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_refunds" ADD CONSTRAINT "stay_refunds_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_refunds" ADD CONSTRAINT "stay_refunds_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_credit_notes" ADD CONSTRAINT "stay_credit_notes_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_credit_notes" ADD CONSTRAINT "stay_credit_notes_stay_id_fkey" FOREIGN KEY ("stay_id") REFERENCES "stays"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_credit_notes" ADD CONSTRAINT "stay_credit_notes_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stay_credit_notes" ADD CONSTRAINT "stay_credit_notes_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
