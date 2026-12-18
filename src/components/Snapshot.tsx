// Snapshot: Ctrl+Shift+S (or the top-bar button) saves this window as a PNG
// in Pictures\Monitor, pen strokes included, then offers to show the file.
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";

export const SNAP = "monitor:snapshot";
/** Shows the "saved" toast for any file (detail: { path, where } or { error }). */
export const SAVED = "monitor:saved";

export function SnapshotHandler() {
  const [toast, setToast] = useState<{ path?: string; error?: string; where?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let timer: number | undefined;
    const take = async () => {
      if (busy) return;
      setBusy(true);
      setToast(null);
      // Let the toast and any hover state clear before the capture.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      try {
        const path = await invoke<string>("snapshot");
        setToast({ path });
      } catch (e) {
        setToast({ error: String(e) });
      } finally {
        setBusy(false);
        clearTimeout(timer);
        timer = window.setTimeout(() => setToast(null), 6000);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        take();
      }
    };
    const onSaved = (e: Event) => {
      setToast((e as CustomEvent).detail);
      clearTimeout(timer);
      timer = window.setTimeout(() => setToast(null), 6000);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(SNAP, take);
    window.addEventListener(SAVED, onSaved);
    return () => {
      window.removeEventListener(SAVED, onSaved);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(SNAP, take);
      clearTimeout(timer);
    };
  }, [busy]);

  if (!toast) return null;
  const name = toast.path?.split(/[\\/]/).pop();
  return (
    <div className="snap-toast" role="status">
      {toast.error ? (
        <span className="err">{toast.where ? "Export" : "Snapshot"} failed: {toast.error}</span>
      ) : (
        <>
          <span>
            Saved <b>{name}</b> in {toast.where ?? "Pictures\\Monitor"}
          </span>
          <button className="link" onClick={() => toast.path && revealItemInDir(toast.path)}>
            Show in folder
          </button>
        </>
      )}
      <button className="snap-x" onClick={() => setToast(null)} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}
