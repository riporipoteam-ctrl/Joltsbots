import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Switch } from "glisse";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Check,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Gift,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import {
  api,
  setToken,
  type Effort,
  type Jolt,
  type Me,
  type TaskView,
} from "../lib/api";
import { useApp } from "../context";
import { Avatar, Confirm, EffortControl, ErrorBanner, InfoBanner, Modal, Spinner, copyToClipboard } from "../ui";

export function Dashboard({ sub, jolts, refreshLists }: { sub: string; jolts: Jolt[]; refreshLists: () => Promise<void> }) {
  switch (sub) {
    case "invites": return <InvitesPage />;
    case "usage": return <UsagePage jolts={jolts} />;
    case "templates": return <TemplatesPage jolts={jolts} refreshLists={refreshLists} />;
    case "memory": return <MemoryPage jolts={jolts} />;
    case "activity": return <ActivityPage />;
    case "settings": return <SettingsPage jolts={jolts} />;
    case "admin": return <AdminPage />;
    default:
      return (
        <div className="page">
          <div className="page-inner">
            <div className="empty-state"><h3>Page not found</h3><p>That section doesn’t exist. Pick one from the sidebar.</p><Link to="/app" className="btn">Back to chats</Link></div>
          </div>
        </div>
      );
  }
}

// ---------------------------------------------------------------------------
// Invites, credits and S2
// ---------------------------------------------------------------------------
interface InviteData {
  inviteCode: string;
  invites: { id: string; code?: string; status: string; invitedName?: string; createdAt: number; rewardDays?: number; rewardCredits?: number; reason?: string }[];
  economy: { inviteRewardDays: number; invitesPerReward: number; creditsPerS2Day: number; dailyCreditReward: number; maxInvitesPerDay: number; signupCredits: number };
  s2Until: number;
  credits: number;
  creditHistory: { id: string; delta: number; reason: string; balance: number; at: number; kind: string }[];
  inviteUrl: string;
  dailyRewardAvailable: boolean;
}

