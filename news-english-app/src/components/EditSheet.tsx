"use client";
import { useState } from "react";
import { updateArticle } from "@/lib/client/db";
import { CATEGORIES, type ArticleRecord } from "@/lib/schema";

export function EditSheet({ article, onClose }: { article: ArticleRecord; onClose: () => void }) {
  const [title, setTitle] = useState(article.title);
  const [category, setCategory] = useState(article.category);
  const [memo, setMemo] = useState(article.memo);
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label="기사 정보 수정" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="card stack"
        onSubmit={async (e) => {
          e.preventDefault();
          await updateArticle(article.id, { title: title.trim() || article.title, category, memo });
          onClose();
        }}
      >
        <h2 style={{ fontSize: "1.1em" }}>기사 정보 수정</h2>
        <label className="stack" style={{ gap: 4 }}><span className="small muted">제목</span><input className="input" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /></label>
        <label className="stack" style={{ gap: 4 }}><span className="small muted">분류</span>
          <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
        </label>
        <label className="stack" style={{ gap: 4 }}><span className="small muted">메모</span><textarea className="input" rows={4} value={memo} maxLength={5000} onChange={(e) => setMemo(e.target.value)} /></label>
        <div className="row"><button type="button" className="btn grow" onClick={onClose}>취소</button><button className="btn primary grow">저장</button></div>
      </form>
    </div>
  );
}
