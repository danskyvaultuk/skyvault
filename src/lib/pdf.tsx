import { Document, Page, Text, View, StyleSheet, renderToBuffer, Image } from "@react-pdf/renderer";
import { PDF_FOOTER_LINE, REPORT_DISCLAIMER, TERMS_REFERENCE } from "@/content/legal/disclaimer";
import { DRONE_REPORT_LABEL, contextHeadings } from "@/lib/droneSurveyView";
import React from "react";
import type { ReportAnalysis } from "./claude";
import { roofContextSummaryLines, type RoofContext } from "./roofContext";
import { customerDefectSections, type CustomerDefect } from "./defectDisplay";
import { customerAssessmentGaps, type AssessmentGap } from "./reviewFlags";
import { TEST_REPORT_BANNER } from "./testSurvey";

// ── Styles ─────────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  page: {
    fontFamily: "Helvetica",
    fontSize: 10,
    padding: 48,
    // Room for the fixed footer below the content (BL-057 / SPEC-025 B2).
    paddingBottom: 72,
    backgroundColor: "#ffffff",
    color: "#1a1a1a",
  },
  header: {
    marginBottom: 24,
    borderBottomWidth: 2,
    borderBottomColor: "#1d4ed8",
    paddingBottom: 16,
  },
  brand: { fontSize: 22, fontFamily: "Helvetica-Bold", color: "#1d4ed8" },
  title: { fontSize: 14, fontFamily: "Helvetica-Bold", marginTop: 8 },
  subtitle: { fontSize: 10, color: "#6b7280", marginTop: 2 },
  section: { marginTop: 20 },
  sectionTitle: { fontSize: 11, fontFamily: "Helvetica-Bold", marginBottom: 8, color: "#1d4ed8" },
  scoreBox: {
    backgroundColor: "#eff6ff",
    borderRadius: 6,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  scoreNumber: { fontSize: 40, fontFamily: "Helvetica-Bold", color: "#1d4ed8" },
  scoreLabel: { fontSize: 10, color: "#6b7280" },
  defectRow: {
    flexDirection: "row",
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },
  defectSeverity: { width: 60, fontSize: 9, fontFamily: "Helvetica-Bold" },
  defectType: { width: 100, fontSize: 9 },
  // No flex here: inside the column beside the type, flex would squash the
  // description to nothing and the location line would print over it.
  defectDesc: { fontSize: 9, color: "#4b5563" },
  recommendationItem: { marginBottom: 4, flexDirection: "row" },
  bullet: { width: 12, fontSize: 10 },
  urgentBanner: {
    backgroundColor: "#fef2f2",
    borderRadius: 4,
    padding: 10,
    marginBottom: 16,
  },
  urgentText: { color: "#b91c1c", fontFamily: "Helvetica-Bold", fontSize: 10 },
  // One short centred line (BL-057 / SPEC-025 B1); the full disclaimer is the
  // report's "Important" section, where it has room to be read.
  footer: {
    position: "absolute",
    bottom: 28,
    left: 48,
    right: 48,
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
    paddingTop: 8,
  },
  footerText: { fontSize: 8, color: "#9ca3af", textAlign: "center" },
  disclaimerText: { fontSize: 10, color: "#374151" },
});

// ── Priority colour (BL-009; "critical" only on reports from before priorities) ─
function priorityColour(key: string): string {
  switch (key) {
    case "urgent":
    case "critical": return "#b91c1c";
    case "high":     return "#d97706";
    case "medium":   return "#2563eb";
    default:         return "#6b7280";
  }
}

// ── Defect section (BL-009; peripheral zones BL-004) ──────────────────────────
function DefectSection({ title, defects }: { title: string; defects: CustomerDefect[] }) {
  if (defects.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>
        {title} ({defects.length})
      </Text>
      {defects.map((d, i) => (
        <View key={i} style={styles.defectRow}>
          <Text style={[styles.defectSeverity, { color: priorityColour(d.key) }]}>{d.label.toUpperCase()}</Text>
          <Text style={styles.defectType}>{d.zoneText ? `${d.typeText} · ${d.zoneText}` : d.typeText}</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.defectDesc}>{d.description}</Text>
            <Text style={{ fontSize: 8, color: "#6b7280", marginTop: 2 }}>{d.locationText}</Text>
            {d.categoryText && <Text style={{ fontSize: 8, color: "#9ca3af" }}>{d.categoryText}</Text>}
          </View>
        </View>
      ))}
    </View>
  );
}

