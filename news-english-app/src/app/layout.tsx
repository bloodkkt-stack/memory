import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Shell } from "@/components/Shell";

export const metadata: Metadata = {
  title: "영어 신문 읽기",
  description: "영어 신문 사진으로 번역·해설·단어장을 만드는 개인 학습 앱",
  applicationName: "영어 신문 읽기",
  appleWebApp: { capable: true, title: "신문 읽기", statusBarStyle: "default" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f4ee" },
    { media: "(prefers-color-scheme: dark)", color: "#14161a" },
  ],
};

// 첫 화면이 그려지기 전에 저장된 테마와 글자 크기를 적용한다(깜빡임 방지).
const boot = `try{var t=localStorage.getItem("nea:theme")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light";var f=parseFloat(localStorage.getItem("nea:font")||"1");if(f>=0.85&&f<=1.5)document.documentElement.style.setProperty("--scale",f)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: boot }} />
      </head>
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
