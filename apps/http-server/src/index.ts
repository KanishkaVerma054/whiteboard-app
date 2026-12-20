import express, { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "@repo/backend-common/config";
import { middleware } from "./middleware.ts";
import {
  CreateRoomSchema,
  CreateUserSchema,
  SigninSchema,
  ImportShapeSchema,
} from "@repo/common/types";
import { prismaClient } from "@repo/db/client";
import { CHANNELS, connectRedis, redis } from "@repo/redis/client";
import bcrypt from "bcrypt";
import cors from "cors";
import crypto from "node:crypto";

const allowedOrigin = process.env.ALLOWED_ORIGIN || "http://localhost:3000"

const PORT = Number(process.env.PORT) || 3001;

const app = express();
app.use(express.json());
app.use(cors({
  origin: allowedOrigin,
  methods: ["GET", "POST", "PUT", "DELETE"],
  allowedHeaders: ["Content-Type", "Authorization"]
}));

app.get("/health", (_req, res) => {
  res.json({ ok: true, port: PORT });
});

app.post("/signup", async (req: Request, res: Response) => {
  // checking if data entered by user is correct or not
  const parsedData = CreateUserSchema.safeParse(req.body);
  if (!parsedData.success) {
    res.json({
      message: "Incorrect inputs",
    });
    return;
  }
  // db call
  try {
    // hashing the password
    const hashedPassword = await bcrypt.hash(parsedData.data.password, 5);

    const user = await prismaClient.user.create({
      data: {
        email: parsedData.data?.username,
        password: hashedPassword,
        name: parsedData.data.name,
      },
    });

    res.json({
      userId: user.id,
    });
  } catch (e) {
    res.status(411).json({
      message: "User already exist with this username",
    });
  }
});

app.post("/signin", async (req: Request, res: Response) => {
  const parsedData = SigninSchema.safeParse(req.body);
  if (!parsedData.success) {
    res.json({
      message: "Incorrect Input",
    });
    return;
  }
  const user = await prismaClient.user.findFirst({
    where: {
      email: parsedData.data.username,
    },
  });

  if (!user) {
    res.status(403).json({
      message: "User not found",
    });
    return;
  }

  // Comparing the hashed passwords
  const comparePassword = await bcrypt.compare(
    parsedData.data.password,
    user?.password
  );

  if (!comparePassword) {
    res.status(403).json({
      message: "Incorrect password",
    });
    return;
  }
  const token = jwt.sign(
    {
      userId: user?.id,
    },
    JWT_SECRET
  );

  res.json({
    token,
  });
});

app.post("/room", middleware, async (req: Request, res: Response) => {
  const parsedData = CreateRoomSchema.safeParse(req.body);

  if (!parsedData.success) {
    res.json({
      message: "Incorrect Inputs",
    });
    return;
  }

  const userId = req.userId;

  if (!userId) {
    res.status(400).json({
      message: "User ID is missing",
    });
    return;
  }
  // db call
  try {
    const room = await prismaClient.room.create({
      data: {
        slug: parsedData.data.name,
        adminId: userId,
      },
    });

    res.json({
      roomId: room.id,
    });
  } catch (e) {
    res.status(411).json({
      message: "Room already exist with this name",
    });
  }
});

// the logged-in user's name and email (for the account menu in the sidebar); never the password
app.get("/me", middleware, async (req: Request, res: Response) => {
  const userId = req.userId;
  if (!userId) {
    res.status(400).json({ message: "User ID is missing" });
    return;
  }
  try {
    const user = await prismaClient.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true },
    });
    if (!user) {
      // token is valid but its user was deleted — treat it like a bad token
      res.status(403).json({ message: "unauthorized" });
      return;
    }
    res.json({ user });
  } catch (e) {
    res.status(500).json({ message: "Error fetching user" });
  }
});

