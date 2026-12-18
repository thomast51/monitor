// "A new version is available" banner, from a quiet check after launch.
import { useEffect } from "react";
import { checkForUpdate, dismissUpdate, installUpdate, useUpdate } from "../lib/updates";

export function UpdateBanner() {
  const { state, dismissed } = useUpdate();
  useEffect(() => {
    // Only installed builds can update; the dev build has nothing to check.
    if (import.meta.env.DEV) return;
    const id = window.setTimeout(() => void checkForUpdate(), 8000);
    return () => window.clearTimeout(id);
  }, []);

  if (dismissed || (state.kind !== "available" && state.kind !== "installing")) return null;
  return (
    <div className="update-banner" role="status">
      {state.kind === "available" ? (
        <>
          <span>
            <b>Monitor {state.version}</b> is available.
          </span>
          <button onClick={() => void installUpdate()}>Install and restart</button>
          <button className="link" onClick={dismissUpdate}>
            Later
          </button>
        </>
      ) : (
        <span>Downloading the update{state.percent != null ? ` · ${state.percent}%` : "…"} The app restarts when it is installed.</span>
      )}
    </div>
  );
}
