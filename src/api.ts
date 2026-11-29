// Set VITE_API_URL when the backend is not on this machine (per-customer installs)
const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:5000/api";

/* =========================
   SIGN-IN TOKEN
========================= */

const TOKEN_KEY = "fuel-station-token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Storage blocked: the user just has to sign in again after a refresh
  }
}

// Called when the server says our token is no longer good (expired, user disabled)
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const token = getToken();

  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options?.headers || {}),
      },
    });
  } catch {
    throw new ApiError(
      "Cannot reach the server. Check that the backend is running.",
      0
    );
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    if (
      response.status === 401 &&
      token &&
      !endpoint.startsWith("/auth/login")
    ) {
      setToken(null);
      onUnauthorized?.();
    }

    throw new ApiError(
      data?.message || "API request failed",
      response.status
    );
  }

  return data;
}

export interface ShiftOptionNozzle {
  id: number;
  pump_id: number;
  fuel_type_id: number;
  nozzle_number: number;
  nozzle_name: string;
  pump_number: number;
  pump_name: string;
  fuel_type_code: string;
  fuel_type_name: string;
}

export interface ShiftOptionAttendant {
  id: number;
  employee_number: string | null;
  full_name: string;
  phone: string | null;
}

export interface ShiftOptions {
  nozzles: ShiftOptionNozzle[];
  attendants: ShiftOptionAttendant[];
}

export interface Shift {
  id: number;
  station_id: number;
  station_name: string;
  station_code: string;
  shift_date: string;
  shift_type: "MORNING" | "AFTERNOON" | "NIGHT";
  manager_id: number | null;
  status: "OPEN" | "CLOSED" | "LOCKED";
  opened_at: string;
  closed_at: string | null;
  created_at: string;
}

export interface CreateShiftAssignment {
  nozzleId: number;
  attendantId: number;
}

export interface CreateShiftPayload {
  stationId: number;
  shiftDate: string;
  shiftType:
    | "MORNING"
    | "AFTERNOON"
    | "NIGHT";
  managerId?: number | null;
  assignments: CreateShiftAssignment[];
}

export async function getShiftOptions(
  stationId: number
): Promise<ShiftOptions> {
  const response = await request<{
    success: boolean;
    data: ShiftOptions;
  }>(`/shifts/options/${stationId}`);

  return response.data;
}

export async function getShifts(
  stationId?: number
): Promise<Shift[]> {
  const endpoint = stationId
    ? `/shifts?stationId=${stationId}`
    : "/shifts";

  const response = await request<{
    success: boolean;
    data: Shift[];
  }>(endpoint);

  return response.data;
}

export async function createShift(
  payload: CreateShiftPayload
) {
  return request<{
    success: boolean;
    message: string;
    data: {
      id: number;
    };
  }>("/shifts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/* =========================
   ATTENDANTS
========================= */

export interface Attendant {
  id: number;
  station_id: number;
  employee_number: string | null;
  full_name: string;
  phone: string | null;
  active: boolean;
  created_at: string;
}

export interface CreateAttendantPayload {
  stationId: number;
  fullName: string;
  phone?: string | null;
  employeeNumber?: string | null;
}

export async function getAttendants(
  stationId: number
): Promise<Attendant[]> {
  const response = await request<{
    success: boolean;
    data: Attendant[];
  }>(`/attendants?stationId=${stationId}`);

  return response.data;
}

export async function createAttendant(
  payload: CreateAttendantPayload
): Promise<Attendant> {
  const response = await request<{
    success: boolean;
    message: string;
    data: Attendant;
  }>("/attendants", {
    method: "POST",
    body: JSON.stringify(payload),
  });

  return response.data;
}

export async function deactivateAttendant(
  id: number
): Promise<void> {
  await request<{
    success: boolean;
    message: string;
  }>(`/attendants/${id}/deactivate`, {
    method: "PATCH",
  });
}

/* =========================
   AUTH
========================= */

export type UserRole =
  | "ADMIN"
  | "MANAGER"
  | "SUPERVISOR"
  | "ATTENDANT"
  | "ACCOUNTANT";

export interface AuthUser {
  id: number;
  fullName: string;
  email: string;
  role: UserRole;
  stationId: number | null;
}

interface AuthResult {
  token: string;
  user: AuthUser;
}

export async function getAuthStatus(): Promise<{ needsSetup: boolean }> {
  const response = await request<{
    success: boolean;
    data: { needsSetup: boolean };
  }>("/auth/status");

  return response.data;
}

export async function setupAdmin(payload: {
  fullName: string;
  email: string;
  password: string;
}): Promise<AuthResult> {
  const response = await request<{
    success: boolean;
    data: AuthResult;
  }>("/auth/setup", {
    method: "POST",
    body: JSON.stringify(payload),
  });

  return response.data;
}

export async function login(
  email: string,
  password: string
): Promise<AuthResult> {
  const response = await request<{
    success: boolean;
    data: AuthResult;
  }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });

  return response.data;
}