// rooms created by the logged-in user, newest first (for the dashboard sidebar)
app.get("/rooms", middleware, async (req: Request, res: Response) => {
  const userId = req.userId;
  if (!userId) {
    res.status(400).json({
      message: "User ID is missing",
    });
    return;
  }
  try {
    const rooms = await prismaClient.room.findMany({
      where: { adminId: userId },
      orderBy: { createdAt: "desc" },
      select: { id: true, slug: true, createdAt: true, shareId: true },
    });
    res.json({ rooms });
  } catch (e) {
    res.status(500).json({ message: "Error fetching rooms" });
  }
});

app.get("/room/:roomId/info", middleware, async(req: Request, res: Response) => {
  const userId = req.userId;
  const roomId = Number(req.params.roomId);

  if (!userId) {
    res.status(400).json({
      message: "User ID is missing"
    });
    return;
  }

  if(!Number.isInteger(roomId)) {
    res.status(400).json({
      message: "Invalid room id"
    })
    return;
  }

  try {
    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      select: { id: true, slug: true, adminId: true, shareId: true},
    })
    if(!room) {
      res.status(404).json({
        message: "Room not found",
      })
      return;
    }

    const isOwner = room.adminId === userId;
    if(isOwner) {
      res.json({
        roomId: room.id,
        slug: room.slug,
        isOwner: true,
        shareId: room.shareId,
      })
    } else {
      // never send shareId or slug to non-owners
      res.json({
        roomId:  room.id,
        isOwner: false,
      })
    }
  } catch (e) {
    res.status(500).json({
      message: "Error fetching room info"
    })
  }
})

// only the room's admin may delete it; its chats (shapes) go first because
// Chat.roomId is a foreign key without onDelete: Cascade
app.delete("/room/:roomId", middleware, async (req: Request, res: Response) => {
  const userId = req.userId;
  const roomId = Number(req.params.roomId);
  if (!userId) {
    res.status(400).json({
      message: "User ID is missing",
    });
    return;
  }
  if (!Number.isInteger(roomId)) {
    res.status(400).json({
      message: "Invalid room id",
    });
    return;
  }
  try {
    const room = await prismaClient.room.findUnique({ where: { id: roomId } });
    if (!room) {
      res.status(404).json({
        message: "Room not found",
      });
      return;
    }
    if (room.adminId !== userId) {
      res.status(403).json({
        message: "Only the room's creator can delete it",
      });
      return;
    }
    await prismaClient.$transaction([
      prismaClient.chat.deleteMany({ where: { roomId } }),
      prismaClient.room.delete({ where: { id: roomId } }),
    ]);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ message: "Error deleting room" });
  }
});



// app.get("/chats/:roomId", async (req: Request, res: Response) => {
//   //db call
//   try {
//     const roomId = Number(req.params.roomId);
//     const messages = await prismaClient.chat.findMany({
//       where: {
//         roomId: roomId,
//       },
//       orderBy: {
//         id: "desc",
//       },
//       take: 1000,
//     });

//     res.json({
//       messages,
//     });
//   } catch (e) {
//     res.status(411).json({
//       message: [],
//     });
//   }
// });

// app.get("/room/:slug", async (req: Request, res: Response) => {
//   const slug = req.params.slug;

//   //db call
//   try {
//     const room = await prismaClient.room.findFirst({
//       where: {
//         slug,
//       },
//     });

//     res.json({
//       room,
//     });
//   } catch (e) {
//     res.status(411).json({
//       message: "Error Getting Slug",
//     });
//   }
// });

// same format the client accepts: <20 hex>,<22 base64url>
const SHARE_ID_RE = /^[0-9a-f]{20},[A-Za-z0-9_-]{22}$/;

