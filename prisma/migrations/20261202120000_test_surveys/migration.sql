-- BL-089 / SPEC-038: the admin test surveys workbench. Expand only: two
-- columns with defaults, one nullable column, one enum and two new tables.
ALTER TABLE "Property" ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Survey" ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Survey" ADD COLUMN "testName" TEXT;

CREATE TYPE "TestRunStatus" AS ENUM ('running', 'complete', 'failed');

CREATE TABLE "TestRun" (
    "id" TEXT NOT NULL,
    "surveyId" TEXT NOT NULL,
    "status" "TestRunStatus" NOT NULL DEFAULT 'running',
    "model" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "inputs" JSONB NOT NULL,
    "result" JSONB,
    "pdfS3Key" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "TestRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PhotoQuestion" (
    "id" TEXT NOT NULL,
    "imageId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "model" TEXT NOT NULL,
    "status" "TestRunStatus" NOT NULL DEFAULT 'running',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhotoQuestion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TestRun_surveyId_idx" ON "TestRun"("surveyId");
CREATE INDEX "PhotoQuestion_imageId_idx" ON "PhotoQuestion"("imageId");

ALTER TABLE "TestRun" ADD CONSTRAINT "TestRun_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PhotoQuestion" ADD CONSTRAINT "PhotoQuestion_imageId_fkey" FOREIGN KEY ("imageId") REFERENCES "Image"("id") ON DELETE CASCADE ON UPDATE CASCADE;
