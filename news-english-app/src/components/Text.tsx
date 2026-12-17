"use client";
import { createContext, useContext } from "react";

/** 기사 내 검색어. Hl 컴포넌트가 일치하는 부분을 <mark> 로 감싼다. */
export const SearchContext = createContext("");

export function Hl({ children }: { children: string | null | undefined }) {
  const q = useContext(SearchContext).trim();
  const text = children ?? "";
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  const needle = q.toLowerCase();
  const parts: React.ReactNode[] = [];
  let i = 0;
  for (;;) {
    const at = lower.indexOf(needle, i);
    if (at < 0) break;
    if (at > i) parts.push(text.slice(i, at));
    parts.push(<mark key={at}>{text.slice(at, at + q.length)}</mark>);
    i = at + q.length;
  }
  parts.push(text.slice(i));
  return <>{parts}</>;
}

function inline(text: string, key: number): React.ReactNode {
  // **굵게** 와 `코드` 만 처리한다. HTML 은 만들지 않으므로 응답에 태그가 섞여도 그대로 글자로 보인다.
  const out: React.ReactNode[] = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(m[1] !== undefined ? <b key={m.index}>{m[1]}</b> : <code key={m.index} className="k">{m[2]}</code>);
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return <span key={key}>{out}</span>;
}

/** 추가 질문 답변용 간단한 Markdown 표시(문단, 목록, 굵게, 코드). */
export function MiniMarkdown({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={blocks.length}>{list.map((l, i) => <li key={i}>{inline(l, i)}</li>)}</ul>);
    if (para.length) blocks.push(<p key={blocks.length}>{para.map((l, i) => <span key={i}>{i > 0 && <br />}{inline(l, i)}</span>)}</p>);
    list = [];
    para = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.replace(/^#{1,6}\s+/, "").trimEnd();
    const li = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (!line.trim()) flush();
    else if (li) {
      if (para.length) flush();
      list.push(li[1]);
    } else {
      if (list.length) flush();
      para.push(line);
    }
  }
  flush();
  return <>{blocks}</>;
}
