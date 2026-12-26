import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";

export function LegalPage({ kind }: { kind: "terms" | "privacy" }) {
  const terms = kind === "terms";
  return (
    <div className="auth-wrap" style={{ alignItems: "start", paddingTop: 32 }}>
      <div className="glass" style={{ width: "min(820px, 100%)", borderRadius: 24, padding: "clamp(18px, 3vw, 30px)", display: "grid", gap: 14 }}>
        <Link to="/" className="brand" style={{ fontSize: 18 }}>
          <span className="brand-mark">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" fill="white" /></svg>
          </span>
          jolts
        </Link>
        <h1 style={{ margin: 0, fontSize: 28, letterSpacing: "-0.025em" }}>{terms ? "Terms of Service" : "Privacy Policy"}</h1>
        <p className="hint" style={{ margin: 0 }}>Plain-language summary for this self-hosted build. The operator of this server is responsible for its deployment and data.</p>

        {terms ? (
          <>
            <div className="card"><div className="card-title">Using jolts</div><p className="sub" style={{ margin: 0 }}>jolts is an AI teammate workspace. You are responsible for the requests you give your jolts and for reviewing their output before relying on it. AI output can be wrong; approvals exist so sensitive actions wait for you.</p></div>
            <div className="card"><div className="card-title">Free access, no payment</div><p className="sub" style={{ margin: 0 }}>S1 is free. S2 unlocks only through invites and earned credits. No card, PayPal, or paid subscription exists in this product. Usage caps, fair queues and model fallbacks apply and are shown in the app.</p></div>
            <div className="card"><div className="card-title">Acceptable use</div><p className="sub" style={{ margin: 0 }}>Do not use jolts to access accounts you do not own, to abuse third-party services or quotas, to create multiple accounts to farm rewards, or to break the law. The operator can suspend accounts and adjust limits or disable features to protect the service.</p></div>
            <div className="card"><div className="card-title">Third-party tools and websites</div><p className="sub" style={{ margin: 0 }}>Your jolts connect to third-party services with your permission. Their terms and limits also apply. Each jolt’s browser is isolated, and sensitive actions require approval unless you change the standing rules for that jolt.</p></div>
            <div className="card"><div className="card-title">Availability</div><p className="sub" style={{ margin: 0 }}>Runs on a self-hosted server and free-tier model providers. There is no uptime guarantee. Scheduled routines run while the server is up; missed windows run once after a restart.</p></div>
          </>
        ) : (
          <>
            <div className="card"><div className="card-title">What we store</div><p className="sub" style={{ margin: 0 }}>Your account email, name, password hash (scrypt), jolts, chats, messages, tasks, routines, memories, Library files, coding projects, credits, invites, usage records and audit entries. Connector tokens are encrypted at rest with AES-256-GCM. Passwords are never stored in plain text.</p></div>
            <div className="card"><div className="card-title">What jolts can access</div><p className="sub" style={{ margin: 0 }}>A jolt can read the messages, memories, files and connectors of its own account and only the tools you install. Each jolt has a separate browser profile directory with its own cookies and downloads. One jolt cannot read another’s profile or files through the app.</p></div>
            <div className="card"><div className="card-title">Third-party processing</div><p className="sub" style={{ margin: 0 }}>Task prompts and relevant context are sent to the model provider that answers (for example Gemini, Groq, OpenRouter or Pollinations). Connector actions go to the connected service. Verify the operator’s configured providers and their policies before sending sensitive data.</p></div>
            <div className="card"><div className="card-title">Your controls</div><p className="sub" style={{ margin: 0 }}>You can edit or delete memories, delete jolts, files and projects, revoke connectors, export all your account data as JSON, and delete your account with your password. Deletion removes your records and isolated browser profiles from this server.</p></div>
            <div className="card"><div className="card-title">Self-hosted note</div><p className="sub" style={{ margin: 0 }}>This build stores state on the server running it. Data is not sent to the software author. The server operator determines retention, backups and access controls.</p></div>
          </>
        )}

        <div className="row">
          <Link to="/" className="btn sm"><ArrowLeft size={14} /> Back</Link>
          <Link to={terms ? "/privacy" : "/terms"} className="btn sm ghost">{terms ? "Privacy Policy" : "Terms of Service"}</Link>
        </div>
      </div>
    </div>
  );
}
