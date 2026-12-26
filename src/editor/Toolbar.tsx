import React from "react";
import { Box, Override } from "./model";

type Props = {
  id: string | null;
  label: string;
  box: Box | null;
  ov: Override;
  stack: string[];
  getLabel: (id: string) => string;
  onPick: (id: string) => void;
  onPos: (x?: number, y?: number) => void;
  onSize: (w?: number, h?: number) => void;
  onRot: (deg: number) => void;
  onLock: () => void;
  onResetElement: () => void;
  onResetPage: () => void;
};

function Num({ label, value, disabled, onCommit }: { label: string; value: number; disabled?: boolean; onCommit: (n: number) => void }) {
  const [text, setText] = React.useState<string | null>(null);
  const shown = text ?? String(Math.round(value * 10) / 10);
  const commit = () => {
    const n = parseFloat(text ?? "");
    if (text !== null && Number.isFinite(n)) onCommit(n);
    setText(null);
  };
  return (
    <label className="flex items-center gap-1.5 text-[12px] text-neutral-400">
      <span className="w-3.5">{label}</span>
      <input
        type="number"
        value={shown}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        className="h-7 w-[68px] rounded border border-neutral-700 bg-neutral-800 px-1.5 text-[12px] text-white tabular-nums outline-none focus:border-sky-500 disabled:opacity-40"
      />
    </label>
  );
}

const btn =
  "h-7 rounded border border-neutral-700 bg-neutral-800 px-2.5 text-[12px] text-white hover:bg-neutral-700 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-sky-500";

export default function Toolbar(p: Props) {
  const has = !!p.id && !!p.box;
  const b = p.box;
  return (
    <div
      className="fixed bottom-4 left-1/2 z-[1000] flex max-w-[calc(100vw-24px)] -translate-x-1/2 flex-col gap-2 rounded-lg border border-neutral-700 bg-neutral-900/95 px-3 py-2.5 font-sans text-white shadow-xl backdrop-blur"
      style={{ fontFamily: "system-ui, sans-serif" }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-3 text-[12px]">
        <span className="font-semibold text-sky-400">Edit Mode</span>
        <span className="truncate text-neutral-300" style={{ maxWidth: 360 }}>
          {has ? (
            <>
              <span className="text-neutral-500">Selected:</span> {p.label} <span className="text-neutral-500">· {p.id}</span>
            </>
          ) : (
            "Click an element to select it. Alt+click cycles overlapping elements."
          )}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Num label="X" value={b ? b.cx - b.w / 2 : 0} disabled={!has || p.ov.locked} onCommit={(n) => p.onPos(n, undefined)} />
        <Num label="Y" value={b ? b.cy - b.h / 2 : 0} disabled={!has || p.ov.locked} onCommit={(n) => p.onPos(undefined, n)} />
        <Num label="W" value={b ? b.w : 0} disabled={!has || p.ov.locked} onCommit={(n) => p.onSize(n, undefined)} />
        <Num label="H" value={b ? b.h : 0} disabled={!has || p.ov.locked} onCommit={(n) => p.onSize(undefined, n)} />
        <Num label="R" value={p.ov.rot} disabled={!has || p.ov.locked} onCommit={p.onRot} />
        <button className={btn} disabled={!has} onClick={p.onLock} aria-pressed={p.ov.locked}>
          {p.ov.locked ? "Unlock" : "Lock"}
        </button>
        <button className={btn} disabled={!has || p.ov.locked} onClick={p.onResetElement}>
          Reset element
        </button>
        <button className={btn + " border-red-500/60"} onClick={p.onResetPage}>
          Reset Layout
        </button>
      </div>
      {p.stack.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-400">
          <span>Layers under pointer:</span>
          {p.stack.slice(0, 8).map((id) => (
            <button
              key={id}
              onClick={() => p.onPick(id)}
              className={`rounded border px-1.5 py-0.5 ${id === p.id ? "border-sky-500 text-sky-300" : "border-neutral-700 text-neutral-300 hover:bg-neutral-800"}`}
            >
              {p.getLabel(id)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
