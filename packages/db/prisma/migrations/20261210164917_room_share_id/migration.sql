/*
  Warnings:

  - A unique constraint covering the columns `[shareId]` on the table `Room` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "Room" ADD COLUMN     "shareId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Room_shareId_key" ON "Room"("shareId");
