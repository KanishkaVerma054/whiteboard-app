"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Canvas from "./Canvas";
import { RoomsSidebar } from "./RoomsSidebar";
import { getToken } from "@/lib/auth";
import { getShareIdFromHash } from "@/lib/shareLink";

const RoomCanvas = ({ roomId }: { roomId: string }) => {
  const router = useRouter();
  const [token, setTokenState] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // the share id from a #room= link; read in the same effect as the token, so Canvas
  // (which mounts once the token is set) always gets it on its first render
  const [shareId, setShareId] = useState<string | null>(null);
  // set when the ws-server refuses us or the owner stops the session
  const [accessLost, setAccessLost] = useState<null | "denied" | "revoked">(null);

  useEffect(() => {
    const t = getToken();
    if (!t) {
      // keep the #room= part through sign-in, or a guest would come back without access
      // pathname, not /canvas/<id>: a guest who came in by /canvas#room= goes back there
      router.push(`/signin?callbackUrl=${encodeURIComponent(window.location.pathname + window.location.hash)}`);
      return;
    }
    setShareId(getShareIdFromHash(window.location.hash));
    setTokenState(t);
  }, [router, roomId]);

  // Escape closes the sidebar
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [sidebarOpen]);

  if (!token) return <div>Loading...</div>;

  return (
    <div>
      <Canvas roomId={roomId} token={token} shareId={shareId} onAccessLost={setAccessLost} />
      {/* The sidebar stays mounted and slides in/out with a transform, so it animates both ways
          (and its rooms are already loaded when it opens). `inert` keeps the hidden sidebar out of
          Tab focus and clicks. */}
      <div
        className={`fixed inset-0 z-40 bg-black/40 transition-opacity duration-300 ${
          sidebarOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={() => setSidebarOpen(false)}
      />
      <div
        inert={!sidebarOpen}
        className={`fixed left-0 top-0 z-50 h-dvh w-72 max-w-[calc(100vw-4rem)] transition-transform duration-300 ease-out ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <RoomsSidebar activeRoomId={roomId} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      </div>
      {/* the toggle rides along the sidebar's right edge: top-left when closed, next to the panel when open.
          19rem = the sidebar's w-72 (18rem) + 1rem gap; on very narrow phones the sidebar is
          100vw - 4rem instead, so the button stays on screen */}
      <button
        title={sidebarOpen ? "Close sidebar" : "My rooms"}
        aria-expanded={sidebarOpen}
        className={`fixed top-4 z-50 rounded-lg bg-neutral-800 p-2 text-white transition-[left] duration-300 ease-out hover:bg-neutral-700 select-none ${
          sidebarOpen ? "left-[min(19rem,calc(100vw-3.25rem))]" : "left-4"
        }`}
        onClick={() => setSidebarOpen((o) => !o)}
      >
        {sidebarOpen ? <PanelLeftClose className="h-5 w-5" /> : <PanelLeftOpen className="h-5 w-5" />}
      </button>
      {accessLost && (
        // an overlay, not a redirect: the guest should see why the canvas stopped
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-neutral-950/90 px-6 text-center text-white select-none">
          <p className="text-lg">
            {accessLost === "revoked"
              ? "The owner stopped sharing this room."
              : "You don't have access to this room. Ask the owner for a new link."}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button className="rounded-lg bg-neutral-800 px-4 py-2 hover:bg-neutral-700" onClick={() => router.push("/dashboard")}>
              Go to my rooms
            </button>
            {/* a full load: from /canvas#room=… a router push to /canvas is only a hash change */}
            <button className="rounded-lg bg-neutral-800 px-4 py-2 hover:bg-neutral-700" onClick={() => window.location.assign("/canvas")}>
              Open my canvas
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default RoomCanvas;
