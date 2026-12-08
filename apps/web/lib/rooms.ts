import axios from "axios";
import { HTTP_BACKEND } from "@/config";

// createdAt arrives as an ISO string over JSON, not a Date
export type RoomItem = { id: number; slug: string; createdAt: string };

// the http-server middleware passes the raw header to jwt.verify — no "Bearer " prefix
const auth = (token: string) => ({ headers: { Authorization: token } });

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
