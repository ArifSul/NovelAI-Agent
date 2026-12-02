#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { randomInt } from "node:crypto";
import { spawn } from "node:child_process";
import { loadEnv } from "./env.js";
import { NovelAIClient } from "./client.js";
import { unzip } from "./zip.js";

const VERSION = "0.1.0";
const DEFAULT_MODEL = "glm-4-6";
const DEFAULT_IMAGE_MODEL = "nai-diffusion-5-full";
const DEFAULT_STYLE_FILE = "styles/art-style.txt";
const DEFAULT_SHEET_STYLE_FILE = "styles/sheet-style.txt";
const DEFAULT_OUTPUT_DIR = "output";
const DEFAULT_REF_STRENGTH = 0.6;
const DEFAULT_REF_FIDELITY = 0.5;
const REFERENCE_SLOTS = [
  ["char-ref", "character"],
  ["style-ref", "style"],
  ["outfit-ref", "outfit"],
];
const REFERENCE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const SIZE_PRESETS = {
  portrait: [832, 1216],
  landscape: [1216, 832],
  square: [1024, 1024],
};
const MAX_CONTEXT_CHARS = 20_000;
const SHEET_KINDS = ["combo", "turnaround", "expressions"];
const SHEET_PROMPTS = {
  combo:
    "character sheet, reference sheet, turnaround, front view, side view, back view, full body, standing, and expression sheet, upper body, shoulder-up portraits, neutral expression, gentle smile, laughing, angry, sad, surprised, pout, same character, consistent design, white background, simple background, flat lighting",
  turnaround:
    "character sheet, reference sheet, multiple views, turnaround, front view, side view, back view, full body, standing, arms at sides, same character, consistent design, white background, simple background, flat lighting",
  expressions:
    "expression sheet, character sheet, multiple views, grid layout, upper body, shoulder-up, face focus, neutral expression, gentle smile, laughing, angry, sad, surprised, pout, same character, consistent design, white background, simple background",
};
const SHEET_CONFLICTS = new Set([
  "multiple views",
  "collage",
  "photo collage",
  "polaroid",
  "multiple photos",
  "photo wall",
  "picture frames",
  "project sekai",
  "closed eyes",
]);
const SHEET_CONSISTENCY = "same outfit in every panel, consistent clothes, identical costume, one outfit";
const SHEET_OUTFIT_CONFLICTS = [
  "different outfit",
  "outfit change",
  "multiple outfits",
  "alternate costume",
  "different clothes",
  "varying outfits",
  "costume change",
];
const SHEET_EXTRA_NEGATIVE = [
  ...SHEET_OUTFIT_CONFLICTS,
  "copyright notice",
  "copyright name",
  "copyright text",
  "legal text",
  "credits",
  "studio logo",
  "artist name",
];
const DEFAULT_NEGATIVE_PROMPT =
  "lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry";
const PROMPT_MODES = ["direct", "engineered", "eng"];
const ENGINEER_MODEL = "glm-4-6";
const ENGINEER_SYSTEM = `Kamu adalah prompt engineer khusus NovelAI Diffusion (tag Danbooru).
Ubah deskripsi pengguna menjadi tag Danbooru yang valid dan spesifik.
Balas HANYA JSON valid, tanpa penjelasan, tanpa markdown, dengan skema:
{
  "subject": "1girl, solo",
  "character": "tag nama karakter saja (bila ada), tanpa ciri fisik",
  "action": "pose dan aksi",
  "props": "objek yang dipegang/dipakai",
  "outfit": "pakaian",
  "setting": "latar dan properti lingkungan",
  "camera": "framing dan sudut kamera",
  "lighting": "pencahayaan",
  "mood": "suasana"
}
Aturan:
- Semua nilai berupa tag Danbooru dipisah koma, huruf kecil, bahasa Inggris.
- Jangan mengarang tag yang tidak dikenal Danbooru.
- Jangan menambah tag bertentangan (mis. "open mouth" dan "closed mouth").
- Jangan menambahkan quality/artist/style tag; itu ditangani sistem.
- Untuk karakter, JANGAN menambah tag ciri fisik (rambut, mata, panjang rambut, dsb.) atas
  inisiatif sendiri; NovelAI sudah mengenali penampilan dari nama karakter.
- KECUALI jika pengguna sendiri menyebut ciri fisik/penampilan tertentu (mis. rambut pendek,
  kacamata, ekspresi), pertahankan tag itu apa adanya.`;
const ENGINEER_QUICK_SYSTEM = `Kamu adalah prompt engineer khusus NovelAI Diffusion.
Ubah deskripsi pengguna menjadi SATU baris tag Danbooru yang padat, terurut dari subjek lalu karakter, aksi, pakaian, latar, kamera, cahaya, suasana.
Huruf kecil, bahasa Inggris, hanya tag (dipisah koma), tanpa kalimat, tanpa penjelasan, tanpa quality/artist/style tag.
Untuk karakter jangan menambah tag ciri fisik (rambut, mata, dsb.) sendiri; kecuali pengguna menyebutkannya, pertahankan.`;
const CAMERA_TAG_HINTS = [
  "full body",
  "cowboy shot",
  "upper body",
  "portrait",
  "close-up",
  "wide shot",
  "from side",
  "from behind",
  "from above",
  "from below",
];
const SMART_NEGATIVE_MAP = {
  "rain": ["sunny", "clear sky"],
  "crying": ["happy", "smile"],
  "sad": ["happy", "smile"],
  "night": ["daytime", "sunlight"],
  "daytime": ["night", "dark"],
  "indoors": ["outdoors", "sky"],
  "outdoors": ["indoors"],
};

