import "dotenv/config";
import { server } from "./app.js";

const PORT = process.env.PORT || 4000;

if (!process.env.VERCEL) {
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
}

export default server;
