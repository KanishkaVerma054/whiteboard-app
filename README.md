# 🎨 thinkdraw | A whiteboard for thinking out loud

---

**thinkdraw** is a real-time collaborative whiteboard inspired by Excalidraw. Sketch on your own in a local canvas, or create a room, share the link, and draw together live — with hand-drawn shapes, live cursors, and instant sync over WebSockets.

🌐 **Live:** https://draw.devadept.tech

---

### ✅ Core Features

- **Shapes & Tools**: Rectangle, ellipse, diamond, line, arrow, pencil, and editable text
- **Hand-drawn Look**: Rough.js "sloppiness" levels — architect, artist, cartoonist
- **Styling**: Stroke colour, width and style (solid / dashed / dotted), background fill, rounded edges
- **Text**: Hand-drawn, simple, and code fonts, sizes S–XL, alignment
- **Selection**: Select, move, and resize shapes
- **Eraser**: Remove shapes with a fading eraser trail
- **Infinite Canvas**: Pan and zoom, with the viewport remembered per room

---

### 🔗 Collaboration

- **Rooms**: Create rooms and manage them from your dashboard
- **Share Links**: Invite guests with a share link, and revoke access at any time
- **Real-time Sync**: Shape create / update / delete broadcast live over WebSockets
- **Live Previews**: Others see a shape while it's still being drawn
- **Live Cursors**: See where everyone in the room is pointing
- **Horizontally Scalable**: ws-server instances share room events through Redis pub/sub

---

### 🧭 Modes

- **Standalone Mode**: Draw locally without a room — saved in your browser
- **Room Mode**: Collaborative sessions, persisted in Postgres
- **Import**: Move your local drawing into a new room

---

### ⚙️ Tech Stack

- **Monorepo**: Turborepo + pnpm
- **Frontend**: Next.js, React, TypeScript, Tailwind CSS
- **Canvas**: HTML Canvas API + custom engine (`Game` class) + Rough.js
- **Backend**: Express (HTTP API, JWT auth) and `ws` (WebSocket server)
- **Data**: PostgreSQL with Prisma, Redis pub/sub

---

### 🗂️ Project Structure

```
apps/
  web/            Next.js frontend (canvas engine in app/draw/)
  http-server/    REST API — auth, rooms, sharing        :3001
  ws-server/      Real-time drawing sync                  :4000
packages/
  db/             Prisma schema, migrations and client
  redis/          Shared Redis client and channels
  common/         Shared zod schemas
  backend-common/ Shared backend config (JWT secret)
  ui/             Shared React components
docker/           Dockerfiles for web, http-server and ws-server
infra/            Kubernetes manifests
```

---

### 🚀 Getting Started

**With Docker Compose** (Postgres, Redis and all three apps):

```sh
cp .env.example .env    # fill in the values
docker compose up --build
```

**Or locally:**

```sh
pnpm install
docker compose up -d postgres redis   # or use your own Postgres + Redis
pnpm db:migrate
pnpm dev
```

Then open http://localhost:3000.

Environment variables are listed in the `.env.example` files (repo root, and in each app and package that needs them).

---

### ☁️ Deployment

- **CI**: GitHub Actions builds a Docker image per app on push (tagged with the commit SHA) and pushes it to Docker Hub
- **Cluster**: Kubernetes (Civo k3s)
- **Ingress**: F5 NGINX Ingress Controller, with WebSocket support
- **TLS**: cert-manager + Let's Encrypt
- **Database**: CloudNativePG (Postgres) and Redis, running in the cluster

---

### 🌍 Contributing

This is a learning project, and contributions are welcome! Fork the repo, create a branch, and open a pull request — or open an issue for bugs and ideas.
