import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  CANVAS_H,
  CANVAS_W,
  EMPTY_OVERRIDE,
  Override,
  PageOverrides,
  buildCss,
  normAngle,
  r2,
  rotate,
} from "./model";
import Toolbar from "./Toolbar";

type Props = {
  pageId: string;
  Content: React.ComponentType;
  background: string;
  edit: boolean;
  scale: number;
  overrides: PageOverrides;
  patch: (elId: string, change: Partial<Override>) => void;
  resetPage: () => void;
};

type Handle = { hx: -1 | 0 | 1; hy: -1 | 0 | 1 };

type Op =
  | { kind: "move"; pid: number; id: string; p0: { x: number; y: number }; dx0: number; dy0: number }
  | {
      kind: "resize";
      pid: number;
      id: string;
      hx: number;
      hy: number;
      rot: number;
      w0: number;
      h0: number;
      c0: { x: number; y: number }; // layout centre without translate
      d0: { x: number; y: number };
      keepRatio: boolean;
    }
  | { kind: "rotate"; pid: number; id: string };

const HANDLES: Handle[] = [
  { hx: -1, hy: -1 },
  { hx: 0, hy: -1 },
  { hx: 1, hy: -1 },
  { hx: 1, hy: 0 },
  { hx: 1, hy: 1 },
  { hx: 0, hy: 1 },
  { hx: -1, hy: 1 },
  { hx: -1, hy: 0 },
];
const CURSORS: Record<string, string> = {
  "-1,-1": "nwse-resize",
  "0,-1": "ns-resize",
  "1,-1": "nesw-resize",
  "1,0": "ew-resize",
  "1,1": "nwse-resize",
  "0,1": "ns-resize",
  "-1,1": "nesw-resize",
  "-1,0": "ew-resize",
};

