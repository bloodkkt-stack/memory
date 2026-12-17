"use client";
import { useEffect, useRef, useState } from "react";
import { FONT_STEPS, applyFont, applyTheme, download, readFont, readTheme, useLive, useStatus, useToast, type Theme } from "@/components/hooks";
import { StatusBanner } from "@/components/StatusBanner";
import { logout } from "@/lib/client/api";
import { countWords, deleteEverything, exportBackup, importBackup, listArticles } from "@/lib/client/db";

export default function Settings() {
  const st = useStatus();
  const articles = useLive(listArticles);
  const words = useLive(countWords);
  const [theme, setTheme] = useState<Theme>("system");
  const [font, setFont] = useState(1);
  const [usage, setUsage] = useState("");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useToast();
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTheme(readTheme());
    setFont(readFont());
    navigator.storage?.estimate?.().then((e) => e.usage != null && setUsage(`${(e.usage / 1024 / 1024).toFixed(1)}MB 사용 중`), () => {});
  }, [articles]);

  const backup = async (withImages: boolean) => {
    setBusy(true);
    try {
      const data = await exportBackup(withImages);
      download(`영어신문 백업 ${new Date().toISOString().slice(0, 10)}${withImages ? "" : " (사진 제외)"}.json`, JSON.stringify(data), "application/json");
      setToast("백업 파일을 만들었습니다");
    } catch {
      setToast("백업에 실패했습니다");
    } finally {
      setBusy(false);
    }
  };
  const restore = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const n = await importBackup(JSON.parse(await f.text()));
      setToast(`기사 ${n}개를 가져왔습니다`);
    } catch (e) {
      setToast(e instanceof Error && e.message.includes("백업") ? e.message : "백업 파일을 읽지 못했습니다");
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  };

  return (
    <div className="stack">
      <h1 className="page-title" style={{ marginBottom: 0 }}>설정</h1>

      <section className="card stack">
        <h2 style={{ fontSize: "1.05em" }}>화면</h2>
        <div className="row" role="radiogroup" aria-label="테마">
          {(["system", "light", "dark"] as const).map((t) => (
            <button key={t} className={`btn grow ${theme === t ? "primary" : ""}`} role="radio" aria-checked={theme === t} onClick={() => { applyTheme(t); setTheme(t); }}>
              {t === "system" ? "시스템" : t === "light" ? "밝게" : "다크 모드"}
            </button>
          ))}
        </div>
        <div className="row" role="radiogroup" aria-label="글자 크기">
          {FONT_STEPS.map((s, i) => (
            <button key={s} className={`btn grow ${font === s ? "primary" : ""}`} role="radio" aria-checked={font === s} aria-label={`글자 크기 ${i + 1}단계`} style={{ fontSize: `${14 * s}px`, padding: "8px 4px" }} onClick={() => { applyFont(s); setFont(s); }}>가</button>
          ))}
        </div>
      </section>

      <section className="card stack">
        <h2 style={{ fontSize: "1.05em" }}>AI 연결</h2>
        <StatusBanner {...st} />
        {st.status && (
          <dl className="dl small">
            <dt>API 키</dt><dd>{st.status.apiKeyConfigured ? "설정됨 (서버 환경변수)" : "설정 안 됨"}</dd>
            <dt>분석 모델</dt><dd><code className="k">{st.status.model}</code> <span className="muted">— 서버의 ANTHROPIC_MODEL 로 변경</span></dd>
            <dt>접근 제어</dt><dd>{st.status.authRequired ? (st.status.authed ? "비밀번호 로그인됨" : "로그인 필요") : "비밀번호 없음 (APP_PASSWORD 미설정)"}</dd>
          </dl>
        )}
        {st.status?.authRequired && st.status.authed && <button className="btn sm" onClick={async () => { await logout(); st.reload(); }}>로그아웃</button>}
        <p className="small muted">
          분석·질문 시 사진과 기사 내용이 이 앱의 서버를 거쳐 Anthropic Claude API 로 전송되며 사용량만큼 요금이 발생합니다.
          API 키는 서버에만 있고 브라우저로 전달되지 않습니다. 이 앱은 외부 검색을 하지 않으므로 기사 내용의 사실 여부는 검증하지 않습니다.
        </p>
      </section>

      <section className="card stack">
        <h2 style={{ fontSize: "1.05em" }}>저장과 백업</h2>
        <p className="small">
          기사 {articles?.length ?? "–"}개, 단어 {words ?? "–"}개{usage && ` · ${usage}`}
        </p>
        <p className="small muted">
          모든 기사, 단어, 원본 사진, 질문 기록은 <b>이 기기의 이 브라우저 안(IndexedDB)</b>에만 저장됩니다. 서버나 다른 기기에는 저장되지 않으며,
          브라우저 데이터를 지우거나 기기를 바꾸면 사라집니다. 아이폰 Safari 는 오래 사용하지 않은 사이트의 데이터를 지울 수 있으니
          홈 화면에 추가해 쓰고, 주기적으로 백업 파일을 받아 두세요. 다른 기기에서는 백업 파일을 가져오면 됩니다.
        </p>
        <div className="row">
          <button className="btn grow" disabled={busy} onClick={() => backup(true)}>전체 백업 (사진 포함)</button>
          <button className="btn grow" disabled={busy} onClick={() => backup(false)}>백업 (사진 제외)</button>
        </div>
        <button className="btn" disabled={busy} onClick={() => file.current?.click()}>백업 파일 가져오기</button>
        <input ref={file} className="sr" type="file" accept="application/json,.json" aria-label="백업 파일 선택" onChange={(e) => restore(e.target.files?.[0])} />
        <button className="btn danger" disabled={busy} onClick={async () => { if (confirm("이 기기에 저장된 모든 기사, 단어, 사진, 질문 기록을 삭제할까요? 되돌릴 수 없습니다.")) { await deleteEverything(); setToast("모두 삭제했습니다"); } }}>모든 학습 기록 삭제</button>
      </section>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
