// "+" in each tab bar: adds a new panel (a second globe, another chart…)
// to that group of tabs, linked to the group's active panel.
import { useState } from "react";
import { createPortal } from "react-dom";
import type { IDockviewHeaderActionsProps } from "dockview-react";
import { PANELS, type PanelKind } from "./panels";
import { addInstance, hasInstance, linkOf } from "./dock";
import { pickShared, scopeStore } from "../state/store";

const ORDER: PanelKind[] = ["globe", "country", "regions", "compare", "versus", "ranking", "workbench", "flows", "news", "watchlist", "chart", "quote", "sectors", "correlation", "yields", "calendar"];

export function AddPanelButton({ group, activePanel }: Pick<IDockviewHeaderActionsProps, "group" | "activePanel">) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        title="Add a panel here. A second one of a kind in the same colour starts unlinked: it can show something else."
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
                    // A second panel of a kind in the same colour would only
                    // mirror the first: it starts unlinked instead.
                    const link = linkOf(activePanel);
                    if (hasInstance(k, link)) {
                      const scope = `p:${k}-${Date.now().toString(36)}`;
                      scopeStore(scope).setState(pickShared(scopeStore(link).getState()));
                      addInstance(k, { group, scope })?.api.setActive();
                    } else addInstance(k, { group, scope: link })?.api.setActive();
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
