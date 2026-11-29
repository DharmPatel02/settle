import { NavLink, Route, Routes } from "react-router";
import { useSettings } from "./lib/settings";
import { AccountPage } from "./pages/AccountPage";
import { AccountsPage } from "./pages/AccountsPage";
import { DeadLettersPage } from "./pages/DeadLettersPage";
import { ReviewQueuePage } from "./pages/ReviewQueuePage";
import { SendMoneyPage } from "./pages/SendMoneyPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TransferLookupPage, TransferPage } from "./pages/TransferPage";

const links = [
  { to: "/", label: "Accounts" },
  { to: "/send", label: "Send money" },
  { to: "/transfers", label: "Transfers" },
  { to: "/admin/review", label: "Review queue" },
  { to: "/admin/dlq", label: "Dead letters" },
  { to: "/settings", label: "Settings" },
];

export function App() {
  const { apiKey } = useSettings();
  return (
    <div className="shell">
      <header className="topbar">
        <span className="brand">Settle</span>
        <nav>
          {links.map((link) => (
            <NavLink key={link.to} to={link.to} end={link.to === "/"}>
              {link.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main>
        {!apiKey && (
          <p className="notice">
            No API key set. Add one on the <NavLink to="/settings">Settings</NavLink> page.
          </p>
        )}
        <Routes>
          <Route path="/" element={<AccountsPage />} />
          <Route path="/accounts/:accountId" element={<AccountPage />} />
          <Route path="/send" element={<SendMoneyPage />} />
          <Route path="/transfers" element={<TransferLookupPage />} />
          <Route path="/transfers/:transferId" element={<TransferPage />} />
          <Route path="/admin/review" element={<ReviewQueuePage />} />
          <Route path="/admin/dlq" element={<DeadLettersPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}
