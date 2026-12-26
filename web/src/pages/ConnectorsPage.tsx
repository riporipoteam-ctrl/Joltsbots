import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Link2, Plug, Plus, RefreshCw, Shield, Trash2 } from "lucide-react";
import {
  api,
  type ConnectorDef,
  type ConnectorInstall,
  type Jolt,
} from "../lib/api";
import { useApp } from "../context";
import { Avatar, Confirm, ErrorBanner, InfoBanner, Modal, Spinner } from "../ui";

interface McpRec {
  id: string;
  name: string;
  url: string;
  tools: { name: string; description: string }[];
  lastError?: string | null;
}

export function ConnectorsPage({ jolts }: { jolts: Jolt[] }) {
  const { toast, config } = useApp();
  const [catalogue, setCatalogue] = useState<ConnectorDef[]>([]);
  const [installs, setInstalls] = useState<ConnectorInstall[]>([]);
  const [mcp, setMcp] = useState<McpRec[]>([]);
  const [oauthReady, setOauthReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joltId, setJoltId] = useState(jolts.find((j) => j.isMain)?.id || jolts[0]?.id || "");
  const [busyId, setBusyId] = useState("");
  const [tokenInstall, setTokenInstall] = useState<ConnectorInstall | null>(null);
  const [tokenValue, setTokenValue] = useState("");
  const [tokenLabel, setTokenLabel] = useState("");
  const [revokeInstall, setRevokeInstall] = useState<ConnectorInstall | null>(null);
  const [mcpName, setMcpName] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [mcpToken, setMcpToken] = useState("");
  const [mcpBusy, setMcpBusy] = useState(false);
  const [removeMcpId, setRemoveMcpId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.connectors();
      setCatalogue(res.catalogue);
      setInstalls(res.installs);
      setMcp(res.mcp);
      setOauthReady(res.oauthReady);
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
  useEffect(() => {
    if (!joltId && jolts[0]) setJoltId(jolts[0].id);
  }, [joltId, jolts]);

  const activeJolt = jolts.find((j) => j.id === joltId);

  async function install(def: ConnectorDef) {
    if (!joltId) return;
    setBusyId(def.id);
    setError(null);
    try {
      const res = await api.installConnector(def.id, joltId);
      toast(res.note || `${def.name} installed for ${activeJolt?.name || "the jolt"}.`, "good");
      await load();
      if (res.install.status === "needs_auth" && def.auth === "token") {
        setTokenInstall(res.install);
        setTokenValue("");
        setTokenLabel(def.name);
      } else if (res.install.status === "needs_auth" && def.auth === "oauth") {
        await connectOauth(res.install);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId("");
    }
  }

  async function connectOauth(install: ConnectorInstall) {
    if (!oauthReady) {
      toast("Google OAuth is not configured on this server. The operator must set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET.", "bad");
      return;
    }
    try {
      const res = await api.googleStart(install.connectorId, install.joltId);
      window.location.href = res.url;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      toast(msg, "bad");
    }
  }

  async function saveToken() {
    if (!tokenInstall) return;
    if (tokenValue.trim().length < 8) {
      toast("That token looks too short.", "bad");
      return;
    }
    try {
      await api.connectorToken(tokenInstall.id, tokenValue.trim(), tokenLabel.trim() || undefined);
      setTokenInstall(null);
      setTokenValue("");
      toast("Connector connected. Token stored encrypted on the server.", "good");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    }
  }

  async function revoke() {
    if (!revokeInstall) return;
    const id = revokeInstall.id;
    setRevokeInstall(null);
    try {
      await api.revokeConnector(id);
      toast("Access revoked and token cleared.", "good");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    }
  }

  async function addMcp() {
    if (!mcpUrl.trim().startsWith("https://")) {
      toast("Remote MCP servers must use an https URL.", "bad");
      return;
    }
    setMcpBusy(true);
    try {
      const res = await api.addMcp({ name: mcpName.trim() || "MCP server", url: mcpUrl.trim(), token: mcpToken.trim() || undefined });
      toast(res.server.lastError ? `Added, but tools/list failed: ${res.server.lastError}` : `Added ${res.server.name} · ${res.server.tools.length} tools discovered.`, res.server.lastError ? "bad" : "good");
      setMcpName("");
      setMcpUrl("");
      setMcpToken("");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    } finally {
      setMcpBusy(false);
    }
  }

  async function removeMcp() {
    if (!removeMcpId) return;
    const id = removeMcpId;
    setRemoveMcpId(null);
    try {
      await api.removeMcp(id);
      toast("MCP server removed.", "good");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "bad");
    }
  }

  return (
    <div className="page">
      <div className="page-inner">
        <div className="row wrap">
          <div className="grow">
            <h1>Connectors &amp; MCP</h1>
            <p className="sub">Install least-privilege connectors for a specific jolt. Tokens are encrypted server-side and never returned to the browser. Where a service has no free API (X), the jolt uses its own isolated browser instead.</p>
          </div>
          <div className="field" style={{ minWidth: 220 }}>
            <label htmlFor="connector-jolt">Install for jolt</label>
            <select id="connector-jolt" className="select" value={joltId} onChange={(e) => setJoltId(e.target.value)}>
              {jolts.map((j) => <option key={j.id} value={j.id}>{j.name}{j.isMain ? " (main)" : ""}</option>)}
            </select>
          </div>
        </div>

        <ErrorBanner message={error} />
        {!oauthReady && catalogue.some((c) => c.auth === "oauth") && (
          <InfoBanner>
            Google OAuth is not configured on this server yet. To connect Gmail, Calendar or Drive, the operator sets GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET (free in Google Cloud, no card) and adds this site’s callback URL. Token connectors (GitHub, Notion, Slack) work right now.
          </InfoBanner>
        )}
        {config?.providersReady && !config.providersReady.geminiConfigured && (
          <div className="warn-banner">No Gemini key is configured, so S1/S2 primary models fall back to the next configured provider (Groq, OpenRouter, or Pollinations anonymous).</div>
        )}

        {loading ? (
          <div className="empty-state"><Spinner label="Loading connectors" /></div>
        ) : (
          <>
            <div className="section-label" style={{ padding: "4px 2px" }}>Catalogue</div>
            <div className="grid-cards">
              {catalogue.map((def) => {
                const installedHere = installs.find((i) => i.connectorId === def.id && i.joltId === joltId && i.status !== "revoked");
                return (
                  <div key={def.id} className="store-card">
                    <div className="row">
                      <div className="file-ico"><Plug size={17} /></div>
                      <div className="grow">
                        <div style={{ fontWeight: 700 }}>{def.name}</div>
                        <div className="tiny muted">{def.category} · {def.auth === "oauth" ? "OAuth" : def.auth === "token" ? "API token" : "Own browser"}</div>
                      </div>
                      {installedHere?.status === "connected" && <span className="badge good">Connected</span>}
                    </div>
                    <div className="hint">{def.summary}</div>
                    <div className="chips">
                      {def.scopes.map((s) => <span key={s} className="chip perm">{s}</span>)}
                    </div>
                    <div className="hint">{def.actions.join(" · ")}</div>
                    {def.auth === "browser" && (
                      <div className="hint">No free API exists for this service. Your jolt signs in with its own isolated browser and every post always needs approval.</div>
                    )}
                    {def.authHint && <div className="hint">{def.authHint}</div>}
                    {def.env && <div className="hint mono">Server env: {def.env.join(", ")}</div>}
                    {installedHere ? (
                      <div className="row wrap">
                        {installedHere.status === "needs_auth" && def.auth !== "browser" && (
                          <button className="btn sm primary" onClick={() => def.auth === "oauth" ? void connectOauth(installedHere) : (setTokenInstall(installedHere), setTokenValue(""), setTokenLabel(def.name))}>
                            <Link2 size={13} /> Connect account
                          </button>
                        )}
                        {installedHere.status === "connected" && <span className="badge good"><Check size={11} /> Ready for {activeJolt?.name}</span>}
                        {installedHere.status !== "connected" && <span className="badge pending">Needs auth</span>}
                        <button className="btn sm ghost" onClick={() => setRevokeInstall(installedHere)}>Revoke</button>
                      </div>
                    ) : (
                      <button className="btn primary" onClick={() => void install(def)} disabled={busyId === def.id || !joltId}>
                        {busyId === def.id ? "Installing…" : `Install for ${activeJolt?.name || "jolt"}`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="section-label" style={{ padding: "10px 2px 2px" }}>Installed on your jolts</div>
            <div className="card">
              {installs.filter((i) => i.status !== "revoked").length === 0 && <div className="hint">No connectors installed yet.</div>}
              {installs.filter((i) => i.status !== "revoked").map((i) => {
                const j = jolts.find((x) => x.id === i.joltId);
                return (
                  <div key={i.id} className="file-item" style={{ cursor: "default" }}>
                    <Avatar spec={j?.avatar} size={30} isMain={j?.isMain} />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="file-name">{i.name} · {i.joltName || j?.name}</div>
                      <div className="file-meta">{i.accountLabel} · {i.scopes.join(", ") || "no extra scopes"} · {i.status.replace(/_/g, " ")}</div>
                    </div>
                    {i.status === "needs_auth" && i.auth !== "browser" && (
                      <button className="btn sm" onClick={() => i.auth === "oauth" ? void connectOauth(i) : (setTokenInstall(i), setTokenValue(""), setTokenLabel(i.name))}>Connect</button>
                    )}
                    <button className="btn sm ghost" onClick={() => setRevokeInstall(i)}>Revoke</button>
                  </div>
                );
              })}
            </div>

            <div className="section-label" style={{ padding: "10px 2px 2px" }}>Remote MCP servers</div>
            <div className="card">
              <div className="hint">Only remote https MCP servers can be added. The server performs a real <span className="mono">tools/list</span> request and shows any error instead of pretending it worked. Jolt tool calls are limited to the jolts on your account.</div>
              <div className="row wrap">
                <input className="input" style={{ width: 180 }} placeholder="Name (e.g. Linear)" value={mcpName} onChange={(e) => setMcpName(e.target.value)} />
                <input className="input" style={{ flex: 1, minWidth: 240 }} placeholder="https://mcp.example.com/mcp" value={mcpUrl} onChange={(e) => setMcpUrl(e.target.value)} />
                <input className="input" style={{ width: 180 }} type="password" placeholder="Bearer token (optional)" value={mcpToken} onChange={(e) => setMcpToken(e.target.value)} />
                <button className="btn primary" onClick={() => void addMcp()} disabled={mcpBusy || !mcpUrl.trim()}><Plus size={14} /> {mcpBusy ? "Checking…" : "Add MCP server"}</button>
              </div>
              {mcp.map((m) => (
                <div key={m.id} className="file-item" style={{ cursor: "default" }}>
                  <span className="file-ico"><Plug size={16} /></span>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="file-name">{m.name}</div>
                    <div className="file-meta">{m.url} · {m.tools.length} tools{m.lastError ? ` · last error: ${m.lastError}` : ""}</div>
                    {m.tools.length > 0 && <div className="chips" style={{ marginTop: 5 }}>{m.tools.slice(0, 8).map((t) => <span key={t.name} className="chip">{t.name}</span>)}</div>}
                  </div>
                  <button className="icon-btn" onClick={() => setRemoveMcpId(m.id)} aria-label="Remove MCP server"><Trash2 size={15} /></button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {tokenInstall && (
        <Modal
          title={`Connect ${tokenInstall.name}`}
          onClose={() => setTokenInstall(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setTokenInstall(null)}>Cancel</button>
              <button className="btn primary" onClick={() => void saveToken()}>Save token</button>
            </>
          }
        >
          <div className="hint">Paste a least-privilege token for <strong>{joltName(jolts, tokenInstall.joltId)}</strong>. It is encrypted with AES-256-GCM on the server and never sent back to any browser.</div>
          <div className="field"><label htmlFor="conn-label">Account label</label><input id="conn-label" className="input" value={tokenLabel} onChange={(e) => setTokenLabel(e.target.value)} placeholder="Work account" /></div>
          <div className="field"><label htmlFor="conn-token">Token</label><input id="conn-token" className="input mono" type="password" value={tokenValue} onChange={(e) => setTokenValue(e.target.value)} placeholder="Paste token" autoComplete="off" /></div>
          <div className="hint"><Shield size={12} style={{ verticalAlign: -1 }} /> Needed scopes: {tokenInstall.scopes.join(", ") || "as described in the catalogue"}.</div>
        </Modal>
      )}

      {revokeInstall && (
        <Confirm
          title={`Revoke ${revokeInstall.name}?`}
          body={`This clears the stored credential for ${revokeInstall.joltName || "this jolt"} and stops all access immediately. You can install it again later.`}
          confirmLabel="Revoke access"
          onCancel={() => setRevokeInstall(null)}
          onConfirm={() => void revoke()}
        />
      )}
      {removeMcpId && (
        <Confirm
          title="Remove this MCP server?"
          body="Its URL and stored token are deleted from your account."
          confirmLabel="Remove server"
          onCancel={() => setRemoveMcpId(null)}
          onConfirm={() => void removeMcp()}
        />
      )}
    </div>
  );
}

function joltName(jolts: Jolt[], id: string): string {
  return jolts.find((j) => j.id === id)?.name || "this jolt";
}
