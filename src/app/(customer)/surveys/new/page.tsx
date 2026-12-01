"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { journeys } from "@/lib/journeys";
import { DroneStartLink } from "@/components/drone/drone-offer-card";

interface Property {
  id: string;
  address: string;
  postcode: string;
}

export default function NewSurveyPage() {
  const router = useRouter();
  const [properties, setProperties] = useState<Property[]>([]);
  const [propertyId, setPropertyId] = useState("");
  const [type, setType] = useState<"self_upload" | "drone_capture">("self_upload");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    fetch("/api/properties")
      .then((r) => r.json())
      .then((data) => {
        setProperties(data);
        if (data.length > 0) setPropertyId(data[0].id);
      })
      .finally(() => setReady(true));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!propertyId) return setError("Please select a property first.");
    setLoading(true);
    setError("");

    const res = await fetch("/api/surveys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ propertyId, type: journeys.droneEnabled ? type : "self_upload", notes }),
    });

    if (!res.ok) {
      // The daily survey limit (BL-066) explains itself; anything else stays generic.
      const body = await res.json().catch(() => ({}));
      setError(
        res.status === 429 && typeof body.error === "string" ? body.error : "Failed to create survey. Please try again."
      );
      setLoading(false);
      return;
    }

    const survey = await res.json();
    router.push(`/surveys/${survey.id}`);
  }

  if (!ready) return null;

  return (
    <div className="p-4 md:p-8 max-w-xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">New roof survey</h1>
      <p className="text-gray-500 mb-8">
        {journeys.droneEnabled
          ? "Choose the property and how you want the survey done."
          : "Choose the property, then upload your own roof photos."}
      </p>

      {properties.length === 0 ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center">
          <p className="text-amber-800 font-medium">No properties yet</p>
          <p className="text-amber-700 text-sm mt-1 mb-4">
            You need to add a property before creating a survey.
          </p>
          <a
            href="/properties/new"
            className="inline-block bg-blue-700 text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-blue-800"
          >
            Add property
          </a>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {error && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-gray-700">Property</label>
              <a href="/properties/new" className="text-xs text-blue-600 hover:underline">+ Add new property</a>
            </div>
            <select
              value={propertyId}
              onChange={(e) => setPropertyId(e.target.value)}
              className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.address}, {p.postcode}
                </option>
              ))}
            </select>
            {/* A customer who cannot photograph their roof can ask for a drone survey (BL-088 / SPEC-035 A1). */}
            {propertyId && <DroneStartLink propertyId={propertyId} />}
          </div>

          {/* Launch scope (BL-058): the type choice exists only while drone capture is on. */}
          {journeys.droneEnabled && (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Survey type</label>
            <div className="grid grid-cols-2 gap-3">
              {(["self_upload", "drone_capture"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setType(t)}
                  className={`border rounded-xl p-4 text-left transition ${
                    type === t ? "border-blue-600 bg-blue-50" : "border-gray-200 hover:border-gray-300"
                  }`}
                >
                  <p className="font-medium text-gray-900">
                    {t === "self_upload" ? "Self upload" : "Drone capture"}
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    {t === "self_upload"
                      ? "Upload your own photos from a phone or drone"
                      : "We send a local operator to capture the images"}
                  </p>
                </button>
              ))}
            </div>
          </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Notes <span className="text-gray-400 font-normal">(optional)</span>
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="Any access instructions or areas of concern..."
              className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-700 text-white rounded-lg py-2.5 text-sm font-medium hover:bg-blue-800 disabled:opacity-50"
          >
            {loading ? "Creating…" : "Create survey →"}
          </button>
        </form>
      )}
    </div>
  );
}
