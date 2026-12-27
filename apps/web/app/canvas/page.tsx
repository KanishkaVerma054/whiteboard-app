import type { Viewport } from "next";
import CanvasEntry from "@/components/CanvasEntry";

// The canvas handles pinch-zoom itself (Game.ts), and the text editor's font can be under 16px, which
// makes iOS zoom the whole page on focus. Only the canvas pages lock page zoom; the rest stay zoomable.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

// /canvas = the standalone canvas, or a shared room when the URL has #room=<shareId>
export default function StandaloneCanvasPage() {
    return <CanvasEntry />
}