const HELP = `NovelAI Agent ${VERSION}

Pemakaian:
  nai text "Hutan itu sunyi." --length 150
  nai text "Lanjutkan:" --context cerita.txt --preamble "Gaya: noir, orang pertama."
  nai chat --save output/cerita.txt
  nai image "1girl, silver hair, night city" --out output/hero.png

Perintah:
  text     Hasilkan teks sekali jalan
  chat     Mode interaktif dengan konteks yang tersambung
  image    Hasilkan gambar (disimpan sebagai PNG)
  chars    Daftar alias karakter dari characters.json
  chara sheet --char <alias> [--kind combo|turnaround|expressions] [--outfit "kostum"]
           Character sheet satu karakter, kostum bisa dikunci

Opsi text:
  --model <nama>      Model teks (default: ${DEFAULT_MODEL}, alternatif: xialong-v1)
  --length <angka>    Maksimum token output (default: 200)
  --temp <angka>      Temperature
  --context <file>    Baca konteks awal dari file
  --preamble <teks>   Instruksi sistem/gaya
  --out <file>        Simpan hasil ke file

Opsi chat:
  --model <nama>      Model teks (default: ${DEFAULT_MODEL})
  --length <angka>    Maksimum token per balasan (default: 300)
  --context <file>    Muat konteks dari file
  --preamble <teks>   Instruksi sistem/gaya tetap
  --save <file>       Simpan riwayat otomatis setiap giliran

Opsi image:
  --model <nama>      Model gambar (default: ${DEFAULT_IMAGE_MODEL})
  --size <preset>     portrait (832x1216), landscape (1216x832), square (1024x1024)
  --width <px>        Lebar (kelipatan 64, override preset)
  --height <px>       Tinggi (kelipatan 64, override preset)
  --steps <angka>     Sampling steps (default: NOVELAI_STEPS / 28)
  --scale <angka>     Guidance / CFG scale (default: NOVELAI_SCALE / 5)
  --rescale <angka>   CFG rescale (default: NOVELAI_CFG_RESCALE / 0)
  --sampler <nama>    Sampler (default: NOVELAI_SAMPLER / k_euler_ancestral)
  --negative <teks>   Negative prompt (default: NOVELAI_NEGATIVE_PROMPT)
  --char <alias>      Tag karakter dari characters.json (pisahkan koma)
  --style <file>      File art style (default: ${DEFAULT_STYLE_FILE})
  --no-style          Jangan pakai art style
  --samples <1-4>     Jumlah gambar per permintaan
  --seed <angka>      Seed untuk reproduksi (default: acak)
  --no-open           Jangan buka gambar otomatis
  --char-ref <file>   Gambar referensi karakter (Precise Reference)
  --style-ref <file>  Gambar referensi gaya (Precise Reference)
  --outfit-ref <file> Gambar referensi outfit (Precise Reference)
  --ref-strength <0-1> Kekuatan reference (default: 0.6)
  --ref-fidelity <0-1> Fidelity reference (default: 0.5)
  --out <file>        File tujuan (default: output/image-<waktu>.png)

Mode prompt:
  --mode direct       Tag dikirim apa adanya (default)
  --mode engineered   Deskripsi diubah dulu jadi tag Danbooru yang rapi
  --engineered        Singkatan dari --mode engineered
  --quick             Engineered satu langkah (lebih murah)
  --smart-negative    Tambah tag negatif otomatis dari konteks prompt
  --show-tags         Cetak tag hasil rekayasa ke stderr
  --engineer-model <nama>  Model LLM untuk rekayasa tag (default: ${ENGINEER_MODEL})
  Env: NOVELAI_PROMPT_MODE=direct|engineered, NOVELAI_ENGINEER_MODEL

Contoh:
  nai image "@ichika bermain gitar akustik coklat duduk di bench di bawah pohon, full body" --engineered

Alias karakter juga bisa ditulis inline di prompt: @ichika, @mafuyu, dst.
Lihat daftarnya dengan: nai chars

Token: isi NOVELAI_TOKEN di .env (lihat .env.example).
`;

loadEnv();

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

