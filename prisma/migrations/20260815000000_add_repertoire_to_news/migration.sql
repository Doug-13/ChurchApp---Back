ALTER TABLE "NewsPost"
ADD COLUMN "repertoireId" TEXT;

CREATE INDEX "NewsPost_repertoireId_idx"
ON "NewsPost"("repertoireId");

ALTER TABLE "NewsPost"
ADD CONSTRAINT "NewsPost_repertoireId_fkey"
FOREIGN KEY ("repertoireId")
REFERENCES "Repertoire"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
