"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Play, X } from "lucide-react";
import { Modal } from "./Modal";
import { errorMessage } from "@/lib/rooms";
import { copyToClipboard } from "@/lib/shareLink";

const primaryButton =
  "flex items-center justify-center gap-2 rounded-lg bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-400 disabled:opacity-50";

// Standalone canvas, logged out (CollabyDraw's CollabAuthPrompt).
// After signing in/up, AuthPage sends the user to /canvas?share=1, which reopens the Start dialog.
export const SignInPrompt = ({ onClose }: { onClose: () => void }) => {
  const router = useRouter();
  const callbackUrl = encodeURIComponent("/canvas?share=1");

  return (
    <Modal onClose={onClose}>
      <h2 className="mb-4 text-center text-xl font-bold text-indigo-300">Live collaboration</h2>
      <p className="mb-6 text-center text-sm text-neutral-300">
        Sign in or create a free account to share this canvas. Your drawing will be moved into a new room.
      </p>
      <div className="flex justify-center gap-3">
        <button className={primaryButton} onClick={() => router.push(`/signup?callbackUrl=${callbackUrl}`)}>
          Create account
        </button>
        <button
          className="rounded-lg bg-neutral-800 px-5 py-2.5 text-sm font-semibold hover:bg-neutral-700"
          onClick={() => router.push(`/signin?callbackUrl=${callbackUrl}`)}
        >
          Sign in
        </button>
      </div>
    </Modal>
  );
};

// Standalone + logged in, or a room's owner while it isn't shared (CollabyDraw's CreateRoomDialog).
// onStart does the real work; this only shows busy/error state.
export const StartSessionDialog = ({
  mode,
  onStart,
  onClose,
}: {
  mode: "standalone" | "room";
  onStart: (name: string) => Promise<void>;
  onClose: () => void;
}) => {
  // Room.slug is unique across the whole database, so a random suffix avoids most collisions
  const [name, setName] = useState(() => `Untitled-${crypto.randomUUID().slice(0, 4)}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStart = async () => {
    if (busy) return; // a double click must not create two rooms
    setBusy(true);
    setError(null);
    try {
      await onStart(name.trim());
    } catch (e) {
      setError(errorMessage(e, "Could not start the session"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <h2 className="mb-4 text-center text-xl font-bold text-indigo-300">Live collaboration</h2>
      <p className="mb-6 text-center text-sm text-neutral-300">
        Invite people to collaborate on your drawing in real-time.
      </p>

      {mode === "standalone" && (
        <input
          autoFocus
          type="text"
          value={name}
          disabled={busy}
          placeholder="Room name (3–20 chars)"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleStart()}
          className="mb-4 w-full rounded-md bg-neutral-800 px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-indigo-500"
        />
      )}

      <div className="flex justify-center">
        <button className={primaryButton} disabled={busy} onClick={handleStart}>
          <Play className="h-4 w-4" />
          {busy ? "Starting session..." : "Start session"}
        </button>
      </div>

      {error && <p className="mt-4 text-center text-sm text-red-400">{error}</p>}
    </Modal>
  );
};

// A room while it's shared (CollabyDraw's RoomSharingDialog). Only the owner gets "Stop session",
// and unlike CollabyDraw it really revokes the link for everyone.
export const ShareLinkDialog = ({
  link,
  isOwner,
  onStop,
  onClose,
}: {
  link: string;
  isOwner: boolean;
  onStop: () => Promise<void>;
  onClose: () => void;
}) => {
  const [copied, setCopied] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, []);

  const handleCopy = async () => {
    if (await copyToClipboard(link)) {
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleStop = async () => {
    if (
      !window.confirm(
        "Stop sharing? The current link will stop working and everyone you shared it with will be removed from the room. Starting a new session creates a new link."
      )
    )
      return;
    setStopping(true);
    setError(null);
    try {
      await onStop();
    } catch (e) {
      setError(errorMessage(e, "Could not stop the session"));
      setStopping(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <h2 className="mb-6 text-center text-xl font-bold text-indigo-300">Live collaboration</h2>

      <p className="mb-2 text-sm font-semibold">Link</p>
      <div className="mb-6 flex gap-2">
        <div className="flex-1 truncate rounded-md bg-neutral-800 px-3 py-2 text-sm text-neutral-200 select-text">
          {link}
        </div>
        <button className={primaryButton} onClick={handleCopy} title="Copy link">
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? "Copied!" : "Copy link"}
        </button>
      </div>

      {isOwner ? (
        <>
          <p className="mb-6 text-sm text-neutral-400">
            Stopping the session makes this link stop working and removes everyone you shared it with.
            The room and your drawing stay.
          </p>
          <div className="flex justify-center">
            <button
              disabled={stopping}
              onClick={handleStop}
              className="flex items-center gap-2 rounded-lg bg-red-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-600 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
              {stopping ? "Stopping..." : "Stop session"}
            </button>
          </div>
        </>
      ) : (
        <p className="text-center text-sm text-neutral-400">Only the room&apos;s owner can stop this session.</p>
      )}

      {error && <p className="mt-4 text-center text-sm text-red-400">{error}</p>}
    </Modal>
  );
};
