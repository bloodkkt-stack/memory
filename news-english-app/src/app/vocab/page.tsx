"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { download, useLive } from "@/components/hooks";
import { deleteWord, listArticles, listWords, updateWord } from "@/lib/client/db";
import { wordsToCsv } from "@/lib/export";

export default function Vocab() {
  const words = useLive(listWords);
  const articles = useLive(listArticles);
  const [q, setQ] = useState("");
  const [articleId, setArticleId] = useState("");
  const [filter, setFilter] = useState<"all" | "fav" | "todo" | "done">("all");
  const [hide, setHide] = useState(false);
  const [shown, setShown] = useState<Set<string>>(new Set());

  const titles = useMemo(() => new Map((articles ?? []).map((a) => [a.id, a.title])), [articles]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (words ?? [])
      .filter((w) => !articleId || w.articleId === articleId)
      .filter((w) => (filter === "fav" ? w.favorite : filter === "todo" ? !w.learned : filter === "done" ? w.learned : true))
      .filter((w) => !needle || `${w.word}\n${w.meaning}\n${w.context}`.toLowerCase().includes(needle))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.word.localeCompare(b.word));
  }, [words, q, articleId, filter]);
  const learned = (words ?? []).filter((w) => w.learned).length;

  return (
    <div className="stack">
      <div className="row">
        <h1 className="page-title grow" style={{ margin: 0 }}>단어장</h1>
        <button className="btn sm" disabled={!list.length} onClick={() => download(`단어장 ${new Date().toISOString().slice(0, 10)}.csv`, wordsToCsv(list, (id) => titles.get(id) ?? ""), "text/csv;charset=utf-8")}>CSV 내보내기</button>
      </div>
      {words && <p className="small muted">전체 {words.length}개 · 학습 완료 {learned}개{list.length !== words.length && ` · 표시 ${list.length}개`}</p>}
      <input className="input" type="search" aria-label="단어 검색" placeholder="단어, 뜻으로 검색" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="row">
        <select className="input grow" aria-label="기사 선택" value={articleId} onChange={(e) => setArticleId(e.target.value)}>
          <option value="">전체 기사</option>
          {articles?.map((a) => <option key={a.id} value={a.id}>{a.createdAt.slice(5, 10)} {a.title}</option>)}
        </select>
        <select className="input" style={{ width: "auto" }} aria-label="보기" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">전체</option><option value="fav">즐겨찾기</option><option value="todo">미학습</option><option value="done">학습 완료</option>
        </select>
      </div>
      <label className="row">
        <input type="checkbox" checked={hide} onChange={(e) => { setHide(e.target.checked); setShown(new Set()); }} />
        <span>뜻 가리고 복습하기 <span className="small muted">(가려진 뜻을 누르면 보입니다)</span></span>
      </label>

      {words?.length === 0 && <div className="card"><p className="muted">저장된 단어가 없습니다. 기사를 분석하면 단어와 구동사가 자동으로 저장됩니다.</p><Link className="btn primary block" style={{ marginTop: 12 }} href="/">기사 찍으러 가기</Link></div>}
      {words && words.length > 0 && list.length === 0 && <p className="muted">조건에 맞는 단어가 없습니다.</p>}
      {list.length > 0 && (
        <div className="card" style={{ paddingTop: 4, paddingBottom: 4 }}>
          {list.map((w) => {
            const veiled = hide && !shown.has(w.id);
            return (
              <div key={w.id} className={`word ${w.learned ? "learned" : ""}`}>
                <button className={`icon-btn ${w.favorite ? "on" : ""}`} aria-pressed={w.favorite} aria-label={`${w.word} 즐겨찾기`} onClick={() => updateWord(w.id, { favorite: !w.favorite })}>{w.favorite ? "★" : "☆"}</button>
                <div className="grow">
                  <span className="term" lang="en">{w.word}</span> <span className="chip">{w.kind === "word" ? w.partOfSpeech || "단어" : w.partOfSpeech || "표현"}</span>
                  <div style={{ marginTop: 4 }}>
                    {veiled ? (
                      <button className="veil" onClick={() => setShown((s) => new Set(s).add(w.id))}>뜻 보기</button>
                    ) : (
                      <>
                        <span>{w.meaning}</span>
                        {w.context && <span className="muted small" style={{ display: "block" }}>{w.context}</span>}
                      </>
                    )}
                  </div>
                  <div className="row small" style={{ marginTop: 4 }}>
                    <label className="row" style={{ gap: 4 }}><input type="checkbox" checked={w.learned} onChange={(e) => updateWord(w.id, { learned: e.target.checked })} />학습 완료</label>
                    {titles.has(w.articleId) && <Link className="muted" href={`/article?id=${w.articleId}`}>기사 보기</Link>}
                    <span className="grow" />
                    <button className="btn sm ghost danger" aria-label={`${w.word} 삭제`} onClick={() => confirm(`'${w.word}' 를 단어장에서 삭제할까요?`) && deleteWord(w.id)}>삭제</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
