import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { AppProvider, useApp } from "./context";
import { Landing } from "./pages/Landing";
import { AuthPage } from "./pages/Auth";
import { Onboarding } from "./pages/Onboarding";
import { Workspace } from "./pages/Workspace";
import { SharedTemplatePage } from "./pages/SharedTemplate";
import { LegalPage } from "./pages/Legal";

function Splash() {
  return (
    <div className="auth-wrap">
      <div className="brand" style={{ fontSize: 22 }}>
        <span className="brand-mark">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" fill="white" />
          </svg>
        </span>
        jolts
      </div>
    </div>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, authLoading } = useApp();
  const loc = useLocation();
  if (authLoading) return <Splash />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}

function RoutesView() {
  return (
    <>
      <div className="aurora" data-glisse-backdrop="" />
      <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/signup" element={<AuthPage mode="signup" />} />
      <Route path="/forgot" element={<AuthPage mode="forgot" />} />
      <Route path="/reset" element={<AuthPage mode="reset" />} />
      <Route path="/templates/:slug" element={<SharedTemplatePage />} />
      <Route path="/terms" element={<LegalPage kind="terms" />} />
      <Route path="/privacy" element={<LegalPage kind="privacy" />} />
      <Route
        path="/onboarding"
        element={
          <RequireAuth>
            <Onboarding />
          </RequireAuth>
        }
      />
      <Route
        path="/app/*"
        element={
          <RequireAuth>
            <Workspace />
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

export function App() {
  return (
    <AppProvider>
      <RoutesView />
    </AppProvider>
  );
}
