import { useCallback, useEffect, useState } from "react";
import { BookOpen, Check, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { api, type Jolt, type SkillRec, type TaskView } from "../lib/api";
import { useApp } from "../context";
import { ErrorBanner, Modal, Spinner } from "../ui";

export function SkillsPage({ jolts }: { jolts: Jolt[] }) {
  const { toast } = useApp();
  const [skills, setSkills] = useState<SkillRec[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joltId, setJoltId] = useState(jolts.find((j) => j.isMain)?.id || jolts[0]?.id || "");
  const [target, setTarget] = useState("self");
  const [busyId, setBusyId] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [cat, setCat] = useState("Custom");
  const [summary, setSummary] = useState("");
  const [instructions, setInstructions] = useState("");
  const [permissions, setPermissions] = useState("files:read, files:write");
  const [safety, setSafety] = useState("Anything that sends, publishes, deletes or signs in still needs an approval card.");
  const [doneTasks, setDoneTasks] = useState<TaskView[]>([]);
  const [skillBusy, setSkillBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.skills(q.trim() || undefined, category || undefined);
      setSkills(res.skills);
      setCategories(res.categories);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [q, category]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 200);
    return () => window.clearTimeout(t);
  }, [load]);

  useEffect(() => {
    api.tasks({ status: "done" }).then((r) => setDoneTasks(r.tasks.slice(0, 8))).catch(() => {});
  }, []);

  useEffect(() => {
    if (!joltId && jolts[0]) setJoltId(jolts[0].id);
  }, [joltId, jolts]);

  async function install(skill: SkillRec) {
    if (!joltId) return;
    setBusyId(skill.id);
    try {
      const res = await api.installSkill(skill.id, joltId, target);
      toast(res.result, "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId("");
    }
  }

  async function toggle(skillId: string, jId: string, enabled: boolean) {
    try {
      await api.toggleJoltSkill(jId, skillId, enabled);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function remove(skillId: string, jId: string) {
    try {
      await api.removeJoltSkill(jId, skillId);
      toast("Skill removed from that jolt.", "good");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function createSkill() {
    if (!name.trim() || !instructions.trim()) {
      toast("A name and instructions are required.", "bad");
      return;
    }
    setSkillBusy(true);
    try {
      const res = await api.createSkill({
        name: name.trim(),
        category: cat.trim() || "Custom",
        summary: summary.trim() || `Created by you`,
        instructions: instructions.trim(),
        permissions: permissions.split(",").map((p) => p.trim()).filter(Boolean),
        safety: safety.trim(),
      });
      toast(`Skill “${res.skill.name}” created.`, "good");
      setCreateOpen(false);
      setName("");
      setSummary("");
      setInstructions("");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    } finally {
      setSkillBusy(false);
    }
  }

  async function saveTaskAsSkill(taskId: string) {
    try {
      const res = await api.skillFromTask(taskId);
      toast(`Drafted skill “${res.skill.name}” from the task.`, "good");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    }
  }

  const targetJoltName = jolts.find((j) => j.id === joltId)?.name || "jolt";

  return (
    <div className="page">
      <div className="page-inner">
        <div className="row wrap">
          <div className="grow">
            <h1>Skills</h1>
            <p className="sub">Skill packs teach a jolt repeatable steps, decision rules and safety boundaries. Install per jolt or for everybody, enable/disable per jolt, or save a successful task as a new skill.</p>
          </div>
          <button className="btn primary" onClick={() => setCreateOpen(true)}><Plus size={15} /> New skill</button>
        </div>
        <ErrorBanner message={error} />

        <div className="card">
          <div className="row wrap">
            <div className="row grow" style={{ minWidth: 220 }}>
              <Search size={15} className="muted" />
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search skills by name, category or summary" aria-label="Search skills" />
            </div>
            <select className="select" style={{ width: 170 }} value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category filter">
              <option value="">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select className="select" style={{ width: 180 }} value={joltId} onChange={(e) => setJoltId(e.target.value)} aria-label="Target jolt">
              {jolts.map((j) => <option key={j.id} value={j.id}>{j.name}{j.isMain ? " (main)" : ""}</option>)}
            </select>
            <select className="select" style={{ width: 190 }} value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Install scope">
              <option value="self">Install for {targetJoltName} only</option>
              <option value="everybody">Install for EVERY jolt</option>
            </select>
          </div>
          <div className="hint">The main jolt can also propose installing a skill for itself, another jolt or everybody — that always pauses for an approval card showing permissions.</div>
        </div>

        {loading && skills.length === 0 ? (
          <div className="empty-state"><Spinner label="Loading skills" /></div>
        ) : (
          <div className="grid-cards">
            {skills.map((s) => {
              const installed = s.installedFor || [];
              return (
                <div key={s.id} className="store-card">
                  <div className="row">
                    <div className="file-ico"><BookOpen size={17} /></div>
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700 }}>{s.name}</div>
                      <div className="tiny muted">{s.category} · {s.installs} install{s.installs === 1 ? "" : "s"}{s.builtin ? " · built in" : ""}</div>
                    </div>
                  </div>
                  <div className="hint">{s.summary}</div>
                  <div className="chips">
                    {s.permissions.map((p) => <span key={p} className="chip perm">{p}</span>)}
                  </div>
                  <div className="hint"><strong>Safety:</strong> {s.safety}</div>
                  <details>
                    <summary className="tiny muted" style={{ cursor: "pointer" }}>Instructions</summary>
                    <div className="hint" style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>{s.instructions}</div>
                  </details>
                  {installed.length > 0 && (
                    <div className="col" style={{ gap: 4 }}>
                      {installed.map((i) => {
                        const j = jolts.find((x) => x.id === i.joltId);
                        return (
                          <div key={i.joltId} className="row" style={{ gap: 4 }}>
                            <span className={`chip ${i.enabled ? "good" : ""}`}>{j?.name || i.joltId} · {i.enabled ? "on" : "off"}</span>
                            <button className="btn sm ghost" style={{ height: 24, padding: "0 6px" }} onClick={() => void toggle(s.id, i.joltId, !i.enabled)}>{i.enabled ? "Disable" : "Enable"}</button>
                            <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => void remove(s.id, i.joltId)} aria-label="Remove skill from jolt"><Trash2 size={12} /></button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <button className="btn primary" onClick={() => void install(s)} disabled={busyId === s.id || !joltId}>
                    <Check size={14} /> {busyId === s.id ? "Installing…" : target === "everybody" ? "Install for everybody" : `Install for ${targetJoltName}`}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className="section-label" style={{ padding: "10px 2px 2px" }}>Save a successful task as a skill</div>
        <div className="card">
          <div className="hint">Finished tasks can be turned into a reusable draft skill. The model extracts steps when available; otherwise jolts builds the draft from the task’s real tool-call steps. Nothing is faked.</div>
          {doneTasks.length === 0 && <div className="hint">No finished tasks yet.</div>}
          {doneTasks.map((t) => {
            const j = jolts.find((x) => x.id === t.joltId);
            return (
              <div key={t.id} className="row" style={{ gap: 8 }}>
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="tiny" style={{ fontWeight: 650 }}>{t.title}</span>
                  <span className="hint" style={{ display: "block" }}>{j?.name || "Jolt"} · {t.toolCalls.length} tool call{t.toolCalls.length === 1 ? "" : "s"}</span>
                </span>
                <button className="btn sm" onClick={() => void saveTaskAsSkill(t.id)}><Sparkles size={13} /> Save as skill</button>
              </div>
            );
          })}
        </div>
      </div>

      {createOpen && (
        <Modal
          title="Create a skill pack"
          onClose={() => setCreateOpen(false)}
          size="wide"
          footer={
            <>
              <button className="btn ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
              <button className="btn primary" onClick={() => void createSkill()} disabled={skillBusy}>{skillBusy ? "Creating…" : "Create skill"}</button>
            </>
          }
        >
          <div className="row wrap">
            <div className="field grow" style={{ minWidth: 200 }}><label htmlFor="sk-name">Name</label><input id="sk-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Weekly competitor scan" /></div>
            <div className="field" style={{ width: 160 }}><label htmlFor="sk-cat">Category</label><input id="sk-cat" className="input" value={cat} onChange={(e) => setCat(e.target.value)} maxLength={40} /></div>
          </div>
          <div className="field"><label htmlFor="sk-sum">Summary</label><input id="sk-sum" className="input" value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={300} placeholder="One line shown in the store" /></div>
          <div className="field"><label htmlFor="sk-ins">Instructions (numbered steps, decision rules, expected output)</label><textarea id="sk-ins" className="textarea" style={{ minHeight: 170 }} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder={"1. Search …\n2. Compare …\n3. Write a brief with Sources."} /></div>
          <div className="field"><label htmlFor="sk-perm">Permissions (comma separated)</label><input id="sk-perm" className="input mono" value={permissions} onChange={(e) => setPermissions(e.target.value)} /></div>
          <div className="field"><label htmlFor="sk-safe">Safety boundaries</label><textarea id="sk-safe" className="textarea" style={{ minHeight: 80 }} value={safety} onChange={(e) => setSafety(e.target.value)} /></div>
          <div className="hint">Custom skills appear only in your account. Installing a skill never grants credentials by itself; connectors still need their own connection.</div>
        </Modal>
      )}
    </div>
  );
}
