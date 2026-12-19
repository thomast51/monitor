// Keeps every link group's store identical across the main window and
// pop-outs, using Tauri events (broadcast to every window of the app).
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";
import { allScopes, onScopeCreated, pickShared, scopeStore, SHARED_KEYS, type SharedState } from "./store";

const STATE_EVT = "monitor://state";
const HELLO_EVT = "monitor://hello";

export async function startSync(isMain: boolean) {
  if (!isTauri()) return;
  const me = getCurrentWindow().label;
  let applyingRemote = false;

  await listen<{ from: string; scope: string; state: SharedState }>(STATE_EVT, (e) => {
    if (e.payload.from === me) return;
    applyingRemote = true;
    scopeStore(e.payload.scope ?? "a").setState(e.payload.state);
    applyingRemote = false;
  });

  onScopeCreated((scope, st) => {
    st.subscribe((s, prev) => {
      if (applyingRemote) return;
      if (SHARED_KEYS.some((k) => s[k] !== prev[k])) void emit(STATE_EVT, { from: me, scope, state: pickShared(s) });
    });
  });

  if (isMain) {
    // A new pop-out asks for the current state of every group when it starts.
    await listen(HELLO_EVT, () => {
      for (const scope of allScopes()) void emit(STATE_EVT, { from: me, scope, state: pickShared(scopeStore(scope).getState()) });
    });
  } else {
    await emit(HELLO_EVT, { from: me });
  }
}
