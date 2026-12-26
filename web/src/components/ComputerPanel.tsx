import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Hand, Keyboard, Monitor, Power, RefreshCw, Send } from "lucide-react";
import { connectBrowserSocket, type Jolt } from "../lib/api";
import { useApp } from "../context";
import { ErrorBanner, InfoBanner } from "../ui";

export function ComputerPanel({ jolt }: { jolt: Jolt }) {
  const { config, toast } = useApp();
  const [image, setImage] = useState<string | null>(null);
  const [url, setUrl] = useState(jolt.computer.currentUrl || "");
  const [awake, setAwake] = useState(jolt.computer.state === "awake");
  const [takeOver, setTakeOver] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState(jolt.computer.currentUrl && jolt.computer.currentUrl !== "about:blank" ? jolt.computer.currentUrl : "");
  const [typeText, setTypeText] = useState("");
  const wsRef = useRef<WebSocket | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const send = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    setImage(null);
    setAwake(jolt.computer.state === "awake");
    setUrl(jolt.computer.currentUrl || "");
    setUrlInput(jolt.computer.currentUrl && jolt.computer.currentUrl !== "about:blank" ? jolt.computer.currentUrl : "");
    setTakeOver(false);
    const ws = connectBrowserSocket(jolt.id, (msg) => {
      const t = String(msg.type || "");
      if (t === "frame") {
        setAwake(Boolean(msg.awake));
        setImage(msg.image ? String(msg.image) : null);
        if (msg.url) setUrl(String(msg.url));
        if (typeof msg.takeOver === "boolean") setTakeOver(msg.takeOver);
      } else if (t === "awake") {
        setAwake(Boolean(msg.awake));
        send({ type: "frame" });
      } else if (t === "error") {
        setError(String(msg.error || "Browser error"));
      } else if (t === "hello") {
        send({ type: "frame" });
      }
    });
    if (!ws) {
      setError("WebSocket is not available in this browser.");
      return;
    }
    wsRef.current = ws;
    ws.onopen = () => {
      setConnected(true);
      setError(null);
      send({ type: "frame" });
    };
    ws.onclose = () => setConnected(false);
    ws.onerror = () => setError("Live browser connection failed. The server may have restarted.");
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden" && ws.readyState === WebSocket.OPEN) send({ type: "frame" });
    }, 2600);
    return () => {
      window.clearInterval(timer);
      ws.close();
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [jolt.id, send, jolt.computer.state, jolt.computer.currentUrl]);

  function wake() {
    setError(null);
    if (!send({ type: "wake" })) setError("Not connected to the browser service yet. Try again in a moment.");
  }

  function sleep() {
    send({ type: "sleep" });
    setImage(null);
    setAwake(false);
    setTakeOver(false);
  }

  function clickAt(e: React.MouseEvent<HTMLImageElement>) {
    const el = imgRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 1280);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 800);
    if (!send({ type: "input", kind: "click", x, y })) toast("Browser is not connected.", "bad");
  }

  function typeNow() {
    if (!typeText) return;
    send({ type: "input", kind: "type", text: typeText });
    setTypeText("");
  }

  function key(k: string) {
    send({ type: "input", kind: "key", key: k });
  }

  const available = config?.browserReady !== false;

  return (
    <div className="col" style={{ gap: 10 }}>
      {!available && (
        <InfoBanner>
          Chromium is not installed on this server, so the live Computer panel is unavailable here. Every other surface still works. On a server container with Chromium (the included Dockerfile installs it), each jolt gets a real isolated browser.
        </InfoBanner>
      )}
      <ErrorBanner message={error} />
      <div className={`computer-stage ${takeOver ? "takeover" : ""}`}>
        {awake && image ? (
          <img
            ref={imgRef}
            src={image}
            alt={`${jolt.name}'s live browser view`}
            onClick={clickAt}
            draggable={false}
            style={{ cursor: takeOver ? "crosshair" : "pointer" }}
          />
        ) : (
          <div className="placeholder">
            <Monitor size={28} />
            <strong>{awake ? "Waking browser…" : `${jolt.name}’s browser is asleep`}</strong>
            <span>{awake ? "The profile restores its tabs, cookies and logins." : "Browsers wake when working and sleep when idle to control cost."}</span>
          </div>
        )}
      </div>
      <div className="computer-url" title={url}>{url || "about:blank"}</div>
      <div className="computer-bar">
        {!awake ? (
          <button className="btn sm good" onClick={wake} disabled={!available}><Power size={14} /> Wake browser</button>
        ) : (
          <button className="btn sm" onClick={sleep}><Power size={14} /> Sleep</button>
        )}
        <button className="btn sm" onClick={() => send({ type: "frame" })} disabled={!connected}><RefreshCw size={14} /> Refresh</button>
        {takeOver ? (
          <button className="btn sm good" onClick={() => send({ type: "input", kind: "handback" })}><Hand size={14} /> Hand back</button>
        ) : (
          <span className="hint">Click the live view to take control.</span>
        )}
      </div>
      <div className="row">
        <input
          className="input"
          style={{ height: 34, padding: "6px 10px", fontSize: 12.5 }}
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="https://example.com"
          aria-label="Navigate this jolt’s browser"
          onKeyDown={(e) => {
            if (e.key === "Enter" && urlInput.trim()) {
              send({ type: "input", kind: "navigate", url: urlInput.trim() });
            }
          }}
        />
        <button className="btn sm" onClick={() => urlInput.trim() && send({ type: "input", kind: "navigate", url: urlInput.trim() })} disabled={!awake}><ArrowRight size={14} /></button>
      </div>
      <div className="row wrap">
        <button className="icon-btn" onClick={() => send({ type: "input", kind: "scroll", dy: -520 })} aria-label="Scroll up" disabled={!awake}><ArrowLeft size={15} style={{ transform: "rotate(90deg)" }} /></button>
        <button className="icon-btn" onClick={() => send({ type: "input", kind: "scroll", dy: 520 })} aria-label="Scroll down" disabled={!awake}><ArrowRight size={15} style={{ transform: "rotate(90deg)" }} /></button>
        {["Enter", "Tab", "Backspace", "Escape"].map((k) => (
          <button key={k} className="btn sm" onClick={() => key(k)} disabled={!awake}>{k}</button>
        ))}
      </div>
      <div className="row">
        <input
          className="input"
          style={{ height: 34, padding: "6px 10px", fontSize: 12.5 }}
          value={typeText}
          onChange={(e) => setTypeText(e.target.value)}
          placeholder="Type into the focused field in the live view…"
          aria-label="Text to type in the live browser"
          onKeyDown={(e) => {
            if (e.key === "Enter") typeNow();
          }}
        />
        <button className="btn sm" onClick={typeNow} disabled={!awake}><Keyboard size={14} /> <Send size={13} /></button>
      </div>
      <div className="hint">
        Take-over is for signing in, 2FA, CAPTCHA or passkeys. Type secrets in the live browser or its secure field, never in chat. The session stays only in {jolt.name}’s isolated profile.
      </div>
    </div>
  );
}
