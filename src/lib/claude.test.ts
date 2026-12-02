import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mockCreate = vi.fn();

vi.mock("@anthropic-ai/sdk", () => ({
  default: vi.fn().mockImplementation(() => ({
    messages: { create: mockCreate },
  })),
}));

// Imported after the mock so the module picks up the mocked SDK.
const { analyzeRoof, askAboutPhoto, PHOTO_QUESTION_PROMPT } = await import("./claude");
const { SYSTEM_PROMPT, DRONE_SYSTEM_PROMPT } = await import("./analysisInstructions");

const VALID_RESPONSE_JSON = {
  condition_score: 7,
  defects: [
    {
      type: "moss_growth",
      severity: "low",
      description: "Light moss on north-facing slope",
      image_index: 0,
      priority: "low",
      category: "cosmetic",
      extent: "moderate",
      location: "upper half of the photo, across the tiles",
      zone: "none",
    },
  ],
  estimated_remaining_life_years: 15,
  recommendations: ["Clear moss before next winter"],
  urgent_action_required: false,
  confidence: "high",
  surveyor_notes: "Overall in good condition.",
  review_flags: [],
};

function mockClaudeReturns(json: object) {
  mockCreate.mockResolvedValueOnce({
    content: [{ type: "text", text: JSON.stringify(json) }],
  });
}

beforeEach(() => {
  mockCreate.mockReset();
});

describe("analyzeRoof — roof context prompt injection", () => {
  it("omits the <roof_context> block entirely when no context is passed", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["base64img"], ["image/jpeg"], undefined, null);

    const call = mockCreate.mock.calls[0][0];
    const promptText = call.messages[0].content.at(-1).text as string;
    expect(promptText).not.toContain("<roof_context>");
  });

  it("omits the block when context is an empty object (customer skipped everything)", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["base64img"], ["image/jpeg"], undefined, {});

    const call = mockCreate.mock.calls[0][0];
    const promptText = call.messages[0].content.at(-1).text as string;
    expect(promptText).not.toContain("<roof_context>");
  });

  it("includes the block with only the answered fields when context is partially filled", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["base64img"], ["image/jpeg"], undefined, { material: "felt" });

    const call = mockCreate.mock.calls[0][0];
    const promptText = call.messages[0].content.at(-1).text as string;
    expect(promptText).toContain("<roof_context>");
    expect(promptText).toContain("Material: felt");
    expect(promptText).not.toContain("Roof age");
  });

  it("includes both <customer_notes> and <roof_context> together when both are present", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["base64img"], ["image/jpeg"], "Worried about the chimney", {
      material: "slate",
    });

    const call = mockCreate.mock.calls[0][0];
    const promptText = call.messages[0].content.at(-1).text as string;
    expect(promptText).toContain("<customer_notes>");
    expect(promptText).toContain("<roof_context>");
  });
});

describe("analyzeRoof — schema/parsing contract (regression guard)", () => {
  // These lock in the guarantee that the roof-context prompt addition does not
  // touch the JSON schema Claude is asked to return, or how the response is parsed.
  // If this test ever fails, the failure is in the schema/parsing path — not the
  // roof-context feature — and must be treated as a real regression.

  it("the system prompt still contains the unmodified response schema", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["base64img"], ["image/jpeg"]);

    const call = mockCreate.mock.calls[0][0];
    const systemPrompt = call.system as string;

    // Exact schema fragment — any drift here means the schema block itself changed.
    expect(systemPrompt).toContain('"condition_score": <integer 1–10, where 10 = perfect new roof>');
    expect(systemPrompt).toContain('"estimated_remaining_life_years": <integer or null if unable to estimate>');
    expect(systemPrompt).toContain('"confidence": "<low|medium|high — based on image quality and coverage>');
    expect(systemPrompt).toContain("Return ONLY valid JSON matching this exact schema — no markdown, no prose, no explanation:");
  });

  it("produces an identical parsed result for the same Claude response, with or without roof context", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    const withoutContext = await analyzeRoof(["base64img"], ["image/jpeg"], undefined, null);

    mockClaudeReturns(VALID_RESPONSE_JSON);
    const withContext = await analyzeRoof(["base64img"], ["image/jpeg"], undefined, {
      material: "tile",
      ageBand: "5-15",
    });

    // Same upstream response → same validated shape, regardless of prompt additions.
    expect(withContext).toEqual(withoutContext);
  });

  it("still throws on a schema-invalid response, unaffected by roof context", async () => {
    mockClaudeReturns({ condition_score: "not-a-number" });
    await expect(
      analyzeRoof(["base64img"], ["image/jpeg"], undefined, { material: "slate" })
    ).rejects.toThrow(/failed validation/);
  });
});

