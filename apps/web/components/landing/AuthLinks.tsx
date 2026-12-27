"use client";

import Link from "next/link";
import { createContext, useContext, useState, useSyncExternalStore } from "react";
import { getToken } from "@/lib/auth";
import { AuthModal, type AuthMode } from "@/components/AuthModal";

// Sign in / Sign up on the home page open a popup instead of going to /signin or /signup.
// The provider holds which form is open; NavActions and HeroActions both open it.
const OpenAuthContext = createContext<(mode: AuthMode) => void>(() => {});

export function AuthModalProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<AuthMode | null>(null);
  return (
    <OpenAuthContext.Provider value={setMode}>
      {children}
      {mode && <AuthModal mode={mode} onModeChange={setMode} onClosed={() => setMode(null)} />}
    </OpenAuthContext.Provider>
  );
}

// localStorage has no change event within the same tab; reading once per render is enough here
const subscribe = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
};

// signed out on the server; the client swaps in "My rooms" after hydration if a token exists
function useSignedIn() {
  return useSyncExternalStore(
    subscribe,
    () => getToken() !== null,
    () => false,
  );
}

const primary =
  "inline-flex h-10 items-center justify-center rounded-lg bg-[#2f6fe0] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#245bc0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6ea2f8]";
const quiet =
  "inline-flex h-10 items-center justify-center rounded-lg px-3 text-sm font-semibold text-[#e8ecf6] transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6ea2f8]";
const outline =
  "inline-flex h-10 items-center justify-center rounded-lg border border-white/20 bg-white/5 px-4 text-sm font-semibold text-[#e8ecf6] transition-colors hover:border-white/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6ea2f8]";

export function NavActions() {
  const signedIn = useSignedIn();
  const openAuth = useContext(OpenAuthContext);
  return (
    <div className="flex items-center gap-1.5 sm:gap-2">
      {/* the hero's own "Try now" is right below on a phone, so the nav keeps only the account buttons */}
      <Link href="/canvas" className={`${primary} max-sm:hidden`}>
        Try now
      </Link>
      {signedIn ? (
        <Link href="/dashboard" className={outline}>
          My rooms
        </Link>
      ) : (
        <>
          <button type="button" onClick={() => openAuth("signin")} className={quiet}>
            Sign in
          </button>
          <button type="button" onClick={() => openAuth("signup")} className={`${outline} max-[24rem]:hidden`}>
            Sign up
          </button>
        </>
      )}
    </div>
  );
}

export function HeroActions() {
  const signedIn = useSignedIn();
  const openAuth = useContext(OpenAuthContext);
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      <Link href="/canvas" className={`${primary} h-12 px-6 text-base`}>
        Try now
      </Link>
      {signedIn ? (
        <Link href="/dashboard" className={`${outline} h-12 px-6 text-base`}>
          Open my rooms
        </Link>
      ) : (
        <button type="button" onClick={() => openAuth("signup")} className={`${outline} h-12 px-6 text-base`}>
          Create a free account
        </button>
      )}
    </div>
  );
}
