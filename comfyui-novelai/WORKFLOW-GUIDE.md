# Panduan Lengkap Workflow NovelAI × ComfyUI

Panduan ini menjelaskan cara menjalankan seluruh workflow yang tersedia dengan node `novelai` di ComfyUI. Semua gambar dihasilkan oleh server NovelAI (bukan GPU lokal), jadi mesin tanpa GPU NVIDIA tetap bisa jalan normal.

---

## 1. Persiapan

### 1.1 Jalankan ComfyUI
Klik dua kali:
```
D:\Program\ComfyUI\run-novelai.bat
```
Launcher otomatis memuat `NOVELAI_TOKEN` dan setting image dari `.env` proyek NovelAI-Agent, lalu membuka ComfyUI di:
```
http://127.0.0.1:8188
```

Alternatif manual:
```powershell
$env:NOVELAI_TOKEN = "pst-..."
D:\Program\ComfyUI\venv\Scripts\python.exe D:\Program\ComfyUI\main.py --cpu
```

### 1.2 Cek dependency terpasang
| Kebutuhan | Status | Catatan |
| --- | --- | --- |
| ComfyUI + venv | ✅ | `D:\Program\ComfyUI` |
| `ultralytics` | ✅ | untuk Face Detail Fix |
| `4x-UltraSharp.pth` | ✅ | `models/upscale_models/` |
| `face_yolov8n.pt` | ✅ | `models/detection/` |
| Token | ✅ | `.env` → `NOVELAI_TOKEN` |

### 1.3 Node yang tersedia (kategori **NovelAI**)
| Node | Fungsi | Output |
| --- | --- | --- |
| **NovelAI Generate Image** | text → image lewat NovelAI | `image` (batch), `info` |
| **NovelAI Image to Image** | refine gambar yang ada | `image`, `info` |
| **NovelAI Upscale (ESRGAN)** | upscale lokal 4x | `image`, `info` |
| **NovelAI Face Detail Fix** | perbaiki detail wajah (ADetailer-style) | `image`, `info` |

Semua node punya field `token` (kosongkan kalau sudah pakai env) dan menerima/mengeluarkan `IMAGE` sehingga bisa dirangkai bebas.

---

## 2. Workflow Dasar: Generate → Simpan

Paling sederhana, untuk mulai.

```
[NovelAI Generate Image] ──image──> [Save Image]
                        └──info───> (opsional) [Show Text]
```

**Langkah:**
1. Klik kanan kanvas → **Add Node → NovelAI → NovelAI Generate Image**.
2. Isi `prompt`, mis. `1girl, silver hair, night city, cinematic lighting`.
3. `style_preset`: `none` / `art-style` / `sheet-style` / `custom`.
4. `size_preset`: `portrait (832x1216)` (default).
5. Sambungkan `image` ke **Save Image** (right-click → Add Node → image → Save Image).
6. **Queue Prompt**.

**Tips:**
- `seed = -1` → acak. Seed yang dipakai tampil di `info` untuk reproduksi.
- `measure_usage = true` → `info` menampilkan delta priority & Anlas.
- Di **Opus**, generate tidak memotong Anlas (biasanya `(unlimited)`); yang terpakai hanya kuota priority.

---

## 3. Workflow Variasi: Samples 1–4

> ⚠️ **PENTING — biaya Anlas nyata.** `samples` dihitung **per gambar**. `samples=4` = **4× biaya Anlas**, bukan gratis dan bukan 1 aksi. Label `(unlimited)` di priority **hanya untuk kuota antrean cepat**, BUKAN pembebasan Anlas. Terukur di akun Opus: `samples=4` pada 832×1216/28 steps memotong **−90 Anlas (≈22.5/gambar)**. Default `samples` di node = **1**.

```
[NovelAI Generate Image (samples=4)] ──image──> [Save Image]
```

- `samples = 1..4` → satu request NovelAI menghasilkan N gambar sekaligus (batch tensor).
- `n_samples` hanya menggabungkan **HTTP request** (hemat waktu/round-trip), **tidak** menghemat Anlas.
- Output `image` berisi semua sampel; `Save Image` menyimpannya semua.
- Untuk memilih satu: sambungkan ke **Image Batch** bawaan atau gunakan `PreviewImage`.

