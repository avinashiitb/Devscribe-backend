import { Router } from "express";
import { signup, login, getMe, supabaseExchange } from "../controllers/authController.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.post("/signup", signup);
router.post("/login", login);
router.post("/supabase-exchange", supabaseExchange);
router.get("/me", requireAuth, getMe);

export default router;
