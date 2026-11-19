import { siteConfig } from "@/lib/content";
import { assistantDb } from "./db";
import {
  getShowroomCallLink,
  extractPhoneNumber,
  isWithinShowroomHours,
} from "./config";
export { getShowroomCallLink };
import { sendStaffUrgentAlert } from "./integrations";
import {
  AssistantChatResponse,
  AssistantLink,
  AssistantMessageRole,
  BookingAction,
  EstimateAction,
} from "./types";

/**
 * Deterministic Mock & Conversational Booking Engine:
 * - Guided Product Recommendations (Room -> Style -> Budget -> Dimensions -> Materials)
 * - Recognizes booking intent from typed messages at any point in the conversation
 * - Reuses known project details from conversation memory
 * - Asks ONLY for missing booking information
 * - Fetches real available slots in America/New_York (Newington local time, ET)
 * - Shows an appointment summary and requires explicit confirmation
 * - Reserves slots atomically via assistantDb
 * - Strict guardrails: Never invent prices, live inventory, warranties, or exact timelines.
 */

export interface ConversationState {
  service: string;
  room?: string;
  style?: string;
  budget?: string;
  statedBudget?: string;
  location?: string;
  timeline?: string;
  dimensions?: string;
  priority?: string;
  isComplaint?: boolean;
  isOffTopic?: boolean;

  // Conversational Booking State
  bookingIntent?: boolean;
  serviceType?: "showroom_visit" | "in_home_measurement";
  appointmentDate?: string; // YYYY-MM-DD
  slotTime?: string; // e.g. "10:00 AM"
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  customerAddress?: string;
  isConfirmation?: boolean;
}

export interface MatchResult {
  reply: string;
  links: AssistantLink[];
  suggestedActions: string[];
  estimateAction?: EstimateAction;
  bookingAction?: BookingAction;
  summary?: string;
}

export async function generateDeterministicReply(
  query: string,
  history?: Array<{ role: AssistantMessageRole; content: string; bookingAction?: BookingAction }>,
  conversationId?: string,
): Promise<AssistantChatResponse> {
  const normalized = query.trim().toLowerCase();
  const state = extractConversationState(normalized, history || []);

  const result = await matchGuidedFlow(normalized, state, conversationId);

  return {
    ok: true,
    reply: result.reply,
    mode: "mock",
    provider: "Kitchen & Flooring Depot Assistant (Test Mode)",
    links: result.links,
    suggestedActions: result.suggestedActions,
    estimateAction: result.estimateAction,
    bookingAction: result.bookingAction,
  };
}

/**
 * Helper to compute default target date (tomorrow, or Monday if tomorrow is Sunday)
 */
function getDefaultBookingDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  if (d.getDay() === 0) {
    d.setDate(d.getDate() + 1); // Skip Sunday (closed)
  }
  return d.toISOString().slice(0, 10);
}

/**
 * Extracts conversation state across all past messages to maintain multi-turn memory.
 */