describe("analyzeRoof — photo labels (BL-021)", () => {
  async function promptFor(labels: Parameters<typeof analyzeRoof>[4]) {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["a", "b", "c"], ["image/jpeg", "image/jpeg", "image/jpeg"], undefined, null, labels);
    const call = mockCreate.mock.calls[0][0];
    return { text: call.messages[0].content.at(-1).text as string, system: call.system as string };
  }

  it("lists each labelled photo by its 0-based index and leaves out unlabelled ones", async () => {
    const { text } = await promptFor([["ridge"], [], ["chimney", "flashing"]]);
    expect(text).toContain("<photo_labels>\nImage 0: ridge\nImage 2: chimney, flashing\n</photo_labels>");
    expect(text).not.toContain("Image 1:");
  });

  it("omits the block when no photo is labelled", async () => {
    expect((await promptFor([[], [], []])).text).not.toContain("<photo_labels>");
    expect((await promptFor(undefined)).text).not.toContain("<photo_labels>");
  });

  it("explains the labels in the system prompt as customer hints grounded in the images", async () => {
    const { system } = await promptFor([["front"], [], []]);
    expect(system).toContain("<photo_labels>");
    expect(system).toContain("customer-supplied");
    expect(system).toContain('"condition_score": <integer 1–10, where 10 = perfect new roof>');
  });
});

describe("analyzeRoof — the secondary_roof label (BL-076 / SPEC-023 C1)", () => {
  it("lists a secondary_roof photo in <photo_labels> and explains the label in the system prompt", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["a", "b"], ["image/jpeg", "image/jpeg"], undefined, null, [["side"], ["secondary_roof"]]);
    const call = mockCreate.mock.calls[0][0];
    expect(call.messages[0].content.at(-1).text).toContain("<photo_labels>\nImage 0: side\nImage 1: secondary_roof\n</photo_labels>");
    const system = call.system as string;
    expect(system).toMatch(/secondary_roof[^.]*flat roof, dormer, bay window or porch roof/i);
    expect(system).toMatch(/secondary_roof[^.]*not the main roof slopes/i);
  });
});

describe("analyzeRoof — defect priority, location and the rubric (BL-003 / BL-009)", () => {
  const withDefect = (defect: Record<string, unknown>, score = 8) => ({
    ...VALID_RESPONSE_JSON,
    condition_score: score,
    defects: [defect],
  });
  const FUNCTIONAL = {
    type: "flashing_damage",
    severity: "high",
    description: "Lifted lead flashing at the chimney",
    image_index: 1,
    priority: "urgent",
    category: "functional",
    extent: "small",
    location: "right of the chimney, at the base",
    zone: "protrusion",
  };

  it("parses a defect carrying priority, category, extent and location", async () => {
    mockClaudeReturns(withDefect({ ...FUNCTIONAL, priority: "medium" }, 6));
    const result = await analyzeRoof(["a", "b"], ["image/jpeg", "image/jpeg"]);
    expect(result.defects[0]).toMatchObject({ priority: "medium", category: "functional", extent: "small" });
  });

  it.each(["priority", "category", "extent", "location", "zone"])("refuses a defect missing %s", async (field) => {
    const defect: Record<string, unknown> = { ...FUNCTIONAL };
    delete defect[field];
    mockClaudeReturns(withDefect(defect));
    await expect(analyzeRoof(["a", "b"], ["image/jpeg", "image/jpeg"])).rejects.toThrow();
  });

  it("returns the score capped, keeping the AI's own score", async () => {
    mockClaudeReturns(withDefect(FUNCTIONAL, 8));
    const result = await analyzeRoof(["a", "b"], ["image/jpeg", "image/jpeg"]);
    expect(result.condition_score).toBe(3);
    expect(result.ai_condition_score).toBe(8);
  });

  it("carries the rubric, the new fields and the location rule in the system prompt", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["a"], ["image/jpeg"]);
    const system = mockCreate.mock.calls[0][0].system as string;
    for (let score = 1; score <= 10; score++) expect(system).toMatch(new RegExp(`\\n  ${score} = `));
    expect(system).toContain('"priority": "<low|medium|high|urgent');
    expect(system).toContain('"category": "<cosmetic|functional');
    expect(system).toContain('"extent": "<small|moderate|large');
    expect(system).toContain('"location":');
    expect(system).toMatch(/never state a slope as measured/i);
    expect(system).toMatch(/Functional defects lower the score far\s+more than cosmetic ones/);
    expect(system).toContain('"description": "<max 150 chars describing location and extent>"');
    expect(system).toContain('"image_index": <0-based index of the image showing this defect>');
    expect(system).toContain('"type": "<missing_tiles|cracked_tiles|moss_growth|flashing_damage|gutter_damage|ridge_damage|valley_damage|other>"');
  });
});

