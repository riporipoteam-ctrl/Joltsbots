import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Shield, Sparkles } from "lucide-react";
import { api, ApiError, setToken } from "../lib/api";
import { useApp } from "../context";
import { ErrorBanner, InfoBanner } from "../ui";

type Mode = "login" | "signup" | "forgot" | "reset";

export function AuthPage({ mode }: { mode: Mode }) {
  const { setUser, config, toast } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const [params] = useSearchParams();
  const next = params.get("next") || "/app";
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [inviteCode, setInviteCode] = useState(params.get("invite") || "");
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [resetToken, setResetToken] = useState(params.get("token") || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const title =
    mode === "login" ? "Welcome back" :
    mode === "signup" ? "Create your jolts account" :
    mode === "forgot" ? "Reset your password" : "Set a new password";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (mode === "login") {
        const res = await api.login({ email, password });
        setToken(res.token);
        setUser(res.user);
        toast(`Welcome back, ${res.user.name}.`, "good");
        nav(res.user.settings.onboarded ? next : "/onboarding", { replace: true });
      } else if (mode === "signup") {
        if (!acceptTerms) throw new ApiError(400, "Accept the Terms and Privacy Policy to continue.");
        if (password.length < 8) throw new ApiError(400, "Password must be at least 8 characters.");
        const res = await api.signup({ email, name, password, inviteCode: inviteCode.trim() || undefined, acceptTerms });
        setToken(res.token);
        setUser(res.user);
        toast("Account created — let’s build your team.", "good");
        nav("/onboarding", { replace: true });
      } else if (mode === "forgot") {
        const res = await api.forgot(email);
        setInfo(res.message + (res.resetToken ? ` Reset token: ${res.resetToken}` : ""));
        if (res.resetToken) setResetToken(res.resetToken);
      } else {
        if (password.length < 8) throw new ApiError(400, "Password must be at least 8 characters.");
        if (password !== confirm) throw new ApiError(400, "The two passwords do not match.");
        await api.reset(resetToken.trim(), password);
        toast("Password updated. Sign in with the new password.", "good");
        nav("/login", { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card glass">
        <Link to="/" className="brand" style={{ fontSize: 18 }}>
          <span className="brand-mark">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" fill="white" /></svg>
          </span>
          jolts
        </Link>
        <div>
          <h1>{title}</h1>
          <p className="sub" style={{ marginTop: 6 }}>
            {mode === "login" && "Sign in to your jolts, chats, routines and Library."}
            {mode === "signup" && "Free S1 access, no card ever. Invite friends or earn credits for S2."}
            {mode === "forgot" && "Enter your account email. If email delivery is not configured on this server, we’ll show a reset token instead."}
            {mode === "reset" && "Paste your reset token and choose a new password (8+ characters)."}
          </p>
        </div>

        {config?.announcement && mode === "signup" && <InfoBanner>{config.announcement}</InfoBanner>}
        {config?.maintenance && <div className="warn-banner">The operator has turned on maintenance mode. Some features may be paused.</div>}
        <ErrorBanner message={error} />
        {info && <InfoBanner>{info}</InfoBanner>}

        <form className="col" style={{ gap: 12 }} onSubmit={submit}>
          {mode === "signup" && (
            <div className="field">
              <label htmlFor="name">Your name</label>
              <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex" autoComplete="name" required />
            </div>
          )}
          {mode !== "reset" && (
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required />
            </div>
          )}
          {mode !== "forgot" && (
            <div className="field">
              <label htmlFor="password">{mode === "reset" ? "New password" : "Password"}</label>
              <input id="password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={8} />
            </div>
          )}
          {mode === "reset" && (
            <>
              <div className="field">
                <label htmlFor="token">Reset token</label>
                <input id="token" className="input mono" value={resetToken} onChange={(e) => setResetToken(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="confirm">Confirm new password</label>
                <input id="confirm" className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={8} />
              </div>
            </>
          )}
          {mode === "signup" && (
            <>
              <div className="field">
                <label htmlFor="invite">Invite code <span className="muted">(optional)</span></label>
                <input id="invite" className="input mono" value={inviteCode} onChange={(e) => setInviteCode(e.target.value.toUpperCase())} placeholder="ABCD2345" />
                <div className="hint">A valid invite rewards the person who invited you and gives you 10 bonus credits.</div>
              </div>
              <label className="checkbox-row">
                <input type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} />
                <span>
                  I agree to the <Link to="/terms" style={{ textDecoration: "underline" }}>Terms</Link> and{" "}
                  <Link to="/privacy" style={{ textDecoration: "underline" }}>Privacy Policy</Link>. No card or payment is ever required.
                </span>
              </label>
            </>
          )}
          <button className="btn primary lg" type="submit" disabled={busy}>
            {busy ? "Working…" : mode === "login" ? "Sign in" : mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link / show token" : "Update password"}
            {!busy && <ArrowRight size={16} />}
          </button>
        </form>

        <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          {mode === "login" && (
            <>
              <Link to="/signup" className="btn ghost sm">New here? Create an account</Link>
              <Link to="/forgot" className="btn ghost sm">Forgot password?</Link>
            </>
          )}
          {mode === "signup" && <Link to="/login" className="btn ghost sm">Already have an account? Sign in</Link>}
          {(mode === "forgot" || mode === "reset") && (
            <Link to="/login" className="btn ghost sm"><ArrowLeft size={14} /> Back to sign in</Link>
          )}
        </div>

        <div className="trust-row" style={{ marginTop: 0 }}>
          <span><Shield size={14} /> No card or PayPal</span>
          <span><Sparkles size={14} /> S1 free for everyone</span>
        </div>
      </div>
    </div>
  );
}