export function extractConversationState(
  currentQuery: string,
  history: Array<{ role: AssistantMessageRole; content: string; bookingAction?: BookingAction }>,
): ConversationState {
  const allText = [
    ...history.map((m) => m.content.toLowerCase()),
    currentQuery,
  ].join(" ");

  // 1. Service Detection (currentQuery takes precedence so a new topic intent switches immediately)
  let service = "other";
  const queryLower = currentQuery.toLowerCase();
  function detectServiceKeyword(txt: string): string | null {
    if (txt.includes("floor") || txt.includes("hardwood") || txt.includes("vinyl") || txt.includes("tile") || txt.includes("lvp") || txt.includes("laminate")) {
      return "flooring";
    }
    if (txt.includes("countertop") || txt.includes("quartz") || txt.includes("granite") || txt.includes("marble") || txt.includes("island slab")) {
      return "countertops";
    }
    if (txt.includes("cabinet") || txt.includes("shaker") || txt.includes("pantry") || txt.includes("cupboard")) {
      return "cabinets";
    }
    if (txt.includes("vanit") || txt.includes("powder room")) {
      return "bathroom-vanities";
    }
    if (txt.includes("remodel") || txt.includes("renovat") || txt.includes("kitchen")) {
      return "kitchen-remodel";
    }
    return null;
  }

  const queryService = detectServiceKeyword(queryLower);
  if (queryService) {
    service = queryService;
  } else {
    const historicalService = detectServiceKeyword(allText);
    if (historicalService) service = historicalService;
  }

  // 2. Room Detection
  let room: string | undefined = undefined;
  if (allText.includes("kitchen")) {
    room = "Kitchen";
  } else if (allText.includes("master bath") || allText.includes("primary bath")) {
    room = "Master Bathroom";
  } else if (allText.includes("powder room") || allText.includes("guest bath") || allText.includes("half bath")) {
    room = "Guest Bathroom";
  } else if (allText.includes("bathroom") || allText.includes("bath")) {
    room = "Bathroom";
  } else if (allText.includes("living room") || allText.includes("living")) {
    room = "Living Room";
  } else if (allText.includes("whole house") || allText.includes("entire home") || allText.includes("every room")) {
    room = "Whole House";
  } else if (allText.includes("basement")) {
    room = "Basement";
  }

  // 3. Style Detection
  let style: string | undefined = undefined;
  if (allText.includes("modern") || allText.includes("minimalist") || allText.includes("contemporary") || allText.includes("flat-panel") || allText.includes("slab")) {
    style = "Modern Minimalist";
  } else if (allText.includes("traditional") || allText.includes("classic") || allText.includes("shaker") || allText.includes("timeless")) {
    style = "Traditional / Shaker";
  } else if (allText.includes("rustic") || allText.includes("farmhouse") || allText.includes("country")) {
    style = "Rustic Farmhouse";
  } else if (allText.includes("transitional") || allText.includes("blend")) {
    style = "Transitional";
  }

  // 4. Budget Detection
  let budget: string | undefined = undefined;
  if (allText.includes("practical") || allText.includes("value") || allText.includes("budget-friendly") || allText.includes("affordable") || allText.includes("cost-effective")) {
    budget = "Practical / Value";
  } else if (allText.includes("mid-range") || allText.includes("moderate") || allText.includes("standard")) {
    budget = "Mid-Range Quality";
  } else if (allText.includes("luxury") || allText.includes("premium") || allText.includes("high-end") || allText.includes("custom")) {
    budget = "Premium / Custom";
  }

  // 4b. Explicit Dollar Budget Detection (e.g. $5,000, $10,000)
  let statedBudget: string | undefined = undefined;
  const budgetMatch = currentQuery.match(/\$\s*[\d,]+(?:\.\d+)?|\b\d+(?:,\d{3})*(?:\s*k|\s*thousand)?\s*(?:dollars|bucks)\b/i) ||
    allText.match(/\$\s*[\d,]+(?:\.\d+)?|\b\d+(?:,\d{3})*(?:\s*k|\s*thousand)?\s*(?:dollars|bucks)\b/i);
  if (budgetMatch) {
    statedBudget = budgetMatch[0].trim();
  }

  // 4c. Location Detection
  let location: string | undefined = undefined;
  if (allText.includes("newington")) location = "Newington, CT";
  else if (allText.includes("west hartford")) location = "West Hartford, CT";
  else if (allText.includes("hartford")) location = "Greater Hartford, CT";
  else if (allText.includes("rocky hill")) location = "Rocky Hill, CT";
  else if (allText.includes("wethersfield")) location = "Wethersfield, CT";
  else if (allText.includes("farmington")) location = "Farmington, CT";
  else if (allText.includes("glastonbury")) location = "Glastonbury, CT";
  else if (allText.includes("avon")) location = "Avon, CT";
  else if (allText.includes("simsbury")) location = "Simsbury, CT";

  // 4d. Timeline Detection
  let timeline: string | undefined = undefined;
  if (allText.includes("asap") || allText.includes("immediately") || allText.includes("right away")) {
    timeline = "Immediate / ASAP";
  } else if (allText.includes("this month") || allText.includes("few weeks") || allText.includes("soon")) {
    timeline = "Within 1 Month";
  } else if (allText.includes("spring") || allText.includes("summer") || allText.includes("fall")) {
    timeline = "Upcoming Season";
  }

  // 5. Dimensions Detection
  let dimensions: string | undefined = undefined;
  if (allText.includes("compact") || allText.includes("small") || allText.includes("< 100") || allText.includes("powder")) {
    dimensions = "Compact (< 100 sq ft)";
  } else if (allText.includes("medium") || allText.includes("standard size") || allText.includes("100-300") || allText.includes("200")) {
    dimensions = "Medium (100–300 sq ft)";
  } else if (allText.includes("large") || allText.includes("spacious") || allText.includes("300+") || allText.includes("open concept")) {
    dimensions = "Large / Open-Concept (300+ sq ft)";
  }

  // 6. Priority Detection
  let priority: string | undefined = undefined;
  if (
    allText.includes("easy clean") ||
    allText.includes("cleaning") ||
    allText.includes("water resist") ||
    allText.includes("waterproof") ||
    allText.includes("spill") ||
    allText.includes("mop")
  ) {
    priority = "easy-cleaning";
  } else if (allText.includes("wood look") || allText.includes("natural wood") || allText.includes("authentic wood")) {
    priority = "natural-wood";
  } else if (allText.includes("kid") || allText.includes("pet") || allText.includes("scratch") || allText.includes("durable") || allText.includes("traffic")) {
    priority = "durability";
  } else if (allText.includes("zero maintenance") || allText.includes("low maintenance") || allText.includes("no sealing")) {
    priority = "zero-maintenance";
  } else if (allText.includes("natural stone") || allText.includes("veining") || allText.includes("organic")) {
    priority = "natural-stone";
  } else if (allText.includes("storage") || allText.includes("organize") || allText.includes("pull out")) {
    priority = "storage";
  }

  // 7. Booking Intent Detection
  const bookingKeywords = [
    "book",
    "appointment",
    "schedule",
    "visit showroom",
    "showroom visit",
    "visit",
    "in-home",
    "measurement",
    "come in",
    "see samples",
    "come measure",
    "consultation",
    "slot",
    "time slots",
  ];
  const queryHasBooking = bookingKeywords.some((k) => queryLower.includes(k));
  const hasInFlightBooking = history.some((m) => m.bookingAction && m.bookingAction.step !== "confirmed");

  // Topic switch or comparison question breaks out of in-flight booking
  const isTopicOrComparisonSwitch =
    queryLower.includes("explore ") ||
    queryLower.includes("switch to") ||
    queryLower.includes("comparing ") ||
    queryLower.includes("compare ");

  const bookingIntent =
    queryHasBooking ||
    (hasInFlightBooking && !isTopicOrComparisonSwitch);

  // 8. Booking Service Type
  let serviceType: "showroom_visit" | "in_home_measurement" | undefined = undefined;
  if (allText.includes("in-home") || allText.includes("in home") || allText.includes("measure") || allText.includes("at home") || allText.includes("measurement")) {
    serviceType = "in_home_measurement";
  } else if (allText.includes("showroom") || allText.includes("visit") || allText.includes("store") || allText.includes("consultation") || allText.includes("newington") || allText.includes("see samples")) {
    serviceType = "showroom_visit";
  } else if (history.some((m) => m.bookingAction?.serviceType)) {
    const prev = history.find((m) => m.bookingAction?.serviceType);
    serviceType = prev?.bookingAction?.serviceType;
  }

  // 9. Booking Date Detection
  let appointmentDate: string | undefined = undefined;
  const isoDateMatch = allText.match(/\b(202\d-\d{2}-\d{2})\b/);
  if (isoDateMatch) {
    appointmentDate = isoDateMatch[1];
  } else if (allText.includes("tomorrow")) {
    appointmentDate = getDefaultBookingDate();
  } else {
    // Check previous booking actions in history
    const prevAction = history.slice().reverse().find((m) => m.bookingAction?.date);
    if (prevAction?.bookingAction?.date) {
      appointmentDate = prevAction.bookingAction.date;
    } else if (bookingIntent) {
      appointmentDate = getDefaultBookingDate();
    }
  }

  // 10. Booking Slot Detection
  let slotTime: string | undefined = undefined;
  // Match standard slot format: e.g. "10:00 AM", "01:00 PM", "10am", "2pm", "1:00"
  const slotMatch = currentQuery.match(/\b(0?[1-9]|1[0-7]):00\s*(am|pm)?\b/i) || currentQuery.match(/\b(0?[1-9]|1[0-2])\s*(am|pm)\b/i);
  if (slotMatch) {
    const raw = slotMatch[0].toUpperCase().trim();
    if (raw.includes(":")) {
      const parts = raw.split(/\s+/);
      let timePart = parts[0];
      if (timePart.length === 4) timePart = "0" + timePart; // Pad e.g. 9:00 -> 09:00, 1:00 -> 01:00
      const hourNum = parseInt(timePart.slice(0, 2), 10);
      const ampm = parts[1] || (hourNum >= 9 && hourNum <= 11 ? "AM" : "PM");
      slotTime = `${timePart} ${ampm}`;
    } else {
      const num = parseInt(raw.replace(/\D/g, ""), 10);
      const ampm = raw.includes("PM") || (num >= 1 && num <= 5) ? "PM" : "AM";
      const padNum = String(num).padStart(2, "0");
      slotTime = `${padNum}:00 ${ampm}`;
    }
  } else {
    const prevSlot = history.slice().reverse().find((m) => m.bookingAction?.slotTime);
    if (prevSlot?.bookingAction?.slotTime) {
      slotTime = prevSlot.bookingAction.slotTime;
    }
  }

  // 11. Customer Contact Details Detection (Only extract from customer input, never assistant examples)
  const userText = [
    ...history.filter((m) => m.role === "user").map((m) => m.content),
    currentQuery,
  ].join(" ");

  let customerEmail: string | undefined = undefined;
  const emailMatch = userText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (emailMatch) {
    customerEmail = emailMatch[0];
  } else {
    const prevEmail = history.slice().reverse().find((m) => m.bookingAction?.customerEmail);
    if (prevEmail?.bookingAction?.customerEmail) customerEmail = prevEmail.bookingAction.customerEmail;
  }

  let customerPhone: string | undefined = undefined;
  const phoneMatch = userText.match(/(?:\+?1[-.\s]?)?\(?[2-9]\d{2}\)?[-.\s]?\d{3}[-.\s]?\d{4}/);
  if (phoneMatch) {
    customerPhone = phoneMatch[0];
  } else {
    const prevPhone = history.slice().reverse().find((m) => m.bookingAction?.customerPhone);
    if (prevPhone?.bookingAction?.customerPhone) customerPhone = prevPhone.bookingAction.customerPhone;
  }

  let customerName: string | undefined = undefined;
  const nameRegex = /(?:my name is|name is|name:\s*)\s*([A-Za-z]+(?:\s+[A-Za-z]+)+)/i;
  const currentNameMatch = currentQuery.match(nameRegex);
  if (currentNameMatch) {
    customerName = currentNameMatch[1].trim();
  } else {
    for (let i = history.length - 1; i >= 0; i--) {
      const h = history[i];
      if (h.bookingAction?.customerName) {
        customerName = h.bookingAction.customerName;
        break;
      }
      if (h.role === "user") {
        const pastNameMatch = h.content.match(nameRegex);
        if (pastNameMatch) {
          customerName = pastNameMatch[1].trim();
          break;
        }
      }
    }
  }

  if (customerName) {
    customerName = customerName.replace(/\b\w+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  }

  let customerAddress: string | undefined = undefined;
  const addressRegex = /(?:address is|address:|address|at)\s+([0-9]+\s+[A-Za-z0-9\s,.-]+(?:st|street|ave|avenue|rd|road|blvd|drive|dr|lane|ln|way|ct|06\d{3}|[0-9]{5}))/i;
  const currentAddressMatch = currentQuery.match(addressRegex);
  if (currentAddressMatch) {
    customerAddress = currentAddressMatch[1].trim();
  } else {
    for (let i = history.length - 1; i >= 0; i--) {
      const h = history[i];
      if (h.bookingAction?.customerAddress) {
        customerAddress = h.bookingAction.customerAddress;
        break;
      }
      if (h.role === "user") {
        const pastAddressMatch = h.content.match(addressRegex);
        if (pastAddressMatch) {
          customerAddress = pastAddressMatch[1].trim();
          break;
        }
      }
    }
  }

  // 12. Explicit Confirmation Detection
  const isConfirmation =
    currentQuery === "confirm" ||
    currentQuery === "confirm & book appointment" ||
    currentQuery === "confirm & book slot" ||
    currentQuery === "confirm & book slot →" ||
    currentQuery === "confirm booking" ||
    currentQuery === "confirm appointment" ||
    currentQuery === "yes, please confirm" ||
    currentQuery === "yes confirm" ||
    currentQuery.includes("confirm my booking");

  return {
    service,
    room,
    style,
    budget,
    statedBudget,
    location,
    timeline,
    dimensions,
    priority,
    bookingIntent,
    serviceType,
    appointmentDate,
    slotTime,
    customerName,
    customerEmail,
    customerPhone,
    customerAddress,
    isConfirmation,
  };
}

// -------------------------------------------------------------
// HELPER FUNCTIONS: INTENT DETECTION & DIRECT CMS ANSWERS
// -------------------------------------------------------------

function isGreeting(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/[!.,?]/g, "");
  const greetings = ["hi", "hello", "hey", "good morning", "good afternoon", "good evening", "howdy", "greetings"];
  return greetings.includes(t) || greetings.some((g) => t.startsWith(g + " "));
}