describe("analyzeRoof — review flags and peripheral zones (BL-010 / BL-004)", () => {
  const SHADOW = { reason: "low_light", description: "Rear slope photo, upper half in shadow", image_index: 0 };

  it("parses an answer with review flags and a zoned defect", async () => {
    mockClaudeReturns({
      ...VALID_RESPONSE_JSON,
      defects: [{ ...VALID_RESPONSE_JSON.defects[0], type: "gutter_damage", zone: "drainage_point" }],
      review_flags: [SHADOW],
    });
    const result = await analyzeRoof(["a"], ["image/jpeg"]);
    expect(result.review_flags).toEqual([SHADOW]);
    expect(result.defects[0].zone).toBe("drainage_point");
  });

  it("refuses an answer missing the review flag list", async () => {
    const { review_flags: _omitted, ...withoutFlags } = VALID_RESPONSE_JSON;
    mockClaudeReturns(withoutFlags);
    await expect(analyzeRoof(["a"], ["image/jpeg"])).rejects.toThrow(/failed validation/);
  });

  it("refuses an unknown zone", async () => {
    mockClaudeReturns({ ...VALID_RESPONSE_JSON, defects: [{ ...VALID_RESPONSE_JSON.defects[0], zone: "attic" }] });
    await expect(analyzeRoof(["a"], ["image/jpeg"])).rejects.toThrow(/failed validation/);
  });

  it("adds a low_confidence flag to a low-confidence answer that raised none", async () => {
    mockClaudeReturns({ ...VALID_RESPONSE_JSON, confidence: "low", review_flags: [SHADOW] });
    const result = await analyzeRoof(["a"], ["image/jpeg"]);
    expect(result.review_flags.map((f) => f.reason)).toEqual(["low_light", "low_confidence"]);
  });

  it("names every peripheral zone and carries the flag and lighting guidance in the system prompt", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["a"], ["image/jpeg"]);
    const system = mockCreate.mock.calls[0][0].system as string;
    for (const zone of ["eaves", "wall_junction", "fascia", "upstand", "drainage_point", "protrusion"]) {
      expect(system).toContain(`"${zone}"`);
    }
    for (const reason of ["low_confidence", "ambiguous", "unassessable_area", "low_light"]) {
      expect(system).toContain(`"${reason}"`);
    }
    expect(system).toContain('"review_flags": [{');
    expect(system).toContain('"zone": "<eaves|wall_junction|fascia|upstand|drainage_point|protrusion|none');
    expect(system).toMatch(/Shadow is not felt or a flat roof/);
    expect(system).toContain('"condition_score": <integer 1–10, where 10 = perfect new roof>');
  });
});

