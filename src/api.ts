// The app talks to the server on the same address it was opened from, so it works
// the same from this computer, a phone on the station Wi-Fi, or a cloud address.
// (In development Vite passes /api on to the backend; see vite.config.ts.)
// Set VITE_API_URL only when the backend lives somewhere else.
const API_BASE_URL = import.meta.env.VITE_API_URL || "/api";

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
      "Cannot reach the server. Check your internet or Wi-Fi connection and try again.",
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
  /** Signed in with a temporary password and must choose their own first */
  mustChangePassword: boolean;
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

/* =========================
   SHIFT MONEY: PAYMENTS, EXPENSES, CLOSING, DEPOSITS
========================= */

export interface AttendantMoney {
  cash: number;
  momo: number;
  card: number;
  coupon: number;
  credit: number;
}

export interface AttendantReconciliation {
  attendantId: number;
  name: string;
  nozzles: { name: string; litres: number; amount: number }[];
  expected: number;
  payments: AttendantMoney;
  paymentsEntered: boolean;
  handedIn: number;
  attendantExpenses: number;
  accounted: number;
  /** Negative = short, positive = over */
  variance: number;
}

export type ExpensePaidFrom = "OFFICE_CASH" | "ATTENDANT_CASH";

export interface ShiftExpense {
  id: number;
  description: string;
  amount: number;
  paidFrom: ExpensePaidFrom;
  attendantId: number | null;
  attendantName: string | null;
  category: string;
  notes: string;
  approvedBy: string | null;
  createdAt: string;
}

export interface BankDeposit {
  id: number;
  depositDate: string;
  amount: number;
  bankName: string;
  slipNumber: string;
  recordedBy: string | null;
}

export interface Reconciliation {
  shift: ShiftReadings["shift"];
  readings: { assigned: number; entered: number };
  attendants: AttendantReconciliation[];
  totals: AttendantMoney & {
    expected: number;
    attendantExpenses: number;
    officeExpenses: number;
    accounted: number;
    variance: number;
    /** Account customers paying off their balance during the shift */
    customerCash: number;
    customerOther: number;
    /** Cash that should be in the box: attendant cash + customer cash, less office expenses */
    expectedCash: number;
  };
  expenses: ShiftExpense[];
  closing: null | {
    closedAt: string;
    closedBy: string | null;
    expectedSales: number;
    variance: number;
    expectedCash: number;
    cashCounted: number;
    cashDifference: number;
    notes: string;
  };
  deposits: BankDeposit[];
}

type RecResponse = { success: boolean; data: Reconciliation };

export async function getReconciliation(shiftId: number): Promise<Reconciliation> {
  return (await request<RecResponse>(`/shifts/${shiftId}/reconciliation`)).data;
}

export async function saveShiftPayments(
  shiftId: number,
  payments: (AttendantMoney & { attendantId: number })[]
): Promise<Reconciliation> {
  return (
    await request<RecResponse>(`/shifts/${shiftId}/payments`, {
      method: "PUT",
      body: JSON.stringify({ payments }),
    })
  ).data;
}

export const EXPENSE_CATEGORIES = [
  "Refreshments",
  "Cleaning",
  "Station Supplies",
  "Repairs",
  "Transport",
  "Utilities",
  "Other",
];

export async function addShiftExpense(
  shiftId: number,
  expense: {
    description: string;
    amount: number;
    category: string;
    paidFrom: ExpensePaidFrom;
    attendantId: number | null;
    notes: string;
  }
): Promise<Reconciliation> {
  return (
    await request<RecResponse>(`/shifts/${shiftId}/expenses`, {
      method: "POST",
      body: JSON.stringify(expense),
    })
  ).data;
}

export async function deleteShiftExpense(shiftId: number, expenseId: number): Promise<Reconciliation> {
  return (await request<RecResponse>(`/shifts/${shiftId}/expenses/${expenseId}`, { method: "DELETE" })).data;
}

export async function closeShift(shiftId: number, cashCounted: number, notes: string): Promise<Reconciliation> {
  return (
    await request<RecResponse>(`/shifts/${shiftId}/close`, {
      method: "POST",
      body: JSON.stringify({ cashCounted, notes }),
    })
  ).data;
}

