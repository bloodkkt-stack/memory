/**
 * Claude 고해상도 비전 한도에 맞춘 이미지 크기 계산.
 * 이미지 한 장은 ceil(w/28)*ceil(h/28) 개의 시각 토큰을 쓰고,
 * 긴 변 2576px / 4784 토큰을 넘으면 서버에서 축소된다.
 * 축소되면 신문의 작은 글자가 뭉개지므로, 미리 계산해서 필요하면 조각으로 나눠 보낸다.
 */
export const MAX_EDGE = 2576;
export const MAX_VISUAL_TOKENS = 4784;
const PATCH = 28;

export interface Size {
  width: number;
  height: number;
}

export function visualTokens(s: Size): number {
  return Math.ceil(s.width / PATCH) * Math.ceil(s.height / PATCH);
}

/** 한도 안에 들어가는 가장 큰 크기(비율 유지). 이미 들어가면 그대로. */
export function fitSize(s: Size): Size {
  let scale = Math.min(1, MAX_EDGE / Math.max(s.width, s.height));
  const fits = (k: number) =>
    visualTokens({ width: Math.max(1, Math.floor(s.width * k)), height: Math.max(1, Math.floor(s.height * k)) }) <=
    MAX_VISUAL_TOKENS;
  if (!fits(scale)) {
    const approx = Math.sqrt((MAX_VISUAL_TOKENS * PATCH * PATCH) / (s.width * s.height));
    scale = Math.min(scale, approx);
    while (!fits(scale)) scale *= 0.99;
  }
  return {
    width: Math.max(1, Math.floor(s.width * scale)),
    height: Math.max(1, Math.floor(s.height * scale)),
  };
}

export interface Tile {
  /** 원본 이미지 기준 좌표 */
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
}

const OVERLAP = 0.12;

/**
 * 원본이 한도보다 충분히 크면(축소 시 글자가 뭉개질 위험) 겹치는 조각으로 나눈다.
 * 반환값이 빈 배열이면 분할이 필요 없다는 뜻이다.
 */
export function planTiles(s: Size): Tile[] {
  const fitted = fitSize(s);
  const shrink = fitted.width / s.width;
  if (shrink >= 0.75) return [];
  // 많이 축소되는 사진(스마트폰 1200만 화소급 이상)은 2x2, 그보다 덜하면 긴 방향으로 2등분
  const portrait = s.height >= s.width;
  const [cols, rows] = shrink < 0.62 ? [2, 2] : portrait ? [1, 2] : [2, 1];
  const tw = Math.round((s.width / cols) * (cols > 1 ? 1 + OVERLAP : 1));
  const th = Math.round((s.height / rows) * (rows > 1 ? 1 + OVERLAP : 1));
  const colName = cols === 1 ? [""] : ["왼쪽", "오른쪽"];
  const rowName = rows === 1 ? [""] : ["위", "아래"];
  const tiles: Tile[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = cols === 1 ? 0 : c === 0 ? 0 : s.width - tw;
      const y = rows === 1 ? 0 : r === 0 ? 0 : s.height - th;
      tiles.push({
        x,
        y,
        width: Math.min(tw, s.width),
        height: Math.min(th, s.height),
        label: `${colName[c]} ${rowName[r]}`.trim(),
      });
    }
  }
  return tiles;
}
