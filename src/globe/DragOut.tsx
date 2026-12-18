// Press on a country and drag it out of the globe panel: dropping it opens
// that country's panel where it lands, and the globe goes back to where it
// was before the drag started.
import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../state/store";
import { countryName } from "../lib/countries";
import { openPanelAt } from "../workspace/dock";
import { getEngine, live } from "./engine";

export function useCountryDragOut(wrap: RefObject<HTMLElement | null>) {
  const [ghost, setGhost] = useState<{ iso3: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || e.altKey) return;
      const iso3 = live.hover;
      if (!iso3) return;
      const g = getEngine().globe;
      const pov = g.pointOfView();
      let out = false;
      // Puts the camera back, dropping any spin left from the drag.
      const restore = () => {
        const c = g.controls() as unknown as { enableDamping: boolean; update: () => void };
        const damping = c.enableDamping;
        c.enableDamping = false;
        c.update();
        c.enableDamping = damping;
        g.pointOfView(pov, 250);
      };
      const outside = (ev: PointerEvent) => {
        const r = el.getBoundingClientRect();
        return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
      };
      const move = (ev: PointerEvent) => {
        if (!out && outside(ev)) {
          out = true;
          // Stop the rotation and put the globe back as it was.
          g.controls().enabled = false;
          restore();
        }
        if (out) setGhost({ iso3, x: ev.clientX, y: ev.clientY });
      };
      const up = (ev: PointerEvent) => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up, true);
        if (!out) return;
        g.controls().enabled = true;
        restore();
        setGhost(null);
        if (!outside(ev)) return; // brought back over the globe: cancelled
        const s = useStore.getState();
        if (!s.selection.includes(iso3)) s.setSelection([iso3]);
        s.setFocus(iso3);
        openPanelAt("country", ev.clientX, ev.clientY);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up, true);
    };
    el.addEventListener("pointerdown", down, true);
    return () => el.removeEventListener("pointerdown", down, true);
  }, [wrap]);

  return ghost
    ? createPortal(
        <div className="drag-ghost" style={{ left: ghost.x, top: ghost.y }}>
          {countryName(ghost.iso3)}
          <span>Drop to open its panel</span>
        </div>,
        document.body,
      )
    : null;
}
