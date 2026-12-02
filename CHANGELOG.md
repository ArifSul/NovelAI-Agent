# Changelog

Semua perubahan penting pada proyek ini didokumentasikan di file ini.
Format mengikuti [Keep a Changelog](https://keepachangelog.com/id/1.1.0/),
dan versi mengikuti [Semantic Versioning](https://semver.org/lang/id/).

## [Unreleased]

### Ditambahkan
- Reference gambar (Precise Reference) untuk `image`: `--char-ref <file>`,
  `--style-ref <file>`, `--outfit-ref <file>` (maks. 3 slot, sesuai web UI).
  Dikirim sebagai Director Reference (`director_reference_images`,
  `director_reference_descriptions`, `director_reference_strength_values`,
  `director_reference_secondary_strength_values`,
  `director_reference_information_extracted`) ke API. `--ref-strength`
  (default 0.6) dan `--ref-fidelity` (default 0.5, dikirim sebagai
  `1 - fidelity`) berlaku untuk semua slot, tapi tiap slot bisa ditimpa
  sendiri (`--<slot>-strength` / `--<slot>-fidelity`, mis.
  `--outfit-ref-strength 0.7 --style-ref-strength 0.4`); bisa juga via env
  `NOVELAI_REF_STRENGTH` / `NOVELAI_REF_FIDELITY`. Log `Reference:` kini
  menampilkan strength/fidelity tiap slot. Hanya model V4.5/V5
  (peringatan bila model lain). Test: `test/references.test.js`.
- Mode prompt gambar `--mode direct|engineered` (alias `--engineered`).
  - `engineered` mengubah deskripsi bebas (Indonesia) menjadi tag Danbooru
    terstruktur via LLM (`glm-4-6`), lalu merangkai tag, art style, `@alias`,
    dan caption multi-karakter.
  - `--quick` untuk engineered satu langkah (lebih murah).
  - `--smart-negative` menambah tag UC otomatis dari konteks prompt
    (mis. `rain` → `sunny`, `clear sky`).
  - `--engineer-model` (atau `NOVELAI_ENGINEER_MODEL`) untuk memilih model LLM
    pembuat tag.
- `--show-tags` kini mencetak prompt final **dan** UC final secara terpisah
  (plus brief engineered) ke stderr, tanpa mengotori stdout. Berlaku untuk
  `image` dan `chara sheet`.
- Mode engineered untuk `chara sheet` (mengisi deskripsi tambahan).

### Diubah
- Mode engineered **tidak lagi menambah tag ciri fisik karakter** (rambut, mata,
  panjang rambut, dsb.) atas inisiatif sendiri; karakter cukup nama. Tag
  penampilan tetap dipakai bila pengguna menyebutkannya sendiri.
- Resolusi konflik prompt vs UC: tag yang ada di prompt positif otomatis dibuang
  dari UC (UC yang dikorbankan, bukan prompt). Berlaku untuk `image` dan
  `chara sheet`.
- Blok bertanda negative di style template (mis. `-5::multiple views, text::`)
  hanya kehilangan tag yang sama dengan prompt; tag lain dibiarkan.
- Prompt final di-dedupe tag-nya secara otomatis.
- Helper `stripSheetConflicts` kini memakai `stripPromptTags` bersama.

### Perbaikan
- Default `--ref-fidelity` kini 1 untuk model V5 (API V5 hanya menerima
  fidelity 1; default lama 0.5 selalu ditolak 400) dan CLI menolak lebih awal
  bila fidelity bukan 1 dipakai dengan V5, sebelum request dikirim.
- Logika reference dipindah dari `src/cli.js` ke `src/references.js`
  (`resolveReferences`, plus `defaultFidelityForModel` / `isV5Model`);
  test `test/references.test.js` kini 8 test (3 lama + 5 baru).
- Tidak ada lagi duplikasi entri `characters.json` di bagian Struktur README.

### Internal
- Unit test baru `test/tags.test.js` untuk `flattenTags` dan `dedupeTags`
  (`node --test test/`).

## [0.1.0]

### Awal
- CLI tanpa dependency untuk NovelAI: `image`, `text`, `chat`, `chars`,
  `chara sheet`.
- Art style template, alias karakter (`characters.json`), character captions
  V5 untuk 2–4 karakter, ringkasan usage akun.
