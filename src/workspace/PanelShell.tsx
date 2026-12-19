// Wraps every panel: gives it its link group's store (ScopeContext) and its
// own identity (PanelContext), in the dock and in pop-out windows.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ScopeContext, scopeStore } from "../state/store";
import type { PanelKind } from "./panels";
import { activatePanel, activeScope, onActiveScope } from "./dock";

type Params = Record<string, unknown>;
export const PanelContext = createContext<{ id: string; kind: PanelKind | null; link: string; params: Params }>({ id: "", kind: null, link: "a", params: {} });
export const usePanel = () => useContext(PanelContext);

export function PanelShell({ id, kind, link, params, children }: { id: string; kind: PanelKind; link: string; params?: Params; children: ReactNode }) {
  const scope = useMemo(() => ({ id: link, store: scopeStore(link) }), [link]);
  const panel = useMemo(() => ({ id, kind, link, params: params ?? {} }), [id, kind, link, params]);
  return (
    <PanelContext.Provider value={panel}>
      <ScopeContext.Provider value={scope}>
        <div className="panel-shell" data-scope={link} data-panel={id} onPointerDownCapture={() => activatePanel(id)}>
          {children}
        </div>
      </ScopeContext.Provider>
    </PanelContext.Provider>
  );
}

/** Outside panels (top bar, command bar): reads the active panel's group. */
export function ActiveScope({ children }: { children: ReactNode }) {
  const [id, setId] = useState(activeScope);
  useEffect(() => onActiveScope(setId), []);
  const scope = useMemo(() => ({ id, store: scopeStore(id) }), [id]);
  return <ScopeContext.Provider value={scope}>{children}</ScopeContext.Provider>;
}

/** A dock panel's params, kept current. */
export function useParams(api: { onDidParametersChange: (f: (p: Params) => void) => { dispose: () => void } }, initial: Params | undefined) {
  const [params, setParams] = useState<Params>(initial ?? {});
  useEffect(() => {
    const d = api.onDidParametersChange((p) => setParams({ ...(p ?? {}) }));
    return () => d.dispose();
  }, [api]);
  return params;
}

/** A dock panel's link, kept current when it changes (tab chip). */
export function useLinkParam(api: { onDidParametersChange: (f: (p: { link?: string }) => void) => { dispose: () => void } }, initial: string | undefined) {
  const [link, setLink] = useState(initial ?? "a");
  useEffect(() => {
    const d = api.onDidParametersChange((p) => setLink(p?.link ?? "a"));
    return () => d.dispose();
  }, [api]);
  return link;
}
