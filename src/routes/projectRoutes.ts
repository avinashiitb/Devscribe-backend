import { Router } from "express";
import {
  createProject,
  listProjects,
  getProjectById,
  addProjectMember,
} from "../controllers/projectController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth);

router.post("/", createProject);
router.get("/", listProjects);
router.get("/:id", getProjectById);
router.post("/:id/members", addProjectMember);

export default router;
