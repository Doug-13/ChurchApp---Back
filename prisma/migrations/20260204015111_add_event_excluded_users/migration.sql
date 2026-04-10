-- AlterTable
ALTER TABLE "Cell" ADD COLUMN     "city" TEXT,
ADD COLUMN     "complement" TEXT,
ADD COLUMN     "neighborhood" TEXT,
ADD COLUMN     "number" TEXT,
ADD COLUMN     "reference" TEXT,
ADD COLUMN     "street" TEXT,
ADD COLUMN     "type" VARCHAR(40);

-- CreateIndex
CREATE INDEX "Cell_churchId_city_idx" ON "Cell"("churchId", "city");

-- CreateIndex
CREATE INDEX "Cell_churchId_neighborhood_idx" ON "Cell"("churchId", "neighborhood");

-- CreateIndex
CREATE INDEX "Cell_churchId_type_idx" ON "Cell"("churchId", "type");
