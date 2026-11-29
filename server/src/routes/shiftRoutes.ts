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

import {
  close,
  createDeposit,
  createExpense,
  deleteDeposit,
  deleteExpense,
  reopen,
  showReconciliation,
  updatePayments,
} from "../controllers/settlementController";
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

// Money: who can handle it
const handlesMoney = requireRole("ADMIN", "MANAGER", "SUPERVISOR", "ACCOUNTANT");
const runsStation = requireRole("ADMIN", "MANAGER");

router.get("/:id/reconciliation", showReconciliation);
router.put("/:id/payments", handlesMoney, updatePayments);
router.post("/:id/expenses", handlesMoney, createExpense);
router.delete("/:id/expenses/:expenseId", handlesMoney, deleteExpense);
router.post("/:id/close", runsStation, close);
router.post("/:id/reopen", requireRole("ADMIN"), reopen);
router.post("/:id/deposits", requireRole("ADMIN", "MANAGER", "ACCOUNTANT"), createDeposit);
router.delete("/:id/deposits/:depositId", runsStation, deleteDeposit);

router.get("/:id", showShift);

router.post(
  "/",
  requireRole("ADMIN", "MANAGER", "SUPERVISOR"),
  createNewShift
);

export default router;