// Share link → room id. Links are /canvas#room=<shareId> with no room number, so a guest's
// client asks which room the link belongs to. POST body, not the URL, so the shareId never
// lands in server logs. The room id isn't secret: join_room still checks the shareId.
app.post("/share/resolve", middleware, async (req: Request, res: Response) => {
  const shareId = req.body?.shareId;
  if (typeof shareId !== "string" || !SHARE_ID_RE.test(shareId)) {
    res.status(400).json({ message: "Invalid share link" });
    return;
  }

  try {
    // shareId is @unique, so this uses its index
    const room = await prismaClient.room.findUnique({
      where: { shareId },
      select: { id: true },
    });
    if (!room) {
      // never existed, or the owner pressed Stop
      res.status(404).json({ message: "This link is invalid or the session has ended" });
      return;
    }
    res.json({ roomId: room.id });
  } catch (e) {
    res.status(500).json({ message: "Error opening share link" });
  }
});

app.post("/room/:roomId/share", middleware, async(req: Request, res: Response) => {
  try {
    const room = await getOwnedRoom(req, res);
    if(!room) return;

    if(room.shareId) {
      res.json({ shareId: room.shareId })
      return;
    }

    // hex characters for share
    const shareId = `${crypto.randomBytes(10).toString("hex")},${crypto.randomBytes(16).toString("base64url")}`;
    await prismaClient.room.update({
      where: { id: room.id },
      data: { shareId }
    })
    res.json({ shareId })
  } catch (e) {
    res.status(500).json({
      message: "Error starting session"
    })
  }
})

app.delete("/room/:roomId/share", middleware, async (req: Request, res: Response) => {
  
  // For Stopping the session: delete the current link for everyone and kick out connected guests
  try {
    const room = await getOwnedRoom(req, res);
    if(!room) return;

    // 1. guest who reconnects after that will not joined the room
    await prismaClient.room.update({
      where: { id: room.id },
      data: { shareId: null }
    })

    // 2. tell every  ws-server instance to kick the guests already connected
    await redis.publish(
      CHANNELS.control,
      JSON.stringify({ type: "share_revoked", roomId: String(room.id) })
    )
    res.json({
      ok: true
    })
  } catch (e) {
    res.status(500).json({
      message: "Error stopping session"
    })
  }
})

app.post("/room/:roomId/shapes", middleware, async (req: Request, res: Response) => {
  const parsed = ImportShapeSchema.safeParse(req.body);
  if(!parsed.success) {
    res.status(400).json({
      message: "Invalid shapes"
    });
    return;
  }

  try {
    const room = await getOwnedRoom(req, res);
    if(!room) return;

    const result = await prismaClient.chat.createMany({
      data: parsed.data.shapes.map((s) => ({
        roomId: room.id,
        userId: req.userId!,
        shapeId: s.shapeId,
        message: s.message,
      }))
    })
    res.json({ count: result.count});
  } catch (e) {
    res.status(500).json({
      message: "Error importing shapes"
    })
  }
})

// returns the room if req.userId owns it, otherwise sends the error response and returns null
async function getOwnedRoom(req: express.Request, res: express.Response) {
  const roomId = Number(req.params.roomId);
  if(!Number.isInteger(roomId)) {
    res.status(400).json({
      message: "Invalid room id"
    })
    return null;
  }

  const room = await prismaClient.room.findUnique({
    where: {
      id: roomId
    }
  })
  if(!room) {
    res.status(404).json({
      message: "Room not found"
    })
    return null;
  }

  if(room?.adminId !== req.userId) {
    res.status(403).json({
      message: "Only the room's creator can do this"
    })
    return null;
  }
  return room;
}

async function main() {
  await connectRedis();
  const server = app.listen(PORT, (err) => {
    if (err) {
      console.error("http-server failed to start:", err);
      process.exit(1);
    }
    console.log(`http-server listening on :${PORT}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down...`);

    setTimeout(() => process.exit(1), 10_000).unref();

    server.close(async () => {
      await prismaClient.$disconnect();
      await redis.close();
      console.log("shutdown complete");
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
    console.error("ws-server failed to start:", err);
    process.exit(1);
});
