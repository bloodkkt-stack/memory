"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EditSheet } from "@/components/EditSheet";
import { useLive } from "@/components/hooks";
import { deleteArticle, listArticles, updateArticle } from "@/lib/client/db";
import type { ArticleRecord } from "@/lib/schema";

export default function Library() {
  const articles = useLive(listArticles);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [favOnly, setFavOnly] = useState(false);
  const [editing, setEditing] = useState<ArticleRecord | null>(null);

  const categories = useMemo(() => [...new Set((articles ?? []).map((a) => a.category))].sort(), [articles]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (articles ?? []).filter((a) => {
      if (favOnly && !a.favorite) return false;
      if (category && a.category !== category) return false;
      if (!needle) return true;
      const an = a.analysis;
      return [a.title, a.memo, an.headline.original, an.headline.translation, an.summary, an.keyMessage, an.recognizedText, ...an.vocabulary.map((v) => v.word), ...an.phrases.map((p) => p.expression)]
        .join("\n").toLowerCase().includes(needle);
    });
  }, [articles, q, category, favOnly]);

  return (
    <div className="stack">
      <h1 className="page-title" style={{ marginBottom: 0 }}>보관함</h1>
      <input className="input" type="search" aria-label="기사 검색" placeholder="제목, 본문, 단어로 검색" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="row">
        <select className="input grow" aria-label="분류" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">모든 분류</option>
          {categories.map((c) => <option key={c}>{c}</option>)}
        </select>
        <button className="btn" aria-pressed={favOnly} onClick={() => setFavOnly((v) => !v)}>{favOnly ? "★ 즐겨찾기만" : "☆ 즐겨찾기만"}</button>
      </div>
      {articles && <p className="small muted">{shown.length}개{shown.length !== articles.length && ` / 전체 ${articles.length}개`}</p>}
      {articles?.length === 0 && <div className="card"><p className="muted">저장된 기사가 없습니다.</p><Link className="btn primary block" style={{ marginTop: 12 }} href="/">기사 찍으러 가기</Link></div>}
      {articles && articles.length > 0 && shown.length === 0 && <p className="muted">조건에 맞는 기사가 없습니다.</p>}
      <div className="list">
        {shown.map((a) => (
          <article key={a.id} className="card item">
            <button className={`icon-btn ${a.favorite ? "on" : ""}`} aria-pressed={a.favorite} aria-label="즐겨찾기" onClick={() => updateArticle(a.id, { favorite: !a.favorite })}>{a.favorite ? "★" : "☆"}</button>
            <div className="grow">
              <Link href={`/article?id=${a.id}`} style={{ color: "inherit" }}>
                <span className="item-title">{a.title}</span>
                <span className="item-en" lang="en">{a.analysis.headline.original}</span>
              </Link>
              <div className="row small muted" style={{ marginTop: 4 }}>
                <span>{a.createdAt.slice(0, 10)}</span><span className="chip">{a.category}</span>
                {a.analysis.source.completeness === "partial" && <span className="chip warn">일부 누락</span>}
                <span className="grow" />
                <button className="btn sm ghost" onClick={() => setEditing(a)}>수정</button>
                <button className="btn sm ghost danger" onClick={() => confirm(`「${a.title}」 기사와 단어, 사진을 삭제할까요?`) && deleteArticle(a.id)}>삭제</button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {editing && <EditSheet article={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