async function main(argv) {
  const [command, ...rest] = argv;

  if (!command || command === "help" || command === "--help" || command === "-h") {
    console.log(HELP);
    return;
  }
  if (command === "version" || command === "--version" || command === "-v") {
    console.log(`novelai-agent ${VERSION}`);
    return;
  }

  const isCharaSheet = command === "chara" && rest[0] === "sheet";
  const parsed = parseArgs(isCharaSheet ? rest.slice(1) : rest);
  if (parsed.flags.help === true) {
    console.log(HELP);
    return;
  }

  switch (command) {
    case "text":
      return textCommand(parsed);
    case "chat":
      return chatCommand(parsed);
    case "image":
      return imageCommand(parsed);
    case "chars":
      return charsCommand();
    case "sheet":
      return sheetCommand(parsed);
    case "chara":
      if (isCharaSheet) return sheetCommand(parsed);
      throw new Error('Perintah tidak dikenal: chara. Mungkin maksudnya "chara sheet". Jalankan "nai --help".');
    default:
      throw new Error(`Perintah tidak dikenal: ${command}. Jalankan "nai --help".`);
  }
}

async function textCommand({ flags, positional }) {
  const input = positional.join(" ").trim();
  if (!input) {
    throw new Error('Prompt kosong. Contoh: nai text "Hutan itu sunyi" --length 200');
  }

  const client = createClient();
  const model = textFlag(flags, "model", process.env.NOVELAI_MODEL || DEFAULT_MODEL);
  const maxTokens = numberFlag(flags, "length", 200, { integer: true });
  const preamble = textFlag(flags, "preamble", "");
  const contextText = readContextFile(flags.context).trimEnd();

  const messages = [];
  if (preamble) messages.push({ role: "system", content: preamble });
  messages.push({ role: "user", content: [contextText, input].filter(Boolean).join("\n") });

  let temperature;
  if (flags.temp !== undefined) temperature = numberFlag(flags, "temp", 1);

  const result = await client.chat({
    messages,
    model,
    maxTokens,
    temperature,
    onToken: (token) => process.stdout.write(token),
  });
  process.stdout.write("\n");

  if (flags.out !== undefined) {
    const target = writeFileSafe(textFlag(flags, "out", ""), result.trimEnd() + "\n");
    console.error(`Tersimpan: ${target}`);
  }
}

async function chatCommand({ flags }) {
  const client = createClient();
  let model = textFlag(flags, "model", process.env.NOVELAI_MODEL || DEFAULT_MODEL);
  const maxTokens = numberFlag(flags, "length", 300, { integer: true });
  const preamble = textFlag(flags, "preamble", "");
  const savePath = flags.save === undefined ? null : textFlag(flags, "save", "");
  const contextText = readContextFile(flags.context).trimEnd();

  const buildHistory = () => {
    const history = [];
    if (preamble) history.push({ role: "system", content: preamble });
    if (contextText) history.push({ role: "system", content: `Konteks:\n${contextText}` });
    return history;
  };

  let messages = buildHistory();
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.on("SIGINT", () => rl.close());

  console.log(`NovelAI chat (${model}). Ketik /help untuk perintah, /exit untuk keluar.`);
  if (contextText) console.log(`Konteks awal: ${contextText.length} karakter dimuat.`);

  try {
    while (true) {
      let line;
      try {
        line = (await rl.question("\n> ")).trim();
      } catch {
        break;
      }
      if (!line) continue;

      if (line.startsWith("/")) {
        const [command, ...args] = line.slice(1).split(/\s+/);
        if (command === "exit" || command === "quit") break;
        if (command === "help") {
          console.log(
            [
              "/exit          Keluar",
              "/reset         Kosongkan riwayat",
              "/model <nama>  Ganti model",
              "/save [file]   Simpan riwayat",
              "/help          Bantuan ini",
            ].join("\n"),
          );
          continue;
        }
        if (command === "reset") {
          messages = buildHistory();
          console.log("Riwayat dikosongkan.");
          continue;
        }
        if (command === "model") {
          const next = args.join(" ").trim();
          if (!next) {
            console.log(`Model aktif: ${model}`);
          } else {
            model = next;
            console.log(`Model diganti ke ${model}.`);
          }
          continue;
        }
        if (command === "save") {
          const target = args.join(" ").trim() || savePath;
          if (!target) {
            console.log("Sebutkan nama file: /save output/cerita.txt");
          } else {
            console.log(`Tersimpan: ${writeFileSafe(target, formatTranscript(messages))}`);
          }
          continue;
        }
        console.log(`Perintah tidak dikenal: /${command}. Ketik /help.`);
        continue;
      }

      messages.push({ role: "user", content: line });
      trimMessages(messages);

      let answer = "";
      try {
        answer = await client.chat({
          messages,
          model,
          maxTokens,
          onToken: (token) => process.stdout.write(token),
        });
        process.stdout.write("\n");
      } catch (error) {
        console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
        messages.pop();
        continue;
      }

      messages.push({ role: "assistant", content: answer });
      if (savePath) writeFileSafe(savePath, formatTranscript(messages));
    }
  } finally {
    rl.close();
    if (savePath) console.error(`Riwayat tersimpan di ${path.resolve(savePath)}`);
  }
}