export default function Editor({ pageId, Content, background, edit, scale, overrides, patch, resetPage }: Props) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const styleRef = useRef<HTMLStyleElement>(null);
  const op = useRef<Op | null>(null);
  const [height, setHeight] = useState(CANVAS_H);
  const [sel, setSel] = useState<string | null>(null);
  const [stack, setStack] = useState<string[]>([]);
  const [box, setBox] = useState<Box | null>(null);

  const css = useMemo(() => buildCss(overrides, edit), [overrides, edit]);
  const ov = sel ? overrides[sel] ?? EMPTY_OVERRIDE : EMPTY_OVERRIDE;

  // Page height = natural (unedited) extent of the original layout, at least 1080.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const style = styleRef.current;
    if (!canvas || !style) return;
    style.disabled = true;
    const h = Math.max(CANVAS_H, Math.ceil(canvas.scrollHeight));
    style.disabled = false;
    setHeight(h);
  }, [pageId]);

  // Drop selection when leaving Edit Mode.
  useEffect(() => {
    if (!edit) {
      setSel(null);
      setStack([]);
      op.current = null;
    }
  }, [edit]);

  const getEl = useCallback(
    (id: string) => canvasRef.current?.querySelector<HTMLElement>(`[data-node-id="${id}"]`) ?? null,
    [],
  );

  /** Pointer (client px) -> design canvas coordinates (1920 x H), independent of the scale factor. */
  const toCanvas = (clientX: number, clientY: number) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const s = r.width / CANVAS_W;
    return { x: (clientX - r.left) / s, y: (clientY - r.top) / s };
  };

  const measure = useCallback(
    (id: string): Box | null => {
      const el = getEl(id);
      const canvas = canvasRef.current;
      if (!el || !canvas) return null;
      const r = el.getBoundingClientRect();
      const cr = canvas.getBoundingClientRect();
      const s = cr.width / CANVAS_W;
      const cs = getComputedStyle(el);
      return {
        cx: (r.left + r.width / 2 - cr.left) / s,
        cy: (r.top + r.height / 2 - cr.top) / s,
        w: parseFloat(cs.width) || r.width / s,
        h: parseFloat(cs.height) || r.height / s,
      };
    },
    [getEl],
  );

  // Keep the selection box in sync with the DOM after every render.
  useLayoutEffect(() => {
    if (!edit || !sel) {
      if (box) setBox(null);
      return;
    }
    const b = measure(sel);
    if (!b) {
      setBox(null);
      return;
    }
    if (!box || Math.abs(b.cx - box.cx) > 0.01 || Math.abs(b.cy - box.cy) > 0.01 || Math.abs(b.w - box.w) > 0.01 || Math.abs(b.h - box.h) > 0.01) {
      setBox(b);
    }
  });

  /** Elements under the pointer, topmost first: nearest editable ancestor of every hit node. */
  const hitTest = (x: number, y: number) => {
    const canvas = canvasRef.current!;
    const out: HTMLElement[] = [];
    for (const raw of document.elementsFromPoint(x, y)) {
      if (!canvas.contains(raw) || raw === canvas || (raw as HTMLElement).closest("[data-overlay]")) continue;
      let n: HTMLElement | null = raw as HTMLElement;
      while (n && n !== canvas) {
        if (n.hasAttribute("data-noedit")) {
          n = null;
          break;
        }
        if (n.dataset.nodeId && getComputedStyle(n).display !== "contents") break;
        n = n.parentElement;
      }
      if (n && n !== canvas && !out.includes(n)) out.push(n);
    }
    return out;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!edit || e.button !== 0) return;
    const target = e.target as HTMLElement;
    const handleEl = target.closest<HTMLElement>("[data-handle]");
    if (handleEl && sel && box) {
      e.preventDefault();
      canvasRef.current!.setPointerCapture(e.pointerId);
      const kind = handleEl.dataset.handle!;
      if (kind === "rotate") {
        op.current = { kind: "rotate", pid: e.pointerId, id: sel };
      } else {
        const [hx, hy] = kind.split(",").map(Number);
        const o = overrides[sel] ?? EMPTY_OVERRIDE;
        const isImage = !!getEl(sel)?.querySelector("img") && !getEl(sel)?.querySelector("p, span");
        const corner = hx !== 0 && hy !== 0;
        // Images keep their ratio by default (Shift = free); text is free by default (Shift = keep ratio).
        const keepRatio = corner && (isImage ? !e.shiftKey : e.shiftKey);
        op.current = {
          kind: "resize",
          pid: e.pointerId,
          id: sel,
          hx,
          hy,
          rot: o.rot,
          w0: box.w,
          h0: box.h,
          c0: { x: box.cx - o.dx, y: box.cy - o.dy },
          d0: { x: o.dx, y: o.dy },
          keepRatio,
        };
      }
      return;
    }

    const hits = hitTest(e.clientX, e.clientY);
    setStack(hits.map((h) => h.dataset.nodeId!));
    let pick: HTMLElement | undefined = hits[0];
    if (e.altKey && sel && hits.length > 1) {
      const i = hits.findIndex((h) => h.dataset.nodeId === sel);
      pick = hits[(i + 1) % hits.length]; // Alt+click cycles through overlapping elements
    }
    if (!pick) {
      setSel(null);
      return;
    }
    e.preventDefault();
    const id = pick.dataset.nodeId!;
    setSel(id);
    const o = overrides[id] ?? EMPTY_OVERRIDE;
    if (!o.locked) {
      canvasRef.current!.setPointerCapture(e.pointerId);
      op.current = { kind: "move", pid: e.pointerId, id, p0: toCanvas(e.clientX, e.clientY), dx0: o.dx, dy0: o.dy };
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const cur = op.current;
    if (!cur || cur.pid !== e.pointerId) return;
    const p = toCanvas(e.clientX, e.clientY);
    if (cur.kind === "move") {
      patch(cur.id, { dx: r2(cur.dx0 + p.x - cur.p0.x), dy: r2(cur.dy0 + p.y - cur.p0.y) });
    } else if (cur.kind === "rotate") {
      const b = measure(cur.id);
      if (!b) return;
      let deg = (Math.atan2(p.y - b.cy, p.x - b.cx) * 180) / Math.PI + 90;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      patch(cur.id, { rot: r2(normAngle(deg)) });
    } else {
      const { hx, hy, rot, w0, h0, c0, d0 } = cur;
      // Fixed (opposite) anchor in canvas space.
      const aLocal = rotate(-hx * (w0 / 2), -hy * (h0 / 2), rot);
      const pa = { x: c0.x + d0.x + aLocal.x, y: c0.y + d0.y + aLocal.y };
      const v = rotate(p.x - pa.x, p.y - pa.y, -rot);
      let w = hx !== 0 ? Math.max(4, hx * v.x) : w0;
      let h = hy !== 0 ? Math.max(4, hy * v.y) : h0;
      if (cur.keepRatio) {
        const k = Math.max(w / w0, h / h0);
        w = w0 * k;
        h = h0 * k;
      }
      const off = rotate((hx * w) / 2, (hy * h) / 2, rot);
      const center = { x: pa.x + off.x, y: pa.y + off.y };
      const c0n = { x: c0.x + (w - w0) / 2, y: c0.y + (h - h0) / 2 };
      patch(cur.id, { w: r2(w), h: r2(h), dx: r2(center.x - c0n.x), dy: r2(center.y - c0n.y) });
    }
  };

  const endOp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (op.current && op.current.pid === e.pointerId) {
      op.current = null;
      if (canvasRef.current?.hasPointerCapture(e.pointerId)) canvasRef.current.releasePointerCapture(e.pointerId);
    }
  };

  // Keyboard: arrows nudge (Shift = 10px), Escape deselects.
  useEffect(() => {
    if (!edit) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === "Escape") return setSel(null);
      if (!sel) return;
      const o = overrides[sel] ?? EMPTY_OVERRIDE;
      if (o.locked) return;
      const step = e.shiftKey ? 10 : 1;
      const m: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      if (m[e.key]) {
        e.preventDefault();
        patch(sel, { dx: o.dx + m[e.key][0], dy: o.dy + m[e.key][1] });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [edit, sel, overrides, patch]);

  // ---- Toolbar actions (numeric input) ----
  const setPos = (x?: number, y?: number) => {
    if (!sel || !box) return;
    const o = overrides[sel] ?? EMPTY_OVERRIDE;
    const curX = box.cx - box.w / 2;
    const curY = box.cy - box.h / 2;
    patch(sel, {
      dx: x != null ? r2(o.dx + x - curX) : o.dx,
      dy: y != null ? r2(o.dy + y - curY) : o.dy,
    });
  };
  const setSize = (w?: number, h?: number) => {
    if (!sel) return;
    patch(sel, { ...(w != null ? { w: Math.max(1, w) } : {}), ...(h != null ? { h: Math.max(1, h) } : {}) });
  };

  const selEl = sel ? getEl(sel) : null;
  const label = selEl
    ? selEl.dataset.name || `${selEl.tagName.toLowerCase()} ${(selEl.textContent || "").trim().slice(0, 18)}`.trim()
    : "";
  const lineW = 1.5 / scale;
  const hs = 10 / scale;
  const color = ov.locked ? "#f24822" : "#0d99ff";

  return (
    <>
      <div style={{ width: CANVAS_W * scale, height: height * scale, margin: "0 auto", position: "relative" }}>
        <div
          ref={canvasRef}
          className="canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endOp}
          onPointerCancel={endOp}
          onDragStart={(e) => edit && e.preventDefault()}
          onClickCapture={(e) => edit && e.preventDefault()}
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: CANVAS_W,
            height,
            transform: `scale(${scale})`,
            transformOrigin: "0 0",
            background,
          }}
        >
          <style ref={styleRef}>{css}</style>
          <Content />
          {edit && sel && box && (
            <div
              data-overlay
              style={{
                position: "absolute",
                left: box.cx - box.w / 2,
                top: box.cy - box.h / 2,
                width: box.w,
                height: box.h,
                transform: `rotate(${ov.rot}deg)`,
                outline: `${lineW}px solid ${color}`,
                zIndex: 2147483000,
              }}
            >
              {ov.locked ? (
                <div
                  style={{
                    position: "absolute",
                    left: 0,
                    top: -22 / scale,
                    background: color,
                    color: "#fff",
                    font: `600 ${11 / scale}px/1 system-ui, sans-serif`,
                    padding: `${3 / scale}px ${6 / scale}px`,
                    borderRadius: 3 / scale,
                    whiteSpace: "nowrap",
                  }}
                >
                  Locked
                </div>
              ) : (
                <>
                  <div
                    style={{
                      position: "absolute",
                      left: "50%",
                      top: -34 / scale,
                      width: lineW,
                      height: 34 / scale,
                      background: color,
                      transform: "translateX(-50%)",
                    }}
                  />
                  <div
                    data-handle="rotate"
                    title="Rotate"
                    style={{
                      position: "absolute",
                      left: "50%",
                      top: -34 / scale,
                      width: hs * 1.2,
                      height: hs * 1.2,
                      borderRadius: "50%",
                      background: "#fff",
                      border: `${lineW}px solid ${color}`,
                      transform: "translate(-50%,-50%)",
                      cursor: "grab",
                    }}
                  />
                  {HANDLES.map((h) => (
                    <div
                      key={`${h.hx},${h.hy}`}
                      data-handle={`${h.hx},${h.hy}`}
                      style={{
                        position: "absolute",
                        left: `${(h.hx + 1) * 50}%`,
                        top: `${(h.hy + 1) * 50}%`,
                        width: hs,
                        height: hs,
                        background: "#fff",
                        border: `${lineW}px solid ${color}`,
                        transform: "translate(-50%,-50%)",
                        cursor: CURSORS[`${h.hx},${h.hy}`],
                      }}
                    />
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      </div>
      {edit && (
        <Toolbar
          id={sel}
          label={label}
          box={box}
          ov={ov}
          stack={stack}
          getLabel={(id) => {
            const el = getEl(id);
            return el ? el.dataset.name || `${el.tagName.toLowerCase()} ${(el.textContent || "").trim().slice(0, 12)}`.trim() : id;
          }}
          onPick={setSel}
          onPos={setPos}
          onSize={setSize}
          onRot={(deg) => sel && patch(sel, { rot: normAngle(deg) })}
          onLock={() => sel && patch(sel, { locked: !ov.locked })}
          onResetElement={() => sel && patch(sel, { dx: 0, dy: 0, rot: 0, w: undefined, h: undefined })}
          onResetPage={() => {
            if (window.confirm("Reset the layout of this page to the original design?")) {
              resetPage();
              setSel(null);
            }
          }}
        />
      )}
    </>
  );
}
