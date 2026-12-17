"use client";
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Analysis, ArticleRecord, WordRecord } from "@/lib/schema";

/**
 * 개인용 로컬 저장소(IndexedDB). 모든 기사·단어·원본 사진은 이 브라우저 안에만 저장된다.
 * 서버에는 아무것도 남지 않으므로, 기기를 바꾸거나 브라우저 데이터를 지우기 전에 설정 > 백업을 사용한다.
 */
interface Schema extends DBSchema {
  articles: { key: string; value: ArticleRecord; indexes: { createdAt: string } };
  words: { key: string; value: WordRecord; indexes: { articleId: string } };
  images: { key: string; value: { id: string; blob: Blob } };
  draft: { key: string; value: { id: string; blob: Blob } };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;
function db() {
  dbp ??= openDB<Schema>("news-english-app", 1, {
    upgrade(d) {
      d.createObjectStore("articles", { keyPath: "id" }).createIndex("createdAt", "createdAt");
      d.createObjectStore("words", { keyPath: "id" }).createIndex("articleId", "articleId");
      d.createObjectStore("images", { keyPath: "id" });
      d.createObjectStore("draft", { keyPath: "id" });
    },
  });
  return dbp;
}

export const newId = () =>
  typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const listeners = new Set<() => void>();
export function onDbChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
const changed = () => listeners.forEach((fn) => fn());

export function wordsFromAnalysis(articleId: string, a: Analysis, createdAt: string): WordRecord[] {
  const seen = new Set<string>();
  const out: WordRecord[] = [];
  const add = (kind: WordRecord["kind"], word: string, partOfSpeech: string, meaning: string, context: string) => {
    const key = word.trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ id: newId(), articleId, kind, word: word.trim(), partOfSpeech, meaning, context, favorite: false, learned: false, createdAt });
  };
  for (const v of a.vocabulary) add("word", v.word, v.partOfSpeech, v.meaning, v.context);
  for (const p of a.phrases) add("phrase", p.expression, p.type, p.meaning, p.context);
  return out;
}

export async function saveArticle(input: { analysis: Analysis; images: Blob[]; model: string }): Promise<string> {
  const d = await db();
  const id = newId();
  const now = new Date().toISOString();
  const imageIds = input.images.map(() => newId());
  const tx = d.transaction(["articles", "words", "images"], "readwrite");
  input.images.forEach((blob, i) => void tx.objectStore("images").put({ id: imageIds[i], blob }));
  void tx.objectStore("articles").put({
    id,
    createdAt: now,
    updatedAt: now,
    title: input.analysis.headline.translation || input.analysis.headline.original,
    category: input.analysis.category,
    favorite: false,
    memo: "",
    imageIds,
    analysis: input.analysis,
    qa: [],
    model: input.model,
  });
  for (const w of wordsFromAnalysis(id, input.analysis, now)) void tx.objectStore("words").put(w);
  await tx.done;
  changed();
  return id;
}

export async function listArticles(): Promise<ArticleRecord[]> {
  const all = await (await db()).getAllFromIndex("articles", "createdAt");
  return all.reverse();
}
export const getArticle = async (id: string) => (await db()).get("articles", id);

export async function updateArticle(id: string, patch: Partial<Omit<ArticleRecord, "id" | "createdAt">>) {
  const d = await db();
  const cur = await d.get("articles", id);
  if (!cur) return;
  await d.put("articles", { ...cur, ...patch, updatedAt: new Date().toISOString() });
  changed();
}

export async function deleteArticle(id: string) {
  const d = await db();
  const cur = await d.get("articles", id);
  const tx = d.transaction(["articles", "words", "images"], "readwrite");
  void tx.objectStore("articles").delete(id);
  for (const key of await tx.objectStore("words").index("articleId").getAllKeys(id)) void tx.objectStore("words").delete(key);
  for (const img of cur?.imageIds ?? []) void tx.objectStore("images").delete(img);
  await tx.done;
  changed();
}

/** 원본 사진만 지운다(학습 기록은 유지). */
export async function deleteArticleImages(id: string) {
  const d = await db();
  const cur = await d.get("articles", id);
  if (!cur) return;
  const tx = d.transaction(["articles", "images"], "readwrite");
  for (const img of cur.imageIds) void tx.objectStore("images").delete(img);
  void tx.objectStore("articles").put({ ...cur, imageIds: [], updatedAt: new Date().toISOString() });
  await tx.done;
  changed();
}