function isUnclearOrShortAck(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/[!.,?]/g, "");
  const acks = [
    "ok", "okay", "thanks", "thank you", "thx", "cool", "got it", "sure",
    "help", "not sure", "idk", "what can you do", "what do you do",
    "asdf", "test", "hello?", "hi?", "anyone there",
  ];
  if (acks.includes(t)) return true;
  if (t.length <= 3 && !["lvp", "ct"].includes(t)) return true;
  return false;
}

function detectTopicChange(query: string): string | null {
  const q = query.toLowerCase().trim();
  if (q === "explore flooring" || q.startsWith("explore floor") || q === "flooring options" || q === "switch to flooring") {
    return "flooring";
  }
  if (q === "explore countertops" || q.startsWith("explore countertop") || q === "countertop options" || q === "switch to countertops") {
    return "countertops";
  }
  if (q === "explore cabinets" || q.startsWith("explore cabinet") || q === "cabinet options" || q === "switch to cabinets") {
    return "cabinets";
  }
  if (q === "explore vanities" || q.startsWith("explore vanit") || q === "bathroom vanities" || q === "switch to vanities") {
    return "bathroom-vanities";
  }
  if (q === "explore kitchen remodel" || q.startsWith("explore kitchen") || q === "kitchen remodel" || q === "switch to kitchen") {
    return "kitchen-remodel";
  }
  return null;
}

function detectProductComparison(query: string): "quartz-granite" | "hardwood-vinyl" | null {
  const q = query.toLowerCase().trim();
  if (
    (q.includes("quartz") && q.includes("granite")) ||
    q.includes("comparing quartz and granite") ||
    q.includes("compare quartz") ||
    q.includes("quartz vs granite") ||
    q.includes("granite vs quartz")
  ) {
    return "quartz-granite";
  }
  if (
    (q.includes("hardwood") && (q.includes("vinyl") || q.includes("lvp") || q.includes("laminate"))) ||
    q.includes("compare hardwood") ||
    q.includes("comparing hardwood") ||
    q.includes("hardwood vs vinyl") ||
    q.includes("vinyl vs hardwood") ||
    q.includes("compare flooring")
  ) {
    return "hardwood-vinyl";
  }
  return null;
}

export function isComplaintMessage(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.includes("complaint") ||
    t.includes("terrible") ||
    t.includes("angry") ||
    t.includes("bad experience") ||
    t.includes("bad job") ||
    t.includes("poor service") ||
    t.includes("poor quality") ||
    t.includes("unacceptable") ||
    t.includes("scam") ||
    t.includes("awful") ||
    t.includes("horrible") ||
    t.includes("damage") ||
    t.includes("ruined") ||
    t.includes("speak to a manager") ||
    t.includes("speak to the owner") ||
    t.includes("speak to manager") ||
    t.includes("issue with installation") ||
    t.includes("unhappy with") ||
    t.includes("frustrated with")
  );
}

export function isUrgentMessage(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.includes("urgent") ||
    t.includes("emergency") ||
    t.includes("asap") ||
    t.includes("immediately") ||
    t.includes("right away") ||
    t.includes("call me right now") ||
    t.includes("call me urgently")
  );
}

export function isOffTopicMessage(text: string): boolean {
  const t = text.toLowerCase().trim();
  const onTopicKeywords = [
    "kitchen", "floor", "counter", "cabinet", "vanit", "tile", "hardwood", "vinyl",
    "lvp", "laminate", "remodel", "granite", "quartz", "marble", "sink", "slab",
    "shaker", "pantry", "bath", "measure", "install", "estimate", "quote", "book",
    "appointment", "visit", "showroom", "newington", "hours", "address", "phone",
    "budget", "cost", "price", "team", "staff", "human", "help", "hello", "hi", "hey"
  ];
  if (onTopicKeywords.some((k) => t.includes(k))) return false;

  const offTopicTriggers = [
    "weather", "forecast", "football", "baseball", "basketball", "soccer", "super bowl",
    "movie", "recipe", "cake", "cookie", "dinner recipe", "python", "javascript", "code",
    "math", "solve", "president", "election", "politics", "car repair", "flight", "hotel",
    "crypto", "bitcoin", "stock market", "joke", "tell me a joke"
  ];
  return offTopicTriggers.some((k) => t.includes(k));
}

export function isBudgetMessage(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.includes("budget") ||
    /\$\s*\d+/.test(t) ||
    /\b\d+\s*(?:k|thousand)?\s*(?:dollars|bucks)\b/.test(t) ||
    t.includes("how much can i do with") ||
    t.includes("what can i get for") ||
    t.includes("what can you do for")
  );
}

export function extractBudgetValue(text: string): string | null {
  const match = text.match(/\$\s*[\d,]+(?:\.\d+)?|\b\d+(?:,\d{3})*(?:\s*k|\s*thousand)?\s*(?:dollars|bucks)\b/i);
  if (match) return match[0].trim();
  const numMatch = text.match(/(?:budget\s*(?:is|of)?\s*)(\d[\d,]*(?:\.\d+)?)/i);
  if (numMatch) return `$${numMatch[1]}`;
  return null;
}

export function isExplicitEstimateRequest(query: string): boolean {
  const q = query.toLowerCase().trim();
  return (
    q === "request an estimate" ||
    q === "get an estimate" ||
    q === "free quote" ||
    q === "estimate" ||
    q.includes("request an estimate") ||
    q.includes("free written estimate") ||
    q.includes("get a quote") ||
    q.includes("quote for")
  );
}

async function handleComplaint(query: string, state: ConversationState, conversationId?: string): Promise<MatchResult> {
  const callLink = getShowroomCallLink();
  if (conversationId) {
    await assistantDb.setConversationStatus(conversationId, "needs_staff").catch(() => {});
    await assistantDb.updateConversationSummary(
      conversationId,
      `[CUSTOMER COMPLAINT] ${query}`,
      {
        isComplaint: true,
        priority: "urgent",
        acknowledged: false,
        complaintDetail: query,
      },
    ).catch(() => {});
    await sendStaffUrgentAlert({
      conversationId,
      reason: `[CUSTOMER COMPLAINT] ${query}`,
    }).catch(() => {});
  }

  return {
    reply:
      `I am very sorry to hear that you have had a frustrating experience. At Kitchen & Flooring Depot, we take customer satisfaction and the quality of our craftsmanship very seriously.\n\n` +
      `I have flagged your message directly for our Newington showroom management team so this can be reviewed and addressed right away.\n\n` +
      `Could you please share your **best direct callback phone number** and **name or project address**, so a manager can look up your file and reach out to you personally?`,
    links: [
      { label: callLink.label, href: callLink.href },
      { label: "Showroom Hours & Location", href: "/contact" },
    ],
    suggestedActions: [
      "Call Showroom Directly",
      "Talk to our team",
    ],
  };
}

async function handleUrgentStaffRequest(query: string, state: ConversationState, conversationId?: string): Promise<MatchResult> {
  const callLink = getShowroomCallLink();
  const extractedPhone = extractPhoneNumber(query) || state.customerPhone;
  const withinHours = isWithinShowroomHours();

  if (extractedPhone && conversationId) {
    await assistantDb.createCallbackRequest({
      conversationId,
      customerName: state.customerName || "Customer",
      phone: extractedPhone,
      preferredTime: "Urgent Priority - ASAP",
      projectSummary: `[URGENT CALLBACK REQUEST] ${query}`,
      status: "pending",
      notificationStatus: "simulated",
    }).catch(() => {});

    await assistantDb.setConversationStatus(conversationId, "needs_staff").catch(() => {});
    await assistantDb.updateConversationSummary(
      conversationId,
      `[URGENT REQUEST] Callback requested at ${extractedPhone}`,
      { isUrgent: true, priority: "urgent", acknowledged: false, customerPhone: extractedPhone },
    ).catch(() => {});

    await sendStaffUrgentAlert({
      conversationId,
      phone: extractedPhone,
      reason: query,
    }).catch(() => {});

    const followUpText = withinHours
      ? `Since our showroom is open now (open daily 9:00 AM – 6:00 PM ET), a team member will follow up with you at **${extractedPhone}** as soon as available.\n\nFor immediate assistance right away, you may also call us directly:`
      : `Our showroom is open daily from 9:00 AM to 6:00 PM ET; our team will review your alert and contact you at **${extractedPhone}** first thing when our showroom opens in the morning.\n\nYou may also call and leave a priority voicemail directly:`;

    return {
      reply:
        `We have flagged your request as **Urgent Priority** and alerted our Newington showroom specialists.\n\n` +
        followUpText,
      links: [
        { label: callLink.label, href: callLink.href },
        { label: "Showroom Hours & Directions", href: "/contact" },
      ],
      suggestedActions: ["Call Showroom Directly", "Check showroom location", "Book a showroom visit"],
    };
  }

  if (conversationId) {
    await assistantDb.setConversationStatus(conversationId, "needs_staff").catch(() => {});
    await assistantDb.updateConversationSummary(
      conversationId,
      `[URGENT REQUEST] Awaiting callback phone: ${query}`,
      { isUrgent: true, priority: "urgent", acknowledged: false, awaitingPhone: true },
    ).catch(() => {});
    await sendStaffUrgentAlert({
      conversationId,
      reason: query,
    }).catch(() => {});
  }

  return {
    reply:
      `I have flagged your request as **Urgent Priority** for our Newington showroom team.\n\n` +
      `To have a showroom specialist call you right away, please provide your **direct phone number** and confirm that we may call you.\n\n` +
      `You can also reach our showroom directly right now:`,
    links: [
      { label: callLink.label, href: callLink.href },
      { label: "Showroom Hours & Location", href: "/contact" },
    ],
    suggestedActions: ["Call Showroom Directly", "Book showroom visit"],
  };
}

