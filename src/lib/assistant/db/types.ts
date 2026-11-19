export type ConversationStatus = "active" | "needs_staff" | "staff_takeover" | "closed";
export type MessageSender = "user" | "assistant" | "staff";
export type CallbackStatus = "requested" | "contacted" | "completed" | "pending" | "assigned" | "in_progress" | "cancelled";
export type HandoffStatus = "active" | "ended";
export type AppointmentServiceType = "showroom_visit" | "in_home_measurement";
export type AppointmentStatus = "confirmed" | "pending_confirmation" | "rescheduled" | "cancelled" | "rejected";
export type FaqReviewStatus = "pending" | "approved" | "rejected";

export interface ConversationRecord {
  id: string;
  sessionToken: string;
  channel: string;
  status: ConversationStatus;
  projectSummary: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  sender: MessageSender;
  staffName?: string;
  content: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface EnquiryLinkRecord {
  id: string;
  conversationId: string;
  enquiryId: string;
  createdAt: string;
}

export interface CallbackRequestRecord {
  id: string;
  conversationId: string;
  customerName: string;
  phone: string;
  email?: string;
  preferredTime?: string;
  notes?: string;
  projectSummary?: string;
  status: CallbackStatus;
  assignedTo?: string;
  staffNotes?: string;
  notificationStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffHandoffRecord {
  id: string;
  conversationId: string;
  staffUserId: string;
  staffName: string;
  status: HandoffStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AvailabilityRecord {
  id: string;
  dayOfWeek: number; // 0 = Sunday, 1 = Monday, ... 6 = Saturday
  startTime: string; // "09:00"
  endTime: string; // "17:00"
  slotDurationMins: number; // 60
  serviceType: string; // "all" | "showroom_visit" | "in_home_measurement"
  capacity: number; // default 1
  isActive: boolean;
  createdAt: string;
}

export interface AppointmentRecord {
  id: string;
  conversationId?: string;
  serviceType: AppointmentServiceType;
  appointmentDate: string; // "YYYY-MM-DD"
  slotTime: string; // "10:00 AM" (Newington local time, America/New_York)
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerAddress?: string;
  status: AppointmentStatus;
  calendarEventId?: string;
  calendarSyncStatus?: "succeeded" | "simulated" | "pending" | "failed" | "unknown" | "not_configured";
  notificationStatus?: string;
  idempotencyKey?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewedFaqRecord {
  id: string;
  conversationId?: string;
  question: string;
  answer: string;
  category: string;
  status: FaqReviewStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface ActionRecord {
  idempotencyKey: string;
  actionType: string;
  status: "pending" | "succeeded" | "failed" | "unknown";
  provider: string;
  providerId?: string;
  requestHash?: string;
  responsePayload?: unknown;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ModuleSyncStatus {
  modulePath: string;
  status: "synced" | "failed" | "pending" | "unpublished" | "deleted";
  chunkCount: number;
  errorMessage?: string;
  lastAttemptAt: string;
  lastSyncedAt?: string;
}

export interface AssistantAnalytics {
  totalConversations: number;
  eligibleConversations: number;
  convertedConversations: number; // Unique conversations with at least one qualifying conversion
  conversionRatePercent: number; // (convertedConversations / eligibleConversations) * 100
  activeConversations: number;
  takeoverConversations: number;
  totalLeads: number; // Sum of non-cancelled qualifying actions
  totalEnquiries: number;
  totalCallbacks: number;
  totalAppointments: number;
  appointmentBreakdown?: {
    confirmed: number;
    pendingConfirmation: number;
    cancelled: number;
    rejected: number;
  };
  totalHandoffs?: number;
  topQuestions: Array<{ topic: string; count: number }>;
  timeWindow?: string;
  formula?: string;
  qualifyingEventsNote?: string;
}

export interface StorageDiagnostics {
  engine: "postgresql" | "local_file_fallback";
  databaseConfigured: boolean;
  postgresReachable: boolean;
  migrationsApplied: boolean;
  activeStorageTarget: string;
  missingItems: string[];
}

export interface UsageRecord {
  id: string;
  requestId: string;
  conversationId: string;
  provider: string;
  model: string;
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  isUsageUnknown: boolean;
  pricingInputRate: number;
  pricingCachedRate: number;
  pricingOutputRate: number;
  estimatedCostUsd: number;
  reservedCostUsd: number;
  status: "reserved" | "completed" | "failed";
  createdAt: string;
}

export interface AssistantBudgetStatus {
  enabled: boolean;
  monthlyBudgetUsd: number;
  currentMonthSpendUsd: number;
  currentMonthReservedUsd: number;
  currentMonthTotalCommittedUsd: number;
  percentUsed: number;
  isLimitReached: boolean;
  isWarning80: boolean;
  alertLevel: "normal" | "warning_80" | "exceeded_100";
  todaySpendUsd: number;
  totalConversationsToday: number;
  totalConversationsMonth: number;
  avgCostPerConversationUsd: number;
  totalInquiriesToday: number;
  totalInquiriesMonth: number;
  costPerInquiryUsd: number;
  model: string;
  pricing: {
    standardInputPerM: number;
    cachedInputPerM: number;
    outputPerM: number;
  };
}
