// Search box in the Country tab's corner: switches the tab's country. In a
// link group with a globe, the globe selects it and flies there too.
import { useState } from "react";
import { useStoreApi } from "../state/store";
import { countryName, searchCountries } from "../lib/countries";

export function CountrySearch({
  autoFocus,
  onPick,
  placeholder = "Find a country…",
  className,
}: {
  autoFocus?: boolean;
  /** What a pick does; by default the tab's country becomes it (selected, focused, flown to). */
  onPick?: (iso: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const store = useStoreApi();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const hits = searchCountries(q, 8);

  const pick = (iso: string) => {
    if (onPick) onPick(iso);
    else {
      const s = store.getState();
      s.setSelection([iso]);
      s.setFocus(iso);
      s.flyTo(iso);
    }
    setQ("");
    setOpen(false);
  };

  return (
    <div className={"country-search" + (className ? " " + className : "")} onPointerDown={(e) => e.stopPropagation()}>
      <input
        type="search"
        placeholder={placeholder}
        value={q}
        autoFocus={autoFocus}
        spellCheck={false}
        onChange={(e) => (setQ(e.target.value), setOpen(true), setI(0))}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          // The app's own shortcuts (?, /, letters) stay out of the box.
          e.stopPropagation();
          if (e.key === "ArrowDown") (e.preventDefault(), setI((x) => Math.min(x + 1, hits.length - 1)));
          else if (e.key === "ArrowUp") (e.preventDefault(), setI((x) => Math.max(x - 1, 0)));
          else if (e.key === "Enter" && hits[i]) pick(hits[i]);
          else if (e.key === "Escape") (setQ(""), (e.target as HTMLInputElement).blur());
        }}
      />
      {open && hits.length > 0 && (
        <ul className="country-search-list">
          {hits.map((iso, k) => (
            <li key={iso} className={k === i ? "on" : ""} onMouseDown={(e) => (e.preventDefault(), pick(iso))} onMouseEnter={() => setI(k)}>
              <span>{countryName(iso)}</span>
              <em>{iso}</em>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