describe("analyzeRoof — the analysis model (BL-067)", () => {
  const ORIGINAL = process.env.SKYVAULT_ANALYSIS_MODEL;
  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.SKYVAULT_ANALYSIS_MODEL;
    else process.env.SKYVAULT_ANALYSIS_MODEL = ORIGINAL;
  });

  it("asks Claude Opus 5.5 at high effort by default, with no sampling setting", async () => {
    delete process.env.SKYVAULT_ANALYSIS_MODEL;
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["a"], ["image/jpeg"]);
    const call = mockCreate.mock.calls[0][0];
    expect(call.model).toBe("claude-opus-5-5");
    expect(call.output_config).toEqual({ effort: "high" });
    expect(call.max_tokens).toBeGreaterThanOrEqual(16000);
    expect(call).not.toHaveProperty("temperature");
  });

  it("uses the model setting, and sends no effort level to a model that rejects it", async () => {
    process.env.SKYVAULT_ANALYSIS_MODEL = "claude-sonnet-4-5";
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["a"], ["image/jpeg"]);
    const call = mockCreate.mock.calls[0][0];
    expect(call.model).toBe("claude-sonnet-4-5");
    expect(call).not.toHaveProperty("output_config");
  });

  it("parses the answer's text and ignores the model's thinking", async () => {
    mockCreate.mockResolvedValueOnce({
      stop_reason: "end_turn",
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "text", text: JSON.stringify(VALID_RESPONSE_JSON) },
      ],
    });
    const result = await analyzeRoof(["a"], ["image/jpeg"]);
    expect(result.condition_score).toBe(VALID_RESPONSE_JSON.condition_score);
  });

  it("fails naming the reason when the model declines", async () => {
    mockCreate.mockResolvedValueOnce({ stop_reason: "refusal", content: [] });
    await expect(analyzeRoof(["a"], ["image/jpeg"])).rejects.toThrow(/refusal/);
  });

  it("fails naming the reason when the answer is cut short", async () => {
    mockCreate.mockResolvedValueOnce({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"condition_score": 7' }] });
    await expect(analyzeRoof(["a"], ["image/jpeg"])).rejects.toThrow(/max_tokens/);
  });
});

describe("analyzeRoof — over-long text (BL-079 / SPEC-026)", () => {
  const words = (n: number) => "Lichen patches across the main slate slope, slates intact beneath it ".repeat(10).slice(0, n);
  const withDefect = (over: Record<string, unknown>, flags: unknown[] = []) => ({
    ...VALID_RESPONSE_JSON,
    defects: [{ ...VALID_RESPONSE_JSON.defects[0], ...over }],
    review_flags: flags,
  });
  const analyse = () => analyzeRoof(["a"], ["image/jpeg"], undefined, null);

  it("A1: returns 151- and 300-character descriptions and a 121-character location unchanged", async () => {
    for (const description of [words(151), words(300)]) {
      mockClaudeReturns(withDefect({ description, location: words(121) }));
      const result = await analyse();
      expect(result.defects[0].description).toBe(description);
      expect(result.defects[0].location).toBe(words(121));
    }
  });

  it("A2/A3: shortens a 400-character description, a 300-character location and a 400-character review flag instead of failing", async () => {
    mockClaudeReturns(
      withDefect({ description: words(400), location: words(300) }, [{ reason: "ambiguous", description: words(400), image_index: 0 }])
    );
    const result = await analyse();
    const [defect] = result.defects;
    const [flag] = result.review_flags;
    expect(defect.description.length).toBeLessThanOrEqual(300);
    expect(defect.location.length).toBeLessThanOrEqual(240);
    expect(flag.description.length).toBeLessThanOrEqual(300);
    for (const text of [defect.description, defect.location, flag.description]) {
      expect(text.endsWith("…")).toBe(true);
      expect(text.startsWith("Lichen patches across the main slate slope")).toBe(true);
    }
  });

  it("B1: still refuses an unknown defect type", async () => {
    mockClaudeReturns(withDefect({ type: "alien_damage" }));
    await expect(analyse()).rejects.toThrow("Claude response failed validation");
  });

  it("B1: still refuses an answer with no condition score", async () => {
    const { condition_score: _omit, ...noScore } = VALID_RESPONSE_JSON;
    mockClaudeReturns(noScore);
    await expect(analyse()).rejects.toThrow("Claude response failed validation");
  });
});

