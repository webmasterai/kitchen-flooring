export type AssistantMessageRole = "user" | "assistant" | "system" | "staff";

export type AssistantLink = {
  label: string;
  href: string;
  description?: string;
};

export type EstimateAction = {
  service: string;
  label: string;
  notes?: string;
};

export type BookingActionStep =
  | "select_service"
  | "select_slot"
  | "collect_details"
  | "confirm_booking"
  | "confirmed";

export type BookingAction = {
  step: BookingActionStep;
  serviceType?: "showroom_visit" | "in_home_measurement";
  date?: string; // YYYY-MM-DD
  slotTime?: string; // e.g. "10:00 AM" (America/New_York)
  availableSlots?: string[];
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  customerAddress?: string;
  notes?: string;
  confirmationCode?: string;
  appointmentId?: string;
};

export type AssistantMessage = {
  id: string;
  role: AssistantMessageRole;
  content: string;
  createdAt: number | string;
  clientMessageId?: string;
  links?: AssistantLink[];
  suggestedActions?: string[];
  estimateAction?: EstimateAction;
  bookingAction?: BookingAction;
  staffName?: string;
};

export type AssistantChatRequest = {
  message: string;
  conversationId?: string;
  sessionToken?: string;
  clientMessageId?: string;
  requestId?: string;
  history?: Array<{ role: AssistantMessageRole; content: string; staffName?: string; bookingAction?: BookingAction }>;
  currentPath?: string;
  bookingState?: Partial<BookingAction>;
};

export type AssistantChatResponse = {
  ok: boolean;
  reply: string;
  conversationId?: string;
  sessionToken?: string;
  status?: "active" | "needs_staff" | "staff_takeover" | "closed";
  mode: "mock" | "live";
  provider: string;
  clientMessageId?: string;
  requestId?: string;
  userMessageId?: string;
  assistantMessageId?: string;
  links?: AssistantLink[];
  suggestedActions?: string[];
  estimateAction?: EstimateAction;
  bookingAction?: BookingAction;
  sourcesUsed?: Array<{ title: string; urlPath: string; sourceType: string }>;
  usage?: {
    inputTokens: number | null;
    cachedInputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
    isUsageUnknown: boolean;
  };
  estimatedCostUsd?: number | null;
  error?: string;
  isStaffTakeover?: boolean;
};

export interface PrivatePhotoUpload {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  uploadedAt: string;
}
