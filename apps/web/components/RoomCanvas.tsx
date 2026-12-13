"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PanelLeft } from "lucide-react";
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

  if (!token) return <div>Loading...</div>;

  return (
    <div>
      <Canvas roomId={roomId} token={token} shareId={shareId} onAccessLost={setAccessLost} />
      <button
        title="My rooms"
        className="fixed top-4 right-4 rounded-lg bg-neutral-800 p-2 text-white hover:bg-neutral-700 select-none"
        onClick={() => setSidebarOpen(true)}
      >
        <PanelLeft className="h-5 w-5" />
      </button>
      {sidebarOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-black/40" onClick={() => setSidebarOpen(false)} />
          <div className="fixed left-0 top-0 z-50 h-full">
            <RoomsSidebar activeRoomId={roomId} onClose={() => setSidebarOpen(false)} />
          </div>
        </>
      )}
      {accessLost && (
        // an overlay, not a redirect: the guest should see why the canvas stopped
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-neutral-950/90 text-white select-none">
          <p className="text-lg">
            {accessLost === "revoked"
              ? "The owner stopped sharing this room."
              : "You don't have access to this room. Ask the owner for a new link."}
          </p>
          <div className="flex gap-2">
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
