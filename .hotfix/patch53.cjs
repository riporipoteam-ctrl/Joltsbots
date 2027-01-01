// jolts 1.0.53: pages work (Pages screen + page cards), ONE complete website per reply,
// and continued replies keep writing the same file until the page is finished.
const fs = require("fs");

function edit(file, from, to) {
  let src = fs.readFileSync(file, "utf8");
  if (src.indexOf(from) < 0) throw new Error(file + ": text not found: " + from.slice(0, 70));
  src = src.replace(from, () => to);
  fs.writeFileSync(file, src);
}
function replaceBetween(file, startMarker, endMarker, replacement) {
  let src = fs.readFileSync(file, "utf8");
  const a = src.indexOf(startMarker);
  const b = src.indexOf(endMarker, a);
  if (a < 0 || b < 0) throw new Error(file + ": block not found " + startMarker.slice(0, 50));
  src = src.slice(0, a) + replacement + src.slice(b);
  fs.writeFileSync(file, src);
}

// ---------- version ----------
edit("apps/mobile/lib/jolts/self-update.ts", 'export const JOLTS_JS_VERSION = "1.0.52";', 'export const JOLTS_JS_VERSION = "1.0.53";');
try { edit("apps/mobile/app.json", '"version": "1.0.52"', '"version": "1.0.53"'); } catch (e) {}

// ---------- groq.ts: keep continuing until the code is finished ----------
const groq = "apps/mobile/lib/jolts/groq.ts";
edit(
  groq,
  'const CONTINUE_PROMPT = "Continue exactly where you stopped, starting with the very next character. Do not repeat anything and do not restart code blocks.";',
  'const CONTINUE_PROMPT = "Continue exactly where you stopped, starting with the very next character. Do not repeat anything. If you were inside an html code block, do not write a new ``` fence and do not restart the page: output only the rest of the code, and close it with ``` only once the page is completely finished.";',
);
edit(groq, "for (let part = 0; part < 13; part++) {", "for (let part = 0; part < 18; part++) {");
edit(groq, "if (!partial.trim() || part >= 12) {", "if (!partial.trim() || part >= 17) {");
edit(
  groq,
  [
    '    const openFence = (total.match(/```/g)?.length ?? 0) % 2 === 1;',
    '    if (r.finish !== "length" && !(r.finish === undefined && openFence)) break;',
    '    if (part >= 12 || total.length > 60000) break;',
  ].join("\n"),
  [
    '    const openFence = (total.match(/```/g)?.length ?? 0) % 2 === 1;',
    '    const openHtml = /<html[\\s>]/i.test(total) && !/<\\/html\\s*>\\s*$/i.test(total);',
    '    if (r.finish !== "length" && !openFence && !openHtml) break;',
    '    if (part >= 17 || total.length > 90000) break;',
  ].join("\n"),
);

// ---------- server.ts ----------
const sm = "apps/mobile/lib/jolts/server.ts";

if (fs.readFileSync(sm, "utf8").indexOf("pages?: { id: string; version: number; title: string }[];") < 0) {
  try {
    edit(sm, "type StoredMessage = {", "type StoredMessage = {\n  pages?: { id: string; version: number; title: string }[];");
  } catch (e) {
    edit(sm, "interface StoredMessage {", "interface StoredMessage {\n  pages?: { id: string; version: number; title: string }[];");
  }
}

