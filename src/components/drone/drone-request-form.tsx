"use client";

// The drone survey request form (BL-088 / SPEC-035 A2). No payment: the owner
// gets in touch to arrange the visit and agree a price.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

export const NO_PAYMENT_NOTE =
  "There's nothing to pay now. We'll call or email you to arrange a visit and agree a price before anything is booked.";

type Errors = { form?: string; contactPhone?: string; preferredTimes?: string; customerNote?: string };

/** Turns the request route's answer into what the form shows (SPEC-035 A5). */
export function requestErrors(status: number, body: { error?: unknown; field?: unknown }): Errors {
  const message = typeof body.error === "string" ? body.error : "Something went wrong. Please try again.";
  if (status === 400 && (body.field === "contactPhone" || body.field === "preferredTimes" || body.field === "customerNote")) {
    return { [body.field]: message };
  }
  return { form: message };
}

const FIELD = "w-full border rounded-lg px-3 py-2 text-sm min-h-[44px] focus:outline-none focus:ring-2 focus:ring-blue-500";

export function DroneRequestForm({ propertyId }: { propertyId: string }) {
  const router = useRouter();
  const [contactPhone, setContactPhone] = useState("");
  const [preferredTimes, setPreferredTimes] = useState("");
  const [customerNote, setCustomerNote] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setErrors({});
    try {
      const res = await fetch(`/api/properties/${propertyId}/drone-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contactPhone, preferredTimes, customerNote }),
      });
      const body = (await res.json().catch(() => ({}))) as { surveyId?: string; error?: unknown; field?: unknown };
      if (res.status === 201 && body.surveyId) {
        router.push(`/surveys/${body.surveyId}`);
        return;
      }
      setErrors(requestErrors(res.status, body));
    } catch {
      setErrors({ form: "We couldn't send your request. Check your connection and try again." });
    }
    setSending(false);
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {errors.form && (
        <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {errors.form}
        </p>
      )}
      <div>
        <label htmlFor="contactPhone" className="block text-sm font-medium text-gray-700 mb-1">Phone number</label>
        <input id="contactPhone" type="tel" autoComplete="tel" required value={contactPhone}
          onChange={(e) => setContactPhone(e.target.value)} className={FIELD} />
        {errors.contactPhone && <p role="alert" className="text-xs text-red-600 mt-1">{errors.contactPhone}</p>}
      </div>
      <div>
        <label htmlFor="preferredTimes" className="block text-sm font-medium text-gray-700 mb-1">
          Best days or times for a visit <span className="text-gray-400">(optional)</span>
        </label>
        <input id="preferredTimes" type="text" maxLength={300} value={preferredTimes}
          onChange={(e) => setPreferredTimes(e.target.value)} className={FIELD} />
        {errors.preferredTimes && <p role="alert" className="text-xs text-red-600 mt-1">{errors.preferredTimes}</p>}
      </div>
      <div>
        <label htmlFor="customerNote" className="block text-sm font-medium text-gray-700 mb-1">
          Anything we should know? <span className="text-gray-400">(optional)</span>
        </label>
        <textarea id="customerNote" rows={3} maxLength={500} value={customerNote}
          onChange={(e) => setCustomerNote(e.target.value)} className={FIELD} />
        {errors.customerNote && <p role="alert" className="text-xs text-red-600 mt-1">{errors.customerNote}</p>}
      </div>
      <p className="text-sm text-gray-600">{NO_PAYMENT_NOTE}</p>
      <button type="submit" disabled={sending}
        className={cn("w-full min-h-[44px] bg-blue-700 text-white rounded-lg font-medium hover:bg-blue-800", sending && "opacity-50")}>
        {sending ? "Sending…" : "Request a drone survey"}
      </button>
    </form>
  );
}
