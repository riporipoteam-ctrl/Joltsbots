import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Code2,
  Download,
  ExternalLink,
  FilePlus2,
  Folder,
  GitBranch,
  Laptop,
  Play,
  RefreshCw,
  Rocket,
  Save,
  Search,
  Smartphone,
  Tablet,
  Trash2,
  Undo2,
} from "lucide-react";
import { api, type ProjectView } from "../lib/api";
import { useApp } from "../context";
import { ErrorBanner, Modal, Spinner, copyToClipboard } from "../ui";

interface ProjectFile {
  path: string;
  content: string;
}

const HIGHLIGHT_RE = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:const|let|var|function|return|if|else|for|while|class|new|import|from|export|default|async|await|try|catch|type|interface|true|false|null|undefined|this|extends|def|elif|lambda|pass|print)\b|\b\d+(?:\.\d+)?\b)/g;

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function highlight(code: string): string {
  let out = "";
  let last = 0;
  HIGHLIGHT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = HIGHLIGHT_RE.exec(code))) {
    out += escapeHtml(code.slice(last, m.index));
    const token = m[0];
    const cls = token.startsWith("//") || token.startsWith("/*") ? "c" : /^["'`]/.test(token) ? "s" : /^\d/.test(token) ? "n" : "k";
    out += `<span class="hl-${cls}">${escapeHtml(token)}</span>`;
    last = m.index + token.length;
  }
  out += escapeHtml(code.slice(last));
  return out;
}

