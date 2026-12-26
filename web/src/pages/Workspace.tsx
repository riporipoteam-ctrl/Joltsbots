import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { SearchField, TabBar } from "glisse";
import {
  BarChart3,
  Bell,
  BookOpen,
  ChevronRight,
  Clock,
  Gift,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Search,
  Settings,
  Shield,
  Sparkles,
  Star,
  Users,
  X,
  Zap,
} from "lucide-react";
import {
  api,
  type ChatSummary,
  type ConnectorDef,
  type Effort,
  type FileView,
  type Jolt,
  type SkillRec,
  type TaskView,
} from "../lib/api";
import { useApp } from "../context";
import { Avatar, EffortControl, ErrorBanner, Modal, Spinner } from "../ui";
import { ChatView } from "../components/ChatView";
import { DetailPanel } from "../components/DetailPanel";
import { Dashboard } from "./Dashboard";
import { ConnectorsPage } from "./ConnectorsPage";
import { SkillsPage } from "./SkillsPage";
import { RoutinesPage } from "./RoutinesPage";

const PAGE_TITLES: Record<string, string> = {
  invites: "Invites & credits",
  usage: "Usage",
  connectors: "Connectors",
  skills: "Skills",
  routines: "Routines",
  templates: "Templates",
  memory: "Memory",
  activity: "Activity",
  settings: "Settings",
  admin: "Operator panel",
};

interface UsageLite {
  usedToday: number;
  remainingToday: number;
  limits: { dailyRequests: number; label: string };
  credits: number;
  tier: "s1" | "s2";
}

