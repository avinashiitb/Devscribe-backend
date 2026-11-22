# DevScribe Cloud Backend 🚀

The official backend server and real-time synchronization engine for **[DevScribe Workspace](https://github.com/avinashiitb/DevScribe)**.

Built with **Node.js, TypeScript, Express, Socket.IO, and Prisma ORM**, designed to empower DevScribe's **Hybrid Local-First with Selective Cloud Sync** architecture.

---

## ✨ Core Features

- **Hybrid Local-First Sync**: DevScribe desktop works 100% offline with local SQLite. When cloud sync is connected, changes push and pull smoothly with delta change-event tracking and version clocks.
- **Real-Time Collaboration**: Real-time room broadcasting via Socket.IO notifies connected team members immediately when documents, folders, or files are updated.
- **Delta Sync Engine (`sync/push` & `sync/pull`)**: Fast incremental sync that transfers only changes since your last known `changeVersion`.
- **Public & Password-Protected Sharing**: Generate sharable web links for projects or individual document files with optional expiration and bcrypt password protection.
- **Flexible Database**: Out-of-the-box development on SQLite (`file:./dev.db`); zero-friction switch to PostgreSQL in production via Prisma.
- **Docker Ready**: Preconfigured with `Dockerfile` and `docker-compose.yml`.

---

## 🛠️ Quick Start

### 1. Prerequisites
- **Node.js**: v18+ (v20 or v22 recommended)
- **npm** or **pnpm**

### 2. Installation
```bash
git clone https://github.com/avinashiitb/Devscribe-backend.git
cd Devscribe-backend
npm install
```

### 3. Environment Setup
Copy the example environment configuration:
```bash
cp .env.example .env
```
Default SQLite environment variables:
```env
PORT=4000
NODE_ENV=development
DATABASE_URL="file:./dev.db"
JWT_SECRET="devscribe_super_secret_jwt_key_change_in_production"
JWT_EXPIRES_IN="7d"
CORS_ORIGIN="*"
```

### 4. Database Initialization
Generate the Prisma client and push the schema to SQLite:
```bash
npm run prisma:generate
npm run prisma:push
```

### 5. Start Development Server
```bash
npm run dev
```
The server will boot on `http://localhost:4000`. Test health status:
```bash
curl http://localhost:4000/health
```

---

## 📡 API Overview

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| `GET` | `/health` | Server health check and version | No |
| `POST` | `/api/v1/auth/signup` | Register a new user | No |
| `POST` | `/api/v1/auth/login` | Authenticate and obtain JWT | No |
| `GET` | `/api/v1/auth/me` | Fetch authenticated user profile | Bearer JWT |
| `POST` | `/api/v1/projects` | Create a new project | Bearer JWT |
| `GET` | `/api/v1/projects` | List user's projects | Bearer JWT |
| `GET` | `/api/v1/projects/:id` | Get full project snapshot | Bearer JWT |
| `POST` | `/api/v1/projects/:id/members` | Invite member to project | Bearer JWT |
| `POST` | `/api/v1/sync/push` | Push local delta changes to cloud | Bearer JWT |
| `GET` | `/api/v1/sync/pull/:projectId` | Pull delta changes or full state | Bearer JWT |
| `POST` | `/api/v1/share/create` | Generate shareable link | Bearer JWT |
| `GET` | `/api/v1/share/:token` | View shared resource | Optional Password |

---

## 🔌 WebSockets & Real-time Events

Connect via Socket.IO client:
```javascript
import { io } from "socket.io-client";

const socket = io("http://localhost:4000", {
  auth: { token: "YOUR_JWT_TOKEN" }
});

// Join project collaboration room
socket.emit("project:join", { projectId: "PROJECT_UUID" });

// Listen for peer sync notifications
socket.on("project:sync", (event) => {
  console.log("Remote changes applied by", event.user, "New version:", event.version);
  // Trigger local pull to update UI
});
```

---

## 🐳 Docker Deployment

Run the complete backend stack with PostgreSQL:
```bash
docker compose up -d
```

---

## 📄 License
MIT