export async function reopenShift(shiftId: number): Promise<Reconciliation> {
  return (await request<RecResponse>(`/shifts/${shiftId}/reopen`, { method: "POST" })).data;
}

export async function addBankDeposit(
  shiftId: number,
  deposit: { depositDate: string; amount: number; bankName: string; slipNumber: string }
): Promise<Reconciliation> {
  return (
    await request<RecResponse>(`/shifts/${shiftId}/deposits`, {
      method: "POST",
      body: JSON.stringify(deposit),
    })
  ).data;
}

export async function deleteBankDeposit(shiftId: number, depositId: number): Promise<Reconciliation> {
  return (await request<RecResponse>(`/shifts/${shiftId}/deposits/${depositId}`, { method: "DELETE" })).data;
}

/* =========================
   TANKS AND DELIVERIES
========================= */

export interface ShiftTank {
  tankId: number;
  name: string;
  fuelCode: string;
  fuelName: string;
  capacityLitres: number;
  lowLevelPct: number;
  warningLevelPct: number;
  /** Dip at the end of the shift before this one, if there was one */
  previousDip: number | null;
  saved: boolean;
  opening: number | null;
  received: number;
  sold: number;
  expected: number | null;
  dip: number | null;
  /** Negative = less in the tank than the books say */
  variance: number | null;
}

export interface ShiftTanks {
  shift: ShiftReadings["shift"];
  readingsComplete: boolean;
  tanks: ShiftTank[];
}

export async function getShiftTanks(shiftId: number): Promise<ShiftTanks> {
  return (await request<{ success: boolean; data: ShiftTanks }>(`/shifts/${shiftId}/tanks`)).data;
}

export async function saveShiftTanks(
  shiftId: number,
  dips: { tankId: number; opening: number; dip: number }[]
): Promise<ShiftTanks> {
  return (
    await request<{ success: boolean; data: ShiftTanks }>(`/shifts/${shiftId}/tanks`, {
      method: "PUT",
      body: JSON.stringify({ dips }),
    })
  ).data;
}

export interface DeliveryItem {
  tankId: number;
  tankName: string;
  fuelName: string;
  litresOrdered: number | null;
  litresReceived: number;
  /** Negative = the station got less than the waybill says */
  shortage: number | null;
  costPerLitre: number;
  totalCost: number;
}

export interface Delivery {
  id: number;
  supplierName: string;
  waybillNumber: string;
  vehicleNumber: string;
  driverName: string;
  notes: string;
  receivedAt: string;
  totalCost: number;
  recordedBy: string | null;
  items: DeliveryItem[];
}

export interface DeliveryPayload {
  supplierName: string;
  waybillNumber: string;
  receivedAt: string;
  vehicleNumber: string;
  driverName: string;
  notes: string;
  items: { tankId: number; litresOrdered: number; litresReceived: number; costPerLitre: number }[];
}

type DeliveriesResponse = { success: boolean; data: Delivery[] };

export async function getDeliveries(shiftId: number): Promise<Delivery[]> {
  return (await request<DeliveriesResponse>(`/shifts/${shiftId}/deliveries`)).data;
}

export async function addDelivery(shiftId: number, delivery: DeliveryPayload): Promise<Delivery[]> {
  return (
    await request<DeliveriesResponse>(`/shifts/${shiftId}/deliveries`, {
      method: "POST",
      body: JSON.stringify(delivery),
    })
  ).data;
}

export async function deleteDelivery(shiftId: number, deliveryId: number): Promise<Delivery[]> {
  return (await request<DeliveriesResponse>(`/shifts/${shiftId}/deliveries/${deliveryId}`, { method: "DELETE" })).data;
}

export interface TankLevel {
  tankId: number;
  litres: number;
  shiftDate: string;
  shiftType: Shift["shift_type"];
}

export async function getTankLevels(stationId: number): Promise<TankLevel[]> {
  return (await request<{ success: boolean; data: TankLevel[] }>(`/shifts/tank-levels?stationId=${stationId}`)).data;
}