async function imageCommand({ flags, positional }) {
  const input = positional.join(" ").trim();
  if (!input) {
    throw new Error('Prompt kosong. Contoh: nai image "@ichika, silver hair, night city"');
  }

  const characters = loadCharacters();
  const charSpec = textFlag(flags, "char", "");
  const resolvedChars = charSpec ? resolveCharacters(charSpec, characters) : [];
  const charTags = resolvedChars.map((entry) => entry.tag);
  const expandedInput = expandCharacterAliases(input, characters);
  const useCaptions = charTags.length >= 2 && charTags.length <= 4;
  const mode = modeFlag(flags);

  let prompt;
  let characterCaptions;
  let negativeExtra = [];

  if (mode === "engineered") {
    const briefClient = createClient();
    const briefModel = textFlag(flags, "engineer-model", process.env.NOVELAI_ENGINEER_MODEL || ENGINEER_MODEL);
    const quick = flags.quick === true;
    const brief = await briefTags({ client: briefClient, model: briefModel, input: expandedInput, quick });
    const built = buildEngineeredPrompt({
      brief,
      charTags,
      useCaptions,
      expandedInput,
    });
    prompt = built.prompt;
    characterCaptions = built.characterCaptions;
    if (flags["smart-negative"] === true) negativeExtra = built.negativeExtra;
  } else {
    const promptParts = useCaptions
      ? [new RegExp(`\\b${charTags.length}girls\\b`, "i").test(expandedInput) ? "" : `${charTags.length}girls`, expandedInput]
      : [...charTags, expandedInput];
    prompt = promptParts.filter(Boolean).join(", ");
    characterCaptions = useCaptions
      ? resolvedChars.map((entry, index) => ({
          caption: entry.desc ? `${entry.tag}, ${entry.desc}` : entry.tag,
          x: (index + 1) / (charTags.length + 1),
          y: 0.5,
        }))
      : undefined;
  }

  const client = createClient();
  const model = textFlag(flags, "model", process.env.NOVELAI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL);
  const style = loadStyle(flags);
  const defaultNegative = process.env.NOVELAI_NEGATIVE_PROMPT || DEFAULT_NEGATIVE_PROMPT;
  const negativeBase = textFlag(flags, "negative", defaultNegative);

  const styleText = style ? stripConflictingNegativeWeights(style.text, prompt) : "";
  const styledPrompt = style ? applyStyle(styleText, prompt) : prompt;
  const fullPrompt = dedupePrompt(styledPrompt);
  const positiveTags = extractTags(fullPrompt);
  const cleanNegativeBase = stripNegativeTags(negativeBase, positiveTags);
  if (style) console.log(`Style: ${style.file}`);
  if (mode === "engineered") console.log(`Mode: engineered${flags.quick === true ? " (quick)" : ""}`);

  const { width, height } = resolveSize(flags, "portrait");

  const samples = numberFlag(flags, "samples", 1, { integer: true });
  if (samples < 1 || samples > 4) throw new Error("--samples harus antara 1 dan 4.");

  const negativePrompt = negativeExtra.length
    ? [cleanNegativeBase, stripNegativeTags(negativeExtra.join(", "), positiveTags)].filter(Boolean).join(", ")
    : cleanNegativeBase;

  if (flags["show-tags"] === true) {
    if (mode === "engineered") console.error(`Brief/tags (engineered): ${prompt}`);
    console.error(`Prompt:\n${fullPrompt}`);
    console.error(`UC (negative):\n${negativePrompt}`);
  }

  const seed = flags.seed === undefined ? randomInt(0, 2 ** 32) : numberFlag(flags, "seed", 0, { integer: true });

  const { sampler, steps, scale, cfgRescale } = resolveSampling(flags);

  const references = resolveReferences(flags);
  if (references.length > 0 && !/^nai-diffusion-(4-5|5)/.test(model)) {
    console.log(`Peringatan: reference hanya didukung model V4.5/V5, model yang dipakai: ${model}.`);
  }
  if (references.length > 0) {
    console.log(
      `Reference: ${references.map((ref) => ref.type).join(", ")} (strength: ${references[0].strength}, fidelity: ${references[0].fidelity})`,
    );
  }

  await renderImages(client, {
    prompt: fullPrompt,
    model,
    width,
    height,
    steps,
    scale,
    sampler,
    negativePrompt,
    samples,
    seed,
    cfgRescale,
    characterCaptions,
    references,
    flags,
    basePath: flags.out !== undefined ? textFlag(flags, "out", "") : path.join(outputDir(), `image-${stamp()}.png`),
  });
}

async function renderImages(client, { flags, basePath, ...options }) {
  const archive = await client.generateImage(options);

  const images = unzip(archive).filter((file) => /\.(png|jpe?g|webp)$/i.test(file.name));
  if (images.length === 0) throw new Error("Respons NovelAI tidak berisi gambar.");

  const shouldOpen = flags["no-open"] !== true;
  images.forEach((image, index) => {
    const target = images.length === 1 ? basePath : withIndex(basePath, index);
    const written = writeFileSafe(target, image.data);
    console.log(`Tersimpan: ${written}`);
    if (shouldOpen) openFile(written);
  });
  console.log(`Model: ${options.model} | seed: ${options.seed} | ${options.width}x${options.height}`);
  if (options.references?.length > 0) {
    console.log(`Reference: ${options.references.map((ref) => ref.type).join(", ")}`);
  }
  console.log(
    `Sampler: ${options.sampler} | steps: ${options.steps} | guidance: ${options.scale} | cfg rescale: ${options.cfgRescale}`,
  );
  await printUsage(client);
}

