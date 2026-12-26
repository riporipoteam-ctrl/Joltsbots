import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { AvatarSpec, Effort } from "./lib/api";

// ---------------------------------------------------------------------------
// Avatar — original character art, deterministic from the avatar spec.
// ---------------------------------------------------------------------------
const CHAR_SHAPES = ["round", "blob", "cat", "star", "cloud", "square"] as const;

export function Avatar({
  spec,
  size = 38,
  status,
  isMain = false,
  className = "",
}: {
  spec?: AvatarSpec | null;
  size?: number;
  status?: string;
  isMain?: boolean;
  className?: string;
}) {
  const rawId = useId();
  const gid = `av-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const s = spec || { type: "character", character: 0, color: "#7C5CFF", accent: "#38BDF8", accessory: "none", seed: 1 };
  const isPhoto = s.type === "photo" && s.fileId;
  const color = s.color || "#7C5CFF";
  const accent = s.accent || "#38BDF8";
  const character = Math.abs(Number(s.character ?? s.seed ?? 0)) % 12;
  const shape = CHAR_SHAPES[character % CHAR_SHAPES.length]!;
  const accessory = s.accessory || "none";
  const statusColor =
    status === "working"
      ? "#38bdf8"
      : status === "waiting" || status === "needs_approval"
        ? "#ffb84d"
        : status === "done"
          ? "#2ed3b7"
          : status === "blocked" || status === "failed"
            ? "#ff5c7a"
            : "#7b849c";

  const eyes = useMemo(() => {
    const offset = character % 3 === 0 ? 2 : 0;
    return { left: 24, right: 40, cy: 31 + offset };
  }, [character]);

  return (
    <span
      className={`avatar ${status === "working" ? "working" : ""} ${className}`}
      style={{ width: size, height: size, flex: "none" }}
      aria-hidden={spec ? undefined : true}
    >
      <span className="avatar-inner" style={{ borderRadius: "50%" }}>
        {isPhoto ? (
          <img src={`/api/files/${encodeURIComponent(String(s.fileId))}/raw`} alt="Jolt avatar" loading="lazy" />
        ) : (
          <svg viewBox="0 0 64 64" width={size} height={size} role="img" aria-label="Jolt avatar">
            <defs>
              <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={color} />
                <stop offset="100%" stopColor={accent} />
              </linearGradient>
              <radialGradient id={`${gid}-face`} cx="50%" cy="38%" r="70%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0.1" />
              </radialGradient>
            </defs>
            <rect x="0" y="0" width="64" height="64" rx="18" fill={`url(#${gid})`} />
            <circle cx="18" cy="14" r="14" fill="#ffffff" opacity="0.12" />
            <circle cx="50" cy="54" r="16" fill="#000000" opacity="0.1" />
            {shape === "cat" && (
              <>
                <path d="M13 23 L16 8 L29 18 Z" fill={color} stroke="#0b0d14" strokeOpacity="0.16" />
                <path d="M51 23 L48 8 L35 18 Z" fill={color} stroke="#0b0d14" strokeOpacity="0.16" />
                <path d="M16 19 L17.5 12 L24 17.5 Z" fill={accent} opacity="0.8" />
                <path d="M48 19 L46.5 12 L40 17.5 Z" fill={accent} opacity="0.8" />
              </>
            )}
            {shape === "star" && (
              <path d="M32 4 L37 16 L50 15 L42 25 L48 38 L35 34 L32 48 L29 34 L16 38 L22 25 L14 15 L27 16 Z" fill={color} opacity="0.55" />
            )}
            {shape === "cloud" && (
              <>
                <circle cx="18" cy="26" r="12" fill={color} opacity="0.55" />
                <circle cx="46" cy="26" r="12" fill={color} opacity="0.55" />
                <circle cx="32" cy="16" r="13" fill={color} opacity="0.55" />
              </>
            )}
            {shape === "square" ? (
              <rect x="13" y="15" width="38" height="36" rx="13" fill={`url(#${gid}-face)`} stroke="#ffffff" strokeOpacity="0.25" strokeWidth="1.2" />
            ) : shape === "blob" ? (
              <path d="M12 33 C12 18 22 12 32 12 C44 12 53 18 53 32 C53 46 45 52 32 52 C19 52 12 46 12 33 Z" fill={`url(#${gid}-face)`} stroke="#ffffff" strokeOpacity="0.25" strokeWidth="1.2" />
            ) : (
              <circle cx="32" cy="33" r="21" fill={`url(#${gid}-face)`} stroke="#ffffff" strokeOpacity="0.25" strokeWidth="1.2" />
            )}
            {/* face */}
            <ellipse cx={eyes.left} cy={eyes.cy} rx="3" ry="3.6" fill="#111421" />
            <ellipse cx={eyes.right} cy={eyes.cy} rx="3" ry="3.6" fill="#111421" />
            <circle cx={eyes.left + 1} cy={eyes.cy - 1.2} r="1" fill="#ffffff" />
            <circle cx={eyes.right + 1} cy={eyes.cy - 1.2} r="1" fill="#ffffff" />
            <circle cx={eyes.left - 7} cy={eyes.cy + 6} r="3.2" fill="#ff7a9c" opacity="0.38" />
            <circle cx={eyes.right + 7} cy={eyes.cy + 6} r="3.2" fill="#ff7a9c" opacity="0.38" />
            <path d={`M${eyes.left + 3} ${eyes.cy + 8} Q32 ${eyes.cy + 14} ${eyes.right - 3} ${eyes.cy + 8}`} fill="none" stroke="#111421" strokeWidth="2" strokeLinecap="round" />
            {/* accessories */}
            {accessory === "crown" && (
              <path d="M21 14 L25 7 L32 12 L39 7 L43 14 Z" fill="#ffd166" stroke="#b7791f" strokeWidth="1" />
            )}
            {accessory === "halo" && <ellipse cx="32" cy="8" rx="12" ry="3.2" fill="none" stroke="#ffe08a" strokeWidth="2.2" />}
            {accessory === "antenna" && (
              <>
                <line x1="32" y1="13" x2="32" y2="5" stroke="#eef1f8" strokeWidth="2" strokeLinecap="round" />
                <circle cx="32" cy="4" r="3" fill="#ffb84d" />
              </>
            )}
            {accessory === "glasses" && (
              <g fill="none" stroke="#111421" strokeWidth="1.8">
                <circle cx={eyes.left} cy={eyes.cy} r="7" />
                <circle cx={eyes.right} cy={eyes.cy} r="7" />
                <line x1={eyes.left + 7} y1={eyes.cy} x2={eyes.right - 7} y2={eyes.cy} />
              </g>
            )}
            {accessory === "headphones" && (
              <path d="M12 33 C12 13 52 13 52 33" fill="none" stroke="#1a1f2e" strokeWidth="4" strokeLinecap="round" />
            )}
            {accessory === "sparkle" && (
              <>
                <path d="M49 9 L50.5 13 L54 14.5 L50.5 16 L49 20 L47.5 16 L44 14.5 L47.5 13 Z" fill="#fff" opacity="0.9" />
                <path d="M12 42 L13 45 L16 46 L13 47 L12 50 L11 47 L8 46 L11 45 Z" fill="#fff" opacity="0.7" />
              </>
            )}
            {accessory === "bow" && (
              <g transform="translate(43 16)">
                <path d="M0 0 L-7 -5 L-7 5 Z" fill="#ff7aa8" />
                <path d="M0 0 L7 -5 L7 5 Z" fill="#ff7aa8" />
                <circle cx="0" cy="0" r="2.4" fill="#ffd0e0" />
              </g>
            )}
          </svg>
        )}
      </span>
      {status && status !== "idle" && status !== "sleeping" && (
        <span className="status-dot" style={{ background: statusColor }} />
      )}
      {isMain && (
        <>
          <span className="main-ring" />
          <span className="leader" title="Main jolt">
            <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M3 8l4.5 3L12 5l4.5 6L21 8l-2 11H5L3 8z" />
            </svg>
          </span>
        </>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------
export function Modal({
  title,
  onClose,
  children,
  footer,
  size = "md",
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "wide" | "xl";
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const cls = size === "xl" ? "modal xl" : size === "wide" ? "modal wide" : "modal";
  return createPortal(
    <div className="modal-back" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`${cls} glass`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div className="modal-title">{title}</div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Confirm({
  title,
  body,
  confirmLabel = "Confirm",
  onCancel,
  onConfirm,
}: {
  title: string;
  body: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button className="btn ghost" onClick={onCancel}>Cancel</button>
          <button className="btn danger" onClick={onConfirm}>{confirmLabel}</button>
        </>
      }
    >
      <p className="sub" style={{ margin: 0 }}>{body}</p>
    </Modal>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span className="typing" aria-label={label}>
      <i />
      <i />
      <i />
    </span>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <h3>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  );
}

export function ErrorBanner({ message }: { message?: string | null }) {
  if (!message) return null;
  return <div className="bad-banner" role="alert">{message}</div>;
}

export function InfoBanner({ children }: { children: ReactNode }) {
  return <div className="info-banner">{children}</div>;
}

export function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}
function fallbackCopy(text: string): boolean {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const EFFORT_LABELS: Record<Effort, string> = { low: "Low", medium: "Medium", high: "High", max: "Max" };
export const EFFORT_COSTS: Record<Effort, string> = {
  low: "1 request · minimal thinking · fastest",
  medium: "1 request · balanced everyday thinking",
  high: "1 request · deep multi-step thinking",
  max: "1 request + 2 credits · xhigh · S2 only",
};

export function EffortControl({
  value,
  onChange,
  allowMax,
  compact = false,
}: {
  value: Effort;
  onChange: (v: Effort) => void;
  allowMax: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState<Effort>(value);
  const efforts: Effort[] = ["low", "medium", "high", "max"];
  return (
    <div style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 4 }}>
      <div className="effort" role="group" aria-label="Thinking effort">
        {efforts.map((e) => {
          const disabled = e === "max" && !allowMax;
          return (
            <button
              key={e}
              type="button"
              className={`${value === e ? "on" : ""} ${e === "max" ? "max" : ""}`}
              disabled={disabled}
              aria-pressed={value === e}
              title={EFFORT_COSTS[e]}
              onClick={() => {
                onChange(e);
                setHover(e);
              }}
            >
              {compact ? EFFORT_LABELS[e][0] : EFFORT_LABELS[e]}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="icon-btn"
        style={{ width: 28, height: 28 }}
        aria-label="What does effort cost?"
        onClick={() => setOpen((v) => !v)}
      >
        <span style={{ fontSize: 12, fontWeight: 800, color: "var(--text-3)" }}>i</span>
      </button>
      {open && (
        <div className="effort-pop glass" onMouseLeave={() => setOpen(false)}>
          <div className="label">Effort &amp; usage</div>
          {efforts.map((e) => (
            <button
              key={e}
              type="button"
              className={`effort-row ${value === e ? "on" : ""}`}
              onMouseEnter={() => setHover(e)}
              onClick={() => {
                if (e === "max" && !allowMax) return;
                onChange(e);
                setOpen(false);
              }}
              style={{ border: "none", background: value === e ? "rgba(124,92,255,.16)" : "transparent", textAlign: "left", width: "100%" }}
            >
              <strong>{EFFORT_LABELS[e]}</strong>
              <span style={{ color: "var(--text-3)", fontSize: 11.5, textAlign: "right", maxWidth: 170 }}>{EFFORT_COSTS[e]}</span>
            </button>
          ))}
          <div className="hint">
            {hover === "max" && !allowMax
              ? "Max is S2-only. Unlock S2 with invites or credits — never money."
              : "Per-message override. A jolt's saved default is in its Details panel. Quota is 1 request per reply; Max also spends 2 credits."}
          </div>
        </div>
      )}
    </div>
  );
}

export function tagTone(tag: string): string {
  switch (tag) {
    case "working":
    case "queued":
      return "working";
    case "needs_approval":
      return "needs_approval";
    case "done":
    case "success":
      return "done";
    case "failed":
    case "blocked":
      return "failed";
    default:
      return "cancelled";
  }
}

export function PrettyStatus({ status }: { status: string }) {
  return <span className={`status-pill ${tagTone(status)}`}>{status.replace(/_/g, " ")}</span>;
}
