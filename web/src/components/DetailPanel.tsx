import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  BookOpen,
  Check,
  Crown,
  Expand,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Layers,
  Monitor,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  api,
  type ApprovalView,
  type AvatarSpec,
  type ConnectorInstall,
  type Effort,
  type FileView,
  type Jolt,
  type ProjectView,
  type RoutineView,
  type SkillRec,
  type TaskView,
} from "../lib/api";
import { useApp } from "../context";
import { Avatar, Confirm, EffortControl, EmptyState, ErrorBanner, Modal, PrettyStatus, Spinner, copyToClipboard } from "../ui";
import { ComputerPanel } from "./ComputerPanel";
import { ProjectEditor } from "./ProjectEditor";

const AVATAR_COLORS = ["#7C5CFF", "#4F8BFF", "#2ED3B7", "#FF7A59", "#FFB84D", "#FF5C8A", "#9BE564", "#B57BFF", "#38BDF8", "#F472B6", "#FACC15", "#34D399"];
const AVATAR_ACCESSORIES = ["none", "antenna", "halo", "glasses", "headphones", "crown", "sparkle", "bow"];
const APPROVAL_KEYS: { key: keyof Jolt["approvalRules"]; label: string }[] = [
  { key: "send", label: "Sending messages or email" },
  { key: "publish", label: "Publishing pages or files" },
  { key: "delete", label: "Deleting anything" },
  { key: "signIn", label: "Signing in to accounts" },
  { key: "purchase", label: "Purchases (no card is supported)" },
  { key: "install", label: "Installing connectors or skills" },
];

interface DetailResponse {
  jolt: Jolt;
  skills: { skillId: string; enabled: boolean; skill: SkillRec }[];
  connectors: ConnectorInstall[];
  memories: { id: string; content: string; kind: string; createdAt?: number }[];
  computer: Jolt["computer"] & { profile?: { exists: boolean; files: number; bytes: number } };
  limits: { label: string; modelName: string; jolts: number; parallelTasks: number; browsers: number; routines: number; connectors: number; memoryItems: number; dailyRequests: number; sandboxSeconds: number; allowMaxEffort: boolean };
}