async function sheetCommand({ flags, positional }) {
  const charSpec = textFlag(flags, "char", "");
  if (!charSpec) {
    throw new Error('Sebutkan karakter. Contoh: nai chara sheet --char ena --kind turnaround');
  }

  const characters = loadCharacters();
  const resolvedChars = resolveCharacters(charSpec, characters);
  if (resolvedChars.length > 1) {
    throw new Error("Sheet hanya untuk satu karakter (--char ena), bukan beberapa.");
  }
  const [entry] = resolvedChars;

  const kind = textFlag(flags, "kind", "combo");
  if (!SHEET_KINDS.includes(kind)) {
    throw new Error(`Jenis sheet tidak dikenal: "${kind}". Pilihan: ${SHEET_KINDS.join(", ")}.`);
  }

  const extra = expandCharacterAliases(positional.join(" ").trim(), characters);
  const outfit = textFlag(flags, "outfit", "").trim();
  const mode = modeFlag(flags);

  let extraTags = extra;
  if (mode === "engineered" && extra) {
    const briefClient = createClient();
    const briefModel = textFlag(flags, "engineer-model", process.env.NOVELAI_ENGINEER_MODEL || ENGINEER_MODEL);
    const brief = await briefTags({
      client: briefClient,
      model: briefModel,
      input: `${entry.tag}, ${extra}`,
      quick: flags.quick === true,
    });
    extraTags = brief;
  }

  const sheetPrompt = [
    SHEET_PROMPTS[kind],
    entry.tag,
    entry.desc,
    `1.1::${SHEET_CONSISTENCY}::`,
    outfit ? `1.1::wearing ${outfit}::` : "",
    extraTags,
  ]
    .filter(Boolean)
    .join(", ");

  const client = createClient();
  const model = textFlag(flags, "model", process.env.NOVELAI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL);
  const { width, height } = resolveSize(flags, "landscape");
  const { sampler, steps, scale, cfgRescale } = resolveSampling(flags);
  const seed = flags.seed === undefined ? randomInt(0, 2 ** 32) : numberFlag(flags, "seed", 0, { integer: true });

  const defaultNegative = process.env.NOVELAI_NEGATIVE_PROMPT || DEFAULT_NEGATIVE_PROMPT;
  const negativeBase = [
    stripSheetConflicts(textFlag(flags, "negative", defaultNegative)),
    SHEET_EXTRA_NEGATIVE.join(", "),
  ]
    .filter(Boolean)
    .join(", ");

  const style = loadStyle(flags, DEFAULT_SHEET_STYLE_FILE);
  const styleText = style
    ? stripSheetConflicts(stripConflictingNegativeWeights(style.text, sheetPrompt))
    : "";
  if (style) console.log(`Style: ${style.file} (tag sheet dibersihkan)`);

  const styledPrompt = styleText ? applyStyle(styleText, sheetPrompt) : sheetPrompt;
  const prompt = dedupePrompt(styledPrompt);
  const positiveTags = extractTags(prompt);
  const negativePrompt = stripNegativeTags(negativeBase, positiveTags);
  if (flags["show-tags"] === true) {
    console.error(`Prompt:\n${prompt}`);
    console.error(`UC (negative):\n${negativePrompt}`);
  }
  const basePath = flags.out !== undefined ? textFlag(flags, "out", "") : path.join(outputDir(), `sheet-${kind}-${stamp()}.png`);

  console.log(`Sheet: ${kind} | karakter: ${entry.tag}`);
  await renderImages(client, {
    prompt,
    model,
    width,
    height,
    steps,
    scale,
    sampler,
    negativePrompt,
    samples: 1,
    seed,
    cfgRescale,
    flags,
    basePath,
  });
}

function resolveSize(flags, fallbackPreset) {
  const presetName = textFlag(flags, "size", fallbackPreset);
  const preset = SIZE_PRESETS[presetName];
  if (!preset) {
    throw new Error(`Ukuran tidak dikenal: "${presetName}". Pilihan: ${Object.keys(SIZE_PRESETS).join(", ")}.`);
  }

  const width = numberFlag(flags, "width", preset[0], { integer: true });
  const height = numberFlag(flags, "height", preset[1], { integer: true });
  for (const [name, value] of [["width", width], ["height", height]]) {
    if (value < 64 || value % 64 !== 0) {
      throw new Error(`--${name} harus kelipatan 64 dan minimal 64.`);
    }
  }
  return { width, height };
}

