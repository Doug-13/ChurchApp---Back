-- AlterTable
ALTER TABLE "NewsPost" ADD COLUMN     "type" VARCHAR(40) NOT NULL DEFAULT 'Aviso';

-- CreateIndex
CREATE INDEX "NewsPost_churchId_type_idx" ON "NewsPost"("churchId", "type");
