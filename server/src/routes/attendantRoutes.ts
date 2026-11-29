import { Router } from "express";

import {
  listAttendants,
  createNewAttendant,
  deactivateExistingAttendant,
} from "../controllers/attendantController";

import { requireRole } from "../middleware/requireRole";

const router = Router();

const canManageStaff = requireRole("ADMIN", "MANAGER", "SUPERVISOR");

router.get("/", listAttendants);

router.post("/", canManageStaff, createNewAttendant);

router.patch("/:id/deactivate", canManageStaff, deactivateExistingAttendant);

export default router;
