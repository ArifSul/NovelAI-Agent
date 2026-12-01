# Plan → Implementasi: Mode `direct` vs `engineered` untuk prompt GAMBAR (NovelAI)

Status: **SELESAI & teruji end-to-end** (render sukses, seed sama, dibandingkan direct vs engineered).

## Ide
`--mode direct` (default) mengirim tag apa adanya. `--mode engineered` mengubah deskripsi bebas
(ID) menjadi **tag Danbooru** via LLM, lalu kode merangkai tag + `art-style.txt` + `@alias`
+ captions multi-karakter. Yang mengarang tag = LLM NovelAI (`glm-4-6`); yang merangkai &
memvalidasi = `src/cli.js`.

## Alur
1. Expand `@alias` → `expandCharacterAliases` (yang sudah ada).
2. LLM (system `ENGINEER_SYSTEM`) kembalikan brief JSON: subject, character, features,
   action, props, outfit, setting, camera, lighting, mood.
3. `briefToTags` meratakan ke string tag terurut & dedup.
4. `buildEngineeredPrompt` gabung `charTags` + tag brief + tag kamera terdeteksi
   (`full body`, `from side`, …); tangani captions bila 2–4 karakter.
5. `applyStyle` menempel `art-style.txt`; `--smart-negative` menambah negative dari konteks.
6. Kirim ke `generateImage`.

## Opsi baru
- `--mode direct|engineered` / `--engineered` (alias `eng`)
- `--quick` — engineered 1 langkah (lebih murah)
- `--smart-negative` — negative otomatis dari peta konteks (`rain`→`sunny, clear sky`, dst.)
- `--show-tags` — cetak brief + prompt final ke stderr
- `--engineer-model <nama>` — default `glm-4-6`
- Env: `NOVELAI_PROMPT_MODE`, `NOVELAI_ENGINEER_MODEL`

Berlaku untuk `image` dan `chara sheet` (engineered mengisi deskripsi tambahan).
Default tetap `direct` (tanpa breaking change). `src/client.js` tidak diubah.

## Bukti uji
Input: `@ichika bermain gitar akustik berwarna coklat duduk di bench di bawah pohon, full body`
- engineered quick → tag: `1girl, hoshino ichika, project sekai, sitting, playing guitar,
  acoustic guitar, brown guitar, bench, outdoors, under a tree, tree, full body` → render sukses.
- direct (seed sama) → pohon jadi sakura acak; engineered → pohon hijau + dappled sunlight.
- Unit test helper (`test/tags.test.js`) lolos: flatten & dedupe tag.

## Catatan
- Engineered = 1 extra request LLM; `--quick` tetap 1 request LLM. Biaya bisa dipantau lewat usage.
- Belum ada jalur DeepSeek (opsi masa depan: `PROMPT_ENGINE=deepseek`, karena API DeepSeek
  OpenAI-compatible).
