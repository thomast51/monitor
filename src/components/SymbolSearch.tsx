// Ticker or company search (Yahoo Finance): what a pick does is up to the tab.
import { useEffect, useRef, useState } from "react";
import { markets, type SearchHit } from "../lib/api";

export function SymbolSearch({ onPick, placeholder = "Find a ticker or company…", className }: { onPick: (h: SearchHit) => void; placeholder?: string; className?: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const timer = useRef<number>(0);

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (q.trim().length < 1) return setHits([]);
    timer.current = window.setTimeout(() => {
      markets.search(q.trim()).then((r) => setHits(r.quotes.slice(0, 8)), () => setHits([]));
    }, 250);
  }, [q]);

  const pick = (h: SearchHit) => {
    onPick(h);
    setQ("");
    setHits([]);
  };

  return (
    <div className={"addbox" + (className ? " " + className : "")} onPointerDown={(e) => e.stopPropagation()}>
      <input
        placeholder={placeholder}
        value={q}
        spellCheck={false}
        onChange={(e) => setQ(e.target.value)}
        onBlur={() => setTimeout(() => setHits([]), 150)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && hits[0]) pick(hits[0]);
          if (e.key === "Escape") (setQ(""), setHits([]));
        }}
      />
      {hits.length > 0 && (
        <ul className="addbox-hits">
          {hits.map((h) => (
            <li key={h.symbol} onMouseDown={(e) => (e.preventDefault(), pick(h))}>
              <b>{h.symbol}</b> <span>{h.name}</span> <i>{h.kind} · {h.exchange}</i>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