export function Workspace() {
  const { user, config, logout, refreshMe, toast } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const sub = loc.pathname.replace(/^\/app\/?/, "").split("/")[0] || "";
  const isChat = !sub;

  const [jolts, setJolts] = useState<Jolt[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [usage, setUsage] = useState<UsageLite | null>(null);
  const [unread, setUnread] = useState(0);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [detailJoltId, setDetailJoltId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newJoltOpen, setNewJoltOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const refreshLists = useCallback(async () => {
    try {
      const [j, c] = await Promise.all([api.jolts(), api.chats()]);
      setJolts(j.jolts);
      setChats(c.chats);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshMeta = useCallback(async () => {
    try {
      const [u, a, n] = await Promise.all([api.usage(), api.approvals(), api.notifications()]);
      setUsage({
        usedToday: u.usedToday,
        remainingToday: u.remainingToday,
        limits: { dailyRequests: u.limits.dailyRequests, label: u.limits.label },
        credits: u.credits,
        tier: u.tier,
      });
      setPendingApprovals(a.approvals.length);
      setUnread(n.notifications.filter((x) => !x.read).length);
    } catch {
      /* meta is best-effort; core lists still work */
    }
  }, []);

  useEffect(() => {
    void refreshLists();
    void refreshMeta();
  }, [refreshLists, refreshMeta]);

  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState !== "hidden") {
        void refreshLists();
        void refreshMeta();
      }
    }, 3200);
    return () => window.clearInterval(t);
  }, [refreshLists, refreshMeta]);

  useEffect(() => {
    if (user && !user.settings.onboarded) nav("/onboarding", { replace: true });
  }, [user, nav]);

  useEffect(() => {
    if (selectedChatId && chats.some((c) => c.id === selectedChatId)) return;
    if (!chats.length) return;
    const main = jolts.find((j) => j.isMain) || jolts[0];
    const dm = main ? chats.find((c) => c.kind === "dm" && c.joltIds[0] === main.id) : undefined;
    setSelectedChatId((dm || chats[0])!.id);
  }, [chats, jolts, selectedChatId]);

  const selectedChat = chats.find((c) => c.id === selectedChatId) || null;
  const activeDetailJoltId = detailJoltId || selectedChat?.joltIds[0] || jolts.find((j) => j.isMain)?.id || null;

  const filteredJolts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jolts.filter((j) => !q || j.name.toLowerCase().includes(q) || j.role.toLowerCase().includes(q) || j.status.toLowerCase().includes(q));
  }, [jolts, query]);
  const filteredChats = useMemo(() => {
    const q = query.trim().toLowerCase();
    return chats.filter((c) => !q || c.title.toLowerCase().includes(q) || (c.preview || "").toLowerCase().includes(q));
  }, [chats, query]);
  const pinned = filteredChats.filter((c) => c.pinned);
  const groups = filteredChats.filter((c) => c.kind === "group" && !c.pinned);

  async function openJolt(j: Jolt) {
    setSidebarOpen(false);
    nav("/app");
    try {
      let chat = chats.find((c) => c.kind === "dm" && c.joltIds[0] === j.id);
      if (!chat) {
        const res = await api.createChat({ kind: "dm", joltIds: [j.id] });
        chat = res.chat;
        await refreshLists();
      }
      setSelectedChatId(chat.id);
      if (detailOpen) setDetailJoltId(j.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    }
  }

  function selectChat(c: ChatSummary) {
    setSelectedChatId(c.id);
    if (detailOpen && c.joltIds[0]) setDetailJoltId(c.joltIds[0]);
    setSidebarOpen(false);
    if (!isChat) nav("/app");
  }

  function openDetail(joltId: string) {
    setDetailJoltId(joltId);
    setDetailOpen(true);
  }

  function goPage(page: string) {
    setSidebarOpen(false);
    nav(page ? `/app/${page}` : "/app");
  }

  async function signOut() {
    await logout();
    nav("/", { replace: true });
  }

  const pageTitle = isChat ? "" : PAGE_TITLES[sub] || "jolts";
  const joltById = (id: string) => jolts.find((j) => j.id === id);

  return (
    <div className={`app-shell ${detailOpen && isChat && activeDetailJoltId ? "has-detail" : ""}`}>
      {sidebarOpen && <div className="side-scrim" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`} aria-label="Team and navigation">
        <div className="side-head">
          <div className="row">
            <Link to="/app" className="brand grow" onClick={() => setSidebarOpen(false)}>
              <span className="brand-mark">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" fill="white" /></svg>
              </span>
              jolts
            </Link>
            <button className="icon-btn menu-toggle" onClick={() => setSidebarOpen(false)} aria-label="Close sidebar"><X size={18} /></button>
            <button className="icon-btn" onClick={() => setNewJoltOpen(true)} aria-label="Create a new jolt" title="New jolt"><Plus size={18} /></button>
            <button className="icon-btn" onClick={() => setGroupOpen(true)} aria-label="Start a group chat" title="New group chat"><MessageSquare size={17} /></button>
          </div>
          <SearchField
            aria-label="Search chats and jolts"
            placeholder="Search chats, jolts, statuses…"
            value={query}
            onValueChange={setQuery}
            size="sm"
          />
        </div>

        <div className="side-scroll">
          {pinned.length > 0 && (
            <>
              <div className="section-label">Pinned <span>{pinned.length}</span></div>
              {pinned.map((c) => (
                <ChatRow key={c.id} chat={c} active={c.id === selectedChatId} onClick={() => selectChat(c)} jolts={jolts} />
              ))}
            </>
          )}

          <div className="section-label">
            <span>Your jolts</span>
            <span>{filteredJolts.length}/{config?.limits?.[user?.tier || "s1"]?.jolts ?? 3}</span>
          </div>
          {filteredJolts.map((j) => (
            <div key={j.id} className={`roster-item ${selectedChat?.kind === "dm" && selectedChat.joltIds[0] === j.id && isChat ? "active" : ""}`} style={{ paddingRight: 4 }}>
              <button
                type="button"
                onClick={() => void openJolt(j)}
                style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0, background: "transparent", border: "none", padding: 0, textAlign: "left" }}
              >
                <Avatar spec={j.avatar} size={34} status={j.status} isMain={j.isMain} />
                <span className="roster-text">
                  <span className="roster-name">
                    {j.name}
                    {j.isMain && <span className="badge main">Main</span>}
                    <span className={`badge ${j.tier === "s2" ? "s2" : "s1"}`}>{j.tier.toUpperCase()}</span>
                    {j.pinned && <Star size={10} fill="currentColor" />}
                  </span>
                  <span className="roster-sub">{j.statusNote || j.role} · {j.status}</span>
                </span>
              </button>
              <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={() => openDetail(j.id)} aria-label={`Open ${j.name} details`} title="Details, Library, Computer">
                <ChevronRight size={16} />
              </button>
            </div>
          ))}
          {filteredJolts.length === 0 && <div className="hint" style={{ padding: "4px 10px" }}>No jolts match.</div>}

          <div className="section-label">
            <span>Group chats</span>
            <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => setGroupOpen(true)} aria-label="New group chat"><Plus size={13} /></button>
          </div>
          {groups.map((c) => (
            <ChatRow key={c.id} chat={c} active={c.id === selectedChatId} onClick={() => selectChat(c)} jolts={jolts} />
          ))}
          {groups.length === 0 && <div className="hint" style={{ padding: "4px 10px" }}>Start a group chat to ask several jolts at once.</div>}

          <div className="section-label">More</div>
          <div className="side-nav">
            <NavBtn active={sub === "invites"} onClick={() => goPage("invites")} icon={<Gift size={15} />} label="Invites & credits" />
            <NavBtn active={sub === "usage"} onClick={() => goPage("usage")} icon={<BarChart3 size={15} />} label="Usage" />
            <NavBtn active={sub === "connectors"} onClick={() => goPage("connectors")} icon={<Zap size={15} />} label="Connectors" />
            <NavBtn active={sub === "skills"} onClick={() => goPage("skills")} icon={<BookOpen size={15} />} label="Skills" />
            <NavBtn active={sub === "routines"} onClick={() => goPage("routines")} icon={<Clock size={15} />} label="Routines" />
            <NavBtn active={sub === "templates"} onClick={() => goPage("templates")} icon={<Sparkles size={15} />} label="Templates" />
            <NavBtn active={sub === "memory"} onClick={() => goPage("memory")} icon={<Shield size={15} />} label="Memory" />
            <NavBtn active={sub === "activity"} onClick={() => goPage("activity")} icon={<Bell size={15} />} label="Activity" badge={pendingApprovals || unread || undefined} />
            <NavBtn active={sub === "settings"} onClick={() => goPage("settings")} icon={<Settings size={15} />} label="Settings" />
            {user?.isAdmin && <NavBtn active={sub === "admin"} onClick={() => goPage("admin")} icon={<Users size={15} />} label="Operator panel" />}
          </div>
        </div>

        <div className="side-foot">
          <div className="usage-mini">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className={`badge ${user?.tier === "s2" ? "s2" : "s1"}`}>{user?.tier === "s2" ? "S2 · Helium first" : "S1 · free"}</span>
              <span className="tiny muted">{(usage?.credits ?? user?.credits ?? 0)} credits</span>
            </div>
            <div className={`meter ${usage && usage.usedToday / Math.max(1, usage.limits.dailyRequests) > 0.8 ? "warn" : ""}`}>
              <i style={{ width: `${usage ? Math.min(100, (usage.usedToday / Math.max(1, usage.limits.dailyRequests)) * 100) : 0}%` }} />
            </div>
            <div className="tiny muted">{usage ? `${usage.remainingToday}/${usage.limits.dailyRequests} replies left today` : "Usage loads with your team"} · resets 00:00 UTC</div>
          </div>
          <div className="row">
            <Link to="/app/invites" className="btn sm" style={{ flex: 1 }} onClick={() => setSidebarOpen(false)}><Gift size={13} /> Get S2 / credits</Link>
            <button className="btn sm ghost" onClick={() => void signOut()} aria-label="Sign out" title="Sign out"><LogOut size={14} /></button>
          </div>
          <div className="tiny muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user?.name} · {user?.email}</div>
        </div>
      </aside>

      <main className="main-col">
        <header className="topbar">
          <button className="icon-btn menu-toggle" onClick={() => setSidebarOpen(true)} aria-label="Open sidebar"><Menu size={19} /></button>
          {isChat && selectedChat ? (
            <>
              <div className="row" style={{ gap: 6 }}>
                {selectedChat.jolts.slice(0, 2).map((j, idx) => (
                  <span key={j.id} style={{ marginLeft: idx ? -10 : 0, zIndex: 2 - idx }}>
                    <Avatar spec={j.avatar} size={28} isMain={j.isMain} status={j.status} />
                  </span>
                ))}
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="topbar-title">{selectedChat.title}</div>
                <div className="topbar-sub">
                  {selectedChat.kind === "group" ? `${selectedChat.jolts.length} jolts + you` : selectedChat.jolts[0]?.role || "Jolt"}
                  {selectedChat.jolts[0]?.status ? ` · ${selectedChat.jolts[0].status}` : ""}
                </div>
              </div>
            </>
          ) : (
            <div className="topbar-title">{pageTitle || "jolts"}</div>
          )}
          <span className="spacer" />
          <button className="icon-btn" onClick={() => setSearchOpen(true)} aria-label="Global search" title="Search everything"><Search size={17} /></button>
          <button className="icon-btn" onClick={() => goPage("activity")} aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`} title="Notifications">
            <Bell size={17} />
            {(unread > 0 || pendingApprovals > 0) && <span style={{ position: "absolute", top: 5, right: 5, width: 7, height: 7, borderRadius: 9, background: pendingApprovals ? "var(--warn)" : "var(--accent-2)" }} />}
          </button>
          {isChat && selectedChat && activeDetailJoltId && (
            <button className={`icon-btn ${detailOpen ? "on" : ""}`} onClick={() => { if (detailOpen) setDetailOpen(false); else openDetail(activeDetailJoltId); }} aria-label="Toggle jolt details" title="Details · Library · Computer">
              <Users size={17} />
            </button>
          )}
        </header>

        {error && <div style={{ padding: "8px 14px" }}><ErrorBanner message={error} /></div>}

        {isChat ? (
          <ChatView
            key={selectedChatId || "none"}
            chat={selectedChat}
            jolts={jolts}
            onOpenDetail={openDetail}
            refreshLists={async () => { await refreshLists(); await refreshMeta(); }}
          />
        ) : sub === "connectors" ? (
          <ConnectorsPage jolts={jolts} />
        ) : sub === "skills" ? (
          <SkillsPage jolts={jolts} />
        ) : sub === "routines" ? (
          <RoutinesPage jolts={jolts} />
        ) : (
          <Dashboard sub={sub} jolts={jolts} refreshLists={async () => { await refreshLists(); await refreshMeta(); }} />
        )}

        <div className="mobile-tabs">
          <TabBar
            aria-label="Main navigation"
            value={isChat ? "chats" : sub}
            onValueChange={(v) => {
              if (v === "team") setSidebarOpen(true);
              else if (v === "new") setNewJoltOpen(true);
              else goPage(v);
            }}
            items={[
              { value: "chats", label: "Chats", icon: <MessageSquare size={17} /> },
              { value: "team", label: "Team", icon: <Users size={17} /> },
              { value: "new", label: "New", icon: <Plus size={17} /> },
              { value: "activity", label: "Activity", icon: <Bell size={17} /> },
              { value: "settings", label: "Settings", icon: <Settings size={17} /> },
            ]}
          />
        </div>
      </main>

      {detailOpen && isChat && activeDetailJoltId && (
        <DetailPanel
          joltId={activeDetailJoltId}
          onClose={() => setDetailOpen(false)}
          refreshLists={async () => { await refreshLists(); await refreshMeta(); }}
          onJoltChanged={() => { void refreshMe(); setRefreshTick((n) => n + 1); }}
        />
      )}

      {newJoltOpen && (
        <NewJoltModal
          userTier={user?.tier || "s1"}
          onClose={() => setNewJoltOpen(false)}
          onCreated={async (j) => {
            setNewJoltOpen(false);
            await refreshLists();
            await openJolt(j);
            toast(`${j.name} joined your team.`, "good");
          }}
        />
      )}
      {groupOpen && (
        <GroupModal
          jolts={jolts}
          onClose={() => setGroupOpen(false)}
          onCreated={async (chat) => {
            setGroupOpen(false);
            await refreshLists();
            setSelectedChatId(chat.id);
            nav("/app");
            toast("Group chat started.", "good");
          }}
        />
      )}
      {searchOpen && (
        <GlobalSearch
          onClose={() => setSearchOpen(false)}
          onOpenChat={(c) => { setSelectedChatId(c.id); nav("/app"); setSearchOpen(false); }}
          onOpenJolt={(id) => { openDetail(id); setSearchOpen(false); if (!isChat) nav("/app"); }}
          onOpenPage={(p) => { goPage(p); setSearchOpen(false); }}
        />
      )}
      <span className="sr-only" data-refresh={refreshTick} />
    </div>
  );
}

