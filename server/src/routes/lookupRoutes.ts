import { Router } from "express";

import { notifications, searchAll } from "../controllers/lookupController";

const router = Router();

router.get("/search", searchAll);
router.get("/notifications", notifications);

export default router;
