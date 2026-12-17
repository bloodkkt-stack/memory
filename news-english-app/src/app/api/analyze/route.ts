import { UserFacingError, callStructured } from "@/lib/server/anthropic";
import { errorResponse, guardAi, imageBlocks, ndjson, readImages } from "@/lib/server/guard";
import { ANALYZE_SYSTEM } from "@/lib/prompts";
import { AnalysisSchema } from "@/lib/schema";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const clean = (v: FormDataEntryValue | null, max: number) =>
  typeof v === "string" ? v.slice(0, max).replace(/[<>]/g, " ").trim() : "";

export async function POST(req: Request) {
  try {
    guardAi(req);
    const form = await req.formData();
    const images = await readImages(form);
    const headline = clean(form.get("headline"), 400);
    const location = clean(form.get("location"), 200);
    if (!headline) throw new UserFacingError("분석할 기사를 선택해 주세요.", 400, "no_article", false);

    // 기사 제목은 사진에서 읽어 낸 글자(신뢰할 수 없는 데이터)이므로 지시문이 아닌 식별자로만 전달한다.
    const target =
      `분석할 기사는 대제목이 아래 <headline> 과 같은 기사 하나입니다. 다른 기사는 분석하지 마세요.\n` +
      `<headline>${headline}</headline>` +
      (location ? `\n<location>${location}</location>` : "");

    return ndjson("analyze", req, async (send, signal) => {
      const { data, model } = await callStructured({
        schema: AnalysisSchema,
        system: ANALYZE_SYSTEM,
        content: [...imageBlocks(images), { type: "text", text: target }],
        maxTokens: 48000,
        signal,
        onProgress: (chars) => send({ type: "progress", chars }),
      });
      if (!data.headline.original.trim() && data.sections.length === 0)
        throw new UserFacingError(
          data.warnings[0] ?? "사진에서 선택한 기사를 찾지 못했습니다. 사진을 다시 확인해 주세요.",
          422,
          "article_not_found",
          false,
        );
      send({ type: "result", data, model });
    });
  } catch (err) {
    return errorResponse("analyze", err);
  }
}
