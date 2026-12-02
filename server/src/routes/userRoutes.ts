import { Router } from "express";

import { create, list, reset, update } from "../controllers/userController";
import { requireRole } from "../middleware/requireRole";

const router = Router();

// Admins manage everyone; managers manage supervisors, accountants and attendants
router.use(requireRole("ADMIN", "MANAGER"));

router.get("/", list);
router.post("/", create);
router.put("/:id", update);
router.post("/:id/reset-password", reset);

export default router;
