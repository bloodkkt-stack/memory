import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { UserFacingError, config, logError, toUserError } from "./anthropic";

export const SESSION_COOKIE = "nea_session";

const password = () => process.env.APP_PASSWORD?.trim() ?? "";
export const authRequired = () => password().length > 0;
/** 공개 배포(REQUIRE_PASSWORD=1)인데 비밀번호가 없는 상태. 이때는 AI 호출을 모두 막는다. */
export const passwordMissing = () => (process.env.REQUIRE_PASSWORD ?? "").trim() === "1" && !authRequired();

export function sessionToken(): string {
  return createHmac("sha256", password()).update("news-english-app/session/v1").digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function checkPassword(input: string): boolean {
  return authRequired() && safeEqual(createHmac("sha256", "cmp").update(input).digest("hex"), createHmac("sha256", "cmp").update(password()).digest("hex"));
}

function cookie(req: Request, name: string): string {
  const raw = req.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return "";
}

export function isAuthed(req: Request): boolean {
  return !authRequired() || safeEqual(cookie(req, SESSION_COOKIE), sessionToken());
}

/* ── 요청 수 제한 (메모리, 서버 인스턴스 1개 기준) ─────────────── */
const hits = new Map<string, number[]>();
const WINDOW = 10 * 60 * 1000;

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
}

export function rateLimit(key: string, limit: number) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < WINDOW);
  if (list.length >= limit) {
    hits.set(key, list);
    throw new UserFacingError(
      "요청이 너무 많습니다. 몇 분 뒤 다시 시도해 주세요.",
      429,
      "app_rate_limit",
      true,
    );
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (v.every((t) => now - t >= WINDOW)) hits.delete(k);
}

/** 다른 사이트가 사용자의 브라우저를 통해 비용이 드는 요청을 보내지 못하게 한다. */
function checkOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let originHost = "";
  try {
    originHost = new URL(origin).host;
  } catch {
    /* 잘못된 Origin 은 아래에서 거부 */
  }
  if (originHost !== host) throw new UserFacingError("허용되지 않은 출처의 요청입니다.", 403, "origin", false);
}

/** AI 를 호출하는 모든 API 의 공통 관문: 출처 확인 → 로그인 → 키 확인 → 요청 수 제한 */
export function guardAi(req: Request) {
  checkOrigin(req);
  if (passwordMissing())
    throw new UserFacingError(
      "서버에 앱 비밀번호(APP_PASSWORD)가 설정되지 않아 AI 분석이 꺼져 있습니다. 배포 설정에서 APP_PASSWORD 를 추가해 주세요.",
      503,
      "no_password",
      false,
    );
  if (!isAuthed(req)) throw new UserFacingError("로그인이 필요합니다.", 401, "unauthorized", false);
  if (!config().hasKey)
    throw new UserFacingError(
      "서버에 Claude API 키가 설정되어 있지 않습니다. .env.local 에 ANTHROPIC_API_KEY 를 넣고 서버를 다시 시작해 주세요.",
      503,
      "no_api_key",
      false,
    );
  const limit = Number(process.env.RATE_LIMIT_PER_10MIN) || 30;
  rateLimit(`ai:${clientIp(req)}`, limit);
}

export function guardOrigin(req: Request) {
  checkOrigin(req);
}

/* ── 이미지 검사 ──────────────────────────────────────────────── */
export const MAX_IMAGES = 20;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // Claude API 의 이미지 1장 한도
export const MAX_TOTAL_BYTES = 30 * 1024 * 1024;

type MediaType = "image/jpeg" | "image/png" | "image/webp";

function sniff(b: Uint8Array): MediaType | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
    return "image/webp";
  return null;
}

export interface UploadedImage {
  label: string;
  mediaType: MediaType;
  base64: string;
}

/** multipart 폼의 image 필드들을 검사해 base64 로 바꾼다. 확장자가 아니라 실제 바이트로 형식을 확인한다. */
export async function readImages(form: FormData): Promise<UploadedImage[]> {
  const files = form.getAll("image").filter((f): f is File => f instanceof File);
  const labels = form.getAll("label").map(String);
  if (files.length === 0) throw new UserFacingError("사진이 없습니다.", 400, "no_image", false);
  if (files.length > MAX_IMAGES)
    throw new UserFacingError(`사진이 너무 많습니다(조각 포함 최대 ${MAX_IMAGES}장).`, 413, "too_many", false);
  let total = 0;
  const out: UploadedImage[] = [];
  for (const [i, file] of files.entries()) {
    if (file.size > MAX_IMAGE_BYTES)
      throw new UserFacingError("사진 한 장이 5MB 를 넘습니다. 기사 영역만 잘라서 다시 시도해 주세요.", 413, "too_large", false);
    total += file.size;
    if (total > MAX_TOTAL_BYTES)
      throw new UserFacingError("사진 전체 용량이 30MB 를 넘습니다. 사진 수를 줄여 주세요.", 413, "too_large", false);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mediaType = sniff(bytes);
    if (!mediaType)
      throw new UserFacingError("지원하지 않는 사진 형식입니다(JPEG·PNG·WebP 만 가능).", 415, "bad_type", false);
    out.push({
      label: (labels[i] ?? `사진 ${i + 1}`).slice(0, 60).replace(/[\r\n<>]/g, " "),
      mediaType,
      base64: Buffer.from(bytes).toString("base64"),
    });
  }
  return out;
}

export function imageBlocks(images: UploadedImage[]) {
  return images.flatMap((img) => [
    { type: "text" as const, text: `[${img.label}]` },
    { type: "image" as const, source: { type: "base64" as const, media_type: img.mediaType, data: img.base64 } },
  ]);
}

export function errorResponse(where: string, err: unknown): Response {
  const e = toUserError(err);
  if (e.code === "internal" || !(err instanceof UserFacingError)) logError(where, err);
  return Response.json({ error: e.message, code: e.code, retryable: e.retryable }, { status: e.status });
}

/**
 * 오래 걸리는 AI 호출을 NDJSON 스트림으로 내려보낸다.
 * 진행 상황을 화면에 보여 주고, 중간 프록시가 연결을 끊지 않게 한다.
 */
export function ndjson(
  where: string,
  req: Request,
  run: (send: (event: Record<string, unknown>) => void, signal: AbortSignal) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (event: Record<string, unknown>) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          open = false;
        }
      };
      try {
        await run(send, abort.signal);
      } catch (err) {
        const e = toUserError(err);
        if (e.code !== "aborted") logError(where, err);
        send({ type: "error", error: e.message, code: e.code, retryable: e.retryable });
      } finally {
        open = false;
        try {
          controller.close();
        } catch {
          /* 이미 닫힘 */
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
