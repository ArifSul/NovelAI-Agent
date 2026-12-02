import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReferenceParams } from "../src/client.js";

const fakeImage = (label) => Buffer.from(label).toString("base64");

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
