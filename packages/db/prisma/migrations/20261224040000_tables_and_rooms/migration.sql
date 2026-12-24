-- AlterTable
ALTER TABLE "tables" ADD COLUMN "seats" INTEGER NOT NULL DEFAULT 4;
ALTER TABLE "tables" ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true;

-- CreateEnum
CREATE TYPE "RoomStatus" AS ENUM ('vacant', 'occupied', 'cleaning', 'out_of_service');

-- CreateTable
CREATE TABLE "room_types" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "tax_rate_bps" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "room_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rooms" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "room_type_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "floor" TEXT NOT NULL,
    "bed_count" INTEGER NOT NULL,
    "tariff_paise" INTEGER NOT NULL,
    "tax_rate_bps" INTEGER NOT NULL,
    "status" "RoomStatus" NOT NULL DEFAULT 'vacant',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rooms_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "room_types_outlet_id_name_key" ON "room_types"("outlet_id", "name");

-- CreateIndex
CREATE INDEX "room_types_outlet_id_idx" ON "room_types"("outlet_id");

-- CreateIndex
CREATE UNIQUE INDEX "rooms_outlet_id_number_key" ON "rooms"("outlet_id", "number");

-- CreateIndex
CREATE INDEX "rooms_outlet_id_idx" ON "rooms"("outlet_id");

-- CreateIndex
CREATE INDEX "rooms_room_type_id_idx" ON "rooms"("room_type_id");

-- AddForeignKey
ALTER TABLE "room_types" ADD CONSTRAINT "room_types_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
