import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildReferenceParams } from "../src/client.js";
import { resolveReferences } from "../src/references.js";

const fakeImage = (label) => Buffer.from(label).toString("base64");

// File gambar 1x1 untuk resolveReferences (hanya dibaca lalu di-base64).
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nai-refs-"));
const onePxPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const refFile = (name) => {
  const file = path.join(tmpDir, name);
  fs.writeFileSync(file, onePxPng);
  return file;
};
const styleRef = refFile("style.png");
const outfitRef = refFile("outfit.png");
const charRef = refFile("char.png");

after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

// Env global jangan bocor ke test ini.
delete process.env.NOVELAI_REF_STRENGTH;
delete process.env.NOVELAI_REF_FIDELITY;

test("buildReferenceParams tanpa reference menghasilkan objek kosong", () => {
  assert.deepEqual(buildReferenceParams([]), {});
  assert.deepEqual(buildReferenceParams(), {});
});

test("buildReferenceParams satu reference karakter", () => {
  const params = buildReferenceParams([
    { image: fakeImage("akito"), type: "character", strength: 0.6, fidelity: 0.5 },
  ]);
  assert.deepEqual(params.director_reference_images, [fakeImage("akito")]);
  assert.deepEqual(params.director_reference_descriptions, [
    { caption: { base_caption: "character", char_captions: [] }, legacy_uc: false },
  ]);
  assert.deepEqual(params.director_reference_strength_values, [0.6]);
  assert.deepEqual(params.director_reference_secondary_strength_values, [0.5]);
  assert.deepEqual(params.director_reference_information_extracted, [1.0]);
});

test("buildReferenceParams tiga slot menjaga urutan dan hitung secondary dari fidelity", () => {
  const params = buildReferenceParams([
    { image: fakeImage("a"), type: "character", strength: 0.56, fidelity: 0.75 },
    { image: fakeImage("b"), type: "style", strength: 0.4, fidelity: 0.75 },
    { image: fakeImage("c"), type: "outfit", strength: 0.6, fidelity: 0.5 },
  ]);
  assert.deepEqual(
    params.director_reference_descriptions.map((d) => d.caption.base_caption),
    ["character", "style", "outfit"],
  );
  assert.deepEqual(params.director_reference_strength_values, [0.56, 0.4, 0.6]);
  assert.deepEqual(params.director_reference_secondary_strength_values, [0.25, 0.25, 0.5]);
  assert.deepEqual(params.director_reference_information_extracted, [1.0, 1.0, 1.0]);
  assert.equal(params.director_reference_images.length, 3);
});

test("resolveReferences memakai strength/fidelity per slot, fallback ke global", () => {
  const refs = resolveReferences(
    {
      "style-ref": styleRef,
      "outfit-ref": outfitRef,
      "ref-strength": "0.6",
      "ref-fidelity": "1",
      "style-ref-strength": "0.4",
      "outfit-ref-strength": "0.7",
    },
    "nai-diffusion-5-full",
  );
  // Urutan mengikuti REFERENCE_SLOTS: character, style, outfit.
  assert.deepEqual(
    refs.map((r) => [r.type, r.strength, r.fidelity]),
    [
      ["style", 0.4, 1],
      ["outfit", 0.7, 1],
    ],
  );
  assert.equal(refs[0].image, onePxPng.toString("base64"));
});

test("resolveReferences default fidelity 1 untuk V5, 0.5 untuk non-V5", () => {
  const v5 = resolveReferences({ "outfit-ref": outfitRef }, "nai-diffusion-5-full");
  assert.equal(v5[0].fidelity, 1);
  const v45 = resolveReferences({ "outfit-ref": outfitRef }, "nai-diffusion-4-5-full");
  assert.equal(v45[0].fidelity, 0.5);
});

test("resolveReferences menolak fidelity bukan 1 untuk V5", () => {
  assert.throws(
    () =>
      resolveReferences(
        { "outfit-ref": outfitRef, "ref-fidelity": "0.5" },
        "nai-diffusion-5-full",
      ),
    /fidelity 1/,
  );
  assert.throws(
    () =>
      resolveReferences(
        { "outfit-ref": outfitRef, "outfit-ref-fidelity": "0.5" },
        "nai-diffusion-5-full",
      ),
    /fidelity 1/,
  );
});

test("resolveReferences menolak strength per slot di luar 0-1", () => {
  assert.throws(
    () =>
      resolveReferences(
        { "outfit-ref": outfitRef, "outfit-ref-strength": "1.5", "ref-fidelity": "1" },
        "nai-diffusion-5-full",
      ),
    /antara 0 dan 1/,
  );
});

test("resolveReferences tanpa timpaan memakai global untuk semua slot", () => {
  const refs = resolveReferences(
    {
      "char-ref": charRef,
      "style-ref": styleRef,
      "outfit-ref": outfitRef,
      "ref-strength": "0.56",
      "ref-fidelity": "1",
    },
    "nai-diffusion-5-full",
  );
  assert.deepEqual(
    refs.map((r) => [r.type, r.strength, r.fidelity]),
    [
      ["character", 0.56, 1],
      ["style", 0.56, 1],
      ["outfit", 0.56, 1],
    ],
  );
});

test("buildReferenceParams karakter + sameOutfit memakai caption character_mainoutfit", () => {
  const params = buildReferenceParams([
    { image: fakeImage("a"), type: "character", strength: 0.6, fidelity: 1, sameOutfit: true },
    { image: fakeImage("b"), type: "character", strength: 0.6, fidelity: 1, sameOutfit: false },
    { image: fakeImage("c"), type: "style", strength: 0.4, fidelity: 1, sameOutfit: true },
  ]);
  assert.deepEqual(
    params.director_reference_descriptions.map((d) => d.caption.base_caption),
    ["character_mainoutfit", "character", "style"],
  );
});

test("resolveReferences --char-ref-same-outfit hanya untuk slot karakter di V5", () => {
  const on = resolveReferences(
    { "char-ref": charRef, "char-ref-same-outfit": true },
    "nai-diffusion-5-full",
  );
  assert.equal(on.length, 1);
  assert.equal(on[0].sameOutfit, true);

  const off = resolveReferences({ "char-ref": charRef }, "nai-diffusion-5-full");
  assert.equal(off[0].sameOutfit, false);

  const offString = resolveReferences(
    { "char-ref": charRef, "char-ref-same-outfit": "false" },
    "nai-diffusion-5-full",
  );
  assert.equal(offString[0].sameOutfit, false);
});

test("resolveReferences menolak same-outfit tanpa char-ref atau di luar V5", () => {
  assert.throws(
    () =>
      resolveReferences(
        { "style-ref": styleRef, "char-ref-same-outfit": true },
        "nai-diffusion-5-full",
      ),
    /butuh --char-ref/,
  );
  assert.throws(
    () =>
      resolveReferences(
        { "char-ref": charRef, "char-ref-same-outfit": true },
        "nai-diffusion-4-5-full",
      ),
    /hanya didukung model V5/,
  );
});
