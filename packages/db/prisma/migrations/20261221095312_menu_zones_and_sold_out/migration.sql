-- AlterTable
ALTER TABLE "menu_categories" ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "menu_items" ADD COLUMN     "is_sold_out" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "menu_item_zones" (
    "id" UUID NOT NULL,
    "outlet_id" UUID NOT NULL,
    "menu_item_id" UUID NOT NULL,
    "zone_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "menu_item_zones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "menu_item_zones_outlet_id_idx" ON "menu_item_zones"("outlet_id");

-- CreateIndex
CREATE INDEX "menu_item_zones_zone_id_idx" ON "menu_item_zones"("zone_id");

-- CreateIndex
CREATE UNIQUE INDEX "menu_item_zones_menu_item_id_zone_id_key" ON "menu_item_zones"("menu_item_id", "zone_id");

-- AddForeignKey
ALTER TABLE "menu_item_zones" ADD CONSTRAINT "menu_item_zones_outlet_id_fkey" FOREIGN KEY ("outlet_id") REFERENCES "outlets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_item_zones" ADD CONSTRAINT "menu_item_zones_menu_item_id_fkey" FOREIGN KEY ("menu_item_id") REFERENCES "menu_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_item_zones" ADD CONSTRAINT "menu_item_zones_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
