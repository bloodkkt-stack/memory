import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type * as z from "zod/v4";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
type Effort = (typeof EFFORTS)[number];

export function config() {
  const effort = (process.env.ANTHROPIC_EFFORT ?? "").trim() as Effort;
  return {
    hasKey: Boolean(process.env.ANTHROPIC_API_KEY?.trim() || process.env.ANTHROPIC_AUTH_TOKEN?.trim()),
    model: process.env.ANTHROPIC_MODEL?.trim() || "claude-opus-5-5",
    effort: EFFORTS.includes(effort) ? effort : ("high" as Effort),
    fallback: (process.env.ANTHROPIC_REFUSAL_FALLBACK ?? "on").trim().toLowerCase() !== "off",
  };
}

let cached: Anthropic | null = null;
export function client(): Anthropic {
  // 키는 서버 환경변수에서만 읽는다(ANTHROPIC_API_KEY). 재시도(429·5xx·연결 오류)는 SDK 가 처리한다.
  cached ??= new Anthropic({ timeout: 6 * 60 * 1000, maxRetries: 2 });
  return cached;
}

/** 사용자에게 보여 줄 수 있는 오류. message 는 한국어, 민감 정보 없음. */
export class UserFacingError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
    public retryable: boolean,
  ) {
    super(message);
  }
}

export function toUserError(err: unknown): UserFacingError {
  if (err instanceof UserFacingError) return err;
  if (err instanceof Anthropic.AuthenticationError)
    return new UserFacingError(
      "Claude API 키가 올바르지 않습니다. 서버의 ANTHROPIC_API_KEY 설정을 확인해 주세요.",
      502,
      "auth",
      false,
    );
  if (err instanceof Anthropic.PermissionDeniedError)
    return new UserFacingError(
      "이 API 키로는 설정된 모델을 사용할 수 없습니다. ANTHROPIC_MODEL 과 키 권한을 확인해 주세요.",
      502,
      "permission",
      false,
    );
  if (err instanceof Anthropic.NotFoundError)
    return new UserFacingError(
      "설정된 모델을 찾을 수 없습니다. ANTHROPIC_MODEL 값을 확인해 주세요.",
      502,
      "model_not_found",
      false,
    );
  if (err instanceof Anthropic.RateLimitError)
    return new UserFacingError(
      "Claude API 사용량 한도에 걸렸습니다. 잠시 뒤 다시 시도해 주세요.",
      429,
      "rate_limit",
      true,
    );
  if (err instanceof Anthropic.BadRequestError)
    return new UserFacingError(
      "Claude API 가 요청을 받아들이지 않았습니다. 사진 크기·형식 또는 모델 설정을 확인해 주세요.",
      502,
      "bad_request",
      false,
    );
  if (err instanceof Anthropic.APIConnectionTimeoutError)
    return new UserFacingError("AI 응답 시간이 초과되었습니다. 다시 시도해 주세요.", 504, "timeout", true);
  if (err instanceof Anthropic.APIUserAbortError)
    return new UserFacingError("요청이 취소되었습니다.", 499, "aborted", true);
  if (err instanceof Anthropic.APIConnectionError)
    return new UserFacingError("Claude API 에 연결하지 못했습니다. 네트워크를 확인해 주세요.", 502, "connection", true);
  if (err instanceof Anthropic.APIError)
    return new UserFacingError(
      "Claude API 에서 오류가 발생했습니다. 잠시 뒤 다시 시도해 주세요.",
      502,
      "api_error",
      (err.status ?? 500) >= 500,
    );
  return new UserFacingError("서버에서 알 수 없는 오류가 발생했습니다.", 500, "internal", true);
}

/** 로그에는 오류 종류만 남긴다. 키·기사 원문·사진은 로그에 쓰지 않는다. */
export function logError(where: string, err: unknown) {
  const status = err instanceof Anthropic.APIError ? err.status : undefined;
  const name = err instanceof Error ? err.name : typeof err;
  const detail = err instanceof Anthropic.BadRequestError ? ` ${err.message.slice(0, 300)}` : "";
  console.error(`[${where}] ${name}${status ? ` (${status})` : ""}${detail}`);
}