**Hemat Anlas:** pakai `samples=1` (atau 2), pilih yang terbaik, lalu refine/upscale hanya pada gambar pilihan. Node otomatis menampilkan `~X/gambar` di `info` saat `measure_usage` aktif, plus catatan peringatan bila `samples > 1`.

---

## 4. Workflow Kualitas Penuh (rekomendasi utama)

Rangkaian lengkap untuk hasil terbaik:

```
[NovelAI Generate Image]
        │ image
        ▼
[NovelAI Face Detail Fix]   ← perbaiki wajah
        │ image
        ▼
[NovelAI Upscale (ESRGAN)]  ← pertajam resolusi
        │ image
        ▼
[Save Image]
```

**Langkah detail:**
1. **Generate** — `prompt` lengkap, `style_preset` sesuai selera, `samples=1` (atau 2 untuk pilihan).
2. **Face Detail Fix** — biarkan default (`strength 0.4`, `padding 0.4`, `confidence 0.3`, `area_target 768`). Tiap wajah di-crop, di-refine img2img, lalu ditempel balik dengan feather mask (tanpa garis sambung).
3. **Upscale** — `model_name = 4x-UltraSharp.pth`, `scale = 1.0` (4x penuh) atau `0.5` (≈2x, lebih ringan di CPU).
4. **Save Image**.

**Kapan pakai:** portrait/character art yang butuh wajah tajam dan resolusi tinggi.

**Catatan biaya:** tiap wajah = 1 panggilan img2img (memakai Anlas di tier non-Opus). Gambar dengan banyak wajah lebih mahal.

---

## 5. Workflow Refine (img2img)

Untuk memperbaiki gambar yang sudah ada (hasil lama, foto, atau hasil generate sebelumnya).

```
[Load Image] ──image──> [NovelAI Image to Image] ──image──> [Save Image]
```

atau dari hasil generate:
```
[NovelAI Generate Image] ──image──> [NovelAI Image to Image] ──image──> [NovelAI Upscale] ──> [Save Image]
```

**Parameter kunci — `strength`:**
| strength | Efek |
| --- | --- |
| 0.1–0.2 | hampir identik, hanya merapikan detail kecil |
| 0.3–0.4 | refine aman (rekomendasi awal) |
| 0.5–0.6 | perubahan sedang (gaya, warna, detail) |
| 0.7+ | banyak berubah, bisa keluar dari komposisi asli |

Ukuran output mengikuti gambar input (tidak perlu set width/height). `prompt` di img2img sebaiknya menjelaskan apa yang ingin diperbaiki, mis. `detailed face, sharp eyes, clean lines`.

---

## 6. Workflow Karakter Konsisten (chara sheet / beberapa tampilan)

Gunakan beberapa **Generate** dengan `seed` berbeda atau prompt sama + `Load Image` → **img2img** untuk menjaga konsistensi.

**Pola A — beberapa variasi seed sama:**
```
[NovelAI Generate (seed=12345)] ─> [Save]
[NovelAI Generate (seed=12345, prompt beda-pose)] ─> [Save]
```
seed sama → wajah/karakter cenderung konsisten, pose/ekspresi berubah lewat prompt.

**Pola B — refine konsisten dari satu acuan:**
```
[NovelAI Generate] ─> [Save A]
                   └─> [NovelAI img2img (strength 0.35, prompt ubah ekspresi)] ─> [Save B]
```

---

## 7. Ringkasan Parameter Penting

### Generate
| Parameter | Default | Fungsi |
| --- | --- | --- |
| `style_preset` | `none` | style dari `styles/` proyek |
| `size_preset` | `portrait (832x1216)` | ukuran; override lewat `width/height_override` |
| `steps` | 28 | kualitas vs waktu |
| `scale` | 5.0 | CFG/guidance |
| `cfg_rescale` | 0.0 | stabilkan warna saat scale tinggi |
| `sampler` | `k_euler_ancestral` | algoritma sampling |
| `samples` | 1 | jumlah gambar per request (1–4); **Anlas dikali jumlah ini** |
| `seed` | -1 | -1 = acak |
| `measure_usage` | true | tampilkan delta priority/Anlas + Anlas/gambar |