/* =========================
   CREDIT CUSTOMERS
========================= */

export interface Customer {
  id: number;
  code: string;
  name: string;
  phone: string;
  creditLimit: number;
  active: boolean;
  balance: number;
  available: number;
  overLimit: boolean;
  lastActivity: string | null;
}

export interface CustomerInput {
  name: string;
  code: string;
  phone: string;
  creditLimit: number;
  active: boolean;
}

export interface StatementEntry {
  kind: "SALE" | "PAYMENT";
  id: number;
  at: string;
  description: string;
  charge: number;
  payment: number;
  balance: number;
  editable: boolean;
  shiftId: number | null;
}

export interface CustomerStatement {
  customer: Customer;
  entries: StatementEntry[];
}

export type CustomerPaymentMethod = "CASH" | "MOMO" | "CARD" | "BANK_TRANSFER";

type StatementResponse = { success: boolean; data: CustomerStatement };

export async function getCustomers(stationId: number): Promise<Customer[]> {
  return (await request<{ success: boolean; data: Customer[] }>(`/customers?stationId=${stationId}`)).data;
}

export async function createCustomer(stationId: number, input: CustomerInput): Promise<CustomerStatement> {
  return (
    await request<StatementResponse>("/customers", {
      method: "POST",
      body: JSON.stringify({ stationId, ...input }),
    })
  ).data;
}

export async function updateCustomer(id: number, input: CustomerInput): Promise<CustomerStatement> {
  return (await request<StatementResponse>(`/customers/${id}`, { method: "PUT", body: JSON.stringify(input) })).data;
}

export async function getCustomerStatement(id: number): Promise<CustomerStatement> {
  return (await request<StatementResponse>(`/customers/${id}/statement`)).data;
}

export async function receiveCustomerPayment(
  id: number,
  payment: { amount: number; method: CustomerPaymentMethod; reference: string; shiftId: number | null }
): Promise<CustomerStatement> {
  return (
    await request<StatementResponse>(`/customers/${id}/payments`, {
      method: "POST",
      body: JSON.stringify(payment),
    })
  ).data;
}

export async function deleteCustomerPayment(id: number, paymentId: number): Promise<CustomerStatement> {
  return (await request<StatementResponse>(`/customers/${id}/payments/${paymentId}`, { method: "DELETE" })).data;
}

export interface CreditSale {
  id: number;
  customerId: number;
  customerName: string;
  attendantId: number | null;
  attendantName: string | null;
  fuelCode: string;
  fuelName: string;
  litres: number;
  unitPrice: number;
  amount: number;
  vehicleNumber: string;
  slipNumber: string;
  /** Set when a manager allowed the sale past the customer's limit */
  overLimitApprovedBy: string | null;
}

export interface CreditSalePayload {
  customerId: number;
  attendantId: number;
  fuelCode: string;
  litres: number;
  vehicleNumber: string;
  slipNumber: string;
  allowOverLimit?: boolean;
}

type CreditSalesResponse = { success: boolean; data: CreditSale[] };

export async function getCreditSales(shiftId: number): Promise<CreditSale[]> {
  return (await request<CreditSalesResponse>(`/shifts/${shiftId}/credit-sales`)).data;
}

export async function addCreditSale(shiftId: number, sale: CreditSalePayload): Promise<CreditSale[]> {
  return (
    await request<CreditSalesResponse>(`/shifts/${shiftId}/credit-sales`, {
      method: "POST",
      body: JSON.stringify(sale),
    })
  ).data;
}

export async function deleteCreditSale(shiftId: number, saleId: number): Promise<CreditSale[]> {
  return (await request<CreditSalesResponse>(`/shifts/${shiftId}/credit-sales/${saleId}`, { method: "DELETE" })).data;
}

/* =========================
   REPORTS
========================= */

export type ReportColumnType = "text" | "money" | "litres" | "number" | "date" | "percent";
type ReportCell = string | number | null;

export interface ReportColumn {
  key: string;
  label: string;
  type: ReportColumnType;
}

