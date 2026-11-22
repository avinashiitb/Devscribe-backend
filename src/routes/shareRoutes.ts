import { Router } from "express";
import { createShareLink, getSharedResource } from "../controllers/shareController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

// Protected route to generate a link
router.post("/create", requireAuth, createShareLink);

// Public / password-protected route to access shared content
router.get("/:token", getSharedResource);

export default router;
