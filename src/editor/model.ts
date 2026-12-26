// Centralised editing model: per-page overrides on top of the original (Figma) layout.
// Original positions live in the page components and are never modified; an override only stores
// the delta (translation), an optional explicit size, a rotation and a lock flag.

export const CANVAS_W = 1920;
export const CANVAS_H = 1080;

export type Override = {
  dx: number;
  dy: number;
  w?: number;
  h?: number;
  rot: number;
  locked: boolean;
};
export type PageOverrides = Record<string, Override>;
export type AllOverrides = Record<string, PageOverrides>;

export const EMPTY_OVERRIDE: Override = { dx: 0, dy: 0, rot: 0, locked: false };

const key = (pageId: string) => `portfolio-layout:v1:${pageId}`;

export function loadPage(pageId: string): PageOverrides {
  try {
    const raw = localStorage.getItem(key(pageId));
    return raw ? (JSON.parse(raw) as PageOverrides) : {};
  } catch {
    return {};
  }
}

export function savePage(pageId: string, data: PageOverrides) {
  try {
    if (Object.keys(data).length === 0) localStorage.removeItem(key(pageId));
    else localStorage.setItem(key(pageId), JSON.stringify(data));
  } catch {
    /* storage unavailable: edits stay in memory only */
  }
}

export function isDefault(o: Override) {
  return !o.dx && !o.dy && !o.rot && !o.locked && o.w == null && o.h == null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** CSS generated from React state; scoped to the canvas so the fixed header is never affected. */
export function buildCss(ov: PageOverrides, edit: boolean) {
  let css = "";
  for (const [id, o] of Object.entries(ov)) {
    const sel = `.canvas [data-node-id="${id}"]`;
    let rule = "";
    if (o.dx || o.dy || o.rot) rule += `transform:translate(${r2(o.dx)}px,${r2(o.dy)}px) rotate(${r2(o.rot)}deg);`;
    if (o.w != null) rule += `width:${r2(o.w)}px!important;`;
    if (o.h != null) rule += `height:${r2(o.h)}px!important;`;
    if (rule) css += `${sel}{${rule}}`;
    if (edit && o.locked) css += `.edit-mode ${sel}{outline:1.5px dashed rgba(242,72,34,.85);outline-offset:1px;}`;
  }
  return css;
}

export type Box = { cx: number; cy: number; w: number; h: number };

export const rotate = (x: number, y: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
};

export const normAngle = (d: number) => {
  let a = ((d + 180) % 360 + 360) % 360 - 180;
  if (a === -180) a = 180;
  return a;
};

export { r2 };