export function ProjectEditor({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { toast } = useApp();
  const [project, setProject] = useState<ProjectView | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [versions, setVersions] = useState<{ version: number; at: number; note: string }[]>([]);
  const [activePath, setActivePath] = useState("index.html");
  const [draft, setDraft] = useState("");
  const [dirty, setDirty] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [device, setDevice] = useState<"desktop" | "tablet" | "phone">("desktop");
  const [consoleOutput, setConsoleOutput] = useState("");
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newPath, setNewPath] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [showTools, setShowTools] = useState(false);
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("main");
  const [commitMsg, setCommitMsg] = useState("Update from jolts");
  const preRef = useRef<HTMLPreElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.project(projectId);
      setProject(res.project);
      setFiles(res.files);
      setVersions(res.versions);
      const current = res.files.find((f) => f.path === activePath) || res.files.find((f) => f.path === res.project.entry) || res.files[0];
      if (current) {
        setActivePath(current.path);
        setDraft(current.content);
        setDirty(false);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [projectId, activePath]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const activeFile = useMemo(() => files.find((f) => f.path === activePath), [files, activePath]);

  function selectFile(path: string) {
    if (dirty && !window.confirm("Discard unsaved changes in the current file?")) return;
    const f = files.find((x) => x.path === path);
    if (!f) return;
    setActivePath(path);
    setDraft(f.content);
    setDirty(false);
  }

  async function save() {
    if (!activeFile) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.saveProjectFile(projectId, activePath, draft);
      setProject(res.project);
      setFiles(res.files);
      setDirty(false);
      setPreviewKey((k) => k + 1);
      const v = await api.projectVersions(projectId).catch(() => ({ versions: versions }));
      setVersions(v.versions);
      toast(`Saved ${activePath}.`, "good");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function createFile() {
    const path = newPath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
    if (!path) return;
    try {
      const res = await api.newProjectFile(projectId, path, "");
      setFiles(res.files);
      setActivePath(path);
      setDraft("");
      setDirty(false);
      setNewPath("");
      setShowNew(false);
      const p = await api.project(projectId);
      setProject(p.project);
      setVersions(p.versions);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function deleteFile(path: string) {
    if (!window.confirm(`Delete ${path}? You can't undo this deletion.`)) return;
    try {
      const res = await api.deleteProjectFile(projectId, path);
      setFiles(res.files);
      if (activePath === path) {
        const next = res.files[0];
        setActivePath(next?.path || "");
        setDraft(next?.content || "");
        setDirty(false);
      }
      setPreviewKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function searchReplace() {
    if (!findText) return;
    try {
      const res = await api.searchReplace(projectId, findText, replaceText);
      setFiles(res.files);
      const cur = res.files.find((f) => f.path === activePath);
      if (cur) {
        setDraft(cur.content);
        setDirty(false);
      }
      setPreviewKey((k) => k + 1);
      toast(`Replaced in ${res.changed} file${res.changed === 1 ? "" : "s"}.`, "good");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function run() {
    setRunning(true);
    setConsoleOutput("");
    try {
      const res = await api.runProject(projectId);
      setConsoleOutput(`${res.output}${res.error ? `\n\nError: ${res.error}` : ""}\n\n(${res.ms} ms)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setConsoleOutput(`Error: ${msg}`);
      setError(msg);
    } finally {
      setRunning(false);
    }
  }

  async function share() {
    try {
      const res = await api.shareProject(projectId);
      const url = `${window.location.origin}${res.path}`;
      await copyToClipboard(url);
      toast("Shareable preview link copied.", "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function publish() {
    try {
      const res = await api.publishProject(projectId);
      if (res.needsApproval) {
        toast("Publishing needs your approval. The card is in your chat — approve it there.", "info");
      } else if (res.published) {
        toast(`Published: ${res.path}`, "good");
        await load();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function unpublish() {
    try {
      await api.unpublishProject(projectId);
      toast("Unpublished.", "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function restore(version: number) {
    try {
      await api.restoreVersion(projectId, version);
      toast(`Restored v${version}.`, "good");
      await load();
      setPreviewKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function pushGithub() {
    try {
      const res = await api.pushGithub(projectId, { repo: repo.trim(), branch: branch.trim() || "main", message: commitMsg.trim() || "Update from jolts" });
      toast(`Pushed ${res.sha.slice(0, 7)} to GitHub.`, "good");
      window.open(res.url, "_blank", "noopener");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function syncScroll() {
    if (preRef.current && taRef.current) {
      preRef.current.scrollTop = taRef.current.scrollTop;
      preRef.current.scrollLeft = taRef.current.scrollLeft;
    }
  }

  const previewWidth = device === "phone" ? "390px" : device === "tablet" ? "768px" : "100%";
  const previewSrc = project ? `${project.previewPath}?v=${previewKey}` : "";

  return (
    <Modal title={project ? `Project · ${project.name}` : "Opening project…"} onClose={onClose} size="xl">
      <ErrorBanner message={error} />
      {!project ? (
        <div className="empty-state"><Spinner label="Loading project" /><p>Opening files…</p></div>
      ) : (
        <div className="editor-shell" style={{ margin: "-16px -18px", height: "calc(90dvh - 62px)" }}>
          <div className="editor-files">
            <div className="row" style={{ padding: "4px 4px 8px" }}>
              <span className="label grow">Files</span>
              <button className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => setShowNew((v) => !v)} aria-label="New file"><FilePlus2 size={14} /></button>
            </div>
            {showNew && (
              <div className="row" style={{ padding: "0 4px 8px" }}>
                <input className="input" style={{ height: 30, padding: "4px 8px", fontSize: 12 }} value={newPath} onChange={(e) => setNewPath(e.target.value)} placeholder="about.html" onKeyDown={(e) => e.key === "Enter" && void createFile()} autoFocus />
                <button className="btn sm" onClick={() => void createFile()}>Add</button>
              </div>
            )}
            {files.map((f) => (
              <div key={f.path} className="row" style={{ gap: 2 }}>
                <button className={f.path === activePath ? "on grow" : "grow"} onClick={() => selectFile(f.path)} style={{ flex: 1, minWidth: 0 }}>
                  <Folder size={13} /> <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{f.path}</span>
                </button>
                <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => void deleteFile(f.path)} aria-label={`Delete ${f.path}`}><Trash2 size={12} /></button>
              </div>
            ))}
            {files.length === 0 && <div className="hint" style={{ padding: 8 }}>No files yet. Add index.html to preview.</div>}
          </div>

          <div className="editor-main">
            <div className="editor-bar">
              <span className="mono tiny grow" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{activePath}{dirty ? " •" : ""}</span>
              <button className="btn sm" onClick={() => void save()} disabled={!dirty || saving}><Save size={13} /> {saving ? "Saving…" : "Save"}</button>
              <button className="btn sm" onClick={() => void run()} disabled={running}><Play size={13} /> {running ? "Running…" : "Run"}</button>
              <button className={`icon-btn ${showTools ? "on" : ""}`} onClick={() => setShowTools((v) => !v)} aria-label="Search and replace"><Search size={15} /></button>
            </div>
            {showTools && (
              <div className="col" style={{ padding: "8px 10px", borderBottom: "1px solid var(--line)", gap: 6 }}>
                <div className="row">
                  <input className="input" style={{ height: 30, padding: "4px 8px", fontSize: 12 }} placeholder="Find" value={findText} onChange={(e) => setFindText(e.target.value)} />
                  <input className="input" style={{ height: 30, padding: "4px 8px", fontSize: 12 }} placeholder="Replace with" value={replaceText} onChange={(e) => setReplaceText(e.target.value)} />
                  <button className="btn sm" onClick={() => void searchReplace()}>Replace all</button>
                </div>
                <div className="row wrap">
                  <span className="tiny muted">History:</span>
                  {versions.slice(-4).reverse().map((v) => (
                    <button key={v.version} className="btn sm ghost" onClick={() => void restore(v.version)} title={v.note}><Undo2 size={12} /> v{v.version}</button>
                  ))}
                  <button className="btn sm ghost" onClick={() => setShowTools(false)}><ChevronDown size={13} /></button>
                </div>
              </div>
            )}
            <div style={{ position: "relative", flex: 1, minHeight: 220, overflow: "hidden" }}>
              <pre ref={preRef} aria-hidden="true" className="code-area highlight" style={{ position: "absolute", inset: 0, margin: 0, pointerEvents: "none", overflow: "auto" }} dangerouslySetInnerHTML={{ __html: `${highlight(draft)}\n` }} />
              <textarea
                ref={taRef}
                className="code-area"
                aria-label="Code editor"
                spellCheck={false}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setDirty(true);
                }}
                onScroll={syncScroll}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                    e.preventDefault();
                    void save();
                  }
                  if (e.key === "Tab") {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    const next = `${draft.slice(0, start)}  ${draft.slice(end)}`;
                    setDraft(next);
                    setDirty(true);
                    window.requestAnimationFrame(() => {
                      el.selectionStart = el.selectionEnd = start + 2;
                    });
                  }
                }}
                style={{ position: "absolute", inset: 0, background: "transparent", color: "transparent", caretColor: "#fff", resize: "none" }}
              />
            </div>
            {consoleOutput && (
              <div className="console-panel" aria-label="Sandbox console output">
                <div className="row" style={{ marginBottom: 4 }}>
                  <strong className="tiny">Console</strong>
                  <span className="spacer" />
                  <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => setConsoleOutput("")} aria-label="Clear console">×</button>
                </div>
                {consoleOutput}
              </div>
            )}
          </div>

          <div className="preview-pane">
            <div className="preview-bar">
              <button className={`icon-btn ${device === "phone" ? "on" : ""}`} onClick={() => setDevice("phone")} aria-label="Phone preview"><Smartphone size={15} /></button>
              <button className={`icon-btn ${device === "tablet" ? "on" : ""}`} onClick={() => setDevice("tablet")} aria-label="Tablet preview"><Tablet size={15} /></button>
              <button className={`icon-btn ${device === "desktop" ? "on" : ""}`} onClick={() => setDevice("desktop")} aria-label="Desktop preview"><Laptop size={15} /></button>
              <button className="icon-btn" onClick={() => setPreviewKey((k) => k + 1)} aria-label="Refresh preview"><RefreshCw size={15} /></button>
              <span className="spacer" />
              <a className="icon-btn" href={project.previewPath} target="_blank" rel="noreferrer" aria-label="Open preview in new tab"><ExternalLink size={15} /></a>
              <a className="icon-btn" href={`/api/projects/${projectId}/export`} aria-label="Download project zip"><Download size={15} /></a>
              <button className="icon-btn" onClick={() => void share()} aria-label="Copy shareable preview link" title="Copy shareable preview link"><Code2 size={15} /></button>
            </div>
            <div className="preview-stage">
              <div className="preview-frame" style={{ width: previewWidth, maxWidth: "100%" }}>
                <iframe title="Live project preview" src={previewSrc} sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads" />
              </div>
            </div>
            <div style={{ padding: "8px 10px", borderTop: "1px solid var(--line)", display: "grid", gap: 6 }}>
              <div className="row wrap">
                {project.published && project.publishedPath ? (
                  <>
                    <a className="btn sm good" href={project.publishedPath} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Published link</a>
                    <button className="btn sm danger" onClick={() => void unpublish()}>Unpublish</button>
                  </>
                ) : (
                  <button className="btn sm primary" onClick={() => void publish()}><Rocket size={13} /> Publish (needs approval)</button>
                )}
                {project.sharedPreviewPath && (
                  <button className="btn sm" onClick={() => void copyToClipboard(`${window.location.origin}${project.sharedPreviewPath}`).then(() => toast("Preview link copied.", "good"))}>Copy preview link</button>
                )}
                {versions.length > 0 && <span className="tiny muted">v{project.version} · {versions.length} checkpoints</span>}
              </div>
              {showTools && (
                <div className="row wrap">
                  <GitBranch size={14} />
                  <input className="input" style={{ height: 28, padding: "3px 8px", fontSize: 12, width: 170 }} placeholder="owner/repo" value={repo} onChange={(e) => setRepo(e.target.value)} />
                  <input className="input" style={{ height: 28, padding: "3px 8px", fontSize: 12, width: 80 }} placeholder="branch" value={branch} onChange={(e) => setBranch(e.target.value)} />
                  <input className="input" style={{ height: 28, padding: "3px 8px", fontSize: 12, flex: 1, minWidth: 140 }} placeholder="Commit message" value={commitMsg} onChange={(e) => setCommitMsg(e.target.value)} />
                  <button className="btn sm" onClick={() => void pushGithub()} disabled={!repo.trim()}>Push</button>
                  <span className="tiny muted">Needs a connected GitHub token on this jolt.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
