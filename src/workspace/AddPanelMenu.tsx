// "+" in each tab bar: adds a new panel (a second globe, another chart…)
// to that group of tabs, linked to the group's active panel.
import { useState } from "react";
import { createPortal } from "react-dom";
import type { IDockviewHeaderActionsProps } from "dockview-react";
import { PANELS, type PanelKind } from "./panels";
import { addInstance, linkOf } from "./dock";

const ORDER: PanelKind[] = ["globe", "country", "regions", "compare", "versus", "ranking", "workbench", "flows", "news", "watchlist", "chart", "quote", "sectors", "correlation", "yields", "calendar"];

export function AddPanelButton({ group, activePanel }: Pick<IDockviewHeaderActionsProps, "group" | "activePanel">) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        title="Add a panel here (each one can follow its own link group)"
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setMenu(menu ? null : { x: Math.min(r.left, window.innerWidth - 220), y: r.bottom + 4 });
        }}
      >
        +
      </button>
      {menu &&
        createPortal(
          <div className="link-menu-scrim" onPointerDown={() => setMenu(null)}>
            <div className="link-menu add-menu" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
              <div className="kicker">Add a panel</div>
              {ORDER.map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    addInstance(k, { group, scope: linkOf(activePanel) });
                    setMenu(null);
                  }}
                >
                  {PANELS[k].title}
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
