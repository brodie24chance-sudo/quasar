// Pages Function for orlune.pages.dev: serve /video/* in pieces (HTTP Range -> 206), because Safari on iPhone and iPad
// only plays a video when the server can do that, and Pages' static file serving always sends the whole file.
// Same logic as the Worker in ../../src/index.ts, which serves getorlune.one.

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start, end;
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0) return null;
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return null;
  return { start, end };
}

export async function onRequest({ request, env }) {
  if (request.method !== "GET" && request.method !== "HEAD") return env.ASSETS.fetch(request);
  const asset = await env.ASSETS.fetch(new Request(request.url, { method: "GET" }));
  if (!asset.ok || !asset.body) return asset;
  const headers = new Headers(asset.headers);
  headers.set("Accept-Ranges", "bytes");
  headers.delete("Content-Encoding");
  const range = request.headers.get("Range");
  if (!range) return new Response(request.method === "HEAD" ? null : asset.body, { status: 200, headers });
  const buf = await asset.arrayBuffer();
  const size = buf.byteLength, r = parseRange(range, size);
  if (!r) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" } });
  headers.set("Content-Range", `bytes ${r.start}-${r.end}/${size}`);
  headers.set("Content-Length", String(r.end - r.start + 1));
  return new Response(request.method === "HEAD" ? null : buf.slice(r.start, r.end + 1), { status: 206, headers });
}
