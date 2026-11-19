"use client";

import { useState, type FormEvent, type ChangeEvent } from "react";
import { quoteServiceOptions } from "@/lib/content";
import { cn } from "@/lib/cn";

interface AssistantEstimateTabProps {
  conversationId?: string;
  initialService?: string;
  initialNotes?: string;
  onBackToChat: () => void;
  onSuccess: (enquiryId: string) => void;
}

export function AssistantEstimateTab({
  conversationId,
  initialService = "other",
  initialNotes = "",
  onBackToChat,
  onSuccess,
}: AssistantEstimateTabProps) {
  const [service, setService] = useState(initialService);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState(initialNotes || "I'd like to request an estimate for my project.");
  const [pending, setPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [confirmedId, setConfirmedId] = useState<string | null>(null);

  // Private project photo attachment
  const [attachedPhotos, setAttachedPhotos] = useState<Array<{ id: string; name: string }>>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Sync state if initial props change between recommendation turns
  const [prevNotes, setPrevNotes] = useState(initialNotes);
  if (initialNotes && initialNotes !== prevNotes) {
    setPrevNotes(initialNotes);
    setMessage(initialNotes);
  }

  const [prevService, setPrevService] = useState(initialService);
  if (initialService && initialService !== prevService) {
    setPrevService(initialService);
    setService(initialService);
  }

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingPhoto(true);
    setPhotoError(null);

    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch("/api/assistant/upload-photo", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setPhotoError(data.error || "Failed to upload photo.");
        return;
      }

      setAttachedPhotos((prev) => [...prev, { id: data.fileId, name: data.originalName }]);
    } catch {
      setPhotoError("Network error uploading photo.");
    } finally {
      setUploadingPhoto(false);
    }
  }

  function handleRemovePhoto(index: number) {
    setAttachedPhotos((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setFieldErrors({});
    setGeneralError(null);

    const formData = new FormData(e.currentTarget);
    const resolvedName = ((formData.get("name") as string) || name).trim();
    const resolvedEmail = ((formData.get("email") as string) || email).trim();
    const resolvedPhone = ((formData.get("phone") as string) || phone).trim();
    const resolvedService = (formData.get("service") as string) || service;

    // Append private photo references to message for staff visibility
    let finalMessage = ((formData.get("message") as string) || message).trim();
    if (attachedPhotos.length > 0) {
      finalMessage += `\n\n[Private Project Photos Attached: ${attachedPhotos.map((p) => `${p.name} (ID: ${p.id})`).join(", ")}]`;
    }

    try {
      const payload = {
        name: resolvedName,
        email: resolvedEmail,
        phone: resolvedPhone,
        service: resolvedService,
        message: finalMessage,
      };

      const res = await fetch("/api/quote", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        ok: boolean;
        id?: string;
        error?: string;
        fieldErrors?: Record<string, string[]>;
      };

      if (!res.ok || !data.ok) {
        if (data.fieldErrors) {
          setFieldErrors(data.fieldErrors);
        } else {
          setGeneralError(data.error || "Unable to save your estimate request right now. Please call (860) 757-3330.");
        }
        return;
      }

      if (data.id) {
        setConfirmedId(data.id);

        // Link enquiry to conversation transcript in DB
        if (conversationId) {
          fetch("/api/assistant/link-enquiry", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              conversationId,
              enquiryId: data.id,
            }),
          }).catch((err) => console.warn("Failed to link enquiry:", err));
        }

        onSuccess(data.id);
      }
    } catch {
      setGeneralError("Network connection error. Please try again or call our showroom.");
    } finally {
      setPending(false);
    }
  }

  if (confirmedId) {
    return (
      <div className="flex flex-col items-center justify-center p-6 text-center animate-fade-in">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-[#028051] mb-4">
          <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h4 className="heading-display text-xl font-bold text-gray-900 font-serif">Estimate Request Received!</h4>
        <p className="mt-2 text-sm text-gray-600 leading-relaxed">
          Thank you, <strong className="text-gray-900">{name || "valued customer"}</strong>. Your estimate inquiry has been saved and registered with our Newington showroom team.
        </p>
        <div className="mt-4 rounded-lg bg-neutral-100 px-3 py-2 text-xs font-mono text-neutral-600">
          Confirmation Reference: #{confirmedId.slice(0, 8)}
        </div>
        {attachedPhotos.length > 0 && (
          <p className="mt-2 text-xs text-[#028051] font-medium">
            ✓ {attachedPhotos.length} private project {attachedPhotos.length === 1 ? "photo" : "photos"} attached securely.
          </p>
        )}
        <p className="mt-3 text-xs text-gray-500">
          Our specialists will review your project details and follow up promptly.
        </p>
        <button
          type="button"
          onClick={onBackToChat}
          className="mt-6 inline-flex items-center gap-1.5 rounded-lg bg-[#028051] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#016641] transition-colors cursor-pointer"
        >
          ← Continue Chatting
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col p-4 sm:p-5 overflow-y-auto max-h-[70vh]">
      <div className="flex items-center justify-between border-b border-neutral-200/80 pb-3 mb-4">
        <div>
          <h4 className="text-sm font-bold text-gray-900 font-serif">Free In-Store Estimate Request</h4>
          <p className="text-xs text-gray-500">Review your project summary and submit to our team</p>
        </div>
        <button
          type="button"
          onClick={onBackToChat}
          className="text-xs font-medium text-[#028051] hover:underline cursor-pointer"
        >
          ← Back to Chat
        </button>
      </div>

      {generalError && (
        <div className="mb-4 rounded-lg bg-red-50 p-3 text-xs text-red-700 border border-red-200">
          {generalError}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {/* Name */}
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">
            Full Name <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            name="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="John Doe"
            className={cn(
              "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051]",
              fieldErrors.name && "border-red-400 bg-red-50/50",
            )}
          />
          {fieldErrors.name && (
            <p className="mt-1 text-[0.7rem] text-red-600">{fieldErrors.name[0]}</p>
          )}
        </div>

        {/* Email */}
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">
            Email Address <span className="text-red-500">*</span>
          </label>
          <input
            type="email"
            name="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="john@example.com"
            className={cn(
              "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051]",
              fieldErrors.email && "border-red-400 bg-red-50/50",
            )}
          />
          {fieldErrors.email && (
            <p className="mt-1 text-[0.7rem] text-red-600">{fieldErrors.email[0]}</p>
          )}
        </div>

        {/* Phone */}
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">
            Phone Number <span className="text-red-500">*</span>
          </label>
          <input
            type="tel"
            name="phone"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="(860) 555-0199"
            className={cn(
              "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051]",
              fieldErrors.phone && "border-red-400 bg-red-50/50",
            )}
          />
          {fieldErrors.phone && (
            <p className="mt-1 text-[0.7rem] text-red-600">{fieldErrors.phone[0]}</p>
          )}
        </div>

        {/* Service */}
        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">
            Primary Service <span className="text-red-500">*</span>
          </label>
          <select
            name="service"
            value={service}
            onChange={(e) => setService(e.target.value)}
            className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051]"
          >
            {quoteServiceOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Project Notes / Summary */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs font-semibold text-gray-700">
              Project Summary / Notes <span className="text-red-500">*</span>
            </label>
            <span className="text-[10px] text-gray-500">Editable project details</span>
          </div>
          <textarea
            name="message"
            required
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Tell us about your room size, preferred materials, or timeline..."
            className={cn(
              "w-full rounded-md border border-neutral-300 px-3 py-2 text-xs focus:border-[#028051] focus:outline-none focus:ring-1 focus:ring-[#028051] resize-none",
              fieldErrors.message && "border-red-400 bg-red-50/50",
            )}
          />
          {fieldErrors.message && (
            <p className="mt-1 text-[0.7rem] text-red-600">{fieldErrors.message[0]}</p>
          )}
        </div>

        {/* Private Project Photos Upload */}
        <div className="rounded-lg border border-dashed border-gray-300 p-3 bg-gray-50/60">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-gray-700">Add Private Photos (Optional)</span>
            {uploadingPhoto && <span className="text-[11px] text-[#028051] animate-pulse">Uploading...</span>}
          </div>
          <p className="text-[11px] text-gray-500 mt-0.5">
            Attach room pictures or floor plans. Kept strictly private for staff review only.
          </p>

          <label className="mt-2 inline-flex items-center gap-1.5 cursor-pointer rounded border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 shadow-sm">
            <svg className="w-3.5 h-3.5 text-gray-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            <span>Choose Image</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic"
              onChange={handlePhotoUpload}
              className="hidden"
              disabled={uploadingPhoto}
            />
          </label>

          {photoError && <p className="mt-1 text-[11px] text-red-600">{photoError}</p>}

          {attachedPhotos.length > 0 && (
            <div className="mt-2 space-y-1">
              {attachedPhotos.map((p, idx) => (
                <div key={p.id} className="flex items-center justify-between text-xs bg-white rounded border border-gray-200 px-2 py-1">
                  <span className="truncate max-w-[200px] text-gray-700">{p.name}</span>
                  <button
                    type="button"
                    onClick={() => handleRemovePhoto(idx)}
                    className="text-red-500 hover:text-red-700 ml-2 font-bold"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Submit button */}
        <div className="pt-2">
          <button
            type="submit"
            disabled={pending || uploadingPhoto}
            className="w-full rounded-lg bg-[#028051] py-2.5 px-4 text-sm font-semibold text-white shadow hover:bg-[#016641] disabled:opacity-60 transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {pending ? (
              <>
                <svg className="h-4 w-4 animate-spin text-white" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth={4} />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
                <span>Submitting Estimate Request...</span>
              </>
            ) : (
              <span>Submit Estimate Request →</span>
            )}
          </button>
        </div>

        <p className="text-center text-[0.68rem] text-gray-500 pt-1">
          Your information is sent securely to our team and is never shared or sold.
        </p>
      </form>
    </div>
  );
}