function handleBudgetQuestion(query: string, state: ConversationState): MatchResult {
  const budgetVal = state.statedBudget || extractBudgetValue(query) || "$5,000";
  const room = state.room || "Home";
  const service = state.service !== "other" ? state.service : "kitchen-remodel";
  const callLink = getShowroomCallLink();

  return {
    reply:
      `A stated budget of **${budgetVal}** is a great starting point, and we have several practical options depending on what room or scope you are focusing on!\n\n` +
      `Here is what is typically achievable in that range across our Newington showroom lines:\n\n` +
      `• **Flooring Upgrade**: Comfortably covers high-quality Luxury Vinyl Plank (LVP), engineered hardwood, or ceramic tile for multiple rooms or an entire main living space, including materials and professional installation.\n` +
      `• **Countertop Transformation**: Excellent for a custom laser-templated quartz or granite slab upgrade with an undermount sink and custom edges.\n` +
      `• **Bathroom Vanity Refresh**: Ideal for a premium custom vanity with a quartz countertop, undermount sink, and updated fixtures.\n` +
      `• **Kitchen Targeted Refresh**: Great for countertop replacement, or cabinet refacing and modern soft-close storage upgrades.\n\n` +
      `To tailor this to your space: Which room or materials do you have in mind, and would you like to review physical material samples in our showroom?`,
    links: [
      { label: "Countertops Overview", href: "/countertops" },
      { label: "Flooring Collections", href: "/flooring" },
      { label: "Kitchen Remodel", href: "/kitchen-remodel" },
      { label: callLink.label, href: callLink.href },
    ],
    suggestedActions: [
      "Flooring for my home",
      "Countertops upgrade",
      "Bathroom vanity",
      "Book a showroom visit",
      "Request an estimate",
    ],
    estimateAction: {
      service,
      label: `Request Estimate (${budgetVal} Budget)`,
      notes: `Project: ${room} ${service}.\nCustomer Stated Budget: ${budgetVal}.\nScope: Inquiry for options within ${budgetVal}.`,
    },
  };
}

function handleOffTopic(): MatchResult {
  return {
    reply:
      `I specialize in custom kitchens, cabinetry, countertops, bathroom vanities, and flooring at Kitchen & Flooring Depot in Newington, CT.\n\n` +
      `While I am not able to assist with that topic, I would be delighted to help with any kitchen or flooring remodeling plans for your home! How can I assist with your space today?`,
    links: [
      { label: "Kitchen Remodeling", href: "/kitchen-remodel" },
      { label: "Flooring Collections", href: "/flooring" },
      { label: "Showroom Hours & Location", href: "/contact" },
    ],
    suggestedActions: [
      "Explore Kitchen Remodeling",
      "Explore Flooring",
      "Book a showroom visit",
      "Request an estimate",
    ],
  };
}

function isExplicitBookingRequest(query: string): boolean {
  const q = query.toLowerCase().trim();
  return (
    q.includes("can i book") ||
    q.includes("book a showroom visit") ||
    q.includes("book showroom visit") ||
    q.includes("book visit") ||
    q.includes("book an appointment") ||
    q.includes("book appointment") ||
    q.includes("schedule a visit") ||
    q.includes("schedule visit") ||
    q.includes("schedule an appointment") ||
    q.includes("schedule appointment") ||
    q.includes("in-home measurement") ||
    q.includes("come measure")
  );
}

function handleQuartzGraniteComparison(state: ConversationState): MatchResult {
  const roomContext = state.room ? ` for your **${state.room}**` : "";
  return {
    reply:
      `Here is a direct side-by-side comparison of **Quartz vs. Granite Countertops**${roomContext} based on our published catalog:\n\n` +
      `| Feature | Quartz Countertops | Granite Countertops |\n` +
      `| :--- | :--- | :--- |\n` +
      `| **Composition** | Engineered stone (~90–93% natural quartz crystals bonded with premium resins) | 100% natural quarried stone slab cut directly from the earth |\n` +
      `| **Maintenance & Sealing** | **Zero maintenance / Never needs sealing.** Non-porous surface that naturally resists bacteria. | **Requires periodic sealing** (typically once every 1–2 years) to protect against liquid stains. |\n` +
      `| **Stain & Moisture Resistance** | Non-porous; exceptional resistance against wine, coffee, oils, and kitchen acids. | Highly stain-resistant once properly sealed; spills should be wiped promptly. |\n` +
      `| **Heat Resistance** | Moderate heat tolerance (trivets recommended to safeguard resin binders). | **Superior heat resistance** (naturally withstands hot cookware). |\n` +
      `| **Appearance & Patterns** | Consistent, predictable patterns; clean whites, subtle marble-look veining, and modern solids. | **One-of-a-kind natural movement**; every slab has unique veining, crystals, and depth. |\n` +
      `| **Fabrication & Installation** | Custom laser-templated, CNC-cut, and installed by KFD craftsmen with custom edges (eased, bullnose, bevel, ogee). | Precision templated, fabricated, and installed with matching custom edge options. |\n\n` +
      `**To help you choose the best fit:** Do you prefer the **zero-maintenance, non-porous convenience of quartz**, or the **unique, organic movement and heat resistance of natural granite?**`,
    links: [
      { label: "Explore Countertops", href: "/countertops" },
      { label: "View Portfolio Gallery", href: "/portfolio" },
      { label: "Visit Newington Showroom", href: "/contact" },
    ],
    suggestedActions: [
      "Prefer low-maintenance (Quartz)",
      "Prefer natural veining (Granite)",
      "Can I book a showroom visit?",
      "Request an estimate",
    ],
  };
}

function handleHardwoodVinylComparison(state: ConversationState): MatchResult {
  const roomContext = state.room ? ` for your **${state.room}**` : "";
  return {
    reply:
      `Here is a direct side-by-side comparison of **Hardwood vs. Luxury Vinyl (LVP) Flooring**${roomContext} from our published flooring solutions:\n\n` +
      `| Feature | Hardwood Flooring | Luxury Vinyl Plank (LVP) |\n` +
      `| :--- | :--- | :--- |\n` +
      `| **Material** | 100% real solid or engineered natural hardwood (oak, maple, hickory, exotic species). | High-density composite core with a durable, textured vinyl wear layer. |\n` +
      `| **Water Resistance** | Moisture-sensitive; standing water can damage planks (not recommended for wet bathrooms). | **100% waterproof**; ideal for kitchens, bathrooms, mudrooms, and basements. |\n` +
      `| **Durability & Pets** | Can scratch from pet claws or high heels; can be sanded and refinished multiple times over decades. | Exceptionally scratch-, stain-, and dent-resistant against active kids and pets; cannot be refinished. |\n` +
      `| **Feel & Home Value** | Warm, authentic timber feel underfoot; adds significant long-term real estate value to your home. | Resilient, comfortable underfoot with realistic embossed wood grain textures; highly cost-effective. |\n\n` +
      `**To help you decide:** Are you looking for the **authentic warmth and long-term resale value of natural hardwood**, or the **100% waterproof, scratch-resistant durability of luxury vinyl?**`,
    links: [
      { label: "Flooring Solutions", href: "/flooring" },
      { label: "Request a Flooring Estimate", href: "/contact#contact-form" },
      { label: "Newington Showroom", href: "/contact" },
    ],
    suggestedActions: [
      "Prefer real hardwood",
      "Prefer waterproof luxury vinyl",
      "Can I book a showroom visit?",
      "Request an estimate",
    ],
  };
}