function NavBtn({ active, onClick, icon, label, badge }: { active: boolean; onClick: () => void; icon: ReactNode; label: string; badge?: number }) {
  return (
    <button className={`nav-btn ${active ? "on" : ""}`} onClick={onClick} aria-current={active ? "page" : undefined}>
      {icon}
      <span className="grow">{label}</span>
      {badge ? <span className="badge pending">{badge}</span> : null}
    </button>
  );
}

function ChatRow({ chat, active, onClick, jolts }: { chat: ChatSummary; active: boolean; onClick: () => void; jolts: Jolt[] }) {
  const first = jolts.find((j) => j.id === chat.joltIds[0]);
  return (
    <button className={`chat-item ${active ? "active" : ""}`} onClick={onClick}>
      {chat.kind === "group" ? (
        <span className="row" style={{ gap: 0 }}>
          {chat.jolts.slice(0, 2).map((j, i) => <span key={j.id} style={{ marginLeft: i ? -12 : 0 }}><Avatar spec={j.avatar} size={30} isMain={j.isMain} status={j.status} /></span>)}
        </span>
      ) : (
        <Avatar spec={first?.avatar || chat.jolts[0]?.avatar} size={34} isMain={chat.jolts[0]?.isMain} status={chat.jolts[0]?.status} />
      )}
      <span className="chat-text">
        <span className="roster-name">{chat.title} {chat.pinned && <Star size={10} fill="currentColor" />}</span>
        <span className="roster-sub">{chat.preview || "No messages yet"}</span>
      </span>
      {chat.pendingApprovals > 0 && <span className="badge pending">{chat.pendingApprovals}</span>}
    </button>
  );
}

