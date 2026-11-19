"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AssistantEstimateTab } from "./AssistantEstimateTab";
import { AssistantBookingTab } from "./AssistantBookingTab";
import {
  AssistantChatResponse,
  AssistantMessage,
} from "@/lib/assistant/types";
import { cn } from "@/lib/cn";

interface AssistantChatModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentPath?: string;
  triggerEstimateService?: string;
}

const INITIAL_MESSAGES: AssistantMessage[] = [
  {
    id: "welcome-1",
    role: "assistant",
    content:
      "Hi! I'm your Project Assistant. How can I help with your kitchen, flooring, or bathroom project today?",
    createdAt: 1,
    suggestedActions: [
      "Explore flooring",
      "Compare countertops",
      "Request an estimate",
      "Talk to our team",
    ],
  },
];

export function AssistantChatModal({
  isOpen,
  onClose,
  currentPath = "/",
  triggerEstimateService,
}: AssistantChatModalProps) {
  const [activeTab, setActiveTab] = useState<"chat" | "estimate" | "booking">("chat");
  const [messages, setMessages] = useState<AssistantMessage[]>(INITIAL_MESSAGES);
  const [inputText, setInputText] = useState("");
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      return sessionStorage.getItem("kfd_assistant_conv_id");
    }
    return null;
  });
  const [isStaffTakeover, setIsStaffTakeover] = useState(false);
  const [handoffState, setHandoffState] = useState<"none" | "waiting" | "assigned" | "active">("none");
  const [assignedStaff, setAssignedStaff] = useState<string | null>(null);
  const [operatingMode, setOperatingMode] = useState<string>("live");
  const [showScrollDownPill, setShowScrollDownPill] = useState(false);
  const [sessionToken] = useState(() => {
    if (typeof window !== "undefined") {
      let stored = sessionStorage.getItem("kfd_assistant_session");
      if (!stored) {
        stored = "sess_" + Math.random().toString(36).slice(2) + "_" + Date.now();
        sessionStorage.setItem("kfd_assistant_session", stored);
      }
      return stored;
    }
    return "sess_default";
  });

  // Synchronous lock to prevent concurrent or repeat submissions
  const isSubmittingRef = useRef(false);
  const restoredHistoryRef = useRef(false);

  // Callback modal inline state
  const [showCallbackModal, setShowCallbackModal] = useState(false);
  const [cbName, setCbName] = useState("");
  const [cbPhone, setCbPhone] = useState("");
  const [cbTime, setCbTime] = useState("As soon as possible");
  const [cbSubmitting, setCbSubmitting] = useState(false);
  const [cbStatus, setCbStatus] = useState<string | null>(null);

  const [estimateContext, setEstimateContext] = useState<{
    service: string;
    notes?: string;
  }>({
    service: triggerEstimateService || "other",
    notes: "I would like to request a project estimate.",
  });

  // Adjust state during render when triggerEstimateService prop changes
  const [prevTrigger, setPrevTrigger] = useState(triggerEstimateService);
  if (triggerEstimateService && triggerEstimateService !== prevTrigger) {
    setPrevTrigger(triggerEstimateService);
    setEstimateContext({
      service: triggerEstimateService,
      notes: `Requesting an estimate for ${triggerEstimateService}.`,
    });
    setActiveTab("estimate");
  }

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const lastMessageTimeRef = useRef<number>(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  function handleContainerScroll() {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distanceToBottom < 90;
    isNearBottomRef.current = near;
    if (near) {
      setShowScrollDownPill(false);
    }
  }

  function scrollToBottom() {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    setShowScrollDownPill(false);
    isNearBottomRef.current = true;
  }

  // Focus input when opened
  useEffect(() => {
    if (isOpen && activeTab === "chat") {
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isOpen, activeTab]);

  // Keyboard Escape listener
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Restore conversation history on initial mount or page refresh
  useEffect(() => {
    if (!conversationId || restoredHistoryRef.current) return;
    restoredHistoryRef.current = true;

    fetch(
      `/api/assistant/chat?conversationId=${encodeURIComponent(conversationId)}&sessionToken=${encodeURIComponent(sessionToken)}`,
    )
      .then((r) => r.json())
      .then((data) => {
        if (data.ok && Array.isArray(data.messages) && data.messages.length > 0) {
          const welcome = INITIAL_MESSAGES[0];
          const hasWelcome = data.messages.some(
            (m: AssistantMessage) => m.role === "assistant" && m.content === welcome.content,
          );
          const combined = hasWelcome ? data.messages : [welcome, ...data.messages];

          const seen = new Set<string>();
          const deduped: AssistantMessage[] = [];
          for (const m of combined) {
            if (!seen.has(m.id)) {
              seen.add(m.id);
              deduped.push(m);
            }
          }
          setMessages(deduped);
          const newest = Math.max(...deduped.map((m) => Number(m.createdAt) || 0));
          if (newest > 0) lastMessageTimeRef.current = newest;
          setTimeout(scrollToBottom, 100);
        }
      })
      .catch(() => {});
  }, [conversationId, sessionToken]);

  // Periodic polling for staff replies and takeover updates (< 3s latency)
  useEffect(() => {
    if (!isOpen || !conversationId) return;

    let active = true;
    const poll = async () => {
      try {
        const afterParam = lastMessageTimeRef.current ? `&after=${lastMessageTimeRef.current}` : "";
        const res = await fetch(
          `/api/assistant/chat?conversationId=${conversationId}&sessionToken=${encodeURIComponent(sessionToken)}${afterParam}`,
        );
        if (!active || !res.ok) return;
        const data = await res.json();
        if (data.ok) {
          setIsStaffTakeover(Boolean(data.isStaffTakeover));
          if (data.handoffState) setHandoffState(data.handoffState);
          if (data.assignedStaff) setAssignedStaff(data.assignedStaff);
          if (data.mode) setOperatingMode(data.mode);

          if (Array.isArray(data.messages) && data.messages.length > 0) {
            setMessages((prev) => {
              const next = [...prev];
              let changed = false;

              for (const serverMsg of data.messages) {
                // 1. Is this server message already in our state by exact ID?
                const exactIdx = next.findIndex((m) => m.id === serverMsg.id);
                if (exactIdx !== -1) {
                  continue;
                }

                // 2. Is this server user message matching our in-flight optimistic message?
                const optimisticIdx = next.findIndex(
                  (m) =>
                    (m.id.startsWith("cmsg_") || m.clientMessageId) &&
                    m.role === serverMsg.role &&
                    m.content.trim() === serverMsg.content.trim(),
                );
                if (optimisticIdx !== -1) {
                  next[optimisticIdx] = {
                    ...serverMsg,
                    clientMessageId: next[optimisticIdx].clientMessageId,
                  };
                  changed = true;
                  continue;
                }

                // 3. Is this an assistant reply with identical content within a 30s window?
                const duplicateAssistantIdx = next.findIndex(
                  (m) =>
                    m.role === "assistant" &&
                    serverMsg.role === "assistant" &&
                    m.content.trim() === serverMsg.content.trim() &&
                    Math.abs((Number(m.createdAt) || 0) - (Number(serverMsg.createdAt) || 0)) < 30000,
                );
                if (duplicateAssistantIdx !== -1) {
                  next[duplicateAssistantIdx] = serverMsg;
                  changed = true;
                  continue;
                }

                // 4. Truly a new message
                next.push(serverMsg);
                changed = true;
              }

              if (!changed) return prev;

              // Ensure deduplication by id
              const seen = new Set<string>();
              const deduped: AssistantMessage[] = [];
              for (const m of next) {
                if (!seen.has(m.id)) {
                  seen.add(m.id);
                  deduped.push(m);
                }
              }

              const newestTime = Math.max(...deduped.map((m) => Number(m.createdAt) || 0));
              if (newestTime > lastMessageTimeRef.current) {
                lastMessageTimeRef.current = newestTime;
              }
              return deduped;
            });

            if (isNearBottomRef.current) {
              setTimeout(scrollToBottom, 50);
            } else {
              setShowScrollDownPill(true);
            }
          }
        }
      } catch {
        // Silent poll error
      }
    };

    const interval = setInterval(poll, 1500);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isOpen, conversationId, sessionToken]);

  async function handleSendMessage(textToSend?: string) {
    if (isSubmittingRef.current) return;
    const query = (textToSend || inputText).trim();
    if (!query) return;

    // Check if user clicked callback action shortcut
    if (query.toLowerCase() === "request a callback" || query.toLowerCase() === "schedule a callback") {
      setShowCallbackModal(true);
      return;
    }

    // Check if user clicked book action
    if (query.toLowerCase().includes("book showroom") || query.toLowerCase().includes("book in-home") || query.toLowerCase() === "book an appointment") {
      setActiveTab("booking");
      return;
    }

    isSubmittingRef.current = true;
    setInputText("");
    setLoading(true);

    // Generate unique ID for this client message submission
    const clientMsgId = `cmsg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    const userMessage: AssistantMessage = {
      id: clientMsgId,
      clientMessageId: clientMsgId,
      role: "user",
      content: query,
      createdAt: Date.now(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setTimeout(scrollToBottom, 50);

    try {
      const res = await fetch("/api/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: query,
          clientMessageId: clientMsgId,
          conversationId: conversationId || undefined,
          sessionToken,
          currentPath,
          history: messages.map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      const data = (await res.json()) as AssistantChatResponse;

      if (data.conversationId) {
        setConversationId(data.conversationId);
        if (typeof window !== "undefined") {
          sessionStorage.setItem("kfd_assistant_conv_id", data.conversationId);
        }
      }
      if (data.isStaffTakeover) {
        setIsStaffTakeover(true);
      }

      const assistantId = data.assistantMessageId || `asst_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const assistantContent = data.reply || (data.error ?? "I'm having trouble responding right now.");

      setMessages((prev) => {
        // 1. Update the optimistic user message with confirmed DB ID
        const updated = prev.map((m) => {
          if (m.id === clientMsgId || m.clientMessageId === clientMsgId) {
            return {
              ...m,
              id: data.userMessageId || m.id,
              clientMessageId: clientMsgId,
            };
          }
          return m;
        });

        // 2. Check if assistant message is already present (e.g. from rapid polling update)
        const alreadyHasAssistant = updated.some(
          (m) =>
            m.id === assistantId ||
            (m.role === "assistant" &&
              m.content.trim() === assistantContent.trim() &&
              Math.abs((Number(m.createdAt) || 0) - Date.now()) < 15000),
        );

        if (alreadyHasAssistant) {
          return updated;
        }

        const assistantMessage: AssistantMessage = {
          id: assistantId,
          role: "assistant",
          content: assistantContent,
          createdAt: Date.now(),
          links: data.links,
          suggestedActions: data.suggestedActions,
          estimateAction: data.estimateAction,
          bookingAction: data.bookingAction,
        };

        return [...updated, assistantMessage];
      });

      if (data.estimateAction) {
        setEstimateContext({
          service: data.estimateAction.service,
          notes: data.estimateAction.notes,
        });
      }
      setTimeout(scrollToBottom, 50);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: "assistant",
          content: "Sorry, I lost connection to the showroom server. Please call us directly at (860) 757-3330.",
          createdAt: Date.now(),
        },
      ]);
      setTimeout(scrollToBottom, 50);
    } finally {
      isSubmittingRef.current = false;
      setLoading(false);
    }
  }

  async function handleCallbackSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!cbName.trim() || !cbPhone.trim()) return;

    setCbSubmitting(true);
    setCbStatus(null);

    try {
      const res = await fetch("/api/assistant/callback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: conversationId || undefined,
          customerName: cbName.trim(),
          phone: cbPhone.trim(),
          preferredTime: cbTime,
        }),
      });

      const data = await res.json();
      if (data.ok) {
        setCbStatus("Request sent! Our team will contact you promptly.");
        setTimeout(() => {
          setShowCallbackModal(false);
          setCbStatus(null);
          setCbName("");
          setCbPhone("");
          // Refresh conversation
          if (conversationId) {
            fetch(`/api/assistant/chat?conversationId=${conversationId}&sessionToken=${encodeURIComponent(sessionToken)}`)
              .then((r) => r.json())
              .then((d) => {
                if (d.ok && d.messages) setMessages(d.messages);
              });
          }
        }, 1800);
      } else {
        setCbStatus(data.error || "Failed to submit request.");
      }
    } catch {
      setCbStatus("Network error submitting callback request.");
    } finally {
      setCbSubmitting(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isSubmittingRef.current && !loading && inputText.trim()) {
        handleSendMessage();
      }
    }
  }

  return (
    <div
      id="assistant-chat-panel"
      role="dialog"
      aria-modal="true"
      aria-label="Kitchen & Flooring Depot Project Assistant"
      ref={dialogRef}
      className={cn(
        "fixed z-50 overflow-hidden bg-white shadow-2xl transition-all duration-300 ease-out border border-neutral-200/90 flex flex-col",
        "inset-x-0 bottom-0 top-16 rounded-t-2xl sm:inset-auto sm:bottom-22 sm:right-6 sm:top-auto sm:h-[620px] sm:w-[460px] sm:rounded-2xl",
        !isOpen && "hidden pointer-events-none",
      )}
    >
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-neutral-200 bg-white px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#028051] text-white font-serif font-bold text-xs tracking-tight">
            KF
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold text-gray-900 font-serif leading-none">
                Project Assistant
              </span>
              <span className="inline-flex items-center rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-[#028051] ring-1 ring-inset ring-emerald-600/20">
                {handoffState === "active" || isStaffTakeover
                  ? "Live Staff"
                  : handoffState === "assigned"
                    ? "Staff Assigned"
                    : handoffState === "waiting"
                      ? "Awaiting Staff"
                      : operatingMode === "live"
                        ? "AI Assistant (Live)"
                        : "Project Assistant"}
              </span>
            </div>
            <p className="text-[11px] text-gray-500 leading-tight">
              {handoffState === "active" || isStaffTakeover
                ? `Showroom Specialist ${assignedStaff || "Team"} connected live`
                : handoffState === "assigned"
                  ? `Specialist ${assignedStaff} assigned • Joining shortly`
                  : handoffState === "waiting"
                    ? "Waiting for showroom staff to join..."
                    : "Kitchen & Flooring Depot • Newington, CT"}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close Project Assistant"
          className="rounded-lg p-1.5 text-gray-400 hover:bg-neutral-100 hover:text-gray-700 focus-visible:outline-2 focus-visible:outline-[#028051] transition-colors cursor-pointer"
        >
          <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
            <path
              fillRule="evenodd"
              d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
              clipRule="evenodd"
            />
          </svg>
        </button>
      </div>

      {/* Mode / Tabs Strip */}
      <div className="flex items-center justify-between border-b border-neutral-100 bg-neutral-50/70 px-4 py-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab("chat")}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
              activeTab === "chat"
                ? "bg-white text-[#028051] font-semibold shadow-xs border border-neutral-200/80"
                : "text-gray-600 hover:text-gray-900",
            )}
          >
            Chat
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("estimate")}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
              activeTab === "estimate"
                ? "bg-white text-[#028051] font-semibold shadow-xs border border-neutral-200/80"
                : "text-gray-600 hover:text-gray-900",
            )}
          >
            Estimate
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("booking")}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
              activeTab === "booking"
                ? "bg-white text-[#028051] font-semibold shadow-xs border border-neutral-200/80"
                : "text-gray-600 hover:text-gray-900",
            )}
          >
            Book Visit
          </button>
        </div>

        {activeTab === "chat" && (
          <button
            type="button"
            onClick={() => setActiveTab("estimate")}
            className="text-[11px] font-semibold text-[#028051] hover:underline cursor-pointer flex items-center gap-1"
          >
            <span>Free Estimate</span>
            <span>→</span>
          </button>
        )}
      </div>

      {/* Tab 1: Chat View */}
      {activeTab === "chat" && (
        <>
          {/* Customer Trust Strip */}
          <div className="border-b border-emerald-900/10 bg-emerald-50/60 px-4 py-1.5 text-center text-[11px] text-[#028051] font-medium">
            {handoffState === "active" || isStaffTakeover ? (
              <span className="font-semibold text-emerald-800">
                ● Live Staff Active — Chatting directly with showroom team
              </span>
            ) : handoffState === "assigned" ? (
              <span className="font-semibold text-emerald-800">
                ● Showroom specialist assigned — Connecting shortly
              </span>
            ) : handoffState === "waiting" ? (
              <span className="font-semibold text-amber-800">
                ⏳ Team notified — Waiting for showroom staff to join
              </span>
            ) : (
              "Verified design guidance & free in-store estimates"
            )}
          </div>

          {/* Messages list */}
          <div
            ref={scrollContainerRef}
            onScroll={handleContainerScroll}
            className="relative flex-1 overflow-y-auto px-4 py-3 sm:px-5 space-y-3.5 bg-neutral-50/40"
          >
            {showScrollDownPill && (
              <div className="sticky top-2 z-20 flex justify-center pointer-events-none">
                <button
                  type="button"
                  onClick={scrollToBottom}
                  className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-[#028051] text-white px-3 py-1 text-xs font-semibold shadow-lg hover:bg-[#016641] transition-all cursor-pointer animate-bounce"
                >
                  <span>New messages</span>
                  <span>↓</span>
                </button>
              </div>
            )}
            {messages.map((msg, idx) => {
              const isUser = msg.role === "user";
              const isStaff = msg.role === "staff";

              return (
                <div
                  key={msg.id}
                  className={cn(
                    "flex flex-col animate-fade-in",
                    isUser ? "items-end" : "items-start",
                  )}
                >
                  {/* Sender attribution */}
                  {isStaff && (
                    <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded-full">
                      <span>Showroom Specialist: {msg.staffName || "Staff"}</span>
                    </div>
                  )}

                  <div
                    className={cn(
                      "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed shadow-xs",
                      isUser
                        ? "bg-[#028051] text-white rounded-br-xs"
                        : isStaff
                          ? "bg-emerald-50 text-emerald-950 border border-emerald-300 rounded-bl-xs"
                          : "bg-white text-gray-800 border border-neutral-200/80 rounded-bl-xs",
                    )}
                  >
                    <div className="whitespace-pre-wrap">{msg.content}</div>

                    {/* Links */}
                    {msg.links && msg.links.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-neutral-200/60 flex flex-wrap gap-1.5">
                        {msg.links.map((link, lIdx) => (
                          <Link
                            key={lIdx}
                            href={link.href}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#028051] bg-emerald-50/80 hover:bg-emerald-100/80 px-2 py-1 rounded transition-colors"
                          >
                            <span>{link.label}</span>
                            <span className="text-[10px]">↗</span>
                          </Link>
                        ))}
                      </div>
                    )}

                    {/* Estimate Action Trigger */}
                    {msg.estimateAction && (
                      <div className="mt-2.5 pt-2 border-t border-neutral-200/60">
                        <button
                          type="button"
                          onClick={() => {
                            if (msg.estimateAction) {
                              setEstimateContext({
                                service: msg.estimateAction.service,
                                notes: msg.estimateAction.notes,
                              });
                              setActiveTab("estimate");
                            }
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#028051] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#016641] transition-colors shadow-xs cursor-pointer"
                        >
                          <span>{msg.estimateAction.label}</span>
                          <span>→</span>
                        </button>
                      </div>
                    )}

                    {/* In-Chat Booking: Available Slots in America/New_York Time */}
                    {msg.bookingAction?.availableSlots && msg.bookingAction.availableSlots.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-neutral-200/60">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-gray-700 mb-1.5">
                          <span>Select Open Time Slot:</span>
                          <span className="text-[10px] text-gray-400 font-normal">America/New_York (ET)</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.bookingAction.availableSlots.map((slot) => (
                            <button
                              key={slot}
                              type="button"
                              onClick={() => handleSendMessage(`I would like ${slot}`)}
                              className="rounded-lg border border-[#028051] bg-emerald-50/70 hover:bg-[#028051] hover:text-white px-2.5 py-1 text-xs font-semibold text-[#028051] transition-all cursor-pointer shadow-2xs"
                            >
                              {slot}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* In-Chat Booking: Explicit Confirm Button */}
                    {msg.bookingAction?.step === "confirm_booking" && (
                      <div className="mt-2.5 pt-2 border-t border-neutral-200/60">
                        <button
                          type="button"
                          onClick={() => handleSendMessage("Confirm & Book Appointment")}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#028051] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#016641] transition-colors shadow-xs cursor-pointer"
                        >
                          <span>Confirm & Book Appointment</span>
                          <span>→</span>
                        </button>
                      </div>
                    )}

                    {/* In-Chat Booking: Confirmed Reference Code */}
                    {msg.bookingAction?.step === "confirmed" && msg.bookingAction.confirmationCode && (
                      <div className="mt-2.5 rounded-lg bg-emerald-100/70 border border-emerald-300 p-2.5 text-center text-xs space-y-1">
                        <div className="font-semibold text-emerald-900">Appointment Registered!</div>
                        <div className="font-mono font-bold text-[#028051] text-sm">
                          {msg.bookingAction.confirmationCode}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Quick Actions (shown on welcome greeting or when prompted) */}
                  {(idx === 0 || (idx === messages.length - 1 && msg.suggestedActions && msg.suggestedActions.length > 0 && !msg.bookingAction?.availableSlots)) && msg.suggestedActions && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 max-w-[90%]">
                      {msg.suggestedActions.map((action, aIdx) => (
                        <button
                          key={aIdx}
                          type="button"
                          onClick={() => handleSendMessage(action)}
                          className="rounded-full border border-neutral-300 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:border-[#028051] hover:text-[#028051] hover:bg-emerald-50/50 transition-colors shadow-xs cursor-pointer"
                        >
                          {action}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-gray-500 py-1">
                <div className="flex gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#028051] animate-bounce" />
                  <span className="h-1.5 w-1.5 rounded-full bg-[#028051] animate-bounce [animation-delay:0.2s]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-[#028051] animate-bounce [animation-delay:0.4s]" />
                </div>
                <span>Checking verified showroom details...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Bottom Chat Input */}
          <div className="border-t border-neutral-200 bg-white p-3 sm:p-3.5">
            <div className="relative flex items-center">
              <input
                ref={inputRef}
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={isStaffTakeover ? "Reply to showroom staff..." : "Ask about flooring, countertops, cabinets..."}
                maxLength={500}
                disabled={loading}
                className="w-full rounded-xl border border-neutral-300 bg-neutral-50/50 py-2.5 pl-3.5 pr-10 text-xs sm:text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#028051] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#028051] transition-all"
              />
              <button
                type="button"
                onClick={() => {
                  if (!isSubmittingRef.current && !loading && inputText.trim()) {
                    handleSendMessage();
                  }
                }}
                disabled={!inputText.trim() || loading}
                aria-label="Send message"
                className="absolute right-1.5 flex h-7 w-7 items-center justify-center rounded-lg bg-[#028051] text-white hover:bg-[#016641] disabled:opacity-40 disabled:hover:bg-[#028051] transition-all cursor-pointer"
              >
                <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
                  <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
                </svg>
              </button>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[10px] text-gray-400 px-1">
              <span>Or call <a href="tel:+18607573330" className="text-gray-600 font-medium hover:underline">(860) 757-3330</a></span>
              <button
                type="button"
                onClick={() => setShowCallbackModal(true)}
                className="text-[#028051] hover:underline font-medium"
              >
                Request a Callback
              </button>
            </div>
          </div>
        </>
      )}

      {/* Tab 2: Estimate View */}
      {activeTab === "estimate" && (
        <AssistantEstimateTab
          conversationId={conversationId || undefined}
          initialService={estimateContext.service}
          initialNotes={estimateContext.notes}
          onBackToChat={() => setActiveTab("chat")}
          onSuccess={() => {}}
        />
      )}

      {/* Tab 3: Booking View */}
      {activeTab === "booking" && (
        <AssistantBookingTab
          conversationId={conversationId || undefined}
          onBackToChat={() => setActiveTab("chat")}
        />
      )}

      {/* Modal: Inline Callback Request */}
      {showCallbackModal && (
        <div className="absolute inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl p-5 max-w-sm w-full animate-fade-in border border-gray-200">
            <div className="flex items-center justify-between border-b pb-2 mb-3">
              <h4 className="text-sm font-bold text-gray-900 font-serif">Request a Team Callback</h4>
              <button
                type="button"
                onClick={() => setShowCallbackModal(false)}
                className="text-gray-400 hover:text-gray-700 font-bold"
              >
                ×
              </button>
            </div>

            {cbStatus ? (
              <p className="text-xs text-[#028051] font-semibold text-center py-4">{cbStatus}</p>
            ) : (
              <form onSubmit={handleCallbackSubmit} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-0.5">Your Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. John Miller"
                    value={cbName}
                    onChange={(e) => setCbName(e.target.value)}
                    className="w-full rounded border border-gray-300 px-2.5 py-1.5 text-xs focus:border-[#028051] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-0.5">Phone Number *</label>
                  <input
                    type="tel"
                    required
                    placeholder="(860) 555-0199"
                    value={cbPhone}
                    onChange={(e) => setCbPhone(e.target.value)}
                    className="w-full rounded border border-gray-300 px-2.5 py-1.5 text-xs focus:border-[#028051] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 mb-0.5">Preferred Time</label>
                  <select
                    value={cbTime}
                    onChange={(e) => setCbTime(e.target.value)}
                    className="w-full rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs focus:border-[#028051] focus:outline-none"
                  >
                    <option value="As soon as possible">As soon as possible</option>
                    <option value="Morning (9:00 AM - 12:00 PM ET)">Morning (9:00 AM - 12:00 PM ET)</option>
                    <option value="Afternoon (12:00 PM - 3:00 PM ET)">Afternoon (12:00 PM - 3:00 PM ET)</option>
                    <option value="Late Afternoon (3:00 PM - 6:00 PM ET)">Late Afternoon (3:00 PM - 6:00 PM ET)</option>
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={cbSubmitting}
                  className="w-full rounded bg-[#028051] py-2 text-xs font-semibold text-white hover:bg-[#016641] disabled:opacity-50 transition-colors"
                >
                  {cbSubmitting ? "Submitting..." : "Submit Callback Request"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
