"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AuthCard, type AuthTheme } from "./AuthPage";

export type AuthMode = "signin" | "signup";

type Props = {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onClosed: () => void; // called once the closing animation has finished
  callbackUrl?: string;
  header?: { title: string; description: string }; // replaces the logo + welcome text
  onSuccess?: () => void; // instead of navigating to callbackUrl after sign-in
  theme?: AuthTheme;
};

// Sign-in / sign-up popup. Opens with the backdrop fading in and the card rising + scaling up;
// closing plays the reverse, and only then tells the parent to unmount it.
export function AuthModal({
  mode,
  onModeChange,
  onClosed,
  callbackUrl = "/dashboard",
  header,
  onSuccess,
  theme = "navy",
}: Props) {
  const [closing, setClosing] = useState(false);
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  const close = () => setClosing(true);

  useEffect(() => {
    // remember what had focus (the Sign in button), so focus goes back there on close
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLInputElement>("input")?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setClosing(true);
    };
    window.addEventListener("keydown", onKey);

    // no page scrolling behind the popup
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex justify-center overflow-y-auto px-4 py-8">
      <div
        className={`fixed inset-0 ${theme === "navy" ? "bg-[#060b18]/70 backdrop-blur-sm" : "bg-black/50"} ${closing ? "auth-backdrop-out" : "auth-backdrop-in"}`}
        onClick={close}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        // my-auto, not items-center on the parent: when the card is taller than the screen (landscape
        // phone, keyboard open), items-center pushes its top out of reach of scrolling
        className={`relative my-auto h-fit w-full max-w-md ${closing ? "auth-card-out" : "auth-card-in"}`}
        // the card's own animation ending (not a bubbled one from inside it) finishes the close
        onAnimationEnd={(e) => {
          if (closing && e.target === e.currentTarget) onClosed();
        }}
      >
        <AuthCard
          isSignin={mode === "signin"}
          callbackUrl={callbackUrl}
          onClose={close}
          onSwitch={() => onModeChange(mode === "signin" ? "signup" : "signin")}
          titleId={titleId}
          header={header}
          onSuccess={onSuccess}
          theme={theme}
        />
      </div>
    </div>
  );
}
