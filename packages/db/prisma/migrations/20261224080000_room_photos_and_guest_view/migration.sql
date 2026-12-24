-- AlterTable
ALTER TABLE "outlets" ADD COLUMN "guest_show_price" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "outlets" ADD COLUMN "guest_show_availability" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "outlets" ADD COLUMN "guest_show_count" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "outlets" ADD COLUMN "guest_show_room_numbers" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "outlets" ADD COLUMN "guest_prices_include_tax" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "outlets" ADD COLUMN "guest_phone" TEXT NOT NULL DEFAULT '';
ALTER TABLE "outlets" ADD COLUMN "guest_notice" TEXT NOT NULL DEFAULT '';
ALTER TABLE "outlets" ADD COLUMN "guest_idle_minutes" INTEGER NOT NULL DEFAULT 10;

-- AlterTable
ALTER TABLE "room_types" ADD COLUMN "description" TEXT NOT NULL DEFAULT '';
ALTER TABLE "room_types" ADD COLUMN "amenities" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "room_types" ADD COLUMN "max_guests" INTEGER NOT NULL DEFAULT 2;

-- CreateTable
CREATE TABLE "room_photos" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "room_type_id" UUID NOT NULL,
    "room_id" UUID,
    "caption" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_cover" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "storage_name" TEXT NOT NULL,
    "thumb_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "room_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "room_photos_outlet_id_idx" ON "room_photos"("outlet_id");

-- CreateIndex
CREATE INDEX "room_photos_room_type_id_idx" ON "room_photos"("room_type_id");

-- CreateIndex
CREATE INDEX "room_photos_room_id_idx" ON "room_photos"("room_id");

-- AddForeignKey
ALTER TABLE "room_photos" ADD CONSTRAINT "room_photos_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_photos" ADD CONSTRAINT "room_photos_room_type_id_fkey" FOREIGN KEY ("room_type_id") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_photos" ADD CONSTRAINT "room_photos_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
