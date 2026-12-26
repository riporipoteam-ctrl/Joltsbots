import { useCallback, useEffect, useState } from "react";
import { Switch } from "glisse";
import { Clock, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api, type Jolt, type RoutineView } from "../lib/api";
import { useApp } from "../context";
import { Avatar, Confirm, ErrorBanner, Spinner, tagTone } from "../ui";

const SCHEDULES = [
  ["every_5m", "Every 5 minutes"],
  ["every_15m", "Every 15 minutes"],
  ["hourly", "Hourly"],
  ["every_3h", "Every 3 hours"],
  ["every_6h", "Every 6 hours"],
  ["every_12h", "Every 12 hours"],
  ["daily_08:00", "Daily at 08:00"],
  ["daily_20:00", "Daily at 20:00"],
  ["weekly_mon_09:00", "Weekly on Monday at 09:00"],
];
const TRIGGERS = [
  ["manual", "Manual only"],
  ["new_email", "Event: new email (manual sync check)"],
  ["new_pr", "Event: new pull request (manual sync check)"],
  ["new_message", "Event: new message (manual sync check)"],
  ["daily_digest", "Event: daily digest"],
];

export function RoutinesPage({ jolts }: { jolts: Jolt[] }) {
  const { toast } = useApp();
  const [routines, setRoutines] = useState<RoutineView[]>([]);
  const [limits, setLimits] = useState<{ label: string; routines: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joltId, setJoltId] = useState(jolts.find((j) => j.isMain)?.id || jolts[0]?.id || "");
  const [name, setName] = useState("");
  const [schedule, setSchedule] = useState("daily_08:00");
  const [trigger, setTrigger] = useState("manual");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await api.routines();
      setRoutines(res.routines);
      setLimits(res.limits);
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
    }, 5000);
    return () => window.clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!joltId && jolts[0]) setJoltId(jolts[0].id);
  }, [joltId, jolts]);

  async function create() {
    if (!joltId || !name.trim() || !prompt.trim()) {
      toast("Pick a jolt and give the routine a name and prompt.", "bad");
      return;
    }
    setBusy(true);
    try {
      await api.createRoutine({ joltId, name: name.trim(), schedule, trigger, prompt: prompt.trim() });
      setName("");
      setPrompt("");
      toast("Routine created.", "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(r: RoutineView, enabled: boolean) {
    try {
      await api.updateRoutine(r.id, { enabled });
      toast(enabled ? "Routine resumed." : "Routine paused.", "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function run(r: RoutineView) {
    try {
      await api.runRoutine(r.id);
      toast(`“${r.name}” started.`, "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function remove() {
    if (!deleteId) return;
    const id = deleteId;
    setDeleteId(null);
    try {
      await api.deleteRoutine(id);
      toast("Routine deleted.", "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function syncTrigger(t: string) {
    setSyncBusy(t);
    try {
      const res = await api.fireTrigger(t);
      toast(`${res.fired.length} fired, ${res.skipped.length} skipped${res.skipped.length ? ` (${res.skipped[0]})` : ""}.`, res.fired.length ? "good" : "info");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncBusy("");
    }
  }

  return (
    <div className="page">
      <div className="page-inner">
        <div className="row wrap">
          <div className="grow">
            <h1>Routines</h1>
            <p className="sub">Assign a workflow to a jolt on a schedule or event trigger. Schedules run on the server clock while the server is up; a missed window runs once on the next boot. Event triggers fire from the manual sync buttons below — nothing is faked.</p>
          </div>
          {limits && <span className="badge s1">{limits.label} · {routines.length}/{limits.routines} routines</span>}
        </div>
        <ErrorBanner message={error} />

        <div className="card">
          <div className="card-title">New routine</div>
          <div className="row wrap">
            <div className="field" style={{ minWidth: 170, flex: 1 }}>
              <label htmlFor="r-jolt">Jolt</label>
              <select id="r-jolt" className="select" value={joltId} onChange={(e) => setJoltId(e.target.value)}>
                {jolts.map((j) => <option key={j.id} value={j.id}>{j.name}{j.isMain ? " (main)" : ""}</option>)}
              </select>
            </div>
            <div className="field" style={{ minWidth: 180, flex: 1 }}>
              <label htmlFor="r-name">Name</label>
              <input id="r-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Morning inbox digest" maxLength={80} />
            </div>
            <div className="field" style={{ minWidth: 190, flex: 1 }}>
              <label htmlFor="r-schedule">Schedule</label>
              <select id="r-schedule" className="select" value={schedule} onChange={(e) => setSchedule(e.target.value)}>
                {SCHEDULES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div className="field" style={{ minWidth: 210, flex: 1 }}>
              <label htmlFor="r-trigger">Trigger</label>
              <select id="r-trigger" className="select" value={trigger} onChange={(e) => setTrigger(e.target.value)}>
                {TRIGGERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="r-prompt">Workflow prompt</label>
            <textarea id="r-prompt" className="textarea" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Check unread mail, list the 5 most important items, save a page in the Library, then summarize in a message." />
          </div>
          <div className="row wrap">
            <button className="btn primary" onClick={() => void create()} disabled={busy}><Plus size={15} /> {busy ? "Creating…" : "Create routine"}</button>
            <span className="hint"><Clock size={12} style={{ verticalAlign: -1 }} /> Routine runs count against your daily request cap and show usage per run.</span>
          </div>
        </div>

        <div className="card">
          <div className="card-title">Event trigger sync</div>
          <div className="hint">These buttons check now and fire every enabled routine with that trigger. They never pretend a background watcher exists.</div>
          <div className="row wrap">
            {["new_email", "new_pr", "new_message", "daily_digest"].map((t) => (
              <button key={t} className="btn sm" onClick={() => void syncTrigger(t)} disabled={syncBusy === t}>
                <RefreshCw size={13} /> {syncBusy === t ? "Checking…" : `Sync ${t.replace(/_/g, " ")}`}
              </button>
            ))}
          </div>
        </div>

        {loading && routines.length === 0 ? (
          <div className="empty-state"><Spinner label="Loading routines" /></div>
        ) : routines.length === 0 ? (
          <div className="empty-state"><h3>No routines yet</h3><p>Create one above. A routine runs its prompt as a task for the selected jolt and records success or failure with the reason.</p></div>
        ) : (
          routines.map((r) => {
            const j = jolts.find((x) => x.id === r.joltId);
            return (
              <div key={r.id} className="card">
                <div className="row" style={{ alignItems: "flex-start" }}>
                  <Avatar spec={j?.avatar || r.joltAvatar} size={38} isMain={j?.isMain} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row wrap">
                      <strong>{r.name}</strong>
                      <span className={`badge ${r.enabled ? "good" : "s1"}`}>{r.enabled ? "Enabled" : "Paused"}</span>
                    </div>
                    <div className="hint">{r.joltName || j?.name} · {r.schedule.replace(/_/g, " ")} · trigger: {r.trigger.replace(/_/g, " ")}</div>
                    <div className="hint">Next run: {r.nextRunAt ? new Date(r.nextRunAt).toLocaleString() : "manual / on trigger"} · Last run: {r.lastRunAt ? new Date(r.lastRunAt).toLocaleString() : "never"}</div>
                  </div>
                  <Switch aria-label={`${r.enabled ? "Pause" : "Resume"} ${r.name}`} checked={r.enabled} onCheckedChange={(v) => void toggle(r, v)} />
                </div>
                <div className="hint" style={{ whiteSpace: "pre-wrap" }}>{r.prompt}</div>
                <div className="row wrap">
                  <button className="btn sm primary" onClick={() => void run(r)}><Play size={13} /> Run now</button>
                  <button className="btn sm danger" onClick={() => setDeleteId(r.id)}><Trash2 size={13} /> Delete</button>
                </div>
                {r.runs.length > 0 && (
                  <div className="col" style={{ gap: 4 }}>
                    <div className="label">Run history</div>
                    {r.runs.slice(0, 10).map((run) => (
                      <div key={run.id} className="row" style={{ alignItems: "flex-start", gap: 8 }}>
                        <span className={`status-pill ${tagTone(run.status === "success" ? "done" : run.status === "failed" ? "failed" : "working")}`}>{run.status}</span>
                        <span className="tiny muted nowrap">{new Date(run.at).toLocaleString()}</span>
                        <span className="hint grow">{run.summary || run.error || run.model || ""}{run.seconds != null ? ` · ${run.seconds}s` : ""}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
      {deleteId && (
        <Confirm
          title="Delete this routine?"
          body="Its run history is deleted too. Tasks it already started remain in your task history."
          confirmLabel="Delete routine"
          onCancel={() => setDeleteId(null)}
          onConfirm={() => void remove()}
        />
      )}
    </div>
  );
}
