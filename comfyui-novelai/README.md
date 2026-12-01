# NovelAI ComfyUI Node

Custom node ComfyUI yang memanggil API gambar NovelAI (`image.novelai.net`). Prompt + parameter NovelAI muncul sebagai node di graph, output-nya `IMAGE` tensor (langsung bisa disambung ke Save Image / upscale / dll).

## Install

1. Salin folder `comfyui-novelai` ini ke `ComfyUI/custom_nodes/comfyui-novelai`.
2. Install dependency (biasanya sudah ada di ComfyUI):
   ```powershell
   pip install -r requirements.txt
   ```
3. Set token NovelAI sebagai environment variable **sebelum** menjalankan ComfyUI:
   ```powershell
   $env:NOVELAI_TOKEN = "pst-..."
   ```
   Persistent token diambil di [novelai.net](https://novelai.net) → **Settings** → **Account** → **Get Persistent API Token**.
4. Restart ComfyUI. Node muncul di kategori **NovelAI** → **NovelAI Generate Image**.

Kalau tidak mau pakai env, token juga bisa diisi langsung di field `token` pada node (kosongkan kalau sudah pakai env).

## Node: NovelAI Generate Image

Input utama:

| Input | Arti | Default |
| --- | --- | --- |
| `prompt` | Prompt positif | contoh 1girl |
| `style_preset` | Art style: `none`, `art-style`, `sheet-style`, `custom` | `none` |
| `style_custom` | Style manual (dipakai saat `style_preset = custom`) | – |
| `negative_prompt` | Negative prompt (diabaikan model `*medium`) | env `NOVELAI_NEGATIVE_PROMPT` atau template bawaan |
| `model` | Model gambar | `nai-diffusion-5-full` |
| `size_preset` | Preset ukuran | `portrait (832x1216)` |
| `width_override` / `height_override` | Ukuran kustom mengabaikan preset (kelipatan 64, isi 0 = pakai preset) | 0 |
| `steps` | Sampling steps | 28 |
| `scale` | Guidance / CFG scale | 5.0 |
| `cfg_rescale` | CFG rescale | 0.0 |
| `sampler` | Sampler | `k_euler_ancestral` |
| `noise_schedule` | Noise schedule | `native` |
| `samples` | Jumlah gambar (1–4) | 1 |
| `seed` | Seed; `-1` = acak | -1 |
| `uc_preset` | Undesired Content preset | 0 |
| `measure_usage` | Ukur selisih priority/Anlas sebelum & sesudah generate (tampil di `info`) | `true` |
| `token` | Override token (opsional) | – |

Output:

- `image` — `IMAGE` tensor, RGB 0..1. Kalau `samples > 1`, semua sampel dikembalikan sebagai batch (bisa langsung dipilih/disimpan per batch).
- `info` — ringkasan `model / seed / size / steps / sampler / style / samples` untuk dicatat.

## Node: NovelAI Image to Image

Refine gambar yang sudah ada lewat endpoint `img2img` NovelAI. Masukkan `IMAGE` dari node mana pun (Generate, Load Image, Upcale, dsb).

| Input | Arti | Default |
| --- | --- | --- |
| `image` | Gambar sumber (`IMAGE`) | – |
| `prompt` | Prompt refine | `detailed, high quality, sharp focus` |
| `strength` | Seberapa jauh menyimpang dari sumber (kecil = dekat asli) | 0.3 |
| `noise` | Tambahan noise | 0.0 |
| `style_preset` / `style_custom` | Sama seperti node Generate | `none` |
| `model`, `steps`, `scale`, `cfg_rescale`, `sampler`, `noise_schedule`, `seed`, `uc_preset`, `token` | Sama seperti node Generate | – |

Ukuran mengikuti gambar input (tidak perlu set width/height).

## Node: NovelAI Upscale (ESRGAN)

Upscale hasil pakai model ESRGAN lokal (CPU/GPU). Bawaan: `4x-UltraSharp.pth` (unduh ke `ComfyUI/models/upscale_models/`).

| Input | Arti | Default |
| --- | --- | --- |
| `image` | Gambar sumber (`IMAGE`) | – |
| `model_name` | Model di `models/upscale_models/` | `4x-UltraSharp.pth` |
| `scale` | Faktor akhir relatif ke hasil 4x (1.0 = 4x penuh, 0.5 = 2x) | 1.0 |

Output `IMAGE` + `info` (ukuran hasil).

## Node: NovelAI Face Detail Fix (ADetailer-style)

Perbaiki detail wajah: deteksi wajah (YOLOv8 face), crop tiap wajah dengan padding, upscale crop, refine lewat img2img NovelAI, lalu tempel balik dengan feather mask.

Butuh `ultralytics` dan model `face_yolov8n.pt` di `ComfyUI/models/detection/`.

| Input | Arti | Default |
| --- | --- | --- |
| `image` | Gambar sumber (`IMAGE`) | – |
| `face_prompt` | Prompt khusus wajah | `detailed face, detailed eyes, sharp focus, high quality, best quality` |
| `strength` | Kekuatan refine img2img | 0.4 |
| `noise` | Tambahan noise | 0.0 |
| `confidence` | Ambang deteksi wajah | 0.3 |
| `padding` | Ruang sekitar wajah (relatif ukuran wajah) | 0.4 |
| `area_target` | Sisi terpanjang crop sebelum di-refine (px, kelipatan 64) | 768 |
| `model`, `negative_prompt`, `steps`, `scale`, `sampler`, `seed`, `token` | Sama seperti node lain | – |

Output `IMAGE` ukuran sama dengan input + `info` (jumlah wajah diproses). Diproses per gambar dalam batch.

## Catatan

- Model V5 otomatis memakai `params_version: 4` + `v4_prompt` (sama seperti CLI NovelAI-Agent). V4 memakai versi 3. V3 tanpa struktur v4.
- `nai-diffusion-5-full-medium` mengabaikan negative prompt; pakai `steps 14`.
- Error API dipetakan ke pesan yang jelas: `401` token salah, `402` Anlas habis / model tidak termasuk langganan, `403` butuh tier lebih tinggi, `429` rate limit.
- Kalau butuh semua sampel, sambungkan output `image` ke `PreviewImage`/`SaveImage` (batch sudah lengkap).
- Env opsional: `NOVELAI_IMAGE_BASE_URL` (default `https://image.novelai.net`).
- `style_preset` membaca file dari folder `styles/` proyek NovelAI-Agent (`art-style.txt`, `sheet-style.txt`). Ubah lokasi lewat env `NOVELAI_STYLE_DIR`. Style ditempel di depan prompt persis seperti CLI (`<style>, <prompt>`).
- Node Upscale butuh ComfyUI jalan mode CPU/GPU normal (`--cpu` pada mesin tanpa CUDA). Dibutuhkan `comfy_extras.nodes_upscale_model` (sudah bawaan ComfyUI).
- Node Face Detail Fix butuh `pip install ultralytics` dan model `models/detection/face_yolov8n.pt` (unduh dari repo Bingsu/adetailer). Setiap wajah = satu panggilan img2img NovelAI (memakai Anlas).
- `measure_usage` memanggil `/user/data` sebelum & sesudah generate lalu mencetak `priority before->after (delta)` + `anlas before->after`. Pakai ini untuk tahu apakah 1 batch `samples=4` dihitung 1 atau 4 priority action di akunmu. Di Opus, priority bisa `(unlimited)` sehingga generate tidak memotong Anlas.
