-- BL-088 / SPEC-035: a customer's drone survey request. Expand only: one new
-- enum and five nullable columns on DroneJob; nothing else changes.
CREATE TYPE "AreaCheck" AS ENUM ('in_area', 'not_checked');

ALTER TABLE "DroneJob" ADD COLUMN "contactPhone" TEXT;
ALTER TABLE "DroneJob" ADD COLUMN "preferredTimes" TEXT;
ALTER TABLE "DroneJob" ADD COLUMN "customerNote" TEXT;
ALTER TABLE "DroneJob" ADD COLUMN "areaCheck" "AreaCheck";
ALTER TABLE "DroneJob" ADD COLUMN "areaDistrict" TEXT;
