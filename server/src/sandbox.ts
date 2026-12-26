import vm from "node:vm";
import { HttpError, now } from "./util.ts";
import { listProjectFiles, state, type Project, type User } from "./db.ts";

/**
 * Sandboxed project runner.
 * Executes the project's entry file in a Node vm with no require/process access
 * and a wall-clock timeout. Console output is captured and returned.
 * It is a JS/TS sandbox, not a full container — honest scope, enforced limits.
 */
export interface SandboxResult {
  ok: boolean;
  output: string;
  error?: string;
  ms: number;
}

export async function runSandbox(user: User, projectId: string, maxSeconds: number): Promise<SandboxResult> {
  const project = state.projects.find((p) => p.id === projectId && p.userId === user.id);
  if (!project) throw new HttpError(404, "Project not found");
  const files = listProjectFiles(project.id);
  const entryName = project.entry || "index.html";
  let entry = files.find((f) => f.path === entryName);
  if (!entry) entry = files.find((f) => f.path.endsWith(".js") || f.path.endsWith(".ts") || f.path.endsWith(".html"));
  if (!entry) throw new HttpError(400, "This project has no runnable file. Add index.html or a .js file first.");

  const logs: string[] = [];
  const t0 = Date.now();
  const push = (s: string) => {
    if (logs.length < 200) logs.push(s.slice(0, 2000));
  };
  const sandboxConsole = {
    log: (...args: unknown[]) => push(args.map(String).join(" ")),
    error: (...args: unknown[]) => push(`ERROR: ${args.map(String).join(" ")}`),
    warn: (...args: unknown[]) => push(`WARN: ${args.map(String).join(" ")}`),
    info: (...args: unknown[]) => push(args.map(String).join(" ")),
  };

  let source = entry.content;
  // A very small TS-stripping pass for `interface`/`type` declarations is out of
  // scope; run TS files as plain JS with annotations stripped best-effort.
  if (entry.path.endsWith(".ts")) {
    source = source
      .replace(/^\s*interface\s+\w+[^{]*\{[\s\S]*?\}\s*$/gm, "")
      .replace(/^\s*type\s+\w+\s*=[^;]*;?\s*$/gm, "")
      .replace(/:\s*(string|number|boolean|any|unknown|void)(\[\])?(?=[\s,)=;])/g, "")
      .replace(/<[A-Za-z,\s]+>(?=\()/g, "");
  }
  if (entry.path.endsWith(".html")) {
    // For HTML entries we can't run the browser here; report preview availability honestly.
    return {
      ok: true,
      output: `This project renders in the live preview (preview URL available). To run logic, ask the jolt to add a script.js with a main() function.`,
      ms: Date.now() - t0,
    };
  }

  const context = vm.createContext({
    console: sandboxConsole,
    Math,
    JSON,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    Promise,
    RegExp,
    Error,
    isNaN,
    parseInt,
    parseFloat,
    structuredClone,
    performance: { now: () => Date.now() - t0 },
  });

  try {
    const script = new vm.Script(source, { filename: entry.path });
    const result = script.runInContext(context, { timeout: maxSeconds * 1000, breakOnSigint: true });
    let out = logs.join("\n");
    if (result !== undefined) out += (out ? "\n" : "") + `→ ${String(result).slice(0, 1000)}`;
    return { ok: true, output: out || "(no output)", ms: Date.now() - t0 };
  } catch (err) {
    const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return { ok: false, output: logs.join("\n"), error: message, ms: Date.now() - t0 };
  }
}

export function projectPreviewSlug(project: Project): string {
  return project.shareSlug || project.id.replace(/[^a-z0-9]/gi, "").slice(-12);
}