### Face Detail Fix
| Parameter | Default | Fungsi |
| --- | --- | --- |
| `strength` | 0.4 | seberapa jauh wajah diubah |
| `confidence` | 0.3 | ambang deteksi wajah (naikkan jika banyak wajah palsu terdeteksi) |
| `padding` | 0.4 | ruang konteks sekitar wajah |
| `area_target` | 768 | resolusi crop sebelum refine (kelipatan 64) |

### Upscale
| Parameter | Default | Fungsi |
| --- | --- | --- |
| `model_name` | `4x-UltraSharp.pth` | model ESRGAN di `models/upscale_models/` |
| `scale` | 1.0 | 1.0 = 4x penuh, 0.5 ≈ 2x |

---

## 8. Memilih Model & Sampler

**Model** (dropdown, tergantung tier):
- `nai-diffusion-5-full` — default, kualitas tertinggi.
- `nai-diffusion-5-full-medium` — cepat (14 steps), **mengabaikan negative prompt**.
- `nai-diffusion-5-curated` — lebih terkontrol/stabil.
- `nai-diffusion-4-5-full` / `4-full` — generasi sebelumnya.

**Sampler cepat:** `k_euler_ancestral` (default, hidup), `k_euler` (lebih stabil), `k_dpmpp_2m` (detail halus).

---

## 9. Troubleshooting

| Gejala | Penyebab | Solusi |
| --- | --- | --- |
| `NOVELAI_TOKEN belum di-set` | env tidak terbaca | Jalankan lewat `run-novelai.bat`, atau isi field `token` di node |
| `Token ditolak (401)` | token kedaluwarsa | Buat ulang persistent token di NovelAI |
| `Anlas habis (402)` | kuota/Anlas kurang | Cek `info` usage, kurangi `samples` |
| `Akses ditolak (403)` | model butuh tier tinggi | Ganti ke model yang termasuk langganan |
| `Node upscale ... tidak tersedia` | ComfyUI tidak jalan mode normal | Jalankan `main.py --cpu` (launcher sudah begitu) |
| `Model deteksi wajah tidak ditemukan` | file hilang | Pastikan `models/detection/face_yolov8n.pt` ada |
| Face Detail tidak mengubah apa pun | wajah tidak terdeteksi | Turunkan `confidence` (mis. 0.2) |
| Upscale lambat sekali | CPU-only | Pakai `scale 0.5`, atau upscale hanya gambar final |

---

## 10. Contoh Menu Cepat

| Tujuan | Node rantai | Setting kunci |
| --- | --- | --- |
| Tes cepat | Generate → Save | default (samples=1) |
| Cari ide | Generate (samples 2–4) → Save | **tiap sampel = bayar Anlas** |
| Karakter final | Generate → FaceDetail → Upscale → Save | strength 0.4, scale 1.0 |
| Hemat Anlas | Generate(samples=1) → pilih → img2img → Upscale | refine hanya yang bagus |
| Rapikan foto | Load Image → img2img → Save | strength 0.3 |
| Perbesar art lama | Load Image → Upscale → Save | scale 0.5 |
| Refine hasil sendiri | Generate → img2img(strength 0.5) → Upscale → Save | prompt detail |

---

## 11. Struktur File

```
D:\Program\ComfyUI\
├── run-novelai.bat                  launcher (auto-load .env)
├── custom_nodes\novelai\
│   ├── nodes.py                     semua node NovelAI
│   ├── __init__.py
│   └── README.md
├── models\upscale_models\4x-UltraSharp.pth
└── models\detection\face_yolov8n.pt

D:\Program\NovelAI-Agent\
├── comfyui-novelai\                 sumber node (salinan kerja)
├── styles\art-style.txt             style untuk style_preset=art-style
├── styles\sheet-style.txt           style untuk style_preset=sheet-style
└── .env                             NOVELAI_TOKEN + setting default
```

Setelah mengubah `nodes.py` di `comfyui-novelai\`, salin ke `ComfyUI\custom_nodes\novelai\` lalu restart ComfyUI.
