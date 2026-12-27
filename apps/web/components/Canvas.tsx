"use client"

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Game } from "@/app/draw/Game";
import { Pencil, Share2 } from "lucide-react";
import axios from "axios";
import { CANVAS_STORAGE_KEY, PanelState, ZOOM_STEP } from "@/types/types";
import { clearToken, getToken } from "@/lib/auth";
import {
  createRoom,
  deleteRoom,
  getRoomInfo,
  importShapes,
  RoomInfo,
  startSharing,
  stopSharing,
} from "@/lib/rooms";
import { buildShareLink } from "@/lib/shareLink";
import { EraserTrail } from "./EraserTrail";
import { Toolbar, Tool } from "./Toolbar";
import { PropertiesPanel } from "./PropertiesPanel";
import { ZoomControls } from "./ZoomControls";
import { ShareLinkDialog, SignInPrompt, StartSessionDialog } from "./ShareDialogs";

const ERASER_CURSOR = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14'%3E%3Ccircle cx='7' cy='7' r='5' fill='black' stroke='white'/%3E%3C/svg%3E") 8 8, auto`;

const Canvas = ({
  roomId,
  token,
  shareId,
  onAccessLost,
}: {
  roomId: string | null;
  token: string | null;
  shareId?: string | null; // from the link's #room= part (guests)
  onAccessLost?: (reason: "denied" | "revoked") => void;
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<Game>();
  const [selectedTool, setSelectedTool] = useState<Tool>("select");
  const [scale,  setScale] = useState(1);
  const [iConnected, setIsConnected] = useState(false);
  const[panel, setPanel] = useState<PanelState | null>(null);
  const router = useRouter();

  // which share dialog is open, if any
  const [dialog, setDialog] = useState<null | "signin" | "start" | "link">(null);
  const [roomInfo, setRoomInfo] = useState<RoomInfo | null>(null);
  // the room's current share id: from the link for guests, from /info for the owner
  const [liveShareId, setLiveShareId] = useState<string | null>(shareId ?? null);

  // kept in a ref so a new callback from the parent doesn't re-run the effect below
  // (which would destroy the Game and reconnect)
  const onAccessLostRef = useRef(onAccessLost);
  useEffect(() => {
    onAccessLostRef.current = onAccessLost;
  }, [onAccessLost]);

  useEffect(() => {
    if (canvasRef.current) {
      const g = new Game(
        canvasRef.current,
        roomId,
        token,
        setScale,
        setPanel,
        setIsConnected,
        roomId
          ? () => {
              clearToken();
              // keep the #room= part, or a guest would come back without access
              router.push(
                `/signin?callbackUrl=${encodeURIComponent(window.location.pathname + window.location.hash)}`
              );
            }
          : undefined,
        shareId,
        (reason) => onAccessLostRef.current?.(reason),
        setSelectedTool // a state setter is stable, so it doesn't need to be in the deps
      );
      setGame(g);

      return () => {
        g.destroy();
      };
    }
  }, [canvasRef, roomId, token, router, shareId]);

  // Room mode: am I the owner, and is the room shared right now?
  useEffect(() => {
    if (!roomId || !token) return;
    getRoomInfo(token, roomId)
      .then((info) => {
        setRoomInfo(info);
        if (info.isOwner) {
          setLiveShareId(info.shareId ?? null);
          // just came from standalone → Start (?shared=1): show the new link straight away.
          // The owner's address bar stays /canvas/<id>; the link (no room number) is in the dialog.
          if (info.shareId && new URLSearchParams(window.location.search).get("shared") === "1") {
            setDialog("link");
            router.replace(`/canvas/${roomId}`); // so a refresh doesn't reopen it
          }
        }
      })
      .catch((e) => {
        if (
          axios.isAxiosError(e) &&
          e.response?.status === 403 &&
          e.response.data?.message === "unauthorized"
        ) {
          clearToken();
          router.push(
            `/signin?callbackUrl=${encodeURIComponent(window.location.pathname + window.location.hash)}`
          );
          return;
        }
        console.error("Could not load room info:", e);
      });
  }, [roomId, token, router]);

  // Standalone: back from sign-in/up with ?share=1 → reopen the Start dialog
  useEffect(() => {
    if (roomId !== null) return;
    if (new URLSearchParams(window.location.search).get("share") === "1" && getToken()) {
      setDialog("start");
      router.replace("/canvas"); // so a refresh doesn't reopen it
    }
  }, [roomId, router]);

  const openShare = () => {
    if (roomId === null) setDialog(getToken() ? "start" : "signin");
    else if (liveShareId) setDialog("link");
    else if (roomInfo?.isOwner) setDialog("start");
  };

  // Room owner, not shared: create the link and show it
  const handleRoomStart = async () => {
    if (!token || !roomId) return;
    const id = await startSharing(token, roomId);
    setLiveShareId(id);
    setDialog("link");
  };

  // Room owner: kill the link for everyone (the ws-server kicks connected guests)
  const handleStop = async () => {
    if (!token || !roomId) return;
    await stopSharing(token, roomId);
    setLiveShareId(null);
    setDialog(null);
  };

  // Standalone: the local drawing becomes a new room of the logged-in user
  const handleStandaloneStart = async (name: string) => {
    const t = getToken();
    if (!t || !game) return;

    // 1. create the room
    const newRoomId = await createRoom(t, name);

    try {
      // 2. upload the drawing with FRESH ids: Chat.shapeId is unique across the whole table,
      //    and the { shape } wrapper is the same format Game sends and toShape() reads
      const rows = game.getShapes().map((shape) => {
        const id = crypto.randomUUID();
        return { shapeId: id, message: JSON.stringify({ shape: { ...shape, id } }) };
      });
      if (rows.length > 0) await importShapes(t, newRoomId, rows);

      // 3. start the session
      await startSharing(t, newRoomId);

      // 4. only now (the server has it) remove the local copy
      localStorage.removeItem(CANVAS_STORAGE_KEY);

      // 5. open the new room; ?shared=1 opens the link dialog there. Not /canvas#room=…:
      //    we're already on /canvas, and a hash-only change wouldn't remount the page
      router.push(`/canvas/${newRoomId}?shared=1`);
    } catch (e) {
      // don't leave an empty half-made room in the sidebar
      await deleteRoom(t, newRoomId).catch(() => {});
      throw e; // StartSessionDialog shows it
    }
  };

  // Phones: the on-screen keyboard covers fixed bottom UI instead of resizing the page. Publish its
  // height as --keyboard-inset, which the toolbar, zoom and style panel add to their `bottom`.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const update = () => {
      const covered = window.innerHeight - vv.height - vv.offsetTop;
      root.style.setProperty("--keyboard-inset", `${vv.scale > 1.01 ? 0 : Math.max(0, Math.round(covered))}px`);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      root.style.removeProperty("--keyboard-inset");
    };
  }, []);

  // To update tool when changed
  useEffect(() => {
    game?.setTool(selectedTool);
  }, [selectedTool, game]);

  return (
    <div className="overflow-hidden h-dvh relative">
      <canvas
        ref={canvasRef}
        // touch-none: Game handles every finger gesture itself, the browser must not scroll or zoom
        className={`block touch-none ${
          selectedTool === "grab"
            ? "cursor-grab"
            : selectedTool === "select"
            ? "cursor-default"
            : "cursor-crosshair"
        }`}
        style={selectedTool === "eraser" ? { cursor: ERASER_CURSOR } : undefined}
      ></canvas>
      <EraserTrail isActive={selectedTool === "eraser"}/>
      <PropertiesPanel
        panel={panel}
        onFontFamilyChange={(f) => game?.setFontFamily(f)}
        onFontSizeChange={(s) => game?.setFontSize(s)}
        onTextAlignChange={(a) => game?.setTextAlign(a)}
        onStrokeColorChange={(c) => game?.setStrokeColour(c)}
        onStrokeWidthChange={(w) => game?.setStrokeWidth(w)}
        onStrokeStyleChange={(s) => game?.setStrokeStyle(s)}
        onBgFillChange={(c) => game?.setBgFill(c)}
        onStrokeEdgeChange={(e) => game?.setStrokeEdge(e)}
        onSloppinessChange={(s) => game?.setSloppiness(s)}
      />
      <Toolbar selectedTool={selectedTool} setSelectedTool={setSelectedTool} />
      <ZoomControls
        scale={scale}
        onZoomIn={() => game?.setScale(scale + ZOOM_STEP)}
        onZoomOut={() => game?.setScale(scale - ZOOM_STEP)}
        onReset={() => game?.setScale(1)}
      />
      {roomId === null && (
        <div className="fixed top-4 right-4 flex gap-2 select-none">
          <button
            className="flex items-center gap-2 rounded-lg bg-indigo-500 px-3 py-2 text-sm text-white hover:bg-indigo-400"
            onClick={openShare}
          >
            <Share2 className="h-4 w-4" />
            Share
          </button>
          <button className="rounded-lg bg-neutral-800 px-3 py-2 text-sm text-white hover:bg-neutral-700"
          onClick={() => {
            if(window.confirm("Clear the whole canvas?"))
            game?.clearAllShapes();
          }}>
            Clear Canvas
          </button>
        </div>
      )}
      {/* faded link back to the home page, like tldraw's "Made with tldraw" corner (standalone and rooms).
          Below md the bottom belongs to the toolbar, so it becomes an icon top-left, next to the rooms
          button when there is one */}
      <Link
        href="/"
        title="Go to the thinkdraw home page"
        aria-label="thinkdraw home page"
        className={`fixed flex h-9 items-center gap-2 rounded-lg bg-neutral-800/50 px-2.5 max-md:top-4 md:bottom-4 md:right-4 md:h-10 md:px-3.5 ${
          roomId === null ? "max-md:left-4" : "max-md:left-16"
        } text-sm font-medium text-neutral-300 opacity-70 transition hover:bg-neutral-800 hover:text-white hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-indigo-500 select-none`}
      >
        <Pencil className="h-4 w-4" />
        <span className="max-md:hidden">thinkdraw</span>
      </Link>
      {roomId !== null && (
        <button
          title={liveShareId ? "Live session: share link" : "Share"}
          onClick={openShare}
          className={`fixed top-4 right-4 rounded-lg p-2 text-white select-none ${
            liveShareId ? "bg-emerald-600 hover:bg-emerald-500" : "bg-neutral-800 hover:bg-neutral-700"
          }`}
        >
          <Share2 className="h-5 w-5" />
        </button>
      )}

      {dialog === "signin" && <SignInPrompt onClose={() => setDialog(null)} onSignedIn={() => setDialog("start")} />}
      {dialog === "start" && (
        <StartSessionDialog
          mode={roomId === null ? "standalone" : "room"}
          onStart={roomId === null ? handleStandaloneStart : handleRoomStart}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "link" && liveShareId && roomId && (
        <ShareLinkDialog
          link={buildShareLink(liveShareId)}
          isOwner={!!roomInfo?.isOwner}
          onStop={handleStop}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
};

export default Canvas;