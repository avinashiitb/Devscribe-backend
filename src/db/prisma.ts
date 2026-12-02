import { PrismaClient } from "@prisma/client";

declare global {
  // eslint-disable-next-line no-var
  var prisma: PrismaClient | undefined;
}

const datasourceUrl =
  process.env.CLOUD_DATABASE_URL_POOLED ||
  process.env.CLOUD_DATABASE_URL ||
  process.env.DATABASE_URL;

export const prisma =
  global.prisma ||
  new PrismaClient({
    ...(datasourceUrl ? { datasourceUrl } : {}),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

global.prisma = prisma;