// ── Areas we couldn't assess (BL-010 / SPEC-013 D1) ───────────────────────────
function AssessmentGapsSection({ gaps }: { gaps: AssessmentGap[] }) {
  if (gaps.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{"Areas we couldn't assess"}</Text>
      <Text style={{ fontSize: 9, color: "#6b7280", marginBottom: 4 }}>
        {"Our survey couldn't judge these from the photos. A roofer may want to look at them in person."}
      </Text>
      {gaps.map((g, i) => (
        <View key={i} style={styles.recommendationItem}>
          <Text style={styles.bullet}>•</Text>
          <Text style={{ flex: 1, fontSize: 10, color: "#374151" }}>
            {g.photoText ? `${g.description} (${g.photoText})` : g.description}
          </Text>
        </View>
      ))}
    </View>
  );
}

// ── Score label ────────────────────────────────────────────────────────────────
function scoreLabel(score: number): string {
  if (score <= 3) return "Replace soon";
  if (score <= 6) return "Repair needed";
  if (score <= 9) return "Maintenance recommended";
  return "Excellent condition";
}

// ── PDF Document ───────────────────────────────────────────────────────────────
export function ReportDocument({
  analysis,
  address,
  postcode,
  generatedAt,
  imageBase64s,
  customerNotes,
  roofContext,
  photoRoofParts,
  isDrone,
  isTest,
}: {
  analysis: ReportAnalysis;
  address: string;
  postcode: string;
  generatedAt: string;
  imageBase64s?: string[];
  customerNotes?: string | null;
  roofContext?: RoofContext | null;
  photoRoofParts?: readonly (readonly string[])[];
  /** A drone survey's report says so (BL-088 / SPEC-035 D2). */
  isDrone?: boolean;
  /** A test run's report is marked as one (BL-089 / SPEC-038 D2). */
  isTest?: boolean;
}) {
  const defects = customerDefectSections(analysis.defects, photoRoofParts ?? []);
  const assessmentGaps = customerAssessmentGaps(analysis.review_flags ?? []);
  const roofContextLines = roofContextSummaryLines(roofContext);
  const hasCustomerInfo = !!customerNotes || roofContextLines.length > 0;
  return (
    <Document>
      <Page size="A4" style={styles.page}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.brand}>SkyVault</Text>
          <Text style={styles.title}>Roof Health Report</Text>
          <Text style={styles.subtitle}>
            {address}, {postcode} · Generated {generatedAt}
          </Text>
          {isDrone && <Text style={styles.subtitle}>{DRONE_REPORT_LABEL}</Text>}
        </View>

        {isTest && (
          <View style={styles.urgentBanner}>
            <Text style={styles.urgentText}>{TEST_REPORT_BANNER}</Text>
          </View>
        )}

        {/* Urgent action banner */}
        {analysis.urgent_action_required && (
          <View style={styles.urgentBanner}>
            <Text style={styles.urgentText}>
              ⚠ Urgent action required — please contact a roofer as soon as possible.
            </Text>
          </View>
        )}

        {/* Score */}
        <View style={styles.scoreBox}>
          <View>
            <Text style={styles.scoreLabel}>Condition score</Text>
            <Text style={styles.scoreNumber}>{analysis.condition_score}/10</Text>
            <Text style={styles.scoreLabel}>{scoreLabel(analysis.condition_score)}</Text>
          </View>
          <View>
            {analysis.estimated_remaining_life_years !== null && (
              <>
                <Text style={styles.scoreLabel}>Est. remaining life</Text>
                <Text style={{ fontSize: 24, fontFamily: "Helvetica-Bold", color: "#1d4ed8" }}>
                  {analysis.estimated_remaining_life_years} yrs
                </Text>
              </>
            )}
            <Text style={[styles.scoreLabel, { marginTop: 8 }]}>
              AI confidence: {analysis.confidence}
            </Text>
          </View>
        </View>

        {/* Surveyor notes */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Surveyor notes</Text>
          <Text style={{ fontSize: 10, color: "#374151", lineHeight: 1.5 }}>
            {analysis.surveyor_notes}
          </Text>
        </View>

        {/* What the customer told us — concerns + roof Q&A, both optional */}
        {hasCustomerInfo && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{contextHeadings(isDrone).section}</Text>
            {customerNotes && (
              <View style={{ marginBottom: 8 }}>
                <Text style={{ fontSize: 9, fontFamily: "Helvetica-Bold", color: "#4b5563", marginBottom: 2 }}>
                  {contextHeadings(isDrone).notes}
                </Text>
                <Text style={{ fontSize: 10, color: "#374151", lineHeight: 1.4 }}>{customerNotes}</Text>
              </View>
            )}
            {roofContextLines.map(({ label, value }) => (
              <View key={label} style={{ flexDirection: "row", marginBottom: 3 }}>
                <Text style={{ width: 130, fontSize: 9, fontFamily: "Helvetica-Bold", color: "#4b5563" }}>
                  {label}
                </Text>
                <Text style={{ flex: 1, fontSize: 9, color: "#374151" }}>{value}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Areas not assessed, peripheral concerns, other defects */}
        <AssessmentGapsSection gaps={assessmentGaps} />
        <DefectSection title="Peripheral concerns" defects={defects.peripheral} />
        <DefectSection title="Defects found" defects={defects.other} />

        {/* Recommendations */}
        {analysis.recommendations.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Recommendations</Text>
            {analysis.recommendations.map((r, i) => (
              <View key={i} style={styles.recommendationItem}>
                <Text style={styles.bullet}>•</Text>
                <Text style={{ flex: 1, fontSize: 10, color: "#374151" }}>{r}</Text>
              </View>
            ))}
          </View>
        )}

        {/* The full disclaimer, readable in the report itself (BL-057 / SPEC-025 A1) */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Important</Text>
          <Text style={styles.disclaimerText}>
            {REPORT_DISCLAIMER} {TERMS_REFERENCE}
          </Text>
        </View>

        {/* Footer */}
        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>{PDF_FOOTER_LINE}</Text>
        </View>
      </Page>

      {/* Photo annex — one page per 4 images (2×2 grid) */}
      {imageBase64s && imageBase64s.length > 0 && (
        <Page size="A4" style={styles.page}>
          <View style={styles.header}>
            <Text style={styles.brand}>SkyVault</Text>
            <Text style={styles.title}>Survey Photos</Text>
            <Text style={styles.subtitle}>
              {address}, {postcode} · {imageBase64s.length} image{imageBase64s.length !== 1 ? "s" : ""}
            </Text>
          </View>

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {imageBase64s.map((b64, i) => (
              <View key={i} style={{ width: "48%", marginBottom: 8 }}>
                <Image
                  src={`data:image/jpeg;base64,${b64}`}
                  style={{ width: "100%", height: 180, objectFit: "cover", borderRadius: 4 }}
                />
                <Text style={{ fontSize: 8, color: "#6b7280", marginTop: 3 }}>
                  Photo {i + 1}
                </Text>
              </View>
            ))}
          </View>

          <View style={styles.footer} fixed>
            <Text style={styles.footerText}>{PDF_FOOTER_LINE}</Text>
          </View>
        </Page>
      )}
    </Document>
  );
}

// ── Export ─────────────────────────────────────────────────────────────────────
export async function renderReportPDF(
  analysis: ReportAnalysis,
  address: string,
  postcode: string,
  imageBase64s?: string[],
  customerNotes?: string | null,
  roofContext?: RoofContext | null,
  photoRoofParts?: readonly (readonly string[])[],
  isDrone?: boolean,
  isTest?: boolean
): Promise<Buffer> {
  const generatedAt = new Date().toLocaleDateString("en-GB", {
    day: "numeric", month: "long", year: "numeric",
  });

  const element = React.createElement(ReportDocument, {
    analysis, address, postcode, generatedAt, imageBase64s, customerNotes, roofContext, photoRoofParts, isDrone, isTest,
  }) as unknown as React.ReactElement<import("@react-pdf/renderer").DocumentProps>;

  const buffer = await renderToBuffer(element);
  return Buffer.from(buffer);
}
