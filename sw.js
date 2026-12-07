/* ============================================================
   iroironote (myyajuu) Service Worker
   - 方針: Network First（常に最新を取りに行き、取れた分だけキャッシュ更新）
   - つながらない/すごく遅い時だけキャッシュを使うので、デプロイ後の
     「古いキャッシュが残って新機能が動かない」事故は起きない
   - 絶対にキャッシュしないもの:
       /api/ 以下のAPI、Firebase/Firestore/認証（別オリジン）、
       動画・音声（Range付きリクエスト）、POST等のGET以外
   ============================================================ */
const VERSION = "iroironote-2026-12-07-1";
const CACHE = "iroironote-" + VERSION;

const PRECACHE = [
  "/sns.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/apple-touch-icon.png"
];

// キャッシュがある時にネットワークを待つ上限（ミリ秒）。過ぎたらキャッシュで即表示し、裏で更新。
const NET_TIMEOUT_MS = 6000;
// 1ファイルがこれより大きいものはキャッシュしない（Unityの wasm / data など）
const MAX_CACHE_BYTES = 3 * 1024 * 1024;

const SKIP_EXT = /\.(mp4|webm|m4a|mp3|ogg|wav|unityweb|wasm|data|mem|zip|iso)(\?|$)/i;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      await cache.addAll(PRECACHE);
    } catch (_) {}
    // 新しい版をすぐ有効にする（古いSWが残り続けない）
    try { await self.skipWaiting(); } catch (_) {}
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.indexOf("iroironote-") === 0 && k !== CACHE)
          .map((k) => caches.delete(k))
      );
    } catch (_) {}
    try { await self.clients.claim(); } catch (_) {}
  })());
});

function isCacheable(request, url) {
  if (request.method !== "GET") return false;
  // 別オリジン（Firebase, mokori01, gstatic, YouTube 等）は一切触らない
  if (url.origin !== self.location.origin) return false;
  // APIは絶対にキャッシュしない
  if (url.pathname.indexOf("/api/") === 0) return false;
  // 動画・音声のシーク（Range）は素通り
  if (request.headers.has("range")) return false;
  // 大きなメディア・ゲームデータはキャッシュしない
  if (SKIP_EXT.test(url.pathname)) return false;
  const d = request.destination;
  return (
    d === "document" || d === "script" || d === "style" || d === "image" ||
    d === "font" || d === "manifest" || d === "worker" || d === ""
  );
}

async function putSafe(cache, request, response) {
  try {
    const len = Number(response.headers.get("content-length") || 0);
    if (len && len > MAX_CACHE_BYTES) return;
    await cache.put(request, response);
  } catch (_) {}
}

function networkFirst(request, cache, cached) {
  const network = fetch(request).then((res) => {
    if (res && res.ok && res.type === "basic") putSafe(cache, request, res.clone());
    return res;
  });
  if (!cached) return network;
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) { settled = true; resolve(cached); }
    }, NET_TIMEOUT_MS);
    network
      .then((res) => { if (!settled) { settled = true; clearTimeout(timer); resolve(res); } })
      .catch(() => { if (!settled) { settled = true; clearTimeout(timer); resolve(cached); } });
  });
}

function offlinePage() {
  const html =
    '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<title>iroironote</title><style>' +
    'html,body{margin:0;height:100%;background:#000;color:#fff;' +
    'font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans",sans-serif}' +
    '.w{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center}' +
    'p{color:#8b949e;font-size:13px;line-height:1.7;margin:0}' +
    'button{background:#1d9bf0;color:#fff;border:0;border-radius:12px;padding:12px 22px;font-size:15px;font-weight:bold}' +
    '</style></head><body><div class="w">' +
    '<div style="font-size:34px">📶</div>' +
    '<p>いま電波がつながっていません。<br>つながったら、もう一度開いてね。</p>' +
    '<button onclick="location.reload()">再読み込み</button>' +
    '</div></body></html>';
  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
  });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method === "HEAD") return;

  let url;
  try { url = new URL(request.url); } catch (_) { return; }

  // 対象外は完全に素通り（ブラウザの通常動作）
  if (!isCacheable(request, url)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request, { ignoreVary: true });
    try {
      return await networkFirst(request, cache, cached);
    } catch (_) {
      if (cached) return cached;
      if (request.mode === "navigate") return offlinePage();
      return new Response("", { status: 504, statusText: "offline" });
    }
  })());
});