export const getImage = async (id: string) => (await (await db()).get("images", id))?.blob;

export const listWords = async () => (await db()).getAll("words");
export const countWords = async () => (await db()).count("words");

export async function updateWord(id: string, patch: Partial<Pick<WordRecord, "favorite" | "learned">>) {
  const d = await db();
  const cur = await d.get("words", id);
  if (!cur) return;
  await d.put("words", { ...cur, ...patch });
  changed();
}
export async function deleteWord(id: string) {
  await (await db()).delete("words", id);
  changed();
}

/* ── 촬영 중인 사진(초안). 카메라에서 돌아올 때 페이지가 새로고침돼도 유지된다. ── */
export async function getDraft(): Promise<{ id: string; blob: Blob }[]> {
  return (await db()).getAll("draft");
}
export async function putDraft(items: { id: string; blob: Blob }[]) {
  const d = await db();
  const tx = d.transaction("draft", "readwrite");
  await tx.store.clear();
  for (const it of items) void tx.store.put(it);
  await tx.done;
}

/* ── 백업 / 복원 / 전체 삭제 ─────────────────────────────────── */
const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

export interface Backup {
  app: "news-english-app";
  version: 1;
  exportedAt: string;
  articles: ArticleRecord[];
  words: WordRecord[];
  images: { id: string; dataUrl: string }[];
}

export async function exportBackup(includeImages: boolean): Promise<Backup> {
  const d = await db();
  const images = includeImages
    ? await Promise.all((await d.getAll("images")).map(async (i) => ({ id: i.id, dataUrl: await blobToDataUrl(i.blob) })))
    : [];
  return {
    app: "news-english-app",
    version: 1,
    exportedAt: new Date().toISOString(),
    articles: await d.getAll("articles"),
    words: await d.getAll("words"),
    images,
  };
}

/** 백업 파일의 내용을 현재 저장소에 합친다(같은 ID 는 덮어씀). 반환값은 가져온 기사 수. */
export async function importBackup(raw: unknown): Promise<number> {
  const b = raw as Partial<Backup>;
  if (b?.app !== "news-english-app" || !Array.isArray(b.articles) || !Array.isArray(b.words))
    throw new Error("이 앱의 백업 파일이 아닙니다.");
  const { AnalysisSchema } = await import("@/lib/schema");
  const articles = b.articles.filter(
    (a) => typeof a?.id === "string" && typeof a.createdAt === "string" && AnalysisSchema.safeParse(a.analysis).success,
  );
  const ids = new Set(articles.map((a) => a.id));
  const blobs = await Promise.all(
    (b.images ?? [])
      .filter((i) => typeof i?.id === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(i.dataUrl ?? ""))
      .map(async (i) => ({ id: i.id, blob: await (await fetch(i.dataUrl)).blob() })),
  );
  const have = new Set(blobs.map((i) => i.id));
  const d = await db();
  const tx = d.transaction(["articles", "words", "images"], "readwrite");
  const known = new Set([...have, ...(await tx.objectStore("images").getAllKeys())]);
  for (const i of blobs) void tx.objectStore("images").put(i);
  for (const a of articles) {
    void tx.objectStore("articles").put({
      ...a,
      title: String(a.title ?? ""),
      category: String(a.category ?? "기타"),
      favorite: Boolean(a.favorite),
      memo: String(a.memo ?? ""),
      qa: Array.isArray(a.qa) ? a.qa : [],
      imageIds: (Array.isArray(a.imageIds) ? a.imageIds : []).filter((x) => known.has(x)),
    });
  }
  for (const w of b.words) if (typeof w?.id === "string" && ids.has(w.articleId)) void tx.objectStore("words").put(w);
  await tx.done;
  changed();
  return articles.length;
}

export async function deleteEverything() {
  const d = await db();
  const tx = d.transaction(["articles", "words", "images", "draft"], "readwrite");
  await Promise.all([
    tx.objectStore("articles").clear(),
    tx.objectStore("words").clear(),
    tx.objectStore("images").clear(),
    tx.objectStore("draft").clear(),
  ]);
  await tx.done;
  changed();
}
