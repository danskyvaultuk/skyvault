// Wires copying a customer's survey into a test survey, and removing copies
// with the customer's data (BL-089 / SPEC-040), to the database and storage.
// Failures are reported with survey ids only, never personal data.
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { copyStoredObject, deleteStoredObject } from "@/lib/r2";
import { reportError } from "@/lib/monitoring";
import { issuePhotoKey } from "@/lib/photoKeys";
import { TestSurveyCopy } from "@/lib/testSurveyCopy";
import { TestCopyRemoval } from "@/lib/testCopyRemoval";
import { TEST_SURVEY_DELETION_SELECT, deleteTestSurveyRecords } from "@/lib/testRunRuntime";

/** A stored JSON value read from the original survey, written back unchanged. */
const asJson = (value: unknown): Prisma.InputJsonValue | undefined =>
  value === null || value === undefined ? undefined : (JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue);

export function buildTestSurveyCopy(): TestSurveyCopy {
  return new TestSurveyCopy({
    findSurvey: (id) =>
      prisma.survey.findUnique({
        where: { id },
        select: {
          id: true, isTest: true, type: true, notes: true, roofContext: true,
          images: {
            orderBy: { sortOrder: "asc" },
            select: { s3Key: true, mimeType: true, sizeBytes: true, validationStatus: true, sortOrder: true, roofParts: true, aspect: true, captureMethod: true, taggedAt: true },
          },
        },
      }),
    // One write: the test property and its test survey exist together or not at all.
    createCopy: async ({ adminId, name, type, notes, roofContext, copiedFromId }) => {
      const property = await prisma.property.create({
        data: {
          ownerId: adminId, address: name, postcode: "", isTest: true,
          surveys: {
            create: { customerId: adminId, type, isTest: true, testName: name, notes, roofContext: asJson(roofContext), copiedFromId },
          },
        },
        select: { id: true, surveys: { select: { id: true } } },
      });
      return { surveyId: property.surveys[0].id, propertyId: property.id };
    },
    addPhotos: async (surveyId, photos) => {
      await prisma.image.createMany({ data: photos.map((photo) => ({ ...photo, surveyId })) });
    },
    copyStoredObject,
    deleteStoredObject,
    deleteCopy: async (propertyId) => {
      await prisma.property.delete({ where: { id: propertyId } });
    },
    newPhotoKey: issuePhotoKey,
    reportFailure: (err, surveyId) => reportError(err, { what: "test-copy-failed", surveyId }),
    now: () => new Date(),
  });
}

export function buildTestCopyRemoval(): TestCopyRemoval {
  return new TestCopyRemoval({
    findCopies: (scope) =>
      prisma.survey.findMany({
        where: { isTest: true, copiedFrom: "customerId" in scope ? { customerId: scope.customerId } : { propertyId: scope.propertyId } },
        select: TEST_SURVEY_DELETION_SELECT,
      }),
    deleteStoredObject,
    deleteRecords: deleteTestSurveyRecords,
    reportFailure: (err, copyId) => reportError(err, { what: "test-copy-removal-failed", surveyId: copyId }),
  });
}
