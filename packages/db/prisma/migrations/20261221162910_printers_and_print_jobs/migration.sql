-- CreateEnum
CREATE TYPE "PrinterConnection" AS ENUM ('network', 'usb');

-- AlterTable
ALTER TABLE "outlets" ADD COLUMN     "address" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "print_jobs" ADD COLUMN     "last_error" TEXT,
ADD COLUMN     "open_drawer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "printer_id" UUID,
ADD COLUMN     "rendered_text" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "printers" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "station" TEXT NOT NULL,
    "connection_type" "PrinterConnection" NOT NULL,
    "ip_address" TEXT,
    "port" INTEGER NOT NULL DEFAULT 9100,
    "paper_width_mm" INTEGER NOT NULL DEFAULT 80,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "printers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "printers_outlet_id_idx" ON "printers"("outlet_id");

-- CreateIndex
CREATE UNIQUE INDEX "printers_outlet_id_station_key" ON "printers"("outlet_id", "station");

-- CreateIndex
CREATE INDEX "print_jobs_printer_id_idx" ON "print_jobs"("printer_id");

-- AddForeignKey
ALTER TABLE "printers" ADD CONSTRAINT "printers_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_printer_id_fkey" FOREIGN KEY ("printer_id") REFERENCES "printers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
