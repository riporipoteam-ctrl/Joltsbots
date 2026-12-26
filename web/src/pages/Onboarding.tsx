import { useMemo, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import { api } from "../lib/api";
import { useApp } from "../context";
import { Avatar, ErrorBanner } from "../ui";

export function Onboarding() {
  const { user, config, refreshMe, toast } = useApp();
  const nav = useNavigate();
  const [specialist, setSpecialist] = useState("researcher");
  const [second, setSecond] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const starters = useMemo(
    () => (config?.templates || []).filter((t) => t.slug !== "chief-of-staff"),
    [config],
  );

  if (user?.settings.onboarded) return <Navigate to="/app" replace />;

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.onboarding(specialist, second || undefined);
      await refreshMe();
      toast(`Team ready — ${res.mainJolt.name} + ${res.specialists.length} specialist${res.specialists.length === 1 ? "" : "s"}. +${res.bonusCredits} credits.`, "good");
      nav("/app", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap" style={{ alignItems: "start", paddingTop: "clamp(20px, 5vh, 56px)" }}>
      <div className="glass" style={{ width: "min(980px, 100%)", borderRadius: 26, padding: "clamp(18px, 3vw, 30px)", display: "grid", gap: 20 }}>
        <div className="row wrap" style={{ gap: 12 }}>
          <span className="brand-mark" style={{ width: 38, height: 38 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" fill="white" /></svg>
          </span>
          <div className="grow">
            <h1 style={{ margin: 0, fontSize: "clamp(22px, 3vw, 30px)", letterSpacing: "-0.025em" }}>Build your team in under a minute</h1>
            <p className="sub" style={{ margin: "4px 0 0" }}>
              We’ll create your main jolt — Chief of Staff — and a specialist you can message right away. You can add, rename or replace anyone later.
            </p>
          </div>
        </div>

        <ErrorBanner message={error} />

        <div className="setup-grid" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
          <div className="card" style={{ borderColor: "rgba(255,184,77,.35)" }}>
            <div className="row">
              <Avatar spec={{ type: "character", character: 0, color: "#7C5CFF", accent: "#38BDF8", accessory: "crown", seed: 11 }} size={52} isMain />
              <div className="grow">
                <div className="row"><strong style={{ fontSize: 16 }}>Chief of Staff</strong><span className="badge main">Main jolt</span></div>
                <div className="hint">
                  Your main jolt splits big tasks across specialists, commands their work, wakes their browsers, installs connectors/skills with your approval, and reports back as one summary.
                </div>
              </div>
              <Check size={18} color="var(--good)" />
            </div>
          </div>
        </div>

        <div>
          <div className="label" style={{ marginBottom: 8 }}>Pick your first specialist</div>
          <div className="grid-cards" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))" }}>
            {starters.map((t) => (
              <button
                key={t.slug}
                type="button"
                className={`radio-card ${specialist === t.slug ? "on" : ""}`}
                onClick={() => setSpecialist(t.slug)}
              >
                <div className="row" style={{ gap: 9 }}>
                  <Avatar spec={t.avatar} size={34} />
                  <strong>{t.name}</strong>
                  {specialist === t.slug && <Check size={17} color="var(--accent-2)" style={{ marginLeft: "auto" }} />}
                </div>
                <span>{t.description}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="label" style={{ marginBottom: 8 }}>Add a second specialist <span className="muted">(optional)</span></div>
          <div className="grid-cards" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))" }}>
            {starters.filter((t) => t.slug !== specialist).map((t) => (
              <button
                key={t.slug}
                type="button"
                className={`radio-card ${second === t.slug ? "on" : ""}`}
                onClick={() => setSecond(second === t.slug ? "" : t.slug)}
              >
                <div className="row" style={{ gap: 9 }}>
                  <Avatar spec={t.avatar} size={30} />
                  <strong>{t.name}</strong>
                </div>
                <span>{t.description}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="row wrap" style={{ gap: 10 }}>
          <button className="btn primary lg" onClick={finish} disabled={busy || !specialist}>
            {busy ? "Building your team…" : "Create my team"} {!busy && <ArrowRight size={17} />}
          </button>
          <span className="hint"><Sparkles size={13} style={{ verticalAlign: -2 }} /> You’ll earn +10 onboarding credits. S1 is free forever; no card is ever needed.</span>
        </div>
      </div>
    </div>
  );
}
