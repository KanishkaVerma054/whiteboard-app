import express from "express"
import jwt from "jsonwebtoken"
import { JWT_SECRET } from "@repo/backend-common/config";
import { middleware } from "./middleware.ts";
import {CreateRoomSchema, CreateUserSchema, SigninSchema} from "@repo/common/types"
import { prismaClient } from "@repo/db/client"
import bcrypt from "bcrypt"
import cors from "cors"

const PORT = Number(process.env.PORT ?? 3001);

const app = express();
app.use(express.json());
app.use(cors());

app.get("/health", (_req, res) => {
    res.json({ ok: true, port: PORT });
  });

app.post("/signup", async (req, res) => {

    // checking if data entered by user is correct or not
    const parsedData = CreateUserSchema.safeParse(req.body)
    if(!parsedData.success) {
        res.json({
            message: "Incorrect inputs"
        })
        return;
    }
    // db call
    try {
            // hashing the password
        const hashedPassword = await bcrypt.hash(parsedData.data.password, 5)

        const user = await prismaClient.user.create({
            data: {
                email: parsedData.data?.username,
                password: hashedPassword,
                name: parsedData.data.name
            }
        })
    
        res.json({
            userId: user.id
        })
    } catch (e) {
        res.status(411).json({
            message: "User already exist with this username"
        })
    }
    
})

app.post("/signin", async (req, res) => {

    const parsedData = SigninSchema.safeParse(req.body);
    if(!parsedData.success) {
        res.json({
            message: "Incorrect Input"
        })
        return;
    }
        const user = await prismaClient.user.findFirst({
            where: {
                email: parsedData.data.username,
            }
        })

        if (!user) {
            res.status(403).json({
                message: "User not found"
            })
            return;
        }

        // Comparing the hashed passwords
        const comparePassword = await bcrypt.compare(parsedData.data.password, user?.password)

        if (!comparePassword) {
            res.status(403).json({
                message: "Incorrect password",
            });
            return;
        }
    const token = jwt.sign({
        userId: user?.id
    }, JWT_SECRET)

    res.json({
        token
    })
})

app.post("/room", middleware, async (req, res) => {

    const parsedData = CreateRoomSchema.safeParse(req.body);

    if(!parsedData.success) {
        res.json({
            message: "Incorrect Inputs"
        })
        return;
    }

    const userId = req.userId;

    if (!userId) {
        res.status(400).json({
            message: "User ID is missing"
        });
        return;
    }    
    // db call
    try {
        const room = await prismaClient.room.create({
            data: {
                slug: parsedData.data.name,
                adminId: userId
            }
        })
    
        res.json({
            roomId: room.id
        })
    } catch (e) {
        res.status(411).json({
            message: "Room already exist with this name"
        })
    }
})

// rooms created by the logged-in user, newest first (for the dashboard sidebar)
app.get("/rooms", middleware, async (req, res) => {
    const userId = req.userId;
    if (!userId) {
        res.status(400).json({
            message: "User ID is missing" 
        });
        return;
    }
    try {
        const rooms = await prismaClient.room.findMany({
            where: { adminId: userId },
            orderBy: { createdAt: "desc" },
            select: { id: true, slug: true, createdAt: true }
        });
        res.json({ rooms });
    } catch (e) {
        res.status(500).json({ message: "Error fetching rooms" });
    }
})

// only the room's admin may delete it; its chats (shapes) go first because
// Chat.roomId is a foreign key without onDelete: Cascade
app.delete("/room/:roomId", middleware, async (req, res) => {
    const userId = req.userId;
    const roomId = Number(req.params.roomId);
    if (!userId) {
        res.status(400).json({ 
            message: "User ID is missing" 
        });
        return;
    }
    if (!Number.isInteger(roomId)) {
        res.status(400).json({ 
            message: "Invalid room id" 
        });
        return;
    }
    try {
        const room = await prismaClient.room.findUnique({ where: { id: roomId } });
        if (!room) {
            res.status(404).json({ 
                message: "Room not found" 
            });
            return;
        }
        if (room.adminId !== userId) {
            res.status(403).json({ 
                message: "Only the room's creator can delete it" 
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
})

app.get("/chats/:roomId", async(req, res) => {
    //db call
    try {
        const roomId = Number(req.params.roomId);
        const messages = await prismaClient.chat.findMany({
            where: {
                roomId: roomId
            },
            orderBy: {
                id: "desc"
            },
            take: 1000
        })

        res.json({
            messages
        })
    } catch (e) {
        res.status(411).json({
            message: []
        })
    }
})

app.get("/room/:slug", async(req, res) => {
    const slug = req.params.slug;

    //db call
    try {
        const room = await prismaClient.room.findFirst({
            where: {
                slug
            }
        });

        res.json({
            room
        })
    } catch (e) {
        res.status(411).json({
            message: "Error Getting Slug"
        });
    };
});

const server = app.listen(PORT, () => {
    console.log(`http-server listening on :${PORT}`);
});

let shuttingDown = false;
const shutdown = (signal: string) => {
    if(shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received, shutting down...`);

    setTimeout(() => process.exit(1), 10_000).unref();

    server.close(async () => {
        await prismaClient.$disconnect();
        console.log("shutdown complete");
        process.exit(0);
    })
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));