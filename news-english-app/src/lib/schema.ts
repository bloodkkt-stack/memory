import * as z from "zod/v4";

/**
 * AI 응답 스키마. 서버는 이 스키마를 Claude 의 구조화 출력(JSON Schema)으로 넘기고,
 * 받은 응답을 다시 이 스키마로 검증한다. 화면과 Markdown 내보내기는 모두 이 데이터로 만든다.
 */

export const CATEGORIES = [
  "정치",
  "경제",
  "비즈니스",
  "사회",
  "국제",
  "기술",
  "과학",
  "문화",
  "스포츠",
  "오피니언",
  "기타",
] as const;

export const ExpressionSchema = z.object({
  expression: z.string().describe("영어 단어·구동사·숙어 (기사에 나온 형태 또는 기본형)"),
  meaning: z.string().describe("이 기사 문맥에서의 한국어 의미"),
  note: z.string().describe("추가 설명(뉘앙스, 생략된 말, 비유 등). 없으면 빈 문자열"),
});

export const HeadlineSchema = z.object({
  original: z.string().describe("영어 원문 그대로"),
  translation: z.string().describe("자연스러운 한국어 번역"),
  expressions: z.array(ExpressionSchema),
  explanation: z.string().describe("제목의 생략·비유·중의 표현 해설. 없으면 빈 문자열"),
});

export const PhotoSchema = z.object({
  captionOriginal: z.string().nullable().describe("캡션 영어 원문. 캡션이 없으면 null"),
  captionTranslation: z.string().nullable(),
  expressions: z.array(ExpressionSchema),
  observations: z.string().describe("사진에서 실제로 관찰되는 장면(사실)"),
  interpretation: z.string().describe("기사 주제와의 관계, 기자의 관점에 대한 해석(AI 해석)"),
});

export const SectionSchema = z.object({
  heading: z.string().describe("소주제 제목 (한국어)"),
  original: z.string().describe("중요한 영어 원문 문장. 생략한 부분은 … 로 표시"),
  isExcerpt: z.boolean().describe("원문 일부를 생략·발췌했으면 true"),
  translation: z.string(),
  expressions: z.array(ExpressionSchema),
  grammar: z.string().describe("어려운 문장의 문법 구조 해설. 필요 없으면 빈 문자열"),
  explanation: z.string().describe("쉬운 내용 해설 (한국어)"),
});

