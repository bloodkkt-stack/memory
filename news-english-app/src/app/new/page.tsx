"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CropDialog } from "@/components/CropDialog";
import { useObjectUrl, useStatus } from "@/components/hooks";
import { StatusBanner } from "@/components/StatusBanner";
import { ApiError, analyzeArticle, detectArticles } from "@/lib/client/api";
import { getDraft, newId, putDraft, saveArticle } from "@/lib/client/db";
import { ACCEPT, cropImage, normalizeFile, prepareForAnalysis, rotate90, type Prepared } from "@/lib/client/image";
import { COMPLETENESS_LABEL, type DetectedArticle, type Detection } from "@/lib/schema";

type Photo = { id: string; blob: Blob };
type Phase =
  | { name: "photos" | "select" }
  | { name: "working"; kind: "detect" | "analyze"; step: string; chars: number; since: number }
  | { name: "error"; kind: "detect" | "analyze"; message: string; retryable: boolean };

function Thumb({ photo, index, disabled, onRotate, onCrop, onRemove }: { photo: Photo; index: number; disabled: boolean; onRotate: () => void; onCrop: () => void; onRemove: () => void }) {
  const url = useObjectUrl(photo.blob);
  return (
    <div className="thumb">
      <span className="n">{index + 1}</span>
      {url && <img src={url} alt={`신문 사진 ${index + 1} 미리보기`} />}
      <div className="bar">
        <button className="icon-btn" disabled={disabled} onClick={onRotate} aria-label={`사진 ${index + 1} 회전`} title="90° 회전">⟳</button>
        <button className="icon-btn" disabled={disabled} onClick={onCrop} aria-label={`사진 ${index + 1} 자르기`} title="자르기">✂</button>
        <button className="icon-btn" disabled={disabled} onClick={onRemove} aria-label={`사진 ${index + 1} 삭제`} title="삭제">✕</button>
      </div>
    </div>
  );
}

