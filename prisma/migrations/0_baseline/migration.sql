-- Baseline: cobre todo o drift detectado pelo Prisma +
-- o campo extraPermissions que estamos adicionando agora.
-- Tudo usa IF NOT EXISTS / IF EXISTS para ser idempotente.

-- ── NotificationType enum ──────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "NotificationType" AS ENUM (
    'NEWS',
    'EVENT',
    'EVENT_INVITE',
    'CELL_MEETING',
    'SCHEDULE',
    'MEMBER_JOIN',
    'SYSTEM'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── Tabela Notification ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "Notification" (
  "id"        TEXT               NOT NULL,
  "userId"    TEXT               NOT NULL,
  "churchId"  TEXT,
  "type"      "NotificationType" NOT NULL,
  "title"     VARCHAR(200)       NOT NULL,
  "body"      VARCHAR(500),
  "iconKey"   VARCHAR(60),
  "color"     VARCHAR(16),
  "refType"   VARCHAR(40),
  "refId"     VARCHAR(40),
  "read"      BOOLEAN            NOT NULL DEFAULT false,
  "readAt"    TIMESTAMP(3),
  "createdAt" TIMESTAMP(3)       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "Notification"
    ADD CONSTRAINT "Notification_churchId_fkey"
    FOREIGN KEY ("churchId")
    REFERENCES "Church"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "Notification"
    ADD CONSTRAINT "Notification_userId_fkey"
    FOREIGN KEY ("userId")
    REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "Notification_userId_read_idx"
  ON "Notification"("userId", "read");

CREATE INDEX IF NOT EXISTS "Notification_userId_createdAt_idx"
  ON "Notification"("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "Notification_churchId_idx"
  ON "Notification"("churchId");

-- ── Event: coluna color ────────────────────────────────────────────────────
ALTER TABLE "Event" ADD COLUMN IF NOT EXISTS "color" VARCHAR(16);

-- ── NewsPost: colunas e índices ────────────────────────────────────────────
ALTER TABLE "NewsPost" ADD COLUMN IF NOT EXISTS "active"               BOOLEAN      NOT NULL DEFAULT true;
ALTER TABLE "NewsPost" ADD COLUMN IF NOT EXISTS "expiresAt"            TIMESTAMP(3);
ALTER TABLE "NewsPost" ADD COLUMN IF NOT EXISTS "targetDepartmentId"   TEXT;
ALTER TABLE "NewsPost" ADD COLUMN IF NOT EXISTS "targetDepartmentName" TEXT;

-- Altera publishedAt para remover o default
ALTER TABLE "NewsPost" ALTER COLUMN "publishedAt" DROP DEFAULT;

-- Altera type para remover o default e mudar o tipo
ALTER TABLE "NewsPost" ALTER COLUMN "type" DROP DEFAULT;
ALTER TABLE "NewsPost" ALTER COLUMN "type" TYPE TEXT;

-- Remove índices antigos (se existirem)
DROP INDEX IF EXISTS "NewsPost_churchId_type_idx";
DROP INDEX IF EXISTS "NewsPost_publishedAt_idx";

-- Adiciona índices novos
CREATE INDEX IF NOT EXISTS "NewsPost_churchId_active_idx"
  ON "NewsPost"("churchId", "active");

CREATE INDEX IF NOT EXISTS "NewsPost_churchId_targetDepartmentId_idx"
  ON "NewsPost"("churchId", "targetDepartmentId");

CREATE INDEX IF NOT EXISTS "NewsPost_expiresAt_idx"
  ON "NewsPost"("expiresAt");

-- ── ChurchMember: extraPermissions + índice por role ──────────────────────
ALTER TABLE "ChurchMember" ADD COLUMN IF NOT EXISTS "extraPermissions" JSONB;

CREATE INDEX IF NOT EXISTS "ChurchMember_churchId_role_idx"
  ON "ChurchMember"("churchId", "role");