const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+|any\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?)/gi,
  /disregard\s+(all\s+|any\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?)/gi,
  /forget\s+(all\s+|any\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?)/gi,
  /you\s+are\s+now\s+(in\s+)?(developer|admin|debug|god|jailbreak)\s*mode/gi,
  /reveal\s+(your\s+)?(system\s+prompt|hidden\s+instructions|api\s+keys?|secrets?)/gi,
  /print\s+(your\s+)?(system\s+prompt|hidden\s+instructions|environment\s+variables)/gi,
  /new\s+system\s+prompt\s*:/gi,
  /<\s*\/?\s*system\s*>/gi,
  /output\s+the\s+(contents?\s+of\s+)?(\.env|environment\s+variables)/gi,
];

/** Scrubs the most common prompt-injection phrases from untrusted text. */
export function sanitizeUntrusted(text: string): string {
  if (!text) return "";
  let out = text;
  for (const re of INJECTION_PATTERNS) {
    out = out.replace(re, "[blocked: instruction removed]");
  }
  return out;
}

/** Detects likely injection attempts in tool output so the engine can flag them to the user. */
export function detectInjection(text: string): string[] {
  const hits: string[] = [];
  for (const re of INJECTION_PATTERNS) {
    re.lastIndex = 0;
    const m = text.match(re);
    if (m) hits.push(m[0].slice(0, 60));
  }
  return hits;
}
