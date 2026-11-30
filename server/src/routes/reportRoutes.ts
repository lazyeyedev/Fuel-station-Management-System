import { Router } from "express";

import { showRangeReport, showShiftReport } from "../controllers/reportController";
import { requireRole } from "../middleware/requireRole";

const router = Router();

// Reports show attendant shortages and the station's money: managers and the accountant only
router.use(requireRole("ADMIN", "MANAGER", "ACCOUNTANT"));

router.get("/shift/:id", showShiftReport);
router.get("/:type", showRangeReport);

export default router;
