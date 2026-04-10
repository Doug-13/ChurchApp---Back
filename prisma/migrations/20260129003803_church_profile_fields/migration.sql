/*
  Warnings:

  - You are about to drop the column `photoUrl` on the `Church` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Church" DROP COLUMN "photoUrl",
ADD COLUMN     "acceptingMembers" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "address" JSONB,
ADD COLUMN     "cnpj" TEXT,
ADD COLUMN     "email" TEXT,
ADD COLUMN     "logoUrl" TEXT,
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "serviceTimes" TEXT,
ADD COLUMN     "site" TEXT,
ADD COLUMN     "social" JSONB;

-- CreateIndex
CREATE INDEX "Church_isPublic_idx" ON "Church"("isPublic");

-- CreateIndex
CREATE INDEX "Church_city_state_idx" ON "Church"("city", "state");

-- CreateIndex
CREATE INDEX "NewsPost_publishedAt_idx" ON "NewsPost"("publishedAt");

-- CreateIndex
CREATE INDEX "Schedule_date_idx" ON "Schedule"("date");
