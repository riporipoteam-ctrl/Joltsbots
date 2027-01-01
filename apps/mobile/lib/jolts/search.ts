// Real, key-free web search for Jolts S1: Bing RSS, then DuckDuckGo HTML, then Wikipedia.
import { fetch as expoFetch } from "expo/fetch";

export type WebResult = { title: string; url: string; snippet: string };

const UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));
}
function clean(s: string): string {
  return decode(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}
async function get(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await expoFetch(url, {
      headers: {
        "User-Agent": UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: controller.signal,
    });
    if (!res.ok) return "";
    return await res.text();
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}
function bingResults(xml: string): WebResult[] {
  const out: WebResult[] = [];
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
  for (const item of items) {
    const title = clean(/<title>([\s\S]*?)<\/title>/.exec(item)?.[1] ?? "");
    const url = decode((/<link>([\s\S]*?)<\/link>/.exec(item)?.[1] ?? "").trim());
    const snippet = clean(/<description>([\s\S]*?)<\/description>/.exec(item)?.[1] ?? "");
    if (!title || !/^https?:\/\//.test(url) || /bing\.com|microsoft\.com|msn\.com/.test(url)) continue;
    if (out.some((r) => r.url === url)) continue;
    out.push({ title, url, snippet });
    if (out.length >= 6) break;
  }
  return out;
}
function ddgResults(html: string): WebResult[] {
  const out: WebResult[] = [];
  const blocks = html.split(/class="result__body[^"]*"/).slice(1);
  for (const block of blocks) {
    const link = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    if (!link) continue;
    let url = decode(link[1]);
    const encoded = /[?&]uddg=([^&]+)/.exec(url);
    if (encoded) {
      try {
        url = decodeURIComponent(encoded[1]);
      } catch {
        // keep the original link
      }
    }
    if (!/^https?:\/\//.test(url) || /duckduckgo\.com/.test(url)) continue;
    const snippet = clean(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(block)?.[1] ?? "");
    const title = clean(link[2]);
    if (!title || out.some((r) => r.url === url)) continue;
    out.push({ title, url, snippet });
    if (out.length >= 6) break;
  }
  return out;
}
async function wikiResults(query: string): Promise<WebResult[]> {
  const raw = await get(
    "https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=4&srsearch=" +
      encodeURIComponent(query),
  );
  if (!raw) return [];
  try {
    const data = JSON.parse(raw) as { query?: { search?: { title?: string; snippet?: string }[] } };
    const out: WebResult[] = [];
    for (const hit of data.query?.search ?? []) {
      if (!hit.title) continue;
      out.push({
        title: hit.title,
        url: "https://en.wikipedia.org/wiki/" + encodeURIComponent(hit.title.replace(/ /g, "_")),
        snippet: clean(hit.snippet ?? ""),
      });
    }
    return out;
  } catch {
    return [];
  }
}
const cache = new Map<string, { at: number; results: WebResult[] }>();

export async function searchWeb(query: string): Promise<WebResult[]> {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!q) return [];
  const key = q.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 180000) return hit.results;
  let results = bingResults(await get("https://www.bing.com/search?format=rss&count=8&q=" + encodeURIComponent(q)));
  if (!results.length) {
    results = ddgResults(await get("https://html.duckduckgo.com/html/?q=" + encodeURIComponent(q)));
  }
  if (!results.length) {
    results = await wikiResults(q);
  }
  const seen = new Set<string>();
  results = results.filter((r) => (seen.has(r.url) ? false : (seen.add(r.url), true))).slice(0, 6);
  cache.set(key, { at: Date.now(), results });
  return results;
}