const helpers = [
  '/** A website the bot built, listed and opened in the app Pages screen. */',
  'type StoredPage = {',
  '  title: string;',
  '  fileName: string;',
  '  html: string;',
  '  botId: string | null;',
  '  groupId?: string | null;',
  '  createdAt: number;',
  '  updatedAt: number;',
  '  currentVersion: number;',
  '  pinned?: boolean;',
  '  chatPinned?: boolean;',
  '  visibility?: string;',
  '};',
  '',
  'const HTML_DOC_START = /^\\s*(?:<!doctype\\s+html|<html[\\s>])/i;',
  'const HTML_COMPLETE = /<\\/html\\s*>\\s*$/i;',
  '',
  'function pageTitleOf(html: string, fallback: string): string {',
  '  const t = /<title[^>]*>([\\s\\S]{0,160}?)<\\/title>/i.exec(html)?.[1]?.replace(/\\s+/g, " ").trim();',
  '  const title = t || fallback.replace(/\\.[^.]+$/, "").replace(/[-_]+/g, " ");',
  '  return (title || "Website").slice(0, 200);',
  '}',
  '',
  '/** Puts a continued piece of one website back inside the same document instead of making a second file. */',
  'function joinHtmlPiece(doc: string, piece: string): { doc: string; separate: boolean } {',
  '  const restarted = HTML_DOC_START.test(piece);',
  '  if (restarted && HTML_COMPLETE.test(doc)) return { doc: piece, separate: true };',
  '  let add = piece;',
  '  if (restarted) {',
  '    // The model started the document again instead of continuing it: keep only what it adds.',
  '    const body = /<body[^>]*>([\\s\\S]*?)(?:<\\/body>|$)/i.exec(piece)?.[1];',
  '    add = (body ?? piece.replace(/^[\\s\\S]*?<html[^>]*>/i, "")).replace(/<\\/html\\s*>\\s*$/i, "");',
  '    if (/<head[\\s>]/i.test(doc)) add = add.replace(/^[\\s\\S]*?<\\/head>\\s*(?:<body[^>]*>)?/i, "");',
  '  }',
  '  const closeAt = Math.max(doc.lastIndexOf("</body>"), doc.lastIndexOf("</BODY>"));',
  '  const htmlAt = Math.max(doc.lastIndexOf("</html>"), doc.lastIndexOf("</HTML>"));',
  '  if (closeAt > 0) return { doc: doc.slice(0, closeAt) + "\\n" + add + "\\n" + doc.slice(closeAt), separate: false };',
  '  if (htmlAt > 0) return { doc: doc.slice(0, htmlAt) + "\\n" + add + "\\n" + doc.slice(htmlAt), separate: false };',
  '  return { doc: doc + "\\n" + add, separate: false };',
  '}',
  '',
  'async function upsertPage(uid: string, botId: string, name: string, html: string): Promise<{ id: string; version: number; title: string }> {',
  '  const all = ((await get(dbRef("users", uid, "pages")).catch(() => null))?.val() ?? {}) as Record<string, StoredPage>;',
  '  const now = Date.now();',
  '  const hit = Object.entries(all).find(([, p]) => p && p.html && p.fileName === name && (p.botId ?? "") === (botId ?? ""));',
  '  if (hit) {',
  '    const [id, prev] = hit;',
  '    const version = (prev.currentVersion || 1) + 1;',
  '    const title = pageTitleOf(html, prev.title || name);',
  '    await update(dbRef("users", uid, "pages", id), { html, title, updatedAt: now, currentVersion: version });',
  '    return { id, version, title };',
  '  }',
  '  const created = push(dbRef("users", uid, "pages"));',
  '  const title = pageTitleOf(html, name);',
  '  const rec: StoredPage = { title, fileName: name, html, botId: botId ?? null, createdAt: now, updatedAt: now, currentVersion: 1, pinned: false, visibility: "private" };',
  '  await set(created, rec);',
  '  return { id: created.key as string, version: 1, title };',
  '}',
  '',
  'function toPageSummary(id: string, p: StoredPage) {',
  '  return {',
  '    id,',
  '    title: p.title || "Website",',
  '    botId: p.botId ?? null,',
  '    groupId: p.groupId ?? null,',
  '    visibility: p.visibility === "link" || p.visibility === "people" ? p.visibility : "private",',
  '    currentVersion: p.currentVersion || 1,',
  '    pinned: !!p.pinned,',
  '    chatPinned: !!p.chatPinned,',
  '    icon: null,',
  '    iconColor: null,',
  '    createdAt: iso(p.createdAt),',
  '    updatedAt: iso(p.updatedAt),',
  '  };',
  '}',
  '',
  'function toPageDetail(id: string, p: StoredPage) {',
  '  return {',
  '    ...toPageSummary(id, p),',
  '    version: p.currentVersion || 1,',
  '    code: p.html,',
  '    images: {},',
  '    abilities: [],',
  '    owner: { name: "jolts", image: null },',
  '    shareUrl: null,',
  '  };',
  '}',
  '',
].join("\n");

const saveMarker = '/** Websites and code the bot wrote become files the user can open and preview in the app. */';
if (fs.readFileSync(sm, "utf8").indexOf("function joinHtmlPiece(") < 0) {
  const src = fs.readFileSync(sm, "utf8");
  const at = src.indexOf(saveMarker);
  if (at < 0) throw new Error("saveCodeFiles marker not found");
  fs.writeFileSync(sm, src.slice(0, at) + helpers + src.slice(at));
}

