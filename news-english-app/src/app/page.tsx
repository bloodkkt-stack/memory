"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useLive, useStatus } from "@/components/hooks";
import { StatusBanner } from "@/components/StatusBanner";
import { countWords, getDraft, listArticles, newId, putDraft } from "@/lib/client/db";
import { ACCEPT, normalizeFile } from "@/lib/client/image";

export default function Home() {
  const router = useRouter();
  const st = useStatus();
  const articles = useLive(listArticles);
  const words = useLive(countWords);
  const draft = useLive(getDraft);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    try {
      const items = [...(await getDraft())];
      for (const f of Array.from(files)) items.push({ id: newId(), blob: await normalizeFile(f) });
      await putDraft(items);
      router.push("/new");
    } catch (e) {
      setError(e instanceof Error ? e.message : "사진을 불러오지 못했습니다.");
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <StatusBanner {...st} />
      <section className="card stack" aria-label="새 기사">
        <h1 className="page-title" style={{ margin: 0 }}>오늘 읽을 기사를 찍어 주세요</h1>
        <div className="stats">
          <button className="btn primary big" disabled={busy} onClick={() => camera.current?.click()}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden><path d="M4 8h3.5l1.5-2.5h6L16.5 8H20v11H4z" /><circle cx="12" cy="13.2" r="3.4" /></svg>
            카메라 촬영
          </button>
          <button className="btn big" disabled={busy} onClick={() => gallery.current?.click()}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden><path d="M4 5h16v14H4z" /><path d="m4 16 5-5 4 4 3-3 4 4" /><circle cx="15.5" cy="9" r="1.3" /></svg>
            사진 선택
          </button>
        </div>
        <input ref={camera} className="sr" type="file" accept="image/*" capture="environment" aria-label="카메라로 촬영" onChange={(e) => add(e.target.files)} />
        <input ref={gallery} className="sr" type="file" accept={ACCEPT} multiple aria-label="사진 파일 선택" data-testid="gallery-input" onChange={(e) => add(e.target.files)} />
        {busy && <p className="muted small">사진을 불러오는 중…</p>}
        {error && <p className="notice error" role="alert">{error}</p>}
        {!!draft?.length && !busy && (
          <Link className="btn block" href="/new">준비 중인 사진 {draft.length}장 이어서 하기</Link>
        )}
      </section>

      <section className="stats" aria-label="학습 현황">
        <Link href="/library" className="card stat" style={{ color: "inherit" }}>
          <b>{articles?.length ?? "–"}</b><span className="muted small">학습한 기사</span>
        </Link>
        <Link href="/vocab" className="card stat" style={{ color: "inherit" }}>
          <b>{words ?? "–"}</b><span className="muted small">저장 단어</span>
        </Link>
      </section>

      <section className="card stack" aria-label="최근 학습 기사">
        <div className="row"><h2 className="grow" style={{ fontSize: "1.05em" }}>최근 학습 기사</h2>{!!articles?.length && <Link href="/library" className="small">전체 보기</Link>}</div>
        {articles?.length === 0 && <p className="muted">아직 저장된 기사가 없습니다. 신문을 한 장 찍어 시작해 보세요.</p>}
        <div className="list">
          {articles?.slice(0, 5).map((a) => (
            <Link key={a.id} href={`/article?id=${a.id}`} className="item" style={{ color: "inherit" }}>
              <span className="grow">
                <span className="item-title">{a.favorite ? "★ " : ""}{a.title}</span>
                <span className="item-en">{a.analysis.headline.original}</span>
                <span className="muted small">{a.createdAt.slice(0, 10)} · {a.category}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
