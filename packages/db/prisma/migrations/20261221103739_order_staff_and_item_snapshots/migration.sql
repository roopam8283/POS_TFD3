/*
  Warnings:

  - Added the required column `item_name` to the `order_items` table without a default value. This is not possible if the table is not empty.
  - Added the required column `opened_by_user_id` to the `orders` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "batch_number" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "item_name" TEXT NOT NULL,
ADD COLUMN     "sent_to_kitchen" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "opened_by_user_id" UUID NOT NULL;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_opened_by_user_id_fkey" FOREIGN KEY ("opened_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
