import { Router } from "express";

import { showConfig, updateConfig } from "../controllers/configController";
import { requireRole } from "../middleware/requireRole";

const router = Router();

// Everyone signed in needs this to draw the screens
router.get("/", showConfig);

// Only people who run the station can change how it is set up
router.put("/", requireRole("ADMIN", "MANAGER"), updateConfig);

export default router;
