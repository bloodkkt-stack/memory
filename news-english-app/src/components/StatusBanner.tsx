"use client";
import { useState } from "react";
import { login, type Status } from "@/lib/client/api";

/** API 키가 없거나 로그인이 필요할 때 무엇을 해야 하는지 알려 준다. 준비가 끝났으면 아무것도 그리지 않는다. */
export function StatusBanner({ status, error, reload }: { status: Status | null; error: boolean; reload: () => void }) {
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  if (error)
    return (
      <div className="notice error" role="alert">
        서버에 연결하지 못했습니다. 저장된 기사와 단어는 계속 볼 수 있습니다.{" "}
        <button className="btn sm" onClick={reload}>다시 확인</button>
      </div>
    );
  if (!status) return null;

  if (status.passwordMissing)
    return (
      <div className="notice" role="alert">
        <b>앱 비밀번호가 설정되지 않았습니다</b>
        <p className="small" style={{ marginTop: 4 }}>
          인터넷에 공개된 주소라서, 배포 설정에 <code>APP_PASSWORD</code> 를 추가하기 전에는 AI 분석이 실행되지 않습니다.
          추가한 뒤 서비스를 다시 배포해 주세요.
        </p>
      </div>
    );

  if (status.authRequired && !status.authed)
    return (
      <form
        className="notice info stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMsg("");
          try {
            await login(pw);
            setPw("");
            reload();
          } catch (err) {
            setMsg(err instanceof Error ? err.message : "로그인에 실패했습니다.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <b>로그인이 필요합니다</b>
        <span className="small">새 기사를 분석하거나 질문하려면 앱 비밀번호를 입력해 주세요. 저장된 기사는 로그인 없이 볼 수 있습니다.</span>
        <div className="row">
          <input className="input grow" type="password" autoComplete="current-password" aria-label="앱 비밀번호" placeholder="앱 비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} />
          <button className="btn primary" disabled={busy || !pw}>로그인</button>
        </div>
        {msg && <span role="alert">{msg}</span>}
      </form>
    );

  if (!status.apiKeyConfigured)
    return (
      <div className="notice" role="alert">
        <b>Claude API 키가 설정되지 않았습니다</b>
        <ul>
          <li>프로젝트 폴더에서 <code>.env.example</code> 을 <code>.env.local</code> 로 복사합니다.</li>
          <li><code>ANTHROPIC_API_KEY=</code> 뒤에 발급받은 키를 넣습니다.</li>
          <li>서버를 다시 시작합니다.</li>
        </ul>
        <p className="small" style={{ marginTop: 6 }}>키가 없으면 AI 분석은 실행되지 않습니다. 저장된 기사와 단어장은 그대로 볼 수 있습니다.</p>
      </div>
    );
  return null;
}
