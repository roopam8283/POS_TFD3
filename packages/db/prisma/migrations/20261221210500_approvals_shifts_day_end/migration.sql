-- CreateEnum
CREATE TYPE "ShiftStatus" AS ENUM ('open', 'closed');

-- CreateTable
CREATE TABLE "shifts" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "cashier_user_id" UUID NOT NULL,
    "status" "ShiftStatus" NOT NULL DEFAULT 'open',
    "opening_cash_paise" INTEGER NOT NULL,
    "counted_cash_paise" INTEGER,
    "expected_cash_paise" INTEGER,
    "difference_paise" INTEGER,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_days" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "business_date" TEXT NOT NULL,
    "closed_by_user_id" UUID NOT NULL,
    "report" JSONB NOT NULL,
    "closed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_days_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "payments" ADD COLUMN "shift_id" UUID;

-- AlterTable
ALTER TABLE "refunds" ADD COLUMN "method" "PaymentMethod" NOT NULL DEFAULT 'cash',
ADD COLUMN "shift_id" UUID;

-- CreateIndex
CREATE INDEX "shifts_outlet_id_idx" ON "shifts"("outlet_id");

-- CreateIndex
CREATE INDEX "shifts_cashier_user_id_idx" ON "shifts"("cashier_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "business_days_outlet_id_business_date_key" ON "business_days"("outlet_id", "business_date");

-- CreateIndex
CREATE INDEX "business_days_outlet_id_idx" ON "business_days"("outlet_id");

-- CreateIndex
CREATE INDEX "payments_shift_id_idx" ON "payments"("shift_id");

-- CreateIndex
CREATE INDEX "refunds_shift_id_idx" ON "refunds"("shift_id");

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_cashier_user_id_fkey" FOREIGN KEY ("cashier_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_days" ADD CONSTRAINT "business_days_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_days" ADD CONSTRAINT "business_days_closed_by_user_id_fkey" FOREIGN KEY ("closed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
