"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { applyTheme, readTheme } from "./hooks";

const TABS = [
  { href: "/", label: "홈", d: "M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10" },
  { href: "/library", label: "보관함", d: "M4 5h16v14H4zM4 9.5h16M9 5v14" },
  { href: "/vocab", label: "단어장", d: "M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8h6" },
  { href: "/settings", label: "설정", d: "M4 7h10M18 7h2M4 17h2M10 17h10M14 4.5v5M6 14.5v5" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  useEffect(() => {
    // 시스템 테마를 따르는 경우 OS 설정이 바뀌면 바로 반영한다.
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => readTheme() === "system" && applyTheme("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    // 앱 화면을 기기에 캐시해 다음 실행부터 바로 뜨게 한다(개발 모드에서는 끈다).
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  const active = (href: string) => (href === "/" ? path === "/" || path.startsWith("/new") : path.startsWith(href));
  return (
    <>
      <div className="shell">
        <header className="topbar no-print">
          <Link href="/" className="brand">
            The Daily Read<small>영어 신문 읽기</small>
          </Link>
        </header>
        <main>{children}</main>
      </div>
      <div className="tabbar">
        <nav aria-label="주 메뉴">
          {TABS.map((t) => (
            <Link key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d={t.d} />
              </svg>
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
    </>
  );
}
