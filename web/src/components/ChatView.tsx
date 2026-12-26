import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  Check,
  Download,
  FileText,
  Image as ImageIcon,
  Mic,
  Paperclip,
  Send,
  Shield,
  X,
} from "lucide-react";
import {
  api,
  type ApprovalView,
  type ChatSummary,
  type Effort,
  type Jolt,
  type Message,
  type TaskView,
} from "../lib/api";
import { useApp } from "../context";
import { Avatar, EffortControl, EmptyState, ErrorBanner, PrettyStatus, Spinner } from "../ui";

interface ChatViewProps {
  chat: ChatSummary | null;
  jolts: Jolt[];
  onOpenDetail: (joltId: string) => void;
  refreshLists: () => Promise<void>;
}

export function ChatView({ chat, jolts, onOpenDetail, refreshLists }: ChatViewProps) {
  const { user, config, toast, refreshMe } = useApp();
  const [messages, setMessages] = useState<Message[]>([]);
  const [tasks, setTasks] = useState<TaskView[]>([]);
  const [approvals, setApprovals] = useState<ApprovalView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [effort, setEffort] = useState<Effort>(user?.settings.defaultEffort || "medium");
  const [target, setTarget] = useState<string>("");
  const [listening, setListening] = useState(false);
  const [uploading, setUploading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<unknown>(null);

  const chatJolts = useMemo(
    () => chat ? chat.joltIds.map((id) => jolts.find((j) => j.id === id)).filter(Boolean) as Jolt[] : [],
    [chat, jolts],
  );
  const targetJolt = useMemo(() => {
    if (!chat) return undefined;
    if (chat.kind === "dm") return chatJolts[0];
    return chatJolts.find((j) => j.id === target) || chatJolts.find((j) => j.isMain) || chatJolts[0];
  }, [chat, chatJolts, target]);
  const allowMax = Boolean(config?.limits?.[user?.tier || "s1"]?.allowMaxEffort && user?.tier === "s2");

  useEffect(() => {
    if (targetJolt?.effortDefault) setEffort(targetJolt.effortDefault);
  }, [targetJolt?.id, targetJolt?.effortDefault]);

  const load = useCallback(async (quiet = false) => {
    if (!chat) {
      setMessages([]);
      setTasks([]);
      setApprovals([]);
      return;
    }
    if (!quiet) setLoading(true);
    try {
      const [m, a] = await Promise.all([api.messages(chat.id), api.approvals(true)]);
      setMessages(m.messages);
      setTasks(m.tasks);
      setApprovals(a.approvals);
      setError(null);
    } catch (err) {
      if (!quiet) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [chat]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!chat) return;
    const t = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void load(true);
    }, 1800);
    return () => window.clearInterval(t);
  }, [chat, load]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, tasks.length, approvals.length]);

  useEffect(() => {
    return () => {
      const rec = recognitionRef.current as { stop?: () => void } | null;
      rec?.stop?.();
    };
  }, []);

  async function send() {
    const content = text.trim();
    if (!content || !chat || sending) return;
    setSending(true);
    setError(null);
    const wasText = content;
    setText("");
    try {
      if (chat.kind === "group") {
        const ids = target ? [target] : chat.joltIds;
        const res = target
          ? await api.send(chat.id, { content, effort, joltId: target }).then((r) => ({ failures: r.error ? [r.error] : [] }))
          : await api.broadcast(chat.id, { content, effort, joltIds: ids });
        if (res.failures.length) toast(res.failures[0]!, "bad");
      } else {
        const res = await api.send(chat.id, { content, effort });
        if (res.error) toast(res.error, "bad");
      }
      await load(true);
      await refreshLists();
      void refreshMe();
    } catch (err) {
      setText(wasText);
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toast(msg, "bad");
    } finally {
      setSending(false);
    }
  }

  async function decide(id: string, decision: "once" | "always" | "deny") {
    try {
      await api.decide(id, decision);
      toast(decision === "deny" ? "Denied." : decision === "always" ? "Approved and remembered for this category." : "Approved once.", "good");
      await load(true);
      await refreshLists();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    }
  }

  async function onFilePicked(file: File) {
    if (!chat) return;
    const jolt = targetJolt || chatJolts[0];
    if (!jolt) return;
    if (file.size > 8 * 1024 * 1024) {
      toast("Files can be up to 8 MB.", "bad");
      return;
    }
    setUploading(true);
    try {
      const dataBase64 = await fileToBase64(file);
      const res = await api.uploadFile({ joltId: jolt.id, name: file.name, mime: file.type || "application/octet-stream", dataBase64, kind: file.type.startsWith("image/") ? "media" : "upload" });
      setText((t) => `${t}${t ? "\n" : ""}Attached file: ${res.file.name} (in ${jolt.name}'s Library)`);
      toast(`Uploaded ${res.file.name} to ${jolt.name}'s Library.`, "good");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function toggleDictation() {
    if (listening) {
      const rec = recognitionRef.current as { stop?: () => void } | null;
      rec?.stop?.();
      setListening(false);
      return;
    }
    const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) {
      toast("Voice dictation isn’t available in this browser. Type your message instead.", "bad");
      return;
    }
    const rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
      let transcript = "";
      for (let i = 0; i < ev.results.length; i++) transcript += ev.results[i]?.[0]?.transcript || "";
      if (transcript) setText((t) => `${t}${t ? " " : ""}${transcript}`);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => {
      setListening(false);
      toast("Dictation stopped. Check the browser microphone permission and try again.", "bad");
    };
    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }

  if (!chat) {
    return (
      <div className="main-col">
        <EmptyState
          title="Pick a jolt or start a group chat"
          body="Your roster is on the left, or the menu button if you’re on a phone. Ask a jolt for something concrete and it will get to work."
        />
      </div>
    );
  }

  const activeTasks = tasks.filter((t) => ["queued", "working", "needs_approval", "blocked"].includes(t.status));
  const anyWorking = activeTasks.some((t) => t.status === "working" || t.status === "queued");
  const approvalById = new Map(approvals.map((a) => [a.id, a]));
  const titleJolts = chatJolts.length ? chatJolts : chat.jolts.map((j) => jolts.find((x) => x.id === j.id)).filter(Boolean) as Jolt[];

  return (
    <div className="main-col">
      <div className="chat-scroll" ref={scrollRef}>
        <div className="chat-inner">
          {loading && messages.length === 0 && (
            <div className="empty-state"><Spinner label="Loading messages" /><p>Loading conversation…</p></div>
          )}
          <ErrorBanner message={error} />
          {!loading && messages.length === 0 && (
            <EmptyState
              title={chat.kind === "group" ? "Start the group conversation" : `Message ${titleJolts[0]?.name || chat.title}`}
              body={
                chat.kind === "group"
                  ? "Ask everyone at once, or address one jolt. Handoffs and results appear here."
                  : `Give ${titleJolts[0]?.name || "your jolt"} a task. It can use its own browser, computer, connectors and skills.`
              }
            />
          )}

          {messages.map((m) => {
            if (m.kind === "approval") {
              const aid = String(m.meta?.approvalId || "");
              const a = approvalById.get(aid);
              const title = a?.title || String(m.meta?.title || "Approval needed");
              const detail = a?.detail || String(m.meta?.detail || "");
              const status = a?.status || "pending";
              const pending = status === "pending";
              return (
                <div key={m.id} className={`approval-card ${pending ? "" : "done"}`}>
                  <div className="approval-head">
                    <span className="approval-kind">{a?.kind || String(m.meta?.kind || "approval")}</span>
                    {title}
                  </div>
                  <div className="approval-detail">{detail}</div>
                  {a?.scopeNote && <div className="hint">{a.scopeNote}</div>}
                  {pending ? (
                    <div className="approval-actions">
                      <button className="btn good" onClick={() => void decide(aid, "once")}>Allow once</button>
                      <button className="btn" onClick={() => void decide(aid, "always")}>Always allow</button>
                      <button className="btn danger" onClick={() => void decide(aid, "deny")}>Deny</button>
                    </div>
                  ) : (
                    <div className="row wrap">
                      <span className={`badge ${status === "denied" || status === "expired" ? "bad" : "good"}`}>{status.replace(/_/g, " ")}</span>
                      {a?.result && <span className="hint">{a.result}</span>}
                    </div>
                  )}
                  <div className="tiny muted">Approval cards expire after 24 hours. Nothing sensitive runs until you choose.</div>
                </div>
              );
            }
            if (m.kind === "handoff") {
              return (
                <div key={m.id} className="msg-row system">
                  <div className="handoff-line"><Bot size={13} /> {m.content}</div>
                </div>
              );
            }
            if (m.kind === "system" || m.fromType === "system") {
              return (
                <div key={m.id} className="msg-row system">
                  <div className="bubble system-line">{m.content}</div>
                </div>
              );
            }
            if (m.fromType === "user") {
              return (
                <div key={m.id} className="msg-row user">
                  <div className="msg-col">
                    <div className="bubble">{m.content}</div>
                    <div className="msg-meta">{new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}{m.meta?.effort ? ` · ${String(m.meta.effort)} effort` : ""}</div>
                  </div>
                </div>
              );
            }
            const jolt = jolts.find((j) => j.id === m.fromJoltId);
            const meta = m.meta || {};
            return (
              <div key={m.id} className="msg-row">
                <Avatar spec={jolt?.avatar || m.fromAvatar} size={32} isMain={jolt?.isMain} status={jolt?.status} />
                <div className="msg-col">
                  <div className="msg-meta">
                    <strong style={{ color: "var(--text-2)" }}>{m.fromName || jolt?.name || "Jolt"}</strong>
                    {m.toName && <span>→ {m.toName}</span>}
                    <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                  </div>
                  <div className="bubble">{m.content}</div>
                  {m.file && (
                    m.file.mime.startsWith("image/") ? (
                      <a className="msg-artifact" href={`/api/files/${m.file.id}/raw`} target="_blank" rel="noreferrer">
                        <img src={`/api/files/${m.file.id}/raw`} alt={m.file.name} loading="lazy" />
                      </a>
                    ) : (
                      <a className="file-item" href={`/api/files/${m.file.id}/raw`} target="_blank" rel="noreferrer">
                        <span className="file-ico"><FileText size={17} /></span>
                        <span className="grow"><span className="file-name">{m.file.name}</span><span className="file-meta" style={{ display: "block" }}>{m.file.mime}</span></span>
                        <Download size={15} />
                      </a>
                    )
                  )}
                  {(Boolean(meta.model) || Boolean(meta.fallbacks)) && (
                    <div className="msg-meta">
                      {meta.model ? `answered by ${String(meta.model)}` : ""}
                      {Array.isArray(meta.fallbacks) && meta.fallbacks.length ? ` · fell back from ${meta.fallbacks.join(", ")}` : ""}
                      {meta.effort ? ` · ${String(meta.effort)} effort` : ""}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {activeTasks.map((t) => {
            const j = jolts.find((x) => x.id === t.joltId);
            return (
              <div key={t.id} className="task-strip">
                <div className="task-strip-head">
                  <Avatar spec={j?.avatar} size={20} isMain={j?.isMain} status={t.status === "working" ? "working" : undefined} />
                  <span className="grow">{j?.name || "Jolt"} · {t.title}</span>
                  <PrettyStatus status={t.status} />
                  {t.effort === "max" && <span className="badge s2">Max</span>}
                </div>
                <div className="task-strip-label">{t.progress.label || t.status} · {t.progress.step}/{t.progress.total} steps{t.modelUsed ? ` · ${t.modelUsed}` : ""}</div>
                <div className="mini-progress"><i style={{ width: `${Math.min(100, Math.max(6, (t.progress.step / Math.max(1, t.progress.total)) * 100))}%` }} /></div>
                {t.activity.length > 0 && (
                  <div className="task-activity">
                    {t.activity.slice(-3).map((a, i) => <div key={`${t.id}-${i}`}>{new Date(a.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {a.text}</div>)}
                  </div>
                )}
                {t.error && <div className="bad-banner">{t.error}</div>}
              </div>
            );
          })}

          {anyWorking && (
            <div className="msg-row">
              <Avatar spec={titleJolts[0]?.avatar} size={30} isMain={titleJolts[0]?.isMain} status="working" />
              <div className="bubble"><Spinner label="Jolt is working" /></div>
            </div>
          )}
        </div>
      </div>

      <div className="composer-wrap">
        <div className="composer">
          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !(e.nativeEvent as { isComposing?: boolean }).isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={`Message ${chat.kind === "group" ? "the group" : targetJolt?.name || "your jolt"}…  (Enter to send, Shift+Enter for a new line)`}
            rows={1}
            aria-label="Message"
          />
          <div className="composer-row">
            <input
              ref={fileRef}
              type="file"
              accept="image/*,text/*,application/pdf,application/json,audio/*,video/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onFilePicked(f);
              }}
            />
            <button className="icon-btn" type="button" aria-label="Attach a file to this jolt’s Library" title="Upload to Library (8 MB max)" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? <Spinner label="Uploading" /> : <Paperclip size={17} />}
            </button>
            <button className={`icon-btn ${listening ? "on" : ""}`} type="button" aria-label={listening ? "Stop dictation" : "Dictate a message"} title="Voice dictation" onClick={toggleDictation}>
              {listening ? <X size={17} /> : <Mic size={17} />}
            </button>
            {chat.kind === "group" && (
              <select
                className="select"
                aria-label="Who should answer?"
                style={{ width: "auto", height: 34, padding: "0 30px 0 10px", fontSize: 12.5 }}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              >
                <option value="">All jolts (broadcast)</option>
                {chatJolts.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
              </select>
            )}
            <EffortControl value={effort} onChange={setEffort} allowMax={allowMax} compact />
            <span className="spacer" />
            {sending && <span className="hint">Sending…</span>}
            <button className="send-btn" type="button" onClick={() => void send()} disabled={!text.trim() || sending} aria-label="Send message">
              <Send size={18} />
            </button>
          </div>
        </div>
        <div className="hint" style={{ maxWidth: 860, margin: "6px auto 0", display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <span><Shield size={12} style={{ verticalAlign: -1 }} /> Sensitive actions ask first.</span>
          {config?.models?.tiers?.[user?.tier || "s1"] && <span>{config.models.tiers[user?.tier || "s1"].name} · {config.models.tiers[user?.tier || "s1"].model} + fallbacks</span>}
          {user?.tier === "s1" && <span>Max effort needs S2 (invites or credits).</span>}
        </div>
      </div>
    </div>
  );
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: () => void;
  start: () => void;
  stop: () => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.includes(",") ? result.slice(result.indexOf(",") + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}
