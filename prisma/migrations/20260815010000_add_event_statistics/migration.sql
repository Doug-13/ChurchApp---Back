-- CreateEnum
CREATE TYPE "VisitorFollowUpStatus" AS ENUM (
  'NOT_REQUESTED',
  'PENDING',
  'IN_CONTACT',
  'COMPLETED',
  'NO_INTEREST'
);

-- CreateTable
CREATE TABLE "EventReport" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "churchId" TEXT NOT NULL,
  "membersCount" INTEGER NOT NULL DEFAULT 0,
  "visitorsCount" INTEGER NOT NULL DEFAULT 0,
  "childrenCount" INTEGER NOT NULL DEFAULT 0,
  "decisionsCount" INTEGER NOT NULL DEFAULT 0,
  "followUpCount" INTEGER NOT NULL DEFAULT 0,
  "totalAttendance" INTEGER NOT NULL DEFAULT 0,
  "notes" TEXT,
  "createdById" TEXT NOT NULL,
  "updatedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EventReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventVisitor" (
  "id" TEXT NOT NULL,
  "reportId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT,
  "email" TEXT,
  "neighborhood" TEXT,
  "howKnewChurch" TEXT,
  "firstVisit" BOOLEAN NOT NULL DEFAULT false,
  "wantsContact" BOOLEAN NOT NULL DEFAULT false,
  "followUpStatus" "VisitorFollowUpStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "EventVisitor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EventReport_eventId_key" ON "EventReport"("eventId");
CREATE INDEX "EventReport_churchId_idx" ON "EventReport"("churchId");
CREATE INDEX "EventReport_churchId_createdAt_idx" ON "EventReport"("churchId", "createdAt");
CREATE INDEX "EventVisitor_reportId_idx" ON "EventVisitor"("reportId");
CREATE INDEX "EventVisitor_reportId_wantsContact_idx" ON "EventVisitor"("reportId", "wantsContact");

ALTER TABLE "EventReport"
  ADD CONSTRAINT "EventReport_eventId_fkey"
  FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EventReport"
  ADD CONSTRAINT "EventReport_churchId_fkey"
  FOREIGN KEY ("churchId") REFERENCES "Church"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EventVisitor"
  ADD CONSTRAINT "EventVisitor_reportId_fkey"
  FOREIGN KEY ("reportId") REFERENCES "EventReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
