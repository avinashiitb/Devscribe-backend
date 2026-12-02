import http from "http";
import express, { Application, Request, RequestHandler, Response } from "express";
import cors from "cors";
import * as helmetModule from "helmet";
import morgan from "morgan";

import authRoutes from "./routes/authRoutes.js";
import projectRoutes from "./routes/projectRoutes.js";
import syncRoutes from "./routes/syncRoutes.js";
import shareRoutes from "./routes/shareRoutes.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { initSocketServer } from "./sockets/socketManager.js";

type HelmetMiddlewareFactory = (options?: helmetModule.HelmetOptions) => RequestHandler;

const helmet: HelmetMiddlewareFactory =
  typeof (helmetModule as unknown as { default?: unknown }).default === "function"
    ? (helmetModule as unknown as { default: HelmetMiddlewareFactory }).default
    : (helmetModule as unknown as HelmetMiddlewareFactory);

const resolveCorsOrigin = () => {
  const raw = process.env.CORS_ORIGIN?.trim();
  if (!raw || raw === "*") return true;
  const origins = raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  return origins.length === 1 ? origins[0] : origins;
};

export const createApp = (): Application => {
  const app = express();

  // Basic security and parsing middleware
  app.use(helmet());
  app.use(
    cors({
      origin: resolveCorsOrigin(),
      credentials: true,
    })
  );
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ extended: true, limit: "50mb" }));

  if (process.env.NODE_ENV !== "test") {
    app.use(morgan("dev"));
  }

  // Root & health check endpoints
  app.get("/", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      service: "DevScribe Cloud Backend",
      version: "1.0.0",
      health: "/health",
    });
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      timestamp: new Date().toISOString(),
      service: "DevScribe Cloud Backend",
      version: "1.0.0",
    });
  });

  // REST API v1 routes
  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1/projects", projectRoutes);
  app.use("/api/v1/sync", syncRoutes);
  app.use("/api/v1/share", shareRoutes);

  // 404 handler
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ success: false, message: "Endpoint not found" });
  });

  // Global error handler
  app.use(errorHandler);

  return app;
};

export const app = createApp();
export const server = http.createServer(app);
initSocketServer(server);

export default server;
