// Updates: the app asks GitHub's "latest" release for a newer signed build
// shortly after launch, and from Help → About. Installing restarts the app.
import { useSyncExternalStore } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "none" }
  | { kind: "available"; version: string; notes: string }
  | { kind: "installing"; percent: number | null }
  | { kind: "error"; message: string };

let state: UpdateState = { kind: "idle" };
let update: Update | null = null;
let dismissed = false;
const listeners = new Set<() => void>();
const set = (s: UpdateState) => {
  state = s;
  for (const f of listeners) f();
};

export async function checkForUpdate(): Promise<void> {
  if (state.kind === "checking" || state.kind === "installing") return;
  set({ kind: "checking" });
  try {
    update = await check({ timeout: 20_000 });
    set(update ? { kind: "available", version: update.version, notes: update.body ?? "" } : { kind: "none" });
  } catch (e) {
    set({ kind: "error", message: String(e) });
  }
}

export async function installUpdate(): Promise<void> {
  if (!update) return;
  let total = 0;
  let done = 0;
  set({ kind: "installing", percent: null });
  try {
    await update.downloadAndInstall((ev) => {
      if (ev.event === "Started") total = ev.data.contentLength ?? 0;
      else if (ev.event === "Progress") {
        done += ev.data.chunkLength;
        set({ kind: "installing", percent: total ? Math.round((done / total) * 100) : null });
      }
    });
    // On Windows the installer closes the app itself; elsewhere restart it.
    await relaunch();
  } catch (e) {
    set({ kind: "error", message: String(e) });
  }
}

export const dismissUpdate = () => {
  dismissed = true;
  for (const f of listeners) f();
};

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
let snap: { state: UpdateState; dismissed: boolean } = { state, dismissed };
export const useUpdate = () =>
  useSyncExternalStore(subscribe, () => (snap.state === state && snap.dismissed === dismissed ? snap : (snap = { state, dismissed })));