function NewJoltModal({ userTier, onClose, onCreated }: { userTier: "s1" | "s2"; onClose: () => void; onCreated: (j: Jolt) => void | Promise<void> }) {
  const { config, toast } = useApp();
  const templates = config?.templates || [];
  const [templateSlug, setTemplateSlug] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("Specialist");
  const [instructions, setInstructions] = useState("");
  const [personality, setPersonality] = useState("Helpful, concise, proactive.");
  const [effort, setEffort] = useState<Effort>("medium");
  const [tier, setTier] = useState<"s1" | "s2">("s1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function applyTemplate(slug: string) {
    setTemplateSlug(slug);
    const t = templates.find((x) => x.slug === slug);
    if (!t) return;
    setName(t.name);
    setRole(t.role);
    setInstructions("");
    setEffort(t.effort);
  }

  async function create() {
    if (!name.trim()) {
      setError("Give the jolt a name.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.createJolt({
        name: name.trim(),
        role: role.trim() || "Specialist",
        instructions: instructions.trim(),
        personality: personality.trim(),
        effortDefault: effort,
        tier,
        ...(templateSlug ? { templateSlug } : {}),
      });
      await onCreated(res.jolt);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Create a jolt"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={() => void create()} disabled={busy}>{busy ? "Creating…" : "Create jolt"}</button>
        </>
      }
    >
      <ErrorBanner message={error} />
      <div className="field">
        <label htmlFor="nj-template">Start from a template (optional)</label>
        <select
          id="nj-template"
          className="select"
          value={templateSlug}
          onChange={(e) => applyTemplate(e.target.value)}
        >
          <option value="">Blank jolt</option>
          {templates.filter((t) => t.badge !== "Main").map((t) => <option key={t.slug} value={t.slug}>{t.name} — {t.role}</option>)}
        </select>
        <div className="hint">Templates include starter skill packs. You can edit everything after creating.</div>
      </div>
      <div className="row wrap">
        <div className="field grow" style={{ minWidth: 180 }}><label htmlFor="nj-name">Name</label><input id="nj-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Researcher" maxLength={40} /></div>
        <div className="field grow" style={{ minWidth: 180 }}><label htmlFor="nj-role">Role / title</label><input id="nj-role" className="input" value={role} onChange={(e) => setRole(e.target.value)} maxLength={60} /></div>
      </div>
      <div className="field"><label htmlFor="nj-personality">Personality</label><input id="nj-personality" className="input" value={personality} onChange={(e) => setPersonality(e.target.value)} maxLength={500} /></div>
      <div className="field"><label htmlFor="nj-ins">Instructions</label><textarea id="nj-ins" className="textarea" value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="What does this jolt own, how should it decide, and what should it always avoid?" /></div>
      <div className="field">
        <label>Default effort</label>
        <EffortControl value={effort} onChange={setEffort} allowMax={userTier === "s2"} />
      </div>
      <div className="field">
        <label htmlFor="nj-tier">Model tier</label>
        <select id="nj-tier" className="select" value={tier} onChange={(e) => setTier(e.target.value as "s1" | "s2")}>
          <option value="s1">S1 · free chain</option>
          <option value="s2" disabled={userTier !== "s2"}>S2 · Helium + priority (needs S2)</option>
        </select>
        {userTier !== "s2" && <div className="hint">S2 unlocks by invites or credits — never money. New jolts start on S1.</div>}
      </div>
    </Modal>
  );
}

