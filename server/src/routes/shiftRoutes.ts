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
import {
  createDelivery,
  deleteDelivery,
  listDeliveries,
  showShiftTanks,
  tankLevels,
  updateShiftTanks,
} from "../controllers/tankController";
import {
  createCreditSale,
  deleteCreditSale,
  listCreditSales,
} from "../controllers/customerController";
import { requireRole } from "../middleware/requireRole";

const router = Router();

router.get("/", listShifts);

router.get("/sales/daily", dailySales);

router.get("/tank-levels", tankLevels);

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

// Tanks and deliveries
const recordsStock = requireRole("ADMIN", "MANAGER", "SUPERVISOR");

router.get("/:id/tanks", showShiftTanks);
router.put("/:id/tanks", recordsStock, updateShiftTanks);
router.get("/:id/deliveries", listDeliveries);
router.post("/:id/deliveries", recordsStock, createDelivery);
router.delete("/:id/deliveries/:deliveryId", runsStation, deleteDelivery);

// Credit sales to account customers
router.get("/:id/credit-sales", listCreditSales);
router.post("/:id/credit-sales", handlesMoney, createCreditSale);
router.delete("/:id/credit-sales/:saleId", runsStation, deleteCreditSale);

router.get("/:id", showShift);

router.post(
  "/",
  requireRole("ADMIN", "MANAGER", "SUPERVISOR"),
  createNewShift
);

export default router;