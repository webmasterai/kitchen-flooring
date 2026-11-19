"use client";

import { useEffect, useState } from "react";
import { siteConfig } from "@/lib/content";
import type { AppointmentRecord, AvailabilityRecord } from "@/lib/assistant/db/types";

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function AdminAppointmentsPage() {
  const [activeTab, setActiveTab] = useState<"appointments" | "availability">("appointments");
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [schedule, setSchedule] = useState<AvailabilityRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Filter
  const [statusFilter, setStatusFilter] = useState("All");

  // Reschedule Modal
  const [rescheduleModalOpen, setRescheduleModalOpen] = useState(false);
  const [selectedApt, setSelectedApt] = useState<AppointmentRecord | null>(null);
  const [newDate, setNewDate] = useState("");
  const [newSlot, setNewSlot] = useState("10:00 AM");
  const [rescheduling, setRescheduling] = useState(false);

  useEffect(() => {
    let ignore = false;

    if (activeTab === "appointments") {
      const q = statusFilter !== "All" ? `?status=${statusFilter}` : "";
      fetch(`/api/admin/assistant/appointments${q}`)
        .then((r) => r.json())
        .then((d) => {
          if (!ignore && d.ok) {
            setAppointments(d.appointments || []);
            setLoading(false);
          }
        })
        .catch(() => {
          if (!ignore) setLoading(false);
        });
    } else {
      fetch("/api/admin/assistant/availability")
        .then((r) => r.json())
        .then((d) => {
          if (!ignore && d.ok) {
            setSchedule(d.schedule || []);
            setLoading(false);
          }
        })
        .catch(() => {
          if (!ignore) setLoading(false);
        });
    }

    return () => {
      ignore = true;
    };
  }, [activeTab, statusFilter]);

  async function handleCancel(id: string) {
    if (!confirm("Are you sure you want to cancel this appointment? The slot will be released immediately.")) return;
    try {
      const res = await fetch("/api/admin/assistant/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "cancel" }),
      });
      const data = await res.json();
      if (data.ok) {
        setAppointments((prev) =>
          prev.map((a) => (a.id === id ? { ...a, status: "cancelled" } : a)),
        );
      }
    } catch {
      alert("Error cancelling appointment.");
    }
  }

  async function handleRescheduleSubmit() {
    if (!selectedApt || !newDate || !newSlot) return;
    setRescheduling(true);
    try {
      const res = await fetch("/api/admin/assistant/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedApt.id,
          action: "reschedule",
          newDate,
          newSlotTime: newSlot,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setAppointments((prev) =>
          prev.map((a) => (a.id === selectedApt.id ? data.appointment : a)),
        );
        setRescheduleModalOpen(false);
        alert("Appointment rescheduled successfully!");
      } else {
        alert(data.error || "Failed to reschedule.");
      }
    } finally {
      setRescheduling(false);
    }
  }

  async function handleToggleDayActive(slot: AvailabilityRecord) {
    try {
      const res = await fetch("/api/admin/assistant/availability", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: slot.id,
          isActive: !slot.isActive,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setSchedule((prev) =>
          prev.map((s) => (s.id === slot.id ? { ...s, isActive: !s.isActive } : s)),
        );
      }
    } catch {
      alert("Error updating availability.");
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 font-serif">Appointments & Showroom Schedule</h1>
          <p className="text-sm text-gray-500">
            Manage showroom consultations, in-home measurement appointments, and staff weekly availability.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="/api/admin/assistant/export?type=appointments"
            className="rounded-lg bg-[#015335] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#013f28] shadow-xs"
          >
            Export Appointments (CSV)
          </a>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-gray-200">
        <button
          type="button"
          onClick={() => setActiveTab("appointments")}
          className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "appointments"
              ? "border-[#015335] text-[#015335]"
              : "border-transparent text-gray-600 hover:text-gray-900"
          }`}
        >
          Booked Appointments ({appointments.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("availability")}
          className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "availability"
              ? "border-[#015335] text-[#015335]"
              : "border-transparent text-gray-600 hover:text-gray-900"
          }`}
        >
          Staff Weekly Availability (Newington ET)
        </button>
      </div>

      {/* TAB 1: APPOINTMENTS */}
      {activeTab === "appointments" && (
        <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-gray-500">
              All slots in <strong>Newington Local Time (ET)</strong>
            </span>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-gray-500">Status:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded border border-gray-300 p-1 text-xs"
              >
                <option value="All">All</option>
                <option value="confirmed">Confirmed</option>
                <option value="rescheduled">Rescheduled</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          {loading ? (
            <p className="text-xs text-gray-500 py-6 text-center">Loading appointments...</p>
          ) : appointments.length === 0 ? (
            <p className="text-xs text-gray-500 py-6 text-center">No appointments booked yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-xs">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold text-gray-700">Service</th>
                    <th className="px-3 py-2 text-left font-semibold text-gray-700">Date & Time (ET)</th>
                    <th className="px-3 py-2 text-left font-semibold text-gray-700">Customer</th>
                    <th className="px-3 py-2 text-left font-semibold text-gray-700">Contact</th>
                    <th className="px-3 py-2 text-left font-semibold text-gray-700">Address / Location</th>
                    <th className="px-3 py-2 text-left font-semibold text-gray-700">Status</th>
                    <th className="px-3 py-2 text-right font-semibold text-gray-700">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {appointments.map((a) => (
                    <tr key={a.id} className="hover:bg-gray-50">
                      <td className="px-3 py-2.5 font-medium text-gray-900 capitalize">
                        {a.serviceType === "showroom_visit" ? "Showroom Visit" : "In-Home Measurement"}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-[#015335]">
                        {a.appointmentDate} at {a.slotTime}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-gray-900">{a.customerName}</td>
                      <td className="px-3 py-2.5 text-gray-600">
                        <div>{a.customerPhone}</div>
                        <div className="text-[11px] text-gray-400">{a.customerEmail}</div>
                      </td>
                      <td className="px-3 py-2.5 text-gray-600 max-w-[180px] truncate">
                        {a.serviceType === "showroom_visit" ? siteConfig.contact.fullAddress : a.customerAddress || "N/A"}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            a.status === "confirmed"
                              ? "bg-emerald-100 text-[#015335]"
                              : a.status === "pending_confirmation"
                                ? "bg-amber-100 text-amber-800"
                                : a.status === "rescheduled"
                                  ? "bg-blue-100 text-blue-800"
                                  : "bg-red-100 text-red-800"
                          }`}
                        >
                          {a.status === "pending_confirmation" ? "Pending Staff" : a.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right space-x-2">
                        {a.status !== "cancelled" && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedApt(a);
                                setNewDate(a.appointmentDate);
                                setNewSlot(a.slotTime);
                                setRescheduleModalOpen(true);
                              }}
                              className="text-[#015335] font-semibold hover:underline"
                            >
                              Reschedule
                            </button>
                            <span>•</span>
                            <button
                              type="button"
                              onClick={() => handleCancel(a.id)}
                              className="text-red-600 font-semibold hover:underline"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: AVAILABILITY SCHEDULE */}
      {activeTab === "availability" && (
        <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-4">
          <div>
            <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wider">Weekly Availability Schedule</h2>
            <p className="text-xs text-gray-500">
              Configure open days and hours for showroom visits and measurement appointments (America/New_York timezone).
            </p>
          </div>

          <div className="space-y-3">
            {schedule.map((slot) => (
              <div
                key={slot.id}
                className="flex flex-wrap items-center justify-between p-3.5 rounded-lg border border-gray-200 bg-gray-50/50 text-xs"
              >
                <div className="w-32 font-bold text-gray-900">{DAY_NAMES[slot.dayOfWeek]}</div>
                <div className="flex items-center gap-2">
                  <span className="text-gray-600">Hours:</span>
                  <span className="font-mono bg-white px-2 py-1 rounded border">
                    {slot.startTime} – {slot.endTime}
                  </span>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => handleToggleDayActive(slot)}
                    className={`px-3 py-1 rounded font-semibold transition-colors ${
                      slot.isActive
                        ? "bg-emerald-100 text-[#015335] hover:bg-emerald-200"
                        : "bg-gray-200 text-gray-600 hover:bg-gray-300"
                    }`}
                  >
                    {slot.isActive ? "Open / Bookable" : "Closed / Blocked"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODAL: RESCHEDULE */}
      {rescheduleModalOpen && selectedApt && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl p-5 max-w-sm w-full space-y-4 text-xs">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-base font-bold text-gray-900 font-serif">Reschedule Appointment</h3>
              <button
                type="button"
                onClick={() => setRescheduleModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 font-bold"
              >
                ×
              </button>
            </div>

            <div>
              <span className="font-semibold text-gray-700">Customer:</span> {selectedApt.customerName}
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">New Date</label>
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full rounded border border-gray-300 p-2 focus:border-[#015335] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">New Slot Time (ET)</label>
              <select
                value={newSlot}
                onChange={(e) => setNewSlot(e.target.value)}
                className="w-full rounded border border-gray-300 bg-white p-2 focus:border-[#015335] focus:outline-none"
              >
                <option value="09:00 AM">09:00 AM</option>
                <option value="10:00 AM">10:00 AM</option>
                <option value="11:00 AM">11:00 AM</option>
                <option value="01:00 PM">01:00 PM</option>
                <option value="02:00 PM">02:00 PM</option>
                <option value="03:00 PM">03:00 PM</option>
                <option value="04:00 PM">04:00 PM</option>
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => setRescheduleModalOpen(false)}
                className="rounded border border-gray-300 px-3 py-1.5 text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleRescheduleSubmit}
                disabled={rescheduling}
                className="rounded bg-[#015335] px-4 py-1.5 font-semibold text-white hover:bg-[#013f28]"
              >
                {rescheduling ? "Saving..." : "Confirm Reschedule"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
