import * as z from "zod/v4";
import { UserFacingError, callText } from "@/lib/server/anthropic";
import { errorResponse, guardAi, ndjson } from "@/lib/server/guard";
import { askSystem } from "@/lib/prompts";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const Body = z.object({
  /** 현재 기사 하나의 인식 원문 + 학습 자료(클라이언트가 저장본에서 만든다) */
  context: z.string().min(1).max(120_000),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(20_000) }))
    .max(40),
  question: z.string().min(1).max(2000),
});

export async function POST(req: Request) {
  try {
    guardAi(req);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new UserFacingError("질문 형식이 올바르지 않습니다.", 400, "bad_request", false);
    const { context, history, question } = parsed.data;
    // </article> 로 문맥 블록을 빠져나오지 못하게 한다.
    const safeContext = context.replace(/<\/?article>/gi, "");
    return ndjson("ask", req, async (send, signal) => {
      await callText({
        system: askSystem(safeContext),
        messages: [...history, { role: "user", content: question }],
        maxTokens: 6000,
        signal,
        onText: (delta) => send({ type: "text", delta }),
      });
      send({ type: "done" });
    });
  } catch (err) {
    return errorResponse("ask", err);
  }
}
