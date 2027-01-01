const fs = require("fs");

function patch(file, pairs) {
  let src = fs.readFileSync(file, "utf8");
  for (const [before, after] of pairs) {
    if (!src.includes(before)) throw new Error("anchor missing in " + file + ": " + before.slice(0, 100));
    src = src.replace(before, after);
  }
  fs.writeFileSync(file, src);
  console.log("patched", file);
}

patch("apps/mobile/lib/jolts/groq.ts", [
  [
    'if (model === WEB_MODEL) return { max_completion_tokens: MAX_OUT, tools: [{ type: "browser_search" }] };',
    'if (model === WEB_MODEL) return { max_completion_tokens: MAX_OUT };',
  ],
]);

const helpers = [
  'const SEARCH_SKIP = /^(hi|hello|hey|yo|sup|thanks|thank you|ok|okay|yes|no|cool|nice|lol|good (morning|afternoon|evening|night))[\\s!.?]*$/i;',
  'const SEARCH_WANT = /\\b(search|google|look ?up|find out|latest|news|today|tonight|current|currently|weather|forecast|price|cost|score|stock|who is|who was|what is|what\'s|whats|when is|when did|where is|how much|how many|tell me about|explain|define|meaning of|release date|update on|trending|near me)\\b/i;',
  'function wantsWebSearch(text: string): boolean {',
  '  const t = text.replace(/\\s+/g, " ").trim();',
  '  if (t.length < 3 || SEARCH_SKIP.test(t)) return false;',
  '  return t.includes("?") || SEARCH_WANT.test(t);',
  '}',
  'function withSearchContext(turns: ChatTurn[], query: string, results: { title: string; url: string; snippet?: string }[]): ChatTurn[] {',
  '  if (!turns.length) return turns;',
  '  const lines = results.length',
  '    ? results.map((r, i) => "[" + (i + 1) + "] " + r.title + "\\nURL: " + r.url + "\\n" + (r.snippet || "")).join("\\n\\n")',
  '    : "The web search returned no results.";',
  '  const context = "\\n\\nLIVE WEB SEARCH for \\"" + query.slice(0, 300) + "\\":\\n" + lines + "\\n\\nAnswer using these real results. Cite them like [1] in normal chat replies. Never invent facts, links, titles or sources. If the results are about something else or do not answer the question (for example no result mentions the exact thing asked about), say plainly that you could not find a reliable answer — do not guess. If you are on a voice call, just say the answer in plain speech.";',
  '  const first = turns[0];',
  '  if (first && first.role === "system" && typeof first.content === "string")',
  '    return [{ ...first, content: first.content + context }, ...turns.slice(1)];',
  '  return [{ role: "system", content: context.trim() }, ...turns];',
  '}',
  '',
].join("\n");

patch("apps/mobile/lib/jolts/server.ts", [
  [
    'import { transcribeVoice, transcriptionConfigured } from "./transcribe";',
    'import { transcribeVoice, transcriptionConfigured } from "./transcribe";\nimport { searchWeb } from "./search";',
  ],
  [
    '  const sources = (message.sources ?? []).filter((s) => s?.url);',
    '  const sources = message.callId ? [] : (message.sources ?? []).filter((s) => s?.url);',
  ],
  [
    'async function reply(uid: string, botId: string, chatId: string, bot: StoredBot, turns: ChatTurn[],',
    helpers + 'async function reply(uid: string, botId: string, chatId: string, bot: StoredBot, turns: ChatTurn[],',
  ],
  [
    'You are on a live voice call. Answer in one to three short spoken sentences, no lists, no markdown, no links.',
    'You are on a live voice call. Answer in one to three short spoken sentences, plain speech only: no lists, no markdown, no links, no URLs, and never say "Sources" or read source titles aloud.',
  ],
  [
    [
      '    const hasImage = turns.some((t) => Array.isArray(t.content) && t.content.some((p) => p.type === "image_url"));',
      '    let result;',
    ].join("\n"),
    [
      '    const askedNow = (() => {',
      '      const u = [...turns].reverse().find((t) => t.role === "user");',
      '      return typeof u?.content === "string" ? u.content : (u?.content ?? []).map((p) => (p.type === "text" ? p.text : "")).join(" ");',
      '    })();',
      '    let foundSources: { title: string; url: string; snippet?: string }[] = [];',
      '    const hasImage = turns.some((t) => Array.isArray(t.content) && t.content.some((p) => p.type === "image_url"));',
      '    if (!hasImage && model !== S2_MODEL && wantsWebSearch(askedNow)) {',
      '      foundSources = await searchWeb(askedNow).catch(() => []);',
      '      turns = withSearchContext(turns, askedNow, foundSources);',
      '    }',
      '    let result;',
    ].join("\n"),
  ],
  [
    '    const lastUser = [...turns].reverse().find((t) => t.role === "user");',
    '    if (foundSources.length) result = { ...result, sources: foundSources };\n    const lastUser = [...turns].reverse().find((t) => t.role === "user");',
  ],
]);

patch("apps/mobile/lib/calls/call-session.ts", [
  [
    'async function openMic(): Promise<void> {\n  if (state?.phase !== "listening" || !micShut() || state.muted) return;',
    'async function openMic(): Promise<void> {\n  const phase = state?.phase;\n  if ((phase !== "listening" && phase !== "speaking") || !micShut() || state.muted) return;',
  ],
  [
    [
      '  const text = raw.trim();',
      '  if (botOwnsTurn()) {',
      '    pendingTranscript = text;',
      '    return;',
      '  }',
    ].join("\n"),
    [
      '  const text = raw.trim();',
      '  const bargeIn = !liveMode && state.phase === "speaking" && Boolean(text) && !spokenMemory.isEcho(text);',
      '  if (bargeIn) {',
      '    // The caller spoke over the bot: cut the speech at once and take this as the next turn.',
      '    ++speechSeq;',
      '    streamRunId = null;',
      '    clearEchoGuard();',
      '    deps.stopSpeaking();',
      '    mic = CLOSED;',
      '  } else if (botOwnsTurn()) {',
      '    pendingTranscript = text;',
      '    return;',
      '  }',
    ].join("\n"),
  ],
  [
    [
      '  if (!autoLanguage || !(mic.kind === "open" && mic.transcribing)) closeMic();',
      '  set({ phase: "speaking", heard: "" });',
      '  void deps',
    ].join("\n"),
    [
      '  if (!autoLanguage || !(mic.kind === "open" && mic.transcribing)) closeMic();',
      '  set({ phase: "speaking", heard: "" });',
      '  // ChatGPT-Live style barge-in: keep listening while the bot speaks, so speaking over it cuts it off.',
      '  if (!liveMode) void openMic();',
      '  void deps',
    ].join("\n"),
  ],
  [
    'function endTurn(): void {\n  if (ending.hangsUpAfterReply()) {',
    'function endTurn(): void {\n  if (state?.phase === "speaking") closeMic();\n  if (ending.hangsUpAfterReply()) {',
  ],
]);

patch("apps/mobile/app.json", [[
  '"version": "1.0.51"',
  '"version": "1.0.52"',
]]);
patch("apps/mobile/lib/jolts/self-update.ts", [[
  'export const JOLTS_JS_VERSION = "1.0.51";',
  'export const JOLTS_JS_VERSION = "1.0.52";',
]]);

for (const f of ["DIAG_JOLTS.txt", "DIAG2_JOLTS.txt", "DIAG3_JOLTS.txt", "DIAG4_JOLTS.txt"]) {
  try {
    fs.unlinkSync(f);
  } catch {
    // already gone
  }
}
console.log("1.0.52 patch applied");
