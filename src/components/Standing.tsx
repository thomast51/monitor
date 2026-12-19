// A country's standing: the blocs it belongs to (Wikidata) and how many of
// its people and companies the main sanctions lists name (OpenSanctions).
import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import isoCountries from "i18n-iso-countries";
import { api, type Membership, type SanctionsList } from "../lib/api";
import { Loader } from "./Loader";

/** Blocs shown first, by name as Wikidata labels them. */
const KEY_BLOCS: [RegExp, string][] = [
  [/^United Nations$/, "UN"],
  [/^United Nations Security Council$/, "UN Security Council"],
  [/^states with nuclear weapons$/i, "Nuclear-armed"],
  [/^European Union$/, "EU"],
  [/^NATO$|North Atlantic Treaty Organization/, "NATO"],
  [/^G7$|Group of Seven/, "G7"],
  [/^G20$|Group of Twenty/, "G20"],
  [/^BRICS$/, "BRICS"],
  [/^OPEC$|Organization of the Petroleum Exporting Countries/, "OPEC"],
  [/^OPEC\+$/, "OPEC+"],
  [/^OECD$|Organi[sz]ation for Economic Co-?operation and Development/, "OECD"],
  [/^World Trade Organization$/, "WTO"],
  [/^ASEAN$|Association of Southeast Asian Nations/, "ASEAN"],
  [/^African Union$/, "African Union"],
  [/^Arab League$|League of Arab States/, "Arab League"],
  [/^Shanghai Cooperation Organisation$/, "SCO"],
  [/^Collective Security Treaty Organization$/, "CSTO"],
  [/^Eurasian Economic Union$/, "EAEU"],
  [/^Commonwealth of Independent States$/, "CIS"],
  [/^Gulf Cooperation Council$|Cooperation Council for the Arab States of the Gulf/, "GCC"],
  [/^Mercosur$|^Mercosul$|Southern Common Market/, "Mercosur"],
  [/^Organization of American States$/, "OAS"],
  [/^Commonwealth of Nations$/, "Commonwealth"],
  [/^Council of Europe$/, "Council of Europe"],
  [/^Schengen Area$/, "Schengen"],
  [/^Quad$|Quadrilateral Security Dialogue/, "Quad"],
  [/^AUKUS$/, "AUKUS"],
];
const keyName = (label: string) => KEY_BLOCS.find(([re]) => re.test(label))?.[1] ?? null;
const keyRank = (label: string) => KEY_BLOCS.findIndex(([re]) => re.test(label));

let sanctionsMemo: Promise<SanctionsList[]> | null = null;
const sanctionsOnce = () => {
  if (!sanctionsMemo) {
    sanctionsMemo = api.sanctions();
    sanctionsMemo.catch(() => (sanctionsMemo = null));
  }
  return sanctionsMemo;
};

export function Standing({ iso3 }: { iso3: string }) {
  const [members, setMembers] = useState<Membership[] | null>(null);
  const [membersErr, setMembersErr] = useState<string | null>(null);
  const [lists, setLists] = useState<SanctionsList[] | null>(null);
  const [listsErr, setListsErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    setMembers(null);
    setMembersErr(null);
    setAll(false);
    api.memberships(iso3).then(
      (m) => alive && setMembers(m),
      (e) => alive && setMembersErr(String(e)),
    );
    sanctionsOnce().then(
      (l) => alive && setLists(l),
      (e) => alive && setListsErr(String(e)),
    );
    return () => {
      alive = false;
    };
  }, [iso3]);

  const iso2 = (isoCountries.alpha3ToAlpha2(iso3) ?? "").toLowerCase();
  const key = (members ?? []).filter((m) => keyName(m.label)).sort((a, b) => keyRank(a.label) - keyRank(b.label));
  const rest = (members ?? []).filter((m) => !keyName(m.label));
  const rows = (lists ?? []).map((l) => ({ ...l, n: l.counts[iso2] ?? 0 })).sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...rows.map((r) => r.n));
  const updated = (lists ?? []).map((l) => l.updated).filter(Boolean).sort().pop();

  return (
    <section className="standing">
      <div className="section-title">
        Memberships & sanctions <span className="muted">· Wikidata, OpenSanctions</span>
      </div>

      {membersErr && <p className="err">{membersErr}</p>}
      {!members && !membersErr && <Loader compact label="Asking Wikidata…" />}
      {members && (
        <div className="standing-blocs">
          {key.map((m) => (
            <button key={m.id} className="bloc key" onClick={() => void openUrl(m.url)} title={`${m.label}${m.since ? `, member since ${m.since}` : ""}`}>
              {keyName(m.label)}
              {m.since && <em>{m.since}</em>}
            </button>
          ))}
          {!key.length && <span className="muted">None of the main blocs.</span>}
          {rest.length > 0 && !all && (
            <button className="link" onClick={() => setAll(true)}>
              and {rest.length} more organisations
            </button>
          )}
          {all &&
            rest.map((m) => (
              <button key={m.id} className="bloc" onClick={() => void openUrl(m.url)} title={m.since ? `Member since ${m.since}` : m.label}>
                {m.label}
              </button>
            ))}
        </div>
      )}

      {listsErr && <p className="err">{listsErr}</p>}
      {!lists && !listsErr && <Loader compact label="Loading sanctions lists…" />}
      {lists && (
        <>
          <p className="standing-note">
            {rows.some((r) => r.n)
              ? "People, companies, vessels and other targets linked to the country on each list. A government itself is rarely listed: the count shows how far each list reaches into the country."
              : "Not linked to any target on the main sanctions lists."}
          </p>
          {rows.some((r) => r.n) && (
            <table className="grid-table dense standing-table">
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} title={`${r.n.toLocaleString("en-US")} of the ${r.total.toLocaleString("en-US")} targets on this list${r.updated ? `, updated ${r.updated}` : ""}`}>
                    <td>{r.label}</td>
                    <td className="bar-col"><i style={{ width: `${(r.n / max) * 100}%` }} /></td>
                    <td className="num">{r.n ? r.n.toLocaleString("en-US") : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {updated && <p className="standing-src">OpenSanctions, lists as of {updated}. Free for non-commercial use.</p>}
        </>
      )}
    </section>
  );
}
