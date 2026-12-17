"use client";
import { AnalysisSchema, DetectSchema, type Analysis, type Detection } from "@/lib/schema";
import type { Prepared } from "./image";

export class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
    public retryable: boolean,
  ) {
    super(message);
  }
}

export interface Status {
  apiKeyConfigured: boolean;
  model: string;
  authRequired: boolean;
  authed: boolean;
  passwordMissing?: boolean;
}

export async function fetchStatus(): Promise<Status> {
  const res = await fetch("/api/status", { cache: "no-store" });
  if (!res.ok) throw new ApiError("서버 상태를 확인하지 못했습니다.", "status", true);
  return res.json();
}

export async function login(password: string): Promise<void> {
  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) throw new ApiError((await res.json().catch(() => ({}))).error ?? "로그인에 실패했습니다.", "login", false);
}
export const logout = () => fetch("/api/login", { method: "DELETE" });

/** NDJSON 스트림을 한 줄씩 읽는다. */
async function stream(res: Response, onEvent: (e: Record<string, unknown>) => void) {
  if (!res.ok || !res.body) {
    const j = (await res.json().catch(() => ({}))) as { error?: string; code?: string; retryable?: boolean };
    throw new ApiError(j.error ?? `요청에 실패했습니다 (${res.status}).`, j.code ?? "http", j.retryable ?? res.status >= 500);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const handle = (line: string) => {
    if (!line.trim()) return;
    const e = JSON.parse(line) as Record<string, unknown>;
    if (e.type === "error") throw new ApiError(String(e.error), String(e.code ?? "error"), Boolean(e.retryable));
    onEvent(e);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      handle(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
    }
  }
  handle(buf);
}

function wrap(err: unknown): never {
  if (err instanceof ApiError) throw err;
  if (err instanceof DOMException && err.name === "AbortError") throw new ApiError("취소되었습니다.", "aborted", true);
  throw new ApiError("서버에 연결하지 못했습니다. 네트워크를 확인하고 다시 시도해 주세요.", "network", true);
}

function form(images: Prepared[], extra: Record<string, string> = {}) {
  const fd = new FormData();
  for (const img of images) {
    fd.append("image", img.blob, "photo.jpg");
    fd.append("label", img.label);
  }
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return fd;
}

export async function detectArticles(images: Prepared[], signal: AbortSignal, onProgress: (chars: number) => void): Promise<Detection> {
  let result: Detection | null = null;
  try {
    await stream(await fetch("/api/detect", { method: "POST", body: form(images), signal }), (e) => {
      if (e.type === "progress") onProgress(Number(e.chars));
      if (e.type === "result") result = DetectSchema.parse(e.data);
    });
  } catch (err) {
    wrap(err);
  }
  if (!result) throw new ApiError("AI 응답이 중간에 끊겼습니다. 다시 시도해 주세요.", "incomplete", true);
  return result;
}

export async function analyzeArticle(
  images: Prepared[],
  target: { headline: string; location: string; fast: boolean },
  signal: AbortSignal,
  onProgress: (chars: number) => void,
): Promise<{ analysis: Analysis; model: string }> {
  let result: { analysis: Analysis; model: string } | null = null;
  try {
    await stream(await fetch("/api/analyze", { method: "POST", body: form(images, { headline: target.headline, location: target.location, fast: target.fast ? "1" : "0" }), signal }), (e) => {
      if (e.type === "progress") onProgress(Number(e.chars));
      if (e.type === "result") result = { analysis: AnalysisSchema.parse(e.data), model: String(e.model ?? "") };
    });
  } catch (err) {
    wrap(err);
  }
  if (!result) throw new ApiError("AI 응답이 중간에 끊겼습니다. 다시 시도해 주세요.", "incomplete", true);
  return result;
}

export async function askQuestion(
  body: { context: string; history: { role: "user" | "assistant"; content: string }[]; question: string },
  signal: AbortSignal,
  onText: (delta: string) => void,
): Promise<void> {
  let done = false;
  try {
    await stream(
      await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal }),
      (e) => {
        if (e.type === "text") onText(String(e.delta));
        if (e.type === "done") done = true;
      },
    );
  } catch (err) {
    wrap(err);
  }
  if (!done) throw new ApiError("AI 응답이 중간에 끊겼습니다. 다시 시도해 주세요.", "incomplete", true);
}
