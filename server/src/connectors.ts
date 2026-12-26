import { HttpError, now } from "./util.ts";
import { state, type Jolt, type User } from "./db.ts";

// ---------------------------------------------------------------------------
// Real connector calls. When no credential exists the connector honestly
// reports it needs auth — never faked.
// ---------------------------------------------------------------------------

interface TokenCache {
  token: string;
  expiresAt: number;
}

const oauthCache = new Map<string, TokenCache>();

async function refreshGoogleToken(userId: string, installId: string, credentialEnc: string): Promise<string> {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID || "";
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET || "";
  if (!clientId || !clientSecret) throw new HttpError(501, "Google OAuth is not configured on this server (GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET).");
  const { decryptSecret } = await import("./crypto.ts");
  const refresh = decryptSecret(credentialEnc, `connector:${installId}`);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refresh,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new HttpError(401, `Google token refresh failed (${res.status}). Reconnect the connector. ${body.slice(0, 200)}`);
  }
  const json = (await res.json()) as { access_token: string; expires_in: number };
  oauthCache.set(installId, { token: json.access_token, expiresAt: now() + (json.expires_in - 60) * 1000 });
  return json.access_token;
}

async function googleToken(user: User, jolt: Jolt, connectorId: string): Promise<string | null> {
  const install = state.connectors.find(
    (c) => c.userId === user.id && c.joltId === jolt.id && c.connectorId === connectorId && c.status === "connected",
  );
  if (!install || !install.credentialEnc) return null;
  const cached = oauthCache.get(install.id);
  if (cached && cached.expiresAt > now()) return cached.token;
  return refreshGoogleToken(user.id, install.id, install.credentialEnc);
}

async function bearerFor(user: User, jolt: Jolt, connectorId: string): Promise<string | null> {
  const install = state.connectors.find(
    (c) => c.userId === user.id && c.joltId === jolt.id && c.connectorId === connectorId && c.status === "connected",
  );
  if (!install || !install.credentialEnc) return null;
  const { decryptSecret } = await import("./crypto.ts");
  try {
    return decryptSecret(install.credentialEnc, `connector:${install.id}`);
  } catch {
    return null;
  }
}

function needAuth(connectorName: string): string {
  return `${connectorName} is not connected for this jolt. Open Connectors, install it and sign in — the jolt cannot access it until then.`;
}

