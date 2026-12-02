import { Router } from "express";

import {
  authStatus,
  login,
  me,
  changePassword,
  setupAdmin,
} from "../controllers/authController";
import { requireAuth } from "../middleware/requireAuth";
import { loginRateLimit } from "../middleware/loginRateLimit";

const router = Router();

// Public: the login screen needs these before anyone is signed in
router.get("/status", authStatus);
router.post("/setup", setupAdmin);
router.post("/login", loginRateLimit, login);

// Private
router.get("/me", requireAuth, me);
router.post("/change-password", requireAuth, changePassword);

export default router;
