// Orlune website Worker. Everything is static files, except /video/*: Cloudflare's static file serving always sends
// the whole file, but Safari on iPhone and iPad only plays a video when the server can send it in pieces
// (HTTP Range requests -> 206 Partial Content). So video requests come here and get proper ranges.
// https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/#range-requests

interface Env {
	ASSETS: Fetcher;
}

function parseRange(header: string, size: number): { start: number; end: number } | null | "bad" {
	const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
	if (!m || (m[1] === "" && m[2] === "")) return "bad"; // multiple ranges or junk: not supported
	let start: number, end: number;
	if (m[1] === "") {
		// "bytes=-500": the last 500 bytes
		const n = Number(m[2]);
		if (n === 0) return "bad";
		start = Math.max(0, size - n);
		end = size - 1;
	} else {
		start = Number(m[1]);
		end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
	}
	if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return "bad";
	return { start, end };
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);
		// one address for the site: www.getorlune.one and the workers.dev address both go to getorlune.one
		if (url.hostname.startsWith("www.") || url.hostname.endsWith(".workers.dev")) {
			url.protocol = "https:";
			url.hostname = "getorlune.one";
			url.port = "";
			return Response.redirect(url.toString(), 301);
		}
		if (!url.pathname.startsWith("/video/") || (request.method !== "GET" && request.method !== "HEAD")) {
			return env.ASSETS.fetch(request);
		}
		// fetch the whole file from the static files (no Range header, so we get the full body and its length)
		const asset = await env.ASSETS.fetch(new Request(url.toString(), { method: "GET" }));
		if (!asset.ok || !asset.body) return asset;

		const range = request.headers.get("Range");
		const headers = new Headers(asset.headers);
		headers.set("Accept-Ranges", "bytes");
		headers.delete("Content-Encoding");

		if (!range) {
			if (request.method === "HEAD") return new Response(null, { status: 200, headers });
			return new Response(asset.body, { status: 200, headers });
		}
		const buf = await asset.arrayBuffer(); // the launch video is a few MB, well inside a Worker's memory
		const size = buf.byteLength;
		const r = parseRange(range, size);
		if (r === "bad" || r === null) {
			return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" } });
		}
		headers.set("Content-Range", `bytes ${r.start}-${r.end}/${size}`);
		headers.set("Content-Length", String(r.end - r.start + 1));
		return new Response(request.method === "HEAD" ? null : buf.slice(r.start, r.end + 1), { status: 206, headers });
	},
} satisfies ExportedHandler<Env>;
