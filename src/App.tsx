import { Routes, Route } from "react-router-dom";
import AppLayout from "./layout/AppLayout";
import { Pages } from "./routes/pages";


export default function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>

        <Route
          path="/"
          element={<Pages.Dashboard />}
        />

        <Route
          path="/shift-assignment"
          element={<Pages.ShiftAssignment />}
        />

        <Route
          path="/daily-entry"
          element={<Pages.DailyEntry />}
        />

        <Route
          path="/payments"
          element={<Pages.PaymentSummary />}
        />

        <Route
          path="/cash-expenses"
          element={<Pages.CashExpenses />}
        />

        <Route
           path="/customer-accounts"
             element={<Pages.CustomerAccounts />}
          />

        <Route
          path="/shift-closing"
          element={<Pages.ShiftClosing />}
        />

        <Route
          path="/receipts"
          element={<Pages.Receipts />}
        />

        <Route
          path="/tank-management"
          element={<Pages.TankManagement />}
        />

        <Route
          path="/attendants"
          element={<Pages.Attendants />}
        />

        <Route
          path="/reports"
          element={<Pages.Reports />}
        />

        <Route
          path="/developer-tools"
          element={<Pages.DeveloperTools />}
        />

        <Route
          path="/settings"
          element={<Pages.Settings />}
        />

        <Route
          path="/users"
          element={<Pages.Users />}
        />

        <Route
          path="/account"
          element={<Pages.Account />}
        />

      </Route>
    </Routes>
  );
}