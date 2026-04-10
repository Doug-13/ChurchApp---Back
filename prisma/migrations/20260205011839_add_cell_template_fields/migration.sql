-- AlterTable
ALTER TABLE "Cell" ADD COLUMN     "galleryUrls" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "photoUrl" TEXT,
ADD COLUMN     "templateColor" VARCHAR(16);