const newSaveCodeFiles = [
  saveMarker,
  'async function saveCodeFiles(uid: string, botId: string, text: string): Promise<{ files: NonNullable<StoredMessage["files"]>; pages: { id: string; version: number; title: string }[] }> {',
  '  const files: NonNullable<StoredMessage["files"]> = [];',
  '  const pages: { id: string; version: number; title: string }[] = [];',
  '  const blocks = [...text.matchAll(/(?:^|\\n)([^\\n`]*)\\n?```([a-zA-Z0-9+#-]*)\\n([\\s\\S]*?)```/g)];',
  '  // One website per reply: a continued piece is part of the same file, never a second website.html.',
  '  const docs: { name: string; body: string; html: boolean }[] = [];',
  '  for (const [, before, langRaw, body] of blocks) {',
  '    if (!body || body.trim().length < 80) continue;',
  '    const lang = (langRaw ?? "").toLowerCase();',
  '    const named = (before ?? "").match(/([\\w.-]+\\.(html?|css|js|jsx|ts|tsx|py|json|md|swift|kt|java|c|cpp|go|rs|rb|php|sh|sql|ya?ml|txt))\\b/i)?.[1];',
  '    const isHtml = lang === "html" || /^\\s*<!doctype html|^\\s*<html/i.test(body);',
  '    if (!isHtml && !named) continue;',
  '    if (isHtml && !named) {',
  '      const last = [...docs].reverse().find((d) => d.html);',
  '      if (last) {',
  '        const joined = joinHtmlPiece(last.body, body);',
  '        if (!joined.separate) {',
  '          last.body = joined.doc;',
  '          continue;',
  '        }',
  '      }',
  '      const count = docs.filter((d) => d.html).length;',
  '      docs.push({ name: count === 0 ? "website.html" : "website-" + (count + 1) + ".html", body, html: true });',
  '      continue;',
  '    }',
  '    docs.push({ name: named as string, body, html: isHtml });',
  '  }',
  '  for (const d of docs) {',
  '    if (files.length >= 4) break;',
  '    const mimeType = d.html ? "text/html" : /\\.json$/i.test(d.name) ? "application/json" : "text/plain";',
  '    try {',
  '      const data = toBase64(d.body);',
  '      if (data.length > MAX_FILE_B64) continue;',
  '      const created = push(dbRef("users", uid, "files"));',
  '      const file: StoredFile = { name: d.name, mimeType, data, size: Math.floor((data.length * 3) / 4), createdAt: Date.now(), botId, byBot: true };',
  '      await set(created, file);',
  '      files.push({ id: created.key as string, name: d.name, mimeType, size: file.size });',
  '      if (d.html) {',
  '        try {',
  '          pages.push(await upsertPage(uid, botId, d.name, d.body));',
  '        } catch {',
  '          // The file is saved; the Pages list catches up next time.',
  '        }',
  '      }',
  '    } catch {',
  '      // Not saved; the code is still in the message.',
  '    }',
  '  }',
  '  return { files, pages };',
  '}',
  '',
].join("\n");

if (fs.readFileSync(sm, "utf8").indexOf("return { files, pages };") < 0) {
  replaceBetween(
    sm,
    "async function saveCodeFiles(uid: string, botId: string, text: string): Promise<NonNullable<StoredMessage[\"files\"]>> {",
    '/** Removes code blocks that were saved as files from the chat text, so the reply is prose + the file card. */',
    newSaveCodeFiles,
  );
}

edit(
  sm,
  "    const madeFiles = crossBot ? [] : await saveCodeFiles(uid, botId, result.text);",
  [
    '    const savedCode = crossBot ? { files: [], pages: [] } : await saveCodeFiles(uid, botId, result.text);',
    '    const madeFiles = savedCode.files;',
    '    const madePages = savedCode.pages;',
  ].join("\n"),
);
edit(
  sm,
  "      ...(madeFiles.length ? { files: madeFiles } : {}),",
  [
    '      ...(madeFiles.length ? { files: madeFiles } : {}),',
    '      ...(madePages.length ? { pages: madePages } : {}),',
  ].join("\n"),
);
edit(sm, "  return [{ kind: \"text\", text }, ...files];", "  const pages = (message.pages ?? []).map((p) => ({ kind: \"page\" as const, pageId: p.id, version: p.version, title: p.title }));\n  return [{ kind: \"text\", text }, ...files, ...pages];");

