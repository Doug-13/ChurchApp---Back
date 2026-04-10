-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "excludedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
