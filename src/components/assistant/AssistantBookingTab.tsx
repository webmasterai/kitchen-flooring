"use client";

import { useEffect, useState } from "react";
import { siteConfig } from "@/lib/content";
import type { AppointmentServiceType } from "@/lib/assistant/db/types";

interface AssistantBookingTabProps {
  conversationId?: string;
  onBackToChat: () => void;
}

export function AssistantBookingTab({
  conversationId,
  onBackToChat,
}: AssistantBookingTabProps) {
  const [serviceType, setServiceType] = useState<AppointmentServiceType>("showroom_visit");

  // Default to tomorrow's date formatted as YYYY-MM-DD
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const defaultDateStr = tomorrow.toISOString().slice(0, 10);

  const [date, setDate] = useState(defaultDateStr);
  const [availableSlots, setAvailableSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState("");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [confirmationCode, setConfirmationCode] = useState<string | null>(null);

  // Fetch available slots when date or serviceType changes
  useEffect(() => {
    let ignore = false;

    fetch(`/api/assistant/availability?date=${date}&serviceType=${serviceType}`)
      .then((res) => res.json())
      .then((data) => {
        if (!ignore && data.ok) {
          setAvailableSlots(data.availableSlots || []);
          if (data.availableSlots && data.availableSlots.length > 0) {
            setSelectedSlot(data.availableSlots[0]);
          }
          setLoadingSlots(false);
        }
      })
      .catch(() => {
        if (!ignore) {
          setErrorMsg("Could not load available slots. Please try another date.");
          setLoadingSlots(false);
        }
      });

    return () => {
      ignore = true;
    };
  }, [date, serviceType]);

  async function handleBookAppointment(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg("");

    if (!name.trim() || !email.trim() || !phone.trim() || !selectedSlot) {
      setErrorMsg("Please complete all required fields and select a time slot.");
      return;
    }

    if (serviceType === "in_home_measurement") {
      if (!address.trim()) {
        setErrorMsg("Please provide your home address for the measurement team.");
        return;
      }
      const addr = address.toLowerCase();
      const hasOtherState = /\b(fl|florida|ca|california|tx|texas|nj|new jersey|ma|massachusetts|ny|new york|nc|sc|ohio|il|illinois)\b/i.test(addr);
      const isCt = /\b(ct|connecticut|newington|hartford|wethersfield|new britain|rocky hill|berlin|farmington|glastonbury|avon|simsbury|southington|06\d{3})\b/i.test(addr);
      if (hasOtherState && !isCt) {
        setErrorMsg(
          "Our in-home measurement team serves Central Connecticut & Greater Hartford. For locations outside CT, please call (860) 757-3330 or choose Showroom Consultation.",
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/assistant/appointments/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          serviceType,
          appointmentDate: date,
          slotTime: selectedSlot,
          customerName: name.trim(),
          customerEmail: email.trim(),
          customerPhone: phone.trim(),
          customerAddress: address.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || "Unable to reserve this slot. Please try another time.");
        // Refresh slots if slot was already taken
        if (data.code === "SLOT_ALREADY_BOOKED") {
          fetch(`/api/assistant/availability?date=${date}&serviceType=${serviceType}`)
            .then((r) => r.json())
            .then((d) => {
              if (d.ok) setAvailableSlots(d.availableSlots || []);
            });
        }
        return;
      }

      setConfirmationCode(data.confirmationCode || "CONFIRMED");
    } catch {
      setErrorMsg("Network error. Please call our Newington showroom at (860) 757-3330.");
    } finally {
      setSubmitting(false);
    }
  }

  if (confirmationCode) {
    return (
      <div className="p-6 text-center space-y-4">
        <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-[#028051]/10 text-[#028051]">
          <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h3 className="text-xl font-bold text-gray-900 font-serif">
          {serviceType === "showroom_visit" ? "Appointment Confirmed!" : "Request Received — Pending Staff Confirmation"}
        </h3>
        <p className="text-sm text-gray-600 max-w-sm mx-auto">
          {serviceType === "showroom_visit" ? (
            <>
              Thank you, <strong>{name}</strong>. Your <strong>Showroom Consultation</strong> has been scheduled and reserved in our calendar.
            </>
          ) : (
            <>
              Thank you, <strong>{name}</strong>. Your in-home measurement request has been received. Because in-home coverage depends on travel distance and technician scheduling, our team will review your location and contact you to confirm eligibility and arrival time.
            </>
          )}
        </p>

        <div className="bg-emerald-50/70 border border-emerald-200/60 rounded-xl p-4 max-w-xs mx-auto text-left text-xs space-y-1.5">
          <div><span className="font-semibold text-gray-700">Confirmation Code:</span> <span className="font-mono text-[#028051] font-bold">{confirmationCode}</span></div>
          <div><span className="font-semibold text-gray-700">Status:</span> <span className="font-semibold text-gray-800">{serviceType === "showroom_visit" ? "Confirmed" : "Pending Staff Confirmation"}</span></div>
          <div><span className="font-semibold text-gray-700">Date & Time:</span> {date} at {selectedSlot} (ET)</div>
          <div><span className="font-semibold text-gray-700">Location:</span> {serviceType === "showroom_visit" ? siteConfig.contact.fullAddress : address}</div>
        </div>

        <p className="text-xs text-gray-500">
          A confirmation email and reminder have been scheduled. Need to reschedule? Call us at (860) 757-3330.
        </p>

        <button
          type="button"
          onClick={onBackToChat}
          className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#028051] hover:underline"
        >
          ← Return to Assistant Chat
        </button>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-5 overflow-y-auto max-h-[70vh]">
      <div className="flex items-center justify-between border-b border-gray-100 pb-3 mb-4">
        <div>
          <h3 className="text-base font-bold text-gray-900 font-serif">Book an Appointment</h3>
          <p className="text-xs text-gray-500">Scheduled in Newington Local Time (ET)</p>
        </div>
        <button
          type="button"
          onClick={onBackToChat}
          className="text-xs text-[#028051] hover:underline font-medium"
        >
          ← Back to Chat
        </button>
      </div>

      {errorMsg && (
        <div className="mb-4 rounded-lg bg-red-50 p-3 text-xs text-red-700 border border-red-200">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleBookAppointment} className="space-y-4">
        {/* Service Type Selection */}
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1.5">Service Type</label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setServiceType("showroom_visit")}
              className={`p-2.5 rounded-lg border text-left text-xs transition-all ${
                serviceType === "showroom_visit"
                  ? "border-[#028051] bg-[#028051]/5 text-[#028051] font-semibold ring-1 ring-[#028051]"
                  : "border-gray-200 hover:border-gray-300 text-gray-700"
              }`}
            >
              <div className="font-medium">Showroom Visit</div>
              <div className="text-[11px] text-gray-500 font-normal">Newington Showroom</div>
            </button>

            <button
              type="button"
              onClick={() => setServiceType("in_home_measurement")}
              className={`p-2.5 rounded-lg border text-left text-xs transition-all ${
                serviceType === "in_home_measurement"
                  ? "border-[#028051] bg-[#028051]/5 text-[#028051] font-semibold ring-1 ring-[#028051]"
                  : "border-gray-200 hover:border-gray-300 text-gray-700"
              }`}
            >
              <div className="font-medium">In-Home Measure</div>
              <div className="text-[11px] text-gray-500 font-normal">At your residence</div>
            </button>
          </div>
        </div>

        {/* Date & Slot Selection */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Select Date</label>
            <input
              type="date"
              min={defaultDateStr}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Select Time Slot (ET)
            </label>
            {loadingSlots ? (
              <div className="text-xs text-gray-400 py-2">Checking open slots...</div>
            ) : availableSlots.length === 0 ? (
              <div className="text-xs text-amber-600 py-2 font-medium">No slots on this date</div>
            ) : (
              <select
                value={selectedSlot}
                onChange={(e) => setSelectedSlot(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051]"
              >
                {availableSlots.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Customer Details */}
        <div className="space-y-2.5 pt-1">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-0.5">Your Name *</label>
            <input
              type="text"
              required
              placeholder="e.g. Eleanor Vance"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-0.5">Email *</label>
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-0.5">Phone Number *</label>
              <input
                type="tel"
                required
                placeholder="(860) 000-0000"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051]"
              />
            </div>
          </div>

          {serviceType === "in_home_measurement" && (
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-0.5">
                Home Address for Measurement *
              </label>
              <input
                type="text"
                required
                placeholder="Street address, City, CT, Zip"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051]"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-0.5">Project Notes (Optional)</label>
            <input
              type="text"
              placeholder="e.g. Kitchen island countertops and luxury vinyl flooring"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051]"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || availableSlots.length === 0}
          className="w-full mt-2 rounded-lg bg-[#028051] px-4 py-2.5 text-xs font-semibold text-white shadow hover:bg-[#016641] disabled:opacity-50 transition-colors"
        >
          {submitting ? "Reserving Slot..." : "Confirm & Book Appointment"}
        </button>
      </form>
    </div>
  );
}
