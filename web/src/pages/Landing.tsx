import { Link } from "react-router-dom";
import { Glass } from "glisse";
import {
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  Clock,
  Globe,
  Layers,
  Monitor,
  Plug,
  Shield,
  Sparkles,
  Users,
  Zap,
} from "lucide-react";
import { useApp } from "../context";
import { Avatar } from "../ui";

export function Landing() {
  const { user, config } = useApp();
  const s1 = config?.limits?.s1;
  const s2 = config?.limits?.s2;
  const templates = config?.templates || [];
  const economy = config?.economy;

  return (
    <div className="landing">
      <nav className="land-nav">
        <Link to="/" className="brand">
          <span className="brand-mark">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" fill="white" />
            </svg>
          </span>
          jolts
        </Link>
        <div className="links" style={{ marginLeft: 12 }}>
          <a href="#how">How it works</a>
          <a href="#tiers">S1 &amp; S2</a>
          <a href="#templates">Templates</a>
          <a href="#glass">Design</a>
        </div>
        <div className="spacer" />
        {user ? (
          <Link to="/app" className="btn primary">Open app <ArrowRight size={15} /></Link>
        ) : (
          <>
            <Link to="/login" className="btn ghost">Sign in</Link>
            <Link to="/signup" className="btn primary">Start free</Link>
          </>
        )}
      </nav>

      <main className="land-main">
        <section className="hero">
          <div>
            <span className="eyebrow"><Sparkles size={14} /> AI teammates, not another chat window</span>
            <h1>
              Give real work to<br />
              <span className="grad">your jolts.</span>
            </h1>
            <p className="lede">
              One bot is a <strong>jolt</strong>. Your team is your jolts. Each one has its own isolated browser,
              its own computer and workspace, installable connectors and skills, and a main jolt that splits big
              jobs across the team and reports back with one answer.
            </p>
            <div className="cta-row">
              <Link to={user ? "/app" : "/signup"} className="btn primary lg">
                {user ? "Open your jolts" : "Create your team free"} <ArrowRight size={17} />
              </Link>
              <a href="#how" className="btn lg">See how it works</a>
            </div>
            <div className="trust-row">
              <span><Shield size={14} /> No card, ever</span>
              <span><Users size={14} /> S2 unlocks by invites + credits</span>
              <span><Plug size={14} /> Real connectors &amp; skills</span>
            </div>
          </div>

          <Glass className="hero-demo" style={{ borderRadius: 26, padding: 16 }} data-glisse-backdrop="">
            <div className="row" style={{ gap: 8, padding: "2px 4px" }}>
              <Avatar spec={{ type: "character", character: 0, color: "#7C5CFF", accent: "#38BDF8", accessory: "crown", seed: 11 }} size={32} isMain status="working" />
              <div className="grow">
                <div style={{ fontWeight: 700, fontSize: 14 }}>Chief of Staff <span className="badge main">Main</span></div>
                <div className="tiny muted">Splitting a task across the team</div>
              </div>
              <span className="badge s1">S1</span>
            </div>
            <div className="demo-msg user">Research three no-card analytics tools and build me a comparison page.</div>
            <div className="demo-msg plans">
              <div>Main → Researcher: gather sources in its own browser</div>
              <div>Main → Site Builder: build a comparison page in its workspace</div>
              <div>Main → Inbox Manager: draft the outreach note</div>
              <div style={{ color: "var(--good)" }}>Chief of Staff is collecting results…</div>
            </div>
            <div className="demo-msg">
              <div className="avatar avatar-sm" style={{ width: 28, height: 28 }}>
                <Avatar spec={{ type: "character", character: 3, color: "#2ED3B7", accent: "#FACC15", accessory: "glasses", seed: 23 }} size={28} status="working" />
              </div>
              <div>
                <strong>Researcher</strong> opened 4 sources in its own Chromium profile and saved a sourced brief to its Library.
                <div className="tiny muted" style={{ marginTop: 4 }}>Live preview updates beside the chat · no copy-paste needed</div>
              </div>
            </div>
            <div className="approval-card" style={{ margin: 0 }}>
              <div className="approval-head"><span className="approval-kind">Publish</span> Approve “Publish comparison page”?</div>
              <div className="approval-detail">The page becomes a public link. You can unpublish at any time.</div>
              <div className="approval-actions">
                <span className="btn sm good">Allow once</span>
                <span className="btn sm">Always allow</span>
                <span className="btn sm danger">Deny</span>
              </div>
            </div>
          </Glass>
        </section>

        <section className="section" id="how">
          <h2>One team, working in parallel — with guardrails you can see</h2>
          <p className="sub">
            A messenger-like workspace with a roster, group chats, approvals, live browser take-over and an in-app
            code editor. Everything a jolt does is visible and reversible.
          </p>
          <div className="feature-grid">
            <div className="feature glass">
              <div className="ico"><Monitor size={20} /></div>
              <h3>Every jolt owns its computer</h3>
              <p>Each jolt has an isolated Chromium profile, its own cookies and logins, its own files and downloads, and a live Computer panel you can take over to sign in or pass a check.</p>
            </div>
            <div className="feature glass">
              <div className="ico"><CrownIcon /></div>
              <h3>A main jolt commands the team</h3>
              <p>Your Chief of Staff splits big requests, assigns specialists, wakes their browsers, and collects one summary. Every handoff is shown in chat and every command is in the audit log.</p>
            </div>
            <div className="feature glass">
              <div className="ico"><Shield size={20} /></div>
              <h3>Approval cards before anything sensitive</h3>
              <p>Sending, publishing, deleting, buying, signing in or installing access pauses the task and asks you first. Allow once, always allow for that category, or deny.</p>
            </div>
            <div className="feature glass">
              <div className="ico"><BookOpen size={20} /></div>
              <h3>Skills &amp; connectors, installable by jolts</h3>
              <p>Install connector and skill packs with clear permission summaries — per jolt or for everybody. A jolt can propose installs, but new access always needs your approval.</p>
            </div>
            <div className="feature glass">
              <div className="ico"><Layers size={20} /></div>
              <h3>Code, preview and run inside jolts</h3>
              <p>Projects live in the jolt's workspace with an editor, version history, sandboxed runs, live device-size preview and one-tap publish. No copying code out to see it.</p>
            </div>
            <div className="feature glass">
              <div className="ico"><Globe size={20} /></div>
              <h3>Messenger flow, live status</h3>
              <p>Roster grouped by working, waiting and finished. Group chats, pinned teammates, routines with run history, memory you can edit, and global search across your work.</p>
            </div>
          </div>
        </section>

        <section className="section" id="tiers">
          <h2>Free means free. No card, no PayPal, no trial wall.</h2>
          <p className="sub">
            The free model tiers are shared across the project, so jolts runs announced fallback chains, fair queues and
            per-user daily caps. When a model is rate-limited it retries, falls back, and tells you which model answered.
          </p>
          <div className="tier-grid">
            <div className="tier-card glass">
              <h3>S1 <span className="badge s1">Free forever</span></h3>
              <div className="hint">Gemini Hydrogen first, with announced fallbacks through Flash-Lite, Gemma, Groq gpt-oss and Pollinations.</div>
              <ul className="tier-list">
                <li><Check size={15} color="var(--good)" /> {s1?.jolts ?? 3} jolts</li>
                <li><Check size={15} color="var(--good)" /> {s1?.parallelTasks ?? 2} tasks running in parallel</li>
                <li><Check size={15} color="var(--good)" /> {s1?.browsers ?? 1} awake browser at once</li>
                <li><Check size={15} color="var(--good)" /> {s1?.routines ?? 3} routines · {s1?.connectors ?? 2} connectors</li>
                <li><Check size={15} color="var(--good)" /> {s1?.memoryItems ?? 30} memories · {s1?.dailyRequests ?? 60} requests/day</li>
                <li><Check size={15} color="var(--good)" /> {s1?.sandboxSeconds ?? 5}s sandbox run cap</li>
              </ul>
              <div className="hint">Low / Medium / High effort. Max is S2 only.</div>
            </div>
            <div className="tier-card glass" style={{ borderColor: "rgba(56,189,248,.35)" }}>
              <h3>S2 <span className="badge s2">Invites + credits</span></h3>
              <div className="hint">Gemini Helium first, then fallbacks (including OpenRouter free models). Unlocked with earned credits or friends who join — never money.</div>
              <ul className="tier-list">
                <li><Check size={15} color="var(--accent-2)" /> {s2?.jolts ?? 12} jolts</li>
                <li><Check size={15} color="var(--accent-2)" /> {s2?.parallelTasks ?? 6} tasks running in parallel</li>
                <li><Check size={15} color="var(--accent-2)" /> {s2?.browsers ?? 3} awake browsers at once</li>
                <li><Check size={15} color="var(--accent-2)" /> {s2?.routines ?? 20} routines · {s2?.connectors ?? 12} connectors</li>
                <li><Check size={15} color="var(--accent-2)" /> {s2?.memoryItems ?? 200} memories · {s2?.dailyRequests ?? 150} requests/day</li>
                <li><Check size={15} color="var(--accent-2)" /> Max effort (xhigh), {s2?.sandboxSeconds ?? 15}s sandbox cap</li>
              </ul>
              <div className="hint">
                {economy
                  ? `${economy.inviteRewardDays} S2 days per ${economy.invitesPerReward} successful invite, ${economy.creditsPerS2Day} credits per S2 day, +${economy.dailyCreditReward} daily credits.`
                  : "Invite rewards and credit prices are set by the operator."}
              </div>
            </div>
          </div>
        </section>

        <section className="section" id="templates">
          <h2>Start with a team that already knows the job</h2>
          <p className="sub">Copy a template, edit its instructions and connect your own tools. Private memory and files are never included in a shared template.</p>
          <div className="grid-cards">
            {templates.slice(0, 5).map((t) => (
              <Link key={t.slug} to={user ? "/app/templates" : "/signup"} className="store-card glass">
                <div className="row">
                  <Avatar spec={t.avatar} size={40} isMain={t.badge === "Main"} />
                  <div className="grow">
                    <div style={{ fontWeight: 700 }}>{t.name}</div>
                    <div className="tiny muted">{t.role}</div>
                  </div>
                  {t.badge && <span className="badge main">{t.badge}</span>}
                </div>
                <div className="hint">{t.description}</div>
                <div className="chips">
                  {t.skills.map((s) => <span key={s} className="chip">{s.replace(/-/g, " ")}</span>)}
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section className="section" id="glass">
          <h2>Liquid Glass chrome, readable by default</h2>
          <p className="sub">
            Glisse gives the website's floating chrome real refraction and lit rims over the app's aurora backdrop.
            MacOS-style Reduce Transparency and Reduce Motion settings, plus unsupported-browser fallbacks, swap the
            glass for solid, readable surfaces. The iOS and Android apps use their platforms' native glass with the
            same fallbacks.
          </p>
          <div className="feature-grid">
            <div className="feature glass"><div className="ico"><Sparkles size={20} /></div><h3>Glisse on web</h3><p>Sidebars, toolbars, sheets, controls and cards use Glisse's MIT-licensed Liquid Glass material with solid fallbacks.</p></div>
            <div className="feature glass"><div className="ico"><Zap size={20} /></div><h3>Springy, not noisy</h3><p>Panel transitions, approval cards and status changes use short springs, and collapse to instant when motion is reduced.</p></div>
            <div className="feature glass"><div className="ico"><Bot size={20} /></div><h3>Your team, your control</h3><p>Pause the whole team with one tap, cap delegation depth and child tasks, review the audit log, delete memories, export or delete your account.</p></div>
          </div>
        </section>
      </main>

      <footer className="foot">
        <div>
          <div className="brand" style={{ fontSize: 16 }}><span className="brand-mark" style={{ width: 24, height: 24 }}><Zap size={13} /></span> jolts</div>
          <div className="tiny" style={{ marginTop: 6 }}>AI teammates with their own browsers and computers.</div>
        </div>
        <div className="row wrap" style={{ gap: 16 }}>
          <Link to="/signup">Create an account</Link>
          <Link to="/login">Sign in</Link>
          <a href="#tiers">Limits</a>
          <span>© {new Date().getFullYear()} jolts</span>
        </div>
      </footer>
    </div>
  );
}

function CrownIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8l4.5 3L12 5l4.5 6L21 8l-2 11H5L3 8z" />
    </svg>
  );
}
