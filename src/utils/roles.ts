import type { UserRole } from "../api";

export const ROLE_LABEL: Record<UserRole, string> = {
  ADMIN: "Administrator",
  MANAGER: "Manager",
  SUPERVISOR: "Supervisor",
  ACCOUNTANT: "Accountant",
  ATTENDANT: "Attendant",
};

export const ROLE_ABOUT: Record<UserRole, string> = {
  ADMIN: "Everything, including all staff accounts and reopening closed shifts.",
  MANAGER: "Runs the station: setup, prices, closing shifts, reports, and staff below manager.",
  SUPERVISOR: "Opens shifts and enters readings, payments, expenses, deliveries and dips.",
  ACCOUNTANT: "Payments, expenses, customer accounts, bank deposits and reports.",
  ATTENDANT: "Can look but not change anything.",
};

/** A temporary password that is easy to read out and type: no 0/O or 1/l/I */
export function generateTemporaryPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const pick = (set: string) => {
    const n = new Uint32Array(1);
    crypto.getRandomValues(n);
    return set[n[0] % set.length];
  };
  return `${Array.from({ length: 4 }, () => pick(letters)).join("")}-${Array.from({ length: 4 }, () => pick(digits)).join("")}`;
}
