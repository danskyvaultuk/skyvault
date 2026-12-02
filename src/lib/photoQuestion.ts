// An admin's question about one photo of a test survey (BL-089 / SPEC-038
// Part E). The question is kept at once as waiting; the answer arrives in the
// background and is kept with it. A question never touches a run or a report.
import { z } from "zod";
import type { PhotoQuestionInput } from "@/lib/claude";
import type { RoofPart } from "@/lib/photoTag";
import type { PreparedPhoto, SurveyPhoto } from "@/lib/surveyImages";
import { runInputs } from "@/lib/testSurvey";
import { failureReason } from "@/lib/testRun";

export const QUESTION_LIMIT = 500;

const QuestionSchema = z.object({
  question: z
    .string({ message: "Please type a question." })
    .trim()
    .min(1, "Please type a question.")
    .max(QUESTION_LIMIT, `Questions must be ${QUESTION_LIMIT} characters or fewer.`),
});

type Admin = { id: string; role: string };

export type PhotoForQuestion = SurveyPhoto & {
  id: string;
  roofParts: RoofPart[];
  survey: { isTest: boolean; notes: string | null; roofContext: unknown };
};

export type PhotoQuestionDeps = {
  findPhoto(id: string): Promise<PhotoForQuestion | null>;
  createQuestion(data: { imageId: string; question: string; model: string }): Promise<{ id: string }>;
  answerQuestion(id: string, answer: string): Promise<void>;
  failQuestion(id: string, error: string): Promise<void>;
  preparePhotos(photos: SurveyPhoto[]): Promise<PreparedPhoto[]>;
  ask(input: PhotoQuestionInput): Promise<string>;
  model(): string;
  background(work: Promise<void>): void;
  /** Logs a failed answer for the admin; never an alert: the workbench shows it. */
  logFailure(err: unknown, photoId: string): void;
};

export type AskResult =
  | { kind: "forbidden" }
  | { kind: "not-found" }
  | { kind: "invalid"; message: string }
  | { kind: "asked"; questionId: string };

export class PhotoQuestionService {
  constructor(private readonly deps: PhotoQuestionDeps) {}

  async ask(user: Admin, photoId: string, body: unknown): Promise<AskResult> {
    if (user.role !== "admin") return { kind: "forbidden" };
    const parsed = QuestionSchema.safeParse(body ?? {});
    if (!parsed.success) return { kind: "invalid", message: parsed.error.issues[0].message };

    const photo = await this.deps.findPhoto(photoId);
    if (!photo || !photo.survey.isTest) return { kind: "not-found" };

    const { question } = parsed.data;
    const created = await this.deps.createQuestion({ imageId: photo.id, question, model: this.deps.model() });
    this.deps.background(this.answer(created.id, photo, question));
    return { kind: "asked", questionId: created.id };
  }

  /** Asks the AI with this photo alone and the survey's background; never throws. */
  private async answer(questionId: string, photo: PhotoForQuestion, question: string): Promise<void> {
    try {
      const [image] = await this.deps.preparePhotos([photo]);
      const background = runInputs({ ...photo.survey, images: [] });
      const answer = await this.deps.ask({
        image,
        question,
        notes: background.notes,
        roofContext: background.roofContext,
        photoLabels: photo.roofParts,
      });
      await this.deps.answerQuestion(questionId, answer);
    } catch (err) {
      this.deps.logFailure(err, photo.id);
      await this.deps.failQuestion(questionId, failureReason(err)).catch(() => undefined);
    }
  }
}
