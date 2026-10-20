import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collect } from "../server/minimed/collect.js";
import { SOURCES } from "../server/minimed/sources.js";

test("refresh preserves raw provenance, marks stale sources and never promotes malformed financial data", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "minimed-collect-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const raw = JSON.parse(
    await readFile(
      new URL("./fixtures/reported-excerpts.json", import.meta.url),
      "utf8",
    ),
  );
  const fetcher = async (url) => ({
    ok: true,
    text: async () => raw[SOURCES.find((s) => s.url === url).id],
  });
  const first = await collect({ fetcher, directory });
  assert.equal(first.sources.length, 11);
  assert.ok(
    first.sources.every((s) => s.hash && s.rawFile && s.status === "ok"),
  );
  const stale = await collect({
    directory,
    previous: first,
    fetcher: async (url) => {
      if (url.includes("api.fda.gov")) throw new Error("FDA timeout");
      return fetcher(url);
    },
  });
  assert.equal(stale.sources.find((s) => s.id === "fda").status, "stale");
  assert.equal(
    stale.sources.find((s) => s.id === "fda").hash,
    first.sources.find((s) => s.id === "fda").hash,
  );
  assert.equal(
    stale.events.find((e) => e.id === "clearance").date,
    "2026-03-12",
  );
  await assert.rejects(
    collect({
      directory,
      previous: stale,
      fetcher: async (url) =>
        url.includes("mdt-20260731")
          ? { ok: true, text: async () => "<html>Malformed report</html>" }
          : fetcher(url),
    }),
    /Required table row/,
  );
  const retained = JSON.parse(
    await readFile(join(directory, "snapshot.json"), "utf8"),
  );
  assert.equal(retained.version, stale.version);
  assert.equal(retained.baseline.revenue, 843);
});
