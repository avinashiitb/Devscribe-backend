import { Router } from "express";
import { syncPush, syncPull } from "../controllers/syncController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.use(requireAuth);

router.post("/push", syncPush);
router.get("/pull/:projectId", syncPull);

export default router;
