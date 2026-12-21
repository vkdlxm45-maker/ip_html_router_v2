const keyPattern = /^\d{13}-[a-f0-9-]{36}\.webp$/;
const limit = 5 * 1024 * 1024;
const fail = (status: number) => new Response(null, { status });
export async function publicImage(
  bucket: R2Bucket,
  key: string,
  head: boolean,
) {
  if (!keyPattern.test(key)) return fail(404);
  const obj = await bucket.get(key);
  if (!obj) return fail(404);
  return new Response(head ? null : obj.body, {
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(obj.size),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=0, must-revalidate",
      ETag: obj.httpEtag,
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
export async function manageImages(req: Request, u: URL, bucket: R2Bucket) {
  const json = (x: unknown) =>
    Response.json(x, { headers: { "Cache-Control": "no-store" } });
  if (req.method === "GET") {
    const page = await bucket.list({
      limit: 48,
      cursor: u.searchParams.get("cursor") || undefined,
      include: ["customMetadata"],
    });
    return json({
      items: page.objects
        .filter((o) => keyPattern.test(o.key))
        .map((o) => ({
          key: o.key,
          name: o.customMetadata?.name || o.key,
          size: o.size,
        })),
      cursor: page.truncated ? page.cursor : null,
    });
  }
  if (req.headers.get("origin") !== u.origin) return fail(403);
  if (req.method === "DELETE") {
    const key = u.searchParams.get("key") || "";
    if (!keyPattern.test(key)) return fail(400);
    await bucket.delete(key);
    return json(true);
  }
  if (req.method !== "POST") return fail(405);
  if (req.headers.get("content-type") !== "image/webp") return fail(415);
  const len = Number(req.headers.get("content-length"));
  if (!len || len > limit) return fail(413);
  const bytes = await req.arrayBuffer();
  const tag = (at: number) =>
    String.fromCharCode(...new Uint8Array(bytes, at, 4));
  if (
    bytes.byteLength !== len ||
    len < 30 ||
    tag(0) !== "RIFF" ||
    tag(8) !== "WEBP" ||
    !["VP8 ", "VP8L", "VP8X"].includes(tag(12)) ||
    new DataView(bytes).getUint32(4, true) !== len - 8
  )
    return fail(415);
  const key = 9999999999999 - Date.now() + "-" + crypto.randomUUID() + ".webp";
  const name = (u.searchParams.get("name") || "image").slice(0, 120);
  await bucket.put(key, bytes, {
    httpMetadata: { contentType: "image/webp" },
    customMetadata: { name },
  });
  return json({ key, size: len });
}
