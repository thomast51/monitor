// The colour chip in each tab: which link group the panel follows.
// Panels of one colour share selection, metric, stock, years…; "unlinked"
// panels keep their own.
import { useState } from "react";
import { createPortal } from "react-dom";
import { LINKS } from "../state/store";
import { isPrivate, setPanelLink } from "./dock";

export const LINK_NAMES: Record<string, string> = { a: "Red", b: "Blue", c: "Green", d: "Gold" };

export function LinkChip({ panelId, link }: { panelId: string; link: string }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const priv = isPrivate(link);
  return (
    <>
      <span
        className={`link-chip link-${priv ? "none" : link}`}
        title={priv ? "Unlinked: this panel keeps its own selection and settings. Click to link it." : `Linked: ${LINK_NAMES[link]} group. Click to change.`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setMenu(menu ? null : { x: r.left, y: r.bottom + 4 });
        }}
      />
      {menu &&
        createPortal(
          <div className="link-menu-scrim" onPointerDown={() => setMenu(null)}>
            <div className="link-menu" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
              <div className="kicker">Link group</div>
              {LINKS.map((l) => (
                <button key={l} className={l === link ? "on" : ""} onClick={() => (setPanelLink(panelId, l), setMenu(null))}>
                  <i className={`link-chip link-${l}`} /> {LINK_NAMES[l]}
                </button>
              ))}
              <button className={priv ? "on" : ""} onClick={() => (setPanelLink(panelId, "unlinked"), setMenu(null))}>
                <i className="link-chip link-none" /> Unlinked
              </button>
              <p>Panels of the same colour share their selection, metric, stock and years.</p>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
