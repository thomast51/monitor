// Keeps the shared store identical across the main window and pop-outs,
// using Tauri events (broadcast to every window of the app).
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";
import { pickShared, SHARED_KEYS, useStore, type SharedState } from "./store";

const STATE_EVT = "monitor://state";
const HELLO_EVT = "monitor://hello";

export async function startSync(isMain: boolean) {
  if (!isTauri()) return;
  const me = getCurrentWindow().label;
  let applyingRemote = false;

  await listen<{ from: string; state: SharedState }>(STATE_EVT, (e) => {
    if (e.payload.from === me) return;
    applyingRemote = true;
    useStore.setState(e.payload.state as Partial<ReturnType<typeof useStore.getState>>);
    applyingRemote = false;
  });

  useStore.subscribe((s, prev) => {
    if (applyingRemote) return;
    if (SHARED_KEYS.some((k) => s[k] !== prev[k])) {
      void emit(STATE_EVT, { from: me, state: pickShared(s) });
    }
  });

  if (isMain) {
    // A new pop-out asks for the current state when it starts.
    await listen(HELLO_EVT, () => {
      void emit(STATE_EVT, { from: me, state: pickShared(useStore.getState()) });
    });
  } else {
    await emit(HELLO_EVT, { from: me });
  }
}
