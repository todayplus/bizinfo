/* 기업마당 공고 대시보드 — 서비스 워커
   · 페이지(index.html): 저장본을 바로 보여 주고 뒤에서 새 버전을 받아 둠(stale-while-revalidate).
     받은 파일의 내용(SHA-256)이 저장본과 다를 때만 화면에 '새 버전' 안내를 보냄 → 새로고침하면 반영.
     안내 상태는 페이지를 새로 열 때마다 초기화(이미 최신 저장본을 보여 주므로).
   · 아이콘·매니페스트: 저장본 우선.
   · 다른 도메인(갱신 워커·기업마당·첨부파일)은 건드리지 않음 — 항상 네트워크로. */
const CACHE = "bizinfo-app-v2";
const PAGE = "./";
const CORE = [PAGE, "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
  "icons/maskable-512.png", "icons/apple-touch-icon.png", "icons/favicon-32.png"];
let fresh = false;   // 지금 열린 페이지보다 새 버전을 받아 두었는지 — 페이지를 열 때마다 초기화

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith("bizinfo-app-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/* 헤더(ETag 등)는 CDN 서버마다 달라질 수 있어 내용 자체를 비교 */
const hash = async r => new Uint8Array(await crypto.subtle.digest("SHA-256", await r.clone().arrayBuffer())).join(",");
async function tell() {
  fresh = true;
  const cs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  cs.forEach(c => c.postMessage({ type: "html-updated" }));
}
self.addEventListener("message", e => {
  if (e.data && e.data.type === "ask" && fresh && e.source) { fresh = false; e.source.postMessage({ type: "html-updated" }); }
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const scope = new URL(self.registration.scope);
  const isPage = req.mode === "navigate" || url.pathname === scope.pathname || url.pathname === scope.pathname + "index.html";

  if (isPage) {
    e.respondWith((async () => {
      fresh = false;   // 새로 여는 페이지는 저장본(=받아 둔 최신본)을 보여 줌
      const c = await caches.open(CACHE);
      const hit = await c.match(PAGE);
      const net = fetch(PAGE, { cache: "no-cache" }).then(async r => {
        if (r.ok) {
          const prev = await c.match(PAGE);   // 화면에 내보낸 hit는 이미 읽혀서 다시 꺼냄
          let changed = false;
          try { changed = !!prev && (await hash(prev)) !== (await hash(r)); } catch (_) {}
          await c.put(PAGE, r.clone());
          if (changed) await tell();
        }
        return r;
      });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      try { return await net; }
      catch (_) {
        return new Response("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>" +
          "<p style='font:15px sans-serif;padding:24px'>오프라인입니다. 인터넷에 연결한 뒤 다시 열어 주세요.</p>",
          { headers: { "Content-Type": "text/html; charset=utf-8" } });
      }
    })());
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok && r.type === "basic") { const cp = r.clone(); caches.open(CACHE).then(c => c.put(req, cp)); }
    return r;
  })));
});