function resolveSampling(flags) {
  return {
    sampler: textFlag(flags, "sampler", process.env.NOVELAI_SAMPLER || "k_euler_ancestral"),
    steps: numberFlag(flags, "steps", envNumber("NOVELAI_STEPS", 28, { integer: true }), { integer: true }),
    scale: numberFlag(flags, "scale", envNumber("NOVELAI_SCALE", 5)),
    cfgRescale: numberFlag(flags, "rescale", envNumber("NOVELAI_CFG_RESCALE", 0)),
  };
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

function resolveReferences(flags) {
  const strength = numberFlag(flags, "ref-strength", envNumber("NOVELAI_REF_STRENGTH", DEFAULT_REF_STRENGTH));
  const fidelity = numberFlag(flags, "ref-fidelity", envNumber("NOVELAI_REF_FIDELITY", DEFAULT_REF_FIDELITY));
  for (const [name, value] of [["ref-strength", strength], ["ref-fidelity", fidelity]]) {
    if (value < 0 || value > 1) throw new Error(`--${name} harus antara 0 dan 1.`);
  }

  const references = [];
  for (const [flagName, type] of REFERENCE_SLOTS) {
    const value = flags[flagName];
    if (value === undefined) continue;
    if (value === true) throw new Error(`Opsi --${flagName} butuh path file.`);
    references.push({ image: loadReferenceImage(value, flagName), type, strength, fidelity });
  }
  return references;
}

function stripConflictingNegativeWeights(styleText, positivePrompt) {
  const positive = extractTags(positivePrompt);
  if (positive.size === 0) return styleText;

  const segments = styleText
    .split(",")
    .map((segment) => segment.trim())
    .filter(Boolean);
  const out = [];
  let block = null;

  const flush = () => {
    if (!block) return;
    const tags = block.negative
      ? block.tags.filter((tag) => !positive.has(normalizeTag(tag)))
      : block.tags;
    if (tags.length > 0) out.push(`${block.prefix}${tags.join(", ")}::`);
    block = null;
  };

  for (const segment of segments) {
    if (block) {
      const closes = segment.endsWith("::");
      const tag = (closes ? segment.slice(0, -2) : segment).trim();
      if (tag) block.tags.push(tag);
      if (closes) flush();
      continue;
    }

    const open = segment.match(/^([-+]?[\d.]*::)(.*)$/);
    if (open) {
      block = { prefix: open[1], negative: open[1].trim().startsWith("-"), tags: [] };
      const closes = open[2].endsWith("::");
      const tag = (closes ? open[2].slice(0, -2) : open[2]).trim();
      if (tag) block.tags.push(tag);
      if (closes) flush();
      continue;
    }

    if (segment.startsWith("-")) continue;
    if (!positive.has(normalizeTag(segment))) out.push(segment);
  }
  if (block) flush();

  return out.join(", ");
}

function stripSheetConflicts(text) {
  return stripPromptTags(text, (tag) => isSheetConflict(tag));
}

function stripPromptTags(text, shouldRemove) {
  const segments = text
    .split(",")
    .map((segment) => segment.trim())
    .filter(Boolean);
  const out = [];
  let block = null;

  const flush = () => {
    const tags = block.tags.filter((tag) => !shouldRemove(tag));
    if (tags.length > 0) out.push(`${block.prefix}${tags.join(", ")}::`);
    block = null;
  };

  for (const segment of segments) {
    if (block) {
      const closes = segment.endsWith("::");
      const tag = (closes ? segment.slice(0, -2) : segment).trim();
      if (tag) block.tags.push(tag);
      if (closes) flush();
      continue;
    }

    const open = segment.match(/^([-+]?[\d.]*::)(.*)$/);
    if (open) {
      const rest = open[2];
      block = { prefix: open[1], tags: [] };
      const closes = rest.endsWith("::");
      const tag = (closes ? rest.slice(0, -2) : rest).trim();
      if (tag) block.tags.push(tag);
      if (closes) flush();
      continue;
    }

    if (!shouldRemove(segment)) out.push(segment);
  }
  if (block) flush();

  return out.join(", ");
}

function normalizeTag(tag) {
  return tag
    .replace(/^\(+/, "")
    .replace(/\)+$/, "")
    .replace(/^[-+]?[\d.]+::/, "")
    .replace(/::\s*$/, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function extractTags(prompt) {
  const tags = new Set();
  for (const segment of String(prompt).split(",")) {
    const key = normalizeTag(segment);
    if (key) tags.add(key);
  }
  return tags;
}

function stripNegativeTags(negative, banned) {
  if (!banned || banned.size === 0) return negative;
  return negative
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean)
    .filter((tag) => !banned.has(normalizeTag(tag)))
    .join(", ");
}

function dedupePrompt(prompt) {
  const seen = new Set();
  const out = [];
  for (const segment of String(prompt).split(",")) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    const key = normalizeTag(trimmed);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(trimmed);
  }
  return out.join(", ");
}

function isSheetConflict(tag) {
  return SHEET_CONFLICTS.has(tag.trim().toLowerCase());
}

function createClient() {
  const token = (process.env.NOVELAI_TOKEN || "").trim();
  if (!token) {
    throw new Error(
      "NOVELAI_TOKEN belum di-set. Salin .env.example menjadi .env, lalu isi persistent token dari NovelAI > Settings > Account > Get Persistent API Token.",
    );
  }
  return new NovelAIClient({ token });
}

function parseArgs(argv) {
  const flags = {};
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }

    const raw = arg.slice(2);
    const equals = raw.indexOf("=");
    if (equals !== -1) {
      flags[raw.slice(0, equals)] = raw.slice(equals + 1);
      continue;
    }
    if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
      flags[raw] = argv[++i];
    } else {
      flags[raw] = true;
    }
  }

  return { flags, positional };
}