export function DetailPanel({ joltId, onClose, refreshLists, onJoltChanged }: {
  joltId: string;
  onClose: () => void;
  refreshLists: () => Promise<void>;
  onJoltChanged?: () => void;
}) {
  const { user, toast, refreshMe } = useApp();
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [tasks, setTasks] = useState<TaskView[]>([]);
  const [files, setFiles] = useState<FileView[]>([]);
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [routines, setRoutines] = useState<RoutineView[]>([]);
  const [tab, setTab] = useState<"details" | "library" | "computer">("details");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [instructions, setInstructions] = useState("");
  const [personality, setPersonality] = useState("");
  const [effortDefault, setEffortDefault] = useState<Effort>("medium");
  const [tier, setTier] = useState<"s1" | "s2">("s1");
  const [rules, setRules] = useState<Record<string, boolean>>({});
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [avatarDraft, setAvatarDraft] = useState<AvatarSpec>({ type: "character", character: 0, color: "#7C5CFF", accent: "#38BDF8", accessory: "none", seed: 1 });
  const [memoryText, setMemoryText] = useState("");
  const [projectName, setProjectName] = useState("");
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<FileView | null>(null);
  const [previewText, setPreviewText] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewSaving, setPreviewSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteTaskId, setDeleteTaskId] = useState<string | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const loadedFor = useRef("");

  const loadDetail = useCallback(async (resetForm = false) => {
    try {
      const d = await api.jolt(joltId);
      setDetail(d);
      if (resetForm || loadedFor.current !== joltId) {
        loadedFor.current = joltId;
        setName(d.jolt.name);
        setRole(d.jolt.role);
        setInstructions(d.jolt.instructions);
        setPersonality(d.jolt.personality);
        setEffortDefault(d.jolt.effortDefault);
        setTier(d.jolt.tier);
        setRules({ ...d.jolt.approvalRules });
        setAvatarDraft(d.jolt.avatar);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [joltId]);

  const loadSide = useCallback(async () => {
    try {
      const [t, f, p, r] = await Promise.all([
        api.tasks({ joltId }),
        api.files(joltId),
        api.projects(),
        api.routines().catch(() => ({ routines: [] as RoutineView[], limits: null })),
      ]);
      setTasks(t.tasks);
      setFiles(f.files);
      setProjects(p.projects.filter((x) => x.joltId === joltId));
      setRoutines(r.routines.filter((x) => x.joltId === joltId));
    } catch {
      /* side panels retry on the next tick */
    }
  }, [joltId]);

  useEffect(() => {
    setLoading(true);
    setDetail(null);
    loadedFor.current = "";
    void loadDetail(true);
    void loadSide();
  }, [loadDetail, loadSide]);

  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState !== "hidden") {
        void loadSide();
        if (tab === "details") void loadDetail(false).catch(() => {});
      }
    }, 4000);
    return () => window.clearInterval(t);
  }, [loadDetail, loadSide, tab]);

  async function saveJolt() {
    if (!detail) return;
    setSaving(true);
    try {
      await api.updateJolt(joltId, {
        name,
        role,
        instructions,
        personality,
        effortDefault,
        tier,
        approvalRules: rules,
      });
      await loadDetail(true);
      await refreshLists();
      onJoltChanged?.();
      toast("Jolt settings saved.", "good");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function makeMain() {
    try {
      await api.makeMain(joltId);
      await loadDetail(true);
      await refreshLists();
      onJoltChanged?.();
      toast(`${name} is now your main jolt.`, "good");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function regenerate() {
    try {
      const res = await api.regenerateAvatar(joltId);
      setAvatarDraft(res.avatar);
      await loadDetail(true);
      await refreshLists();
      toast("New avatar generated.", "good");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function saveAvatar() {
    setSaving(true);
    try {
      await api.updateJolt(joltId, { avatar: avatarDraft.type === "photo" ? avatarDraft : { ...avatarDraft, type: "character" } });
      await loadDetail(true);
      await refreshLists();
      onJoltChanged?.();
      setAvatarOpen(false);
      toast("Avatar updated everywhere.", "good");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function uploadAvatar(file: File) {
    if (file.size > 4 * 1024 * 1024) {
      toast("Avatar images can be up to 4 MB.", "bad");
      return;
    }
    try {
      const base64 = await fileToBase64(file);
      const res = await api.uploadFile({ joltId, name: file.name, mime: file.type || "image/png", dataBase64: base64, kind: "media" });
      await api.updateJolt(joltId, { avatar: { type: "photo", fileId: res.file.id } });
      await loadDetail(true);
      await refreshLists();
      onJoltChanged?.();
      setAvatarOpen(false);
      toast("Photo avatar saved.", "good");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function shareTemplate() {
    try {
      const res = await api.shareTemplate(joltId);
      const url = `${window.location.origin}${res.path}`;
      await copyToClipboard(url);
      toast("Template link copied. Private memory, secrets, logins and files were stripped.", "good");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function deleteJolt() {
    setConfirmDelete(false);
    try {
      await api.deleteJolt(joltId);
      await refreshLists();
      onJoltChanged?.();
      onClose();
      toast("Jolt deleted.", "good");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function addMemory() {
    const content = memoryText.trim();
    if (!content) return;
    try {
      await api.addMemory({ content, joltId, kind: "fact" });
      setMemoryText("");
      await loadDetail(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function editMemory(id: string, current: string) {
    const next = window.prompt("Edit memory", current);
    if (!next || next.trim() === current) return;
    try {
      await api.updateMemory(id, next.trim());
      await loadDetail(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function deleteMemory(id: string) {
    try {
      await api.deleteMemory(id);
      await loadDetail(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function taskAction(id: string, action: "pause" | "resume" | "cancel" | "skill") {
    try {
      if (action === "pause") await api.pauseTask(id);
      else if (action === "resume") await api.resumeTask(id);
      else if (action === "cancel") await api.cancelTask(id);
      else {
        const res = await api.skillFromTask(id);
        toast(`Saved skill “${res.skill.name}”.`, "good");
      }
      await loadSide();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function createProject() {
    const n = projectName.trim();
    if (!n) return;
    try {
      const res = await api.createProject(n, joltId);
      setProjectName("");
      await loadSide();
      setEditingProjectId(res.project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function openFile(f: FileView) {
    setPreviewFile(f);
    setPreviewText("");
    setPreviewLoading(true);
    try {
      const res = await api.file(f.id);
      let text = res.text || "";
      if (f.kind === "page" && text) {
        try {
          const obj = JSON.parse(text) as { title?: string; body?: string };
          if (typeof obj.body === "string") text = obj.body;
        } catch {
          /* keep raw */
        }
      }
      setPreviewText(text);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function savePreview() {
    if (!previewFile) return;
    setPreviewSaving(true);
    try {
      let content = previewText;
      if (previewFile.kind === "page") content = JSON.stringify({ title: previewFile.name.replace(/\.page$/i, ""), body: previewText }, null, 2);
      await api.saveFile(previewFile.id, content);
      toast("Saved.", "good");
      await loadSide();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    } finally {
      setPreviewSaving(false);
    }
  }

  async function publishFile() {
    if (!previewFile) return;
    try {
      const res = await api.publishFile(previewFile.id);
      if (res.needsApproval) toast("Publishing needs your approval. The card is in your chat.", "info");
      else if (res.path) {
        await copyToClipboard(`${window.location.origin}${res.path}`);
        toast("Public file link copied.", "good");
      }
      await loadSide();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    }
  }

  async function unshareFile() {
    if (!previewFile) return;
    try {
      await api.unshareFile(previewFile.id);
      toast("File is private again.", "good");
      setPreviewFile(null);
      await loadSide();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    }
  }

  async function deleteFile() {
    if (!previewFile) return;
    if (!window.confirm(`Delete ${previewFile.name}?`)) return;
    try {
      await api.deleteFile(previewFile.id);
      setPreviewFile(null);
      await loadSide();
      toast("File deleted.", "good");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    }
  }

  const jolt = detail?.jolt;
  const allowMax = Boolean((detail?.limits.allowMaxEffort ?? false) && user?.tier === "s2");
  const isText = previewFile ? previewFile.mime.startsWith("text/") || previewFile.mime.includes("json") || previewFile.kind === "page" || previewFile.mime.includes("javascript") : false;
  const profile = detail?.computer.profile;
  const title = useMemo(() => jolt?.name || "Jolt", [jolt?.name]);

  return (
    <aside className="detail-panel" aria-label={`${title} details`}>
      <div className="detail-head">
        <div className="row">
          <div className="detail-id grow">
            <Avatar spec={jolt?.avatar} size={44} isMain={jolt?.isMain} status={jolt?.status} />
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="detail-name">
                {jolt?.name || "Loading…"}
                {jolt?.isMain && <span className="badge main">Main</span>}
                <span className={`badge ${jolt?.tier === "s2" ? "s2" : "s1"}`}>{(jolt?.tier || "s1").toUpperCase()}</span>
              </div>
              <div className="detail-role">{jolt?.role}{jolt?.statusNote ? ` · ${jolt.statusNote}` : ""}</div>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close details"><X size={17} /></button>
        </div>
        <div className="tabs" role="tablist">
          <button className={tab === "details" ? "on" : ""} onClick={() => setTab("details")} role="tab"><Settings2 size={14} /> Details</button>
          <button className={tab === "library" ? "on" : ""} onClick={() => setTab("library")} role="tab"><BookOpen size={14} /> Library</button>
          <button className={tab === "computer" ? "on" : ""} onClick={() => setTab("computer")} role="tab"><Monitor size={14} /> Computer</button>
        </div>
      </div>

      <div className="detail-body">
        <ErrorBanner message={error} />
        {loading && !detail && <div className="empty-state"><Spinner label="Loading jolt" /></div>}

        {detail && jolt && tab === "details" && (
          <>
            <div className="card">
              <div className="card-title">Profile</div>
              <div className="row">
                <Avatar spec={avatarDraft} size={58} isMain={jolt.isMain} status={jolt.status} />
                <div className="col grow" style={{ gap: 6 }}>
                  <button className="btn sm" onClick={() => { setAvatarDraft(jolt.avatar); setAvatarOpen(true); }}><ImageIcon size={14} /> Change avatar</button>
                  <button className="btn sm ghost" onClick={() => void regenerate()}><RefreshCw size={13} /> Regenerate</button>
                </div>
              </div>
              <div className="field"><label htmlFor="j-name">Name</label><input id="j-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></div>
              <div className="field"><label htmlFor="j-role">Role / title</label><input id="j-role" className="input" value={role} onChange={(e) => setRole(e.target.value)} maxLength={60} /></div>
              <div className="field"><label htmlFor="j-personality">Personality</label><input id="j-personality" className="input" value={personality} onChange={(e) => setPersonality(e.target.value)} maxLength={500} /></div>
              <div className="field">
                <label htmlFor="j-instructions">Standing instructions</label>
                <textarea id="j-instructions" className="textarea" value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="How should this jolt work? Decision rules, output style, boundaries…" />
              </div>
              <div className="field">
                <label>Default effort</label>
                <EffortControl value={effortDefault} onChange={setEffortDefault} allowMax={allowMax} />
                <div className="hint">Max is S2-only and costs credits per task. Per-message overrides are in the composer.</div>
              </div>
              <div className="field">
                <label htmlFor="j-tier">Model tier for this jolt</label>
                <select id="j-tier" className="select" value={tier} onChange={(e) => setTier(e.target.value as "s1" | "s2")}>
                  <option value="s1">S1 · free chain (Hydrogen → fallbacks)</option>
                  <option value="s2" disabled={user?.tier !== "s2"}>S2 · Helium + priority (unlocked only when your account has S2)</option>
                </select>
              </div>
              <div className="row wrap">
                <button className="btn primary" onClick={() => void saveJolt()} disabled={saving}><Check size={15} /> {saving ? "Saving…" : "Save changes"}</button>
                {!jolt.isMain && <button className="btn" onClick={() => void makeMain()}><Crown size={14} /> Make main jolt</button>}
              </div>
            </div>

            <div className="card">
              <div className="card-title">Approval rules <span className="hint">per jolt</span></div>
              <div className="hint">Sensitive actions ask with an Allow once / Always allow / Deny card unless you turn on a standing approval here. Installing new access always asks.</div>
              {APPROVAL_KEYS.map((r) => (
                <label key={r.key} className="checkbox-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <span>Auto-approve: {r.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(rules[r.key])}
                    disabled={r.key === "install"}
                    onChange={(e) => setRules((prev) => ({ ...prev, [r.key]: e.target.checked }))}
                  />
                </label>
              ))}
              <div className="hint">Changes are saved with “Save changes” above.</div>
            </div>

            <div className="card">
              <div className="card-title">Share as template</div>
              <div className="hint">Shares persona, instructions, default effort, avatar and skill ids only. Memory, secrets, logins and private files are stripped.</div>
              <button className="btn sm" onClick={() => void shareTemplate()}><Layers size={14} /> Copy template link</button>
            </div>

            <div className="card">
              <div className="card-title">
                <span>Tasks</span>
                <span className="hint">{tasks.filter((t) => ["queued", "working", "needs_approval"].includes(t.status)).length} active</span>
              </div>
              {tasks.length === 0 && <div className="hint">No tasks yet. Message this jolt to start one.</div>}
              {tasks.slice(0, 12).map((t) => (
                <div key={t.id} className="task-item">
                  <div className="task-item-head">
                    <span className="grow" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{t.title}</span>
                    <PrettyStatus status={t.status} />
                    {t.effort === "max" && <span className="badge s2">Max</span>}
                  </div>
                  <div className="hint">{t.progress.label} · {t.progress.step}/{t.progress.total}{t.modelUsed ? ` · ${t.modelUsed}` : ""}</div>
                  {t.error && <div className="bad-banner">{t.error}</div>}
                  <div className="row wrap">
                    {(t.status === "working" || t.status === "queued") && <button className="btn sm" onClick={() => void taskAction(t.id, "pause")}><Pause size={12} /> Pause</button>}
                    {t.status === "blocked" && <button className="btn sm good" onClick={() => void taskAction(t.id, "resume")}><Play size={12} /> Resume</button>}
                    {["working", "queued", "blocked", "needs_approval"].includes(t.status) && <button className="btn sm danger" onClick={() => setDeleteTaskId(t.id)}><Square size={12} /> Cancel</button>}
                    {t.status === "done" && <button className="btn sm" onClick={() => void taskAction(t.id, "skill")}><Sparkles size={12} /> Save as skill</button>}
                    {t.status === "failed" && <button className="btn sm" onClick={() => void api.fixTask(t.id, t.error).then(() => loadSide()).then(() => toast("A fix task was started.", "good")).catch((e) => setError(String(e)))}><RefreshCw size={12} /> Ask jolt to fix</button>}
                  </div>
                </div>
              ))}
            </div>

            <div className="card">
              <div className="card-title">
                <span>Routines</span>
                <Link to="/app/routines" className="hint" style={{ textDecoration: "underline" }}>Manage all →</Link>
              </div>
              {routines.length === 0 && <div className="hint">No routines assigned. Create one in Routines to run on a schedule or event trigger.</div>}
              {routines.slice(0, 5).map((r) => (
                <div key={r.id} className="row" style={{ justifyContent: "space-between" }}>
                  <div className="grow"><div className="tiny" style={{ fontWeight: 650 }}>{r.name}</div><div className="hint">{r.schedule.replace(/_/g, " ")} · {r.enabled ? "enabled" : "paused"}</div></div>
                  <button className="btn sm" onClick={() => void api.runRoutine(r.id).then(() => { toast("Routine started.", "good"); return loadSide(); }).catch((e) => setError(String(e)))}><Play size={12} /> Run</button>
                </div>
              ))}
            </div>

            <div className="card">
              <div className="card-title">Memory <span className="hint">{detail.memories.length}/{detail.limits.memoryItems}</span></div>
              <div className="hint">Per-jolt memory is private to this jolt. Global memory is in Memory.</div>
              {detail.memories.map((m) => (
                <div key={m.id} className="row" style={{ alignItems: "flex-start", gap: 6 }}>
                  <span className="tiny grow" style={{ lineHeight: 1.5 }}>{m.content}</span>
                  <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => void editMemory(m.id, m.content)} aria-label="Edit memory"><Pencil size={12} /></button>
                  <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => void deleteMemory(m.id)} aria-label="Delete memory"><Trash2 size={12} /></button>
                </div>
              ))}
              <div className="row">
                <input className="input" style={{ height: 32, padding: "5px 9px", fontSize: 12.5 }} value={memoryText} onChange={(e) => setMemoryText(e.target.value)} placeholder="Add a fact about this work…" onKeyDown={(e) => e.key === "Enter" && void addMemory()} />
                <button className="btn sm" onClick={() => void addMemory()}><Plus size={13} /></button>
              </div>
            </div>

            <div className="card">
              <div className="card-title">Skills &amp; connectors</div>
              <div className="chips">
                {detail.skills.length ? detail.skills.map((s) => <span key={s.skillId} className={`chip ${s.enabled ? "good" : ""}`}>{s.skill.name}</span>) : <span className="hint">No skills installed.</span>}
              </div>
              <div className="chips">
                {detail.connectors.length ? detail.connectors.map((c) => <span key={c.id} className={`chip ${c.status === "connected" ? "good" : "perm"}`}>{c.name} · {c.status.replace(/_/g, " ")}</span>) : <span className="hint">No connectors installed.</span>}
              </div>
              <div className="row wrap">
                <Link to="/app/skills" className="btn sm">Skill store</Link>
                <Link to="/app/connectors" className="btn sm">Connectors</Link>
              </div>
            </div>

            <div className="card" style={{ borderColor: "rgba(255,92,122,.28)" }}>
              <div className="card-title">Delete jolt</div>
              <div className="hint">Deletes its chats, routines, files, projects and isolated browser profile. You need at least one jolt.</div>
              <button className="btn sm danger" onClick={() => setConfirmDelete(true)}><Trash2 size={13} /> Delete {jolt.name}</button>
            </div>
          </>
        )}

        {detail && jolt && tab === "library" && (
          <>
            <div className="card">
              <div className="card-title">
                <span>Files &amp; pages</span>
                <span className="hint">{files.length} item{files.length === 1 ? "" : "s"}</span>
              </div>
              {files.length === 0 && <div className="hint">Nothing in this jolt’s Library yet. Ask it to write a file, create a page, take a screenshot or attach a file in chat.</div>}
              {files.map((f) => (
                <button key={f.id} className="file-item" onClick={() => void openFile(f)} style={{ textAlign: "left" }}>
                  <span className="file-ico">{f.mime.startsWith("image/") ? <ImageIcon size={17} /> : <FileText size={17} />}</span>
                  <span className="grow" style={{ minWidth: 0 }}>
                    <span className="file-name" style={{ display: "block" }}>{f.name}</span>
                    <span className="file-meta">{f.kind} · {(f.size / 1024).toFixed(1)} KB · {new Date(f.updatedAt).toLocaleDateString()}{f.published ? " · public" : ""}</span>
                  </span>
                </button>
              ))}
            </div>

            <div className="card">
              <div className="card-title">
                <span>Coding projects</span>
                <span className="hint">{projects.length}</span>
              </div>
              <div className="row">
                <input className="input" style={{ height: 34, padding: "6px 10px", fontSize: 13 }} value={projectName} onChange={(e) => setProjectName(e.target.value)} placeholder="New project name" onKeyDown={(e) => e.key === "Enter" && void createProject()} />
                <button className="btn sm primary" onClick={() => void createProject()}><Plus size={13} /> Create</button>
              </div>
              {projects.length === 0 && <div className="hint">Projects live in this jolt’s computer with an editor, live preview, sandboxed runs and publish. Ask the jolt to build one, or create an empty project here.</div>}
              {projects.map((p) => (
                <div key={p.id} className="file-item" role="button" tabIndex={0} onClick={() => setEditingProjectId(p.id)} onKeyDown={(e) => e.key === "Enter" && setEditingProjectId(p.id)}>
                  <span className="file-ico"><Layers size={17} /></span>
                  <span className="grow" style={{ minWidth: 0 }}>
                    <span className="file-name" style={{ display: "block" }}>{p.name} {p.published && <span className="badge good">Published</span>}</span>
                    <span className="file-meta">{p.files.length} files · v{p.version} · edited {new Date(p.updatedAt).toLocaleDateString()}</span>
                  </span>
                  <Expand size={15} />
                </div>
              ))}
            </div>
          </>
        )}

        {detail && jolt && tab === "computer" && (
          <>
            <div className="card">
              <div className="card-title">Isolated browser profile</div>
              <div className="hint">
                {jolt.name}’s browser has its own cookies, logins, history and downloads. No other jolt can read them.
                {profile ? ` Profile: ${profile.files} files · ${(profile.bytes / 1024).toFixed(1)} KB.` : ""}
              </div>
              {jolt.computer.tabs.length > 0 && (
                <div className="chips">{jolt.computer.tabs.slice(0, 6).map((t) => <span key={t.id} className="chip">{t.url.slice(0, 48)}</span>)}</div>
              )}
            </div>
            <ComputerPanel jolt={jolt} />
          </>
        )}
      </div>

      {avatarOpen && (
        <Modal
          title="Change avatar"
          onClose={() => setAvatarOpen(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setAvatarOpen(false)}>Cancel</button>
              <button className="btn primary" onClick={() => void saveAvatar()} disabled={saving}>{saving ? "Saving…" : "Use this avatar"}</button>
            </>
          }
        >
          <div className="row" style={{ justifyContent: "center", padding: "4px 0 10px" }}>
            <Avatar spec={avatarDraft} size={96} isMain={jolt?.isMain} />
          </div>
          <div>
            <div className="label" style={{ marginBottom: 8 }}>Character</div>
            <div className="avatar-grid">
              {Array.from({ length: 12 }, (_, i) => {
                const spec: AvatarSpec = { ...avatarDraft, type: "character", character: i, seed: (avatarDraft.seed || 1) + i };
                return (
                  <button key={i} className={`avatar-choice ${avatarDraft.type !== "photo" && avatarDraft.character === i ? "on" : ""}`} onClick={() => setAvatarDraft(spec)} aria-label={`Character ${i + 1}`}>
                    <Avatar spec={spec} size={48} />
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="label" style={{ marginBottom: 8 }}>Base colour</div>
            <div className="color-row">
              {AVATAR_COLORS.map((c) => (
                <button key={c} className={`color-dot ${avatarDraft.color === c ? "on" : ""}`} style={{ background: c }} onClick={() => setAvatarDraft((a) => ({ ...a, type: "character", color: c }))} aria-label={`Colour ${c}`} />
              ))}
            </div>
          </div>
          <div>
            <div className="label" style={{ marginBottom: 8 }}>Accent</div>
            <div className="color-row">
              {AVATAR_COLORS.map((c) => (
                <button key={c} className={`color-dot ${avatarDraft.accent === c ? "on" : ""}`} style={{ background: c }} onClick={() => setAvatarDraft((a) => ({ ...a, type: "character", accent: c }))} aria-label={`Accent ${c}`} />
              ))}
            </div>
          </div>
          <div>
            <div className="label" style={{ marginBottom: 8 }}>Accessory</div>
            <div className="chips">
              {AVATAR_ACCESSORIES.map((a) => (
                <button key={a} className={`chip ${avatarDraft.accessory === a ? "perm" : ""}`} onClick={() => setAvatarDraft((d) => ({ ...d, type: "character", accessory: a }))}>{a}</button>
              ))}
            </div>
          </div>
          <div className="divider" />
          <div className="row wrap">
            <input ref={photoRef} type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadAvatar(f); }} />
            <button className="btn sm" onClick={() => photoRef.current?.click()}><Upload size={14} /> Upload a photo</button>
            <button className="btn sm ghost" onClick={() => void regenerate()}><RefreshCw size={14} /> Regenerate randomly</button>
            <span className="hint">Images up to 4 MB. Changes apply in the roster, chat, groups and templates instantly.</span>
          </div>
        </Modal>
      )}

      {editingProjectId && <ProjectEditor projectId={editingProjectId} onClose={() => { setEditingProjectId(null); void loadSide(); }} />}

      {previewFile && (
        <Modal
          title={previewFile.name}
          onClose={() => setPreviewFile(null)}
          size="wide"
          footer={
            <>
              {isText && <button className="btn primary" onClick={() => void savePreview()} disabled={previewSaving}>{previewSaving ? "Saving…" : "Save"}</button>}
              {previewFile.published ? (
                <button className="btn" onClick={() => void unshareFile()}>Make private</button>
              ) : (
                <button className="btn" onClick={() => void publishFile()}><ExternalLink size={14} /> Publish (needs approval)</button>
              )}
              <button className="btn danger" onClick={() => void deleteFile()}><Trash2 size={14} /> Delete</button>
              <a className="btn" href={`/api/files/${previewFile.id}/raw`} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open</a>
            </>
          }
        >
          {previewLoading ? (
            <div className="empty-state"><Spinner label="Loading file" /></div>
          ) : previewFile.mime.startsWith("image/") ? (
            <img src={`/api/files/${previewFile.id}/raw`} alt={previewFile.name} style={{ maxWidth: "100%", maxHeight: "62dvh", borderRadius: 14, display: "block", margin: "0 auto" }} />
          ) : previewFile.mime.startsWith("audio/") ? (
            <audio controls src={`/api/files/${previewFile.id}/raw`} style={{ width: "100%" }} />
          ) : previewFile.mime.startsWith("video/") ? (
            <video controls src={`/api/files/${previewFile.id}/raw`} style={{ width: "100%", borderRadius: 12, maxHeight: "62dvh" }} />
          ) : previewFile.mime === "application/pdf" ? (
            <iframe title={previewFile.name} src={`/api/files/${previewFile.id}/raw`} style={{ width: "100%", height: "62dvh", border: "1px solid var(--line)", borderRadius: 12 }} />
          ) : isText ? (
            <textarea className="code-area" style={{ minHeight: "50dvh", border: "1px solid var(--line)", borderRadius: 12 }} value={previewText} onChange={(e) => setPreviewText(e.target.value)} aria-label={`Edit ${previewFile.name}`} />
          ) : (
            <div className="empty-state"><p>Preview isn’t available for {previewFile.mime}. Use Open to download it.</p></div>
          )}
          <div className="hint">
            {previewFile.kind} · {(previewFile.size / 1024).toFixed(1)} KB · updated {new Date(previewFile.updatedAt).toLocaleString()}
            {previewFile.published && previewFile.sharedSlug ? ` · Public: ${window.location.origin}/s/${previewFile.sharedSlug}` : ""}
          </div>
        </Modal>
      )}

      {confirmDelete && (
        <Confirm
          title={`Delete ${jolt?.name || "this jolt"}?`}
          body="This removes its chats, files, projects, routines and isolated browser profile. This cannot be undone."
          confirmLabel="Delete jolt"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void deleteJolt()}
        />
      )}
      {deleteTaskId && (
        <Confirm
          title="Cancel this task?"
          body="The jolt stops working on it. Completed work already saved to the Library stays there."
          confirmLabel="Cancel task"
          onCancel={() => setDeleteTaskId(null)}
          onConfirm={() => { const id = deleteTaskId; setDeleteTaskId(null); void taskAction(id, "cancel"); }}
        />
      )}
    </aside>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that image."));
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.includes(",") ? result.slice(result.indexOf(",") + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}
