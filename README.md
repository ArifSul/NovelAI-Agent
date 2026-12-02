# NovelAI Agent

CLI tanpa dependency npm untuk NovelAI. Fokus utamanya **generate image** (default: NAI Diffusion V5 Full), plus mode teks/chat.

Riwayat perubahan: [CHANGELOG.md](./CHANGELOG.md).

## Setup

1. Ambil persistent token: login ke [novelai.net](https://novelai.net) → **Settings** → **Account** → **Get Persistent API Token**.
2. Salin environment:
   ```powershell
   Copy-Item .env.example .env
   ```
3. Isi token di `.env`:
   ```
   NOVELAI_TOKEN=pst-...
   ```
4. Coba generate gambar:
   ```powershell
   node src/cli.js image "1girl, silver hair, night city, cinematic lighting" --out output/hero.png
   ```

Tanpa `npm install`. Kalau mau dipanggil sebagai `nai`: `npm link`.

## Image

```powershell
# Default: nai-diffusion-5-full, portrait 832x1216, steps 28
node src/cli.js image "1girl, silver hair, night city"

# Preset ukuran: portrait | landscape | square
node src/cli.js image "mountain lake, sunrise" --size landscape

# Ukuran kustom (harus kelipatan 64)
node src/cli.js image "cat portrait" --width 768 --height 768

# 4 variasi sekaligus + seed yang bisa diulang
node src/cli.js image "1girl, red dress" --samples 4 --seed 12345

# Ganti model / sampler / negative prompt
node src/cli.js image "city street, rain" --model nai-diffusion-5-curated --sampler k_euler --steps 36 --negative "blurry, lowres"
```

Hasil disimpan di `<NOVELAI_OUTPUT_DIR>/image-<waktu>.png` (default folder `output`, atau `--out`), dan seed yang dipakai dicetak supaya bisa direproduksi.

Opsi:

| Opsi | Arti | Default |
| --- | --- | --- |
| `--model` | model gambar | `nai-diffusion-5-full` |
| `--size` | `portrait` / `landscape` / `square` | `portrait` |
| `--width`, `--height` | ukuran kustom (kelipatan 64) | ikut preset |
| `--steps` | sampling steps | `NOVELAI_STEPS` (28) |
| `--scale` | guidance / CFG scale | `NOVELAI_SCALE` (5) |
| `--rescale` | CFG rescale | `NOVELAI_CFG_RESCALE` (0) |
| `--sampler` | sampler | `NOVELAI_SAMPLER` (`k_euler_ancestral`) |
| `--negative` | negative prompt | `NOVELAI_NEGATIVE_PROMPT` di `.env` |
| `--style` | file art style | `styles/art-style.txt` |
| `--no-style` | matikan art style | – |
| `--samples` | jumlah gambar (1–4) | `1` |
| `--seed` | seed reproduksi | acak |
| `--out` | file tujuan | `output/image-<waktu>.png` |

Model yang tersedia bergantung tier langganan. Yang umum: `nai-diffusion-5-full`, `nai-diffusion-5-full-medium` (cepat, 14 steps, tanpa negative prompt), `nai-diffusion-5-curated`, `nai-diffusion-4-5-full`, `nai-diffusion-3`.

## Reference gambar (Precise Reference)

Tiga slot seperti di web UI NovelAI — gambar dikirim sebagai Director Reference
(`director_reference_*`) ke API. Hanya untuk model V4.5/V5.

```powershell
# Satu reference: karakter Akito sebagai acuan penampilan
node src/cli.js image "1girl, street, night" --char-ref akito-clean.png

# Tiga slot sekaligus: karakter + gaya + outfit
node src/cli.js image "1girl, stage, singing" --char-ref akito-clean.png --style-ref style.png --outfit-ref outfit.png

# Kekuatan/fidelity global (0-1, berlaku untuk semua slot)
node src/cli.js image "1girl, street" --char-ref akito-clean.png --ref-strength 0.56 --ref-fidelity 1

# Kekuatan tiap slot bisa beda (timpaan per slot menang atas global)
node src/cli.js image "1girl, street" --style-ref style.png --outfit-ref outfit.png --ref-strength 0.4 --outfit-ref-strength 0.7 --ref-fidelity 1
```

| Opsi | Arti | Default |
| --- | --- | --- |
| `--char-ref <file>` | gambar referensi karakter | – |
| `--style-ref <file>` | gambar referensi gaya | – |
| `--outfit-ref <file>` | gambar referensi outfit | – |
| `--ref-strength <0-1>` | kekuatan reference (`director_reference_strength_values`) | `0.6` |
| `--ref-fidelity <0-1>` | fidelity reference (dikirim sebagai `1 - fidelity`) | `0.5` (1 untuk V5) |
| `--char-ref-strength <0-1>` | kekuatan reference karakter | `--ref-strength` |
| `--style-ref-strength <0-1>` | kekuatan reference gaya | `--ref-strength` |
| `--outfit-ref-strength <0-1>` | kekuatan reference outfit | `--ref-strength` |
| `--char-ref-fidelity <0-1>` | fidelity reference karakter | `--ref-fidelity` |
| `--style-ref-fidelity <0-1>` | fidelity reference gaya | `--ref-fidelity` |
| `--outfit-ref-fidelity <0-1>` | fidelity reference outfit | `--ref-fidelity` |

Bisa juga diset lewat env: `NOVELAI_REF_STRENGTH`, `NOVELAI_REF_FIDELITY`.

Catatan:
- File harus gambar (`.png`, `.jpg`, `.jpeg`, `.webp`); dibaca lalu dikirim base64 apa adanya.
- Nilai strength web UI (slider 0–5) dikonversi ke API (0–1) dengan dibagi 5 — mis. Outfit 2.8 di UI ≈ `--ref-strength 0.56`, Style 2.0 ≈ `0.4`.
- Default `--ref-fidelity` adalah 1 untuk model V5 (API V5 hanya menerima fidelity 1) dan 0.5 untuk model lain; CLI menolak lebih awal bila fidelity bukan 1 dipakai dengan V5.
- Tipe `outfit` dikirim sebagai `base_caption: "outfit"` dan sudah diverifikasi diterima API V5 (Des 2026); dokumentasi API publik hanya mencantumkan `character`/`style`/`character&style`.
- Biaya: tiap reference memakai 5 Anlas (1 reference = 5, 2 = 10, dst).

## Mode prompt: direct vs engineered

Secara default (`--mode direct`) prompt dikirim apa adanya sebagai tag. Dengan `--mode engineered` (atau `--engineered`), deskripsimu **diubah dulu jadi tag Danbooru** yang rapi oleh LLM, lalu dirangkai bersama style dan `@alias`:

```powershell
# Deskripsi bebas → tag Danbooru terstruktur (subjek, aksi, pakaian, latar, kamera, cahaya)
node src/cli.js image "@ichika bermain gitar akustik coklat duduk di bench di bawah pohon, full body" --engineered

# Lihat tag yang dihasilkan (ke stderr) tanpa mengotori stdout
node src/cli.js image "..." --engineered --show-tags

# Satu request saja (lebih murah, sedikit kurang rapi)
node src/cli.js image "..." --engineered --quick

# Tambah negative otomatis dari konteks (mis. "rain" → negative "sunny, clear sky")
node src/cli.js image "..." --engineered --smart-negative
```

| Opsi | Arti | Default |
| --- | --- | --- |
| `--mode direct\|engineered` | cara prompt dikirim | `direct` |
| `--engineered` | singkatan `--mode engineered` | – |
| `--quick` | engineered 1 langkah | mati |
| `--smart-negative` | negative otomatis dari konteks | mati |
| `--show-tags` | cetak prompt final + UC (dipisah) ke stderr | mati |
| `--engineer-model` | model LLM untuk rekayasa tag | `glm-4-6` |

Bisa juga diset sekali lewat env: `NOVELAI_PROMPT_MODE=engineered`, `NOVELAI_ENGINEER_MODEL`.

Cara kerja: `@alias` di-expand dulu → LLM mengembalikan brief tag (JSON) → kode merangkai urutan tag, menemukan tag kamera (`full body`, `from side`, dst.), menempel `art-style.txt`, dan menangani multi-karakter captions. Mode `chara sheet` juga mendukung `--engineered` untuk deskripsi tambahannya.

**Karakter cukup nama.** Di mode engineered, tag ciri fisik (rambut, mata, panjang rambut, dsb.) **tidak** ditambahkan otomatis — NovelAI sudah mengenali penampilan dari nama karakter. Kalau kamu sendiri menyebutkan penampilan berbeda (mis. "rambut pendek", "kacamata"), tag itu tetap dipertahankan.

**Output `--show-tags`** menampilkan tiga bagian terpisah ke stderr:

```
Brief/tags (engineered): ...        ← hanya di mode engineered
Prompt:
<style + tag positif final>

UC (negative):
<daftar UC final>
```

## Konflik prompt vs UC

CLI menjaga agar tag yang sama tidak muncul di prompt **dan** UC sekaligus, dengan aturan: **yang dihapus adalah UC-nya**, bukan prompt.

- Kalau sebuah tag ada di prompt positif (termasuk lewat `@alias`/`--char` atau art style), tag yang sama dibuang dari UC.
- Blok bertanda negative di style template (mis. `-5::artist collaboration, multiple views, text::`) hanya kehilangan tag yang sama dengan prompt. Contoh: prompt berisi `text` → jadi `-5::artist collaboration, multiple views::`. Tag lain di blok dibiarkan.
- Prompt positif tidak pernah diubah karena UC.

Berlaku untuk `image` maupun `chara sheet`.


## Alias karakter

`characters.json` memetakan nama pendek ke tag lengkap, mis. `ichika` → `hoshino ichika (project sekai)`.

```powershell
# Inline di prompt
node src/cli.js image "@ichika, senyum lembut, upper body"

# Lewat flag (bisa beberapa, pisahkan koma)
node src/cli.js image "duet di panggung" --char mafuyu,kanade

# Lihat semua alias
node src/cli.js chars
```

Mencakup semua karakter Leo/need, MORE MORE JUMP!, Vivid BAD SQUAD, Wonderlands x Showtime, Nightcord at 25:00, dan VIRTUAL SINGER. Alias tak dikenal akan menampilkan error. Tambah/ubah alias cukup edit `characters.json`.

Kalau `--char` diberi **2–4 alias** (mis. `--char airi,shizuku` atau `--char ichika,saki,honami,shiho`), CLI otomatis memakai character captions V5 dengan posisi menyebar kiri→kanan supaya tiap karakter tampil terpisah — jauh lebih akurat daripada menulis beberapa nama dalam satu prompt.

## Character sheet

Satu karakter, beberapa tampilan sekaligus (turnaround full body + ekspresi pundak ke atas).

```powershell
# Default: --kind combo (turnaround + expression sheet)
node src/cli.js chara sheet --char ena

# Kunci kostum supaya semua panel pakai pakaian yang sama
node src/cli.js chara sheet --char ena --outfit "pink cardigan, blue plaid skirt, black tights, pink backpack"

# Hanya turnaround, atau hanya ekspresi
node src/cli.js chara sheet --char ena --kind turnaround
node src/cli.js chara sheet --char ena --kind expressions

# Detail tambahan di belakang prompt sheet
node src/cli.js chara sheet --char ena "winter, scarf"
```

`--outfit` menambahkan tag kostum berbobot plus penolak variasi (`different outfit`, `outfit change`, `multiple outfits`, dst.) ke negative prompt, jadi tiap panel memakai pakaian identik.

Default `--size landscape` (1216x832) supaya baris turnaround muat. Output: `<NOVELAI_OUTPUT_DIR>/sheet-<kind>-<waktu>.png`, semua opsi `image` lain (`--steps`, `--seed`, `--out`, `--no-style`, `--no-open`) tetap berlaku.

Sheet otomatis memakai `styles/sheet-style.txt` (style ringkas: kualitas + pastel + flat color), bukan `styles/art-style.txt`. Daftar artist panjang di style biasa mendorong model menggambar ilustrasi tunggal sehingga layout sheet bubar — override dengan `--style <file>` atau matikan dengan `--no-style`.

Perintah ini otomatis membuang tag yang justru mematikan sheet dari negative prompt dan art style: `multiple views`, `collage`, `photo collage`, `polaroid`, `multiple photos`, `photo wall`, `picture frames`, `closed eyes`, dan `project sekai` (tag IP ini membuat model menggambar ilustrasi biasa, bukan lembar referensi). Negative prompt sheet juga menambah penolak baris copyright (`copyright notice`, `copyright text`, `credits`, `studio logo`) karena layout sheet memancing model menggambar teks hak cipta di bagian bawah. Run `image` biasa tidak terpengaruh.

## Teks (opsional)

```powershell
node src/cli.js text "Tulis paragraf pembuka cerita noir." --length 200
node src/cli.js text "Lanjutkan:" --context cerita.txt --preamble "Gaya: orang pertama, kalimat pendek."
node src/cli.js chat --save output/chat.txt
```

Perintah di dalam `chat`: `/help`, `/exit`, `/reset`, `/model <nama>`, `/save [file]`.

Model teks yang aktif sekarang: `glm-4-6` (default) dan `xialong-v1`, lewat endpoint OpenAI-compatible dengan streaming. Model lama seperti Kayra/Erato sudah dipensiunkan NovelAI.

## Catatan

- Template Undesired Content default disimpan di `NOVELAI_NEGATIVE_PROMPT` (`.env`), jadi otomatis dipakai setiap generate image. Override sekali jalan dengan `--negative "..."` (atau `--negative ""` untuk mengosongkannya).
- Art Style default dibaca dari `styles/art-style.txt` dan ditempel di depan prompt. Ganti file dengan `--style <file>`, atau matikan dengan `--no-style`. Path default bisa diubah lewat `NOVELAI_STYLE_FILE`.
- Folder output default diatur lewat `NOVELAI_OUTPUT_DIR` (contoh `D:\Anime\Other\NovelAI`); kalau kosong dipakai `output/` di dalam proyek. `--out` tetap menang untuk per-run.
- Bagian `--ar 3:4` di dalam template style tidak diproses NovelAI (itu sintaks lain); rasio gambar tetap ditentukan `--size` / `--width` / `--height`.
- Setelah generate, gambar otomatis dibuka di viewer default. Matikan dengan `--no-open` (berguna untuk script/batch).
- Setelah setiap generate, CLI juga mencetak ringkasan akun: tier, Anlas, persentase usage limit (`usagelimit.Status`) beserta waktu refill +1%, dan priority actions. Untuk Opus, priority ditandai `unlimited`.
- Model V5 butuh struktur `v4_prompt` + `params_version: 4`; CLI mengisinya otomatis.
- `401` = token salah/kedaluwarsa, `402` = Anlas habis atau model tidak termasuk langganan, `403` = model butuh tier lebih tinggi.
- Untuk `--model nai-diffusion-5-full-medium`, pakai `--steps 14 --negative ""` karena model itu mengabaikan/menolak negative prompt.
- Token hanya dibaca dari `.env` yang sudah masuk `.gitignore`.

## Struktur

```
src/cli.js     parsing argumen + perintah image/text/chat/chara sheet
characters.json  alias nama karakter -> tag lengkap
styles/art-style.txt    art style untuk `image`
styles/sheet-style.txt  art style ringkas untuk `chara sheet`
src/client.js  HTTP client (image.novelai.net, text.novelai.net, streaming SSE)
src/zip.js     ekstraktor ZIP bawaan untuk respons gambar
src/env.js     loader .env
test/          unit test helper tag (node --test test/)
```
