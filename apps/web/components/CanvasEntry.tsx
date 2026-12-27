"use client";

// What /canvas shows:
//   /canvas                      → the standalone canvas (localStorage, no login)
//   /canvas#room=<shareId>       → a shared room: ask the server which room the link belongs to
//                                  (POST /share/resolve), then open it as a guest
// Share links carry no room number (like Excalidraw's), so this lookup replaces /canvas/<id>.

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import Canvas from "./Canvas";
import RoomCanvas from "./RoomCanvas";
import { clearToken, getToken } from "@/lib/auth";
import { errorMessage, resolveShare } from "@/lib/rooms";
import { getShareIdFromHash } from "@/lib/shareLink";

// The hash only exists in the browser. On the server (and the first client render) this
// returns undefined = "don't know yet", so the standalone canvas never flashes up (and never
// loads the local drawing) before a #room= link is noticed.
// Re-renders on hashchange too: a link pasted into a tab that already shows /canvas only
// changes the hash, and the page has to switch to that room.
function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
const useHash = () =>
  useSyncExternalStore<string | undefined>(subscribeHash, () => window.location.hash, () => undefined);

// the answer for ONE share id; a different hash means it's stale and we're checking again
type Resolved = { shareId: string; roomId: number | null; error: string | null };

const CanvasEntry = () => {
  const router = useRouter();
  const hash = useHash();
  const shareId = hash === undefined ? null : getShareIdFromHash(hash);
  const [resolved, setResolved] = useState<Resolved | null>(null);

  useEffect(() => {
    if (!shareId) return;
    const t = getToken();
    if (!t) {
      // guests must be logged in; come back to this same link afterwards
      router.push(`/signin?callbackUrl=${encodeURIComponent("/canvas" + window.location.hash)}`);
      return;
    }

    let cancelled = false; // the hash changed (or we unmounted) before the answer came
    resolveShare(t, shareId)
      .then((roomId) => {
        if (!cancelled) setResolved({ shareId, roomId, error: null });
      })
      .catch((e) => {
        if (cancelled) return;
        if (axios.isAxiosError(e) && e.response?.status === 403 && e.response.data?.message === "unauthorized") {
          // stale token (or one signed by another stack's JWT_SECRET)
          clearToken();
          router.push(`/signin?callbackUrl=${encodeURIComponent("/canvas" + window.location.hash)}`);
          return;
        }
        setResolved({ shareId, roomId: null, error: errorMessage(e, "Could not open this link") });
      });
    return () => {
      cancelled = true;
    };
  }, [shareId, router]);

  if (hash === undefined) return <div>Loading...</div>;

  // no (valid) #room= → the normal standalone canvas
  if (!shareId) return <Canvas roomId={null} token={null} />;

  if (!resolved || resolved.shareId !== shareId) return <div>Opening shared canvas...</div>;

  if (resolved.roomId === null) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-neutral-950 px-6 text-center text-white select-none">
        <p className="text-lg">{resolved.error}</p>
        <button
          className="rounded-lg bg-neutral-800 px-4 py-2 hover:bg-neutral-700"
          onClick={() => {
            // a full load of /canvas: a hash-only change would keep this page as it is
            window.location.assign("/canvas");
          }}
        >
          Open my canvas
        </button>
      </div>
    );
  }

  // RoomCanvas reads the share id from the hash itself and joins as a guest (or as the owner,
  // if it's their own link). key: a different link remounts it instead of reusing the old room.
  return <RoomCanvas key={shareId} roomId={String(resolved.roomId)} />;
};

export default CanvasEntry;
