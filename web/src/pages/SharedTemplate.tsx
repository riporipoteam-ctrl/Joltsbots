import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Layers } from "lucide-react";
import { api, type AvatarSpec, type Effort } from "../lib/api";
import { useApp } from "../context";
import { Avatar, ErrorBanner } from "../ui";

interface TemplateInfo {
  slug: string;
  name: string;
  role: string;
  description: string;
  effort: Effort;
  avatar: AvatarSpec;
  skills: string[];
  shared: boolean;
}

export function SharedTemplatePage() {
  const { slug = "" } = useParams();
  const { user, toast } = useApp();
  const nav = useNavigate();
  const [tpl, setTpl] = useState<TemplateInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api.templates();
        const found = [...res.starters, ...res.shared].find((t) => t.slug === slug);
        if (alive) setTpl((found as TemplateInfo) || null);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [slug]);

  async function copyTemplate() {
    if (!tpl) return;
    if (!user) {
      nav(`/signup?next=${encodeURIComponent(`/templates/${encodeURIComponent(slug)}`)}`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.createJolt({ templateSlug: tpl.slug, name: tpl.name, role: tpl.role, effortDefault: tpl.effort, avatar: tpl.avatar });
      toast(`Copied “${tpl.name}” into your team. Connect your own tools next.`, "good");
      nav("/app");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card glass" style={{ width: "min(560px, 100%)" }}>
        <Link to="/" className="brand" style={{ fontSize: 18 }}>
          <span className="brand-mark">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" fill="white" /></svg>
          </span>
          jolts
        </Link>
        <ErrorBanner message={error} />
        {loading ? (
          <div className="hint">Loading template…</div>
        ) : !tpl ? (
          <div className="empty-state">
            <h3>Template not found</h3>
            <p>This shared template may have been removed or its link is incomplete.</p>
            <Link to="/" className="btn">Back to jolts</Link>
          </div>
        ) : (
          <>
            <div className="row" style={{ gap: 12 }}>
              <Avatar spec={tpl.avatar} size={56} isMain={tpl.name.toLowerCase().includes("chief")} />
              <div>
                <h1 style={{ margin: 0 }}>{tpl.name}</h1>
                <div className="hint">{tpl.role} · default effort {tpl.effort}</div>
              </div>
            </div>
            <p className="sub">{tpl.description}</p>
            <div className="card">
              <div className="card-title">Included skill packs</div>
              <div className="chips">
                {tpl.skills.length ? tpl.skills.map((s) => <span key={s} className="chip perm">{s.replace(/-/g, " ")}</span>) : <span className="hint">No skill packs included.</span>}
              </div>
              <div className="hint"><Layers size={13} style={{ verticalAlign: -2 }} /> Private memory, secrets, logins and files are stripped. You connect your own tools after copying.</div>
            </div>
            <button className="btn primary lg" onClick={copyTemplate} disabled={busy}>
              {busy ? "Copying…" : user ? "Copy into my team" : "Sign up to copy"} {!busy && <ArrowRight size={16} />}
            </button>
            {user && <Link to="/app" className="btn ghost sm">Back to app</Link>}
          </>
        )}
      </div>
    </div>
  );
}
