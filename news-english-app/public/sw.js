// 앱 화면(HTML·JS·CSS·아이콘)을 기기에 캐시해 두 번째 실행부터 네트워크를 기다리지 않고 바로 띄운다.
// AI 요청(/api/*)과 학습 기록(IndexedDB)은 건드리지 않는다.
const CACHE = "nea-shell-v1";
const PAGES = ["/", "/new", "/article", "/library", "/vocab", "/settings"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.all(PAGES.map((p) => fetch(p, { credentials: "same-origin" }).then((r) => r.ok && cache.put(p, r)).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("nea-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  // 오래된 빌드의 파일이 쌓이지 않게 한다.
  for (const k of keys.slice(0, Math.max(0, keys.length - 250))) await cache.delete(k);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname === "/sw.js") return;

  // 페이지 이동은 경로만으로 캐시한다(/article?id=… 는 모두 같은 HTML).
  const key = req.mode === "navigate" ? url.pathname : req;
  const immutable = url.pathname.startsWith("/_next/static/");

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(key);
      const refresh = () =>
        fetch(req).then((res) => {
          if (res.ok && res.type === "basic") {
            cache.put(key, res.clone()).then(() => trim(cache));
          }
          return res;
        });
      if (hit) {
        // 이름에 해시가 들어간 파일은 바뀌지 않으므로 그대로 쓰고, 나머지는 캐시로 먼저 띄운 뒤 뒤에서 새로 받아 둔다.
        if (!immutable) event.waitUntil(refresh().catch(() => {}));
        return hit;
      }
      return refresh();
    }),
  );
});