function InvitesPage() {
  const { user, refreshMe, toast } = useApp();
  const [data, setData] = useState<InviteData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [days, setDays] = useState(7);
  const [inviteInput, setInviteInput] = useState("");
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.invites();
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const fullUrl = data ? `${window.location.origin}${data.inviteUrl.startsWith("http") ? new URL(data.inviteUrl).pathname + new URL(data.inviteUrl).search : data.inviteUrl}` : "";
  const s2Active = Boolean(data && data.s2Until > Date.now());
  const cost = data ? days * data.economy.creditsPerS2Day : 0;

  async function claim() {
    setBusy("daily");
    try {
      const res = await api.claimDaily();
      toast(`+${res.amount} credits claimed. Balance: ${res.credits}.`, "good");
      await Promise.all([load(), refreshMe()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  }

  async function redeem() {
    setBusy("s2");
    try {
      const res = await api.redeemS2(days);
      toast(`S2 unlocked for ${res.days} day(s) for ${res.cost} credits.`, "good");
      await Promise.all([load(), refreshMe()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  }

  async function redeemInvite() {
    if (!inviteInput.trim()) return;
    setBusy("invite");
    try {
      const res = await api.redeemInvite(inviteInput.trim());
      toast(`Invite applied. Balance: ${res.credits} credits.`, "good");
      setInviteInput("");
      await Promise.all([load(), refreshMe()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  }

  async function copy(text: string) {
    const ok = await copyToClipboard(text);
    setCopied(ok);
    if (ok) toast("Invite link copied.", "good");
    window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="page">
      <div className="page-inner">
        <h1>Invites &amp; credits</h1>
        <p className="sub">S2 is never bought with money. Unlock it by inviting friends who sign up through your link, or by earning credits from the daily reward, onboarding and tasks — then spending credits on S2 days.</p>
        <ErrorBanner message={error} />
        {loading ? <div className="empty-state"><Spinner label="Loading invites" /></div> : data && (
          <>
            <div className="stat-row">
              <div className="stat glass"><div className="n">{data.credits}</div><div className="l">Credits</div></div>
              <div className="stat glass"><div className="n">{user?.tier === "s2" ? "S2" : "S1"}</div><div className="l">Current tier</div></div>
              <div className="stat glass"><div className="n">{s2Active ? new Date(data.s2Until).toLocaleDateString() : "—"}</div><div className="l">S2 active until</div></div>
              <div className="stat glass"><div className="n">{data.invites.filter((i) => i.status === "rewarded").length}</div><div className="l">Rewarded invites</div></div>
            </div>

            <div className="two-col">
              <div className="glass card">
                <div className="card-title">Your invite link</div>
                <div className="invite-box">
                  <div className="invite-link">{fullUrl || data.inviteUrl}</div>
                  <button className="btn primary" onClick={() => void copy(fullUrl || data.inviteUrl)}>{copied ? <Check size={14} /> : <Copy size={14} />} Copy</button>
                </div>
                <div className="hint">Invite code: <span className="mono">{data.inviteCode}</span></div>
                <div className="hint">
                  Every {data.economy.invitesPerReward} successful invite earns {data.economy.inviteRewardDays} S2 day(s) plus bonus credits (capped at {data.economy.maxInvitesPerDay} rewarded invites/day). Anti-abuse: distinct email, distinct network, account age under 7 days, no self-invites.
                </div>
              </div>
              <div className="glass card">
                <div className="card-title">Daily reward &amp; invite code</div>
                <div className="row wrap">
                  <button className="btn primary" onClick={() => void claim()} disabled={!data.dailyRewardAvailable || busy === "daily"}>
                    <Gift size={15} /> {data.dailyRewardAvailable ? `Claim +${data.economy.dailyCreditReward} credits today` : "Claimed today — come back tomorrow"}
                  </button>
                </div>
                <div className="divider" />
                <div className="row">
                  <input className="input mono" value={inviteInput} onChange={(e) => setInviteInput(e.target.value.toUpperCase())} placeholder="Enter a friend’s invite code" />
                  <button className="btn" onClick={() => void redeemInvite()} disabled={busy === "invite" || !inviteInput.trim()}>Apply code</button>
                </div>
                <div className="hint">If you signed up without a code, applying one now counts as that friend’s invite if the anti-abuse checks pass.</div>
              </div>
            </div>

            <div className="glass card">
              <div className="card-title">Unlock S2 with earned credits</div>
              <div className="row wrap">
                <div className="field" style={{ width: 150 }}>
                  <label htmlFor="s2-days">Days (1–30)</label>
                  <input id="s2-days" className="input" type="number" min={1} max={30} value={days} onChange={(e) => setDays(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
                </div>
                <div className="grow">
                  <div style={{ fontWeight: 700 }}>{cost} credits → {days} S2 day{days === 1 ? "" : "s"}</div>
                  <div className="hint">{data.economy.creditsPerS2Day} credits per S2 day. Includes Helium-first routing, more jolts, parallel tasks, browsers, routines, connectors and Max effort. Never money.</div>
                </div>
                <button className="btn primary" onClick={() => void redeem()} disabled={busy === "s2" || data.credits < cost}>
                  {data.credits < cost ? `Need ${cost - data.credits} more credits` : busy === "s2" ? "Unlocking…" : "Spend credits for S2"}
                </button>
              </div>
            </div>

            <div className="two-col">
              <div className="glass card">
                <div className="card-title">Invites</div>
                {data.invites.length === 0 && <div className="hint">No invites yet. Share your link — when a friend creates an account, their signup appears here with its status and any anti-abuse reason.</div>}
                {data.invites.map((i) => (
                  <div key={i.id} className="row" style={{ alignItems: "flex-start" }}>
                    <span className={`badge ${i.status === "rewarded" ? "good" : i.status === "rejected" ? "bad" : "pending"}`}>{i.status}</span>
                    <div className="grow">
                      <div className="tiny" style={{ fontWeight: 650 }}>{i.invitedName || "(pending signup)"}</div>
                      <div className="hint">{new Date(i.createdAt).toLocaleString()}{i.reason ? ` · ${i.reason}` : ""}{i.rewardDays ? ` · +${i.rewardDays} S2 days` : ""}{i.rewardCredits ? ` · +${i.rewardCredits} credits` : ""}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="glass card">
                <div className="card-title">Credit history</div>
                {data.creditHistory.length === 0 && <div className="hint">No credit activity yet.</div>}
                {data.creditHistory.map((c) => (
                  <div key={c.id} className="row" style={{ alignItems: "flex-start" }}>
                    <span className="mono" style={{ width: 44, color: c.delta >= 0 ? "var(--good)" : "var(--bad)", fontWeight: 700 }}>{c.delta >= 0 ? "+" : ""}{c.delta}</span>
                    <div className="grow">
                      <div className="tiny">{c.reason}</div>
                      <div className="hint">{new Date(c.at).toLocaleString()} · balance {c.balance}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Usage
// ---------------------------------------------------------------------------
interface UsageData {
  tier: "s1" | "s2";
  limits: { label: string; modelName: string; dailyRequests: number; parallelTasks: number; browsers: number; jolts: number; routines: number; connectors: number; memoryItems: number; sandboxSeconds: number; allowMaxEffort: boolean };
  usedToday: number;
  remainingToday: number;
  s2Until: number;
  s2Active: boolean;
  credits: number;
  invites: number;
  perJolt: { joltId: string; name: string; avatar: Jolt["avatar"]; requests: number; tokens: number; tasksDone: number }[];
  byModel: Record<string, number>;
  queueDepth: number;
  providers: Record<string, boolean>;
}

function UsagePage({ jolts }: { jolts: Jolt[] }) {
  const { config } = useApp();
  const [data, setData] = useState<UsageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await api.usage();
      setData(res as unknown as UsageData);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void load();
    }, 8000);
    return () => window.clearInterval(t);
  }, [load]);

  const pct = data ? Math.min(100, Math.round((data.usedToday / Math.max(1, data.limits.dailyRequests)) * 100)) : 0;
  const limits = config?.limits;

  return (
    <div className="page">
      <div className="page-inner">
        <h1>Usage</h1>
        <p className="sub">Real usage from model calls and finished tasks. Daily request caps reset at 00:00 UTC. If a provider is rate-limited, the fallback chain is announced in the task activity and the final message shows which model answered.</p>
        <ErrorBanner message={error} />
        {loading ? <div className="empty-state"><Spinner label="Loading usage" /></div> : data && (
          <>
            <div className="stat-row">
              <div className="stat glass"><div className="n">{data.usedToday}/{data.limits.dailyRequests}</div><div className="l">Requests today ({data.tier.toUpperCase()})</div></div>
              <div className="stat glass"><div className="n">{data.remainingToday}</div><div className="l">Remaining today</div></div>
              <div className="stat glass"><div className="n">{data.credits}</div><div className="l">Credits</div></div>
              <div className="stat glass"><div className="n">{data.queueDepth}</div><div className="l">Queued tasks</div></div>
            </div>
            <div className="glass card">
              <div className="card-title"><span>Daily usage</span><span className="hint">resets 00:00 UTC</span></div>
              <div className="meter"><i style={{ width: `${pct}%` }} /></div>
              <div className="hint">{data.usedToday} of {data.limits.dailyRequests} daily replies used on {data.limits.label} · {data.limits.modelName} first, then announced fallbacks. {data.s2Active ? `S2 active until ${new Date(data.s2Until).toLocaleString()}.` : "S2 not active — unlock with invites or credits."}</div>
            </div>

            <div className="two-col">
              <div className="glass card">
                <div className="card-title">Per-jolt activity</div>
                {data.perJolt.length === 0 && <div className="hint">No jolts yet.</div>}
                {data.perJolt.map((j) => (
                  <div key={j.joltId} className="row">
                    <Avatar spec={j.avatar} size={28} />
                    <span className="grow tiny" style={{ fontWeight: 650 }}>{j.name}</span>
                    <span className="hint">{j.requests} calls · {j.tokens.toLocaleString()} tokens · {j.tasksDone} done</span>
                  </div>
                ))}
              </div>
              <div className="glass card">
                <div className="card-title">Models that answered</div>
                {Object.keys(data.byModel).length === 0 && <div className="hint">No model calls recorded yet.</div>}
                {Object.entries(data.byModel).sort((a, b) => b[1] - a[1]).map(([model, count]) => (
                  <div key={model} className="row"><span className="grow tiny mono">{model}</span><span className="hint">{count} call{count === 1 ? "" : "s"}</span></div>
                ))}
                <div className="divider" />
                <div className="card-title">Provider keys configured</div>
                <div className="chips">
                  {Object.entries(data.providers).map(([k, v]) => <span key={k} className={`chip ${v ? "good" : ""}`}>{k.replace(/Configured|Key/g, "").replace(/([A-Z])/g, " $1").trim() || k} {v ? "ready" : "off"}</span>)}
                </div>
                <div className="hint">Pollinations anonymous is always available as a last-resort fallback. Free-tier project quotas are real caps; this dashboard never promises unlimited use.</div>
              </div>
            </div>

            {limits && (
              <div className="glass card">
                <div className="card-title">S1 vs S2 limits</div>
                <div style={{ overflowX: "auto" }}>
                  <table className="table">
                    <thead><tr><th>Limit</th><th>S1 · free</th><th>S2 · invites / credits</th></tr></thead>
                    <tbody>
                      {([
                        ["Jolts", "jolts"], ["Parallel tasks", "parallelTasks"], ["Awake browsers", "browsers"], ["Routines", "routines"], ["Connectors across team", "connectors"], ["Memories", "memoryItems"], ["Daily requests", "dailyRequests"], ["Sandbox run seconds", "sandboxSeconds"],
                      ] as [string, keyof typeof limits.s1][]).map(([label, key]) => (
                        <tr key={key}><td>{label}</td><td>{String(limits.s1[key])}</td><td>{String(limits.s2[key])}</td></tr>
                      ))}
                      <tr><td>Max effort</td><td>No (High cap)</td><td>Yes · costs credits per task</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------
function TemplatesPage({ jolts, refreshLists }: { jolts: Jolt[]; refreshLists: () => Promise<void> }) {
  const { toast } = useApp();
  const [starters, setStarters] = useState<{ slug: string; name: string; role: string; description: string; effort: Effort; avatar: Jolt["avatar"]; skills: string[]; badge?: string }[]>([]);
  const [shared, setShared] = useState<{ slug: string; name: string; role: string; description: string; effort: Effort; avatar: Jolt["avatar"]; skills: string[]; imports: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState<{ slug: string; name: string; role: string; description: string; effort: Effort; avatar: Jolt["avatar"]; skills: string[] } | null>(null);
  const [name, setName] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await api.templates();
      setStarters(res.starters);
      setShared(res.shared);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function pick(t: { slug: string; name: string; role: string; description: string; effort: Effort; avatar: Jolt["avatar"]; skills: string[] }) {
    setSelected(t);
    setName(t.name);
  }

  async function copyTemplate() {
    if (!selected) return;
    setBusy(selected.slug);
    try {
      await api.createJolt({ templateSlug: selected.slug, name: name.trim() || selected.name, role: selected.role, effortDefault: selected.effort, avatar: selected.avatar });
      toast(`“${name.trim() || selected.name}” joined your team.`, "good");
      setSelected(null);
      await refreshLists();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="page">
      <div className="page-inner">
        <h1>Templates</h1>
        <p className="sub">Start from a configured persona and install its skill packs. Shared template links strip private memory, secrets, logins and files; recipients connect their own tools.</p>
        <ErrorBanner message={error} />
        {loading ? <div className="empty-state"><Spinner label="Loading templates" /></div> : (
          <>
            <div className="section-label" style={{ padding: "2px" }}>Starter gallery</div>
            <div className="grid-cards">
              {starters.map((t) => (
                <div key={t.slug} className="store-card">
                  <div className="row">
                    <Avatar spec={t.avatar} size={42} isMain={t.badge === "Main"} />
                    <div className="grow"><div style={{ fontWeight: 700 }}>{t.name}</div><div className="tiny muted">{t.role}</div></div>
                    {t.badge && <span className="badge main">{t.badge}</span>}
                  </div>
                  <div className="hint">{t.description}</div>
                  <div className="chips">{t.skills.map((s) => <span key={s} className="chip">{s.replace(/-/g, " ")}</span>)}</div>
                  <div className="row">
                    <span className="chip">Effort: {t.effort}</span>
                    <span className="spacer" />
                    <button className="btn primary sm" onClick={() => pick(t)}><Plus size={13} /> Use template</button>
                  </div>
                </div>
              ))}
            </div>

            {shared.length > 0 && (
              <>
                <div className="section-label" style={{ padding: "10px 2px 2px" }}>Shared by the community</div>
                <div className="grid-cards">
                  {shared.map((t) => (
                    <div key={t.slug} className="store-card">
                      <div className="row">
                        <Avatar spec={t.avatar} size={42} />
                        <div className="grow"><div style={{ fontWeight: 700 }}>{t.name}</div><div className="tiny muted">{t.role} · {t.imports} import{t.imports === 1 ? "" : "s"}</div></div>
                      </div>
                      <div className="hint">{t.description}</div>
                      <div className="chips">{t.skills.map((s) => <span key={s} className="chip">{s.replace(/-/g, " ")}</span>)}</div>
                      <div className="row">
                        <Link className="btn sm ghost" to={`/templates/${encodeURIComponent(t.slug)}`}>Public page <ExternalLink size={12} /></Link>
                        <span className="spacer" />
                        <button className="btn primary sm" onClick={() => pick(t)}><Plus size={13} /> Copy</button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="glass card">
              <div className="card-title">Share one of your jolts</div>
              <div className="hint">Open a jolt’s Details panel → “Share as template” to copy a public template link. Only its persona, instructions, avatar, effort and skill ids are included.</div>
              <div className="chips">{jolts.map((j) => <span key={j.id} className="chip">{j.name}</span>)}</div>
            </div>
          </>
        )}
      </div>

      {selected && (
        <Modal
          title={`Copy “${selected.name}”`}
          onClose={() => setSelected(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setSelected(null)}>Cancel</button>
              <button className="btn primary" onClick={() => void copyTemplate()} disabled={busy === selected.slug}>{busy === selected.slug ? "Copying…" : "Add to my team"}</button>
            </>
          }
        >
          <div className="row"><Avatar spec={selected.avatar} size={48} /><div><strong>{selected.name}</strong><div className="hint">{selected.role} · effort {selected.effort}</div></div></div>
          <div className="field"><label htmlFor="tpl-name">Name in your team</label><input id="tpl-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></div>
          <div className="hint">{selected.description}</div>
          <div className="hint">Skill packs included: {selected.skills.length ? selected.skills.join(", ") : "none"}. You’ll connect your own tools after adding it.</div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Memory
// ---------------------------------------------------------------------------
interface MemoryRec { id: string; content: string; kind: string; joltId: string | null; createdAt: number }

function MemoryPage({ jolts }: { jolts: Jolt[] }) {
  const { toast } = useApp();
  const [scope, setScope] = useState<string>("global");
  const [items, setItems] = useState<MemoryRec[]>([]);
  const [limits, setLimits] = useState<{ memoryItems: number; label: string } | null>(null);
  const [text, setText] = useState("");
  const [kind, setKind] = useState("fact");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await api.memory(scope);
      setItems(res.memories as MemoryRec[]);
      setLimits(res.limits);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void load();
  }, [load]);

  async function add() {
    if (!text.trim()) return;
    try {
      await api.addMemory({ content: text.trim(), joltId: scope === "global" ? null : scope, kind });
      setText("");
      toast("Memory saved.", "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function edit(m: MemoryRec) {
    const next = window.prompt("Edit memory", m.content);
    if (!next || next.trim() === m.content) return;
    try {
      await api.updateMemory(m.id, next.trim());
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function remove(id: string) {
    try {
      await api.deleteMemory(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function clear() {
    if (!window.confirm(`Delete every memory in ${scope === "global" ? "global memory" : "this jolt’s memory"}?`)) return;
    try {
      await api.clearMemory(scope);
      toast("Memories cleared.", "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="page">
      <div className="page-inner">
        <h1>Memory</h1>
        <p className="sub">Global memory is shared with every jolt. Per-jolt memory is private to that jolt. You can view, edit or delete anything here, and nothing is shared in a template.</p>
        <ErrorBanner message={error} />
        <div className="row wrap">
          <select className="select" style={{ width: 220 }} value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Memory scope">
            <option value="global">Global memory (all jolts)</option>
            {jolts.map((j) => <option key={j.id} value={j.id}>{j.name} only</option>)}
          </select>
          {limits && <span className="badge s1">{limits.label} · {items.length}/{limits.memoryItems} total memories</span>}
        </div>
        <div className="glass card">
          <div className="row wrap">
            <select className="select" style={{ width: 130 }} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Memory kind">
              <option value="fact">Fact</option><option value="preference">Preference</option><option value="learned">Learned</option>
            </select>
            <input className="input grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a durable fact, preference or lesson…" onKeyDown={(e) => e.key === "Enter" && void add()} />
            <button className="btn primary" onClick={() => void add()}><Plus size={14} /> Add memory</button>
          </div>
        </div>
        {loading ? <div className="empty-state"><Spinner label="Loading memory" /></div> : items.length === 0 ? (
          <div className="empty-state"><h3>No memories in this scope</h3><p>Jolts can call their remember tool during work, or you can add a fact above.</p></div>
        ) : (
          <div className="glass card">
            {items.map((m) => (
              <div key={m.id} className="row" style={{ alignItems: "flex-start", padding: "7px 0", borderBottom: "1px solid var(--line)" }}>
                <span className={`badge ${m.kind === "preference" ? "pending" : m.kind === "learned" ? "s2" : "s1"}`}>{m.kind}</span>
                <span className="grow" style={{ fontSize: 13.5, lineHeight: 1.5 }}>{m.content}</span>
                <span className="hint nowrap">{new Date(m.createdAt).toLocaleDateString()}</span>
                <button className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => void edit(m)} aria-label="Edit memory"><RefreshCw size={13} /></button>
                <button className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => void remove(m.id)} aria-label="Delete memory"><Trash2 size={13} /></button>
              </div>
            ))}
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn sm danger" onClick={() => void clear()}><Trash2 size={13} /> Clear this scope</button>
              <span className="hint">Only the selected scope is deleted. Use per-item delete if you want to remove one memory.</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Activity (notifications, suggestions, audit, report)
// ---------------------------------------------------------------------------
interface NotificationRec { id: string; title: string; body: string; kind: string; read: boolean; at: number }
interface SuggestionRec { id: string; title: string; body: string; actionType: string }
interface AuditRec { id: string; action: string; summary: string; at: number; actorType: string }

function ActivityPage() {
  const { toast } = useApp();
  const [notifications, setNotifications] = useState<NotificationRec[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionRec[]>([]);
  const [audit, setAudit] = useState<AuditRec[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState("bug");
  const [detail, setDetail] = useState("");
  const [reportBusy, setReportBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [n, s, a] = await Promise.all([api.notifications(), api.suggestions(), api.audit()]);
      setNotifications(n.notifications);
      setSuggestions(s.suggestions);
      setAudit(a.entries);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void load();
    }, 6000);
    return () => window.clearInterval(t);
  }, [load]);

  async function readAll() {
    try {
      await api.readNotifications();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function dismiss(id: string) {
    try {
      await api.dismissSuggestion(id);
      setSuggestions((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function report() {
    if (!detail.trim()) return;
    setReportBusy(true);
    try {
      await api.report(detail.trim(), category);
      setDetail("");
      toast("Report sent to the operator.", "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setReportBusy(false);
    }
  }

  const unread = notifications.filter((n) => !n.read).length;

  return (
    <div className="page">
      <div className="page-inner">
        <h1>Activity</h1>
        <p className="sub">In-app notifications, proactive suggestions and the audit log of approvals, installs and main-jolt commands.</p>
        <ErrorBanner message={error} />
        <div className="two-col">
          <div className="glass card">
            <div className="card-title">
              <span>Notifications {unread > 0 && <span className="badge pending">{unread} new</span>}</span>
              <button className="btn sm ghost" onClick={() => void readAll()} disabled={unread === 0}>Mark all read</button>
            </div>
            {notifications.length === 0 && <div className="hint">No notifications yet. You’ll get one when a jolt needs approval, finishes, or blocks.</div>}
            {notifications.slice(0, 40).map((n) => (
              <div key={n.id} className="row" style={{ alignItems: "flex-start", opacity: n.read ? 0.65 : 1 }}>
                <span className={`status-pill ${n.kind === "approval" ? "needs_approval" : n.kind === "done" ? "done" : n.kind === "blocked" ? "failed" : "queued"}`}>{n.kind}</span>
                <div className="grow">
                  <div className="tiny" style={{ fontWeight: 650 }}>{n.title}</div>
                  <div className="hint">{n.body}</div>
                  <div className="tiny muted">{new Date(n.at).toLocaleString()}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="col">
            <div className="glass card">
              <div className="card-title">Suggestions from your main jolt</div>
              {suggestions.length === 0 && <div className="hint">No suggestions right now. Dismissed suggestions stay dismissed.</div>}
              {suggestions.map((s) => (
                <div key={s.id} className="row" style={{ alignItems: "flex-start" }}>
                  <Sparkles size={15} color="var(--accent-2)" style={{ marginTop: 3, flex: "none" }} />
                  <div className="grow">
                    <div className="tiny" style={{ fontWeight: 650 }}>{s.title}</div>
                    <div className="hint">{s.body}</div>
                  </div>
                  <button className="btn sm ghost" onClick={() => void dismiss(s.id)}>Dismiss</button>
                </div>
              ))}
            </div>
            <div className="glass card">
              <div className="card-title">Report a problem</div>
              <div className="row wrap">
                <select className="select" style={{ width: 140 }} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Report category">
                  <option value="bug">Bug</option><option value="abuse">Abuse</option><option value="content">Content</option><option value="billing">Credits / S2</option><option value="other">Other</option>
                </select>
                <textarea className="textarea grow" style={{ minHeight: 80 }} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="What happened? Include the page and what you expected." />
              </div>
              <button className="btn primary" onClick={() => void report()} disabled={reportBusy || !detail.trim()}>{reportBusy ? "Sending…" : "Send report"}</button>
              <div className="hint">Reports go to the operator’s admin panel with your account email.</div>
            </div>
          </div>
        </div>

        <div className="glass card">
          <div className="card-title">Audit log <span className="hint">{audit.length} recent entries</span></div>
          {audit.length === 0 && <div className="hint">No audit entries yet.</div>}
          {audit.slice(0, 80).map((a) => (
            <div key={a.id} className="row" style={{ alignItems: "flex-start", padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
              <span className={`badge ${a.actorType === "jolt" ? "s2" : a.actorType === "admin" ? "main" : "s1"}`}>{a.actorType}</span>
              <span className="grow tiny">{a.summary}</span>
              <span className="hint mono nowrap">{a.action}</span>
              <span className="hint nowrap">{new Date(a.at).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
function SettingsPage({ jolts }: { jolts: Jolt[] }) {
  const { user, setUser, toast, refreshMe } = useApp();
  const nav = useNavigate();
  const [profileName, setProfileName] = useState(user?.name || "");
  const [theme, setTheme] = useState(user?.settings.theme || "dark");
  const [motion, setMotion] = useState(user?.settings.motion || "system");
  const [transparency, setTransparency] = useState(user?.settings.transparency || "system");
  const [notifications, setNotifications] = useState(user?.settings.notifications ?? true);
  const [publicProfile, setPublicProfile] = useState(user?.settings.publicProfile ?? false);
  const [defaultEffort, setDefaultEffort] = useState<Effort>(user?.settings.defaultEffort || "medium");
  const [autoApprove, setAutoApprove] = useState<Record<string, boolean>>({ ...(user?.settings.autoApprove || {}) });
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    setProfileName(user.name);
    setTheme(user.settings.theme);
    setMotion(user.settings.motion);
    setTransparency(user.settings.transparency);
    setNotifications(user.settings.notifications);
    setPublicProfile(user.settings.publicProfile);
    setDefaultEffort(user.settings.defaultEffort);
    setAutoApprove({ ...user.settings.autoApprove });
  }, [user]);

  const allowMax = Boolean(user?.tier === "s2");

  async function saveProfile() {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { name: profileName.trim() };
      if (password) {
        if (password.length < 8) throw new Error("Password must be at least 8 characters.");
        body.password = password;
      }
      const res = await api.updateMe(body);
      setUser(res.user);
      setPassword("");
      toast("Profile saved.", "good");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function savePreferences() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateMe({
        settings: {
          theme,
          motion,
          transparency,
          notifications,
          publicProfile,
          defaultEffort,
          autoApprove,
        },
      });
      setUser(res.user);
      toast("Preferences saved.", "good");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount() {
    if (!deletePassword) {
      toast("Enter your password to delete the account.", "bad");
      return;
    }
    setDeleteBusy(true);
    try {
      await api.deleteAccount(deletePassword);
      setToken("");
      setUser(null);
      toast("Account deleted.", "good");
      nav("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-inner">
        <h1>Settings</h1>
        <p className="sub">Profile, privacy, accessibility preferences and the data controls for your account. No card or payment information exists anywhere in jolts.</p>
        <ErrorBanner message={error} />
        <div className="two-col">
          <div className="glass card">
            <div className="card-title">Profile</div>
            <div className="field"><label htmlFor="set-name">Name</label><input id="set-name" className="input" value={profileName} onChange={(e) => setProfileName(e.target.value)} maxLength={80} /></div>
            <div className="field"><label htmlFor="set-password">New password <span className="muted">(leave blank to keep current)</span></label><input id="set-password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" placeholder="At least 8 characters" /></div>
            <div className="row"><button className="btn primary" onClick={() => void saveProfile()} disabled={busy}>{busy ? "Saving…" : "Save profile"}</button></div>
            <div className="divider" />
            <div className="hint">Signed in as {user?.email}{user?.isAdmin ? " · operator/admin" : ""}.</div>
          </div>

          <div className="glass card">
            <div className="card-title">Appearance &amp; accessibility</div>
            <div className="field"><label htmlFor="set-theme">Theme</label><select id="set-theme" className="select" value={theme} onChange={(e) => setTheme(e.target.value as "dark" | "light")}><option value="dark">Dark</option><option value="light">Light</option></select></div>
            <div className="field"><label htmlFor="set-motion">Reduce motion</label><select id="set-motion" className="select" value={motion} onChange={(e) => setMotion(e.target.value as "system" | "reduce")}><option value="system">Follow system</option><option value="reduce">Always reduce</option></select></div>
            <div className="field"><label htmlFor="set-trans">Reduce transparency</label><select id="set-trans" className="select" value={transparency} onChange={(e) => setTransparency(e.target.value as "system" | "reduce")}><option value="system">Follow system</option><option value="reduce">Always use solid surfaces</option></select></div>
            <div className="row" style={{ justifyContent: "space-between" }}><span className="tiny">In-app notifications</span><Switch aria-label="In-app notifications" checked={notifications} onCheckedChange={setNotifications} /></div>
            <div className="row" style={{ justifyContent: "space-between" }}><span className="tiny">Public profile</span><Switch aria-label="Public profile" checked={publicProfile} onCheckedChange={setPublicProfile} /></div>
            <div className="field"><label>Default effort for new messages</label><EffortControl value={defaultEffort} onChange={setDefaultEffort} allowMax={allowMax} /></div>
            <div className="field">
              <label>Standing approvals (skip the card for this action type)</label>
              {[
                ["send", "Send messages / email"],
                ["publish", "Publish pages / files"],
                ["delete", "Delete data"],
                ["signIn", "Sign in to accounts"],
                ["purchase", "Purchases (no card is supported)"],
              ].map(([k, label]) => (
                <label key={k} className="checkbox-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <span>{label}</span>
                  <input type="checkbox" checked={Boolean(autoApprove[k])} onChange={(e) => setAutoApprove((p) => ({ ...p, [k]: e.target.checked }))} />
                </label>
              ))}
              <div className="hint">Installing a connector or skill always shows an approval card because it grants new access.</div>
            </div>
            <button className="btn primary" onClick={() => void savePreferences()} disabled={busy}>{busy ? "Saving…" : "Save preferences"}</button>
          </div>
        </div>

        <div className="glass card">
          <div className="card-title">Your data</div>
          <div className="row wrap">
            <a className="btn" href="/api/account/export" download><Download size={15} /> Export account data (JSON)</a>
            <button className="btn danger" onClick={() => setDeleteOpen(true)}><Trash2 size={15} /> Delete account</button>
            <span className="hint">Export includes jolts, chats, tasks, routines, memories, files metadata, credits, invites, usage and audit entries.</span>
          </div>
        </div>

        <div className="glass card">
          <div className="card-title">Your jolts</div>
          <div className="chips">{jolts.map((j) => <span key={j.id} className="chip">{j.name}{j.isMain ? " · main" : ""}</span>)}</div>
          <div className="hint">Change the main jolt or edit each one from its Details panel in chat. Adding a new main moves the crown and command tools.</div>
        </div>
      </div>

      {deleteOpen && (
        <Modal
          title="Delete your account?"
          onClose={() => setDeleteOpen(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setDeleteOpen(false)}>Cancel</button>
              <button className="btn danger" onClick={() => void deleteAccount()} disabled={deleteBusy}>{deleteBusy ? "Deleting…" : "Delete forever"}</button>
            </>
          }
        >
          <div className="bad-banner">This permanently removes your jolts, chats, files, projects, routines, memories, connectors and isolated browser profiles. It cannot be undone.</div>
          <div className="field"><label htmlFor="del-pass">Confirm your password</label><input id="del-pass" className="input" type="password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} autoComplete="current-password" /></div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------
interface AdminUser {
  id: string;
  email: string;
  name: string;
  isAdmin: boolean;
  suspended: boolean;
  createdAt: number;
  s2Until: number;
  credits: number;
  inviteCode?: string;
  lastActiveAt: number;
}

interface AdminStats {
  users: number;
  active7d: number;
  s2Active: number;
  jolts: number;
  tasks: number;
  tasksDone: number;
  messages: number;
  projects: number;
  files: number;
  connectors: number;
  skills: number;
  invites: number;
  rewardedInvites: number;
  queue: { pending: number; active: number };
  browser: { available: boolean; engine: string; awake: number; executable?: string | null };
  providers: Record<string, boolean>;
  economy: Record<string, number>;
  signupsOpen: boolean;
  maintenance: boolean;
  flags: Record<string, boolean>;
  reports: { id: string; userId: string; category: string; detail: string; status: string; at: number }[];
  announcements: { id: string; text: string; at: number; author: string }[];
  recentUsers: AdminUser[];
  usageByDay: { day: string; requests: number }[];
}

function AdminPage() {
  const { user, toast } = useApp();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [announcement, setAnnouncement] = useState("");
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [economy, setEconomy] = useState<Record<string, number>>({});
  const [signupsOpen, setSignupsOpen] = useState(true);
  const [maintenance, setMaintenance] = useState(false);
  const [grantDays, setGrantDays] = useState<Record<string, string>>({});
  const [grantCredits, setGrantCredits] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!user?.isAdmin) {
      setLoading(false);
      return;
    }
    try {
      const [s, u] = await Promise.all([api.adminStats(), api.adminUsers(q.trim() || undefined)]);
      const st = s as unknown as AdminStats;
      setStats(st);
      setUsers(u.users as unknown as AdminUser[]);
      setFlags({ ...(st.flags || {}) });
      setEconomy({ ...(st.economy || {}) });
      setSignupsOpen(st.signupsOpen !== false);
      setMaintenance(Boolean(st.maintenance));
      setAnnouncement("");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [q, user?.isAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!user?.isAdmin) {
    return (
      <div className="page"><div className="page-inner"><div className="empty-state"><h3>Operator only</h3><p>This account isn’t the operator. The first account on a server (or ADMIN_EMAIL) gets this panel.</p></div></div></div>
    );
  }

  async function saveAdmin() {
    try {
      await api.adminSettings({ signupsOpen, maintenance, flags, economy });
      toast("Operator settings saved.", "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function announce() {
    if (!announcement.trim()) return;
    try {
      await api.adminAnnounce(announcement.trim());
      toast("Announcement banner updated.", "good");
      setAnnouncement("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function suspend(u: AdminUser, suspended: boolean) {
    try {
      await api.adminSuspend(u.id, suspended);
      toast(suspended ? `${u.email} suspended.` : `${u.email} restored.`, "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function tier(u: AdminUser, days: number) {
    try {
      await api.adminTier(u.id, days);
      toast(days > 0 ? `Granted ${days} S2 day(s) to ${u.email}.` : `Revoked S2 for ${u.email}.`, "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function credits(u: AdminUser) {
    const delta = Number(grantCredits[u.id] || 0);
    if (!Number.isFinite(delta) || delta === 0) return;
    try {
      await api.adminCredits(u.id, delta, "Operator adjustment");
      toast(`Adjusted credits for ${u.email}.`, "good");
      setGrantCredits((p) => ({ ...p, [u.id]: "" }));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function resolveReport(id: string) {
    try {
      await api.adminResolveReport(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const maxDay = stats ? Math.max(1, ...stats.usageByDay.map((d) => d.requests)) : 1;

  return (
    <div className="page">
      <div className="page-inner">
        <h1>Operator panel</h1>
        <p className="sub">User counts, usage, abuse reports, feature flags, economy settings, S2 grants and the announcement banner.</p>
        <ErrorBanner message={error} />
        {loading ? <div className="empty-state"><Spinner label="Loading operator stats" /></div> : stats && (
          <>
            <div className="stat-row">
              <div className="stat glass"><div className="n">{stats.users}</div><div className="l">Users</div></div>
              <div className="stat glass"><div className="n">{stats.active7d}</div><div className="l">Active 7d</div></div>
              <div className="stat glass"><div className="n">{stats.s2Active}</div><div className="l">S2 active</div></div>
              <div className="stat glass"><div className="n">{stats.tasksDone}/{stats.tasks}</div><div className="l">Tasks done</div></div>
              <div className="stat glass"><div className="n">{stats.queue.pending}</div><div className="l">Queue pending</div></div>
              <div className="stat glass"><div className="n">{stats.browser.available ? stats.browser.awake : "off"}</div><div className="l">Browsers awake / runtime</div></div>
            </div>
            <div className="two-col">
              <div className="glass card">
                <div className="card-title">Feature flags &amp; availability</div>
                <div className="hint">Browser runtime: {stats.browser.available ? `available (${stats.browser.engine})` : "Chromium not installed"} · model providers: {Object.entries(stats.providers).filter(([, v]) => v).map(([k]) => k).join(", ") || "none"}.</div>
                {Object.keys(flags).map((k) => (
                  <div key={k} className="row" style={{ justifyContent: "space-between" }}>
                    <span className="tiny">{k}</span>
                    <Switch aria-label={k} checked={Boolean(flags[k])} onCheckedChange={(v) => setFlags((p) => ({ ...p, [k]: v }))} />
                  </div>
                ))}
                <div className="row" style={{ justifyContent: "space-between" }}><span className="tiny">Signups open</span><Switch aria-label="Signups open" checked={signupsOpen} onCheckedChange={setSignupsOpen} /></div>
                <div className="row" style={{ justifyContent: "space-between" }}><span className="tiny">Maintenance banner</span><Switch aria-label="Maintenance mode" checked={maintenance} onCheckedChange={setMaintenance} /></div>
                <button className="btn primary" onClick={() => void saveAdmin()}>Save operator settings</button>
              </div>
              <div className="glass card">
                <div className="card-title">Economy (credits &amp; S2 days)</div>
                <div className="setup-grid">
                  {["inviteRewardDays", "invitesPerReward", "creditsPerS2Day", "dailyCreditReward", "maxInvitesPerDay", "maxChildTasks", "maxCommandDepth"].map((k) => (
                    <div key={k} className="field"><label htmlFor={`eco-${k}`}>{k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())}</label><input id={`eco-${k}`} className="input" type="number" min={0} value={economy[k] ?? 0} onChange={(e) => setEconomy((p) => ({ ...p, [k]: Number(e.target.value) || 0 }))} /></div>
                  ))}
                </div>
                <div className="hint">These numbers drive invite rewards, credit-to-S2 pricing, daily rewards and main-jolt delegation caps. No money is involved.</div>
                <button className="btn primary" onClick={() => void saveAdmin()}>Save economy</button>
              </div>
            </div>

            <div className="glass card">
              <div className="card-title">Announcement banner</div>
              <div className="row">
                <input className="input grow" value={announcement} onChange={(e) => setAnnouncement(e.target.value)} placeholder="Message shown on signup and public config" maxLength={400} />
                <button className="btn primary" onClick={() => void announce()}>Set banner</button>
              </div>
              {stats.announcements.length > 0 && <div className="hint">Latest: “{stats.announcements[0]?.text}” ({new Date(stats.announcements[0]!.at).toLocaleString()})</div>}
            </div>

            <div className="glass card">
              <div className="card-title">14-day request volume</div>
              <div className="row" style={{ alignItems: "flex-end", height: 120, gap: 5 }}>
                {stats.usageByDay.map((d) => (
                  <div key={d.day} className="grow" title={`${d.day}: ${d.requests} requests`} style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%" }}>
                    <div style={{ height: `${Math.max(2, (d.requests / maxDay) * 100)}%`, background: "linear-gradient(180deg,#7c5cff,#38bdf8)", borderRadius: 5 }} />
                  </div>
                ))}
              </div>
              <div className="row" style={{ justifyContent: "space-between" }}><span className="tiny muted">{stats.usageByDay[0]?.day}</span><span className="tiny muted">{stats.usageByDay[stats.usageByDay.length - 1]?.day}</span></div>
            </div>

            <div className="glass card">
              <div className="card-title">Users</div>
              <div className="row">
                <Search size={15} className="muted" />
                <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by email or name" />
                <button className="btn" onClick={() => void load()}><RefreshCw size={14} /> Refresh</button>
              </div>
              <div style={{ overflowX: "auto" }}>
                <table className="table">
                  <thead><tr><th>User</th><th>S2 until</th><th>Credits</th><th>Created</th><th>Actions</th></tr></thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td><strong>{u.name}</strong><div className="hint">{u.email}{u.isAdmin ? " · admin" : ""}{u.suspended ? " · SUSPENDED" : ""}</div></td>
                        <td>{u.s2Until > Date.now() ? new Date(u.s2Until).toLocaleDateString() : "—"}</td>
                        <td>{u.credits}</td>
                        <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                        <td>
                          <div className="row wrap" style={{ gap: 4 }}>
                            <button className="btn sm" onClick={() => void suspend(u, !u.suspended)}>{u.suspended ? "Restore" : "Suspend"}</button>
                            <input className="input" style={{ width: 58, height: 28, padding: "3px 6px", fontSize: 12 }} type="number" placeholder="days" value={grantDays[u.id] || ""} onChange={(e) => setGrantDays((p) => ({ ...p, [u.id]: e.target.value }))} />
                            <button className="btn sm" onClick={() => void tier(u, Number(grantDays[u.id] || 0))}>Grant S2</button>
                            <button className="btn sm ghost" onClick={() => void tier(u, 0)}>Revoke</button>
                            <input className="input" style={{ width: 64, height: 28, padding: "3px 6px", fontSize: 12 }} type="number" placeholder="±credits" value={grantCredits[u.id] || ""} onChange={(e) => setGrantCredits((p) => ({ ...p, [u.id]: e.target.value }))} />
                            <button className="btn sm" onClick={() => void credits(u)}>Adjust</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="glass card">
              <div className="card-title">Abuse reports</div>
              {stats.reports.length === 0 && <div className="hint">No reports.</div>}
              {stats.reports.map((r) => (
                <div key={r.id} className="row" style={{ alignItems: "flex-start", padding: "6px 0", borderBottom: "1px solid var(--line)" }}>
                  <span className={`badge ${r.status === "open" ? "pending" : "good"}`}>{r.status}</span>
                  <div className="grow"><div className="tiny"><strong>{r.category}</strong> · {new Date(r.at).toLocaleString()}</div><div className="hint">{r.detail}</div></div>
                  {r.status === "open" && <button className="btn sm" onClick={() => void resolveReport(r.id)}>Resolve</button>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
