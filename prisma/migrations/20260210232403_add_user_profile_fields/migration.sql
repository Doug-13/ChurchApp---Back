-- AlterTable
ALTER TABLE "User" ADD COLUMN     "birthday" TIMESTAMP(3),
ADD COLUMN     "city" VARCHAR(80),
ADD COLUMN     "neighborhood" VARCHAR(80),
ADD COLUMN     "number" VARCHAR(20),
ADD COLUMN     "phone" VARCHAR(40),
ADD COLUMN     "street" VARCHAR(120);

-- CreateIndex
CREATE INDEX "User_birthday_idx" ON "User"("birthday");

-- CreateIndex
CREATE INDEX "User_city_neighborhood_idx" ON "User"("city", "neighborhood");
