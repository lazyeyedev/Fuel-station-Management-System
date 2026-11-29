import { Router } from "express";

import {
  listShifts,
  showShift,
  listShiftAssignments,
  shiftOptions,
  createNewShift,
  showShiftReadings,
  updateShiftReadings,
  dailySales,
} from "../controllers/shiftController";

import { requireRole } from "../middleware/requireRole";

const router = Router();

router.get("/", listShifts);

router.get("/sales/daily", dailySales);

router.get(
  "/options/:stationId",
  shiftOptions
);

router.get(
  "/:id/assignments",
  listShiftAssignments
);

router.get("/:id/readings", showShiftReadings);

router.put(
  "/:id/readings",
  requireRole("ADMIN", "MANAGER", "SUPERVISOR"),
  updateShiftReadings
);

router.get("/:id", showShift);

router.post(
  "/",
  requireRole("ADMIN", "MANAGER", "SUPERVISOR"),
  createNewShift
);

export default router;