export type ReportSection =
  | {
      kind: "table";
      title: string;
      note?: string;
      columns: ReportColumn[];
      rows: Record<string, ReportCell>[];
      totals?: Record<string, ReportCell>;
    }
  | {
      kind: "pairs";
      title: string;
      items: { label: string; value: ReportCell; type: ReportColumnType }[];
    };

export interface Report {
  title: string;
  subtitle: string;
  sections: ReportSection[];
}

export async function getRangeReport(type: string, stationId: number, from: string, to: string): Promise<Report> {
  return (
    await request<{ success: boolean; data: Report }>(
      `/reports/${type}?stationId=${stationId}&from=${from}&to=${to}`
    )
  ).data;
}

export async function getShiftReport(shiftId: number): Promise<Report> {
  return (await request<{ success: boolean; data: Report }>(`/reports/shift/${shiftId}`)).data;
}

export async function changeOwnPassword(currentPassword: string, newPassword: string): Promise<AuthResult> {
  const response = await request<{ success: boolean; data: AuthResult }>("/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });

  return response.data;
}

/* =========================
   STAFF ACCOUNTS
========================= */

export interface StaffUser {
  id: number;
  fullName: string;
  email: string;
  role: UserRole;
  active: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface StaffUserInput {
  fullName: string;
  email: string;
  role: UserRole;
}

export async function getUsers(): Promise<{ users: StaffUser[]; assignableRoles: UserRole[] }> {
  return (await request<{ success: boolean; data: { users: StaffUser[]; assignableRoles: UserRole[] } }>("/users")).data;
}

export async function createUser(input: StaffUserInput & { password: string }): Promise<StaffUser> {
  return (await request<{ success: boolean; data: StaffUser }>("/users", { method: "POST", body: JSON.stringify(input) })).data;
}

export async function updateUser(id: number, input: StaffUserInput & { active: boolean }): Promise<StaffUser> {
  return (await request<{ success: boolean; data: StaffUser }>(`/users/${id}`, { method: "PUT", body: JSON.stringify(input) })).data;
}

export async function resetUserPassword(id: number, password: string): Promise<StaffUser> {
  return (
    await request<{ success: boolean; data: StaffUser }>(`/users/${id}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ password }),
    })
  ).data;
}

/* ---------- search box ---------- */

export interface SearchHit {
  id: number;
  title: string;
  detail: string;
}

export interface SearchResults {
  customers: SearchHit[];
  attendants: SearchHit[];
  users: SearchHit[];
  shifts: SearchHit[];
  deliveries: SearchHit[];
}

export async function searchStation(stationId: number, q: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ stationId: String(stationId), q });
  const res = await request<{ data: SearchResults }>(`/search?${params}`, { signal });
  return res.data;
}

/* ---------- bell alerts ---------- */

export type AlertSeverity = "danger" | "warning" | "info";

type AlertBase = { id: string; severity: AlertSeverity; link: string; sortKey: string };
type ShiftRef = { shiftId: number; shiftDate: string; shiftType: Shift["shift_type"] };

export type StationAlert = AlertBase &
  (
    | { kind: "tank-level"; level: "low" | "warning"; tankId: number; tank: string; pct: number; litres: number; capacity: number; shiftDate: string; shiftType: Shift["shift_type"] }
    | ({ kind: "shift-left-open" } & ShiftRef)
    | ({ kind: "readings-missing"; entered: number; assigned: number } & ShiftRef)
    | ({ kind: "attendant-short"; attendant: string; amount: number } & ShiftRef)
    | ({ kind: "cash-short"; amount: number } & ShiftRef)
    | ({ kind: "tank-loss"; tank: string; litres: number; pct: number } & ShiftRef)
    | { kind: "over-credit-limit"; customerId: number; customer: string; balance: number; limit: number }
  );

/** today = this device's own date, so "left open from an earlier day" matches the clock on the wall */
export async function getStationAlerts(stationId: number, today: string) {
  const params = new URLSearchParams({ stationId: String(stationId), today });
  const res = await request<{ data: StationAlert[] }>(`/notifications?${params}`);
  return res.data;
}
