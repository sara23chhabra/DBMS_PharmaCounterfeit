import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import "@xyflow/react/dist/style.css";
import "./styles.css";
import { IntegrityProvider, SessionProvider, ToastProvider } from "./context";
import TopBar from "./components/TopBar";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import SupplyChain from "./pages/SupplyChain";
import Ledger from "./pages/Ledger";
import Verify from "./pages/Verify";

function App() {
  return (
    <div className="app">
      <TopBar />
      <main className="page">
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/supply-chain" element={<SupplyChain />} />
          <Route path="/ledger" element={<Ledger />} />
          <Route path="/verify" element={<Verify />} />
          <Route path="*" element={<div className="wrap"><h1>Page not found</h1><p className="muted" style={{ marginTop: 12 }}>Use the links at the top to find your way.</p></div>} />
        </Routes>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <IntegrityProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </IntegrityProvider>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>
);
