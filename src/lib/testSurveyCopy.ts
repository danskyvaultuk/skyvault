// Copying a customer's survey into a test survey (BL-089 / SPEC-040 A, B). The
// copy gets a new stored copy of every photo, with the labels, the roof answers
// and the notes; never the customer's name, address, report or file names. The
// original is only read: its stored photos are copied from, never changed.
import type { Aspect, ImageValidationStatus, RoofPart, SurveyType } from "@prisma/client";
import { RoofContextSchema, type RoofContext } from "@/lib/roofContext";

type Admin = { id: string; role: string };

export type PhotoToCopy = {
  s3Key: string;
  mimeType: string;
  sizeBytes: number | null;
  validationStatus: ImageValidationStatus;
  sortOrder: number;
  roofParts: RoofPart[];
  aspect: Aspect | null;
  captureMethod: string | null;
  taggedAt: Date | null;
};

export type SurveyToCopy = {
  id: string;
  isTest: boolean;
  type: SurveyType;
  notes: string | null;
  roofContext: unknown;
  images: PhotoToCopy[];
};

export type NewCopy = {
  adminId: string;
  name: string;
  /** The test property's address and postcode: the copy's name and nothing, never the customer's (A2). */
  address: string;
  postcode: string;
  type: SurveyType;
  notes: string | null;
  roofContext: RoofContext | null;
  copiedFromId: string;
};

/** The original's roof answers, read back with their schema; null when there are none or they do not parse. */
export function copiedRoofContext(stored: unknown): RoofContext | null {
  if (stored === null || stored === undefined) return null;
  const parsed = RoofContextSchema.safeParse(stored);
  return parsed.success ? parsed.data : null;
}

export type CopiedPhoto = Omit<PhotoToCopy, "s3Key"> & { s3Key: string; uploadedById: string };

export type TestSurveyCopyDeps = {
  findSurvey(id: string): Promise<SurveyToCopy | null>;
  /** Creates the test property and its test survey in one write. */
  createCopy(copy: NewCopy): Promise<{ surveyId: string; propertyId: string }>;
  addPhotos(surveyId: string, photos: CopiedPhoto[]): Promise<void>;
  copyStoredObject(fromKey: string, toKey: string): Promise<void>;
  deleteStoredObject(key: string): Promise<void>;
  /** Deletes the test property, and with it the copy's survey and photos. */
  deleteCopy(propertyId: string): Promise<void>;
  newPhotoKey(surveyId: string, fromKey: string): string;
  reportFailure(err: unknown, surveyId: string): void;
  now(): Date;
};

export type CopyResult =
  | { kind: "forbidden" }
  | { kind: "not-found" }
  | { kind: "no-photos" }
  | { kind: "storage-failed" }
  | { kind: "copied"; surveyId: string };

/** The copy's name: that it is a copy, a short reference and the date, with nothing about the customer (A2). */
export function copyName(originalId: string, when: Date): string {
  const date = when.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
  return `Copy of customer survey ${originalId.slice(-6)} · ${date}`;
}

export class TestSurveyCopy {
  constructor(private readonly deps: TestSurveyCopyDeps) {}

  async copy(user: Admin, surveyId: string): Promise<CopyResult> {
    if (user.role !== "admin") return { kind: "forbidden" };
    const original = await this.deps.findSurvey(surveyId);
    if (!original || original.isTest) return { kind: "not-found" };
    if (original.images.length < 1) return { kind: "no-photos" };

    const name = copyName(original.id, this.deps.now());
    const created = await this.deps.createCopy({
      adminId: user.id,
      name,
      address: name,
      postcode: "",
      type: original.type,
      notes: original.notes,
      roofContext: copiedRoofContext(original.roofContext),
      copiedFromId: original.id,
    });
    const stored: string[] = [];
    try {
      const photos: CopiedPhoto[] = [];
      for (const photo of original.images) {
        const key = this.deps.newPhotoKey(created.surveyId, photo.s3Key);
        await this.deps.copyStoredObject(photo.s3Key, key);
        stored.push(key);
        photos.push({ ...photo, s3Key: key, uploadedById: user.id });
      }
      await this.deps.addPhotos(created.surveyId, photos);
      return { kind: "copied", surveyId: created.surveyId };
    } catch (err) {
      this.deps.reportFailure(err, original.id);
      await this.undo(stored, created.propertyId);
      return { kind: "storage-failed" };
    }
  }

  /** Removes a failed copy: its stored photos, then its test property and survey (A5). */
  private async undo(storedKeys: string[], propertyId: string): Promise<void> {
    for (const key of storedKeys) await this.deps.deleteStoredObject(key).catch(() => undefined);
    await this.deps.deleteCopy(propertyId).catch(() => undefined);
  }
}
