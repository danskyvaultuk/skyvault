-- BL-089 / SPEC-039: a test run's edited AI instructions. Expand only: one
-- nullable column; null means the run used the standard instructions.
ALTER TABLE "TestRun" ADD COLUMN "customInstructions" TEXT;
