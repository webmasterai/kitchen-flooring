"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { AssistantChatModal } from "./AssistantChatModal";
import { AssistantLauncher } from "./AssistantLauncher";

export function AssistantContainer() {
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Explicit query param check if someone wants to disable it (?assistant=0 or ?assistant=false)
  const queryParam = searchParams.get("assistant");
  const queryDisabled = queryParam === "0" || queryParam === "false";

  // Enabled by default in current demo/staging configuration or via environment variable
  const envVal = process.env.NEXT_PUBLIC_AI_ASSISTANT_ENABLED;
  const isEnabled = queryDisabled
    ? false
    : envVal === "true" || envVal === "1" || envVal === undefined;

  if (!isEnabled) {
    return null;
  }

  return (
    <>
      <AssistantLauncher isOpen={isOpen} onToggle={() => setIsOpen((prev) => !prev)} />
      <AssistantChatModal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        currentPath={pathname}
      />
    </>
  );
}
