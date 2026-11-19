"use client";

import { useEffect, useRef, useState } from "react";
import type {
  AppointmentRecord,
  AssistantAnalytics,
  AssistantBudgetStatus,
  CallbackRequestRecord,
  ConversationRecord,
  MessageRecord,
  ReviewedFaqRecord,
  UsageRecord,
} from "@/lib/assistant/db/types";

export default function AdminAssistantPage() {
  const [activeTab, setActiveTab] = useState<
    "conversations" | "appointments" | "callbacks" | "knowledge" | "analytics" | "settings"
  >("conversations");

  // Tab 1: Conversations
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [selectedConv, setSelectedConv] = useState<ConversationRecord | null>(null);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [linkedEnquiryId, setLinkedEnquiryId] = useState<string | null>(null);
  const [linkedAppointments, setLinkedAppointments] = useState<AppointmentRecord[]>([]);
  const [staffReplyText, setStaffReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [loadingConv, setLoadingConv] = useState(false);
  const [showAdminScrollPill, setShowAdminScrollPill] = useState(false);

  const adminScrollRef = useRef<HTMLDivElement | null>(null);
  const adminNearBottomRef = useRef(true);
  const lastConvMsgTimeRef = useRef<number>(0);
  const selectedConvRef = useRef<ConversationRecord | null>(selectedConv);

  useEffect(() => {
    selectedConvRef.current = selectedConv;
  }, [selectedConv]);

  // Tab 2: Appointments
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [aptStatusFilter, setAptStatusFilter] = useState("All");
  const [loadingAppointments, setLoadingAppointments] = useState(false);
  const [rescheduleModalOpen, setRescheduleModalOpen] = useState(false);
  const [selectedApt, setSelectedApt] = useState<AppointmentRecord | null>(null);
  const [newDate, setNewDate] = useState("");
  const [newSlot, setNewSlot] = useState("10:00 AM");
  const [rescheduling, setRescheduling] = useState(false);

  // Tab 3: Callbacks
  const [callbacks, setCallbacks] = useState<CallbackRequestRecord[]>([]);
  const [selectedCallback, setSelectedCallback] = useState<CallbackRequestRecord | null>(null);
  const [cbNotes, setCbNotes] = useState("");
  const [cbStatus, setCbStatus] = useState("requested");
  const [cbAssigned, setCbAssigned] = useState("");
  const [updatingCb, setUpdatingCb] = useState(false);

  // Tab 4: Knowledge & Indexing
  const [knowledgeStats, setKnowledgeStats] = useState<{
    totalChunks: number;
    lastRevision: string;
    sourceCounts: Record<string, number>;
    lastSyncTime?: string;
  } | null>(null);
  const [moduleStatuses, setModuleStatuses] = useState<Array<{
    modulePath: string;
    status: string;
    chunkCount: number;
    errorMessage?: string;
    lastAttemptAt: string;
    lastSyncedAt?: string;
  }>>([]);
  const [retryingModule, setRetryingModule] = useState<string | null>(null);
  const [reindexing, setReindexing] = useState(false);
  const [reindexMsg, setReindexMsg] = useState("");
  const [previewQuery, setPreviewQuery] = useState("");
  const [previewResults, setPreviewResults] = useState<Array<{ title: string; urlPath: string; text: string; tokenCount?: number }> | null>(null);
  const [testingPreview, setTestingPreview] = useState(false);
  const [reviewedFaqs, setReviewedFaqs] = useState<ReviewedFaqRecord[]>([]);
  const [faqModalOpen, setFaqModalOpen] = useState(false);
  const [faqQuestion, setFaqQuestion] = useState("");
  const [faqAnswer, setFaqAnswer] = useState("");
  const [faqCategory, setFaqCategory] = useState("flooring");
  const [savingFaq, setSavingFaq] = useState(false);

  // Tab 5: Analytics & Budget Tracking
  const [analytics, setAnalytics] = useState<AssistantAnalytics | null>(null);
  const [conversionDoc, setConversionDoc] = useState("");
  const [budgetStatus, setBudgetStatus] = useState<AssistantBudgetStatus | null>(null);
  const [recentUsage, setRecentUsage] = useState<UsageRecord[]>([]);

  // Tab 6: Settings & Readiness
  const [settingsData, setSettingsData] = useState<{
    settings?: Record<string, unknown>;
    readiness?: Record<string, unknown>;
    budgetStatus?: AssistantBudgetStatus;
  } | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [budgetInput, setBudgetInput] = useState<string>("");
  const [savingBudget, setSavingBudget] = useState(false);
  const [budgetMessage, setBudgetMessage] = useState("");

  // Load initial data for active tab
  useEffect(() => {
    if (activeTab === "conversations") {
      fetch("/api/admin/assistant/conversations")
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) setConversations(d.conversations || []);
        });
    } else if (activeTab === "appointments") {
      const q = aptStatusFilter !== "All" ? `?status=${aptStatusFilter}` : "";
      fetch(`/api/admin/assistant/appointments${q}`)
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) setAppointments(d.appointments || []);
        });
    } else if (activeTab === "callbacks") {
      fetch("/api/admin/assistant/callbacks")
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) setCallbacks(d.callbacks || []);
        });
    } else if (activeTab === "knowledge") {
      fetch("/api/admin/assistant/knowledge")
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) {
            setKnowledgeStats(d.stats);
            if (d.moduleStatuses) setModuleStatuses(d.moduleStatuses);
          }
        });
      fetch("/api/admin/assistant/review-faq")
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) setReviewedFaqs(d.faqs || []);
        });
    } else if (activeTab === "analytics") {
      fetch("/api/admin/assistant/analytics")
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) {
            setAnalytics(d.analytics);
            setConversionDoc(d.documentation?.conversionDefinition || "");
            if (d.budgetStatus) {
              setBudgetStatus(d.budgetStatus);
              setBudgetInput(String(d.budgetStatus.monthlyBudgetUsd));
            }
            if (d.recentUsage) setRecentUsage(d.recentUsage);
          }
        });
    } else if (activeTab === "settings") {
      fetch("/api/admin/assistant/settings")
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) {
            setSettingsData(d);
            if (d.budgetStatus) {
              setBudgetStatus(d.budgetStatus);
              setBudgetInput(String(d.budgetStatus.monthlyBudgetUsd));
            }
          }
        });
    }
  }, [activeTab, aptStatusFilter]);

  function loadAppointments() {
    setLoadingAppointments(true);
    const q = aptStatusFilter !== "All" ? `?status=${aptStatusFilter}` : "";
    fetch(`/api/admin/assistant/appointments${q}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) setAppointments(d.appointments || []);
      })
      .finally(() => setLoadingAppointments(false));
  }

  function handleAdminScroll() {
    const el = adminScrollRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distanceToBottom < 90;
    adminNearBottomRef.current = near;
    if (near) {
      setShowAdminScrollPill(false);
    }
  }

  function scrollAdminToBottom() {
    if (adminScrollRef.current) {
      adminScrollRef.current.scrollTop = adminScrollRef.current.scrollHeight;
    }
    setShowAdminScrollPill(false);
    adminNearBottomRef.current = true;
  }

  // Polling for conversation list & active transcript (< 3s latency)
  useEffect(() => {
    if (activeTab !== "conversations") return;

    let active = true;
    const interval = setInterval(async () => {
      // 1. Poll list
      try {
        const res = await fetch("/api/admin/assistant/conversations");
        if (!active || !res.ok) return;
        const d = await res.json();
        if (d.ok && Array.isArray(d.conversations)) {
          setConversations(d.conversations);
        }
      } catch {
        // Silent poll error
      }

      // 2. Poll selected conversation transcript if open
      const currentConv = selectedConvRef.current;
      if (currentConv && active) {
        try {
          const afterParam = lastConvMsgTimeRef.current ? `&after=${lastConvMsgTimeRef.current}` : "";
          const res = await fetch(`/api/admin/assistant/conversations?id=${currentConv.id}${afterParam}`);
          if (!active || !res.ok) return;
          const d = await res.json();
          if (d.ok) {
            if (d.conversation) {
              setSelectedConv(d.conversation);
            }
            if (Array.isArray(d.messages) && d.messages.length > 0) {
              setMessages((prev) => {
                const existingIds = new Set(prev.map((m) => m.id));
                const fresh = d.messages.filter((m: MessageRecord) => !existingIds.has(m.id));
                if (fresh.length === 0) return prev;
                const updated = [...prev, ...fresh].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
                const newest = Math.max(...updated.map((m) => new Date(m.createdAt).getTime()));
                if (newest > lastConvMsgTimeRef.current) {
                  lastConvMsgTimeRef.current = newest;
                }
                return updated;
              });

              if (adminNearBottomRef.current) {
                setTimeout(scrollAdminToBottom, 50);
              } else {
                setShowAdminScrollPill(true);
              }
            }
          }
        } catch {
          // Silent poll error
        }
      }
    }, 1800);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [activeTab]);

  // Open conversation details & transcript
  async function openConversation(conv: ConversationRecord) {
    setSelectedConv(conv);
    setLoadingConv(true);
    lastConvMsgTimeRef.current = 0;
    try {
      const res = await fetch(`/api/admin/assistant/conversations?id=${conv.id}`);
      const data = await res.json();
      if (data.ok) {
        setMessages(data.messages || []);
        if (data.messages && data.messages.length > 0) {
          lastConvMsgTimeRef.current = Math.max(...data.messages.map((m: MessageRecord) => new Date(m.createdAt).getTime()));
        }
        setLinkedEnquiryId(data.linkedEnquiryId || null);
        setLinkedAppointments(data.linkedAppointments || []);
        if (data.conversation) setSelectedConv(data.conversation);
        setTimeout(scrollAdminToBottom, 50);
      }
    } finally {
      setLoadingConv(false);
    }
  }

  // Staff send reply / takeover
  async function handleSendStaffReply() {
    if (!selectedConv || !staffReplyText.trim()) return;
    setSendingReply(true);
    try {
      const res = await fetch("/api/admin/assistant/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: selectedConv.id,
          content: staffReplyText.trim(),
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setStaffReplyText("");
        openConversation(selectedConv);
        fetch("/api/admin/assistant/conversations")
          .then((r) => r.json())
          .then((d) => {
            if (d.ok) setConversations(d.conversations || []);
          });
      }
    } finally {
      setSendingReply(false);
    }
  }

  // Staff toggle takeover
  async function handleToggleTakeover(action: "start" | "end") {
    if (!selectedConv) return;
    try {
      await fetch("/api/admin/assistant/takeover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: selectedConv.id,
          action,
        }),
      });
      openConversation(selectedConv);
    } catch {
      alert("Error updating takeover state.");
    }
  }

  async function handleAcknowledgeAlert(conversationId: string) {
    try {
      const res = await fetch("/api/admin/assistant/takeover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, action: "acknowledge" }),
      });
      const data = await res.json();
      if (data.ok) {
        if (selectedConv) {
          setSelectedConv((prev) => prev ? {
            ...prev,
            metadata: { ...prev.metadata, acknowledged: true },
          } : null);
        }
        fetch("/api/admin/assistant/conversations")
          .then((r) => r.json())
          .then((d) => {
            if (d.ok) setConversations(d.conversations || []);
          });
      }
    } catch {
      alert("Error acknowledging alert.");
    }
  }

  async function handleAssignStaff(conversationId: string, staffName = "Showroom Specialist") {
    try {
      const res = await fetch("/api/admin/assistant/takeover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, action: "assign", staffName }),
      });
      const data = await res.json();
      if (data.ok) {
        if (selectedConv) {
          setSelectedConv((prev) => prev ? {
            ...prev,
            metadata: { ...prev.metadata, assignedStaff: staffName, assignedTo: staffName },
          } : null);
        }
        fetch("/api/admin/assistant/conversations")
          .then((r) => r.json())
          .then((d) => {
            if (d.ok) setConversations(d.conversations || []);
          });
      }
    } catch {
      alert("Error assigning staff.");
    }
  }

  // Appointment Actions: Confirm, Reject, Reschedule, Cancel, Sync
  async function handleConfirmAppointment(id: string) {
    try {
      const res = await fetch("/api/admin/assistant/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "confirm" }),
      });
      const data = await res.json();
      if (data.ok) {
        alert("Appointment confirmed! Calendar and notifications updated.");
        loadAppointments();
      } else {
        alert("Failed to confirm: " + (data.error || "Unknown error"));
      }
    } catch (err) {
      alert("Error confirming appointment: " + String(err));
    }
  }

  async function handleRejectAppointment(id: string) {
    const reason = prompt("Enter reason for rejecting appointment (optional):", "Technician unavailable / outside CT area");
    if (reason === null) return;
    try {
      const res = await fetch("/api/admin/assistant/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "reject", reason }),
      });
      const data = await res.json();
      if (data.ok) {
        alert("Appointment rejected and time slot released.");
        loadAppointments();
      } else {
        alert("Failed to reject: " + (data.error || "Unknown error"));
      }
    } catch (err) {
      alert("Error rejecting appointment: " + String(err));
    }
  }

  async function handleCancelAppointment(id: string) {
    if (!confirm("Are you sure you want to cancel this appointment and release the time slot?")) return;
    try {
      const res = await fetch("/api/admin/assistant/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "cancel", reason: "Cancelled by staff" }),
      });
      const data = await res.json();
      if (data.ok) {
        alert("Appointment cancelled and slot released.");
        loadAppointments();
      }
    } catch (err) {
      alert("Error cancelling appointment: " + String(err));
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
        alert("Appointment rescheduled successfully!");
        setRescheduleModalOpen(false);
        loadAppointments();
      } else {
        alert("Error rescheduling: " + (data.error || "Slot may already be booked."));
      }
    } finally {
      setRescheduling(false);
    }
  }

  async function handleSyncCalendar(id: string) {
    try {
      const res = await fetch("/api/admin/assistant/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "sync_calendar" }),
      });
      const data = await res.json();
      if (data.ok) {
        alert(`Calendar sync complete. Status: ${data.syncResult?.status}`);
        loadAppointments();
      }
    } catch (err) {
      alert("Error syncing calendar: " + String(err));
    }
  }

  // Knowledge Reindex Action
  async function handleReindexKnowledge() {
    setReindexing(true);
    setReindexMsg("");
    try {
      const res = await fetch("/api/admin/assistant/knowledge", { method: "POST" });
      const data = await res.json();
      if (data.ok) {
        setReindexMsg(`Re-index complete! ${data.stats?.totalChunks || 0} chunks indexed.`);
        setKnowledgeStats(data.stats);
        if (data.moduleStatuses) setModuleStatuses(data.moduleStatuses);
      } else {
        setReindexMsg("Re-indexing failed: " + (data.error || "Unknown error"));
      }
    } catch (err) {
      setReindexMsg("Error: " + String(err));
    } finally {
      setReindexing(false);
    }
  }

  async function handleRetryModuleSync(modulePath: string) {
    setRetryingModule(modulePath);
    try {
      const res = await fetch("/api/admin/assistant/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry", modulePath }),
      });
      const data = await res.json();
      if (data.ok) {
        setReindexMsg(`Module "${modulePath}" synced successfully (${data.retryResult?.chunkCount || 0} chunks).`);
        if (data.stats) setKnowledgeStats(data.stats);
        if (data.moduleStatuses) setModuleStatuses(data.moduleStatuses);
      } else {
        setReindexMsg(`Module "${modulePath}" retry failed: ${data.message || data.error}`);
      }
    } catch (err) {
      setReindexMsg(`Retry error: ${String(err)}`);
    } finally {
      setRetryingModule(null);
    }
  }

  async function handleTestPreview() {
    if (!previewQuery.trim()) return;
    setTestingPreview(true);
    try {
      const res = await fetch("/api/admin/assistant/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "preview", query: previewQuery.trim() }),
      });
      const data = await res.json();
      if (data.ok) {
        setPreviewResults(data.chunks || []);
      }
    } finally {
      setTestingPreview(false);
    }
  }

  // Save reviewed FAQ
  async function handleSaveFaq() {
    if (!faqQuestion.trim() || !faqAnswer.trim()) return;
    setSavingFaq(true);
    try {
      const res = await fetch("/api/admin/assistant/review-faq", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: selectedConv?.id,
          question: faqQuestion.trim(),
          answer: faqAnswer.trim(),
          category: faqCategory,
          status: "pending",
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setFaqModalOpen(false);
        alert("Q&A submitted to FAQ review pipeline!");
      }
    } finally {
      setSavingFaq(false);
    }
  }

  // Update Callback
  async function handleUpdateCallback() {
    if (!selectedCallback) return;
    setUpdatingCb(true);
    try {
      const res = await fetch("/api/admin/assistant/callbacks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedCallback.id,
          status: cbStatus,
          assignedTo: cbAssigned,
          staffNotes: cbNotes,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setCallbacks((prev) => prev.map((c) => (c.id === selectedCallback.id ? data.callback : c)));
        setSelectedCallback(data.callback);
        alert("Callback updated successfully!");
      }
    } finally {
      setUpdatingCb(false);
    }
  }

  // Update Reviewed FAQ status (approve / reject)
  async function handleUpdateFaqStatus(id: string, status: "approved" | "rejected") {
    try {
      const res = await fetch("/api/admin/assistant/review-faq", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const data = await res.json();
      if (data.ok) {
        setReviewedFaqs((prev) => prev.map((f) => (f.id === id ? data.faq : f)));
      }
    } catch {
      alert("Error updating FAQ status.");
    }
  }

  // Settings Save
  async function handleToggleAssistantEnablement(enabled: boolean) {
    setSavingSettings(true);
    try {
      const res = await fetch("/api/admin/assistant/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "enabled", value: enabled }),
      });
      const data = await res.json();
      if (data.ok) {
        setSettingsData((prev) => prev ? { ...prev, settings: { ...prev.settings, enabled } } : prev);
        if (data.budgetStatus) {
          setBudgetStatus(data.budgetStatus);
        }
        alert(`Assistant has been ${enabled ? "enabled" : "disabled"}.`);
      }
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveBudget(val?: string) {
    const rawVal = val !== undefined ? val : budgetInput;
    const amount = parseFloat(rawVal);
    if (isNaN(amount) || amount < 0) {
      setBudgetMessage("Please enter a valid positive number for monthly budget.");
      return;
    }
    setSavingBudget(true);
    setBudgetMessage("");
    try {
      const res = await fetch("/api/admin/assistant/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthlyBudgetUsd: amount }),
      });
      const data = await res.json();
      if (data.ok && data.budgetStatus) {
        setBudgetStatus(data.budgetStatus);
        setBudgetInput(String(data.budgetStatus.monthlyBudgetUsd));
        setBudgetMessage(`Monthly budget updated to $${amount.toFixed(2)} USD.`);
      } else {
        setBudgetMessage(data.error || "Failed to update monthly budget.");
      }
    } catch (e) {
      setBudgetMessage("Error saving budget: " + String(e));
    } finally {
      setSavingBudget(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-gray-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 font-serif">AI Sales Assistant Console</h1>
          <p className="text-sm text-gray-600 mt-1">
            Grounded RAG retrieval, live conversations, staff takeover, appointment bookings, and integrations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/admin/assistant/export?type=conversations"
            className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 shadow-xs"
          >
            Export Conversations (CSV)
          </a>
          <a
            href="/api/admin/assistant/export?type=leads"
            className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 shadow-xs"
          >
            Export Leads (CSV)
          </a>
          <a
            href="/api/admin/assistant/export?type=appointments"
            className="rounded-lg bg-[#015335] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#013f28] shadow-xs"
          >
            Export Appointments (CSV)
          </a>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-gray-200">
        <button
          type="button"
          onClick={() => setActiveTab("conversations")}
          className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "conversations"
              ? "border-[#015335] text-[#015335]"
              : "border-transparent text-gray-600 hover:text-gray-900"
          }`}
        >
          Conversations ({conversations.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("appointments")}
          className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "appointments"
              ? "border-[#015335] text-[#015335]"
              : "border-transparent text-gray-600 hover:text-gray-900"
          }`}
        >
          Appointments ({appointments.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("callbacks")}
          className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "callbacks"
              ? "border-[#015335] text-[#015335]"
              : "border-transparent text-gray-600 hover:text-gray-900"
          }`}
        >
          Callbacks & Handoffs ({callbacks.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("knowledge")}
          className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "knowledge"
              ? "border-[#015335] text-[#015335]"
              : "border-transparent text-gray-600 hover:text-gray-900"
          }`}
        >
          Assistant Knowledge
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("analytics")}
          className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "analytics"
              ? "border-[#015335] text-[#015335]"
              : "border-transparent text-gray-600 hover:text-gray-900"
          }`}
        >
          Analytics & Reporting
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("settings")}
          className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === "settings"
              ? "border-[#015335] text-[#015335]"
              : "border-transparent text-gray-600 hover:text-gray-900"
          }`}
        >
          Settings & Readiness
        </button>
      </div>

      {/* ============================================================= */}
      {/* TAB 1: CONVERSATIONS & STAFF TAKEOVER */}
      {/* ============================================================= */}
      {activeTab === "conversations" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Conversation List */}
          <div className="lg:col-span-1 rounded-xl border border-gray-200 bg-white p-4 shadow-xs space-y-3">
            <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wider">Recent Conversations</h2>
            {conversations.length === 0 ? (
              <p className="text-xs text-gray-500 py-4">No assistant conversations recorded yet.</p>
            ) : (
              <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
                {conversations.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => openConversation(c)}
                    className={`w-full text-left p-3 rounded-lg border transition-all ${
                      selectedConv?.id === c.id
                        ? "border-[#015335] bg-emerald-50/50 ring-1 ring-[#015335]"
                        : "border-gray-200 hover:border-gray-300 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="font-mono text-gray-500">#{c.id.slice(0, 8)}</span>
                      <div className="flex items-center gap-1">
                        {Boolean(c.metadata?.isComplaint) && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-800 animate-pulse">
                            COMPLAINT
                          </span>
                        )}
                        {Boolean(c.metadata?.isUrgent || c.metadata?.priority === "urgent") && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900">
                            URGENT
                          </span>
                        )}
                        {c.status === "needs_staff" && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-300">
                            Awaiting Staff
                          </span>
                        )}
                        {c.status === "staff_takeover" && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-[#015335]">
                            Staff Active
                          </span>
                        )}
                        {c.status === "active" && !c.metadata?.isComplaint && !c.metadata?.isUrgent && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-700">
                            AI Active
                          </span>
                        )}
                      </div>
                    </div>
                    <p className="text-xs font-medium text-gray-900 line-clamp-2">
                      {c.projectSummary || "General showroom inquiry"}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-gray-500">
                      {Boolean(c.metadata?.statedBudget) && (
                        <span className="font-semibold text-emerald-800 bg-emerald-50 px-1 rounded">
                          Budget: {String(c.metadata?.statedBudget)}
                        </span>
                      )}
                      {Boolean(c.metadata?.customerRoom) && (
                        <span className="bg-gray-100 px-1 rounded">
                          {String(c.metadata?.customerRoom)}
                        </span>
                      )}
                      {Boolean(c.metadata?.assignedStaff) && (
                        <span className="bg-teal-50 text-teal-800 px-1 rounded font-medium">
                          Staff: {String(c.metadata?.assignedStaff)}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-gray-400 mt-1">
                      {new Date(c.updatedAt).toLocaleString()}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Conversation Transcript & Reply Box */}
          <div className="lg:col-span-2 rounded-xl border border-gray-200 bg-white p-4 shadow-xs flex flex-col h-[700px]">
            {selectedConv ? (
              <>
                {/* Alert Banner for Complaints or Urgent Handoffs */}
                {Boolean((selectedConv.metadata?.isComplaint || selectedConv.metadata?.isUrgent) && !selectedConv.metadata?.acknowledged) && (
                  <div className="mb-3 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <span className="text-base font-bold text-red-600">⚠️</span>
                      <div>
                        <span className="font-bold">
                          {selectedConv.metadata?.isComplaint ? "CUSTOMER COMPLAINT ALERT" : "URGENT ASSISTANCE REQUEST"}
                        </span>
                        <p className="text-[11px] text-red-700 mt-0.5">
                          {String(selectedConv.metadata?.complaintDetail || selectedConv.projectSummary || "Customer flagged issue requiring immediate manager attention.")}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleAcknowledgeAlert(selectedConv.id)}
                        className="px-2.5 py-1 bg-red-600 text-white rounded font-semibold text-xs hover:bg-red-700 cursor-pointer shadow-xs"
                      >
                        ✓ Acknowledge
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAssignStaff(selectedConv.id, "Showroom Specialist")}
                        className="px-2.5 py-1 bg-white text-red-700 border border-red-300 rounded font-semibold text-xs hover:bg-red-50 cursor-pointer shadow-xs"
                      >
                        Assign to Me
                      </button>
                    </div>
                  </div>
                )}

                {/* Compact Project Summary Card */}
                <div className="mb-3 p-2.5 rounded-lg bg-gray-50 border border-gray-200 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div>
                    <span className="text-gray-400 block text-[10px] uppercase font-semibold">Stated Budget</span>
                    <span className="font-bold text-emerald-800 font-mono">
                      {String(selectedConv.metadata?.statedBudget || "Not stated")}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 block text-[10px] uppercase font-semibold">Room & Scope</span>
                    <span className="font-medium text-gray-800">
                      {String(selectedConv.metadata?.customerRoom || "General")} ({String(selectedConv.metadata?.customerService || "General")})
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 block text-[10px] uppercase font-semibold">Location & Timeline</span>
                    <span className="font-medium text-gray-700 truncate block">
                      {String(selectedConv.metadata?.customerLocation || "Central CT")} {selectedConv.metadata?.customerTimeline ? `• ${selectedConv.metadata.customerTimeline}` : ""}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 block text-[10px] uppercase font-semibold">Assigned Specialist</span>
                    <span className="font-semibold text-gray-900">
                      {String(selectedConv.metadata?.assignedStaff || selectedConv.metadata?.assignedTo || "Unassigned")}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-gray-200 gap-2 mb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-gray-900">
                        Transcript #{selectedConv.id.slice(0, 8)}
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                          selectedConv.status === "staff_takeover"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-[#015335]"
                        }`}
                      >
                        {selectedConv.status === "staff_takeover" ? "Live Staff Takeover" : "Automated Guidance"}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {linkedEnquiryId && (
                      <a
                        href="/admin/enquiries"
                        className="rounded bg-emerald-50 px-2 py-1 text-xs font-semibold text-[#015335] border border-emerald-200 hover:bg-emerald-100"
                      >
                        View Quote (#{linkedEnquiryId.slice(0, 8)})
                      </a>
                    )}
                    {linkedAppointments && linkedAppointments.length > 0 && (
                      linkedAppointments.map((apt) => (
                        <span
                          key={apt.id}
                          className="rounded bg-teal-50 px-2 py-1 text-xs font-semibold text-teal-800 border border-teal-200"
                          title={`${apt.serviceType} on ${apt.appointmentDate} at ${apt.slotTime}`}
                        >
                          #APT-{apt.id.slice(0, 8)} ({apt.status})
                        </span>
                      ))
                    )}
                    {selectedConv.status === "staff_takeover" ? (
                      <button
                        type="button"
                        onClick={() => handleToggleTakeover("end")}
                        className="rounded bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-200 cursor-pointer"
                      >
                        End Takeover
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleTakeover("start")}
                        className="rounded bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer shadow-xs"
                      >
                        Take Over Live
                      </button>
                    )}
                  </div>
                </div>

                {/* Messages Stream */}
                <div
                  ref={adminScrollRef}
                  onScroll={handleAdminScroll}
                  className="relative flex-1 overflow-y-auto space-y-3 p-3 bg-gray-50/50 rounded-lg border border-gray-200 mb-3"
                >
                  {showAdminScrollPill && (
                    <div className="sticky top-2 z-20 flex justify-center pointer-events-none">
                      <button
                        type="button"
                        onClick={scrollAdminToBottom}
                        className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-[#015335] text-white px-3 py-1 text-xs font-semibold shadow-lg hover:bg-[#013f28] transition-all cursor-pointer animate-bounce"
                      >
                        <span>New messages</span>
                        <span>↓</span>
                      </button>
                    </div>
                  )}
                  {loadingConv ? (
                    <p className="text-xs text-gray-500 text-center py-8">Loading transcript...</p>
                  ) : messages.length === 0 ? (
                    <p className="text-xs text-gray-500 text-center py-8">No messages in this conversation.</p>
                  ) : (
                    messages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex flex-col ${
                          m.sender === "user"
                            ? "items-end"
                            : m.sender === "staff"
                              ? "items-start border-l-4 border-amber-500 pl-2"
                              : "items-start"
                        }`}
                      >
                        <div className="flex items-center gap-1.5 mb-1 text-[10px] text-gray-500">
                          <span className="font-semibold uppercase tracking-wider">
                            {m.sender === "staff" ? `Staff (${m.staffName || "Team"})` : m.sender}
                          </span>
                          <span>•</span>
                          <span>{new Date(m.createdAt).toLocaleTimeString()}</span>
                        </div>
                        <div
                          className={`max-w-[85%] rounded-xl px-3.5 py-2 text-xs leading-relaxed ${
                            m.sender === "user"
                              ? "bg-[#015335] text-white"
                              : m.sender === "staff"
                                ? "bg-amber-50 text-amber-950 border border-amber-200"
                                : "bg-white text-gray-800 border border-gray-200 shadow-xs"
                          }`}
                        >
                          <p className="whitespace-pre-line">{m.content}</p>

                          {/* Sources Used Pills */}
                          {Boolean(m.metadata?.sourcesUsed && Array.isArray(m.metadata.sourcesUsed) && m.metadata.sourcesUsed.length > 0) && (
                            <div className="mt-2 pt-1.5 border-t border-gray-100 flex flex-wrap gap-1 items-center">
                              <span className="text-[10px] text-gray-400 font-semibold uppercase">Sources Used:</span>
                              {(m.metadata?.sourcesUsed as Array<{ title?: string; urlPath?: string }>).map((src, sIdx: number) => (
                                <span
                                  key={sIdx}
                                  className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] text-[#015335] border border-emerald-200"
                                >
                                  📄 {src.title || src.urlPath}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Staff Reply Box */}
                <div className="space-y-2 pt-2 border-t border-gray-200">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-gray-500">
                      {selectedConv.status === "staff_takeover"
                        ? "Takeover Active: Automated replies are paused."
                        : "Tip: Sending a reply will automatically activate human takeover."}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFaqModalOpen(true)}
                      className="text-[#015335] hover:underline font-semibold"
                    >
                      + Promote Q&A to FAQ
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={staffReplyText}
                      onChange={(e) => setStaffReplyText(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSendStaffReply()}
                      placeholder="Type your official staff response..."
                      className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-[#015335] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSendStaffReply}
                      disabled={sendingReply || !staffReplyText.trim()}
                      className="rounded-lg bg-[#015335] px-4 py-2 text-xs font-semibold text-white hover:bg-[#013f28] disabled:opacity-50"
                    >
                      {sendingReply ? "Sending..." : "Reply as Staff"}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-center p-6 text-gray-400">
                <p className="text-sm font-medium">Select a conversation from the left to view the transcript.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* TAB 2: APPOINTMENTS & BOOKING MANAGEMENT */}
      {/* ============================================================= */}
      {activeTab === "appointments" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-gray-600">Filter Status:</span>
              {["All", "confirmed", "pending_confirmation", "rescheduled", "cancelled", "rejected"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setAptStatusFilter(st);
                  }}
                  className={`rounded-full px-3 py-1 text-xs font-medium capitalize transition-colors ${
                    aptStatusFilter === st
                      ? "bg-[#015335] text-white"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                  }`}
                >
                  {st.replace("_", " ")}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={loadAppointments}
              className="text-xs text-[#015335] font-semibold hover:underline"
            >
              ↻ Refresh Appointments
            </button>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200 text-left text-xs">
                <thead className="bg-gray-50 text-gray-600 font-semibold uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3">Ref & Type</th>
                    <th className="px-4 py-3">Customer Details</th>
                    <th className="px-4 py-3">Date & Time (ET)</th>
                    <th className="px-4 py-3">Booking Status</th>
                    <th className="px-4 py-3">Calendar Sync</th>
                    <th className="px-4 py-3">Notifications</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {loadingAppointments ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-gray-400">
                        Loading appointments...
                      </td>
                    </tr>
                  ) : appointments.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-gray-400">
                        No appointments found matching filter.
                      </td>
                    </tr>
                  ) : (
                    appointments.map((apt) => (
                      <tr key={apt.id} className="hover:bg-gray-50/50">
                        <td className="px-4 py-3">
                          <span className="font-mono font-bold text-gray-900">#APT-{apt.id.slice(0, 8)}</span>
                          <div className="text-[11px] font-semibold text-gray-600 mt-0.5">
                            {apt.serviceType === "showroom_visit" ? "Showroom Consultation" : "In-Home Measurement"}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-gray-900">{apt.customerName}</div>
                          <div className="text-gray-500">{apt.customerPhone}</div>
                          <div className="text-gray-400">{apt.customerEmail}</div>
                          {apt.customerAddress && (
                            <div className="text-[10px] text-gray-500 italic mt-0.5 max-w-xs truncate">
                              📍 {apt.customerAddress}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-gray-900">{apt.appointmentDate}</div>
                          <div className="text-gray-600">{apt.slotTime}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              apt.status === "confirmed"
                                ? "bg-emerald-100 text-[#015335]"
                                : apt.status === "pending_confirmation"
                                  ? "bg-amber-100 text-amber-900 ring-1 ring-amber-300"
                                  : apt.status === "rescheduled"
                                    ? "bg-blue-100 text-blue-800"
                                    : apt.status === "rejected"
                                      ? "bg-red-100 text-red-800"
                                      : "bg-gray-100 text-gray-600"
                            }`}
                          >
                            {apt.status === "pending_confirmation" ? "Pending Confirmation" : apt.status}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              apt.calendarEventId?.startsWith("simulated")
                                ? "bg-gray-100 text-gray-700"
                                : apt.calendarEventId
                                  ? "bg-emerald-50 text-[#015335] border border-emerald-200"
                                  : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            {apt.calendarEventId ? "Synced" : "Pending Sync"}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              apt.notificationStatus === "synced"
                                ? "bg-emerald-50 text-[#015335] border border-emerald-200"
                                : apt.notificationStatus === "simulated"
                                  ? "bg-gray-100 text-gray-700"
                                  : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            {apt.notificationStatus || "simulated"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1">
                          {apt.status === "pending_confirmation" && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleConfirmAppointment(apt.id)}
                                className="rounded bg-[#015335] px-2 py-1 text-[11px] font-bold text-white hover:bg-[#013f28]"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRejectAppointment(apt.id)}
                                className="rounded border border-red-300 bg-white px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                              >
                                Reject
                              </button>
                            </>
                          )}
                          {apt.status !== "cancelled" && apt.status !== "rejected" && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedApt(apt);
                                  setNewDate(apt.appointmentDate);
                                  setNewSlot(apt.slotTime);
                                  setRescheduleModalOpen(true);
                                }}
                                className="rounded border border-gray-300 bg-white px-2 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50"
                              >
                                Reschedule
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancelAppointment(apt.id)}
                                className="rounded border border-gray-300 bg-white px-2 py-1 text-[11px] font-medium text-gray-600 hover:bg-gray-50"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => handleSyncCalendar(apt.id)}
                            className="rounded border border-gray-200 bg-gray-50 px-1.5 py-1 text-[10px] text-gray-600 hover:bg-gray-100"
                            title="Resync to Google Calendar"
                          >
                            Sync Cal
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* TAB 3: CALLBACK REQUESTS */}
      {/* ============================================================= */}
      {activeTab === "callbacks" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-1 rounded-xl border border-gray-200 bg-white p-4 shadow-xs space-y-3">
            <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wider">Callback Queue</h2>
            {callbacks.length === 0 ? (
              <p className="text-xs text-gray-500 py-4">No callback requests logged.</p>
            ) : (
              <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
                {callbacks.map((cb) => (
                  <button
                    key={cb.id}
                    type="button"
                    onClick={() => {
                      setSelectedCallback(cb);
                      setCbStatus(cb.status);
                      setCbAssigned(cb.assignedTo || "");
                      setCbNotes(cb.staffNotes || "");
                    }}
                    className={`w-full text-left p-3 rounded-lg border transition-all ${
                      selectedCallback?.id === cb.id
                        ? "border-[#015335] bg-emerald-50/50 ring-1 ring-[#015335]"
                        : "border-gray-200 hover:border-gray-300 bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="font-semibold text-gray-900">{cb.customerName}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          cb.status === "completed"
                            ? "bg-emerald-100 text-[#015335]"
                            : cb.status === "contacted"
                              ? "bg-blue-100 text-blue-800"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {cb.status}
                      </span>
                    </div>
                    <div className="text-xs text-gray-600 font-mono">{cb.phone}</div>
                    <div className="text-[10px] text-gray-500 mt-1">
                      Preferred: {cb.preferredTime || "Anytime"}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-2 rounded-xl border border-gray-200 bg-white p-5 shadow-xs">
            {selectedCallback ? (
              <div className="space-y-4 text-xs">
                <div className="border-b border-gray-200 pb-3">
                  <h2 className="text-base font-bold text-gray-900 font-serif">
                    Callback Request for {selectedCallback.customerName}
                  </h2>
                  <p className="text-gray-500 text-[11px] mt-0.5">
                    Logged: {new Date(selectedCallback.createdAt).toLocaleString()} (America/New_York)
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4 bg-gray-50 p-3.5 rounded-lg border border-gray-200">
                  <div>
                    <span className="text-gray-500 block">Phone Number</span>
                    <a href={`tel:${selectedCallback.phone}`} className="font-bold text-gray-900 hover:underline">
                      {selectedCallback.phone}
                    </a>
                  </div>
                  <div>
                    <span className="text-gray-500 block">Preferred Callback Time</span>
                    <span className="font-medium text-gray-900">{selectedCallback.preferredTime || "Anytime"}</span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-gray-500 block">Project Summary & Context</span>
                    <p className="text-gray-800 mt-0.5">{selectedCallback.projectSummary || "General Inquiry"}</p>
                  </div>
                </div>

                <div className="space-y-3 pt-2">
                  <div>
                    <label className="block font-semibold text-gray-700 mb-1">Status</label>
                    <select
                      value={cbStatus}
                      onChange={(e) => setCbStatus(e.target.value)}
                      className="w-full rounded-lg border border-gray-300 bg-white p-2 text-xs focus:border-[#015335] focus:outline-none"
                    >
                      <option value="requested">Requested (Pending Follow-up)</option>
                      <option value="contacted">Contacted (In Progress)</option>
                      <option value="completed">Completed (Resolved)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-gray-700 mb-1">Assigned Staff Member</label>
                    <input
                      type="text"
                      value={cbAssigned}
                      onChange={(e) => setCbAssigned(e.target.value)}
                      placeholder="e.g. John Doe, Showroom Manager"
                      className="w-full rounded-lg border border-gray-300 p-2 text-xs focus:border-[#015335] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-gray-700 mb-1">Staff Notes</label>
                    <textarea
                      rows={4}
                      value={cbNotes}
                      onChange={(e) => setCbNotes(e.target.value)}
                      placeholder="Record call outcome, customer requirements, or follow-up dates..."
                      className="w-full rounded-lg border border-gray-300 p-2 text-xs focus:border-[#015335] focus:outline-none resize-none"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={handleUpdateCallback}
                      disabled={updatingCb}
                      className="rounded-lg bg-[#015335] px-4 py-2 font-semibold text-white hover:bg-[#013f28] disabled:opacity-50"
                    >
                      {updatingCb ? "Saving..." : "Save Callback Updates"}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-center p-8 text-gray-400">
                <p className="text-sm">Select a callback request from the queue to view details.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* TAB 4: ASSISTANT KNOWLEDGE & CMS SYNC */}
      {/* ============================================================= */}
      {activeTab === "knowledge" && (
        <div className="space-y-6">
          {/* Plain-English Overview Card */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-gray-200 gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-gray-900 font-serif">Assistant Knowledge & Content Sync</h2>
                  <span className="rounded-full bg-emerald-100 text-[#015335] px-2 py-0.5 text-xs font-semibold">
                    PostgreSQL Full-Text Search Active
                  </span>
                </div>
                <p className="text-xs text-gray-600 mt-1">
                  The AI Assistant learns directly from your published website pages—services, materials, showroom hours, and FAQs. Below is the live sync status of each content module.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReindexKnowledge}
                  disabled={reindexing}
                  className="rounded-lg bg-[#015335] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#013f28] disabled:opacity-50 shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  {reindexing ? (
                    <>
                      <span className="animate-spin">↻</span> Re-indexing...
                    </>
                  ) : (
                    <>
                      <span>⟳</span> Re-index Published Content
                    </>
                  )}
                </button>
              </div>
            </div>

            {reindexMsg && (
              <div className="mt-3 p-3 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs font-medium">
                {reindexMsg}
              </div>
            )}
          </div>

          {/* Simple Retrieval Preview Card */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-3">
            <div>
              <h3 className="text-sm font-bold text-gray-900">Knowledge Retrieval Preview</h3>
              <p className="text-xs text-gray-600 mt-0.5">
                Test what knowledge passages the Assistant retrieves for any customer question.
              </p>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={previewQuery}
                onChange={(e) => setPreviewQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleTestPreview()}
                placeholder="Enter customer question (e.g. 'What is quartz vs granite?', 'Do you install vinyl?')..."
                className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-[#015335] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleTestPreview}
                disabled={testingPreview || !previewQuery.trim()}
                className="rounded-lg bg-[#015335] px-4 py-2 text-xs font-semibold text-white hover:bg-[#013f28] disabled:opacity-50 cursor-pointer shadow-xs"
              >
                {testingPreview ? "Testing..." : "Test Retrieval"}
              </button>
            </div>

            {previewResults && (
              <div className="mt-3 space-y-2">
                <span className="text-[11px] font-semibold text-gray-500 uppercase">
                  Retrieved {previewResults.length} Matching Passages:
                </span>
                {previewResults.length === 0 ? (
                  <p className="text-xs text-gray-500 italic">No matching passages found for this query.</p>
                ) : (
                  previewResults.map((chunk, idx) => (
                    <div key={idx} className="p-3 rounded-lg bg-gray-50 border border-gray-200 text-xs space-y-1">
                      <div className="flex items-center justify-between font-semibold text-[#015335]">
                        <span>{chunk.title}</span>
                        <span className="font-mono text-[10px] text-gray-400">{chunk.urlPath}</span>
                      </div>
                      <p className="text-gray-700 whitespace-pre-wrap">{chunk.text}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Module Sync & Health Status Table */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200">
              <div>
                <h3 className="text-sm font-bold text-gray-900">CMS-to-RAG Module Sync & Health Status</h3>
                <p className="text-xs text-gray-600 mt-0.5">
                  Real-time status of individual CMS content modules synchronized to PostgreSQL knowledge chunks.
                </p>
              </div>
            </div>

            {moduleStatuses.length === 0 ? (
              <p className="text-xs text-gray-500 py-3 text-center">
                All modules currently tracked under global revision index. Publish or update any page to view per-module health.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-gray-200 text-gray-500 font-semibold">
                      <th className="py-2 px-3">Module Path</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3">Chunks</th>
                      <th className="py-2 px-3">Last Sync</th>
                      <th className="py-2 px-3">Details / Errors</th>
                      <th className="py-2 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {moduleStatuses.map((mod) => (
                      <tr key={mod.modulePath} className="hover:bg-gray-50/50">
                        <td className="py-2.5 px-3 font-mono font-medium text-gray-900">{mod.modulePath}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                              mod.status === "synced"
                                ? "bg-emerald-100 text-[#015335]"
                                : mod.status === "failed"
                                  ? "bg-red-100 text-red-800"
                                  : mod.status === "unpublished"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-gray-100 text-gray-700"
                            }`}
                          >
                            {mod.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-gray-700 font-mono">{mod.chunkCount}</td>
                        <td className="py-2.5 px-3 text-gray-500">
                          {mod.lastSyncedAt
                            ? new Date(mod.lastSyncedAt).toLocaleString()
                            : new Date(mod.lastAttemptAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-3 text-gray-600 max-w-xs truncate">
                          {mod.errorMessage ? (
                            <span className="text-red-700 font-medium" title={mod.errorMessage}>
                              ⚠️ {mod.errorMessage}
                            </span>
                          ) : (
                            <span className="text-gray-400">Clean</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleRetryModuleSync(mod.modulePath)}
                            disabled={retryingModule === mod.modulePath}
                            className="rounded bg-gray-100 px-2 py-1 font-semibold text-gray-700 hover:bg-gray-200 disabled:opacity-50 cursor-pointer"
                          >
                            {retryingModule === mod.modulePath ? "Syncing..." : "Retry Sync"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Expandable Advanced Technical Details */}
          <details className="group rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
            <summary className="cursor-pointer font-bold text-xs uppercase tracking-wider text-gray-700 flex items-center justify-between select-none">
              <span>Advanced Technical Details (Chunks, Table Name, Revision)</span>
              <span className="text-gray-400 group-open:rotate-180 transition-transform">▼</span>
            </summary>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-4 pt-3 border-t border-gray-100">
              <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                <span className="text-[11px] text-gray-500 font-semibold uppercase">Total Chunks</span>
                <p className="text-xl font-bold text-gray-900 mt-1">{knowledgeStats?.totalChunks || 0}</p>
              </div>
              <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                <span className="text-[11px] text-gray-500 font-semibold uppercase">Revision</span>
                <p className="text-xl font-bold text-gray-900 mt-1">{knowledgeStats?.lastRevision || "rev_1"}</p>
              </div>
              <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                <span className="text-[11px] text-gray-500 font-semibold uppercase">Index Target</span>
                <p className="text-xs font-semibold text-gray-800 mt-1 truncate">assistant_knowledge_chunks</p>
              </div>
              <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                <span className="text-[11px] text-gray-500 font-semibold uppercase">Last Synced</span>
                <p className="text-xs text-gray-700 mt-1">
                  {knowledgeStats?.lastSyncTime
                    ? new Date(knowledgeStats.lastSyncTime).toLocaleTimeString()
                    : "Active in Container"}
                </p>
              </div>
            </div>

            {knowledgeStats?.sourceCounts && Object.keys(knowledgeStats.sourceCounts).length > 0 && (
              <div className="mt-4 pt-3 border-t border-gray-100 flex flex-wrap gap-2 text-xs">
                <span className="text-gray-500 font-medium">Indexed Breakdown:</span>
                {Object.entries(knowledgeStats.sourceCounts).map(([src, count]) => (
                  <span key={src} className="rounded bg-gray-100 px-2 py-0.5 text-gray-700 font-mono">
                    {src}: {count}
                  </span>
                ))}
              </div>
            )}
          </details>

          {/* Reviewed FAQs moderation */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200">
              <div>
                <h3 className="text-sm font-bold text-gray-900">Staff Q&A Review Pipeline</h3>
                <p className="text-xs text-gray-600 mt-0.5">
                  Frequently asked questions identified in customer transcripts, reviewed and promoted by staff.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFaqModalOpen(true)}
                className="rounded-lg bg-[#015335] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#013f28]"
              >
                + Propose New Q&A
              </button>
            </div>

            {reviewedFaqs.length === 0 ? (
              <p className="text-xs text-gray-500 py-4 text-center">No reviewed FAQs in pipeline.</p>
            ) : (
              <div className="divide-y divide-gray-100 text-xs">
                {reviewedFaqs.map((faq) => (
                  <div key={faq.id} className="py-3 flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-gray-900">{faq.question}</span>
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-600 uppercase font-mono">
                          {faq.category}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            faq.status === "approved"
                              ? "bg-emerald-100 text-[#015335]"
                              : faq.status === "rejected"
                                ? "bg-red-100 text-red-800"
                                : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {faq.status}
                        </span>
                      </div>
                      <p className="text-gray-700">{faq.answer}</p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {faq.status !== "approved" && (
                        <button
                          type="button"
                          onClick={() => handleUpdateFaqStatus(faq.id, "approved")}
                          className="rounded bg-emerald-50 px-2 py-1 font-semibold text-[#015335] border border-emerald-200 hover:bg-emerald-100"
                        >
                          Approve
                        </button>
                      )}
                      {faq.status !== "rejected" && (
                        <button
                          type="button"
                          onClick={() => handleUpdateFaqStatus(faq.id, "rejected")}
                          className="rounded bg-gray-50 px-2 py-1 font-semibold text-gray-600 border border-gray-200 hover:bg-gray-100"
                        >
                          Reject
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* TAB 5: ANALYTICS & REPORTING */}
      {/* ============================================================= */}
      {activeTab === "analytics" && (
        <div className="space-y-6">
          {/* Active Budget Alert Banners */}
          {(budgetStatus?.isLimitReached || (budgetStatus?.percentUsed ?? 0) >= 100) && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-4 shadow-xs text-red-900 space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-lg">⚠️</span>
                <h4 className="font-bold text-sm">Monthly AI Budget Limit Reached (100%+)</h4>
              </div>
              <p className="text-xs text-red-800">
                Current month estimated spend (<strong>${(budgetStatus?.currentMonthSpendUsd ?? 0).toFixed(4)} USD</strong>) has reached or exceeded the configured monthly limit of <strong>${(budgetStatus?.monthlyBudgetUsd ?? 25).toFixed(2)} USD</strong>. OpenAI calls are currently paused to prevent unexpected charges; visitors are seamlessly routed to the interactive rules-based fallback for free estimates and showroom scheduling.
              </p>
              <div className="pt-1 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab("settings")}
                  className="rounded bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700 transition-colors"
                >
                  Adjust Budget Limit in Settings
                </button>
              </div>
            </div>
          )}

          {!(budgetStatus?.isLimitReached || (budgetStatus?.percentUsed ?? 0) >= 100) &&
            (budgetStatus?.isWarning80 || (budgetStatus?.percentUsed ?? 0) >= 80) && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 shadow-xs text-amber-900 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-lg">⚠️</span>
                  <h4 className="font-bold text-sm">Monthly AI Budget Alert (80%+ Reached)</h4>
                </div>
                <p className="text-xs text-amber-800">
                  Assistant spend has reached <strong>{(budgetStatus?.percentUsed ?? 0).toFixed(1)}%</strong> of the monthly budget limit (<strong>${(budgetStatus?.currentMonthSpendUsd ?? 0).toFixed(4)}</strong> of <strong>${(budgetStatus?.monthlyBudgetUsd ?? 25).toFixed(2)} USD</strong>).
                </p>
              </div>
            )}

          {/* Spend & Budget Overview */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-gray-900 font-serif">Estimated Spend & Budget Tracking</h3>
                  <span className="rounded bg-emerald-100 text-[#015335] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                    Official Rates
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  Costs are estimates calculated per-call using official OpenAI pricing models. Concurrency reservation prevents budget overruns.
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs text-gray-400">Budget Limit:</span>
                <span className="ml-1 text-sm font-bold text-gray-900">${(budgetStatus?.monthlyBudgetUsd ?? 25).toFixed(2)} / mo</span>
                <span className="block text-[10px] text-amber-700 font-medium">Provisional ($25 default awaiting owner selection)</span>
              </div>
            </div>

            {/* Budget Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-gray-700">Monthly Spend Progress</span>
                <span className="font-bold text-gray-900">
                  ${(budgetStatus?.currentMonthSpendUsd ?? 0).toFixed(4)} / ${(budgetStatus?.monthlyBudgetUsd ?? 25).toFixed(2)} ({(budgetStatus?.percentUsed ?? 0).toFixed(1)}%)
                </span>
              </div>
              <div className="h-3 w-full bg-gray-100 rounded-full overflow-hidden border border-gray-200">
                <div
                  className={`h-full transition-all duration-500 ${
                    (budgetStatus?.percentUsed ?? 0) >= 100
                      ? "bg-red-500"
                      : (budgetStatus?.percentUsed ?? 0) >= 80
                      ? "bg-amber-500"
                      : "bg-[#015335]"
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, budgetStatus?.percentUsed ?? 0))}%` }}
                />
              </div>
            </div>

            {/* Spend Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2">
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-100">
                <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">Today&apos;s Spend (Est.)</span>
                <p className="text-xl font-bold text-gray-900 mt-1">${(budgetStatus?.todaySpendUsd ?? 0).toFixed(4)}</p>
                <span className="text-[10px] text-gray-400">UTC Calendar Day</span>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-100">
                <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">Month-to-Date (Est.)</span>
                <p className="text-xl font-bold text-[#015335] mt-1">${(budgetStatus?.currentMonthSpendUsd ?? 0).toFixed(4)}</p>
                <span className="text-[10px] text-gray-400">Current Billing Cycle</span>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-100">
                <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">Avg Cost / Conv</span>
                <p className="text-xl font-bold text-gray-900 mt-1">
                  ${(budgetStatus?.avgCostPerConversationUsd ?? 0).toFixed(4)}
                </p>
                <span className="text-[10px] text-gray-400">Per Customer Session</span>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-100">
                <span className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider block">Avg Cost / Lead</span>
                <p className="text-xl font-bold text-[#015335] mt-1">
                  ${(budgetStatus?.costPerInquiryUsd ?? 0).toFixed(4)}
                </p>
                <span className="text-[10px] text-gray-400">Per Quote/Callback/Appt</span>
              </div>
            </div>
          </div>

          {/* Key Metrics */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Total Conversations</span>
              <p className="text-2xl font-bold text-gray-900 mt-1">{analytics?.totalConversations || 0}</p>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Total Leads Generated</span>
              <p className="text-2xl font-bold text-[#015335] mt-1">{analytics?.totalLeads || 0}</p>
              <span className="text-[10px] text-gray-400">Quotes + Callbacks + Appts</span>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Appointments</span>
              <p className="text-2xl font-bold text-gray-900 mt-1">{analytics?.totalAppointments || 0}</p>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-xs">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Conversion Rate</span>
              <p className="text-2xl font-bold text-[#015335] mt-1">
                {analytics?.conversionRatePercent ? `${analytics.conversionRatePercent.toFixed(1)}%` : "0.0%"}
              </p>
              <span className="text-[10px] text-gray-400">Total Leads / Conversations</span>
            </div>
          </div>

          {/* Conversion Formula Documentation */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-xs text-xs text-emerald-950 space-y-1">
            <h3 className="font-bold font-serif text-sm">Conversion Rate Formula & Attribution</h3>
            <p className="text-emerald-800">
              {conversionDoc ||
                "Conversion Rate (%) = (Total Leads / Total Conversations) * 100, where Total Leads is the sum of unique quote estimate enquiries, callback requests, and confirmed/pending appointments."}
            </p>
          </div>

          {/* Recent Token Usages (Audit Trail) */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-gray-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider">Recent Provider API Usage (Audit Trail)</h3>
                <p className="text-xs text-gray-500">
                  Granular token usage, prompt caching details, and estimated USD cost recorded per provider invocation.
                </p>
              </div>
              <span className="text-xs text-gray-400">Last 20 Requests</span>
            </div>

            {recentUsage && recentUsage.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-gray-200 text-gray-500 uppercase text-[10px] bg-gray-50/50">
                      <th className="py-2 px-3 font-semibold">Time</th>
                      <th className="py-2 px-3 font-semibold">Model</th>
                      <th className="py-2 px-3 font-semibold">Input Tokens</th>
                      <th className="py-2 px-3 font-semibold">Cached Prompt</th>
                      <th className="py-2 px-3 font-semibold">Output Tokens</th>
                      <th className="py-2 px-3 font-semibold">Est. Cost (USD)</th>
                      <th className="py-2 px-3 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {recentUsage.map((u) => (
                      <tr key={u.id} className="hover:bg-gray-50/60 font-mono text-[11px]">
                        <td className="py-2 px-3 text-gray-600 whitespace-nowrap">
                          {u.createdAt ? new Date(u.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "-"}
                        </td>
                        <td className="py-2 px-3 font-sans text-gray-900 font-medium">{u.model}</td>
                        <td className="py-2 px-3 text-gray-700">
                          {u.isUsageUnknown || u.inputTokens === null ? <span className="text-amber-600 font-sans text-[10px]">unknown</span> : u.inputTokens.toLocaleString()}
                        </td>
                        <td className="py-2 px-3 text-gray-500">
                          {(u.cachedInputTokens ?? 0) > 0 ? (
                            <span className="text-emerald-700 font-semibold">{u.cachedInputTokens!.toLocaleString()} (50% off)</span>
                          ) : (
                            "0"
                          )}
                        </td>
                        <td className="py-2 px-3 text-gray-700">
                          {u.isUsageUnknown || u.outputTokens === null ? <span className="text-amber-600 font-sans text-[10px]">unknown</span> : u.outputTokens.toLocaleString()}
                        </td>
                        <td className="py-2 px-3 font-bold text-[#015335]">
                          {!u.isUsageUnknown && u.estimatedCostUsd !== null ? `$${u.estimatedCostUsd.toFixed(5)}` : <span className="text-gray-400 font-normal">unknown</span>}
                        </td>
                        <td className="py-2 px-3 font-sans">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              u.status === "completed"
                                ? "bg-emerald-50 text-emerald-800"
                                : u.status === "reserved"
                                ? "bg-blue-50 text-blue-700"
                                : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            {u.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-gray-500 py-3">No provider calls recorded yet. Usage is logged whenever an external model is invoked.</p>
            )}
          </div>

          {/* OpenAI Platform Verification Guide */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between border-b border-gray-100 pb-2">
              <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider">
                How to Check Historical Actual Usage in OpenAI Dashboard
              </h3>
              <a
                href="https://platform.openai.com/usage"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-[#015335] hover:underline flex items-center gap-1"
              >
                Open platform.openai.com/usage ↗
              </a>
            </div>
            <div className="text-xs text-gray-700 space-y-2">
              <p>
                To compare the CMS estimated spend against official invoiced charges from OpenAI:
              </p>
              <ol className="list-decimal list-inside space-y-1.5 pl-1 bg-gray-50 p-3 rounded-lg border border-gray-200">
                <li>
                  <strong>Open the Usage Dashboard:</strong> Go to{" "}
                  <a href="https://platform.openai.com/usage" target="_blank" rel="noopener noreferrer" className="text-[#015335] underline font-medium">
                    platform.openai.com/usage
                  </a>{" "}
                  and log in with your OpenAI account.
                </li>
                <li>
                  <strong>Select Date Range:</strong> In the top-right filter, select <em>Today</em>, <em>This month</em>, or a custom date range matching your review period.
                </li>
                <li>
                  <strong>Filter by Project / Key:</strong> If your organization uses multiple projects, select the project assigned to Kitchen &amp; Flooring Depot.
                </li>
                <li>
                  <strong>Review Model Breakdown:</strong> In the charts below, inspect usage for <code>gpt-4o-mini</code> (and any other models). OpenAI displays exact billed prompt tokens, cached input tokens, completion tokens, and dollar spend.
                </li>
                <li>
                  <strong>Reconciliation:</strong> The CMS calculates estimated costs using official standard OpenAI published rates ($0.150/1M standard input, $0.075/1M cached input, $0.600/1M output). OpenAI invoices may differ slightly due to minimum billing increments, prepaid credits, or currency conversions.
                </li>
              </ol>
            </div>
          </div>

          {/* Top Customer Topics */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-4">
            <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider">Top Customer Inquiries by Topic</h3>
            {analytics?.topQuestions && analytics.topQuestions.length > 0 ? (
              <div className="space-y-2 text-xs">
                {analytics.topQuestions.map((q) => (
                  <div key={q.topic} className="flex items-center justify-between p-2 rounded bg-gray-50 border border-gray-100">
                    <span className="font-medium text-gray-800">{q.topic}</span>
                    <span className="font-bold text-[#015335]">{q.count} inquiries</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-500">No question data accumulated yet.</p>
            )}
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* TAB 6: SETTINGS & READINESS */}
      {/* ============================================================= */}
      {activeTab === "settings" && (
        <div className="space-y-6">
          {/* Assistant Enablement Card */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200">
              <div>
                <h3 className="text-base font-bold text-gray-900 font-serif">Assistant Enablement</h3>
                <p className="text-xs text-gray-600 mt-0.5">
                  Controls whether the floating chat widget and sales assistant are active on the website.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleToggleAssistantEnablement(!(settingsData?.settings?.enabled ?? true))}
                disabled={savingSettings}
                className={`rounded-lg px-4 py-2 text-xs font-bold text-white transition-colors ${
                  (settingsData?.settings?.enabled ?? true)
                    ? "bg-[#015335] hover:bg-[#013f28]"
                    : "bg-gray-400 hover:bg-gray-500"
                }`}
              >
                {(settingsData?.settings?.enabled ?? true) ? "Active / Enabled" : "Disabled"}
              </button>
            </div>

            {/* Approved Business Policies */}
            <div>
              <h4 className="text-xs font-bold text-gray-700 uppercase tracking-wider mb-2">
                Approved Grounding Policies (Source of Truth)
              </h4>
              <ul className="space-y-1.5 text-xs text-gray-700 list-disc list-inside bg-gray-50 p-3 rounded-lg border border-gray-200">
                <li>Free in-store estimates and 3D kitchen design consultations.</li>
                <li>In-home laser measurement available across Central CT (subject to staff review and confirmation).</li>
                <li>Zero online dollar quotes; all pricing requires custom estimate based on exact dimensions.</li>
                <li>Licensed Connecticut Home Improvement Contractor (specializes in cabinets, counters, flooring).</li>
              </ul>
            </div>
          </div>

          {/* Monthly Budget & Spending Controls Card */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-4">
            <div className="border-b border-gray-200 pb-3">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-gray-900 font-serif">Monthly AI Budget & Spending Controls</h3>
                <span className="rounded bg-emerald-100 text-[#015335] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                  Cost Guardrail
                </span>
              </div>
              <p className="text-xs text-gray-600 mt-0.5">
                Configurable monthly spending ceiling. Pre-call checks and in-flight concurrency reservations guarantee you never exceed your designated budget.
              </p>
            </div>

            {/* Owner Review Notice */}
            <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900 space-y-1">
              <span className="font-bold flex items-center gap-1.5">
                <span>⚠️</span> Owner Selection Notice
              </span>
              <p className="text-amber-800">
                The current <strong>$25.00/month</strong> limit is a provisional default awaiting final owner review and selection. You can adjust this ceiling at any time below or via the <code>AI_MONTHLY_BUDGET_USD</code> environment variable.
              </p>
            </div>

            {/* Current Spend vs Budget Status */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                <span className="text-[10px] uppercase font-semibold text-gray-500 block">Current Month Spend</span>
                <span className="text-base font-bold text-gray-900 mt-0.5 block">
                  ${(budgetStatus?.currentMonthSpendUsd ?? 0).toFixed(4)} USD
                </span>
                <span className="text-[10px] text-gray-400">Estimated from OpenAI rates</span>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                <span className="text-[10px] uppercase font-semibold text-gray-500 block">Current Budget Limit</span>
                <span className="text-base font-bold text-[#015335] mt-0.5 block">
                  ${(budgetStatus?.monthlyBudgetUsd ?? 25).toFixed(2)} USD / mo
                </span>
                <span className="text-[10px] text-amber-700 font-semibold block">Provisional (Awaiting owner selection)</span>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                <span className="text-[10px] uppercase font-semibold text-gray-500 block">Budget Status</span>
                <div className="mt-1 flex items-center gap-1.5">
                  <span
                    className={`inline-block w-2.5 h-2.5 rounded-full ${
                      (budgetStatus?.percentUsed ?? 0) >= 100
                        ? "bg-red-500"
                        : (budgetStatus?.percentUsed ?? 0) >= 80
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                    }`}
                  />
                  <span className="text-xs font-bold text-gray-900">
                    {(budgetStatus?.percentUsed ?? 0) >= 100
                      ? "Limit Reached (Fallback Active)"
                      : (budgetStatus?.percentUsed ?? 0) >= 80
                      ? `Warning (${(budgetStatus?.percentUsed ?? 0).toFixed(1)}%)`
                      : `Normal (${(budgetStatus?.percentUsed ?? 0).toFixed(1)}%)`}
                  </span>
                </div>
                <span className="text-[10px] text-gray-400">Hard stop at 100%</span>
              </div>
            </div>

            {/* Budget Configuration Form */}
            <div className="space-y-3 pt-2">
              <label htmlFor="monthly-budget-input" className="block text-xs font-bold text-gray-800 uppercase tracking-wider">
                Set Monthly Budget Limit (USD)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative rounded-lg shadow-2xs">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-gray-500 text-sm font-semibold">
                    $
                  </span>
                  <input
                    id="monthly-budget-input"
                    type="number"
                    min="1"
                    max="10000"
                    step="1"
                    value={budgetInput}
                    onChange={(e) => setBudgetInput(e.target.value)}
                    placeholder="25.00"
                    className="w-40 rounded-lg border border-gray-300 py-2 pl-7 pr-3 text-sm text-gray-900 focus:border-[#015335] focus:outline-hidden focus:ring-1 focus:ring-[#015335]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleSaveBudget()}
                  disabled={savingBudget}
                  className="rounded-lg bg-[#015335] px-4 py-2 text-xs font-bold text-white hover:bg-[#013f28] disabled:opacity-50 transition-colors"
                >
                  {savingBudget ? "Saving..." : "Save Budget Limit"}
                </button>

                {/* Quick Presets */}
                <div className="flex items-center gap-1.5 ml-2">
                  <span className="text-[11px] text-gray-400">Presets:</span>
                  {[15, 25, 50, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setBudgetInput(String(preset));
                        handleSaveBudget(String(preset));
                      }}
                      className="px-2 py-1 text-xs rounded border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 hover:border-gray-300 transition-colors font-semibold"
                    >
                      ${preset}
                    </button>
                  ))}
                </div>
              </div>

              {budgetMessage && (
                <p
                  className={`text-xs font-semibold ${
                    budgetMessage.includes("successfully") || budgetMessage.includes("updated")
                      ? "text-emerald-700"
                      : "text-red-600"
                  }`}
                >
                  {budgetMessage}
                </p>
              )}
            </div>

            {/* Safeguards Summary */}
            <div className="bg-gray-50 rounded-lg p-3 border border-gray-200 text-xs text-gray-600 space-y-1">
              <p className="font-semibold text-gray-800">Budget Safeguards in Effect:</p>
              <ul className="list-disc list-inside space-y-0.5 pl-1">
                <li>
                  <strong>Pre-call Concurrency Reservation:</strong> Every in-flight request reserves an estimated $0.0005 USD to block simultaneous overspending across concurrent users.
                </li>
                <li>
                  <strong>80% Early Warning:</strong> An alert banner activates in CMS when 80% of the monthly limit is reached.
                </li>
                <li>
                  <strong>100% Hard Cutoff:</strong> Calls to external LLM are paused when the limit is reached. The assistant seamlessly serves free estimate and showroom callback forms so no lead is lost.
                </li>
                <li>
                  <strong>Missing Usage Audit:</strong> If an external provider returns an empty token object, it is flagged as &quot;unknown&quot; rather than silently assuming zero cost.
                </li>
              </ul>
            </div>
          </div>

          {/* Integration Readiness Checklist */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-xs space-y-4">
            <div className="border-b border-gray-200 pb-3">
              <h3 className="text-base font-bold text-gray-900 font-serif">Integration Readiness & Credentials</h3>
              <p className="text-xs text-gray-600 mt-0.5">
                Status of external service adapters. Unconfigured adapters automatically run in local simulated mode.
              </p>
            </div>

            <div className="divide-y divide-gray-100 text-xs">
              {/* Google Calendar */}
              <div className="py-3 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-gray-900">Google Calendar</span>
                    <span className="rounded bg-gray-100 text-gray-700 px-1.5 py-0.5 text-[10px] font-semibold">
                      Mode: {(settingsData?.readiness as { integrations?: { googleCalendar?: { mode?: string } } })?.integrations?.googleCalendar?.mode || "simulated"}
                    </span>
                  </div>
                  <p className="text-gray-500 text-[11px] mt-0.5">
                    Syncs showroom consultations and in-home measurements to KFD Google Calendar.
                  </p>
                </div>
                <span className="text-gray-400 text-[11px] font-mono">GOOGLE_CALENDAR_ID</span>
              </div>

              {/* Twilio SMS */}
              <div className="py-3 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-gray-900">Twilio SMS</span>
                    <span className="rounded bg-gray-100 text-gray-700 px-1.5 py-0.5 text-[10px] font-semibold">
                      Mode: {(settingsData?.readiness as { integrations?: { twilioSms?: { mode?: string } } })?.integrations?.twilioSms?.mode || "simulated"}
                    </span>
                  </div>
                  <p className="text-gray-500 text-[11px] mt-0.5">
                    Sends SMS confirmations and reminder alerts to customer mobile numbers.
                  </p>
                </div>
                <span className="text-gray-400 text-[11px] font-mono">TWILIO_ACCOUNT_SID</span>
              </div>

              {/* Email Confirmations */}
              <div className="py-3 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-gray-900">Email Notifications (Resend / SMTP)</span>
                    <span className="rounded bg-gray-100 text-gray-700 px-1.5 py-0.5 text-[10px] font-semibold">
                      Mode: {(settingsData?.readiness as { integrations?: { emailConfirmations?: { mode?: string } } })?.integrations?.emailConfirmations?.mode || "simulated"}
                    </span>
                  </div>
                  <p className="text-gray-500 text-[11px] mt-0.5">
                    Sends HTML booking confirmations and estimate intake copies to customers.
                  </p>
                </div>
                <span className="text-gray-400 text-[11px] font-mono">RESEND_API_KEY / SMTP_HOST</span>
              </div>

              {/* Google Reviews */}
              <div className="py-3 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-gray-900">Google Reviews Sync</span>
                    <span className="rounded bg-gray-100 text-gray-700 px-1.5 py-0.5 text-[10px] font-semibold">
                      Mode: {(settingsData?.readiness as { integrations?: { googleReviews?: { mode?: string } } })?.integrations?.googleReviews?.mode || "simulated"}
                    </span>
                  </div>
                  <p className="text-gray-500 text-[11px] mt-0.5">
                    Google Places API cache (1-hr TTL). Falls back to CMS testimonials when unconfigured.
                  </p>
                </div>
                <span className="text-gray-400 text-[11px] font-mono">GOOGLE_PLACES_API_KEY</span>
              </div>

              {/* CRM Dispatch */}
              <div className="py-3 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-gray-900">CRM Dispatch (HubSpot / Webhook)</span>
                    <span className="rounded bg-blue-50 text-blue-700 px-1.5 py-0.5 text-[10px] font-semibold">
                      Optional
                    </span>
                  </div>
                  <p className="text-gray-500 text-[11px] mt-0.5">
                    Dispatches new leads to HubSpot CRM or webhook.
                  </p>
                </div>
                <span className="text-gray-400 text-[11px] font-mono">HUBSPOT_ACCESS_TOKEN</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* MODAL: RESCHEDULE APPOINTMENT */}
      {/* ============================================================= */}
      {rescheduleModalOpen && selectedApt && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-md w-full space-y-4 text-xs">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-base font-bold text-gray-900 font-serif">
                Reschedule #APT-{selectedApt.id.slice(0, 8)}
              </h3>
              <button
                type="button"
                onClick={() => setRescheduleModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 font-bold text-base"
              >
                ×
              </button>
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">New Date *</label>
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full rounded border border-gray-300 p-2 focus:border-[#015335] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">New Time Slot (America/New_York) *</label>
              <select
                value={newSlot}
                onChange={(e) => setNewSlot(e.target.value)}
                className="w-full rounded border border-gray-300 bg-white p-2 focus:border-[#015335] focus:outline-none"
              >
                {["09:00 AM", "10:00 AM", "11:00 AM", "01:00 PM", "02:00 PM", "03:00 PM", "04:00 PM"].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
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
                disabled={rescheduling || !newDate}
                className="rounded bg-[#015335] px-4 py-1.5 font-semibold text-white hover:bg-[#013f28] disabled:opacity-50"
              >
                {rescheduling ? "Rescheduling..." : "Confirm Reschedule"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* MODAL: PROMOTE Q&A TO FAQ */}
      {/* ============================================================= */}
      {faqModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-lg w-full space-y-4 text-xs">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="text-base font-bold text-gray-900 font-serif">Review Q&A for FAQ Pipeline</h3>
              <button
                type="button"
                onClick={() => setFaqModalOpen(false)}
                className="text-gray-400 hover:text-gray-700 font-bold text-base"
              >
                ×
              </button>
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">Customer Question *</label>
              <input
                type="text"
                value={faqQuestion}
                onChange={(e) => setFaqQuestion(e.target.value)}
                placeholder="e.g. Which flooring is best for high moisture kitchens?"
                className="w-full rounded border border-gray-300 p-2 focus:border-[#015335] focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">Approved Answer *</label>
              <textarea
                rows={4}
                value={faqAnswer}
                onChange={(e) => setFaqAnswer(e.target.value)}
                placeholder="Verified answer using published KFD guidelines..."
                className="w-full rounded border border-gray-300 p-2 focus:border-[#015335] focus:outline-none resize-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">Category</label>
              <select
                value={faqCategory}
                onChange={(e) => setFaqCategory(e.target.value)}
                className="w-full rounded border border-gray-300 bg-white p-2 focus:border-[#015335] focus:outline-none"
              >
                <option value="flooring">Flooring</option>
                <option value="countertops">Countertops</option>
                <option value="cabinets">Cabinets & Storage</option>
                <option value="remodel">Kitchen Remodeling</option>
                <option value="estimates">Estimates & Showroom</option>
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => setFaqModalOpen(false)}
                className="rounded border border-gray-300 px-3 py-1.5 text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveFaq}
                disabled={savingFaq || !faqQuestion.trim() || !faqAnswer.trim()}
                className="rounded bg-[#015335] px-4 py-1.5 font-semibold text-white hover:bg-[#013f28] disabled:opacity-50"
              >
                {savingFaq ? "Saving..." : "Save to FAQ Review Pipeline"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
