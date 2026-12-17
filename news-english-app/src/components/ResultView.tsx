"use client";
import { CLAIM_LABEL, COMPLETENESS_LABEL, type Analysis, type Expression } from "@/lib/schema";
import { Hl } from "./Text";

function Exprs({ list }: { list: Expression[] }) {
  if (!list.length) return null;
  return (
    <ul className="exprs" aria-label="주요 표현">
      {list.map((e, i) => (
        <li key={i}>
          <b><Hl>{e.expression}</Hl></b> <Hl>{e.meaning}</Hl>
          {e.note && <span className="note"><Hl>{e.note}</Hl></span>}
        </li>
      ))}
    </ul>
  );
}

function Sec({ n, id, title, children }: { n: number; id: string; title: string; children: React.ReactNode }) {
  return (
    <section className="card sec" id={id}>
      <h2><span className="num">{n}</span>{title}</h2>
      {children}
    </section>
  );
}

export const SECTIONS = [
  ["headline", "대제목"],
  ["sub", "중제목"],
  ["photo", "사진"],
  ["body", "본문 해설"],
  ["issues", "쟁점·배경"],
  ["summary", "요약"],
  ["vocab", "단어"],
  ["phrases", "구동사·숙어"],
  ["examples", "활용 예문"],
] as const;

