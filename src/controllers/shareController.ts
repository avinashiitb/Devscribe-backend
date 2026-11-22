import { Request, Response } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { AuthRequest } from "../middleware/auth.js";

const createShareSchema = z.object({
  projectId: z.string().uuid(),
  resourceType: z.enum(["PROJECT", "FILE"]).default("PROJECT"),
  resourceId: z.string().optional(),
  password: z.string().optional(),
  expiresInDays: z.number().int().positive().optional(),
});

export const createShareLink = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const parseResult = createShareSchema.safeParse(req.body);

    if (!parseResult.success) {
      res.status(400).json({
        success: false,
        message: "Invalid share link payload",
        errors: parseResult.error.errors,
      });
      return;
    }

    const { projectId, resourceType, resourceId, password, expiresInDays } = parseResult.data;

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: { members: true },
    });

    if (!project) {
      res.status(404).json({ success: false, message: "Project not found" });
      return;
    }

    const isOwner = project.ownerId === userId;
    const isEditor = project.members.some(
      (m) => m.userId === userId && (m.role === "OWNER" || m.role === "EDITOR")
    );

    if (!isOwner && !isEditor) {
      res.status(403).json({
        success: false,
        message: "You do not have permission to create share links for this project.",
      });
      return;
    }

    const shareToken = crypto.randomBytes(16).toString("hex");

    let passwordHash: string | undefined = undefined;
    let isPasswordProtected = false;
    if (password && password.trim().length > 0) {
      passwordHash = await bcrypt.hash(password.trim(), 10);
      isPasswordProtected = true;
    }

    let expiresAt: Date | undefined = undefined;
    if (expiresInDays) {
      expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
    }

    const shareLink = await prisma.shareLink.create({
      data: {
        shareToken,
        projectId,
        resourceType,
        resourceId,
        isPasswordProtected,
        passwordHash,
        expiresAt,
      },
      select: {
        id: true,
        shareToken: true,
        projectId: true,
        resourceType: true,
        resourceId: true,
        isPasswordProtected: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    res.status(201).json({
      success: true,
      message: "Share link created successfully",
      data: {
        shareLink,
        url: `/share/${shareLink.shareToken}`,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getSharedResource = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = req.params.token as string;
    const providedPassword = (req.headers["x-share-password"] as string) || (req.query.password as string);

    if (!token) {
      res.status(400).json({ success: false, message: "Share token is required" });
      return;
    }

    const share = await prisma.shareLink.findUnique({
      where: { shareToken: token },
    });

    if (!share) {
      res.status(404).json({ success: false, message: "Share link not found or expired" });
      return;
    }

    if (share.expiresAt && new Date() > share.expiresAt) {
      res.status(410).json({ success: false, message: "This share link has expired" });
      return;
    }

    if (share.isPasswordProtected) {
      if (!providedPassword) {
        res.status(401).json({
          success: false,
          requiresPassword: true,
          message: "Password required to access this resource",
        });
        return;
      }

      const isMatch = await bcrypt.compare(providedPassword, share.passwordHash || "");
      if (!isMatch) {
        res.status(403).json({
          success: false,
          requiresPassword: true,
          message: "Incorrect password provided",
        });
        return;
      }
    }

    // Increment access count asynchronously
    prisma.shareLink.update({
      where: { id: share.id },
      data: { accessCount: { increment: 1 } },
    }).catch(console.error);

    if (share.resourceType === "FILE" && share.resourceId) {
      const file = await prisma.file.findUnique({
        where: { id: share.resourceId },
        include: { document: true, folder: true },
      });

      if (!file || file.isDeleted) {
        res.status(404).json({ success: false, message: "Shared file not found" });
        return;
      }

      res.status(200).json({
        success: true,
        data: {
          type: "FILE",
          file,
        },
      });
      return;
    }

    // Default: full project view
    const project = await prisma.project.findUnique({
      where: { id: share.projectId },
      include: {
        folders: true,
        files: {
          where: { isDeleted: false },
          include: { document: true },
        },
      },
    });

    if (!project) {
      res.status(404).json({ success: false, message: "Shared project not found" });
      return;
    }

    res.status(200).json({
      success: true,
      data: {
        type: "PROJECT",
        project,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
