-- Plano sem anúncios por igreja
ALTER TABLE "Church" ADD COLUMN "adFree" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Church" ADD COLUMN "adFreeUntil" TIMESTAMP(3);
ALTER TABLE "Church" ADD COLUMN "adFreeSource" VARCHAR(20);
ALTER TABLE "Church" ADD COLUMN "adFreeNote" VARCHAR(200);
