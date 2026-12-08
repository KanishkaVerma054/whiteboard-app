"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PanelLeft } from "lucide-react";
import Canvas from "./Canvas";
import { RoomsSidebar } from "./RoomsSidebar";
import { getToken } from "@/lib/auth";

const RoomCanvas = ({ roomId }: { roomId: string }) => {
  const router = useRouter();
  const [token, setTokenState] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const t = getToken();
    if (!t) {
      router.push(`/signin?callbackUrl=${encodeURIComponent(`/canvas/${roomId}`)}`);
      return;
    }
    setTokenState(t);
  }, [router, roomId]);

  if (!token) return <div>Loading...</div>;

  return (
    <div>
      <Canvas roomId={roomId} token={token} />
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
    </div>
  );
};

export default RoomCanvas;