describe("analyzeRoof — the surveyor's site notes (BL-088 / SPEC-036 C1, C2)", () => {
  const promptOf = () => mockCreate.mock.calls[0][0].messages[0].content.at(-1).text as string;
  const systemOf = () => mockCreate.mock.calls[0][0].system as string;

  it("sends a drone survey's notes as surveyor's site notes, in full up to 2,000 characters", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    const notes = "Rear valley lead split. " + "x".repeat(1976);
    await analyzeRoof(["base64img"], ["image/jpeg"], notes, null, null, "surveyor");
    const prompt = promptOf();
    expect(prompt).toContain(`<surveyor_site_notes>\n${notes}\n</surveyor_site_notes>`);
    expect(prompt).not.toContain("<customer_notes>");
  });

  it("keeps a customer's notes as customer notes, cut to 500 characters", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["base64img"], ["image/jpeg"], "y".repeat(800), null, null);
    const prompt = promptOf();
    expect(prompt).toContain(`<customer_notes>\n${"y".repeat(500)}\n</customer_notes>`);
    expect(prompt).not.toContain("<surveyor_site_notes>");
  });

  it("tells the AI the surveyor's notes are first-hand expert evidence, weighted above customer notes, with the photos still primary", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["base64img"], ["image/jpeg"], "Rear valley lead split", null, null, "surveyor");
    const system = systemOf();
    expect(system).toContain("first-hand observations by SkyVault's own roofing surveyor, made on site during the drone");
    expect(system).toContain("give them more weight than customer");
    expect(system).toContain("The photos remain the primary evidence");
    expect(system).toContain("noted by the surveyor on\nsite rather than seen in a photo");
    expect(system).toContain("given by the customer or, on a drone survey, by\nSkyVault's surveyor");
  });
});

describe("analyzeRoof — a customer's survey is instructed exactly as before (BL-088 / SPEC-036 invariant)", () => {
  it("sends a customer's survey the original instructions, with nothing about surveyors", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["base64img"], ["image/jpeg"], "Chimney worries me", { material: "slate" });
    const system = mockCreate.mock.calls[0][0].system as string;
    expect(system).not.toContain("surveyor_site_notes");
    expect(system).toContain("If roof context is included, it appears inside <roof_context> tags — customer-supplied\nanswers about age, material, shape, and known problem areas, collected before analysis.");
  });

  it("gives a drone survey its own instructions, built from the customer's", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["base64img"], ["image/jpeg"], "Rear valley lead split", null, null, "surveyor");
    const system = mockCreate.mock.calls[0][0].system as string;
    expect(system).toContain("<surveyor_site_notes>");
    expect(system).not.toContain("customer-supplied\nanswers about age");
    // The rest of the instructions, the schema included, are the customer's.
    expect(system).toContain("Return ONLY valid JSON matching this exact schema");
  });
});

