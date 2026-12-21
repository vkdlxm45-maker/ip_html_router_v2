import { manageImages, publicImage } from "./images";
import ipaddr from "ipaddr.js";
import panel from "./panel.html";
type Env = { IMAGES: R2Bucket; DB: D1Database; ADMIN_PASSWORD: string };
type Rule = {
  id: string;
  name: string;
  ips: string;
  priority: number;
  enabled: number;
  content: string;
  logging: number;
};
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
const html = (body: string, extra = {}) =>
  new Response(body, {
    headers: {
      ...headers,
      "Content-Type": "text/html; charset=utf-8",
      ...extra,
    },
  });
const json = (data: unknown) => Response.json(data, { headers });
const error = (status = 400) => new Response(null, { status, headers });
const order = " ORDER BY id='default',priority,id";
function network(value: string) {
  if (value.includes("*")) {
    const parts = value.split(".");
    const prefix = parts.indexOf("*");
    if (
      parts.length !== 4 ||
      prefix < 1 ||
      parts.slice(prefix).some((part) => part !== "*") ||
      parts
        .slice(0, prefix)
        .some(
          (part) => !/^(0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255,
        )
    )
      throw new Error("잘못된 IPv4 대역");
    value = value.replaceAll("*", "0") + "/" + prefix * 8;
  }
  const [addr, bits] = value.includes("/")
    ? ipaddr.parseCIDR(value)
    : ([ipaddr.parse(value), value.includes(":") ? 128 : 32] as const);
  if (addr.kind() === "ipv6" && (addr as ipaddr.IPv6).isIPv4MappedAddress()) {
    if (bits < 96) throw Error();
    return [(addr as ipaddr.IPv6).toIPv4Address(), bits - 96] as const;
  }
  return [addr, bits] as const;
}
function matches(ip: string, ips: string) {
  if (!ipaddr.isValid(ip)) return false;
  const client = ipaddr.process(ip);
  return ips.split("\n").some((value) => {
    const [addr, bits] = network(value);
    return client.kind() === addr.kind() && client.match(addr, bits);
  });
}
async function admin(req: Request, u: URL, env: Env) {
  const db = env.DB,
    p = u.pathname.slice("/manage".length) || "/",
    q = (s: string) => db.prepare(s);
  if (!env.ADMIN_PASSWORD) return error(503);
  const expected = "Basic " + btoa("admin:" + env.ADMIN_PASSWORD);
  const hash = (s: string) =>
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  if (
    !crypto.subtle.timingSafeEqual(
      await hash(expected),
      await hash(req.headers.get("authorization") || ""),
    )
  )
    return new Response(null, {
      status: 401,
      headers: { ...headers, "WWW-Authenticate": 'Basic realm="Router"' },
    });
  if (p === "/images") return manageImages(req, u, env.IMAGES);
  if (req.method === "GET") {
    if (p === "/")
      return html(panel, {
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'",
      });
    if (p === "/rules")
      return json((await q("SELECT * FROM rules" + order).all()).results);
    if (p === "/settings")
      return json(await q("SELECT * FROM settings").first());
    if (p === "/logs") {
      const ip = u.searchParams.get("ip") || "";
      const before =
        Number(u.searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
      return json(
        (
          await q(
            "SELECT * FROM logs WHERE id<?" +
              (ip ? " AND ip=?" : "") +
              " ORDER BY id DESC LIMIT 51",
          )
            .bind(before, ...(ip ? [ip] : []))
            .all()
        ).results,
      );
    }
    if (p === "/content" || p === "/preview") {
      const body = await q("SELECT html FROM contents WHERE id=?")
        .bind(u.searchParams.get("id"))
        .first<string>("html");
      if (body === null) return error(404);
      return p === "/content"
        ? json(body)
        : html(body, {
            "Content-Security-Policy":
              "sandbox; default-src 'none'; img-src data: 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
          });
    }
    return error(404);
  }
  if (
    req.method !== "POST" ||
    req.headers.get("origin") !== u.origin ||
    req.headers.get("content-type") !== "application/json"
  )
    return error(403);
  const b = await req
    .json<
      Partial<Rule> & {
        html?: string;
        image_domain?: string;
        days?: number;
        max_logs?: number;
        ids?: number[];
        all?: boolean;
      }
    >()
    .catch(() => null);
  if (!b) return error();
  if (p === "/image-domain") {
    if (typeof b.image_domain !== "string") return error();
    const domain = b.image_domain
      .trim()
      .toLowerCase()
      .replace(/^https:\/\//, "")
      .replace(/\/$/, "");
    if (
      b.image_domain.trim() &&
      (domain.length > 253 ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
          domain,
        ))
    )
      return error();
    await q("UPDATE settings SET image_domain=? WHERE id=1").bind(domain).run();
    return json({ image_domain: domain });
  }
  if (p === "/rules") {
    const id = b.id || crypto.randomUUID(),
      base = id === "default";
    if (
      !b.name?.trim() ||
      !b.html?.trim() ||
      new TextEncoder().encode(b.html).length > 1000000 ||
      !Number.isSafeInteger(b.priority)
    )
      return error();
    const ips = base ? [] : (b.ips || "").split(/[\s,]+/).filter(Boolean);
    if (!base && !ips.length) return error();
    try {
      ips.forEach(network);
    } catch {
      return error();
    }
    const version = crypto.randomUUID();
    await db.batch([
      q("INSERT INTO contents VALUES(?,?)").bind(version, b.html),
      q(
        "INSERT INTO rules VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,ips=excluded.ips,priority=excluded.priority,enabled=excluded.enabled,content=excluded.content",
      ).bind(
        id,
        b.name.trim(),
        ips.join("\n"),
        b.priority,
        base || b.enabled ? 1 : 0,
        version,
      ),
    ]);
  } else if (p === "/remove" && b.id && b.id !== "default") {
    await q("DELETE FROM rules WHERE id=?").bind(b.id).run();
  } else if (
    p === "/settings" &&
    b.days &&
    Number.isInteger(b.days) &&
    b.days >= 1 &&
    b.days <= 365 &&
    typeof b.max_logs === "number" &&
    Number.isInteger(b.max_logs) &&
    b.max_logs >= 1 &&
    b.max_logs <= 1000000
  ) {
    await q("UPDATE settings SET logging=?,days=?,max_logs=?")
      .bind(b.logging ? 1 : 0, b.days, b.max_logs)
      .run();
  } else if (p === "/delete" && b.all === true) {
    await q("DELETE FROM logs").run();
  } else if (
    p === "/delete" &&
    Array.isArray(b.ids) &&
    b.ids.length &&
    b.ids.length <= 50 &&
    b.ids.every(Number.isSafeInteger)
  ) {
    await q(
      "DELETE FROM logs WHERE id IN (" + b.ids.map(() => "?").join(",") + ")",
    )
      .bind(...b.ids)
      .run();
  } else return error();
  return json(true);
}
export default {
  async fetch(req, env, ctx) {
    try {
      const u = new URL(req.url);
      if (u.pathname === "/manager")
        return Response.redirect(new URL("/manage", u).href, 302);
      if (u.pathname === "/manage" || u.pathname.startsWith("/manage/"))
        return await admin(req, u, env);
      if (!["GET", "HEAD"].includes(req.method)) return error(405);
      if (u.pathname.startsWith("/images/"))
        return await publicImage(
          env.IMAGES,
          u.pathname.slice(8),
          req.method === "HEAD",
        );
      const ip = req.headers.get("CF-Connecting-IP") || "";
      const db = env.DB;
      const rows = await db
        .prepare(
          "SELECT rules.*,(SELECT logging FROM settings) logging FROM rules WHERE enabled=1" +
            order,
        )
        .all<Rule>();
      const rule = rows.results.find(
        (r) => r.id === "default" || matches(ip, r.ips),
      );
      if (!rule) return error(503);
      const body = await db
        .prepare("SELECT html FROM contents WHERE id=?")
        .bind(rule.content)
        .first<string>("html");
      if (body === null) return error(503);
      if (rule.logging)
        ctx.waitUntil(
          db
            .prepare(
              "INSERT INTO logs(ts,ip,url,ua,label,status,content) VALUES(?,?,?,?,?,200,?)",
            )
            .bind(
              Date.now(),
              ip,
              (u.origin + u.pathname).slice(0, 2048),
              req.headers.get("user-agent")?.slice(0, 512) || "",
              rule.name,
              rule.content,
            )
            .run()
            .catch(() => console.error("로그 저장 실패")),
        );
      // Keep visitor scripts in an opaque origin, separate from the admin API.
      return html(req.method === "HEAD" ? "" : body, {
        "Content-Security-Policy":
          "sandbox allow-scripts allow-forms allow-popups allow-top-navigation-by-user-activation",
      });
    } catch (e) {
      console.error(e instanceof Error ? e.name : "처리 오류");
      return error(503);
    }
  },
  async scheduled(_, env) {
    const db = env.DB;
    await db.batch([
      db
        .prepare(
          // Both limits remove a prefix of the same oldest-first ordering.
          `DELETE FROM logs WHERE id IN (
            SELECT id FROM logs ORDER BY ts, id
            LIMIT MIN(20000, MAX(
              (SELECT COUNT(*) FROM logs WHERE ts < ? - (SELECT days FROM settings)*86400000),
              (SELECT COUNT(*) FROM logs) - (SELECT max_logs FROM settings)
            ))
          )`,
        )
        .bind(Date.now()),
      db.prepare(
        "DELETE FROM contents WHERE NOT EXISTS(SELECT 1 FROM rules WHERE content=contents.id) AND NOT EXISTS(SELECT 1 FROM logs WHERE content=contents.id)",
      ),
    ]);
  },
} satisfies ExportedHandler<Env>;
