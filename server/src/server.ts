import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import pool from "./config/database";
import { getJwtSecret } from "./config/env";
import shiftRoutes from "./routes/shiftRoutes";
import attendantRoutes from "./routes/attendantRoutes";
import lookupRoutes from "./routes/lookupRoutes";
import authRoutes from "./routes/authRoutes";
import configRoutes from "./routes/configRoutes";
import customerRoutes from "./routes/customerRoutes";
import reportRoutes from "./routes/reportRoutes";
import userRoutes from "./routes/userRoutes";
import { requireAuth } from "./middleware/requireAuth";
import { runMigrations } from "./db/migrationRunner";

dotenv.config();

const app = express();

/* =========================
   MIDDLEWARE
========================= */

app.use(
  cors({
    origin: process.env.CORS_ORIGIN || "http://localhost:5173",
    credentials: true,
  })
);

app.use(express.json());

/* =========================
   ROUTES

   Public:  /api/health and /api/auth/*
   Private: everything else. Add new routes behind requireAuth.
========================= */

app.get("/api/health", (_req, res) => {
  res.json({
    success: true,
    message: "Fuel Station API is running",
  });
});

app.use("/api/auth", authRoutes);

app.use("/api/config", requireAuth, configRoutes);
app.use("/api/customers", requireAuth, customerRoutes);
app.use("/api/reports", requireAuth, reportRoutes);
app.use("/api/users", requireAuth, userRoutes);
app.use("/api/shifts", requireAuth, shiftRoutes);
app.use("/api/attendants", requireAuth, attendantRoutes);
app.use("/api", requireAuth, lookupRoutes);

app.get("/api/db-test", requireAuth, async (_req, res) => {
  try {
    const [rows] = await pool.query("SELECT 1 AS connected");

    res.json({
      success: true,
      message: "MySQL connection successful",
      data: rows,
    });
  } catch (error) {
    console.error("Database connection error:", error);

    res.status(500).json({
      success: false,
      message: "MySQL connection failed",
    });
  }
});

/* =========================
   SERVER
========================= */

const PORT = Number(process.env.PORT) || 5000;

async function start() {
  // Refuse to run with a missing or weak token secret
  getJwtSecret();

  // Bring the database schema up to date before accepting requests
  await runMigrations();

  app.listen(PORT, () => {
    console.log(`Fuel Station API running on http://localhost:${PORT}`);
  });
}

start().catch((error) => {
  console.error("Startup failed:", error.message || error);
  process.exit(1);
});
