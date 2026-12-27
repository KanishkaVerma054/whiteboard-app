import type { Viewport } from "next";
import RoomCanvas from "@/components/RoomCanvas"

// The canvas handles pinch-zoom itself (Game.ts), and the text editor's font can be under 16px, which
// makes iOS zoom the whole page on focus. Only the canvas pages lock page zoom; the rest stay zoomable.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

const CanvasPage = async ({ params }: {
    params: {
        roomId: string
    }
}) => {
    const roomId = (await params).roomId
    
    return <RoomCanvas roomId={roomId}/>
}

export default CanvasPage;