async function callJson(url: string, init: RequestInit, name: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    throw new HttpError(503, `${name} request failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  const text = await res.text().catch(() => "");
  if (res.status === 401 || res.status === 403) throw new HttpError(401, `${name} rejected the credentials (${res.status}). Reconnect this connector.`);
  if (res.status === 429) throw new HttpError(429, `${name} rate limit hit. Try again shortly (Retry-After: ${res.headers.get("retry-after") || "unknown"}).`);
  if (!res.ok) throw new HttpError(502, `${name} error ${res.status}: ${text.slice(0, 300)}`);
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text.slice(0, 2000) };
  }
}

export async function callConnectorAction(
  user: User,
  jolt: Jolt,
  connectorId: string,
  action: string,
  args: Record<string, unknown>,
): Promise<string> {
  switch (connectorId) {
    case "gmail": {
      const token = await googleToken(user, jolt, "gmail");
      if (!token) throw new HttpError(401, needAuth("Gmail"));
      const q = String(args.q || "is:unread newer_than:7d").slice(0, 200);
      const max = Math.min(Number(args.max || 10), 25);
      if (action === "search" || action === "read") {
        const list = (await callJson(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(q)}&maxResults=${max}`,
          { headers: { authorization: `Bearer ${token}` } },
          "Gmail",
        )) as { messages?: { id: string }[] };
        const out: string[] = [];
        for (const m of (list.messages || []).slice(0, max)) {
          const msg = (await callJson(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
            { headers: { authorization: `Bearer ${token}` } },
            "Gmail",
          )) as {
            snippet?: string;
            payload?: { headers?: { name: string; value: string }[] };
          };
          const hdr = (n: string) => msg.payload?.headers?.find((h) => h.name === n)?.value || "";
          out.push(`- [${hdr("Date")}] From ${hdr("From")}: ${hdr("Subject")} — ${msg.snippet?.slice(0, 160) || ""}`);
        }
        return out.length ? `Unread messages:\n${out.join("\n")}` : "No matching messages.";
      }
      if (action === "send") {
        const to = String(args.to || "");
        const subject = String(args.subject || "");
        const body = String(args.body || "");
        if (!to || !subject) throw new HttpError(400, "Gmail send needs to and subject.");
        const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ raw: Buffer.from(`To: ${to}\nSubject: ${subject}\n\n${body}`).toString("base64") }),
        });
        if (!res.ok) throw new HttpError(502, `Gmail send failed (${res.status}).`);
        return `Email sent to ${to} with subject "${subject}".`;
      }
      throw new HttpError(400, `Unknown Gmail action: ${action}`);
    }
    case "google_calendar": {
      const token = await googleToken(user, jolt, "google_calendar");
      if (!token) throw new HttpError(401, needAuth("Google Calendar"));
      if (action === "list_events") {
        const timeMin = new Date().toISOString();
        const timeMax = new Date(Date.now() + 7 * 86400000).toISOString();
        const events = (await callJson(
          `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${timeMin}&timeMax=${timeMax}&singleEvents=true&orderBy=startTime&maxResults=15`,
          { headers: { authorization: `Bearer ${token}` } },
          "Calendar",
        )) as { items?: { summary?: string; start?: { dateTime?: string; date?: string } }[] };
        return (events.items || [])
          .map((e) => `- ${e.start?.dateTime || e.start?.date || "?"} — ${e.summary || "(no title)"}`)
          .join("\n") || "No events this week.";
      }
      if (action === "create_event") {
        const summary = String(args.summary || "");
        const start = String(args.start || "");
        const end = String(args.end || "");
        if (!summary || !start || !end) throw new HttpError(400, "create_event needs summary, start (ISO), end (ISO).");
        await callJson("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ summary, start: { dateTime: start }, end: { dateTime: end } }),
        }, "Calendar");
        return `Event "${summary}" created ${start} → ${end}.`;
      }
      throw new HttpError(400, `Unknown Calendar action: ${action}`);
    }
    case "google_drive": {
      const token = await googleToken(user, jolt, "google_drive");
      if (!token) throw new HttpError(401, needAuth("Google Drive"));
      const q = String(args.q || "").slice(0, 200);
      const files = (await callJson(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&pageSize=10&fields=files(id,name,mimeType,modifiedTime)`,
        { headers: { authorization: `Bearer ${token}` } },
        "Drive",
      )) as { files?: { id: string; name: string; mimeType: string; modifiedTime: string }[] };
      return (files.files || []).map((f) => `- ${f.name} (${f.mimeType}, modified ${f.modifiedTime}) [${f.id}]`).join("\n") || "No files matched.";
    }
    case "github": {
      const token = await bearerFor(user, jolt, "github");
      if (!token) throw new HttpError(401, needAuth("GitHub"));
      const headers = { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "jolts" };
      if (action === "notifications") {
        const notes = (await callJson("https://api.github.com/notifications?per_page=10", { headers }, "GitHub")) as {
          subject?: { title?: string; type?: string };
          repository?: { full_name?: string };
          updated_at?: string;
        }[];
        return (notes || []).map((n) => `- [${n.subject?.type}] ${n.repository?.full_name}: ${n.subject?.title} (${n.updated_at})`).join("\n") || "No notifications.";
      }
      if (action === "list_issues") {
        const repo = String(args.repo || "");
        if (!repo) throw new HttpError(400, "list_issues needs repo (owner/name).");
        const issues = (await callJson(`https://api.github.com/repos/${repo}/issues?state=open&per_page=10`, { headers }, "GitHub")) as {
          number: number;
          title: string;
          html_url: string;
        }[];
        return (issues || []).map((i) => `- #${i.number} ${i.title} (${i.html_url})`).join("\n") || "No open issues.";
      }
      if (action === "create_issue") {
        const repo = String(args.repo || "");
        const title = String(args.title || "");
        const body = String(args.body || "");
        if (!repo || !title) throw new HttpError(400, "create_issue needs repo and title.");
        const created = (await callJson(`https://api.github.com/repos/${repo}/issues`, {
          method: "POST",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify({ title, body }),
        }, "GitHub")) as { html_url: string; number: number };
        return `Created issue #${created.number}: ${created.html_url}`;
      }
      throw new HttpError(400, `Unknown GitHub action: ${action}`);
    }
    case "notion": {
      const token = await bearerFor(user, jolt, "notion");
      if (!token) throw new HttpError(401, needAuth("Notion"));
      const headers = { authorization: `Bearer ${token}`, "notion-version": "2022-06-28", "content-type": "application/json" };
      if (action === "search") {
        const query = String(args.q || "");
        const res = (await callJson("https://api.notion.com/v1/search", {
          method: "POST",
          headers,
          body: JSON.stringify({ query, page_size: 10 }),
        }, "Notion")) as { results?: { id: string; url: string; properties?: Record<string, { title?: { plain_text: string }[] }> }[] };
        return (res.results || [])
          .map((r) => {
            const titleProp = Object.values(r.properties || {}).find((p) => p.title?.length)?.title?.[0]?.plain_text;
            return `- ${titleProp || "(untitled)"}: ${r.url}`;
          })
          .join("\n") || "No Notion pages matched.";
      }
      if (action === "create_page") {
        const parent = String(args.parent || "");
        const title = String(args.title || "");
        const content = String(args.content || "");
        if (!parent || !title) throw new HttpError(400, "create_page needs parent (page or database id) and title.");
        const created = (await callJson("https://api.notion.com/v1/pages", {
          method: "POST",
          headers,
          body: JSON.stringify({
            parent: parent.includes("-") ? { page_id: parent } : { database_id: parent },
            properties: { title: [{ text: { content: title } }] },
            children: content.split("\n").slice(0, 40).map((line) => ({
              object: "block",
              type: "paragraph",
              paragraph: { rich_text: [{ type: "text", text: { content: line.slice(0, 1900) || " " } }] },
            })),
          }),
        }, "Notion")) as { url: string };
        return `Created Notion page: ${created.url}`;
      }
      throw new HttpError(400, `Unknown Notion action: ${action}`);
    }
    case "slack": {
      const token = await bearerFor(user, jolt, "slack");
      if (!token) throw new HttpError(401, needAuth("Slack"));
      const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
      if (action === "list_channels") {
        const res = (await callJson("https://slack.com/api/conversations.list?limit=20&types=public_channel,private_channel", { headers }, "Slack")) as {
          channels?: { id: string; name: string }[];
        };
        return (res.channels || []).map((c) => `- #${c.name} (${c.id})`).join("\n") || "No channels.";
      }
      if (action === "post_message") {
        const channel = String(args.channel || "");
        const text = String(args.text || "");
        if (!channel || !text) throw new HttpError(400, "post_message needs channel and text.");
        const res = (await callJson("https://slack.com/api/chat.postMessage", {
          method: "POST",
          headers,
          body: JSON.stringify({ channel, text }),
        }, "Slack")) as { ok: boolean; error?: string };
        if (!res.ok) throw new HttpError(502, `Slack post failed: ${res.error}`);
        return `Message posted to ${channel}.`;
      }
      throw new HttpError(400, `Unknown Slack action: ${action}`);
    }
    case "x": {
      return "X has no free API tier. Your jolt can use its own browser session instead (browser_use with x.com) — posting always requires your approval.";
    }
    case "mcp": {
      const serverId = String(args.server || "");
      const server = state.mcp.find((m) => m.id === serverId && m.userId === user.id);
      if (!server) return `MCP server ${serverId} not found. Add it in Connectors → MCP.`;
      if (action === "list_tools") {
        return server.tools.length ? server.tools.map((t) => `- ${t.name}: ${t.description}`).join("\n") : "No tools discovered for this server.";
      }
      if (action === "call_tool") {
        try {
          const headers: Record<string, string> = {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
          };
          const authRec = state.connectors.find(
            (c) => c.userId === user.id && c.connectorId === `mcp:${serverId}` && c.credentialEnc,
          );
          if (authRec?.credentialEnc) {
            const { decryptSecret } = await import("./crypto.ts");
            try {
              headers.authorization = `Bearer ${decryptSecret(authRec.credentialEnc, `connector:${authRec.id}`)}`;
            } catch {
              /* corrupt token: continue without auth so the server's own 401 is reported */
            }
          }
          const res = await fetch(server.url, {
            method: "POST",
            headers,
            body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name: String(args.tool || ""), arguments: args.args || {} } }),
            signal: AbortSignal.timeout(20000),
          });
          const text = await res.text().catch(() => "");
          return `MCP ${server.name} → ${args.tool}: ${text.slice(0, 3000) || `HTTP ${res.status}`}`;
        } catch (err) {
          server.lastError = err instanceof Error ? err.message : String(err);
          return `MCP call failed: ${server.lastError}`;
        }
      }
      throw new HttpError(400, `Unknown MCP action: ${action}`);
    }
    default:
      throw new HttpError(400, `Unknown connector: ${connectorId}`);
  }
}

export async function exchangeGoogleCode(code: string, redirectUri: string): Promise<{ refresh: string; email?: string }> {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID || "";
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET || "";
  if (!clientId || !clientSecret) throw new HttpError(501, "Google OAuth is not configured on this server.");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  if (!res.ok) throw new HttpError(400, `Google token exchange failed (${res.status}). Check the redirect URI.`);
  const json = (await res.json()) as { refresh_token?: string; access_token?: string };
  if (!json.refresh_token) throw new HttpError(400, "Google did not return a refresh token. Remove the app's access and reconnect (prompt=consent).");
  return { refresh: json.refresh_token };
}

export async function googleUserEmail(accessToken: string): Promise<string | undefined> {
  try {
    const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { authorization: `Bearer ${accessToken}` } });
    if (!res.ok) return undefined;
    const json = (await res.json()) as { email?: string };
    return json.email;
  } catch {
    return undefined;
  }
}