export function ResultView({ a }: { a: Analysis }) {
  return (
    <div className="stack">
      {a.warnings.length > 0 && (
        <div className="notice" role="status" data-testid="warnings">
          <b>확인이 필요한 부분</b>
          <ul>{a.warnings.map((w, i) => <li key={i}><Hl>{w}</Hl></li>)}</ul>
        </div>
      )}
      <p className="small muted">
        {[a.source.publication, a.source.publicationDate, a.source.author].filter(Boolean).join(" · ") || "출처 정보 확인 불가"}
        {" · "}{COMPLETENESS_LABEL[a.source.completeness]} · 외부 사실 검증은 하지 않았습니다.
      </p>

      <Sec n={1} id="headline" title="대제목">
        <p className="en h" lang="en"><Hl>{a.headline.original}</Hl></p>
        <p className="ko h"><Hl>{a.headline.translation}</Hl></p>
        <Exprs list={a.headline.expressions} />
        {a.headline.explanation && <p className="block"><Hl>{a.headline.explanation}</Hl></p>}
      </Sec>

      <Sec n={2} id="sub" title="중제목">
        {a.subheadings.length === 0 && <p className="muted">중제목 없음</p>}
        {a.subheadings.map((s, i) => (
          <div className="sub" key={i}>
            <p className="en" lang="en"><Hl>{s.original}</Hl></p>
            <p className="ko"><Hl>{s.translation}</Hl></p>
            <Exprs list={s.expressions} />
            {s.explanation && <p className="block"><Hl>{s.explanation}</Hl></p>}
          </div>
        ))}
      </Sec>

      <Sec n={3} id="photo" title="사진 설명 및 주요 관점">
        {a.photos.length === 0 && <p className="muted">이 기사에는 사진이 없습니다.</p>}
        {a.photos.map((p, i) => (
          <div className="sub" key={i}>
            {p.captionOriginal ? (
              <>
                <p className="en" lang="en"><Hl>{p.captionOriginal}</Hl></p>
                <p className="ko"><Hl>{p.captionTranslation}</Hl></p>
              </>
            ) : (
              <p className="muted">캡션 없음</p>
            )}
            <Exprs list={p.expressions} />
            {p.observations && <p className="block"><span className="chip">관찰되는 장면</span> <Hl>{p.observations}</Hl></p>}
            {p.interpretation && <p className="ai-note"><span className="chip ai">AI 해석</span> <Hl>{p.interpretation}</Hl></p>}
          </div>
        ))}
      </Sec>

      <Sec n={4} id="body" title="기사 주요 내용 및 문장별 해설">
        {a.sections.map((s, i) => (
          <div className="sub" key={i}>
            <h3 style={{ fontSize: "1em", marginBottom: 8 }}>{i + 1}. <Hl>{s.heading}</Hl></h3>
            <div className="orig">
              <p className="en" lang="en"><Hl>{s.original}</Hl>{s.isExcerpt && <span className="chip" style={{ marginLeft: 8, fontFamily: "var(--sans)" }}>발췌</span>}</p>
              <p className="ko"><Hl>{s.translation}</Hl></p>
            </div>
            <Exprs list={s.expressions} />
            {s.grammar && <p className="block"><span className="label">문법</span><Hl>{s.grammar}</Hl></p>}
            {s.explanation && <p className="block"><span className="label">해설</span><Hl>{s.explanation}</Hl></p>}
          </div>
        ))}
      </Sec>

      <Sec n={5} id="issues" title="핵심 쟁점 및 배경지식">
        <dl className="dl">
          <dt>누가</dt><dd><Hl>{a.fiveW.who}</Hl></dd>
          <dt>무엇을</dt><dd><Hl>{a.fiveW.what}</Hl></dd>
          <dt>왜</dt><dd><Hl>{a.fiveW.why}</Hl></dd>
          <dt>어떻게</dt><dd><Hl>{a.fiveW.how}</Hl></dd>
        </dl>
        {a.keyIssues.map((k, i) => (
          <div className="block" key={i}>
            <h3 style={{ fontSize: "1em" }}><Hl>{k.title}</Hl></h3>
            <p><span className="chip">기사 내용</span> <Hl>{k.articleSays}</Hl></p>
            {k.aiCommentary && <p className="ai-note"><span className="chip ai">AI 해설</span> <Hl>{k.aiCommentary}</Hl></p>}
          </div>
        ))}
        {a.viewpoints.length > 0 && (
          <div className="block">
            <h3 style={{ fontSize: "1em" }}>입장별 논리</h3>
            <table className="rtable">
              <thead><tr><th>입장</th><th>논리</th><th>근거</th></tr></thead>
              <tbody>{a.viewpoints.map((v, i) => (
                <tr key={i}><td className="lead"><b><Hl>{v.side}</Hl></b></td><td data-l="논리"><Hl>{v.argument}</Hl></td><td data-l="근거"><Hl>{v.basis}</Hl></td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {a.claims.length > 0 && (
          <div className="block">
            <h3 style={{ fontSize: "1em" }}>사실과 주장 구분</h3>
            <ul style={{ margin: "6px 0 0", paddingLeft: 0, listStyle: "none" }} className="stack">
              {a.claims.map((c, i) => (
                <li key={i}>
                  <span className={`chip ${c.kind === "confirmed_fact" ? "accent" : "warn"}`}>{CLAIM_LABEL[c.kind]}</span>{" "}
                  <Hl>{c.statement}</Hl>{c.attribution && <span className="muted small"> — <Hl>{c.attribution}</Hl></span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {a.dataTable && (
          <div className="block">
            <h3 style={{ fontSize: "1em" }}><Hl>{a.dataTable.title}</Hl> <span className="chip">기사 속 수치</span></h3>
            <table className="rtable">
              <thead><tr>{a.dataTable.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
              <tbody>{a.dataTable.rows.map((r, i) => (
                <tr key={i}>{a.dataTable!.columns.map((c, j) => <td key={j} className={j === 0 ? "lead" : ""} data-l={c}>{j === 0 ? <b><Hl>{r[j] ?? ""}</Hl></b> : <Hl>{r[j] ?? ""}</Hl>}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        )}
        {a.background.length > 0 && (
          <div className="block ai-note">
            <h3 style={{ fontSize: "1em" }}>배경지식 <span className="chip ai">AI 해설</span></h3>
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {a.background.map((b, i) => <li key={i}><b><Hl>{b.term}</Hl></b> <span className="muted small">({b.kind})</span> <Hl>{b.explanation}</Hl></li>)}
            </ul>
          </div>
        )}
      </Sec>

      <Sec n={6} id="summary" title="전체 기사 요약">
        <p><Hl>{a.summary}</Hl></p>
        <p className="block" style={{ fontWeight: 700 }}><span className="chip accent">핵심 메시지</span> <Hl>{a.keyMessage}</Hl></p>
      </Sec>

      <Sec n={7} id="vocab" title={`주요 단어 ${a.vocabulary.length}개`}>
        <table className="rtable">
          <thead><tr><th>영어 단어</th><th>품사</th><th>한국어 뜻</th><th>기사 속 문맥 또는 예문</th></tr></thead>
          <tbody>{a.vocabulary.map((v, i) => (
            <tr key={i}>
              <td className="lead"><span className="term"><Hl>{v.word}</Hl></span>{v.forms && <span className="muted small"> <Hl>{v.forms}</Hl></span>}</td>
              <td data-l="품사"><Hl>{v.partOfSpeech}</Hl></td>
              <td data-l="뜻"><Hl>{v.meaning}</Hl></td>
              <td data-l="문맥"><Hl>{v.context}</Hl></td>
            </tr>
          ))}</tbody>
        </table>
        {a.extraVocabulary.length > 0 && (
          <div className="block">
            <h3 style={{ fontSize: "1em" }}>추가 학습 <span className="chip ai">기사에 없는 관련 단어</span></h3>
            <table className="rtable">
              <thead><tr><th>영어 단어</th><th>품사</th><th>한국어 뜻</th><th>비고</th></tr></thead>
              <tbody>{a.extraVocabulary.map((v, i) => (
                <tr key={i}><td className="lead"><span className="term"><Hl>{v.word}</Hl></span></td><td data-l="품사"><Hl>{v.partOfSpeech}</Hl></td><td data-l="뜻"><Hl>{v.meaning}</Hl></td><td data-l="비고"><Hl>{v.note}</Hl></td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Sec>

      <Sec n={8} id="phrases" title="주요 구동사 및 숙어">
        {a.phrases.length === 0 && <p className="muted">정리할 표현이 없습니다.</p>}
        <table className="rtable">
          <thead><tr><th>영어 표현</th><th>구분</th><th>한국어 의미</th><th>기사 속 의미</th></tr></thead>
          <tbody>{a.phrases.map((p, i) => (
            <tr key={i}><td className="lead"><span className="term"><Hl>{p.expression}</Hl></span></td><td data-l="구분">{p.type}</td><td data-l="의미"><Hl>{p.meaning}</Hl></td><td data-l="기사 속"><Hl>{p.context}</Hl></td></tr>
          ))}</tbody>
        </table>
      </Sec>

      <Sec n={9} id="examples" title="비즈니스 및 실생활 영어 활용">
        <p className="small muted" style={{ marginBottom: 8 }}><span className="chip ai">AI 가 만든 예문</span> 기사 원문이 아닙니다.</p>
        <div className="stack">
          {a.examples.map((e, i) => (
            <div key={i}>
              <span className="term"><Hl>{e.expression}</Hl></span>
              <p lang="en" style={{ fontFamily: "var(--serif)" }}><Hl>{e.english}</Hl></p>
              <p className="muted"><Hl>{e.korean}</Hl></p>
            </div>
          ))}
        </div>
      </Sec>

      {a.recognizedText && (
        <details className="card">
          <summary>인식된 원문 보기</summary>
          <p className="pre block" lang="en"><Hl>{a.recognizedText}</Hl></p>
        </details>
      )}
    </div>
  );
}
