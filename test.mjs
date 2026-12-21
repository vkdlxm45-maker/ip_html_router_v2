import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { build } from "esbuild";
test("IP 라우팅, 인증, 과거 로그 및 저장 설정", async (t) => {
  const script = (
    await build({
      entryPoints: ["src/index.ts"],
      loader: { ".html": "text" },
      write: false,
      bundle: true,
      format: "esm",
    })
  ).outputFiles[0].text;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: "router",
          script,
          modules: true,
          compatibilityDate: "2026-06-01",
          bindings: { ADMIN_PASSWORD: "test" },
          d1Databases: ["DB"],
          r2Buckets: ["IMAGES"],
        },
      ],
    }),
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  await db.exec(readFileSync("migrations/0001.sql", "utf8").trim());
  await db.exec(readFileSync("migrations/0002.sql", "utf8").trim());
  await db.exec(readFileSync("migrations/0003.sql", "utf8").trim());
  const origin = "https://admin.test";
  const admin = (path, data) =>
    mf.dispatchFetch(origin + "/manage/" + path, {
      headers: {
        origin,
        authorization: "Basic " + btoa("admin:test"),
        "content-type": "application/json",
      },
      method: data ? "POST" : "GET",
      body: JSON.stringify(data),
    });
  const visit = async (ip) => {
    const res = await mf.dispatchFetch("https://admin.test/a?secret=1", {
      headers: { "cf-connecting-ip": ip },
    });
    assert.match(res.headers.get("Content-Security-Policy"), /sandbox/);
    return res.text();
  };
  assert.equal((await mf.dispatchFetch(origin + "/manage/logs")).status, 401);
  assert.equal((await mf.dispatchFetch(origin + "/manage")).status, 401);
  assert.match(await (await admin("")).text(), /IP 라우터/);
  assert.equal((await mf.dispatchFetch(origin + "/manage/images")).status, 401);
  assert.deepEqual((await (await admin("images")).json()).items, []);
  for (const [source, status] of [
    [origin, 415],
    ["https://other.test", 403],
  ]) {
    const res = await mf.dispatchFetch(origin + "/manage/images", {
      method: "POST",
      headers: {
        authorization: "Basic " + btoa("admin:test"),
        origin: source,
        "content-type": "image/webp",
      },
      body: "fake image",
    });
    assert.equal(res.status, status);
  }
  assert.equal(
    (await mf.dispatchFetch(origin + "/images/missing.webp")).status,
    404,
  );
  const rule = {
    name: "테스트",
    ips: "192.0.2.0/24\n2001:db8::/32",
    priority: 1,
    enabled: 1,
    html: "first",
  };
  assert.equal((await admin("rules", { ...rule, ips: "bad" })).status, 400);
  assert.equal((await admin("rules", rule)).status, 200);
  assert.equal(await visit("192.0.2.33"), "first");
  assert.equal(await visit("2001:db8::1"), "first");
  assert.match(await visit("203.0.113.1"), /기본 페이지/);
  const logs = await (await admin("logs")).json();
  assert.equal(logs.length, 3);
  assert.ok(!logs[0].url.includes("secret"));
  const [r] = await (await admin("rules")).json();
  await admin("rules", { ...rule, id: r.id, html: "second" });
  await admin("settings", { logging: 0, days: 7, max_logs: 1 });
  assert.equal(await visit("192.0.2.33"), "second");
  assert.equal((await (await admin("logs")).json()).length, 3);
  assert.equal(
    await (await admin("preview?id=" + logs[1].content)).text(),
    "first",
  );
  await admin("delete", { ids: [logs[0].id] });
  assert.equal((await (await admin("logs")).json()).length, 2);

  for (const max_logs of [0, 1.5, 1000001]) {
    assert.equal(
      (await admin("settings", { logging: 0, days: 7, max_logs })).status,
      400,
    );
  }
  assert.equal((await (await admin("settings")).json()).max_logs, 1);
  const worker = await mf.getWorker("router");
  await worker.scheduled();
  assert.deepEqual(
    (await (await admin("logs")).json()).map((l) => l.id),
    [logs[1].id],
  );
  await db.exec("UPDATE logs SET ts=0");
  await worker.scheduled();
  assert.equal((await (await admin("logs")).json()).length, 0);

  for (const ips of [
    "223.x.x.x",
    "223.*.1.*",
    "256.*.*.*",
    "*.*.*.*",
    "92.*",
  ]) {
    assert.equal((await admin("rules", { ...rule, ips })).status, 400);
  }
  for (const [name, ips] of [
    ["A", "223.*.*.*"],
    ["B", "92.*.*.*"],
    ["C", "211.12.*.*"],
    ["D", "210.12.1.*"],
  ]) {
    assert.equal(
      (await admin("rules", { ...rule, name, ips, html: name })).status,
      200,
    );
  }
  await admin("rules", {
    ...rule,
    id: "default",
    name: "기본",
    html: "fallback",
    priority: -1,
  });
  for (const [ip, expected] of [
    ["223.0.0.0", "A"],
    ["223.255.255.255", "A"],
    ["92.10.1.2", "B"],
    ["211.12.255.255", "C"],
    ["210.12.1.0", "D"],
    ["210.12.2.0", "fallback"],
    ["222.1.1.1", "fallback"],
  ]) {
    assert.equal(await visit(ip), expected);
  }

  for (const image_domain of [
    "https://example.org/test",
    "bad domain",
    "https://example.org@other.com",
  ]) {
    assert.equal((await admin("image-domain", { image_domain })).status, 400);
  }
  for (const [input, expected] of [
    ["https://Cocomostvitamin.help/", "cocomostvitamin.help"],
    ["", ""],
  ]) {
    assert.equal(
      (await admin("image-domain", { image_domain: input })).status,
      200,
    );
    const settings = await (await admin("settings")).json();
    assert.equal(settings.image_domain, expected);
    assert.equal(settings.max_logs, 1);
  }
});