describe("askAboutPhoto (BL-089 / SPEC-038 E1)", () => {
  beforeEach(() => {
    mockCreate.mockReset();
  });

  const input = {
    image: { base64: "PHOTO", mimeType: "image/jpeg" },
    question: "Is that crack in the ridge tile or the mortar?",
    notes: "Ridge looked loose from the ladder",
    roofContext: { material: "slate" as const },
    photoLabels: ["ridge" as const],
  };

  it("sends the one photo, the question, the notes, the roof answers and the photo's labels, and returns the answer", async () => {
    mockCreate.mockResolvedValueOnce({ stop_reason: "end_turn", content: [{ type: "text", text: " In the mortar, lower left. " }] });
    expect(await askAboutPhoto(input)).toBe("In the mortar, lower left.");
    const request = mockCreate.mock.calls[0][0];
    expect(request.system).toBe(PHOTO_QUESTION_PROMPT);
    const content = request.messages[0].content;
    expect(content.filter((b: { type: string }) => b.type === "image")).toHaveLength(1);
    expect(content[0].source.data).toBe("PHOTO");
    const text = content[1].text as string;
    expect(text).toContain("<question>\nIs that crack in the ridge tile or the mortar?\n</question>");
    expect(text).toContain("<notes>\nRidge looked loose from the ladder\n</notes>");
    expect(text).toContain("<roof_context>");
    expect(text).toContain("<photo_labels>\nImage 0: ridge\n</photo_labels>");
  });

  it("leaves out background that is not there, and refuses an empty answer", async () => {
    mockCreate.mockResolvedValueOnce({ stop_reason: "end_turn", content: [{ type: "text", text: "  " }] });
    await expect(askAboutPhoto({ ...input, notes: null, roofContext: null, photoLabels: [] })).rejects.toThrow(/empty answer/);
    const text = mockCreate.mock.calls[0][0].messages[0].content[1].text as string;
    expect(text).not.toContain("<notes>");
    expect(text).not.toContain("<roof_context>");
    expect(text).not.toContain("<photo_labels>");
  });

  it("tells the AI to answer from the photo in plain English, not JSON", () => {
    expect(PHOTO_QUESTION_PROMPT).toMatch(/plain English/);
    expect(PHOTO_QUESTION_PROMPT).toMatch(/Do not return JSON/);
  });
});

describe("analyzeRoof — a test run's model and instructions (BL-089 / SPEC-039 A3, B2, B4, D1)", () => {
  const ORIGINAL_ENV = process.env.SKYVAULT_ANALYSIS_MODEL;
  afterEach(() => {
    if (ORIGINAL_ENV === undefined) delete process.env.SKYVAULT_ANALYSIS_MODEL;
    else process.env.SKYVAULT_ANALYSIS_MODEL = ORIGINAL_ENV;
  });

  it("sends the given model, shaped for that model, and the given instructions", async () => {
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["base64img"], ["image/jpeg"], undefined, null, null, "customer", {
      model: "claude-haiku-5-5",
      instructions: "Edited instructions for this run",
    });
    const call = mockCreate.mock.calls[0][0];
    expect(call.model).toBe("claude-haiku-5-5");
    expect(call.output_config).toEqual({ effort: "high" });
    expect(call.system).toBe("Edited instructions for this run");
  });

  it("still refuses an answer that does not match the schema when the instructions were edited", async () => {
    mockClaudeReturns({ condition_score: 7 });
    await expect(
      analyzeRoof(["base64img"], ["image/jpeg"], undefined, null, null, "customer", { instructions: "Reply briefly" })
    ).rejects.toThrow(/failed validation/);
  });

  it("still applies the safety caps when the model was chosen", async () => {
    mockClaudeReturns({
      ...VALID_RESPONSE_JSON,
      condition_score: 9,
      defects: [{ ...VALID_RESPONSE_JSON.defects[0], type: "missing_tiles", severity: "critical", priority: "urgent", category: "functional" }],
    });
    const result = await analyzeRoof(["base64img"], ["image/jpeg"], undefined, null, null, "customer", { model: "claude-sonnet-5-5" });
    expect(result.condition_score).toBeLessThan(9);
    expect(result.ai_condition_score).toBe(9);
  });

  it("with nothing given, sends the model setting and the standard instructions, for customer and surveyor notes alike", async () => {
    process.env.SKYVAULT_ANALYSIS_MODEL = "claude-opus-5-5";
    mockClaudeReturns(VALID_RESPONSE_JSON);
    mockClaudeReturns(VALID_RESPONSE_JSON);
    await analyzeRoof(["base64img"], ["image/jpeg"], "notes", null, null, "customer");
    await analyzeRoof(["base64img"], ["image/jpeg"], "notes", null, null, "surveyor");
    const [customer, surveyor] = mockCreate.mock.calls.map((c) => c[0]);
    expect(customer.model).toBe("claude-opus-5-5");
    expect(customer.system).toBe(SYSTEM_PROMPT);
    expect(surveyor.model).toBe("claude-opus-5-5");
    expect(surveyor.system).toBe(DRONE_SYSTEM_PROMPT);
  });
});
