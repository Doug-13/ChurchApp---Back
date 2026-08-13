CREATE TABLE "Song" (
  "id" TEXT NOT NULL,
  "churchId" TEXT NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "artist" VARCHAR(120),
  "defaultTone" VARCHAR(20),
  "lyrics" TEXT,
  "chordChart" TEXT,
  "notes" TEXT,
  "links" JSONB,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Song_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Repertoire" ADD COLUMN "showInEventDetails" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RepertoireSong" ADD COLUMN "songId" TEXT;
CREATE INDEX "Song_churchId_active_idx" ON "Song"("churchId", "active");
CREATE INDEX "Song_churchId_title_idx" ON "Song"("churchId", "title");
CREATE INDEX "Song_createdById_idx" ON "Song"("createdById");
CREATE INDEX "RepertoireSong_songId_idx" ON "RepertoireSong"("songId");
ALTER TABLE "Song" ADD CONSTRAINT "Song_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "Church"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Song" ADD CONSTRAINT "Song_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RepertoireSong" ADD CONSTRAINT "RepertoireSong_songId_fkey" FOREIGN KEY ("songId") REFERENCES "Song"("id") ON DELETE SET NULL ON UPDATE CASCADE;
