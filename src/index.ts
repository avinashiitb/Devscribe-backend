import http from "http";
import dotenv from "dotenv";
import { createApp } from "./app.js";
import { initSocketServer } from "./sockets/socketManager.js";

// Load environment variables
dotenv.config();

const PORT = process.env.PORT || 4000;
const app = createApp();
const server = http.createServer(app);

// Initialize Socket.io real-time engine
initSocketServer(server);

server.listen(PORT, () => {
  console.log(`===============================================`);
  console.log(`🚀 DevScribe Backend Service running on port ${PORT}`);
  console.log(`📡 Health Check: http://localhost:${PORT}/health`);
  console.log(`🔌 WebSockets: ready for connections`);
  console.log(`===============================================`);
});

// Graceful shutdown
process.on("SIGTERM", () => {
  console.log("SIGTERM received, shutting down gracefully...");
  server.close(() => {
    console.log("HTTP server closed.");
    process.exit(0);
  });
});