export async function getMe(): Promise<AuthUser> {
  const response = await request<{
    success: boolean;
    data: { user: AuthUser };
  }>("/auth/me");

  return response.data.user;
}

/* =========================
   STATION CONFIGURATION
========================= */

export interface ConfigFuelType {
  id: number;
  code: string;
  name: string;
  price: number;
}

export interface ConfigTank {
  id: number;
  number: number;
  name: string;
  fuelTypeId: number;
  fuelCode: string;
  capacityLitres: number;
  lowLevelPct: number;
  warningLevelPct: number;
}

export interface ConfigNozzle {
  id: number;
  number: number;
  name: string;
  fuelTypeId: number;
  fuelCode: string;
  tankId: number | null;
  tankNumber: number | null;
}

export interface ConfigPump {
  id: number;
  number: number;
  name: string;
  nozzles: ConfigNozzle[];
}

export interface StationInfo {
  id: number;
  name: string;
  brandName: string | null;
  code: string;
  location: string | null;
  phone: string | null;
  currency: string;
}

export interface StationConfig {
  setupComplete: boolean;
  station: StationInfo | null;
  fuelTypes: ConfigFuelType[];
  tanks: ConfigTank[];
  pumps: ConfigPump[];
}

export interface StationConfigPayload {
  station: {
    name: string;
    brandName: string;
    location: string;
    phone: string;
    currency: string;
  };
  fuelTypes: { code: string; name: string; price: number }[];
  tanks: {
    number: number;
    name: string;
    fuelCode: string;
    capacityLitres: number;
    lowLevelPct: number;
    warningLevelPct: number;
  }[];
  pumps: {
    number: number;
    name: string;
    nozzles: {
      number: number;
      name: string;
      fuelCode: string;
      tankNumber: number;
    }[];
  }[];
}

export async function getStationConfig(): Promise<StationConfig> {
  const response = await request<{
    success: boolean;
    data: StationConfig;
  }>("/config");

  return response.data;
}

export async function saveStationConfig(
  payload: StationConfigPayload
): Promise<StationConfig> {
  const response = await request<{
    success: boolean;
    data: StationConfig;
  }>("/config", {
    method: "PUT",
    body: JSON.stringify(payload),
  });

  return response.data;
}

/* =========================
   SHIFT READINGS
========================= */

export interface ShiftReadingNozzle {
  nozzleId: number;
  nozzleName: string;
  pumpId: number;
  pumpNumber: number;
  pumpName: string;
  tankId: number | null;
  fuelCode: string;
  fuelName: string;
  attendantId: number;
  attendantName: string;
  /** Closing reading of the shift before this one, if there was one */
  previousClosing: number | null;
  saved: boolean;
  opening: number | null;
  closing: number | null;
  testLitres: number;
  /** The price a saved reading was sold at, or today's price for a new one */
  unitPrice: number | null;
  litresSold: number | null;
  salesAmount: number | null;
}

export interface ShiftReadings {
  shift: {
    id: number;
    shiftDate: string;
    shiftType: Shift["shift_type"];
    status: Shift["status"];
  };
  nozzles: ShiftReadingNozzle[];
  unassignedNozzles: number;
}

export interface ReadingPayload {
  nozzleId: number;
  opening: number;
  closing: number;
  testLitres: number;
}

export async function getShiftReadings(shiftId: number): Promise<ShiftReadings> {
  const response = await request<{ success: boolean; data: ShiftReadings }>(
    `/shifts/${shiftId}/readings`
  );

  return response.data;
}

export async function saveShiftReadings(
  shiftId: number,
  readings: ReadingPayload[]
): Promise<ShiftReadings> {
  const response = await request<{ success: boolean; data: ShiftReadings }>(
    `/shifts/${shiftId}/readings`,
    { method: "PUT", body: JSON.stringify({ readings }) }
  );

  return response.data;
}

export interface DailySales {
  date: string;
  totalLitres: number;
  totalSales: number;
  byFuel: { code: string; name: string; litres: number; amount: number }[];
}

export async function getDailySales(
  stationId: number,
  date: string
): Promise<DailySales> {
  const response = await request<{ success: boolean; data: DailySales }>(
    `/shifts/sales/daily?stationId=${stationId}&date=${date}`
  );

  return response.data;
}
