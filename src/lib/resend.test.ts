import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockReportError = vi.fn();
vi.mock("@/lib/monitoring", () => ({ reportError: (...args: unknown[]) => mockReportError(...args) }));

// The sender reads its settings when the module loads, so set them first.
vi.stubEnv("RESEND_API_KEY", "test-key");
vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.example");
const { notifyCustomerReportReady, MAX_REPORT_ATTACHMENT_BYTES, notifyAdminNewUser, notifyAdminReportWaiting, notifyAdminDroneRequest } = await import("./resend");

type SentBody = { to: string; subject: string; html: string; attachments?: { filename: string; content: string }[] };

const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));

function sentBody(): SentBody {
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  return JSON.parse(init.body as string) as SentBody;
}

const BASE = { customerEmail: "jane@example.com", customerName: "Jane", surveyId: "survey-1", postcode: "SW1A 1AA" };

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("notifyCustomerReportReady — the PDF attachment (BL-022)", () => {
  it("attaches the PDF under the property's file name and says so, keeping the report link", async () => {
    const pdf = Buffer.from("%PDF-1.4 sample");
    await notifyCustomerReportReady({ ...BASE, pdf });

    const body = sentBody();
    expect(body.attachments).toEqual([
      { filename: "SkyVault-roof-report-SW1A1AA.pdf", content: pdf.toString("base64") },
    ]);
    expect(body.html).toMatch(/attached/i);
    expect(body.html).toContain("https://app.example/surveys/survey-1/report");
  });

  it("sends the link alone, without mentioning an attachment, when there is no PDF", async () => {
    await notifyCustomerReportReady({ ...BASE, pdf: null });

    const body = sentBody();
    expect(body.attachments).toBeUndefined();
    expect(body.html).not.toMatch(/attached/i);
    expect(body.html).toContain("https://app.example/surveys/survey-1/report");
  });

  it("does not attach a PDF over the size limit, logs its size, and still sends the link", async () => {
    const log = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const tooBig = Buffer.alloc(MAX_REPORT_ATTACHMENT_BYTES + 1);

    await notifyCustomerReportReady({ ...BASE, pdf: tooBig });

    const body = sentBody();
    expect(body.attachments).toBeUndefined();
    expect(body.html).not.toMatch(/attached/i);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(String(tooBig.length)));
  });

  it("sets the limit inside the provider's 40 MB per email after Base64 encoding", () => {
    expect(Math.ceil((MAX_REPORT_ATTACHMENT_BYTES * 4) / 3)).toBeLessThan(40 * 1024 * 1024);
  });
});

describe("sendEmail — a failed send is reported without the recipient (SPEC-020 B3)", () => {
  it("reports the subject and status to monitoring, never the address, even when the provider quotes it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockReportError.mockClear();
    fetchMock.mockResolvedValueOnce(new Response('{"message":"Invalid `to` field: jane@example.com"}', { status: 422 }));

    await notifyCustomerReportReady({ ...BASE, pdf: null });

    expect(mockReportError).toHaveBeenCalledTimes(1);
    const [error, context] = mockReportError.mock.calls[0] as [Error, Record<string, unknown>];
    expect(context).toEqual({ what: "email-failed", subject: "Your roof survey report is ready — SkyVault" });
    expect(error.message).toContain("422");
    expect(JSON.stringify([error.message, context])).not.toContain("jane@example.com");
  });
});

describe("notifyCustomerReportReady — the report disclaimer (BL-057 / SPEC-024 C1)", () => {
  it("carries the report disclaimer and a link to the Terms", async () => {
    const { REPORT_DISCLAIMER } = await import("@/content/legal/disclaimer");
    await notifyCustomerReportReady({ ...BASE, pdf: null });
    const { html } = sentBody();
    expect(html).toContain(REPORT_DISCLAIMER);
    expect(html).toContain('href="https://app.example/terms"');
  });
});

