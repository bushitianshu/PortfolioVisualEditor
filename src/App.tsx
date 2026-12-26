import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Editor from "./editor/Editor";
import {
  AllOverrides,
  CANVAS_H,
  CANVAS_W,
  EMPTY_OVERRIDE,
  Override,
  isDefault,
  loadPage,
  savePage,
} from "./editor/model";
import * as home from "./pages/home";
import * as about from "./pages/about";
import * as contact from "./pages/contact";
import * as brand from "./pages/brand";
import * as poster from "./pages/poster";
import * as book from "./pages/book";
import * as logo from "./pages/logo";
import * as info from "./pages/info";
import * as photo from "./pages/photo";

type PageDef = { id: string; mod: { meta: { bg: string }; Header: React.ComponentType; Content: React.ComponentType }; fit: boolean };

// `fit` pages are the 1920x1080 frames (scaled to fit the viewport); the project pages are tall and fit the width.
const PAGES: PageDef[] = [
  { id: "home", mod: home, fit: true },
  { id: "about", mod: about, fit: true },
  { id: "contact", mod: contact, fit: true },
  { id: "brand", mod: brand, fit: false },
  { id: "poster", mod: poster, fit: false },
  { id: "book", mod: book, fit: false },
  { id: "logo", mod: logo, fit: false },
  { id: "info", mod: info, fit: false },
  { id: "photo", mod: photo, fit: false },
];

/** Navigation target for a header item, derived from its label. */
function targetFor(text: string): string | null {
  if (/Homepage|首页/.test(text)) return "home";
  if (/Contact|联系/.test(text)) return "contact";
  if (/About me|关于我/.test(text)) return "about";
  if (/Photography|摄影/.test(text)) return "photo";
  if (/Information|信息/.test(text)) return "info";
  if (/Brand|品牌/.test(text)) return "brand";
  if (/Poster|海报/.test(text)) return "poster";
  if (/Book|书籍/.test(text)) return "book";
  if (/Logo|标志/.test(text)) return "logo";
  if (/Project|项目/.test(text)) return "brand";
  return null;
}

const pageFromHash = () => {
  const id = window.location.hash.replace(/^#\/?/, "");
  return PAGES.some((p) => p.id === id) ? id : "home";
};

function useViewport() {
  const read = () => ({ w: document.documentElement.clientWidth, h: window.innerHeight });
  const [vp, setVp] = useState(read);
  useEffect(() => {
    const on = () => setVp(read());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return vp;
}

export default function App() {
  const [pageId, setPageId] = useState(pageFromHash);
  const [edit, setEdit] = useState(false);
  const [all, setAll] = useState<AllOverrides>(() => Object.fromEntries(PAGES.map((p) => [p.id, loadPage(p.id)])));
  const saved = useRef<Record<string, string>>({});
  const vp = useViewport();
  const headerRef = useRef<HTMLDivElement>(null);

  const page = PAGES.find((p) => p.id === pageId)!;
  const scale = page.fit ? Math.min(vp.w / CANVAS_W, vp.h / CANVAS_H) : vp.w / CANVAS_W;

  useEffect(() => {
    const on = () => setPageId(pageFromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    document.body.style.background = page.mod.meta.bg;
    document.title = "Feng Yixuan Portfolio";
  }, [pageId, page]);

  // Persist each page independently.
  useEffect(() => {
    for (const [id, data] of Object.entries(all)) {
      const json = JSON.stringify(data);
      if (saved.current[id] !== json) {
        saved.current[id] = json;
        savePage(id, data);
      }
    }
  }, [all]);

  const patchFor = useCallback(
    (pid: string) => (elId: string, change: Partial<Override>) =>
      setAll((prev) => {
        const cur = prev[pid]?.[elId] ?? EMPTY_OVERRIDE;
        const next: Override = { ...cur, ...change };
        if (next.w === undefined) delete next.w;
        if (next.h === undefined) delete next.h;
        const pageData = { ...prev[pid] };
        if (isDefault(next)) delete pageData[elId];
        else pageData[elId] = next;
        return { ...prev, [pid]: pageData };
      }),
    [],
  );
  const patch = useCallback((elId: string, change: Partial<Override>) => patchFor(pageId)(elId, change), [patchFor, pageId]);
  const resetPage = useCallback(() => setAll((prev) => ({ ...prev, [pageId]: {} })), [pageId]);

  const go = (id: string) => {
    if (id !== pageId) window.location.hash = `/${id}`;
  };

  // Make header items real, keyboard-reachable links (header is rendered from the Figma markup).
  useEffect(() => {
    const inner = headerRef.current;
    if (!inner) return;
    for (const child of Array.from(inner.children) as HTMLElement[]) {
      const t = targetFor(child.textContent || "");
      if (t && t !== pageId) {
        child.style.cursor = "pointer";
        child.setAttribute("role", "link");
        child.setAttribute("tabindex", "0");
        child.dataset.go = t;
      }
    }
  }, [pageId]);

  const onHeaderActivate = (e: React.SyntheticEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-go]");
    if (!el || !headerRef.current?.contains(el)) return;
    if (e.type === "keydown" && !["Enter", " "].includes((e as React.KeyboardEvent).key)) return;
    e.preventDefault();
    go(el.dataset.go!);
  };

  const Header = page.mod.Header;
  const headerLeft = (vp.w - CANVAS_W * scale) / 2;

  return (
    <div className={edit ? "edit-mode" : "preview-mode"} style={{ minHeight: "100vh" }}>
      {/* Fixed header: lives outside the scaled/scrollable canvas so position:fixed is relative to the viewport. */}
      <div
        className="fixed top-0 z-[900]"
        style={{ left: headerLeft, width: CANVAS_W * scale, height: 100 * scale }}
        onClick={onHeaderActivate}
        onKeyDown={onHeaderActivate}
      >
        <div
          ref={headerRef}
          style={{ position: "relative", width: CANVAS_W, height: 100, transform: `scale(${scale})`, transformOrigin: "0 0" }}
        >
          <Header />
        </div>
      </div>

      <button
        onClick={() => setEdit((v) => !v)}
        aria-pressed={edit}
        className={`fixed right-3 top-3 z-[1001] rounded-md border px-3.5 py-1.5 text-[13px] font-medium shadow-md focus-visible:outline-2 focus-visible:outline-sky-500 ${
          edit ? "border-sky-500 bg-sky-500 text-white" : "border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-100"
        }`}
        style={{ fontFamily: "system-ui, sans-serif" }}
      >
        {edit ? "Preview" : "Edit"}
      </button>

      <Editor
        key={pageId}
        pageId={pageId}
        Content={page.mod.Content}
        background={page.mod.meta.bg}
        edit={edit}
        scale={scale}
        overrides={all[pageId] ?? {}}
        patch={patch}
        resetPage={resetPage}
      />
    </div>
  );
}
