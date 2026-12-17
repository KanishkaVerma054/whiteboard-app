import { RawData, WebSocket, WebSocketServer } from "ws";
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "@repo/backend-common/config";
import { prismaClient } from "@repo/db/client";
import { RoomBroadcaster } from "./RoomBroadcaster.ts";

const PORT = Number(process.env.PORT) || 4000;

const broadcaster = new RoomBroadcaster(broadcastLocal, handleControl);

type Role = "owner" | "guest";
interface User {
  ws: WebSocket;
  rooms: Map<string, Role>; // roomId (as a string) → how this socket got in
  userId: string;
  isAlive: boolean;
  chain: Promise<void>;
  name: string | null; // display name for the cursor label, looked up once on the first join_room
  clientId: string | null; // the browser tab's id, sent in join_room; keys this socket's cursor
}

const users: User[] = [];

const checkUser = (token: string): string | null => {
  try {
    const decoded = jwt.verify(token, JWT_SECRET);

    // better way to get away from the type error instead of defining it as a jwtPayload in decode

    if (typeof decoded == "string") {
      return null;
    }

    if (!decoded || !decoded.userId) {
      return null;
    }
    return decoded.userId;
  } catch (e) {
    return null;
  }
};

function broadcastLocal(roomId: string, payload: object) {
  const data = JSON.stringify(payload);
  users.forEach((user) => {
    if (user.rooms.has(roomId) && user.ws.readyState === WebSocket.OPEN) {
      user.ws.send(data);
    }
  });
}

// Stop session (published by the http-server): remove every guest of the room connected to THIS
// instance; each ws-server instance gets the message from Redis. A function declaration, so it is
// hoisted above the `new RoomBroadcaster(...)` line that needs it.
function handleControl(msg: { type: string; roomId: string }) {
  if (msg.type !== "share_revoked") return;
  for (const user of users) {
    if (user.rooms.get(msg.roomId) !== "guest") continue; // owners stay in
    user.rooms.delete(msg.roomId); // the membership check on writes now blocks them
    // a removed guest's cursor leaves the room right away. Every instance runs this for its own
    // sockets, so the guest's own instance publishes it once.
    if (user.clientId) {
      void broadcaster.publish(msg.roomId, {
        type: "cursor_leave",
        roomId: msg.roomId,
        clientId: user.clientId,
      });
    }
    if (user.ws.readyState === WebSocket.OPEN) {
      user.ws.send(JSON.stringify({ type: "access_revoked", roomId: msg.roomId }));
    }
  }
}

