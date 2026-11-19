"use client";

import { cn } from "@/lib/cn";

interface AssistantLauncherProps {
  isOpen: boolean;
  onToggle: () => void;
}

export function AssistantLauncher({ isOpen, onToggle }: AssistantLauncherProps) {
  return (
    <aside
      aria-label="AI Project Assistant"
      className="fixed bottom-5 right-5 z-40 sm:bottom-6 sm:right-6"
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-controls="assistant-chat-panel"
        aria-label={isOpen ? "Close Project Assistant" : "Open Project Assistant"}
        className={cn(
          "group relative flex h-13 w-13 sm:h-14 sm:w-14 items-center justify-center rounded-full shadow-lg transition-all duration-300 ease-out cursor-pointer",
          "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#028051]",
          isOpen
            ? "bg-neutral-800 text-white hover:bg-neutral-900 shadow-neutral-900/20"
            : "bg-[#028051] text-white hover:bg-[#016641] shadow-[#028051]/30 hover:shadow-xl hover:scale-105 active:scale-95",
        )}
      >
        {/* Subtle status pulse when closed */}
        {!isOpen && (
          <span
            aria-hidden="true"
            className="absolute -inset-1 rounded-full bg-[#028051]/20 animate-pulse pointer-events-none"
          />
        )}

        {/* Chat / Close Icon */}
        {isOpen ? (
          <svg
            className="h-5 w-5 sm:h-6 sm:w-6 transition-transform duration-200 group-hover:rotate-90"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.5}
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        ) : (
          <svg
            className="h-6 w-6 sm:h-6.5 sm:w-6.5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
            />
          </svg>
        )}

        {/* Small online badge */}
        {!isOpen && (
          <span
            aria-hidden="true"
            className="absolute top-0.5 right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-400 ring-2 ring-white"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-800" />
          </span>
        )}
      </button>
    </aside>
  );
}