function numberFlag(flags, name, fallback, { integer = false } = {}) {
  const value = flags[name];
  if (value === undefined) return fallback;
  if (value === true) throw new Error(`Opsi --${name} butuh nilai.`);
  const parsed = integer ? Number.parseInt(String(value), 10) : Number.parseFloat(String(value));
  if (!Number.isFinite(parsed)) throw new Error(`Nilai --${name} harus angka, bukan "${value}".`);
  return parsed;
}

function textFlag(flags, name, fallback) {
  const value = flags[name];
  if (value === undefined) return fallback;
  if (value === true) throw new Error(`Opsi --${name} butuh nilai.`);
  return String(value);
}

function envNumber(name, fallback, { integer = false } = {}) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const normalized = raw.trim().replace(",", ".");
  const parsed = integer ? Number.parseInt(normalized, 10) : Number.parseFloat(normalized);
  if (!Number.isFinite(parsed)) throw new Error(`Nilai ${name} di .env harus angka.`);
  return parsed;
}

function readContextFile(value) {
  if (value === undefined) return "";
  if (value === true) throw new Error("Opsi --context butuh path file.");
  const file = path.resolve(process.cwd(), String(value));
  if (!fs.existsSync(file)) throw new Error(`File konteks tidak ditemukan: ${file}`);
  return fs.readFileSync(file, "utf8");
}

