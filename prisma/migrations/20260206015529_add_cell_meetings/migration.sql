-- CreateTable
CREATE TABLE "CellMeeting" (
    "id" TEXT NOT NULL,
    "cellId" TEXT NOT NULL,
    "churchId" TEXT NOT NULL,
    "meetingDate" TIMESTAMP(3) NOT NULL,
    "meetingDateLabel" VARCHAR(10) NOT NULL,
    "meetingTime" VARCHAR(5),
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CellMeeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CellMeetingPresence" (
    "id" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "present" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CellMeetingPresence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CellMeetingVisitor" (
    "id" TEXT NOT NULL,
    "meetingId" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(40),
    "present" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CellMeetingVisitor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CellMeeting_churchId_meetingDateLabel_idx" ON "CellMeeting"("churchId", "meetingDateLabel");

-- CreateIndex
CREATE INDEX "CellMeeting_cellId_meetingDateLabel_idx" ON "CellMeeting"("cellId", "meetingDateLabel");

-- CreateIndex
CREATE INDEX "CellMeeting_createdById_idx" ON "CellMeeting"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "CellMeeting_cellId_meetingDateLabel_key" ON "CellMeeting"("cellId", "meetingDateLabel");

-- CreateIndex
CREATE INDEX "CellMeetingPresence_memberId_idx" ON "CellMeetingPresence"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "CellMeetingPresence_meetingId_memberId_key" ON "CellMeetingPresence"("meetingId", "memberId");

-- CreateIndex
CREATE INDEX "CellMeetingVisitor_meetingId_idx" ON "CellMeetingVisitor"("meetingId");

-- AddForeignKey
ALTER TABLE "CellMeeting" ADD CONSTRAINT "CellMeeting_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CellMeeting" ADD CONSTRAINT "CellMeeting_cellId_fkey" FOREIGN KEY ("cellId") REFERENCES "Cell"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CellMeeting" ADD CONSTRAINT "CellMeeting_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "Church"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CellMeetingPresence" ADD CONSTRAINT "CellMeetingPresence_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "CellMeeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CellMeetingPresence" ADD CONSTRAINT "CellMeetingPresence_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CellMeetingVisitor" ADD CONSTRAINT "CellMeetingVisitor_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "CellMeeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;
