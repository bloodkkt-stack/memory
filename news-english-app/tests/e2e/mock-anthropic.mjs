// 테스트 전용 가짜 Claude API 서버. 실제 AI 가 아니며, 고정된 fixture 를 SSE 로 흘려보낸다.
// 앱 서버를 ANTHROPIC_BASE_URL 로 여기에 연결해 화면 흐름·오류 처리·재시도를 검증한다.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const fixture = (n) => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), "utf8");
const DETECT = fixture("detect.json");
const ANALYSIS = fixture("analysis.json");

export function startMock(port) {
  const state = { mode: "ok", requests: [] };
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || !req.url.startsWith("/v1/messages")) {
      res.writeHead(404).end();
      return;
    }
    let raw = "";
    for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    const system = body.system.map((b) => b.text).join("");
    const kind = system.includes("<article>") ? "ask" : system.includes("찾아 주는 도우미") ? "detect" : "analyze";
    const content = body.messages.at(-1).content;
    state.requests.push({
      kind,
      // SDK 버전에 따라 키를 x-api-key 또는 Authorization: Bearer 로 보낸다.
      apiKey: req.headers["x-api-key"] ?? req.headers.authorization?.replace(/^Bearer /, ""),
      beta: req.headers["anthropic-beta"],
      model: body.model,
      stream: body.stream,
      effort: body.output_config?.effort,
      hasFormat: body.output_config?.format?.type === "json_schema",
      fallbacks: body.fallbacks,
      thinking: body.thinking,
      cached: body.system[0].cache_control?.type,
      images: Array.isArray(content) ? content.filter((b) => b.type === "image").length : 0,
      imageBytes: Array.isArray(content) ? content.filter((b) => b.type === "image").map((b) => Math.round(b.source.data.length * 0.75)) : [],
      texts: Array.isArray(content) ? content.filter((b) => b.type === "text").map((b) => b.text) : [content],
      messages: body.messages.length,
      system,
    });

    const mode = state.mode;
    if (mode === "bad_request") {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "mock bad request" } }));
      return;
    }
    if (mode === "auth") {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }));
      return;
    }
    let text = kind === "ask" ? `**${body.messages.at(-1).content}** — 이 기사에서는 "불만을 느끼다"라는 뜻입니다.\n\n- 예문: They chafe at regulations.\n- 번역: 그들은 규제에 불만을 느낀다.` : kind === "detect" ? DETECT : ANALYSIS;
    let stop = "end_turn";
    if (kind !== "ask" && (mode === "invalid" || mode === "invalid_once")) {
      text = JSON.stringify({ headline: "형식이 틀린 응답" });
      if (mode === "invalid_once") state.mode = "ok";
    }
    if (mode === "refusal") {
      text = "";
      stop = "refusal";
    }
    if (kind === "analyze" && mode === "not_found") {
      const empty = JSON.parse(ANALYSIS);
      Object.assign(empty, { sections: [], warnings: ["사진에서 지정된 기사를 찾을 수 없습니다."] });
      empty.headline.original = "";
      text = JSON.stringify(empty);
    }

    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);
    const usage = { input_tokens: 10, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
    send("message_start", { message: { id: "msg_mock", type: "message", role: "assistant", model: "mock-model", content: [], stop_reason: null, stop_sequence: null, usage } });
    if (text) {
      send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
      const chars = [...text];
      for (let i = 0; i < chars.length; i += 300) {
        send("content_block_delta", { index: 0, delta: { type: "text_delta", text: chars.slice(i, i + 300).join("") } });
        await new Promise((r) => setTimeout(r, mode === "slow" ? 400 : 15));
      }
      send("content_block_stop", { index: 0 });
    }
    send("message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 100 } });
    send("message_stop", {});
    res.end();
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ state, close: () => server.close() })));
}
