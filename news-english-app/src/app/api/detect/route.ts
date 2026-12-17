import { callStructured } from "@/lib/server/anthropic";
import { errorResponse, guardAi, imageBlocks, ndjson, readImages } from "@/lib/server/guard";
import { DETECT_SYSTEM } from "@/lib/prompts";
import { DetectSchema } from "@/lib/schema";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    guardAi(req);
    const images = await readImages(await req.formData());
    return ndjson("detect", req, async (send, signal) => {
      const { data } = await callStructured({
        schema: DetectSchema,
        system: DETECT_SYSTEM,
        content: [
          ...imageBlocks(images),
          { type: "text", text: "위 사진에 실린 영어 신문 기사를 찾아 목록으로 만들어 주세요." },
        ],
        maxTokens: 8000,
        effort: "low", // 제목만 찾는 단순한 작업이라 가장 빠른 설정을 쓴다
        signal,
        onProgress: (chars) => send({ type: "progress", chars }),
      });
      send({ type: "result", data });
    });
  } catch (err) {
    return errorResponse("detect", err);
  }
}
