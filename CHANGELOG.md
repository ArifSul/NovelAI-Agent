# Changelog

Semua perubahan penting pada proyek ini didokumentasikan di file ini.
Format mengikuti [Keep a Changelog](https://keepachangelog.com/id/1.1.0/),
dan versi mengikuti [Semantic Versioning](https://semver.org/lang/id/).

## [Unreleased]

### Ditambahkan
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
