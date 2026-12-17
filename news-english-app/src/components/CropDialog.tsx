"use client";
import { useRef, useState } from "react";
import { useObjectUrl } from "./hooks";
import type { Crop } from "@/lib/client/image";

type Box = { x: number; y: number; w: number; h: number }; // 0~1 비율
type Mode = "move" | "nw" | "ne" | "sw" | "se";
const MIN = 0.08;

export function CropDialog({ blob, onCancel, onApply }: { blob: Blob; onCancel: () => void; onApply: (c: Crop) => void }) {
  const url = useObjectUrl(blob);
  const wrap = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [box, setBox] = useState<Box>({ x: 0.06, y: 0.06, w: 0.88, h: 0.88 });
  const drag = useRef<{ mode: Mode; px: number; py: number; start: Box } | null>(null);

  const down = (mode: Mode) => (e: React.PointerEvent) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { mode, px: e.clientX, py: e.clientY, start: box };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const r = wrap.current?.getBoundingClientRect();
    if (!d || !r) return;
    const dx = (e.clientX - d.px) / r.width;
    const dy = (e.clientY - d.py) / r.height;
    const s = d.start;
    let { x, y, w, h } = s;
    if (d.mode === "move") {
      x = Math.min(Math.max(0, s.x + dx), 1 - s.w);
      y = Math.min(Math.max(0, s.y + dy), 1 - s.h);
    } else {
      const right = s.x + s.w;
      const bottom = s.y + s.h;
      if (d.mode.includes("w")) {
        x = Math.min(Math.max(0, s.x + dx), right - MIN);
        w = right - x;
      } else w = Math.min(Math.max(MIN, s.w + dx), 1 - s.x);
      if (d.mode.includes("n")) {
        y = Math.min(Math.max(0, s.y + dy), bottom - MIN);
        h = bottom - y;
      } else h = Math.min(Math.max(MIN, s.h + dy), 1 - s.y);
    }
    setBox({ x, y, w, h });
  };
  const up = () => (drag.current = null);

  const apply = () => {
    const el = img.current;
    if (!el) return;
    onApply({
      x: Math.round(box.x * el.naturalWidth),
      y: Math.round(box.y * el.naturalHeight),
      width: Math.round(box.w * el.naturalWidth),
      height: Math.round(box.h * el.naturalHeight),
    });
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="사진 자르기">
      <div className="stage">
        <div className="crop-wrap" ref={wrap}>
          {url && <img ref={img} src={url} alt="자를 사진" />}
          <div
            className="crop-box"
            style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
            onPointerDown={down("move")}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
          >
            {(["nw", "ne", "sw", "se"] as const).map((m) => (
              <div key={m} className={`crop-h ${m}`} onPointerDown={down(m)} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
            ))}
          </div>
        </div>
      </div>
      <p className="center small" style={{ color: "#ddd" }}>기사 영역에 맞게 모서리를 끌어 주세요</p>
      <div className="actions">
        <button className="btn" onClick={onCancel}>취소</button>
        <button className="btn primary" onClick={apply}>자르기 적용</button>
      </div>
    </div>
  );
}
