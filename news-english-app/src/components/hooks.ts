"use client";
import { useCallback, useEffect, useState } from "react";
import { onDbChange } from "@/lib/client/db";
import { fetchStatus, type Status } from "@/lib/client/api";

/** IndexedDB 조회 결과를 상태로 두고, 저장소가 바뀌면 다시 읽는다. */
export function useLive<T>(load: () => Promise<T>, deps: unknown[] = []): T | undefined {
  const [value, setValue] = useState<T>();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  useEffect(() => {
    let alive = true;
    const go = () => run().then((v) => alive && setValue(v), () => {});
    go();
    const off = onDbChange(go);
    return () => {
      alive = false;
      off();
    };
  }, [run]);
  return value;
}

export function useStatus(): { status: Status | null; error: boolean; reload: () => void } {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState(false);
  const reload = useCallback(() => {
    fetchStatus().then(
      (s) => {
        setStatus(s);
        setError(false);
        sessionStorage.setItem("nea:status", JSON.stringify(s));
      },
      () => setError(true),
    );
  }, []);
  useEffect(() => {
    // 직전에 확인한 상태로 버튼을 먼저 켜 두고, 서버 확인이 끝나면 갱신한다(서버가 최종 판단).
    try {
      const cached = sessionStorage.getItem("nea:status");
      if (cached) setStatus(JSON.parse(cached));
    } catch {
      /* 캐시가 없거나 깨졌으면 서버 응답을 기다린다 */
    }
    reload();
  }, [reload]);
  return { status, error, reload };
}

export type Theme = "system" | "light" | "dark";

export function applyTheme(theme: Theme) {
  localStorage.setItem("nea:theme", theme);
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
export const readTheme = (): Theme => (localStorage.getItem("nea:theme") as Theme) || "system";

export const FONT_STEPS = [0.9, 1, 1.1, 1.2, 1.35];
export function applyFont(scale: number) {
  localStorage.setItem("nea:font", String(scale));
  document.documentElement.style.setProperty("--scale", String(scale));
}
export const readFont = (): number => parseFloat(localStorage.getItem("nea:font") || "1") || 1;

export function download(filename: string, content: string | Blob, type: string) {
  const blob = typeof content === "string" ? new Blob([content], { type }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function useToast(): [string, (msg: string) => void] {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(""), 2400);
    return () => clearTimeout(t);
  }, [msg]);
  return [msg, setMsg];
}

export function useObjectUrl(blob: Blob | undefined | null): string {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) return setUrl("");
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}
