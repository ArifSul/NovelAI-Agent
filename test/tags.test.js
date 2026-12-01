import { test } from "node:test";
import assert from "node:assert/strict";

const flattenTags = (value) => {
  if (value === undefined || value === null) return [];
  const source = Array.isArray(value) ? value.join(",") : String(value);
  return source
    .split(",")
    .map((tag) => tag.trim().toLowerCase().replace(/\s+/g, " "))
    .filter(Boolean);
};

const dedupeTags = (tags) => {
  const seen = new Set();
  const out = [];
  for (const tag of tags) {
    if (seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
};

test("flattenTags memecah koma dan menormalkan", () => {
  assert.deepEqual(flattenTags("1girl,  Solo ,,Playing  Guitar"), [
    "1girl",
    "solo",
    "playing guitar",
  ]);
});

test("dedupeTags membuang duplikat tapi menjaga urutan", () => {
  assert.deepEqual(dedupeTags(["a", "b", "a", "c", "b"]), ["a", "b", "c"]);
});
