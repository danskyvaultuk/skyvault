// The admin's email alerts (BL-084 / SPEC-032 C1–C3): a new user, and a report
// waiting for approval. Each is on unless its setting is "off", goes to the
// admin address used for roofer requests, and never breaks what triggered it: a
// failure is caught and reported with an id only, no name or address.
import { notifyAdminNewUser, notifyAdminReportWaiting, notifyAdminDroneRequest } from "@/lib/resend";
import type { DroneRequestAlert } from "@/lib/droneRequest";
import { adminEmailAddress } from "@/lib/rooferRequest";
import { reportError } from "@/lib/monitoring";

type AlertEnv = {
  SKYVAULT_ADMIN_EMAIL?: string;
  SKYVAULT_ALERT_NEW_USER?: string;
  SKYVAULT_ALERT_REPORT_WAITING?: string;
  SKYVAULT_ALERT_DRONE_REQUEST?: string;
};

function settings(): AlertEnv {
  return {
    SKYVAULT_ADMIN_EMAIL: process.env.SKYVAULT_ADMIN_EMAIL,
    SKYVAULT_ALERT_NEW_USER: process.env.SKYVAULT_ALERT_NEW_USER,
    SKYVAULT_ALERT_REPORT_WAITING: process.env.SKYVAULT_ALERT_REPORT_WAITING,
    SKYVAULT_ALERT_DRONE_REQUEST: process.env.SKYVAULT_ALERT_DRONE_REQUEST,
  };
}

export function alertEnabled(setting: string | undefined): boolean {
  return setting?.trim().toLowerCase() !== "off";
}

export type NewUser = { id?: string; name?: string | null; email?: string | null; role?: string };

export async function alertNewUser(user: NewUser, env: AlertEnv = settings()): Promise<void> {
  if (!alertEnabled(env.SKYVAULT_ALERT_NEW_USER)) return;
  try {
    await notifyAdminNewUser({
      to: adminEmailAddress(env.SKYVAULT_ADMIN_EMAIL),
      name: user.name ?? null,
      email: user.email ?? "(no email)",
      role: user.role ?? "customer",
    });
  } catch (error) {
    reportError(error, { what: "admin-alert-failed", alert: "new-user", userId: user.id });
  }
}

export type WaitingReport = {
  reportId: string;
  address: string;
  postcode: string;
  customer: string;
  conditionScore: number;
  urgent: boolean;
};

export async function alertReportWaiting(report: WaitingReport, env: AlertEnv = settings()): Promise<void> {
  if (!alertEnabled(env.SKYVAULT_ALERT_REPORT_WAITING)) return;
  try {
    await notifyAdminReportWaiting({ to: adminEmailAddress(env.SKYVAULT_ADMIN_EMAIL), ...report });
  } catch (error) {
    reportError(error, { what: "admin-alert-failed", alert: "report-waiting", reportId: report.reportId });
  }
}

// A customer asked for a drone survey (BL-088 / SPEC-035 C1).
export async function alertDroneRequest(request: DroneRequestAlert, env: AlertEnv = settings()): Promise<void> {
  if (!alertEnabled(env.SKYVAULT_ALERT_DRONE_REQUEST)) return;
  try {
    const { area, ...details } = request;
    await notifyAdminDroneRequest({
      to: adminEmailAddress(env.SKYVAULT_ADMIN_EMAIL),
      ...details,
      area: area.kind === "in-area" ? `in area: ${area.district}` : null,
    });
  } catch (error) {
    reportError(error, { what: "admin-alert-failed", alert: "drone-request", surveyId: request.surveyId });
  }
}