function fallbackParams(): Pick<Anthropic.Beta.MessageCreateParams, "betas" | "fallbacks"> {
  // 모델이 안전 정책으로 거절하면 같은 요청을 다른 Claude 모델에서 이어서 처리한다(서버 측 fallback).
  return config().fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {};
}

function textOf(message: Anthropic.Beta.BetaMessage): string {
  return message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}

function checkStop(message: Anthropic.Beta.BetaMessage) {
  if (message.stop_reason === "refusal")
    throw new UserFacingError(
      "AI 가 안전 정책상 이 요청을 처리하지 않았습니다. 다른 기사로 시도해 주세요.",
      422,
      "refusal",
      false,
    );
  if (message.stop_reason === "max_tokens")
    throw new UserFacingError(
      "기사가 길어 AI 응답이 중간에 끊겼습니다. 기사 영역을 잘라서 나눠 분석해 주세요.",
      502,
      "max_tokens",
      true,
    );
}

export interface StructuredCall<S extends z.ZodType> {
  schema: S;
  system: string;
  content: Anthropic.Beta.BetaContentBlockParam[];
  maxTokens: number;
  effort?: Effort;
  signal: AbortSignal;
  onProgress?: (chars: number) => void;
}

/**
 * 구조화 출력(JSON) 요청. 응답이 길 수 있어 스트리밍으로 받고, 받은 JSON 을 스키마로 다시 검증한다.
 * 검증에 실패하면 한 번만 다시 요청한다(제한적 재시도).
 */
export async function callStructured<S extends z.ZodType>(
  opts: StructuredCall<S>,
): Promise<{ data: z.infer<S>; model: string }> {
  const { model, effort } = config();
  // SDK 의 자동 파싱은 형식이 틀리면 바로 예외를 던진다. 여기서는 JSON Schema 만 넘기고
  // 검증과 재시도를 직접 처리한다.
  const format = { type: "json_schema" as const, schema: betaZodOutputFormat(opts.schema).schema };
  let lastIssue = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const stream = client().beta.messages.stream(
      {
        model,
        max_tokens: opts.maxTokens,
        thinking: { type: "adaptive" },
        output_config: { effort: opts.effort ?? effort, format },
        system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: opts.content }],
        ...fallbackParams(),
      },
      { signal: opts.signal },
    );
    let chars = 0;
    stream.on("text", (delta) => {
      chars += delta.length;
      opts.onProgress?.(chars);
    });
    const message = await stream.finalMessage();
    checkStop(message);
    let json: unknown;
    try {
      json = JSON.parse(textOf(message));
    } catch {
      lastIssue = "invalid JSON";
      continue;
    }
    const parsed = opts.schema.safeParse(json);
    if (parsed.success) return { data: parsed.data, model: message.model };
    lastIssue = parsed.error.issues
      .slice(0, 3)
      .map((i) => i.path.join("."))
      .join(", ");
  }
  console.error(`[callStructured] schema validation failed twice: ${lastIssue}`);
  throw new UserFacingError(
    "AI 응답이 정해진 형식과 맞지 않았습니다. 다시 시도해 주세요.",
    502,
    "invalid_output",
    true,
  );
}

export async function callText(opts: {
  system: string;
  messages: Anthropic.Beta.BetaMessageParam[];
  maxTokens: number;
  signal: AbortSignal;
  onText: (delta: string) => void;
}): Promise<void> {
  const { model } = config();
  const stream = client().beta.messages.stream(
    {
      model,
      max_tokens: opts.maxTokens,
      thinking: { type: "adaptive" },
      output_config: { effort: "low" },
      // 기사 문맥은 대화 내내 같으므로 캐시해서 후속 질문 비용을 줄인다.
      system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
      messages: opts.messages,
      ...fallbackParams(),
    },
    { signal: opts.signal },
  );
  stream.on("text", opts.onText);
  const message = await stream.finalMessage();
  checkStop(message);
}