function loadCharacters() {
  const file = path.resolve(process.cwd(), "characters.json");
  if (!fs.existsSync(file)) throw new Error(`File karakter tidak ditemukan: ${file}`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function resolveCharacters(spec, characters) {
  return spec
    .split(",")
    .map((alias) => alias.trim().toLowerCase())
    .filter(Boolean)
    .map((alias) => {
      const entry = characters[alias];
      if (!entry) throw new Error(`Alias karakter tidak dikenal: ${alias}. Jalankan "nai chars".`);
      return entry;
    });
}

function expandCharacterAliases(prompt, characters) {
  return prompt.replace(/@([a-z0-9_]+)/gi, (match, alias) => {
    const entry = characters[alias.toLowerCase()];
    if (!entry) throw new Error(`Alias karakter tidak dikenal: @${alias}. Jalankan "nai chars".`);
    return entry.tag;
  });
}

function modeFlag(flags, fallback = "direct") {
  if (flags.engineered === true) return "engineered";
  const raw =
    flags.mode === undefined
      ? process.env.NOVELAI_PROMPT_MODE || fallback
      : textFlag(flags, "mode", fallback);
  const value = String(raw).trim().toLowerCase();
  if (!PROMPT_MODES.includes(value)) {
    throw new Error(`--mode harus "direct" atau "engineered" (diberikan "${value}").`);
  }
  return value === "eng" ? "engineered" : value;
}

function parseTagJson(text) {
  const cleaned = String(text)
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  const body = start !== -1 && end !== -1 ? cleaned.slice(start, end + 1) : cleaned;
  try {
    const parsed = JSON.parse(body);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function flattenTags(value) {
  if (value === undefined || value === null) return [];
  const source = Array.isArray(value) ? value.join(",") : String(value);
  return source
    .split(",")
    .map((tag) => tag.trim().toLowerCase().replace(/\s+/g, " "))
    .filter(Boolean);
}

function dedupeTags(tags) {
  const seen = new Set();
  const result = [];
  for (const tag of tags) {
    if (seen.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
  }
  return result;
}

function briefToTags(brief) {
  if (!brief) return "";
  if (typeof brief === "string") return dedupeTags(flattenTags(brief)).join(", ");
  const order = [
    "subject",
    "character",
    "action",
    "props",
    "outfit",
    "setting",
    "camera",
    "lighting",
    "mood",
  ];
  const tags = order.flatMap((key) => flattenTags(brief[key]));
  return dedupeTags(tags).join(", ");
}

function detectCameraTags(text) {
  const lower = String(text).toLowerCase();
  return CAMERA_TAG_HINTS.filter((tag) => lower.includes(tag));
}

async function briefTags({ client, model, input, quick }) {
  const messages = quick
    ? [
        { role: "system", content: ENGINEER_QUICK_SYSTEM },
        { role: "user", content: input },
      ]
    : [
        { role: "system", content: ENGINEER_SYSTEM },
        { role: "user", content: input },
      ];
  const answer = await client.chat({ messages, model, maxTokens: quick ? 300 : 500, temperature: 0.5 });
  if (quick) return briefToTags({ subject: answer.trim() });
  const parsed = parseTagJson(answer);
  if (!parsed) return briefToTags({ subject: answer.trim() });
  return briefToTags(parsed);
}

function buildEngineeredPrompt({ input, brief, charTags, useCaptions, expandedInput }) {
  const camera = detectCameraTags(input);
  const briefTagList = flattenTags(brief);
  const tags = [...charTags, ...briefTagList, ...camera];
  const base = dedupeTags(tags).join(", ");

  let characterCaptions;
  if (useCaptions) {
    const charCount = charTags.length;
    characterCaptions = charTags.map((tag, index) => ({
      caption: briefTagList.length
        ? `${tag}, ${briefTagList.slice(0, 12).join(", ")}`
        : tag,
      x: (index + 1) / (charCount + 1),
      y: 0.5,
    }));
    const groupTag = new RegExp(`\\b${charCount}girls\\b`, "i").test(expandedInput)
      ? ""
      : `${charCount}girls`;
    const prompt = [groupTag, base].filter(Boolean).join(", ");
    return { prompt, characterCaptions, negativeExtra: smartNegativeTags(briefTagList) };
  }

  const prompt = base || expandedInput;
  return {
    prompt,
    characterCaptions,
    negativeExtra: smartNegativeTags(briefTagList),
  };
}

function smartNegativeTags(tagList) {
  const extras = [];
  for (const tag of tagList) {
    const mapped = SMART_NEGATIVE_MAP[tag];
    if (mapped) extras.push(...mapped);
  }
  return dedupeTags(extras);
}

function charsCommand() {
  const characters = loadCharacters();
  const groups = new Map();
  for (const [alias, entry] of Object.entries(characters)) {
    if (!groups.has(entry.unit)) groups.set(entry.unit, []);
    groups.get(entry.unit).push(`${alias} -> ${entry.tag}`);
  }

  for (const [unit, rows] of groups) {
    console.log(`\n${unit}`);
    for (const row of rows) console.log(`  ${row}`);
  }
  console.log('\nPemakaian: nai image "@ichika ..." atau nai image "..." --char ichika');
}

function loadStyle(flags, defaultFile = DEFAULT_STYLE_FILE) {
  if (flags["no-style"] === true) return null;

  const explicit = flags.style !== undefined;
  const value = explicit ? flags.style : process.env.NOVELAI_STYLE_FILE || defaultFile;
  if (value === true) throw new Error("Opsi --style butuh path file.");

  const file = path.resolve(process.cwd(), String(value));
  if (!fs.existsSync(file)) {
    if (explicit) throw new Error(`File style tidak ditemukan: ${file}`);
    return null;
  }
  return { file, text: fs.readFileSync(file, "utf8").trim() };
}

function applyStyle(style, prompt) {
  const trimmed = style.replace(/[,\s]+$/, "");
  return trimmed ? `${trimmed}, ${prompt}` : prompt;
}

function trimMessages(messages) {
  let total = messages.reduce((sum, message) => sum + message.content.length, 0);
  while (total > MAX_CONTEXT_CHARS && messages.filter((message) => message.role !== "system").length > 1) {
    const index = messages.findIndex((message) => message.role !== "system");
    total -= messages[index].content.length;
    messages.splice(index, 1);
  }
}

function formatTranscript(messages) {
  const lines = messages.map((message) => {
    const speaker = { system: "System", user: "User", assistant: "Assistant" }[message.role] ?? message.role;
    return `${speaker}: ${message.content}`;
  });
  return lines.join("\n\n") + "\n";
}

async function printUsage(client) {
  try {
    const usage = await client.getUsage();
    const tierNames = { 0: "Free", 1: "Tablet", 2: "Scroll", 3: "Opus" };
    const tier = tierNames[usage.tier] ?? `tier ${usage.tier}`;
    const limit = usage.usage ? `${usage.usage.percent}%` : "n/a";
    const refill = usage.usage ? formatDuration(usage.usage.timeUntilNextPercent) : "n/a";
    const priority = usage.priority?.maxPriorityActions ?? usage.maxPriorityActions ?? "n/a";
    const anlas = Number(usage.anlas).toLocaleString("id-ID");

    console.log(
      `Usage (${tier}): Anlas ${anlas} | limit ${limit} (refill +1% ~${refill}) | priority ${priority}${
        usage.unlimitedMaxPriority ? " (unlimited)" : ""
      }`,
    );
  } catch (error) {
    console.error(`Usage: gagal diambil (${error instanceof Error ? error.message : String(error)})`);
  }
}

function formatDuration(seconds) {
  if (!seconds || seconds <= 0) return "paused";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return hours > 0 ? `${hours}j ${minutes}m` : `${minutes}m`;
}

function openFile(filePath) {
  const commands = {
    win32: ["cmd", ["/c", "start", "", filePath]],
    darwin: ["open", [filePath]],
  };
  const [command, args] = commands[process.platform] ?? ["xdg-open", [filePath]];

  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
  } catch {
    return;
  }
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-").replace("Z", "");
}

function withIndex(filePath, index) {
  const extension = path.extname(filePath);
  return `${filePath.slice(0, filePath.length - extension.length)}-${index}${extension}`;
}

function outputDir() {
  const value = (process.env.NOVELAI_OUTPUT_DIR || "").trim();
  return value || DEFAULT_OUTPUT_DIR;
}

function writeFileSafe(filePath, data) {
  const resolved = path.resolve(process.cwd(), filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, data);
  return resolved;
}