const pagesCases = [
  '    case "pages/list": {',
  '      const all = ((await get(dbRef("users", uid, "pages")).catch(() => null))?.val() ?? {}) as Record<string, StoredPage>;',
  '      const wantedBot = s(input.botId);',
  '      const wantedGroup = s(input.groupId);',
  '      const rows = Object.entries(all)',
  '        .filter(([, p]) => p && p.html)',
  '        .filter(([, p]) => (!wantedBot || (p.botId ?? "") === wantedBot) && (!wantedGroup || (p.groupId ?? "") === wantedGroup))',
  '        .sort((a, b) => Number(!!b[1].pinned) - Number(!!a[1].pinned) || (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0));',
  '      const limit = Math.min(Math.max(Number(input.limit) || 60, 1), 60);',
  '      return { items: rows.slice(0, limit).map(([id, p]) => toPageSummary(id, p)), nextCursor: null };',
  '    }',
  '    case "pages/get": {',
  '      const id = s(input.pageId) ?? "-";',
  '      const p = (await get(dbRef("users", uid, "pages", id)).catch(() => null))?.val() as StoredPage | null;',
  '      if (!p || !p.html) throw new RpcFailure(404, "This page is not available.", "NOT_FOUND");',
  '      return toPageDetail(id, p);',
  '    }',
  '    case "pages/pin": {',
  '      const id = s(input.pageId) ?? "-";',
  '      const p = (await get(dbRef("users", uid, "pages", id)).catch(() => null))?.val() as StoredPage | null;',
  '      if (!p || !p.html) throw new RpcFailure(404, "This page is not available.", "NOT_FOUND");',
  '      const destination = s(input.destination) === "chat" ? "chat" : "sidebar";',
  '      const pinned = !!input.pinned;',
  '      await update(dbRef("users", uid, "pages", id), destination === "chat" ? { chatPinned: pinned } : { pinned });',
  '      return toPageSummary(id, { ...p, ...(destination === "chat" ? { chatPinned: pinned } : { pinned }) });',
  '    }',
  '    case "pages/rename": {',
  '      const id = s(input.pageId) ?? "-";',
  '      const p = (await get(dbRef("users", uid, "pages", id)).catch(() => null))?.val() as StoredPage | null;',
  '      if (!p || !p.html) throw new RpcFailure(404, "This page is not available.", "NOT_FOUND");',
  '      const title = (s(input.title) ?? "").replace(/\\s+/g, " ").trim().slice(0, 200) || p.title || "Website";',
  '      await update(dbRef("users", uid, "pages", id), { title, updatedAt: Date.now() });',
  '      return toPageSummary(id, { ...p, title });',
  '    }',
  '    case "pages/remove": {',
  '      await remove(dbRef("users", uid, "pages", s(input.pageId) ?? "-"));',
  '      return { ok: true };',
  '    }',
  '    case "pages/setVisibility": {',
  '      const id = s(input.pageId) ?? "-";',
  '      const p = (await get(dbRef("users", uid, "pages", id)).catch(() => null))?.val() as StoredPage | null;',
  '      if (!p || !p.html) throw new RpcFailure(404, "This page is not available.", "NOT_FOUND");',
  '      const visibility = s(input.visibility) ?? "private";',
  '      await update(dbRef("users", uid, "pages", id), { visibility });',
  '      return { visibility, shareUrl: null };',
  '    }',
  '    case "pages/chatPins":',
  '      return [];',
  '',
].join("\n");

if (fs.readFileSync(sm, "utf8").indexOf('case "pages/list"') < 0) {
  edit(sm, '    case "threads/react": {', pagesCases + '    case "threads/react": {');
}

// ---------- app page screen: show plain HTML pages as they are ----------
const pagesTs = "apps/mobile/lib/pages/pages.ts";
edit(
  pagesTs,
  "  const [runtime, images] = await Promise.all([\n    loadPageRuntime(apiBase),",
  [
    "  // A website the bot wrote as one complete HTML file: show it as it is; the preview adds the sandbox policy.",
    '  if (/^\\s*(?:<!doctype\\s+html|<html[\\s>])/i.test(page.code || "")) return page.code;',
    "  const [runtime, images] = await Promise.all([",
    "    loadPageRuntime(apiBase),",
  ].join("\n"),
);

// ---------- previews: let bot websites load their CDN scripts, fonts and pictures ----------
const preview = "apps/mobile/components/media/sandboxed-html-preview.tsx";
if (fs.readFileSync(preview, "utf8").indexOf("withPreviewNetworkCsp") < 0) {
  edit(preview, 'import { withSandboxedArtifactCsp } from "@rakazo/core";\n', "");
  edit(preview, "source={{ html: appShell ? html : withSandboxedArtifactCsp(html), baseUrl: \"about:blank\" }}", "source={{ html: appShell ? html : withPreviewNetworkCsp(html), baseUrl: \"about:blank\" }}");
  edit(
    preview,
    "function isPreviewDocument(url: string): boolean {",
    [
      "/** The sandbox policy for bot-made websites: the internet is allowed so CDN scripts (Three.js, GSAP, fonts) and remote pictures actually load. */",
      'const PREVIEW_CSP =',
      '  "default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\' https:; style-src \'unsafe-inline\' https:; img-src https: data: blob:; media-src https: data: blob:; font-src https: data:; connect-src https: data: blob:; form-action \'none\'; base-uri \'none\'";',
      "function withPreviewNetworkCsp(html: string): string {",
      "  const meta = '<meta http-equiv=\"Content-Security-Policy\" content=\"' + PREVIEW_CSP + '\">';",
      "  const leading = html.match(/^\\s*<!doctype\\s+html\\s*>/i);",
      "  if (!leading) return '<!DOCTYPE html>' + meta + html;",
      "  const end = leading[0].length;",
      "  return html.slice(0, end) + meta + html.slice(end);",
      "}",
      "",
      "function isPreviewDocument(url: string): boolean {",
    ].join("\n"),
  );
}
console.log("patch53 applied");
