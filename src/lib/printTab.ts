// Prints one tab (or saves it as PDF from the print dialog): its content is
// copied onto a clean page, in the day (paper) palette, with charts and the
// globe turned into pictures so they print as shown.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { mainStore } from "../state/store";
import { forEachEngine } from "../globe/engine";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Pictures of every canvas under `el`, in document order. */
function canvasImages(el: HTMLElement): (string | null)[] {
  return [...el.querySelectorAll("canvas")].map((c) => {
    try {
      // WebGL canvases (the globe) keep no picture between frames: draw one
      // now and read it straight away.
      forEachEngine((e) => {
        if (e.el.contains(c)) e.globe.renderer().render(e.globe.scene(), e.globe.camera());
      });
      return c.width && c.height ? c.toDataURL("image/png") : null;
    } catch {
      return null;
    }
  });
}

/** `preview`: builds the page without opening the dialog (returns the
 *  clean-up), for checking the layout. */
export async function printTab(panelId: string, title: string, preview = false): Promise<(() => void) | void> {
  /** The tab's content, looked up again after the palette switch re-draws it. */
  const find = () => document.querySelector<HTMLElement>(`.panel-shell[data-panel="${CSS.escape(panelId)}"]`)?.firstElementChild as HTMLElement | null;
  const night = mainStore.getState().theme === "night";
  if (night) {
    // Panels re-draw in the paper palette; give them a moment.
    mainStore.getState().setTheme("day");
    await sleep(1600);
  }
  const live = find();
  if (!live) {
    if (night) mainStore.getState().setTheme("night");
    return;
  }
  const shots = canvasImages(live);
  const rect = live.getBoundingClientRect();

  const root = document.createElement("div");
  root.id = "print-root";
  const head = document.createElement("header");
  head.className = "print-head";
  head.innerHTML = `<span class="brand-name">Monitor</span><span class="print-title"></span><span class="print-date"></span>`;
  head.querySelector(".print-title")!.textContent = title;
  head.querySelector(".print-date")!.textContent = new Date().toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" });
  root.appendChild(head);

  const body = document.createElement("div");
  body.className = "print-body";
  const clone = live.cloneNode(true) as HTMLElement;
  [...clone.querySelectorAll("canvas")].forEach((c, i) => {
    const src = shots[i];
    if (!src) return c.remove();
    const img = document.createElement("img");
    img.src = src;
    // Same place and size as the canvas (charts stack several of them).
    img.style.cssText = c.style.cssText;
    if (!c.style.width) img.style.width = `${c.clientWidth || c.width}px`;
    if (!c.style.height) img.style.height = "auto";
    img.className = "print-canvas";
    c.replaceWith(img);
  });
  // Live inputs keep their typed values in the copy.
  clone.querySelectorAll("select, input").forEach((el) => el.closest(".country-search, .metric-clear") && el.remove());
  body.style.width = `${Math.round(rect.width)}px`;
  // Fit the tab's width to a landscape page (about 1040 CSS pixels).
  body.style.zoom = String(Math.min(1, 1040 / Math.max(1, rect.width)));
  body.appendChild(clone);
  root.appendChild(body);
  document.body.appendChild(root);
  document.body.classList.add("print-one");
  // Let the pictures decode before the dialog takes its snapshot.
  await Promise.all([...root.querySelectorAll("img")].map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r)))));
  await sleep(100);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    root.remove();
    document.body.classList.remove("print-one");
    if (night) mainStore.getState().setTheme("night");
    window.removeEventListener("afterprint", cleanup);
    window.removeEventListener("pointerdown", cleanup, true);
  };
  if (preview) return cleanup;
  window.addEventListener("afterprint", cleanup);
  try {
    if (isTauri()) await invoke("print_window");
    else window.print();
  } catch {
    window.print();
  }
  // The dialog may not report closing: the next click tidies up.
  setTimeout(() => window.addEventListener("pointerdown", cleanup, true), 500);
}
