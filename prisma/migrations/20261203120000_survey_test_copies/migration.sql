-- BL-089 / SPEC-040: a test survey copied from a customer's survey. Expand only:
-- two nullable columns, their indexes and foreign keys that delete the copy's
-- survey and its test property with the original survey.
ALTER TABLE "Survey" ADD COLUMN "copiedFromId" TEXT;
ALTER TABLE "Property" ADD COLUMN "copiedFromSurveyId" TEXT;

CREATE INDEX "Survey_copiedFromId_idx" ON "Survey"("copiedFromId");
CREATE INDEX "Property_copiedFromSurveyId_idx" ON "Property"("copiedFromSurveyId");

ALTER TABLE "Survey" ADD CONSTRAINT "Survey_copiedFromId_fkey" FOREIGN KEY ("copiedFromId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Property" ADD CONSTRAINT "Property_copiedFromSurveyId_fkey" FOREIGN KEY ("copiedFromSurveyId") REFERENCES "Survey"("id") ON DELETE CASCADE ON UPDATE CASCADE;
