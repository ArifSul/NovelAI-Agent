import fs from "node:fs";
import path from "node:path";

// Kekuatan dan fidelity reference (Precise Reference / Director Reference).
//
// `--ref-strength` / `--ref-fidelity` adalah nilai global untuk semua slot.
// Tiap slot bisa ditimpa sendiri lewat `--<slot>-strength` / `--<slot>-fidelity`
// (mis. `--outfit-ref-strength 0.7 --style-ref-strength 0.4`).
// Tanpa timpaan per slot, nilai global yang dipakai.
//
// `--char-ref-same-outfit` adalah checkbox "Prefer same outfit" di web UI V5
// untuk slot karakter (default mati di UI untuk Character Reference):
// bila menyala, outfit yang dipakai karakter di gambar referensi ikut terbawa.
// Di API ini dikodekan lewat base_caption "character_mainoutfit"
// (pemetaan mengikuti implementasi community ComfyUI_RS untuk checkbox V5);
// tanpa flag, caption tetap "character". Hanya V5, hanya slot karakter.
export const DEFAULT_REF_STRENGTH = 0.6;
export const DEFAULT_REF_FIDELITY = 0.5;
// API V5 hanya menerima fidelity 1 (director_reference_secondary_strength_values
// harus 0); nilai lain ditolak dengan 400.
export const V5_REF_FIDELITY = 1;

export const REFERENCE_SLOTS = [
  ["char-ref", "character"],
  ["style-ref", "style"],
  ["outfit-ref", "outfit"],
];

export const REFERENCE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);

export function isV5Model(model) {
  return /^nai-diffusion-5/.test(String(model || ""));
}

export function defaultFidelityForModel(model) {
  return isV5Model(model) ? V5_REF_FIDELITY : DEFAULT_REF_FIDELITY;
}

function readNumberFlag(flags, name, fallback) {
  const value = flags[name];
  if (value === undefined) return fallback;
  if (value === true) throw new Error(`Opsi --${name} butuh nilai.`);
  const parsed = Number.parseFloat(String(value));
  if (!Number.isFinite(parsed)) {
    throw new Error(`Nilai --${name} harus angka, bukan "${value}".`);
  }
  return parsed;
}

function readEnvNumber(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const normalized = raw.trim().replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) throw new Error(`Nilai ${name} di .env harus angka.`);
  return parsed;
}

function checkRange(name, value) {
  if (value < 0 || value > 1) throw new Error(`--${name} harus antara 0 dan 1.`);
}

function readBoolFlag(flags, name) {
  const value = flags[name];
  if (value === undefined || value === "false") return false;
  if (value === true || value === "true") return true;
  throw new Error(`Nilai --${name} harus "true" atau "false", bukan "${value}".`);
}

function loadReferenceImage(value, flagName) {
  const file = path.resolve(process.cwd(), String(value));
  if (!fs.existsSync(file)) throw new Error(`File reference --${flagName} tidak ditemukan: ${file}`);
  const ext = path.extname(file).toLowerCase();
  if (!REFERENCE_EXTENSIONS.has(ext)) {
    throw new Error(`File reference --${flagName} harus gambar (${[...REFERENCE_EXTENSIONS].join(", ")}): ${file}`);
  }
  return fs.readFileSync(file).toString("base64");
}

// Selesaikan daftar reference dari flags CLI untuk satu perintah `image`.
// `model` dipakai untuk menentukan default fidelity (V5 → 1, selain itu 0.5)
// dan untuk menolak lebih awal fidelity yang pasti ditolak API V5.
export function resolveReferences(flags, model) {
  const defaultStrength = readNumberFlag(
    flags,
    "ref-strength",
    readEnvNumber("NOVELAI_REF_STRENGTH", DEFAULT_REF_STRENGTH),
  );
  const defaultFidelity = readNumberFlag(
    flags,
    "ref-fidelity",
    readEnvNumber("NOVELAI_REF_FIDELITY", defaultFidelityForModel(model)),
  );
  checkRange("ref-strength", defaultStrength);
  checkRange("ref-fidelity", defaultFidelity);

  // Prefer same outfit: hanya slot karakter, hanya model V5.
  const sameOutfit = readBoolFlag(flags, "char-ref-same-outfit");
  if (sameOutfit && flags["char-ref"] === undefined) {
    throw new Error("Opsi --char-ref-same-outfit butuh --char-ref.");
  }
  if (sameOutfit && !isV5Model(model)) {
    throw new Error(`Prefer same outfit hanya didukung model V5 (model yang dipakai: ${model}).`);
  }

  const references = [];
  for (const [flagName, type] of REFERENCE_SLOTS) {
    const value = flags[flagName];
    if (value === undefined) continue;
    if (value === true) throw new Error(`Opsi --${flagName} butuh path file.`);
    const strength = readNumberFlag(flags, `${flagName}-strength`, defaultStrength);
    const fidelity = readNumberFlag(flags, `${flagName}-fidelity`, defaultFidelity);
    checkRange(`${flagName}-strength`, strength);
    checkRange(`${flagName}-fidelity`, fidelity);
    if (isV5Model(model) && fidelity !== 1) {
      throw new Error(
        `Model ${model} hanya mendukung fidelity 1 untuk reference (slot ${type} memakai ${fidelity}); API menolak nilai lain.`,
      );
    }
    references.push({
      image: loadReferenceImage(value, flagName),
      type,
      strength,
      fidelity,
      sameOutfit: type === "character" && sameOutfit,
    });
  }
  return references;
}