function handleTopicChange(newTopic: string): MatchResult {
  if (newTopic === "flooring") {
    return {
      reply:
        `### Explore Flooring at Kitchen & Flooring Depot\n\n` +
        `We supply and professionally install a wide variety of quality flooring for every room in your home:\n\n` +
        `• **Hardwood Flooring**: Classic and exotic hardwood species (oak, maple, hickory) that bring timeless warmth and enduring value.\n` +
        `• **Luxury Vinyl Plank (LVP) & Laminates**: 100% waterproof, scratch-resistant everyday flooring that realistically replicates natural timber and stone—perfect for active families, pets, and basements.\n` +
        `• **Ceramic & Porcelain Tile**: Elegant, water-impermeable tile in modern geometric, subway, and stone-look patterns for kitchens, mudrooms, and bathrooms.\n\n` +
        `*Professional installation by our crew is included with all flooring projects.* Would you like to compare specific flooring types, or schedule a free in-home measurement?`,
      links: [
        { label: "Flooring Overview", href: "/flooring" },
        { label: "Browse Portfolio", href: "/portfolio" },
        { label: "Showroom Location", href: "/contact" },
      ],
      suggestedActions: [
        "Compare hardwood and vinyl",
        "Tile flooring options",
        "Can I book a showroom visit?",
        "Request an estimate",
      ],
    };
  }

  if (newTopic === "countertops") {
    return {
      reply:
        `### Explore Countertops at Kitchen & Flooring Depot\n\n` +
        `We fabricate and install premium stone surfaces designed for long-lasting durability and timeless beauty:\n\n` +
        `• **Quartz**: Zero-maintenance, non-porous engineered stone with exceptional stain resistance and modern veining.\n` +
        `• **Granite**: 100% natural quarried stone slabs with distinctive one-of-a-kind movement and superior heat resistance.\n` +
        `• **Marble & Quartzite**: Prestigious natural stone with dramatic veining for high-end kitchens and vanities.\n\n` +
        `*All countertops are custom laser-templated and installed by our master craftsmen.* Would you like a side-by-side comparison, or to view live slabs at our showroom?`,
      links: [
        { label: "Countertops Overview", href: "/countertops" },
        { label: "Showroom Slab Viewing", href: "/contact" },
      ],
      suggestedActions: [
        "Compare quartz and granite",
        "Can I book a showroom visit?",
        "Request an estimate",
      ],
    };
  }

  if (newTopic === "cabinets") {
    return {
      reply:
        `### Explore Cabinetry at Kitchen & Flooring Depot\n\n` +
        `We provide functional, elegant American-made cabinetry designed for beauty and everyday organization:\n\n` +
        `• **American-Made Delivery**: Fully assembled and ready to deliver within three working days.\n` +
        `• **Wood Species & Finishes**: Maple, oak, birch, hickory, painted white/dover, stained, and glazed finishes.\n` +
        `• **Smart Storage**: Soft-close Blum hinges, deep pull-out drawers, built-in pantries, and spice/utensil organizers.\n` +
        `• **Free 3D Design**: Complimentary in-store 3D layout sessions with computer renderings.\n\n` +
        `Would you like to schedule a 3D design consultation, or explore kitchen remodel packages?`,
      links: [
        { label: "Cabinet Options", href: "/cabinets" },
        { label: "Kitchen Remodel", href: "/kitchen-remodel" },
      ],
      suggestedActions: [
        "Can I book a showroom visit?",
        "Request an estimate",
        "Explore countertops",
      ],
    };
  }

  if (newTopic === "bathroom-vanities") {
    return {
      reply:
        `### Bathroom Vanities at Kitchen & Flooring Depot\n\n` +
        `Transform your powder room or master bathroom with elegant vanity solutions:\n\n` +
        `• **Styles**: Freestanding furniture-style vanities and sleek wall-mounted floating vanities.\n` +
        `• **Configurations**: Single and double sink options with deep drawer storage and soft-close hardware.\n` +
        `• **Countertops**: Prefitted quartz and marble vanity tops with undermount porcelain sinks.\n` +
        `• **Finishes**: Natural oak, soft white, rich walnut, and sage green.\n\n` +
        `Would you like to visit our showroom to view floor models, or request a vanity estimate?`,
      links: [
        { label: "Bathroom Vanities", href: "/bathroom-vanities" },
        { label: "Showroom Location", href: "/contact" },
      ],
      suggestedActions: [
        "Can I book a showroom visit?",
        "Request an estimate",
        "Explore flooring",
      ],
    };
  }

  return {
    reply:
      `### Complete Kitchen Remodeling Services\n\n` +
      `We provide turnkey kitchen renovations in Newington, CT and surrounding areas:\n\n` +
      `• **Turnkey Coordination**: Demolition, cabinetry, countertops, tile backsplash, and flooring under one coordinated team.\n` +
      `• **Family Owned & Operated**: Keeping overhead low to pass genuine savings directly to Connecticut homeowners.\n` +
      `• **Free 3D Layout Session**: We review your floor plan, cabinetry finishes, and stone slabs with zero obligation.\n\n` +
      `How would you like to get started?`,
    links: [
      { label: "Kitchen Remodel", href: "/kitchen-remodel" },
      { label: "Portfolio Gallery", href: "/portfolio" },
      { label: "Showroom Location", href: "/contact" },
    ],
    suggestedActions: [
      "Can I book a showroom visit?",
      "Request an estimate",
      "Compare quartz and granite",
    ],
  };
}

function handleGreeting(state: ConversationState): MatchResult {
  const contextNote = state.room ? ` (currently focusing on your **${state.room}**)` : "";
  return {
    reply:
      `Hello! Welcome to Kitchen & Flooring Depot${contextNote}. How can I assist you with your project today?\n\n` +
      `You can ask me to compare materials (like quartz vs. granite or hardwood vs. vinyl), explore our products, book a showroom consultation in Newington, or request a free quote.`,
    links: [
      { label: "Explore Services", href: "/services" },
      { label: "Showroom Hours & Directions", href: "/contact" },
    ],
    suggestedActions: [
      "Compare quartz and granite",
      "Explore flooring",
      "Can I book a showroom visit?",
      "Request an estimate",
    ],
  };
}

function handleUnclearMessage(): MatchResult {
  return {
    reply:
      `I'm here to help with your kitchen, bathroom, and flooring needs! Here are a few ways we can help you right now:\n\n` +
      `• **Product Comparisons**: Compare quartz vs. granite countertops, or hardwood vs. luxury vinyl flooring.\n` +
      `• **Showroom Visit**: Schedule an in-person consultation with a designer at our showroom (${siteConfig.contact.fullAddress}).\n` +
      `• **Intake & Estimates**: Review project dimensions and request a detailed estimate from our team.\n\n` +
      `What would you like to explore next?`,
    links: [
      { label: "Services Overview", href: "/services" },
      { label: "Showroom Directions", href: "/contact" },
    ],
    suggestedActions: [
      "Compare quartz and granite",
      "Explore flooring",
      "Can I book a showroom visit?",
      "Request an estimate",
    ],
  };
}

/**
 * Main Flow Handler: checks unverified queries, conversational booking, and product discovery.
 */
