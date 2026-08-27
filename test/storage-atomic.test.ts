/**
 * Concurrent writes to one file must never tear it. The atomic-card path
 * records a question and its answer back to back, each firing an unawaited
 * progress save — before serialization, two racing fs.writeFile calls could
 * interleave truncate-and-write and leave one document's body wearing
 * another's tail (observed live on favorite_media.session.json).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NodeStorage } from "../src/node-storage.ts";

test("racing writes serialize: the file always holds the last complete document", async () => {
  const store = new NodeStorage(mkdtempSync(join(tmpdir(), "cc-storage-")));
  // Wildly different sizes maximize the tear window a truncate race leaves.
  const docs = Array.from({ length: 12 }, (_, i) =>
    JSON.stringify({ n: i, pad: "x".repeat(((i * 7919) % 11) * 400) }));
  await Promise.all(docs.map((d) => store.write("session.json", d)));
  const back = await store.read("session.json");
  assert.ok(back !== null);
  const parsed = JSON.parse(back!) as { n: number };
  assert.equal(parsed.n, docs.length - 1, "the last queued write wins, whole");
});

test("a burst of unawaited writes still converges to the final document", async () => {
  const store = new NodeStorage(mkdtempSync(join(tmpdir(), "cc-storage-")));
  for (let i = 0; i < 8; i++) void store.write("s.json", JSON.stringify({ i, pad: "y".repeat(i * 900) }));
  await store.write("s.json", JSON.stringify({ i: 8 }));
  const parsed = JSON.parse((await store.read("s.json"))!) as { i: number };
  assert.equal(parsed.i, 8);
});
