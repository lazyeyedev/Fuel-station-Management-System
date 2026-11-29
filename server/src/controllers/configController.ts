import type { Request, Response } from "express";

import {
  getConfig,
  saveConfig,
  type ConfigPayload,
} from "../services/configService";

/* =========================
   VALIDATION
========================= */

type Result = { error: string } | { payload: ConfigPayload };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function text(v: unknown, label: string, max: number): string | { error: string } {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return { error: `${label} is required` };
  if (s.length > max) return { error: `${label} is too long (max ${max} characters)` };
  return s;
}

function optionalText(v: unknown, max: number): string | null | { error: string } {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string") return { error: "Invalid text value" };
  const s = v.trim();
  if (s.length > max) return { error: `Text is too long (max ${max} characters)` };
  return s || null;
}

const positiveInt = (v: unknown, max = 9999): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= max;

function isErr(v: unknown): v is { error: string } {
  return isObject(v) && typeof v.error === "string";
}

function unique(values: (string | number)[]): boolean {
  return new Set(values).size === values.length;
}

export function validateConfig(body: unknown): Result {
  if (!isObject(body)) return { error: "Invalid request" };

  /* station */
  const st = isObject(body.station) ? body.station : {};
  const name = text(st.name, "Station name", 150);
  if (isErr(name)) return name;

  const brandName = optionalText(st.brandName, 100);
  if (isErr(brandName)) return brandName;
  const location = optionalText(st.location, 255);
  if (isErr(location)) return location;
  const phone = optionalText(st.phone, 50);
  if (isErr(phone)) return phone;
  const code = optionalText(st.code, 50);
  if (isErr(code)) return code;

  const currency =
    typeof st.currency === "string" ? st.currency.trim().toUpperCase() : "";
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { error: "Currency must be a 3-letter code, for example GHS" };
  }

  /* fuel types */
  const rawFuels = Array.isArray(body.fuelTypes) ? body.fuelTypes : [];
  if (rawFuels.length < 1) return { error: "Add at least one fuel type" };
  if (rawFuels.length > 12) return { error: "Too many fuel types (max 12)" };

  const fuelTypes: ConfigPayload["fuelTypes"] = [];

  for (const f of rawFuels) {
    if (!isObject(f)) return { error: "Invalid fuel type" };

    const fuelCode =
      typeof f.code === "string" ? f.code.trim().toUpperCase() : "";
    if (!/^[A-Z0-9_-]{1,20}$/.test(fuelCode)) {
      return {
        error: "Fuel codes use letters and numbers only, up to 20 characters",
      };
    }

    const fuelName = text(f.name, "Fuel name", 100);
    if (isErr(fuelName)) return fuelName;

    if (typeof f.price !== "number" || !Number.isFinite(f.price) || f.price <= 0) {
      return { error: `Enter a price per litre above zero for ${fuelName}` };
    }
    if (f.price > 1_000_000) return { error: `Price for ${fuelName} is too large` };

    fuelTypes.push({
      code: fuelCode,
      name: fuelName,
      price: Math.round(f.price * 100) / 100,
    });
  }

  if (!unique(fuelTypes.map((f) => f.code))) {
    return { error: "Each fuel needs a different code" };
  }

  const fuelCodes = new Set(fuelTypes.map((f) => f.code));

  /* tanks */
  const rawTanks = Array.isArray(body.tanks) ? body.tanks : [];
  if (rawTanks.length < 1) return { error: "Add at least one tank" };
  if (rawTanks.length > 30) return { error: "Too many tanks (max 30)" };

  const tanks: ConfigPayload["tanks"] = [];

  for (const t of rawTanks) {
    if (!isObject(t)) return { error: "Invalid tank" };
    if (!positiveInt(t.number)) return { error: "Invalid tank number" };

    const tankName = text(t.name, "Tank name", 100);
    if (isErr(tankName)) return tankName;

    const fuelCode =
      typeof t.fuelCode === "string" ? t.fuelCode.trim().toUpperCase() : "";
    if (!fuelCodes.has(fuelCode)) {
      return { error: `${tankName}: choose which fuel it holds` };
    }

    if (
      typeof t.capacityLitres !== "number" ||
      !Number.isFinite(t.capacityLitres) ||
      t.capacityLitres <= 0 ||
      t.capacityLitres > 10_000_000
    ) {
      return { error: `${tankName}: enter a capacity in litres above zero` };
    }

    const low = t.lowLevelPct;
    const warn = t.warningLevelPct;
    if (
      !positiveInt(low, 99) ||
      !positiveInt(warn, 100) ||
      (low as number) >= (warn as number)
    ) {
      return {
        error: `${tankName}: the low level must be a smaller percentage than the warning level`,
      };
    }

    tanks.push({
      number: t.number,
      name: tankName,
      fuelCode,
      capacityLitres: t.capacityLitres,
      lowLevelPct: low as number,
      warningLevelPct: warn as number,
    });
  }

  if (!unique(tanks.map((t) => t.number))) {
    return { error: "Each tank needs a different number" };
  }

  const tankByNumber = new Map(tanks.map((t) => [t.number, t]));

  /* pumps and nozzles */
  const rawPumps = Array.isArray(body.pumps) ? body.pumps : [];
  if (rawPumps.length < 1) return { error: "Add at least one pump" };
  if (rawPumps.length > 50) return { error: "Too many pumps (max 50)" };

  const pumps: ConfigPayload["pumps"] = [];

  for (const p of rawPumps) {
    if (!isObject(p)) return { error: "Invalid pump" };
    if (!positiveInt(p.number)) return { error: "Invalid pump number" };

    const pumpName = text(p.name, "Pump name", 100);
    if (isErr(pumpName)) return pumpName;

    const rawNozzles = Array.isArray(p.nozzles) ? p.nozzles : [];
    if (rawNozzles.length < 1) return { error: `${pumpName} needs at least one nozzle` };
    if (rawNozzles.length > 12) return { error: `${pumpName} has too many nozzles (max 12)` };

    const nozzles: ConfigPayload["pumps"][number]["nozzles"] = [];

    for (const n of rawNozzles) {
      if (!isObject(n)) return { error: "Invalid nozzle" };
      if (!positiveInt(n.number)) return { error: "Invalid nozzle number" };

      const nozzleName = text(n.name, "Nozzle name", 100);
      if (isErr(nozzleName)) return nozzleName;

      const fuelCode =
        typeof n.fuelCode === "string" ? n.fuelCode.trim().toUpperCase() : "";
      if (!fuelCodes.has(fuelCode)) {
        return { error: `${nozzleName}: choose a fuel` };
      }

      if (!positiveInt(n.tankNumber)) {
        return { error: `${nozzleName}: choose the tank it draws from` };
      }

      const tank = tankByNumber.get(n.tankNumber);
      if (!tank) return { error: `${nozzleName}: that tank does not exist` };
      if (tank.fuelCode !== fuelCode) {
        return {
          error: `${nozzleName} dispenses ${fuelCode} but ${tank.name} holds ${tank.fuelCode}`,
        };
      }

      nozzles.push({
        number: n.number,
        name: nozzleName,
        fuelCode,
        tankNumber: n.tankNumber,
      });
    }

    if (!unique(nozzles.map((n) => n.number))) {
      return { error: `${pumpName}: each nozzle needs a different number` };
    }

    pumps.push({ number: p.number, name: pumpName, nozzles });
  }

  if (!unique(pumps.map((p) => p.number))) {
    return { error: "Each pump needs a different number" };
  }

  const allNozzleNames = pumps.flatMap((p) => p.nozzles.map((n) => n.name.toLowerCase()));
  if (!unique(allNozzleNames)) {
    return { error: "Every nozzle needs a different name" };
  }

  return {
    payload: {
      station: { name, brandName, code, location, phone, currency },
      fuelTypes,
      tanks,
      pumps,
    },
  };
}

/* =========================
   HANDLERS
========================= */

export async function showConfig(_req: Request, res: Response) {
  try {
    res.json({ success: true, data: await getConfig() });
  } catch (error) {
    console.error("Error loading configuration:", error);
    res.status(500).json({
      success: false,
      message: "Failed to load station configuration",
    });
  }
}

export async function updateConfig(req: Request, res: Response) {
  const result = validateConfig(req.body);

  if ("error" in result) {
    return res.status(400).json({ success: false, message: result.error });
  }

  try {
    const data = await saveConfig(result.payload);
    res.json({ success: true, data });
  } catch (error) {
    console.error("Error saving configuration:", error);
    res.status(500).json({
      success: false,
      message: "Failed to save station configuration",
    });
  }
}