async function matchGuidedFlow(
  query: string,
  state: ConversationState,
  conversationId?: string,
): Promise<MatchResult> {
  const q = query.toLowerCase().trim();

  // 1. Complaints and service dissatisfaction: calm acknowledgment, priority flag, staff escalation
  if (isComplaintMessage(query)) {
    return await handleComplaint(query, state, conversationId);
  }

  // 2. Urgent / ASAP staff or callback requests
  if (isUrgentMessage(query)) {
    return await handleUrgentStaffRequest(query, state, conversationId);
  }

  // 3. Explicit Booking Request (Takes priority even if discovery was pending!)
  if (isExplicitBookingRequest(query) || state.isConfirmation) {
    return await handleConversationalBooking(query, state, conversationId);
  }

  // 4. Explicit Estimate Request
  if (isExplicitEstimateRequest(query)) {
    return handleDirectEstimate(state);
  }

  // 5. Budget Inquiries (e.g. "My budget is $5,000", "What can I do for 5k?")
  if (isBudgetMessage(query)) {
    return handleBudgetQuestion(query, state);
  }

  // 6. Off-Topic message handling: polite redirect without robotic excuses
  if (isOffTopicMessage(query)) {
    return handleOffTopic();
  }

  // 7. Explicit Topic Change (e.g. "Explore flooring", "Explore cabinets")
  const topicChange = detectTopicChange(query);
  if (topicChange) {
    state.service = topicChange;
    return handleTopicChange(topicChange);
  }

  // 8. Specific Product Comparison Question (e.g. "I'm comparing quartz and granite countertops")
  const comparison = detectProductComparison(query);
  if (comparison === "quartz-granite") {
    state.service = "countertops";
    return handleQuartzGraniteComparison(state);
  }
  if (comparison === "hardwood-vinyl") {
    state.service = "flooring";
    return handleHardwoodVinylComparison(state);
  }

  // 9. In-flight Booking Flow continuation (answering slot time, contact info)
  if (state.bookingIntent && !isGreeting(query) && !isUnclearOrShortAck(query)) {
    return await handleConversationalBooking(query, state, conversationId);
  }

  // 10. Direct Quick Actions / Talk to team
  if (
    q.includes("talk to our team") ||
    q.includes("talk to your team") ||
    q.includes("talk to team") ||
    q.includes("talk to the team") ||
    q.includes("callback") ||
    q.includes("human") ||
    q.includes("speak with someone") ||
    q.includes("live agent") ||
    q.includes("live person") ||
    q.includes("staff")
  ) {
    const callLink = getShowroomCallLink();
    if (conversationId) {
      await assistantDb.setConversationStatus(conversationId, "needs_staff").catch(() => {});
      await assistantDb.updateConversationSummary(
        conversationId,
        `Customer requested team assistance: "${query}"`,
      ).catch(() => {});
    }

    return {
      reply:
        `Request sent! Our Newington showroom team has been notified. A staff member can join this chat if available, or you can request a scheduled callback or call us directly at ${siteConfig.contact.phoneDisplay}.`,
      links: [
        { label: "Showroom Hours & Directions", href: "/contact" },
        { label: callLink.label, href: callLink.href },
      ],
      suggestedActions: ["Request a callback", "Can I book a showroom visit?", "Request an estimate"],
    };
  }

  // 11. General Unverified Queries (pricing, stock, warranties, timelines)
  if (
    q.includes("price") ||
    q.includes("cost") ||
    q.includes("how much") ||
    q.includes("in stock") ||
    q.includes("inventory") ||
    q.includes("boxes") ||
    q.includes("warranty") ||
    q.includes("guarantee") ||
    q.includes("timeline") ||
    q.includes("lead time")
  ) {
    return handleUnverifiedQuery(query, state);
  }

  // 7. Greetings: Politely welcome without re-triggering kitchen discovery question
  if (isGreeting(query)) {
    return handleGreeting(state);
  }

  // 8. Unclear message or short acknowledgment: Provide helpful options without re-triggering kitchen discovery question
  if (isUnclearOrShortAck(query)) {
    return handleUnclearMessage();
  }

  // -------------------------------------------------------------
  // GUIDED FINDER QUESTION PROGRESSION (Room -> Style -> Budget -> Dimensions -> Recommendation)
  // -------------------------------------------------------------
  if (!state.room && (state.service !== "other" || query.includes("finder") || query.includes("start"))) {
    return {
      reply:
        "Welcome to the **Project & Product Finder**! To help you find the best options, **which room or area are you planning to remodel?**",
      links: [
        { label: "Kitchen Remodel", href: "/kitchen-remodel" },
        { label: "Flooring Overview", href: "/flooring" },
        { label: "Countertops", href: "/countertops" },
      ],
      suggestedActions: ["Kitchen", "Master Bathroom", "Guest Bathroom", "Living Room", "Whole House"],
    };
  }

  if (state.room && !state.style) {
    return {
      reply: `Great! For your **${state.room}**, what design style or aesthetic do you envision?`,
      links: [{ label: "Portfolio Gallery", href: "/portfolio" }],
      suggestedActions: ["Modern Minimalist", "Traditional / Shaker", "Rustic Farmhouse", "Transitional"],
    };
  }

  if (state.room && state.style && !state.budget) {
    return {
      reply: `A **${state.style}** look is a wonderful choice for a ${state.room}! What project scope or budget tier are you planning for?`,
      links: [{ label: "Explore Our Quality Standards", href: "/services" }],
      suggestedActions: ["Practical / Value", "Mid-Range Quality", "Premium / Custom"],
    };
  }

  if (state.room && state.style && state.budget && !state.dimensions) {
    return {
      reply: `Got it: **${state.style}** at a **${state.budget}** level. Approximately what is the size of your ${state.room}?`,
      links: [{ label: "Schedule Free In-Home Measurement", href: "/contact" }],
      suggestedActions: ["Compact (< 100 sq ft)", "Medium (100–300 sq ft)", "Large / Open-Concept (300+ sq ft)"],
    };
  }

  return buildTailoredRecommendation(state);
}

/**
 * Handles the complete conversational in-chat appointment booking state machine.
 */
