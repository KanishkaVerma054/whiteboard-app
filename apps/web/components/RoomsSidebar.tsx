"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import axios from "axios";
import { Check, Pencil, Share2, SquarePen, Trash2 } from "lucide-react";
import { clearToken, getToken } from "@/lib/auth";
import { createRoom, deleteRoom, errorMessage, listRooms, RoomItem } from "@/lib/rooms";
import { buildShareLink, copyToClipboard } from "@/lib/shareLink";
import { AccountMenu } from "./AccountMenu";

// fills its container; the parent sets the width
export const RoomsSidebar = ({
  activeRoomId,
  onClose,
  open = true,
}: {
  activeRoomId?: string;
  onClose?: () => void;
  // whether the sidebar is showing; RoomCanvas keeps it mounted while hidden (for the slide animation)
  open?: boolean;
}) => {
  const router = useRouter();
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showInput, setShowInput] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The sidebar stays mounted while hidden, so its state survives a close. When it closes with an
  // empty room-name input, drop the input; a typed name is kept for when it opens again.
  // Adjusting state during render on a prop change (React's recommended pattern), not in an effect.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (!open && showInput && !newName.trim()) {
      setShowInput(false);
      setNewName("");
      setError(null);
    }
  }

  // a 403 means the stored token is invalid/expired — send the user back to sign in
  const handleAuthError = useCallback(
    (e: unknown) => {
      if (axios.isAxiosError(e) && e.response?.status === 403 && e.response.data?.message === "unauthorized") {
        clearToken();
        router.push("/signin?callbackUrl=/dashboard");
        return true;
      }
      return false;
    },
    [router]
  );

  const load = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    try {
      setRooms(await listRooms(token));
    } catch (e) {
      if (!handleAuthError(e)) setError(errorMessage(e, "Could not load rooms"));
    } finally {
      setLoading(false);
    }
  }, [handleAuthError]);

  useEffect(() => {
    load();
    return () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, [load]);

  const handleCreate = async () => {
    const token = getToken();
    const name = newName.trim();
    if (!token || !name || creating) return;
    setCreating(true);
    setError(null);
    try {
      const roomId = await createRoom(token, name);
      setNewName("");
      setShowInput(false);
      await load();
      onClose?.();
      router.push(`/canvas/${roomId}`);
    } catch (e) {
      if (!handleAuthError(e)) setError(errorMessage(e, "Could not create room"));
    } finally {
      setCreating(false);
    }
  };

  const handleShare = async (e: React.MouseEvent, room: RoomItem) => {
    e.preventDefault();
    e.stopPropagation();
    // only shared rooms have a working link (the button isn't shown otherwise)
    if (!room.shareId) return;
    if (await copyToClipboard(buildShareLink(room.shareId))) {
      setCopiedId(room.id);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const handleDelete = async (e: React.MouseEvent, room: RoomItem) => {
    e.preventDefault();
    e.stopPropagation();
    if (!window.confirm(`Delete "${room.slug}"? This erases all its drawings.`)) return;
    const token = getToken();
    if (!token) return;
    setError(null);
    try {
      await deleteRoom(token, room.id);
      setRooms((prev) => prev.filter((r) => r.id !== room.id));
      if (String(room.id) === activeRoomId) {
        onClose?.();
        router.push("/dashboard");
      }
    } catch (e) {
      if (!handleAuthError(e)) setError(errorMessage(e, "Could not delete room"));
    }
  };

  const today = new Date().toDateString();
  const groups = [
    { label: "Today", items: rooms.filter((r) => new Date(r.createdAt).toDateString() === today) },
    { label: "Older", items: rooms.filter((r) => new Date(r.createdAt).toDateString() !== today) },
  ];

  return (
    <aside className="w-full h-full bg-neutral-900 text-white border-r border-neutral-800 flex flex-col p-3 select-none">
      {/* header like tldraw's: logo on the left, "new room" (pen-in-square) icon on the right */}
      <div className="flex items-center justify-between px-2 py-2">
        <Link href="/dashboard" className="flex items-center gap-2" onClick={onClose}>
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-white">
            <Pencil className="h-4 w-4 text-neutral-900" />
          </span>
          <span className="text-xl font-bold tracking-tight">thinkdraw</span>
        </Link>
        <button
          title="New room"
          className={`rounded-md p-1.5 hover:bg-neutral-800 ${showInput ? "bg-neutral-800" : ""}`}
          onClick={() => {
            setShowInput((s) => !s);
            setError(null);
          }}
        >
          <SquarePen className="h-5 w-5" />
        </button>
      </div>

      <div className="px-2 pb-2 pt-4 text-base font-bold">My Workspace</div>

      {showInput && (
        <div className="px-2 py-2">
          <input
            autoFocus
            type="text"
            placeholder="Room name (3–20 chars)"
            value={newName}
            disabled={creating}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCreate();
              if (e.key === "Escape") setShowInput(false);
            }}
            className="w-full rounded-md bg-neutral-800 px-3 py-2 text-base outline-none md:text-sm focus:ring-1 focus:ring-indigo-500"
          />
        </div>
      )}

      {error && <div className="px-2 py-1 text-sm text-red-400">{error}</div>}

      <div className="my-2 border-t border-neutral-800" />

      <div className="flex-1 overflow-y-auto">
        {loading && <div className="px-3 py-2 text-sm text-neutral-500">Loading…</div>}
        {!loading && rooms.length === 0 && (
          <div className="px-3 py-2 text-sm text-neutral-500">No rooms yet. Click the pen icon to create one.</div>
        )}
        {groups.map(
          (g) =>
            g.items.length > 0 && (
              <div key={g.label} className="mb-4">
                <div className="px-3 py-2 text-sm text-neutral-400">{g.label}</div>
                {g.items.map((room) => (
                  <div
                    key={room.id}
                    className={`group flex items-center rounded-lg text-sm font-medium hover:bg-neutral-800 ${
                      String(room.id) === activeRoomId ? "bg-neutral-800" : ""
                    }`}
                  >
                    <Link
                      href={`/canvas/${room.id}`}
                      onClick={onClose}
                      className="flex min-w-0 flex-1 items-center gap-2 truncate px-3 py-2"
                    >
                      {room.shareId && (
                        <span title="Live session" className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                      )}
                      <span className="truncate">{room.slug}</span>
                    </Link>
                    {/* shown on row hover; a touch screen has no hover, so always shown there */}
                    <span className="flex items-center gap-1 pr-2 opacity-0 focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                      {room.shareId && (
                        <button
                          title="Copy share link"
                          className="rounded p-1 hover:bg-neutral-700 [@media(hover:none)]:p-2"
                          onClick={(e) => handleShare(e, room)}
                        >
                          {copiedId === room.id ? (
                            <Check className="h-4 w-4 text-green-400" />
                          ) : (
                            <Share2 className="h-4 w-4" />
                          )}
                        </button>
                      )}
                      <button
                        title="Delete room"
                        className="rounded p-1 hover:bg-neutral-700 hover:text-red-400 [@media(hover:none)]:p-2"
                        onClick={(e) => handleDelete(e, room)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )
        )}
      </div>

      <div className="mt-2 border-t border-neutral-800 pt-2">
        <AccountMenu onAuthError={handleAuthError} />
      </div>
    </aside>
  );
};
