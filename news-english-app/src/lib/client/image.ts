"use client";
import { fitSize, planTiles } from "@/lib/imageSize";

export const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif";
const MAX_INPUT_BYTES = 40 * 1024 * 1024;
/** 보관용 원본의 긴 변 상한. 이보다 큰 사진만 줄인다(분석용 조각은 이 원본에서 잘라 낸다). */
const KEEP_EDGE = 4600;

export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function decode(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  // EXIF 방향을 반영해 디코딩한다(세로로 찍은 사진이 눕지 않게).
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } catch {
      throw new Error("이 사진을 열 수 없습니다. JPEG·PNG·WebP(아이폰은 HEIC 포함) 사진을 사용해 주세요.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("사진 변환에 실패했습니다."))), "image/jpeg", quality),
  );
}

function draw(src: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, dw: number, dh: number) {
  const canvas = document.createElement("canvas");
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, dw, dh);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, sx, sy, sw, sh, 0, 0, dw, dh);
  return canvas;
}

/** 선택한 파일을 검사하고 방향을 바로잡은 JPEG 로 바꾼다. */
export async function normalizeFile(file: File): Promise<Blob> {
  if (file.size > MAX_INPUT_BYTES) throw new Error("사진 용량이 너무 큽니다(40MB 이하만 가능).");
  if (file.type && !file.type.startsWith("image/")) throw new Error("사진 파일만 올릴 수 있습니다.");
  const src = await decode(file);
  const w = src.width;
  const h = src.height;
  if (Math.min(w, h) < 200) throw new Error("사진이 너무 작아 글자를 읽을 수 없습니다.");
  const k = Math.min(1, KEEP_EDGE / Math.max(w, h));
  const out = await toBlob(draw(src, 0, 0, w, h, Math.round(w * k), Math.round(h * k)), 0.92);
  if ("close" in src) src.close();
  return out;
}

/** 시계 방향 90도 회전 */
export async function rotate90(blob: Blob): Promise<Blob> {
  const src = await decode(blob);
  const canvas = document.createElement("canvas");
  canvas.width = src.height;
  canvas.height = src.width;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(canvas.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(src, 0, 0);
  return toBlob(canvas, 0.92);
}

export async function cropImage(blob: Blob, c: Crop): Promise<Blob> {
  const src = await decode(blob);
  return toBlob(draw(src, c.x, c.y, c.width, c.height, Math.round(c.width), Math.round(c.height)), 0.92);
}

export interface Prepared {
  label: string;
  blob: Blob;
}

async function encodeUnder(canvasOf: (scale: number) => HTMLCanvasElement, limit: number): Promise<Blob> {
  // 글자가 뭉개지지 않도록 화질을 먼저 높게 잡고, 5MB 한도를 넘을 때만 단계적으로 낮춘다.
  for (const [scale, q] of [[1, 0.9], [1, 0.82], [1, 0.72], [0.85, 0.72]] as const) {
    const b = await toBlob(canvasOf(scale), q);
    if (b.size <= limit) return b;
  }
  throw new Error("사진을 5MB 이하로 줄이지 못했습니다. 기사 영역만 잘라서 다시 시도해 주세요.");
}

/**
 * 분석에 보낼 이미지 준비.
 * Claude 가 받는 해상도(긴 변 2576px, 약 375만 화소) 한도에 맞춰 직접 줄이고,
 * 그렇게 줄였을 때 작은 글자가 뭉개질 만큼 원본이 크면 겹치는 확대 조각을 함께 만든다.
 */
export async function prepareForAnalysis(blob: Blob, index: number, withTiles: boolean): Promise<Prepared[]> {
  const LIMIT = 4.5 * 1024 * 1024;
  const src = await decode(blob);
  const size = { width: src.width, height: src.height };
  const name = `사진 ${index + 1}`;
  const fitted = fitSize(size);
  const tiles = withTiles ? planTiles(size) : [];
  const out: Prepared[] = [
    {
      label: tiles.length ? `${name} (전체)` : name,
      blob: await encodeUnder(
        (s) => draw(src, 0, 0, size.width, size.height, Math.round(fitted.width * s), Math.round(fitted.height * s)),
        LIMIT,
      ),
    },
  ];
  for (const t of tiles) {
    const f = fitSize(t);
    out.push({
      label: `${name} 확대 조각: ${t.label}`,
      blob: await encodeUnder(
        (s) => draw(src, t.x, t.y, t.width, t.height, Math.round(f.width * s), Math.round(f.height * s)),
        LIMIT,
      ),
    });
  }
  if ("close" in src) src.close();
  return out;
}

export async function imageSize(blob: Blob) {
  const src = await decode(blob);
  const s = { width: src.width, height: src.height };
  if ("close" in src) src.close();
  return s;
}
