"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleUserRound, LogOut } from "lucide-react";
import { clearToken, getToken } from "@/lib/auth";
import { getMe, Me } from "@/lib/rooms";

// Bottom of the sidebar: the user's name; clicking it opens a small menu (above it) with "Sign out".
export const AccountMenu = ({ onAuthError }: { onAuthError: (e: unknown) => boolean }) => {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    let cancelled = false;
    getMe(token)
      .then((user) => {
        if (!cancelled) setMe(user);
      })
      .catch((e) => {
        // a bad/expired token goes back to sign-in (same handler the room list uses)
        if (!cancelled && !onAuthError(e)) console.error("Could not load account:", e);
      });
    return () => {
      cancelled = true;
    };
  }, [onAuthError]);

  // close on a click outside the menu, or on Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const handleSignOut = () => {
    clearToken();
    // the standalone canvas works logged out; leaving the room page unmounts Canvas, closing its socket
    router.push("/canvas");
  };

  return (
    <div ref={rootRef} className="relative">
      {open && (
        <div
          role="menu"
          className="absolute bottom-full left-0 right-0 mb-2 rounded-lg border border-neutral-700 bg-neutral-800 p-1 shadow-xl"
        >
          {me && (
            <div className="border-b border-neutral-700 px-3 py-2">
              <div className="truncate text-sm font-semibold">{me.name}</div>
              <div className="truncate text-xs text-neutral-400">{me.email}</div>
            </div>
          )}
          <button
            role="menuitem"
            onClick={handleSignOut}
            className="mt-1 flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-neutral-200 hover:bg-neutral-700 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </div>
      )}

      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold uppercase hover:bg-neutral-800 ${
          open ? "bg-neutral-800" : ""
        }`}
      >
        <CircleUserRound className="h-5 w-5 shrink-0" />
        <span className="truncate">{me?.name ?? "Account"}</span>
      </button>
    </div>
  );
};
