import axios from "axios";
import { HTTP_BACKEND } from "@/config";

// createdAt arrives as an ISO string over JSON, not a Date
export type RoomItem = { id: number; slug: string; createdAt: string; shareId: string | null };

// matches GET /room/:roomId/info: slug and shareId are only sent to the owner
export type RoomInfo = { roomId: number; isOwner: boolean; slug?: string; shareId?: string | null };

// the http-server middleware passes the raw header to jwt.verify — no "Bearer " prefix
const auth = (token: string) => ({ headers: { Authorization: token } });

export type Me = { id: string; name: string; email: string };

export async function getMe(token: string): Promise<Me> {
    const res = await axios.get<{ user: Me }>(`${HTTP_BACKEND}/me`, auth(token));
    return res.data.user;
}

export function errorMessage(e: unknown, fallback: string): string {
    if (axios.isAxiosError(e)) return e.response?.data?.message ?? fallback;
    if (e instanceof Error) return e.message;
    return fallback;
}

export async function listRooms(token: string): Promise<RoomItem[]> {
    const res = await axios.get<{ rooms: RoomItem[] }>(`${HTTP_BACKEND}/rooms`, auth(token));
    return res.data.rooms ?? [];
}

export async function createRoom(token: string, name: string): Promise<number> {
    const res = await axios.post(`${HTTP_BACKEND}/room`, { name }, auth(token));
    // POST /room answers 200 with { message } and no roomId when the name fails validation
    if (!res.data.roomId) throw new Error(res.data.message ?? "Could not create room");
    return res.data.roomId;
}

export async function deleteRoom(token: string, id: number): Promise<void> {
    await axios.delete(`${HTTP_BACKEND}/room/${id}`, auth(token));
}

export async function getRoomInfo(token: string, roomId: string): Promise<RoomInfo> {
    const res = await axios.get<RoomInfo>(`${HTTP_BACKEND}/room/${roomId}/info`, auth(token));
    return res.data;
}

// share link (/canvas#room=<shareId>) → the room it belongs to; 404 when the session has ended
export async function resolveShare(token: string, shareId: string): Promise<number> {
    const res = await axios.post<{ roomId: number }>(`${HTTP_BACKEND}/share/resolve`, { shareId }, auth(token));
    return res.data.roomId;
}

// Start session: returns the new share id, or the current one if a session is already running
export async function startSharing(token: string, roomId: string | number): Promise<string> {
    // post(url, body, config): the empty body comes first so the auth headers land in config
    const res = await axios.post(`${HTTP_BACKEND}/room/${roomId}/share`, {}, auth(token));
    return res.data.shareId;
}

// Stop session: the current link dies for everyone and connected guests are kicked
export async function stopSharing(token: string, roomId: string | number): Promise<void> {
    await axios.delete(`${HTTP_BACKEND}/room/${roomId}/share`, auth(token));
}

// moves a standalone drawing into a room the caller owns, all shapes in one transaction
export async function importShapes(
    token: string,
    roomId: number,
    shapes: { shapeId: string; message: string }[]
): Promise<void> {
    await axios.post(`${HTTP_BACKEND}/room/${roomId}/shapes`, { shapes }, auth(token));
}