async function handleConversationalBooking(
  query: string,
  state: ConversationState,
  conversationId?: string,
): Promise<MatchResult> {
  const serviceType = state.serviceType || "showroom_visit";
  let targetDate = state.appointmentDate || getDefaultBookingDate();

  // If the default date is full and customer did not specify a date, look ahead for the next open date
  if (!state.appointmentDate) {
    const slots = await assistantDb.listAvailableSlots(targetDate, serviceType);
    if (slots.length === 0) {
      const [y, m, d] = targetDate.split("-").map(Number);
      for (let dayOffset = 1; dayOffset <= 14; dayOffset++) {
        const nextUtc = new Date(Date.UTC(y, m - 1, d + dayOffset, 12, 0, 0));
        if (nextUtc.getUTCDay() === 0) continue; // Skip Sunday
        const nextDateStr = nextUtc.toISOString().slice(0, 10);
        const nextSlots = await assistantDb.listAvailableSlots(nextDateStr, serviceType);
        if (nextSlots.length > 0) {
          targetDate = nextDateStr;
          break;
        }
      }
    }
  }
  const serviceTitle = serviceType === "showroom_visit" ? "Showroom Consultation" : "In-Home Measurement";
  const projectContext = state.room
    ? `${state.room} ${state.service !== "other" ? state.service : "project"}`
    : "Kitchen & Flooring project consultation";

  if (serviceType === "in_home_measurement") {
    const textToCheck = `${state.customerAddress || ""} ${query}`.toLowerCase();
    const hasOtherState = /\b(fl|florida|ca|california|tx|texas|nj|new jersey|ma|massachusetts|ny|new york|nc|sc|ohio|il|illinois)\b/i.test(textToCheck);
    const isCt = /\b(ct|connecticut|newington|hartford|wethersfield|new britain|rocky hill|berlin|farmington|glastonbury|avon|simsbury|southington|06\d{3})\b/i.test(textToCheck);

    if (hasOtherState && !isCt) {
      return {
        reply:
          `Thank you for reaching out! Our in-home laser measurement team currently serves homeowners across **Central Connecticut & Greater Hartford** (Newington, West Hartford, Farmington, Glastonbury, and surrounding CT communities).\n\n` +
          `Because your location appears to be outside our primary CT service area, we invite you to visit our **Newington showroom at 2434 Berlin Turnpike #7, Newington, CT** or call us at **(860) 757-3330** to discuss custom options.\n\n` +
          `Would you like to book a **Showroom Consultation** instead?`,
        links: [
          { label: "Showroom Hours & Directions", href: "/contact" },
          { label: "Call Us: (860) 757-3330", href: "tel:8607573330" },
        ],
        suggestedActions: ["Book Showroom Consultation", "Call (860) 757-3330", "Request an estimate"],
        bookingAction: {
          step: "select_service",
          date: targetDate,
        },
      };
    }
  }

  // STEP 1: Ask for Service Type if not yet clear
  if (!state.serviceType && !query.includes("showroom") && !query.includes("measure")) {
    return {
      reply:
        "We would love to help you with your project! Which type of appointment would you prefer?\n\n" +
        `• **Showroom Consultation**: Meet with a designer at our Newington showroom (${siteConfig.contact.fullAddress}) to review live stone slabs, hardwood, and cabinet displays.\n` +
        "• **In-Home Measurement**: Our technician visits your home with laser measurement tools to assess dimensions, subfloor, and layout (service-area eligibility and appointment time subject to staff confirmation).",
      links: [{ label: "Showroom Location & Hours", href: "/contact" }],
      suggestedActions: ["Showroom Consultation", "In-Home Measurement"],
      bookingAction: {
        step: "select_service",
        date: targetDate,
      },
    };
  }

  // STEP 2: Ask for Time Slot if not yet selected
  if (!state.slotTime) {
    const availableSlots = await assistantDb.listAvailableSlots(targetDate, serviceType);

    if (availableSlots.length === 0) {
      return {
        reply:
          `There are no open slots for **${serviceTitle}** on **${targetDate}** in Newington local time (ET).\n\n` +
          "Please choose another weekday or call our showroom at (860) 757-3330 for custom scheduling.",
        links: [{ label: "Contact Showroom", href: "/contact" }],
        suggestedActions: ["Check tomorrow", "Call (860) 757-3330", "Request an estimate"],
        bookingAction: {
          step: "select_slot",
          serviceType,
          date: targetDate,
          availableSlots: [],
        },
      };
    }

    return {
      reply:
        `Great! For your **${serviceTitle}** on **${targetDate}**, here are our open time slots in **America/New_York (Newington local time, ET)**.\n\n` +
        "Please select a time that fits your schedule:",
      links: [{ label: "Showroom Directions", href: "/contact" }],
      suggestedActions: availableSlots.slice(0, 5),
      bookingAction: {
        step: "select_slot",
        serviceType,
        date: targetDate,
        availableSlots,
        notes: projectContext,
      },
    };
  }

  // STEP 3: Ask for Missing Customer Details (Name, Email, Phone, Address)
  const missingFields: string[] = [];
  if (!state.customerName) missingFields.push("Full Name");
  if (!state.customerEmail) missingFields.push("Email Address");
  if (!state.customerPhone) missingFields.push("Phone Number");
  if (serviceType === "in_home_measurement" && !state.customerAddress) {
    missingFields.push("Street Address for measurement");
  }

  if (missingFields.length > 0) {
    return {
      reply:
        `You've selected **${targetDate} at ${state.slotTime} (ET)** for your **${serviceTitle}**.\n\n` +
        `To reserve this slot, please reply with your **${missingFields.join(", ")}**:\n\n` +
        `*(e.g. "My name is Jane Smith, email jane@example.com, phone (860) 555-0199${serviceType === "in_home_measurement" ? ", address 123 Main St, Newington" : ""}")*`,
      links: [{ label: "Privacy Policy", href: "/privacy-policy" }],
      suggestedActions: ["Need to change time slot", "Request an estimate instead"],
      bookingAction: {
        step: "collect_details",
        serviceType,
        date: targetDate,
        slotTime: state.slotTime,
        customerName: state.customerName,
        customerEmail: state.customerEmail,
        customerPhone: state.customerPhone,
        customerAddress: state.customerAddress,
        notes: projectContext,
      },
    };
  }

  // Service area check for in-home measurements (Connecticut / Central CT)
  if (serviceType === "in_home_measurement" && state.customerAddress) {
    const addr = state.customerAddress.toLowerCase();
    const hasOtherState = /\b(fl|florida|ca|california|tx|texas|nj|new jersey|ma|massachusetts|ny|new york|nc|sc|ohio|il|illinois)\b/i.test(addr);
    const isCt = /\b(ct|connecticut|newington|hartford|wethersfield|new britain|rocky hill|berlin|farmington|glastonbury|avon|simsbury|southington|06\d{3})\b/i.test(addr);

    if (hasOtherState && !isCt) {
      return {
        reply:
          `Thank you for providing your address (${state.customerAddress}). Our in-home laser measurement team currently serves homeowners across **Central Connecticut & Greater Hartford** (Newington, West Hartford, Farmington, Glastonbury, and surrounding CT communities).\n\n` +
          `Because your location is outside our primary CT service area, we invite you to visit our **Newington showroom at 2434 Berlin Turnpike #7, Newington, CT** or call us at **(860) 757-3330** to discuss custom options.\n\n` +
          `Would you like to book a **Showroom Consultation** instead?`,
        links: [
          { label: "Showroom Hours & Directions", href: "/contact" },
          { label: "Call Us: (860) 757-3330", href: "tel:8607573330" },
        ],
        suggestedActions: ["Book Showroom Consultation", "Call (860) 757-3330", "Request an estimate"],
        bookingAction: {
          step: "select_service",
          date: targetDate,
        },
      };
    }
  }

  // STEP 4: All Details Present -> Check Explicit Confirmation or Reserve Slot!
  const customerName = state.customerName!;
  const customerEmail = state.customerEmail!;
  const customerPhone = state.customerPhone!;
  const location =
    serviceType === "showroom_visit"
      ? siteConfig.contact.fullAddress
      : state.customerAddress || "At your home address";

  const coverageNotice =
    serviceType === "showroom_visit"
      ? "Consultation will be reserved at our Newington showroom upon confirmation."
      : "In-home measurements require technician dispatch; service-area eligibility and arrival time will be confirmed by staff.";

  // If customer has NOT explicitly confirmed yet, show summary and ask to confirm!
  if (!state.isConfirmation) {
    return {
      reply:
        `### Please Review and Confirm Your Appointment Details:\n\n` +
        `• **Appointment Type**: ${serviceTitle}\n` +
        `• **Date & Time**: **${targetDate} at ${state.slotTime}** (America/New_York Time)\n` +
        `• **Location**: ${location}\n` +
        `• **Customer Name**: ${customerName}\n` +
        `• **Email**: ${customerEmail}\n` +
        `• **Phone**: ${customerPhone}\n` +
        `• **Project Notes**: ${projectContext}\n` +
        `• **Notice**: ${coverageNotice}\n\n` +
        `Click **"Confirm & Book Appointment"** below or reply **"confirm"** to submit your reservation.`,
      links: [{ label: "View Showroom Location", href: "/contact" }],
      suggestedActions: ["Confirm & Book Appointment", "Change time slot"],
      bookingAction: {
        step: "confirm_booking",
        serviceType,
        date: targetDate,
        slotTime: state.slotTime,
        customerName,
        customerEmail,
        customerPhone,
        customerAddress: state.customerAddress,
        notes: projectContext,
      },
    };
  }

  // STEP 5: Explicit Confirmation -> Reserve the slot atomically in DB!
  try {
    const targetStatus = serviceType === "in_home_measurement" ? "pending_confirmation" : "confirmed";
    const appointment = await assistantDb.createAppointmentAtomic({
      conversationId: conversationId || undefined,
      serviceType,
      appointmentDate: targetDate,
      slotTime: state.slotTime,
      customerName,
      customerEmail,
      customerPhone,
      customerAddress: state.customerAddress,
      status: targetStatus,
      notificationStatus: "simulated",
      notes:
        serviceType === "in_home_measurement"
          ? `In-home measurement request for ${state.customerAddress || "address pending"}. Service-area coverage and appointment time pending staff confirmation. ${projectContext}`
          : projectContext,
    });

    const confirmationCode = `#APT-${appointment.id.slice(0, 8).toUpperCase()}`;

    const confirmationMessage =
      serviceType === "in_home_measurement"
        ? `📋 **Request Received — Pending Staff Confirmation!** Your in-home measurement request has been recorded in our system.\n\n` +
          `• **Confirmation Reference**: **${confirmationCode}**\n` +
          `• **Service**: In-Home Measurement Request\n` +
          `• **Requested Date & Time**: ${targetDate} at ${state.slotTime} (America/New_York Time)\n` +
          `• **Address**: ${location}\n` +
          `• **Customer**: ${customerName} (${customerPhone})\n` +
          `• **Status**: **Pending Staff Confirmation**\n\n` +
          `Because in-home measurement coverage depends on travel distance and technician scheduling, our Newington team will review your location and contact you promptly at **${customerPhone}** to verify service-area eligibility and confirm the visit.`
        : `✓ **Confirmed!** Your appointment has been successfully scheduled and reserved in our system.\n\n` +
          `• **Confirmation Reference**: **${confirmationCode}**\n` +
          `• **Service**: ${serviceTitle}\n` +
          `• **Date & Time**: ${targetDate} at ${state.slotTime} (America/New_York Time)\n` +
          `• **Location**: ${location}\n` +
          `• **Customer**: ${customerName} (${customerPhone})\n\n` +
          `A calendar invitation and confirmation reminder have been recorded. Our Newington showroom team looks forward to helping you with your ${projectContext}!`;

    return {
      reply: confirmationMessage,
      links: [
        { label: "Showroom Directions (Newington, CT)", href: "/contact" },
        { label: "Browse Product Gallery", href: "/gallery" },
      ],
      suggestedActions: ["Explore flooring", "Compare countertops", "Request an estimate"],
      bookingAction: {
        step: "confirmed",
        serviceType,
        date: targetDate,
        slotTime: state.slotTime,
        customerName,
        customerEmail,
        customerPhone,
        customerAddress: state.customerAddress,
        notes: projectContext,
        confirmationCode,
        appointmentId: appointment.id,
      },
    };
  } catch (err: unknown) {
    if ((err as { message?: string })?.message === "SLOT_ALREADY_BOOKED") {
      // Slot collision: fetch remaining available slots
      const remainingSlots = await assistantDb.listAvailableSlots(targetDate, serviceType);
      return {
        reply:
          `Sorry, the **${state.slotTime}** slot on **${targetDate}** was just booked by another customer.\n\n` +
          `Here are the remaining open times for this date in **Newington local time (ET)**:`,
        links: [{ label: "Call Us: (860) 757-3330", href: "tel:8607573330" }],
        suggestedActions: remainingSlots.slice(0, 5),
        bookingAction: {
          step: "select_slot",
          serviceType,
          date: targetDate,
          availableSlots: remainingSlots,
          customerName,
          customerEmail,
          customerPhone,
          customerAddress: state.customerAddress,
          notes: projectContext,
        },
      };
    }
    throw err;
  }
}

