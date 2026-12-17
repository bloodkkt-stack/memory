import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "영어 신문 읽기",
    short_name: "신문 읽기",
    description: "영어 신문 사진으로 번역·해설·단어장을 만드는 개인 학습 앱",
    lang: "ko",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f4ee",
    theme_color: "#1d4f7a",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
