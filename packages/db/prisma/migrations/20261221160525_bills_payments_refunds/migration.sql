/*
  Warnings:

  - Added the required column `bill_id` to the `payments` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "BillStatus" AS ENUM ('open', 'paid');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('flat', 'percent');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "discount_reason" TEXT,
ADD COLUMN     "discount_type" "DiscountType",
ADD COLUMN     "discount_value" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "outlets" ADD COLUMN     "prices_include_tax" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "round_to_whole_rupee" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "tax_part_a_name" TEXT NOT NULL DEFAULT 'CGST',
ADD COLUMN     "tax_part_b_name" TEXT NOT NULL DEFAULT 'SGST';

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "bill_id" UUID NOT NULL,
ADD COLUMN     "change_paise" INTEGER,
ADD COLUMN     "confirmed_manually" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reference" TEXT,
ADD COLUMN     "tendered_paise" INTEGER;

-- CreateTable
CREATE TABLE "bills" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "bill_number" TEXT NOT NULL,
    "financial_year" TEXT NOT NULL,
    "subtotal_paise" INTEGER NOT NULL,
    "discount_paise" INTEGER NOT NULL,
    "tax_paise" INTEGER NOT NULL,
    "rounding_paise" INTEGER NOT NULL,
    "total_paise" INTEGER NOT NULL,
    "tax_breakup" JSONB NOT NULL,
    "status" "BillStatus" NOT NULL DEFAULT 'open',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_sequences" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "financial_year" TEXT NOT NULL,
    "last_number" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bill_sequences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "bill_id" UUID NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bills_order_id_key" ON "bills"("order_id");

-- CreateIndex
CREATE INDEX "bills_outlet_id_idx" ON "bills"("outlet_id");

-- CreateIndex
CREATE UNIQUE INDEX "bills_outlet_id_bill_number_key" ON "bills"("outlet_id", "bill_number");

-- CreateIndex
CREATE INDEX "bill_sequences_outlet_id_idx" ON "bill_sequences"("outlet_id");

-- CreateIndex
CREATE UNIQUE INDEX "bill_sequences_outlet_id_financial_year_key" ON "bill_sequences"("outlet_id", "financial_year");

-- CreateIndex
CREATE INDEX "refunds_outlet_id_idx" ON "refunds"("outlet_id");

-- CreateIndex
CREATE INDEX "refunds_bill_id_idx" ON "refunds"("bill_id");

-- CreateIndex
CREATE INDEX "payments_bill_id_idx" ON "payments"("bill_id");

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bills" ADD CONSTRAINT "bills_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_sequences" ADD CONSTRAINT "bill_sequences_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "bills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