export const AnalysisSchema = z.object({
  headline: HeadlineSchema,
  subheadings: z.array(HeadlineSchema).describe("중제목·부제목. 없으면 빈 배열"),
  photos: z.array(PhotoSchema).describe("이 기사에 속한 신문 사진. 없으면 빈 배열"),
  sections: z.array(SectionSchema),
  fiveW: z.object({
    who: z.string(),
    what: z.string(),
    why: z.string(),
    how: z.string(),
  }),
  keyIssues: z.array(
    z.object({
      title: z.string(),
      articleSays: z.string().describe("기사에 실제로 쓰인 내용"),
      aiCommentary: z.string().describe("AI 의 추가 해설. 없으면 빈 문자열"),
    }),
  ),
  viewpoints: z
    .array(
      z.object({
        side: z.string().describe("입장을 가진 쪽"),
        argument: z.string(),
        basis: z.string().describe("기사에 나온 근거"),
      }),
    )
    .describe("찬반·대립 의견이 기사에 있을 때만. 없으면 빈 배열"),
  claims: z
    .array(
      z.object({
        statement: z.string(),
        kind: z.enum(["confirmed_fact", "claim", "anonymous_source", "allegation"]),
        attribution: z.string().describe("누가 말했는지. 알 수 없으면 빈 문자열"),
      }),
    )
    .describe("기사 속 주요 진술을 확인된 사실/주장/익명 증언/의혹으로 구분"),
  background: z.array(
    z.object({
      term: z.string(),
      kind: z.enum(["기관", "인물", "정책", "경제 개념", "용어", "사건", "기타"]),
      explanation: z.string().describe("AI 의 배경 설명"),
    }),
  ),
  dataTable: z
    .object({
      title: z.string(),
      columns: z.array(z.string()),
      rows: z.array(z.array(z.string())),
    })
    .nullable()
    .describe("기사에 나온 수치 비교가 유용할 때만. 아니면 null. 기사에 없는 수치 금지"),
  summary: z.string().describe("한국어 3~6문장 요약"),
  keyMessage: z.string().describe("한 문장 핵심 메시지"),
  vocabulary: z.array(
    z.object({
      word: z.string(),
      partOfSpeech: z.string(),
      meaning: z.string(),
      context: z.string().describe("기사 속 문맥 또는 예문"),
      forms: z.string().describe("기본형·불규칙 변화. 필요 없으면 빈 문자열"),
    }),
  ),
  extraVocabulary: z
    .array(
      z.object({
        word: z.string(),
        partOfSpeech: z.string(),
        meaning: z.string(),
        note: z.string(),
      }),
    )
    .describe("기사에 없는 관련 단어('추가 학습'). 없으면 빈 배열"),
  phrases: z.array(
    z.object({
      expression: z.string(),
      type: z.enum(["구동사", "숙어", "연어", "기타"]),
      meaning: z.string(),
      context: z.string().describe("기사 속 의미"),
    }),
  ),
  examples: z.array(
    z.object({
      expression: z.string(),
      english: z.string().describe("AI 가 만든 영어 예문"),
      korean: z.string(),
    }),
  ),
  warnings: z.array(z.string()).describe("판독 불가, 기사 일부 누락, 불확실한 부분 등 경고"),
  source: z.object({
    publication: z.string().nullable(),
    publicationDate: z.string().nullable(),
    author: z.string().nullable(),
    completeness: z.enum(["complete", "partial", "unknown"]),
  }),
  category: z.enum(CATEGORIES),
  recognizedText: z
    .string()
    .describe("사진에서 읽은 이 기사의 영어 원문 전체(읽기 순서대로). 읽지 못한 곳은 [판독 불가]"),
});

export type Expression = z.infer<typeof ExpressionSchema>;
export type Analysis = z.infer<typeof AnalysisSchema>;

export const DetectSchema = z.object({
  articles: z.array(
    z.object({
      headline: z.string().describe("기사 대제목 영어 원문"),
      headlineKo: z.string().describe("대제목 한국어 번역"),
      summaryKo: z.string().describe("무슨 기사인지 한국어 한 문장"),
      location: z.string().describe("사진 속 위치 설명 (예: 사진 1 왼쪽 위)"),
      completeness: z.enum(["complete", "partial", "unknown"]),
    }),
  ),
  warnings: z.array(z.string()),
});

export type Detection = z.infer<typeof DetectSchema>;
export type DetectedArticle = Detection["articles"][number];

/* ── 저장 데이터 ───────────────────────────────────────────────── */

export interface QaMessage {
  role: "user" | "assistant";
  content: string;
  at: string;
}

export interface ArticleRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  title: string;
  category: string;
  favorite: boolean;
  memo: string;
  /** IndexedDB images 저장소의 키 (원본 사진 참조) */
  imageIds: string[];
  analysis: Analysis;
  qa: QaMessage[];
  model: string;
}

export interface WordRecord {
  id: string;
  articleId: string;
  kind: "word" | "phrase";
  word: string;
  partOfSpeech: string;
  meaning: string;
  context: string;
  favorite: boolean;
  learned: boolean;
  createdAt: string;
}

export const CLAIM_LABEL: Record<Analysis["claims"][number]["kind"], string> = {
  confirmed_fact: "확인된 사실",
  claim: "주장",
  anonymous_source: "익명 관계자 증언",
  allegation: "의혹",
};

export const COMPLETENESS_LABEL: Record<Analysis["source"]["completeness"], string> = {
  complete: "기사 전체 확인",
  partial: "기사 일부 누락",
  unknown: "전체 여부 불명",
};