function buildTailoredRecommendation(state: ConversationState): MatchResult {
  const room = state.room || "Home";
  const style = state.style || "Modern";
  const budget = state.budget || "Mid-Range Quality";
  const dim = state.dimensions || "Medium";

  const summary = `Project: ${room} Renovation\nStyle: ${style}\nBudget Tier: ${budget}\nEstimated Dimensions: ${dim}\nRecommendation: Verified KFD materials with professional installation.`;

  // Flooring Recommendation
  if (state.service === "flooring" || state.priority === "easy-cleaning" || state.priority === "durability") {
    return {
      reply:
        `### Tailored Flooring Recommendation for your **${room}** (${style}, ${dim})\n\n` +
        `Here is how our verified flooring options match your space:\n\n` +
        `• **Luxury Vinyl Plank (LVP)**: *Best match for easy maintenance & high moisture.* 100% waterproof, dent/scratch resistant, and easily cleaned with a damp mop. Ideal for busy families, pets, and kitchens.\n` +
        `• **Porcelain Tile**: *Maximum longevity and design variety.* Impervious to liquids and stains. Works exceptionally well with radiant floor heating in bathrooms and kitchens.\n` +
        `• **Hardwood Trade-off**: Unmatched organic warmth and home value, but requires prompt cleanup of liquid spills and indoor climate consistency.\n\n` +
        `*Pricing note*: Material and installation costs depend on exact square footage and subfloor condition. We offer free in-home laser measurements and showroom sample consultations.`,
      links: [
        { label: "Explore Flooring Overview", href: "/flooring" },
        { label: "Luxury Vinyl Planks", href: "/flooring/laminates-vinyl" },
        { label: "Porcelain & Ceramic Tile", href: "/flooring/tiles" },
        { label: "Hardwood Collection", href: "/flooring/hardwood" },
      ],
      suggestedActions: ["Book showroom visit", "Request an estimate", "Talk to our team"],
      estimateAction: {
        service: "flooring",
        label: `Request ${room} Flooring Estimate`,
        notes: summary,
      },
      summary,
    };
  }

  // Countertops Recommendation
  if (state.service === "countertops" || state.priority === "zero-maintenance" || state.priority === "natural-stone") {
    return {
      reply:
        `### Tailored Countertop Comparison for your **${room}** (${style})\n\n` +
        `• **Quartz (Top Recommendation for Zero Maintenance)**: Non-porous engineered stone requiring zero sealing. Highly resistant to stains, wine, coffee, and daily cooking oils.\n` +
        `• **Granite**: 100% natural stone offering distinct earthy patterns and high heat tolerance. Requires simple annual sealant application.\n` +
        `• **Marble**: Breathtaking organic veining with unmatched prestige. Requires gentle care against acidic liquids (lemon, vinegar).\n\n` +
        `All slabs are custom templated with laser precision and installed by our in-house craftsmen.`,
      links: [
        { label: "Explore Countertops", href: "/countertops" },
        { label: "Kitchen Remodel", href: "/kitchen-remodel" },
      ],
      suggestedActions: ["Book showroom visit", "Request an estimate", "Compare quartz and granite"],
      estimateAction: {
        service: "countertops",
        label: `Request ${room} Countertop Estimate`,
        notes: summary,
      },
      summary,
    };
  }

  // Cabinets / Remodel Recommendation
  return {
    reply:
      `### Tailored Remodel Guidance for your **${room}** (${style}, ${budget})\n\n` +
      `Based on your preference for a **${style}** look at a **${budget}** level in a **${dim}** space:\n\n` +
      `• **Custom & Semi-Custom Cabinets**: Solid hardwood face frames, soft-close Blum hinges, and durable baked enamel finishes that resist kitchen moisture.\n` +
      `• **Layout & Storage**: Deep pull-out drawers, built-in pantries, and functional corner organizers to maximize usable space.\n` +
      `• **Turnkey Coordination**: We handle demolition, cabinetry, countertops, tile backsplash, and flooring under one coordinated team.\n\n` +
      `*Next step*: We recommend a free in-store 3D design consultation at our Newington showroom to review cabinet samples and layouts.`,
    links: [
      { label: "Kitchen Remodel Services", href: "/kitchen-remodel" },
      { label: "Cabinet Options", href: "/services" },
      { label: "Showroom Location", href: "/contact" },
    ],
    suggestedActions: ["Book showroom visit", "Request an estimate", "Talk to our team"],
    estimateAction: {
      service: "kitchen-remodel",
      label: `Request ${room} Remodel Estimate`,
      notes: summary,
    },
    summary,
  };
}

function handleUnverifiedQuery(query: string, state: ConversationState): MatchResult {
  const roomStr = state.room ? ` for your ${state.room}` : "";
  const callLink = getShowroomCallLink();
  let topicDetail = "custom pricing and installation costs";
  let explanation = "Because every kitchen and flooring project depends on custom measurements, slab grade, edge detail, and demolition/prep requirements, we provide customized written estimates and free in-home laser measurements rather than flat online figures.";

  if (query.includes("price") || query.includes("cost") || query.includes("how much")) {
    topicDetail = "custom material pricing and installation costs";
    if (query.includes("countertop") || query.includes("quartz") || query.includes("granite") || query.includes("marble")) {
      explanation = "Every countertop project requires accurate laser templating, edge profile selection, cutout planning (sink, cooktop, faucet), and cabinet level verification. Because material costs vary by stone grade (granite, quartz, marble), we provide free design consultations and laser-templated estimates.";
    } else if (query.includes("floor") || query.includes("tile") || query.includes("hardwood") || query.includes("lvp") || query.includes("vinyl")) {
      explanation = "Every flooring project requires accurate square footage, subfloor evaluation, moisture testing, and transition planning. To give you an exact, transparent quote, we offer free in-home laser measurements and showroom design consultations.";
    } else {
      explanation = "Every kitchen remodeling project requires precise measurements, layout design, and material selection. To give you an exact, transparent quote, we offer free in-store 3D design consultations and in-home laser measurements.";
    }
  } else if (query.includes("stock") || query.includes("inventory") || query.includes("boxes")) {
    topicDetail = "current warehouse slab and flooring inventory";
    explanation = "Our natural stone slabs and flooring collections rotate frequently through our distribution centers. We invite you to visit our Newington showroom to inspect current slabs and sample boards in person.";
  } else if (query.includes("warranty") || query.includes("guarantee")) {
    topicDetail = "specific manufacturer warranty terms";
    explanation = "Warranty terms vary by specific product line—including manufacturer warranties on engineered quartz and luxury vinyl wear layers, plus our KFD installation craftsmanship guarantee. Our specialists will provide full documentation for your selected products.";
  } else if (query.includes("timeline") || query.includes("lead time") || query.includes("how long")) {
    topicDetail = "project installation timelines";
    explanation = "Turnkey installation schedules depend on fabrication queues and material availability. Notably, our American-made cabinetry is assembled and ready to deliver within three working days.";
  }

  return {
    reply:
      `Regarding **${topicDetail}**${roomStr}:\n\n` +
      `${explanation}\n\n` +
      `We would love to provide exact details for your project. You can request a free written estimate or visit our Newington showroom at 2434 Berlin Turnpike:`,
    links: [
      { label: "Request Free Written Estimate", href: "/contact#contact-form" },
      { label: "Showroom Hours & Location", href: "/contact" },
      { label: callLink.label, href: callLink.href },
    ],
    suggestedActions: [
      "Can I book a showroom visit?",
      "Request an estimate",
      "Talk to our team",
    ],
    estimateAction: {
      service: state.service || "other",
      label: "Request a Free Estimate",
      notes: `Customer inquired about ${topicDetail}${roomStr}. Inquiring for detailed quote.`,
    },
  };
}

function handleDirectEstimate(state: ConversationState): MatchResult {
  const room = state.room || "Home";
  const service = state.service || "other";
  return {
    reply:
      `We would be delighted to prepare a detailed, free estimate for your **${room}** project! ` +
      `You can review and edit your project details in the **Free Estimate** tab, attach optional photos of your room, and submit directly to our Newington team.`,
    links: [{ label: "Contact & Showroom Info", href: "/contact" }],
    suggestedActions: ["Book showroom visit", "Talk to our team", "Explore flooring"],
    estimateAction: {
      service,
      label: `Proceed with ${room} Estimate`,
      notes: `Project: ${room} ${service}.\nStyle: ${state.style || "Standard"}.\nScope: Free in-store estimate request.`,
    },
  };
}
