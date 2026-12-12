// Share links look like /canvas/7#room=<20 hex>,<22 base64url> (the format Excalidraw uses).
// The share id sits after the "#", which browsers never send to a server, so it stays out of logs.
// Cut-down version of CollabyDraw's utils/roomParams.ts.

const RE_ROOM_HASH = /^#room=([0-9a-f]{20},[A-Za-z0-9_-]{22})$/;

// "#room=<shareId>" → shareId; anything malformed → null (never sent to the server)
export function getShareIdFromHash(hash: string): string | null {
    const match = hash.match(RE_ROOM_HASH);
    return match ? match[1] : null;
}

export function buildShareLink(roomId: string | number, shareId: string): string {
    return `${window.location.origin}/canvas/${roomId}#room=${shareId}`;
}

// change the address bar without navigating (CollabyDraw's setRoomParamsInHash with replace = true)
export function setShareHash(shareId: string | null) {
    const url = shareId ? `${window.location.pathname}#room=${shareId}` : window.location.pathname;
    window.history.replaceState(null, "", url);
}

// navigator.clipboard only exists on https / localhost; returns false when it had to fall back
export async function copyToClipboard(text: string): Promise<boolean> {
    try {
        if (!navigator.clipboard) throw new Error("no clipboard");
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        window.prompt("Copy this link", text);
        return false;
    }
}