async function main() {
  await broadcaster.start();

  const wss = new WebSocketServer({ port: PORT });

  const HEARTBEAT_MS = 30_000;

  const heartbeat = setInterval(() => {
    for (const user of [...users]) {
      if(!user.isAlive) {
        console.log("terminated dead socket")
        user.ws.terminate();
        continue;
      }
      user.isAlive = false;
      user.ws.ping();
    }
  }, HEARTBEAT_MS);

  wss.on("listening", () => {
    console.log(`ws-server listening on :${PORT}`)
  });

  wss.on("error", (err) => {
    console.error("ws-server failed to start:", err);
    process.exit(1);
  });

  wss.on("close", () => clearInterval(heartbeat));

  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if(shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down...`);

    setTimeout(() => process.exit(1), 10_000).unref();

    clearInterval(heartbeat);
    wss.close();

    const closing = [...users];

    closing.forEach((u) => u.ws.close(1001, "Server restarting"));

    await Promise.allSettled(closing.map((u) => u.chain));

    await broadcaster.close();
    await prismaClient.$disconnect();
    console.log("shutdown complete");
    process.exit(0);
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  wss.on("connection", function connection(ws, request) {
    const url = request.url;
    if (!url) {
      return;
    }
    const queryParams = new URLSearchParams(url.split("?")[1]);
    const token = queryParams.get("token");

    if (!token) {
      ws.close(1008, "User not authenticated");
      return;
    }

    const userId = checkUser(token);

    if (userId == null) {
      ws.close(1008, "User not authenticated");
      return null;
    }

    const currentUser: User = {
      userId,
      rooms: new Map(),
      ws,
      isAlive: true,
      chain: Promise.resolve(),
      name: null,
      clientId: null,
    }
    users.push(currentUser);

    // Heartbeat: To know which servers are dead or alive
    ws.on("pong", () => {
      currentUser.isAlive = true
    })

    // Handle this connection's messages one at a time, in the order they arrived.
    // Without this, an async handler for "move A" can finish before "create A",
    // and updateMany matches 0 rows.
    ws.on("message", (data) => {
      currentUser.chain = currentUser.chain
        .then(() => handleMessage(data))
        .catch((err) => console.error("Message handler failed:", err));
    });

    const handleMessage = async (data: RawData) => {
      let parsedData;
      if (typeof data !== "string") {
        parsedData = JSON.parse(data.toString());
      } else {
        parsedData = JSON.parse(data);
      }

      // Only members may write: one in-memory lookup per message, no DB query.
      // Returns false (and tells the client) when this socket isn't in the room.
      const isMember = (roomId: string) => {
        if (currentUser.rooms.has(roomId)) return true;
        ws.send(JSON.stringify({ type: "access_denied", roomId }));
        return false;
      };

      if (parsedData.type === "join_room") {
        const user = users.find((x) => x.ws === ws);
        if (!user) return;

        const roomId = String(parsedData.roomId);
        // Number("abc") is NaN, and Prisma throws on id: NaN
        if (!Number.isInteger(Number(roomId))) {
          ws.send(JSON.stringify({ type: "access_denied", roomId }));
          return;
        }

        try {
          // owner = the room's creator; guest = holds the room's current share id.
          // A missing room, or no/old share id, is refused.
          const room = await prismaClient.room.findUnique({
            where: { id: Number(roomId) },
            select: { adminId: true, shareId: true },
          });

          let role: Role | null = null;
          if (room && room.adminId === userId) {
            role = "owner";
          } else if (
            room &&
            room.shareId !== null && // otherwise shareId: null would match an unshared room
            room.shareId === parsedData.shareId
          ) {
            role = "guest";
          }

          if (!role) {
            ws.send(JSON.stringify({ type: "access_denied", roomId }));
            return;
          }
          user.rooms.set(roomId, role);

          // the tab's id: the key for this socket's cursor on everyone's screen
          if (typeof parsedData.clientId === "string") {
            user.clientId = parsedData.clientId.slice(0, 64);
          }
          // display name for the cursor label: one DB query per socket, not per message
          if (user.name === null) {
            const dbUser = await prismaClient.user.findUnique({
              where: { id: userId },
              select: { name: true },
            });
            user.name = dbUser?.name ?? "Anonymous";
          }

          const chats = await prismaClient.chat.findMany({
            where: { roomId: Number(roomId) },
            orderBy: { id: "asc" },
          });

          // Reply to this socket only, not the broadcast
          ws.send(
            JSON.stringify({
              type: "existing_shapes",
              roomId,
              messages: chats.map((c) => ({
                message: c.message,
                shapeId: c.shapeId,
              })),
            })
          );
        } catch (e) {
          ws.send(
            JSON.stringify({ type: "error", message: "Failed to load shapes" })
          );
        }
      }

      if (parsedData.type === "leave_room") {
        const user = users.find((x) => x.ws === ws);
        if (!user) {
          return;
        }
        const leftRoom = String(parsedData.roomId);
        // take this tab's cursor off everyone else's screen in that room
        if (user.clientId && user.rooms.has(leftRoom)) {
          await broadcaster.publish(leftRoom, {
            type: "cursor_leave",
            roomId: leftRoom,
            clientId: user.clientId,
          });
        }
        user.rooms.delete(leftRoom);
      }

      if (parsedData.type === "chat") {
        //TODO: check if the message isn't too long; also check if the message doesnot have something abnoxious written in it

        const roomId = String(parsedData.roomId);
        if (!isMember(roomId)) return;
        const message = parsedData.message;
        const shapeId = parsedData.shapeId;

        //TODO: Push over to queue; lecture: chess video

        try {
          await prismaClient.chat.create({
            data: {
              roomId: Number(roomId),
              message,
              userId,
              shapeId,
            },
          });
          await broadcaster.publish(roomId, {
            type: "chat",
            message: message,
            roomId,
          });
        } catch (error) {
          ws.send(
            JSON.stringify({
              type: "error",
              message: "Failed to send message. Please try again.",
            })
          );
        }

      }

      // Persists an edited (moved/resized) shape by overwriting the Chat row that owns its shapeId,
      // instead of inserting a new row — keeps the shape's history as one row, not a duplicate.
      if (parsedData.type === "shape_update") {
        const roomId = String(parsedData.roomId);
        if (!isMember(roomId)) return;
        const message = parsedData.message;
        const shapeId = parsedData.shapeId;

        if (!shapeId) return;

        try {
          const updated = await prismaClient.chat.updateMany({
            where: { roomId: Number(roomId), shapeId },
            data: { message },
          });

          if (updated.count === 0) return; // unknown shapeId — nothing to update
          await broadcaster.publish(roomId, {
            type: "shape_update",
            message,
            shapeId,
            roomId,
          });
        } catch (error) {
          ws.send(
            JSON.stringify({
              type: "error",
              message: "Failed to update shape. Please try again.",
            })
          );
        }
      }

      if(parsedData.type === "shape_preview") {
        const roomId = String(parsedData.roomId);
        if(!isMember(roomId)) return;
        if(!parsedData.shapeId || typeof parsedData.message !== "string") return;

        await broadcaster.publish(roomId, {
          type: "shape_preview",
          shapeId: parsedData.shapeId,
          message: parsedData.message,
          roomId,
          clientId: parsedData.clientId,
        })
      }

      // Live cursor: forwarded to the room, never saved. Who it belongs to (clientId, userId, name)
      // comes from the server's own record of this socket, never from the message, so nobody can
      // show up as someone else.
      if (parsedData.type === "cursor_move") {
        const roomId = String(parsedData.roomId);
        if (!isMember(roomId)) return;
        const { x, y } = parsedData;
        // rejects strings, NaN and Infinity, which would break drawing on every receiver
        if (!Number.isFinite(x) || !Number.isFinite(y) || !currentUser.clientId) return;

        await broadcaster.publish(roomId, {
          type: "cursor_move",
          roomId,
          clientId: currentUser.clientId,
          userId: currentUser.userId,
          name: currentUser.name ?? "Anonymous",
          x,
          y,
        });
      }

      // the pointer left the canvas (out of the window, or onto the toolbar/panel)
      if (parsedData.type === "cursor_leave") {
        const roomId = String(parsedData.roomId);
        if (!isMember(roomId) || !currentUser.clientId) return;
        await broadcaster.publish(roomId, {
          type: "cursor_leave",
          roomId,
          clientId: currentUser.clientId,
        });
      }

      if (parsedData.type === "shape_delete") {
        const roomId = String(parsedData.roomId);
        if (!isMember(roomId)) return;
        const shapeId = parsedData.shapeId;

        if (!shapeId) return;

        try {
          await prismaClient.chat.deleteMany({
            where: { roomId: Number(roomId), shapeId },
          });
          await broadcaster.publish(roomId, {
            type: "shape_delete",
            shapeId,
            roomId,
          });
        } catch (error) {
          ws.send(
            JSON.stringify({
              type: "error",
              message: "Failed to delete shape. Please try again.",
            })
          );
        }
      }
    };

    ws.on("close", () => {
      // tab closed, network dropped (the heartbeat's terminate() also fires "close"), or the server
      // is shutting down: take this socket's cursor off everyone's screen. `void` because this
      // handler isn't async; publish() catches its own errors and falls back to local delivery.
      if (currentUser.clientId) {
        for (const roomId of currentUser.rooms.keys()) {
          void broadcaster.publish(roomId, {
            type: "cursor_leave",
            roomId,
            clientId: currentUser.clientId,
          });
        }
      }
      const index = users.findIndex((u) => u.ws === ws);
      if (index !== -1) {
        users.splice(index, 1);
      }
    });
  });
}

main().catch((err) => {
  console.error("ws-server failed to start:", err);
  process.exit(1);
});
