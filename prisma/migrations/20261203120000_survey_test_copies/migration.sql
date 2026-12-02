-- BL-089 / SPEC-040: a test survey copied from a customer's survey. Expand only:
-- one nullable column, its index and a foreign key that deletes the copy with
-- the original survey.
ALTER TABLE "Survey" ADD COLUMN "copiedFromId" TEXT;

CREATE INDEX "Survey_copiedFromId_idx" ON "Survey"("copiedFromId");

ALTER TABLE "Survey" ADD CONSTRAINT "Survey_copiedFromId_fkey" FOREIGN KEY ("copiedFromId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;