function GroupModal({ jolts, onClose, onCreated }: { jolts: Jolt[]; onClose: () => void; onCreated: (chat: ChatSummary) => void | Promise<void> }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }

  async function create() {
    if (picked.length < 2) {
      setError("Pick at least two jolts for a group chat. For one jolt, use its 1:1 chat.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.createChat({ kind: "group", joltIds: picked });
      await onCreated(res.chat);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Start a group chat"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" onClick={() => void create()} disabled={busy || picked.length < 2}>{busy ? "Starting…" : `Start with ${picked.length} jolt${picked.length === 1 ? "" : "s"}`}</button>
        </>
      }
    >
      <ErrorBanner message={error} />
      <div className="hint">Everyone in the group sees the conversation. Ask all jolts (broadcast, up to 4 at once) or address one jolt specifically from the composer.</div>
      <div className="col">
        {jolts.map((j) => (
          <button key={j.id} className={`radio-card ${picked.includes(j.id) ? "on" : ""}`} onClick={() => toggle(j.id)}>
            <div className="row">
              <Avatar spec={j.avatar} size={32} isMain={j.isMain} status={j.status} />
              <div className="grow"><strong>{j.name}</strong><span style={{ display: "block", marginTop: 0 }}>{j.role}</span></div>
              {picked.includes(j.id) ? <span className="badge good">Picked</span> : <span className="badge s1">Add</span>}
            </div>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function GlobalSearch({ onClose, onOpenChat, onOpenJolt, onOpenPage }: {
  onClose: () => void;
  onOpenChat: (c: ChatSummary) => void;
  onOpenJolt: (id: string) => void;
  onOpenPage: (page: string) => void;
}) {
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [tasks, setTasks] = useState<TaskView[]>([]);
  const [files, setFiles] = useState<FileView[]>([]);
  const [memories, setMemories] = useState<{ id: string; content: string; joltId: string | null }[]>([]);
  const [skills, setSkills] = useState<SkillRec[]>([]);
  const [connectors, setConnectors] = useState<ConnectorDef[]>([]);

  useEffect(() => {
    const text = q.trim();
    if (!text) return;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const [c, ta, f, m, s, cn] = await Promise.all([
          api.chats(text),
          api.tasks(),
          api.files(),
          api.memory(),
          api.skills(text),
          api.connectors(),
        ]);
        const lower = text.toLowerCase();
        setChats(c.chats.slice(0, 8));
        setTasks(ta.tasks.filter((x) => x.title.toLowerCase().includes(lower) || (x.result || "").toLowerCase().includes(lower)).slice(0, 8));
        setFiles(f.files.filter((x) => x.name.toLowerCase().includes(lower)).slice(0, 8));
        setMemories((m.memories as unknown as { id: string; content: string; joltId: string | null }[]).filter((x) => x.content.toLowerCase().includes(lower)).slice(0, 8));
        setSkills(s.skills.slice(0, 6));
        setConnectors(cn.catalogue.filter((x) => x.name.toLowerCase().includes(lower) || x.summary.toLowerCase().includes(lower)).slice(0, 6));
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const hasQuery = q.trim().length > 0;
  const empty = hasQuery && !loading && !chats.length && !tasks.length && !files.length && !memories.length && !skills.length && !connectors.length;

  return (
    <Modal title="Search everything" onClose={onClose} size="wide">
      <div className="row">
        <Search size={17} className="muted" />
        <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chats, tasks, files, memories, skills, connectors…" aria-label="Global search query" />
      </div>
      <ErrorBanner message={error} />
      {!hasQuery && <div className="hint">Type to search across every chat, task, Library file, memory, skill and connector in your account.</div>}
      {loading && <div className="empty-state"><Spinner label="Searching" /></div>}
      {empty && <div className="empty-state"><p>No matches for “{q.trim()}”.</p></div>}

      {chats.length > 0 && (
        <div className="card">
          <div className="card-title">Chats</div>
          {chats.map((c) => (
            <button key={c.id} className="file-item" onClick={() => onOpenChat(c)} style={{ textAlign: "left" }}>
              <span className="file-ico"><MessageSquare size={16} /></span>
              <span className="grow"><span className="file-name" style={{ display: "block" }}>{c.title}</span><span className="file-meta">{c.preview || "No messages yet"}</span></span>
            </button>
          ))}
        </div>
      )}
      {tasks.length > 0 && (
        <div className="card">
          <div className="card-title">Tasks</div>
          {tasks.map((t) => (
            <button key={t.id} className="file-item" onClick={() => onOpenJolt(t.joltId)} style={{ textAlign: "left" }}>
              <span className="file-ico"><Zap size={16} /></span>
              <span className="grow"><span className="file-name" style={{ display: "block" }}>{t.title}</span><span className="file-meta">{t.status.replace(/_/g, " ")} · {t.effort} effort</span></span>
            </button>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="card">
          <div className="card-title">Library files</div>
          {files.map((f) => (
            <a key={f.id} className="file-item" href={`/api/files/${f.id}/raw`} target="_blank" rel="noreferrer">
              <span className="file-ico"><BookOpen size={16} /></span>
              <span className="grow"><span className="file-name" style={{ display: "block" }}>{f.name}</span><span className="file-meta">{f.kind} · {f.joltName || "jolt"}</span></span>
            </a>
          ))}
        </div>
      )}
      {memories.length > 0 && (
        <div className="card">
          <div className="card-title">Memories</div>
          {memories.map((m) => (
            <button key={m.id} className="file-item" onClick={() => onOpenPage("memory")} style={{ textAlign: "left" }}>
              <span className="file-ico"><Shield size={16} /></span>
              <span className="grow"><span className="file-name" style={{ display: "block" }}>{m.content.slice(0, 100)}</span><span className="file-meta">{m.joltId ? "jolt memory" : "global memory"}</span></span>
            </button>
          ))}
        </div>
      )}
      {skills.length > 0 && (
        <div className="card">
          <div className="card-title">Skills</div>
          {skills.map((s) => (
            <button key={s.id} className="file-item" onClick={() => onOpenPage("skills")} style={{ textAlign: "left" }}>
              <span className="file-ico"><Sparkles size={16} /></span>
              <span className="grow"><span className="file-name" style={{ display: "block" }}>{s.name}</span><span className="file-meta">{s.category} · {s.summary}</span></span>
            </button>
          ))}
        </div>
      )}
      {connectors.length > 0 && (
        <div className="card">
          <div className="card-title">Connectors</div>
          {connectors.map((c) => (
            <button key={c.id} className="file-item" onClick={() => onOpenPage("connectors")} style={{ textAlign: "left" }}>
              <span className="file-ico"><Zap size={16} /></span>
              <span className="grow"><span className="file-name" style={{ display: "block" }}>{c.name}</span><span className="file-meta">{c.category} · {c.summary}</span></span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