describe("notifyAdminNewUser (BL-084 / SPEC-032 A1)", () => {
  it("names the user, their email and role, and links to all users, with no personal data in the subject", async () => {
    await notifyAdminNewUser({ to: "admin@skyvaultuk.com", name: "Jane", email: "jane@example.com", role: "customer" });
    const body = sentBody();
    expect(body.to).toBe("admin@skyvaultuk.com");
    expect(body.subject).toBe("New SkyVault user — SkyVault");
    expect(body.html).toContain("Jane");
    expect(body.html).toContain("jane@example.com");
    expect(body.html).toContain("Role: customer");
    expect(body.html).toContain('href="https://app.example/admin/users"');
  });

  it("says (no name yet) for an email-link account with no name", async () => {
    await notifyAdminNewUser({ to: "admin@skyvaultuk.com", name: null, email: "sam@example.com", role: "customer" });
    expect(sentBody().html).toContain("(no name yet)");
  });
});

describe("notifyAdminReportWaiting (BL-084 / SPEC-032 B1)", () => {
  const BASE_REPORT = {
    to: "admin@skyvaultuk.com", reportId: "rep-1", address: "12 High Street", postcode: "TQ9 5QH",
    customer: "Jane", conditionScore: 6, urgent: false,
  };

  it("gives the property, customer, score and a Review link, with no personal data in the subject", async () => {
    await notifyAdminReportWaiting(BASE_REPORT);
    const body = sentBody();
    expect(body.subject).toBe("Report waiting for your approval — SkyVault");
    expect(body.html).toContain("12 High Street, TQ9 5QH");
    expect(body.html).toContain("Customer: Jane");
    expect(body.html).toContain("Condition score: 6/10");
    expect(body.html).toContain('href="https://app.example/admin/reports/rep-1"');
    expect(body.html).not.toContain("Urgent action flagged");
  });

  it("says Urgent action flagged only when the analysis flagged it", async () => {
    await notifyAdminReportWaiting({ ...BASE_REPORT, urgent: true });
    expect(sentBody().html).toContain("Urgent action flagged");
  });
});

describe("notifyCustomerReportReady — the drone survey offer (BL-088 / SPEC-035 A1)", () => {
  it("offers a drone survey, linking to the request page, when given one", async () => {
    await notifyCustomerReportReady({ ...BASE, pdf: null, droneSurveyPath: "/properties/prop-1/drone-survey" });
    const html = sentBody().html;
    expect(html).toContain("Request a drone survey");
    expect(html).toContain('href="https://app.example/properties/prop-1/drone-survey"');
  });

  it("says nothing about drones when not given one", async () => {
    await notifyCustomerReportReady({ ...BASE, pdf: null, droneSurveyPath: null });
    expect(sentBody().html).not.toMatch(/drone/i);
  });
});

describe("notifyAdminDroneRequest (BL-088 / SPEC-035 C1)", () => {
  const REQUEST = {
    to: "admin@skyvaultuk.com", surveyId: "survey-9", address: "1 Fore Street, Totnes", postcode: "TQ9 5RP",
    area: "in area: South Hams", customer: "Sam", email: "sam@example.com", contactPhone: "07700 900123",
    preferredTimes: "Weekday mornings", customerNote: "Side gate is open",
  };

  it("gives every detail and a link to the request, with no personal data in the subject", async () => {
    await notifyAdminDroneRequest(REQUEST);
    const body = sentBody();
    expect(body.subject).toBe("Drone survey requested — SkyVault");
    for (const text of ["1 Fore Street, Totnes, TQ9 5RP", "Area: in area: South Hams", "Sam (sam@example.com)", "Phone: 07700 900123", "Weekday mornings", "Side gate is open"]) {
      expect(body.html).toContain(text);
    }
    expect(body.html).toContain('href="https://app.example/admin/drone-requests/survey-9"');
    expect(body.html).not.toMatch(/AREA NOT CHECKED/);
  });

  it("flags a request whose area could not be checked", async () => {
    await notifyAdminDroneRequest({ ...REQUEST, area: null });
    expect(sentBody().html).toContain("AREA NOT CHECKED");
  });

  it("escapes what the customer typed", async () => {
    await notifyAdminDroneRequest({ ...REQUEST, customerNote: '<script>alert("x")</script>' });
    const html = sentBody().html;
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
