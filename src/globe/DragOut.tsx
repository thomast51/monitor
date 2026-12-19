// Press and hold on a country, then drag: the country's label follows the
// cursor and dropping it opens that country's panel where it lands (over
// the globe itself: in its usual place). A quick drag still spins the
// globe. Esc cancels.
import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useScopeId, useStoreApi } from "../state/store";
import { countryName } from "../lib/countries";
import { addUnlinkedAt, openPanel, openPanelAt } from "../workspace/dock";
import type { Engine } from "./engine";

/** How long to hold before the country comes loose. */
const HOLD_MS = 350;
/** Movement allowed during the hold (more means "spin the globe"). */
const HOLD_SLOP = 6;

export function useCountryDragOut(wrap: RefObject<HTMLElement | null>, engine: Engine) {
  const store = useStoreApi();
  const scope = useScopeId();
  const [ghost, setGhost] = useState<{ iso3: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || e.altKey || e.ctrlKey || e.shiftKey) return;
      const iso3 = engine.live.hover;
      if (!iso3) return;
      const g = engine.globe;
      const pov = g.pointOfView();
      const x0 = e.clientX, y0 = e.clientY;
      let last = { x: x0, y: y0 };
      let grabbed = false;

      // Puts the camera back, dropping any spin left from the press.
      const restore = () => {
        const c = g.controls() as unknown as { enableDamping: boolean; update: () => void };
        const damping = c.enableDamping;
        c.enableDamping = false;
        c.update();
        c.enableDamping = damping;
        g.pointOfView(pov, 200);
      };
      const grab = () => {
        grabbed = true;
        g.controls().enabled = false;
        restore();
        document.body.classList.add("dragging-country");
        setGhost({ iso3, ...last });
      };
      const timer = window.setTimeout(grab, HOLD_MS);

      const finish = () => {
        window.clearTimeout(timer);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("keydown", key, true);
        if (!grabbed) return;
        g.controls().enabled = true;
        restore();
        document.body.classList.remove("dragging-country");
        setGhost(null);
      };
      const move = (ev: PointerEvent) => {
        last = { x: ev.clientX, y: ev.clientY };
        if (!grabbed) {
          // Moved before the hold ended: an ordinary spin.
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > HOLD_SLOP) finish();
          return;
        }
        setGhost({ iso3, ...last });
      };
      const up = (ev: PointerEvent) => {
        const wasGrabbed = grabbed;
        finish();
        if (!wasGrabbed) return;
        // No stopPropagation: the orbit controls must see the release, or
        // they keep thinking the button is down.
        const s = store.getState();
        const r = el.getBoundingClientRect();
        const overGlobe = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
        // Dropped on the dock while a Country tab is already open: a new
        // tab for this country, unlinked, so both countries stay on screen.
        if (!overGlobe && addUnlinkedAt("country", ev.clientX, ev.clientY, scope, { focus: iso3, selection: [iso3] })) return;
        if (!s.selection.includes(iso3)) s.setSelection([iso3]);
        s.setFocus(iso3);
        if (overGlobe) openPanel("country");
        else openPanelAt("country", ev.clientX, ev.clientY);
      };
      const key = (ev: KeyboardEvent) => {
        if (ev.key !== "Escape" || !grabbed) return;
        ev.stopPropagation();
        finish();
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up, true);
      window.addEventListener("keydown", key, true);
    };
    el.addEventListener("pointerdown", down, true);
    return () => el.removeEventListener("pointerdown", down, true);
  }, [wrap, engine, store, scope]);

  return ghost
    ? createPortal(
        <div className="drag-ghost" style={{ left: ghost.x, top: ghost.y }}>
          {countryName(ghost.iso3)}
          <span>Drop on a panel to open it there</span>
        </div>,
        document.body,
      )
    : null;
}
