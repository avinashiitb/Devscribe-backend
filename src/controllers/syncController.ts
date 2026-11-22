import { Response } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { AuthRequest } from "../middleware/auth.js";
import { broadcastProjectChange } from "../sockets/socketManager.js";

// Validation schema for incoming delta sync payload
const syncPushSchema = z.object({
  projectId: z.string().uuid(),
  baseVersion: z.number().int().nonnegative().optional(),
  folders: z
    .array(
      z.object({
        id: z.string(),
        parentId: z.string().nullable().optional(),
        name: z.string(),
        isDeleted: z.boolean().optional(),
      })
    )
    .optional(),
  files: z
    .array(
      z.object({
        id: z.string(),
        folderId: z.string().nullable().optional(),
        title: z.string(),
        fileType: z.string().optional(),
        version: z.number().int().optional(),
        isDeleted: z.boolean().optional(),
      })
    )
    .optional(),
  documents: z
    .array(
      z.object({
        fileId: z.string(),
        blocksJson: z.string(), // raw JSON string
        version: z.number().int().optional(),
      })
    )
    .optional(),
});

/**
 * Push local changes to cloud project.
 * Increments project changeVersion, appends change_events, and notifies active clients via WebSockets.
 */
export const syncPush = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const userId = req.user!.id;
    const parseResult = syncPushSchema.safeParse(req.body);

    if (!parseResult.success) {
      res.status(400).json({
        success: false,
        message: "Invalid sync push payload",
        errors: parseResult.error.errors,
      });
      return;
    }

    const { projectId, folders, files, documents } = parseResult.data;

    // Verify project membership/ownership
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: { members: true },
    });

    if (!project) {
      res.status(404).json({ success: false, message: "Project not found" });
      return;
    }

    const member = project.members.find((m) => m.userId === userId);
    const hasWriteAccess = project.ownerId === userId || (member && member.role !== "VIEWER");

    if (!hasWriteAccess) {
      res.status(403).json({ success: false, message: "Read-only permission for this project" });
      return;
    }

    // Execute atomic update
    const result = await prisma.$transaction(async (tx) => {
      let nextVersion = project.currentVersion + 1;

      // 1. Process Folders
      if (folders && folders.length > 0) {
        for (const f of folders) {
          if (f.isDeleted) {
            await tx.folder.deleteMany({ where: { id: f.id, projectId } });
            await tx.changeEvent.create({
              data: {
                projectId,
                entityType: "FOLDER",
                entityId: f.id,
                operation: "DELETE",
                changeVersion: nextVersion,
                payloadJson: JSON.stringify({ id: f.id }),
                userId,
              },
            });
          } else {
            await tx.folder.upsert({
              where: { id: f.id },
              update: {
                name: f.name,
                parentId: f.parentId || null,
              },
              create: {
                id: f.id,
                projectId,
                parentId: f.parentId || null,
                name: f.name,
              },
            });
            await tx.changeEvent.create({
              data: {
                projectId,
                entityType: "FOLDER",
                entityId: f.id,
                operation: "UPDATE",
                changeVersion: nextVersion,
                payloadJson: JSON.stringify(f),
                userId,
              },
            });
          }
        }
      }

      // 2. Process Files
      if (files && files.length > 0) {
        for (const file of files) {
          if (file.isDeleted) {
            await tx.file.updateMany({
              where: { id: file.id, projectId },
              data: { isDeleted: true },
            });
            await tx.changeEvent.create({
              data: {
                projectId,
                entityType: "FILE",
                entityId: file.id,
                operation: "DELETE",
                changeVersion: nextVersion,
                payloadJson: JSON.stringify({ id: file.id }),
                userId,
              },
            });
          } else {
            await tx.file.upsert({
              where: { id: file.id },
              update: {
                title: file.title,
                folderId: file.folderId || null,
                fileType: file.fileType || "document-editor",
                version: (file.version || 1) + 1,
                isDeleted: false,
              },
              create: {
                id: file.id,
                projectId,
                folderId: file.folderId || null,
                title: file.title,
                fileType: file.fileType || "document-editor",
                version: 1,
                isDeleted: false,
              },
            });
            await tx.changeEvent.create({
              data: {
                projectId,
                entityType: "FILE",
                entityId: file.id,
                operation: "UPDATE",
                changeVersion: nextVersion,
                payloadJson: JSON.stringify(file),
                userId,
              },
            });
          }
        }
      }

      // 3. Process Documents
      if (documents && documents.length > 0) {
        for (const doc of documents) {
          await tx.document.upsert({
            where: { fileId: doc.fileId },
            update: {
              blocksJson: doc.blocksJson,
              version: (doc.version || 1) + 1,
            },
            create: {
              fileId: doc.fileId,
              blocksJson: doc.blocksJson,
              version: 1,
            },
          });
          await tx.changeEvent.create({
            data: {
              projectId,
              entityType: "DOCUMENT",
              entityId: doc.fileId,
              operation: "UPDATE",
              changeVersion: nextVersion,
              payloadJson: JSON.stringify({ fileId: doc.fileId, length: doc.blocksJson.length }),
              userId,
            },
          });
        }
      }

      // 4. Bump Project Version
      const updatedProject = await tx.project.update({
        where: { id: projectId },
        data: { currentVersion: nextVersion },
      });

      return { nextVersion, updatedProject };
    });

    // 5. Broadcast to connected peers via WebSocket
    broadcastProjectChange(projectId, {
      changeVersion: result.nextVersion,
      entityType: "FILE",
      entityId: projectId,
      operation: "UPDATE",
      authorId: userId,
    });

    res.status(200).json({
      success: true,
      message: "Sync push committed successfully",
      data: {
        projectId,
        newVersion: result.nextVersion,
        updatedAt: result.updatedProject.updatedAt,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Pull delta changes since a specific project version.
 */
export const syncPull = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const projectId = (req.params.projectId || req.params.id) as string;
    const sinceVersion = parseInt(req.query.since as string) || 0;
    const userId = req.user!.id;

    if (!projectId) {
      res.status(400).json({ success: false, message: "Project ID is required" });
      return;
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: { members: true },
    });

    if (!project) {
      res.status(404).json({ success: false, message: "Project not found" });
      return;
    }

    const hasAccess =
      project.isPublic ||
      project.ownerId === userId ||
      project.members.some((m) => m.userId === userId);

    if (!hasAccess) {
      res.status(403).json({ success: false, message: "Access denied" });
      return;
    }

    // If client is requesting from version 0, return full snapshot
    if (sinceVersion === 0) {
      const [folders, files, documents] = await Promise.all([
        prisma.folder.findMany({ where: { projectId } }),
        prisma.file.findMany({ where: { projectId, isDeleted: false } }),
        prisma.document.findMany({
          where: { file: { projectId, isDeleted: false } },
        }),
      ]);

      res.status(200).json({
        success: true,
        data: {
          projectId,
          currentVersion: project.currentVersion,
          isFullSnapshot: true,
          folders,
          files,
          documents,
        },
      });
      return;
    }

    // Incremental Pull: get change events since requested version
    const changes = await prisma.changeEvent.findMany({
      where: {
        projectId,
        changeVersion: { gt: sinceVersion },
      },
      orderBy: { changeVersion: "asc" },
    });

    // Also fetch updated active entities for those changes
    const [folders, files, documents] = await Promise.all([
      prisma.folder.findMany({ where: { projectId } }),
      prisma.file.findMany({ where: { projectId } }),
      prisma.document.findMany({
        where: { file: { projectId } },
      }),
    ]);

    res.status(200).json({
      success: true,
      data: {
        projectId,
        currentVersion: project.currentVersion,
        isFullSnapshot: false,
        changesCount: changes.length,
        folders,
        files,
        documents,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
