import { Router } from "express";

import {
  create,
  deletePayment,
  list,
  receivePayment,
  statement,
  update,
} from "../controllers/customerController";
import { requireRole } from "../middleware/requireRole";

const router = Router();

const managesAccounts = requireRole("ADMIN", "MANAGER", "ACCOUNTANT");
const takesMoney = requireRole("ADMIN", "MANAGER", "SUPERVISOR", "ACCOUNTANT");

router.get("/", list);
router.post("/", managesAccounts, create);
router.put("/:id", managesAccounts, update);
router.get("/:id/statement", statement);
router.post("/:id/payments", takesMoney, receivePayment);
router.delete("/:id/payments/:paymentId", requireRole("ADMIN", "MANAGER"), deletePayment);

export default router;
