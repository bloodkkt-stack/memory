"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { EditSheet } from "@/components/EditSheet";
import { FONT_STEPS, applyFont, download, readFont, useLive, useObjectUrl, useStatus, useToast } from "@/components/hooks";
import { QaPanel } from "@/components/QaPanel";
import { ResultView, SECTIONS } from "@/components/ResultView";
import { SearchContext } from "@/components/Text";
import { deleteArticle, deleteArticleImages, getArticle, getImage, updateArticle } from "@/lib/client/db";
import { analysisToMarkdown, safeFilename } from "@/lib/export";

function Photo({ id, n }: { id: string; n: number }) {
  const blob = useLive(() => getImage(id), [id]);
  const url = useObjectUrl(blob);
  return url ? <img src={url} alt={`원본 신문 사진 ${n}`} style={{ borderRadius: 10, display: "block" }} /> : null;
}

function Article() {
  const id = useSearchParams().get("id") ?? "";
  const router = useRouter();
  const st = useStatus();
  const article = useLive(async () => (await getArticle(id)) ?? null, [id]);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [matches, setMatches] = useState(0);
  const [editing, setEditing] = useState(false);
  const [toast, setToast] = useToast();
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const marks = body.current?.querySelectorAll("mark") ?? [];
    setMatches(marks.length);
    if (query.trim() && marks[0]) marks[0].scrollIntoView({ block: "center" });
  }, [query, article]);

  if (article === undefined) return <p className="muted">불러오는 중…</p>;
  if (article === null)
    return (
      <div className="card stack">
        <p>기사를 찾을 수 없습니다. 삭제되었거나 다른 기기에 저장된 기사일 수 있습니다.</p>
        <Link className="btn" href="/library">보관함으로</Link>
      </div>
    );

  const a = article.analysis;
  const markdown = () => analysisToMarkdown(a, article);
  const font = (dir: number) => {
    const i = FONT_STEPS.reduce((best, s, k) => (Math.abs(s - readFont()) < Math.abs(FONT_STEPS[best] - readFont()) ? k : best), 0);
    applyFont(FONT_STEPS[Math.min(FONT_STEPS.length - 1, Math.max(0, i + dir))]);
  };
  const canAsk = !!st.status?.apiKeyConfigured && !st.status.passwordMissing && (!st.status.authRequired || st.status.authed);

  return (
    <SearchContext.Provider value={searching ? query : ""}>
      <div className="toolbar no-print">
        <div className="row">
          <button className={`icon-btn ${article.favorite ? "on" : ""}`} aria-pressed={article.favorite} aria-label="즐겨찾기" onClick={() => updateArticle(article.id, { favorite: !article.favorite })}>{article.favorite ? "★" : "☆"}</button>
          <span className="grow" />
          <button className="btn sm" onClick={() => setSearching((s) => !s)} aria-pressed={searching}>검색</button>
          <button className="btn sm" onClick={async () => { try { await navigator.clipboard.writeText(markdown()); setToast("전체 결과를 복사했습니다"); } catch { setToast("복사하지 못했습니다. 내보내기를 이용해 주세요"); } }}>복사</button>
          <button className="btn sm" onClick={() => download(`${article.createdAt.slice(0, 10)} ${safeFilename(a.headline.original)}.md`, markdown(), "text/markdown;charset=utf-8")}>MD 내보내기</button>
          <button className="btn sm" aria-label="글자 작게" onClick={() => font(-1)}>가−</button>
          <button className="btn sm" aria-label="글자 크게" onClick={() => font(1)}>가+</button>
        </div>
        {searching && (
          <div className="row">
            <input className="input grow" type="search" autoFocus aria-label="기사 내 검색" placeholder="기사 내 검색 (영어·한국어)" value={query} onChange={(e) => setQuery(e.target.value)} />
            <span className="small muted" aria-live="polite">{query.trim() ? `${matches}건` : ""}</span>
          </div>
        )}
        <div className="row" style={{ flexWrap: "nowrap", overflowX: "auto", margin: "0 -16px", padding: "0 16px" }}>
          {SECTIONS.map(([sid, label]) => <a key={sid} className="chip" href={`#${sid}`}>{label}</a>)}
          <a className="chip accent" href="#qa">질문</a>
        </div>
      </div>

      <div className="stack">
        <div>
          <h1 className="page-title" style={{ marginBottom: 4 }}>{article.title}</h1>
          <p className="small muted">
            {article.createdAt.slice(0, 10)} 학습 · <span className="chip">{article.category}</span>{" "}
            <button className="btn sm ghost" onClick={() => setEditing(true)}>수정</button>
          </p>
          {article.memo && <p className="block notice info" style={{ whiteSpace: "pre-wrap" }}>{article.memo}</p>}
        </div>

        {article.imageIds.length > 0 ? (
          <details className="card no-print">
            <summary>원본 사진 {article.imageIds.length}장</summary>
            <div className="stack block">
              {article.imageIds.map((img, i) => <Photo key={img} id={img} n={i + 1} />)}
              <button className="btn sm danger" onClick={() => confirm("원본 사진만 삭제할까요? 학습 기록은 남습니다.") && deleteArticleImages(article.id)}>원본 사진만 삭제</button>
            </div>
          </details>
        ) : (
          <p className="small muted">원본 사진은 저장되어 있지 않습니다.</p>
        )}

        <div ref={body}><ResultView a={a} /></div>
        <QaPanel key={article.id} article={article} canAsk={canAsk} />

        <div className="row no-print">
          <button className="btn danger grow" onClick={async () => { if (confirm("이 기사와 단어, 원본 사진, 질문 기록을 모두 삭제할까요?")) { await deleteArticle(article.id); router.replace("/library"); } }}>기사 삭제</button>
        </div>
        {article.model && <p className="small muted center">분석 모델: {article.model}</p>}
      </div>
      {editing && <EditSheet article={article} onClose={() => setEditing(false)} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </SearchContext.Provider>
  );
}

export default function ArticlePage() {
  return (
    <Suspense fallback={<p className="muted">불러오는 중…</p>}>
      <Article />
    </Suspense>
  );
}