function Elapsed({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return <>{Math.floor((Date.now() - since) / 1000)}초</>;
}

export default function NewArticle() {
  const router = useRouter();
  const st = useStatus();
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [phase, setPhase] = useState<Phase>({ name: "photos" });
  const [detection, setDetection] = useState<Detection | null>(null);
  const [picked, setPicked] = useState(0);
  const [tiles, setTiles] = useState(true);
  const [fast, setFast] = useState(false);
  /** 마지막으로 분석을 시도한 대상(null = 바로 분석). 오류 뒤 다시 시도할 때 쓴다. */
  const lastTarget = useRef<DetectedArticle | null>(null);
  /** 전송용으로 변환한 사진. 기사를 고르는 동안 미리 만들어 두어 분석 버튼을 누르면 바로 전송한다. */
  const prepared = useRef(new Map<string, Promise<Prepared[]>>());
  const [crop, setCrop] = useState<Photo | null>(null);
  const [fileError, setFileError] = useState("");
  const [editing, setEditing] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getDraft().then(setPhotos, () => setPhotos([]));
    setFast(localStorage.getItem("nea:fast") === "1");
    return () => abort.current?.abort();
  }, []);

  const update = async (next: Photo[]) => {
    setPhotos(next);
    setDetection(null);
    setPhase({ name: "photos" });
    await putDraft(next);
  };
  const edit = async (fn: () => Promise<Photo[]>) => {
    setEditing(true);
    setFileError("");
    try {
      await update(await fn());
    } catch (e) {
      setFileError(e instanceof Error ? e.message : "사진을 처리하지 못했습니다.");
    } finally {
      setEditing(false);
    }
  };
  const addFiles = (files: FileList | null) =>
    files?.length &&
    edit(async () => {
      const next = [...(photos ?? [])];
      for (const f of Array.from(files)) next.push({ id: newId(), blob: await normalizeFile(f) });
      return next;
    });

  const prepare = (withTiles: boolean): Promise<Prepared[]> => {
    const key = `${withTiles}:${(photos ?? []).map((p) => p.id).join(",")}`;
    let job = prepared.current.get(key);
    if (!job) {
      job = (async () => {
        const out: Prepared[] = [];
        for (const [i, p] of (photos ?? []).entries()) out.push(...(await prepareForAnalysis(p.blob, i, withTiles)));
        return out;
      })();
      prepared.current.clear();
      prepared.current.set(key, job);
      job.catch(() => prepared.current.delete(key));
    }
    return job;
  };
  const fail = (kind: "detect" | "analyze", e: unknown) => {
    if (e instanceof ApiError && e.code === "aborted") return setPhase({ name: detection ? "select" : "photos" });
    if (e instanceof ApiError && (e.code === "unauthorized" || e.code === "no_api_key")) st.reload();
    setPhase({ name: "error", kind, message: e instanceof Error ? e.message : "알 수 없는 오류가 발생했습니다.", retryable: !(e instanceof ApiError) || e.retryable });
  };

  const detect = async () => {
    const since = Date.now();
    abort.current = new AbortController();
    setPhase({ name: "working", kind: "detect", step: "사진을 준비하는 중", chars: 0, since });
    try {
      const images = await prepare(false);
      setPhase({ name: "working", kind: "detect", step: "AI 가 지면에서 기사를 찾는 중", chars: 0, since });
      const d = await detectArticles(images, abort.current.signal, (chars) =>
        setPhase({ name: "working", kind: "detect", step: "기사 목록을 만드는 중", chars, since }),
      );
      setDetection(d);
      setPicked(0);
      setPhase({ name: "select" });
      // 사용자가 기사를 고르는 동안 분석용 사진을 미리 만들어 둔다.
      if (d.articles.length) void prepare(tiles).catch(() => {});
    } catch (e) {
      fail("detect", e);
    }
  };

  const analyze = async (target: DetectedArticle | null) => {
    lastTarget.current = target;
    const since = Date.now();
    abort.current = new AbortController();
    setPhase({ name: "working", kind: "analyze", step: "사진을 준비하는 중", chars: 0, since });
    try {
      const images = await prepare(tiles);
      setPhase({ name: "working", kind: "analyze", step: "AI 가 기사를 읽는 중", chars: 0, since });
      const { analysis, model } = await analyzeArticle(
        images,
        { headline: target?.headline ?? "", location: target?.location ?? "", fast },
        abort.current.signal,
        (chars) => setPhase({ name: "working", kind: "analyze", step: "학습 자료를 작성하는 중", chars, since }),
      );
      const id = await saveArticle({ analysis, images: (photos ?? []).map((p) => p.blob), model });
      await putDraft([]);
      router.replace(`/article?id=${id}`);
    } catch (e) {
      fail("analyze", e);
    }
  };

  if (!photos) return <p className="muted">불러오는 중…</p>;
  const ready = !!st.status?.apiKeyConfigured && !st.status.passwordMissing && (!st.status.authRequired || st.status.authed);
  const working = phase.name === "working";
  const target = detection?.articles[picked];

  const options = (
    <div className="stack" style={{ gap: 6 }}>
      <label className="row small" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
        <input type="checkbox" checked={fast} onChange={(e) => { setFast(e.target.checked); localStorage.setItem("nea:fast", e.target.checked ? "1" : "0"); }} />
        <span className="grow">빠른 분석 (결과가 더 빨리 나오지만 해설이 덜 꼼꼼할 수 있음)</span>
      </label>
      <label className="row small" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
        <input type="checkbox" checked={tiles} onChange={(e) => setTiles(e.target.checked)} />
        <span className="grow">작은 글자가 잘 읽히게 큰 사진은 확대 조각을 함께 전송 (권장, 전송량·요금 증가)</span>
      </label>
    </div>
  );

  return (
    <div className="stack">
      <h1 className="page-title" style={{ marginBottom: 0 }}>새 기사 분석</h1>
      <StatusBanner {...st} />

      <section className="card stack" aria-label="사진">
        <div className="row">
          <h2 className="grow" style={{ fontSize: "1.05em" }}>1. 사진 {photos.length > 0 && <span className="muted small">{photos.length}장</span>}</h2>
        </div>
        {photos.length === 0 && <p className="muted">신문 기사가 잘 보이게 찍어 주세요. 한 기사가 길면 여러 장으로 나눠 찍어도 됩니다.</p>}
        <div className="thumbs">
          {photos.map((p, i) => (
            <Thumb
              key={p.id}
              photo={p}
              index={i}
              disabled={working || editing}
              onRotate={() => edit(async () => { const b = await rotate90(p.blob); return photos.map((x) => (x.id === p.id ? { id: newId(), blob: b } : x)); })}
              onCrop={() => setCrop(p)}
              onRemove={() => edit(async () => photos.filter((x) => x.id !== p.id))}
            />
          ))}
        </div>
        <div className="row">
          <button className="btn grow" disabled={working || editing} onClick={() => camera.current?.click()}>{photos.length ? "추가 촬영" : "카메라 촬영"}</button>
          <button className="btn grow" disabled={working || editing} onClick={() => gallery.current?.click()}>{photos.length ? "사진 추가" : "사진 선택"}</button>
        </div>
        <input ref={camera} className="sr" type="file" accept="image/*" capture="environment" aria-label="카메라로 촬영" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        <input ref={gallery} className="sr" type="file" accept={ACCEPT} multiple aria-label="사진 파일 선택" data-testid="gallery-input" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        {editing && <p className="muted small">사진을 처리하는 중…</p>}
        {fileError && <p className="notice error" role="alert">{fileError}</p>}
      </section>

      {photos.length > 0 && phase.name === "photos" && (
        <section className="card stack">
          <h2 style={{ fontSize: "1.05em" }}>2. 분석</h2>
          <button className="btn primary block" disabled={!ready || editing} onClick={() => analyze(null)}>바로 분석 <span className="small" style={{ fontWeight: 400 }}>· 기사 하나만 찍었을 때</span></button>
          <button className="btn block" disabled={!ready || editing} onClick={detect}>사진에서 기사 찾기 <span className="small muted" style={{ fontWeight: 400 }}>· 여러 기사가 있을 때</span></button>
          {options}
          <p className="small muted">
            버튼을 누르면 사진이 이 앱의 서버를 거쳐 Anthropic Claude API 로 전송되고, API 사용 요금이 발생합니다
            (바로 분석 1회, 기사 찾기를 거치면 2회). 저장된 결과를 다시 볼 때는 요금이 들지 않습니다.
          </p>
          {!ready && st.status && <p className="small muted">위 안내에 따라 설정을 마치면 버튼이 켜집니다.</p>}
        </section>
      )}

      {phase.name === "select" && detection && (
        <section className="card stack" aria-label="기사 선택">
          <h2 style={{ fontSize: "1.05em" }}>2. 분석할 기사 선택</h2>
          {detection.warnings.length > 0 && (
            <div className="notice" role="status"><ul>{detection.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>
          )}
          {detection.articles.length === 0 ? (
            <>
              <p>사진에서 영어 신문 기사를 찾지 못했습니다. 기사가 잘 보이게 다시 찍거나 잘라서 시도해 주세요.</p>
              <button className="btn" onClick={detect} disabled={!ready}>다시 찾기</button>
            </>
          ) : (
            <>
              <div className="list" role="radiogroup" aria-label="찾은 기사">
                {detection.articles.map((a, i) => (
                  <button key={i} className="choice" role="radio" aria-checked={i === picked} onClick={() => setPicked(i)}>
                    <span className="dot" aria-hidden />
                    <span className="grow">
                      <span className="en" style={{ display: "block" }}>{a.headline}</span>
                      <span style={{ display: "block" }}>{a.headlineKo}</span>
                      <span className="muted small" style={{ display: "block" }}>{a.summaryKo}</span>
                      <span className="row" style={{ marginTop: 4 }}>
                        <span className="chip">{a.location}</span>
                        <span className={`chip ${a.completeness === "partial" ? "warn" : ""}`}>{COMPLETENESS_LABEL[a.completeness]}</span>
                      </span>
                    </span>
                  </button>
                ))}
              </div>
              {target?.completeness === "partial" && (
                <p className="notice">이 기사는 사진에 일부만 담겼습니다. 그대로 분석하면 보이는 부분만 다루고 누락 경고가 표시됩니다. 나머지 부분을 추가 촬영하면 더 정확합니다.</p>
              )}
              {options}
              <button className="btn primary block" disabled={!ready || !target} onClick={() => target && analyze(target)}>이 기사 분석하기</button>
            </>
          )}
        </section>
      )}

      {phase.name === "working" && (
        <section className="card stack" role="status" aria-live="polite">
          <b>{phase.step}…</b>
          <div className="progress"><i /></div>
          <p className="small muted">
            <Elapsed since={phase.since} /> 경과{phase.chars > 0 && ` · ${phase.chars.toLocaleString()}자 작성`}
            {phase.kind === "analyze" && " · 기사 길이에 따라 1~3분 정도 걸립니다. 화면을 닫지 마세요."}
          </p>
          <button className="btn" onClick={() => abort.current?.abort()}>취소</button>
        </section>
      )}

      {phase.name === "error" && (
        <section className="card stack">
          <p className="notice error" role="alert">{phase.message}</p>
          <div className="row">
            <button className="btn primary grow" disabled={!ready} onClick={() => (phase.kind === "analyze" ? analyze(lastTarget.current) : detect())}>
              다시 시도
            </button>
            <button className="btn grow" onClick={() => setPhase({ name: detection ? "select" : "photos" })}>돌아가기</button>
          </div>
          {!phase.retryable && <p className="small muted">같은 조건으로는 다시 실패할 수 있습니다. 위 안내를 먼저 확인해 주세요.</p>}
        </section>
      )}

      {crop && (
        <CropDialog
          blob={crop.blob}
          onCancel={() => setCrop(null)}
          onApply={(c) => {
            const p = crop;
            setCrop(null);
            void edit(async () => { const b = await cropImage(p.blob, c); return photos.map((x) => (x.id === p.id ? { id: newId(), blob: b } : x)); });
          }}
        />
      )}
    </div>
  );
}
