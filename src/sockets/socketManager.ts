import { Server as SocketIOServer, Socket } from "socket.io";
import http from "http";
import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "devscribe_super_secret_jwt_key";

let ioInstance: SocketIOServer | null = null;

export const initSocketServer = (server: http.Server): SocketIOServer => {
  const io = new SocketIOServer(server, {
    cors: {
      origin: process.env.CORS_ORIGIN || "*",
      methods: ["GET", "POST"],
      credentials: true,
    },
  });
  initSocketManager(io);
  return io;
};

export const initSocketManager = (io: SocketIOServer): void => {
  ioInstance = io;

  // Optional authentication for sockets
  io.use((socket: Socket, next) => {
    const token =
      socket.handshake.auth?.token || socket.handshake.headers?.authorization?.split(" ")[1];

    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        (socket as any).user = decoded;
      } catch (err) {
        // Allow unauthenticated connection or reject if required
      }
    }
    next();
  });

  io.on("connection", (socket: Socket) => {
    const user = (socket as any).user;
    console.log(`🔌 Client connected: ${socket.id} (user: ${user?.email || "anonymous"})`);

    // Subscribe to a project room
    socket.on("join:project", (data: { projectId: string }) => {
      if (data?.projectId) {
        socket.join(`project:${data.projectId}`);
        console.log(`Socket ${socket.id} joined project room: ${data.projectId}`);
        socket.emit("joined:project", {
          projectId: data.projectId,
          timestamp: new Date().toISOString(),
        });
      }
    });

    // Unsubscribe from a project room
    socket.on("leave:project", (data: { projectId: string }) => {
      if (data?.projectId) {
        socket.leave(`project:${data.projectId}`);
        console.log(`Socket ${socket.id} left project room: ${data.projectId}`);
      }
    });

    // Real-time cursor/presence update
    socket.on("presence:cursor", (data: { projectId: string; fileId: string; blockId?: string }) => {
      if (data?.projectId) {
        socket.to(`project:${data.projectId}`).emit("presence:update", {
          userId: user?.id || socket.id,
          userEmail: user?.email,
          fileId: data.fileId,
          blockId: data.blockId,
          timestamp: Date.now(),
        });
      }
    });

    socket.on("disconnect", () => {
      console.log(`Client disconnected: ${socket.id}`);
    });
  });
};

/**
 * Broadcasts a project change notification to all clients subscribed to the project.
 */
export const broadcastProjectChange = (
  projectId: string,
  event: {
    changeVersion: number;
    entityType: "FILE" | "FOLDER" | "DOCUMENT";
    entityId: string;
    operation: "CREATE" | "UPDATE" | "DELETE";
    authorId?: string;
  }
): void => {
  if (!ioInstance) return;
  ioInstance.to(`project:${projectId}`).emit("project:change", {
    projectId,
    ...event,
    timestamp: new Date().toISOString(),
  });
};
