"use client";
import { useEffect, useRef, useState } from "react";
import { ApiError, askQuestion } from "@/lib/client/api";
import { updateArticle } from "@/lib/client/db";
import { askContext } from "@/lib/export";
import type { ArticleRecord, QaMessage } from "@/lib/schema";
import { MiniMarkdown } from "./Text";

/** 현재 기사에 대한 추가 질문. 문맥은 이 기사의 저장본만 보내므로 다른 기사와 섞이지 않는다. */
export function QaPanel({ article, canAsk }: { article: ArticleRecord; canAsk: boolean }) {
  const [qa, setQa] = useState<QaMessage[]>(article.qa);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const send = async (question: string) => {
    const q = question.trim();
    if (!q || streaming !== null) return;
    setError("");
    setPending(q);
    setInput("");
    setStreaming("");
    abort.current = new AbortController();
    let answer = "";
    try {
      await askQuestion(
        { context: askContext(article.analysis), history: qa.slice(-20).map(({ role, content }) => ({ role, content })), question: q },
        abort.current.signal,
        (delta) => setStreaming((answer += delta)),
      );
      if (!answer.trim()) throw new ApiError("AI 가 빈 답변을 보냈습니다. 다시 시도해 주세요.", "empty", true);
      const at = new Date().toISOString();
      const next: QaMessage[] = [...qa, { role: "user", content: q, at }, { role: "assistant", content: answer, at }];
      setQa(next);
      setPending("");
      setStreaming(null);
      await updateArticle(article.id, { qa: next });
    } catch (e) {
      // 실패한 답변은 저장하지 않는다. 질문은 입력창에 되돌려 다시 보낼 수 있게 한다.
      setInput(q);
      setPending("");
      if (!(e instanceof ApiError && e.code === "aborted")) setError(e instanceof Error ? e.message : "질문에 실패했습니다.");
    } finally {
      setStreaming(null);
    }
  };

  const clear = async () => {
    if (!confirm("이 기사의 질문 기록을 모두 지울까요?")) return;
    setQa([]);
    await updateArticle(article.id, { qa: [] });
  };

  return (
    <section className="card stack" id="qa" aria-label="추가 질문">
      <div className="row">
        <h2 className="grow" style={{ fontSize: "1.08em" }}>추가 질문</h2>
        {qa.length > 0 && <button className="btn sm ghost" onClick={clear}>기록 지우기</button>}
      </div>
      <p className="small muted">단어 하나만 입력해도 이 기사 문맥에 맞춰 설명합니다. 질문할 때마다 API 요금이 발생합니다.</p>
      <div className="qa" aria-live="polite">
        {qa.map((m, i) => (
          <div key={i} className={`bubble ${m.role}`}>{m.role === "user" ? m.content : <MiniMarkdown text={m.content} />}</div>
        ))}
        {pending && <div className="bubble user">{pending}</div>}
        {streaming !== null && (
          <div className="bubble assistant" data-testid="streaming">{streaming ? <MiniMarkdown text={streaming} /> : <span className="muted">답변을 생각하는 중…</span>}</div>
        )}
      </div>
      {error && <p className="notice error" role="alert">{error}</p>}
      <form className="ask" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
        <textarea
          className="input grow"
          rows={1}
          maxLength={2000}
          aria-label="질문 입력"
          placeholder={canAsk ? "예: chafe at / 이 문장의 구조는?" : "API 설정 또는 로그인이 필요합니다"}
          value={input}
          disabled={!canAsk}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(input); } }}
        />
        {streaming !== null ? (
          <button type="button" className="btn" onClick={() => abort.current?.abort()}>중지</button>
        ) : (
          <button className="btn primary" disabled={!canAsk || !input.trim()}>질문</button>
        )}
      </form>
    </section>
  );
}
