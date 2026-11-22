import { Response } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { AuthRequest } from "../middleware/auth.js";

const createProjectSchema = z.object({
  id: z.string().optional(), // allow desktop client to preserve its local UUID
  name: z.string().min(1),
  description: z.string().optional(),
  isPublic: z.boolean().optional(),
});

export const createProject = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const parseResult = createProjectSchema.safeParse(req.body);

    if (!parseResult.success) {
      res.status(400).json({
        success: false,
        message: "Invalid input",
        errors: parseResult.error.errors,
      });
      return;
    }

    const { id, name, description, isPublic } = parseResult.data;

    const project = await prisma.project.create({
      data: {
        ...(id ? { id } : {}),
        name,
        description,
        isPublic: isPublic || false,
        ownerId: userId,
        members: {
          create: {
            userId,
            role: "OWNER",
          },
        },
      },
      include: {
        owner: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    res.status(201).json({
      success: true,
      message: "Project created successfully",
      data: { project },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const listProjects = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;

    const projects = await prisma.project.findMany({
      where: {
        OR: [
          { ownerId: userId },
          { members: { some: { userId } } },
        ],
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        _count: {
          select: {
            files: true,
            folders: true,
            members: true,
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    });

    res.status(200).json({
      success: true,
      data: { projects },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getProjectDetails = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const projectId = (req.params.id || req.params.projectId) as string;
    const userId = req.user!.id;

    if (!projectId) {
      res.status(400).json({ success: false, message: "Project ID is required" });
      return;
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        members: {
          include: {
            user: { select: { id: true, name: true, email: true } },
          },
        },
        _count: {
          select: {
            files: true,
            folders: true,
          },
        },
      },
    });

    if (!project) {
      res.status(404).json({ success: false, message: "Project not found" });
      return;
    }

    const isMember =
      project.isPublic ||
      project.ownerId === userId ||
      project.members.some((m) => m.userId === userId);

    if (!isMember) {
      res.status(403).json({ success: false, message: "Access denied to this project" });
      return;
    }

    res.status(200).json({
      success: true,
      data: { project },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getProjectById = getProjectDetails;

const addMemberSchema = z.object({
  email: z.string().email(),
  role: z.enum(["OWNER", "EDITOR", "VIEWER"]).default("EDITOR"),
});

export const addProjectMember = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const projectId = (req.params.id || req.params.projectId) as string;
    const userId = req.user!.id;

    const parseResult = addMemberSchema.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({
        success: false,
        message: "Invalid member input",
        errors: parseResult.error.errors,
      });
      return;
    }

    const { email, role } = parseResult.data;

    // Verify requesting user is owner
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: { members: true },
    });

    if (!project) {
      res.status(404).json({ success: false, message: "Project not found" });
      return;
    }

    const isOwner = project.ownerId === userId || project.members.some(m => m.userId === userId && m.role === "OWNER");
    if (!isOwner) {
      res.status(403).json({ success: false, message: "Only project owners can add members" });
      return;
    }

    // Find target user by email
    const targetUser = await prisma.user.findUnique({ where: { email } });
    if (!targetUser) {
      res.status(404).json({
        success: false,
        message: `No DevScribe user found with email ${email}`,
      });
      return;
    }

    // Add or update member
    const member = await prisma.projectMember.upsert({
      where: {
        projectId_userId: {
          projectId,
          userId: targetUser.id,
        },
      },
      update: { role },
      create: {
        projectId,
        userId: targetUser.id,
        role,
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
    });

    res.status(200).json({
      success: true,
      message: "Member added to project successfully",
      data: { member },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
