import base64
import io
import json
import os
import random
import zipfile

import numpy as np
import requests
import torch
from PIL import Image

IMAGE_BASE_URL = os.environ.get("NOVELAI_IMAGE_BASE_URL", "https://image.novelai.net").rstrip("/")
USER_AGENT = "novelai-comfyui/0.1.0"
REQUEST_TIMEOUT = 180

STYLE_DIR = os.environ.get("NOVELAI_STYLE_DIR", r"D:\Program\NovelAI-Agent\styles")
STYLE_FILES = {
    "art-style": "art-style.txt",
    "sheet-style": "sheet-style.txt",
}
STYLE_PRESETS = ["none", "art-style", "sheet-style", "custom"]

MODELS = [
    "nai-diffusion-5-full",
    "nai-diffusion-5-curated",
    "nai-diffusion-5-full-medium",
    "nai-diffusion-4-5-full",
    "nai-diffusion-4-5-curated",
    "nai-diffusion-4-full",
    "nai-diffusion-4-curated",
    "nai-diffusion-3",
]

SAMPLERS = [
    "k_euler_ancestral",
    "k_euler",
    "k_dpmpp_2m",
    "k_dpmpp_2s_ancestral",
    "k_dpmpp_sde",
    "k_dpmpp_2m_sde",
    "ddim",
]

NOISE_SCHEDULES = ["native", "karras", "exponential", "polyexponential"]

SIZE_PRESETS = {
    "portrait (832x1216)": (832, 1216),
    "landscape (1216x832)": (1216, 832),
    "square (1024x1024)": (1024, 1024),
    "large portrait (1024x1536)": (1024, 1536),
    "large landscape (1536x1024)": (1536, 1024),
}


def _default_detection_dir():
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(here, "..", "..", "models", "detection"),
        os.path.join(here, "..", "models", "detection"),
    ]
    for candidate in candidates:
        if os.path.isdir(candidate):
            return os.path.normpath(candidate)
    return os.path.normpath(candidates[0])


DETECTION_DIR = os.environ.get("NOVELAI_DETECTION_DIR") or _default_detection_dir()
FACE_MODEL_FILE = os.environ.get("NOVELAI_FACE_MODEL", "face_yolov8n.pt")
_FACE_MODELS = {}


def _load_face_model(model_name):
    if model_name in _FACE_MODELS:
        return _FACE_MODELS[model_name]
    try:
        from ultralytics import YOLO
    except ImportError as exc:
        raise NovelAIError("Face detail butuh package 'ultralytics'. Install: pip install ultralytics") from exc
    filepath = os.path.join(DETECTION_DIR, model_name)
    if not os.path.isfile(filepath):
        raise NovelAIError(f"Model deteksi wajah tidak ditemukan: {filepath}")
    model = YOLO(filepath)
    _FACE_MODELS[model_name] = model
    return model


class NovelAIError(Exception):
    pass


def _resolve_token(token_override):
    token = (token_override or "").strip() or (os.environ.get("NOVELAI_TOKEN") or "").strip()
    if not token:
        raise NovelAIError(
            "NOVELAI_TOKEN belum di-set. Isi environment variable NOVELAI_TOKEN "
            "(persistent token dari NovelAI > Settings > Account) atau isi field token pada node."
        )
    return token


def _build_parameters(model, width, height, steps, scale, sampler, noise_schedule, seed,
                      negative_prompt, samples, cfg_rescale, uc_preset):
    is_v4 = model.startswith(("nai-diffusion-4", "nai-diffusion-5"))
    params = {
        "width": width,
        "height": height,
        "steps": steps,
        "scale": scale,
        "sampler": sampler,
        "n_samples": samples,
        "ucPreset": uc_preset,
        "qualityToggle": True,
        "sm": False,
        "sm_dyn": False,
        "dynamic_thresholding": False,
        "controlnet_strength": 1,
        "legacy": False,
        "add_original_image": False,
        "cfg_rescale": cfg_rescale,
        "noise_schedule": noise_schedule,
        "negative_prompt": negative_prompt,
    }
    if seed is not None and seed >= 0:
        params["seed"] = seed
    return params


def _apply_v4_prompt(params, model, prompt, negative_prompt):
    if not model.startswith(("nai-diffusion-4", "nai-diffusion-5")):
        return params
    params["params_version"] = 4 if model.startswith("nai-diffusion-5") else 3
    params["v4_prompt"] = {
        "caption": {"base_caption": prompt, "char_captions": []},
        "use_coords": False,
        "use_order": True,
    }
    params["v4_negative_prompt"] = {
        "caption": {"base_caption": negative_prompt, "char_captions": []}
    }
    return params


def _resolve_style(style_preset, style_custom):
    if style_preset == "none":
        return ""
    if style_preset == "custom":
        return (style_custom or "").strip()
    filename = STYLE_FILES.get(style_preset)
    if not filename:
        raise NovelAIError(f"Preset style tidak dikenal: {style_preset}")
    filepath = os.path.join(STYLE_DIR, filename)
    if not os.path.isfile(filepath):
        raise NovelAIError(f"File style tidak ditemukan: {filepath}")
    with open(filepath, "r", encoding="utf-8") as handle:
        return handle.read().strip()


def _apply_style(style, prompt):
    trimmed = style.rstrip(", \t\r\n") if style else ""
    return f"{trimmed}, {prompt}" if trimmed else prompt


def _extract_images(archive_bytes):
    images = []
    try:
        with zipfile.ZipFile(io.BytesIO(archive_bytes)) as zf:
            for name in zf.namelist():
                if name.lower().endswith((".png", ".jpg", ".jpeg", ".webp")):
                    images.append(zf.read(name))
    except zipfile.BadZipFile:
        pass
    if not images and (archive_bytes[:8] == b"\x89PNG\r\n\x1a\n" or archive_bytes[:2] == b"\xff\xd8"):
        images.append(archive_bytes)
    if not images:
        raise NovelAIError("Respons NovelAI bukan gambar/ZIP yang valid.")
    return images


def _png_bytes_to_tensor(image_bytes):
    image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    array = np.array(image).astype(np.float32) / 255.0
    return torch.from_numpy(array)[None,]


def _images_to_batch(images):
    tensors = [_png_bytes_to_tensor(data)[0] for data in images]
    if len(tensors) == 1:
        return tensors[0][None,]
    return torch.stack(tensors, dim=0)


def _tensor_to_png_bytes(image_tensor):
    array = (image_tensor.clamp(0, 1).cpu().numpy() * 255.0).round().astype(np.uint8)
    buffer = io.BytesIO()
    Image.fromarray(array).save(buffer, format="PNG")
    return buffer.getvalue()


def _post_generate(auth, payload, timeout=REQUEST_TIMEOUT):
    try:
        response = requests.post(
            f"{IMAGE_BASE_URL}/ai/generate-image",
            json=payload,
            headers={
                "Authorization": f"Bearer {auth}",
                "Content-Type": "application/json",
                "User-Agent": USER_AGENT,
            },
            timeout=timeout,
        )
    except requests.RequestException as exc:
        raise NovelAIError(f"Gagal terhubung ke NovelAI: {exc}") from exc
    if response.status_code != 200:
        raise NovelAIError(_describe_error(response.status_code, response.text))
    return _extract_images(response.content)


def _get_usage(auth):
    try:
        response = requests.get(
            f"{IMAGE_BASE_URL}/user/data",
            headers={"Authorization": f"Bearer {auth}", "User-Agent": USER_AGENT},
            timeout=30,
        )
        if response.status_code != 200:
            return None
        data = response.json()
    except (requests.RequestException, ValueError):
        return None

    subscription = data.get("subscription") or {}
    perks = subscription.get("perks") or {}
    steps = subscription.get("trainingStepsLeft") or {}
    usage = subscription.get("usage") or {}
    priority = data.get("priority") or {}
    return {
        "tier": subscription.get("tier"),
        "anlas": (steps.get("fixedTrainingStepsLeft") or 0) + (steps.get("purchasedTrainingSteps") or 0),
        "percent": usage.get("percent"),
        "priority": priority.get("maxPriorityActions", perks.get("maxPriorityActions")),
        "unlimited_priority": bool(perks.get("unlimitedMaxPriority", False)),
    }


def _format_usage_delta(before, after, image_count=None):
    if not before or not after:
        return "usage: n/a"
    tier = {0: "Free", 1: "Tablet", 2: "Scroll", 3: "Opus"}.get(after.get("tier"), f"tier {after.get('tier')}")
    parts = [f"tier={tier}"]

    if before.get("priority") is not None and after.get("priority") is not None:
        spent = before["priority"] - after["priority"]
        suffix = " (unlimited)" if after.get("unlimited_priority") else ""
        parts.append(f"priority {before['priority']}->{after['priority']} (delta -{spent}){suffix}")
    else:
        parts.append("priority n/a")

    if before.get("anlas") is not None and after.get("anlas") is not None:
        anlas_delta = after["anlas"] - before["anlas"]
        anlas_text = f"anlas {before['anlas']}->{after['anlas']} (delta {anlas_delta:+d})"
        if image_count and anlas_delta < 0:
            anlas_text += f" ~{abs(anlas_delta) / image_count:.1f}/gambar"
        parts.append(anlas_text)

    if after.get("percent") is not None:
        parts.append(f"limit {after['percent']}%")

    return "usage: " + " | ".join(parts)


class NovelAIGenerate:
    @classmethod
    def INPUT_TYPES(cls):
        default_negative = os.environ.get(
            "NOVELAI_NEGATIVE_PROMPT",
            "lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, "
            "fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, "
            "signature, watermark, username, blurry",
        )
        return {
            "required": {
                "prompt": ("STRING", {"multiline": True, "default": "1girl, silver hair, night city, cinematic lighting"}),
                "style_preset": (STYLE_PRESETS, {"default": "none"}),
                "style_custom": ("STRING", {"multiline": True, "default": ""}),
                "negative_prompt": ("STRING", {"multiline": True, "default": default_negative}),
                "model": (MODELS, {"default": "nai-diffusion-5-full"}),
                "size_preset": (list(SIZE_PRESETS.keys()), {"default": "portrait (832x1216)"}),
                "steps": ("INT", {"default": 28, "min": 1, "max": 50}),
                "scale": ("FLOAT", {"default": 5.0, "min": 1.0, "max": 10.0, "step": 0.1}),
                "cfg_rescale": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 1.0, "step": 0.01}),
                "sampler": (SAMPLERS, {"default": "k_euler_ancestral"}),
                "noise_schedule": (NOISE_SCHEDULES, {"default": "native"}),
                "samples": ("INT", {"default": 1, "min": 1, "max": 4, "tooltip": "Jumlah gambar per request. PERHATIAN: biaya Anlas dikali jumlah ini (samples=4 = 4x Anlas). samples hanya menggabungkan HTTP request, bukan menghemat Anlas."}),
                "seed": ("INT", {"default": -1, "min": -1, "max": 0xFFFFFFFF}),
                "uc_preset": ("INT", {"default": 0, "min": 0, "max": 3}),
                "measure_usage": ("BOOLEAN", {"default": True}),
                "token": ("STRING", {"default": ""}),
            },
            "optional": {
                "width_override": ("INT", {"default": 0, "min": 0, "max": 2048, "step": 64}),
                "height_override": ("INT", {"default": 0, "min": 0, "max": 2048, "step": 64}),
            },
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("image", "info")
    FUNCTION = "generate"
    CATEGORY = "NovelAI"

    def generate(self, prompt, style_preset, style_custom, negative_prompt, model, size_preset,
                 steps, scale, cfg_rescale, sampler, noise_schedule, samples, seed, uc_preset,
                 measure_usage, token, width_override=0, height_override=0):
        auth = _resolve_token(token)

        style = _resolve_style(style_preset, style_custom)
        full_prompt = _apply_style(style, prompt)

        if width_override > 0 and height_override > 0:
            width, height = width_override, height_override
        else:
            width, height = SIZE_PRESETS[size_preset]

        actual_seed = seed if seed >= 0 else random.randint(0, 2 ** 32 - 1)

        params = _build_parameters(
            model, width, height, steps, scale, sampler, noise_schedule,
            actual_seed, negative_prompt, samples, cfg_rescale, uc_preset,
        )
        params = _apply_v4_prompt(params, model, full_prompt, negative_prompt)

        payload = {
            "input": full_prompt,
            "model": model,
            "action": "generate",
            "parameters": params,
        }

        use_before = _get_usage(auth) if measure_usage else None

        images = _post_generate(auth, payload)
        image_tensor = _images_to_batch(images)

        info = (
            f"model={model} seed={actual_seed} size={width}x{height} "
            f"steps={steps} sampler={sampler} scale={scale} rescale={cfg_rescale} "
            f"style={style_preset} samples={len(images)}"
        )

        if measure_usage:
            info = f"{info}\n{_format_usage_delta(use_before, _get_usage(auth), len(images))}"

        if len(images) > 1:
            info = f"{info}\n(catatan: samples={len(images)} = {len(images)}x biaya Anlas; samples hanya menggabungkan request, bukan menghemat)"

        return (image_tensor, info)


class NovelAIimg2img:
    @classmethod
    def INPUT_TYPES(cls):
        default_negative = os.environ.get(
            "NOVELAI_NEGATIVE_PROMPT",
            "lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, "
            "fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, "
            "signature, watermark, username, blurry",
        )
        return {
            "required": {
                "image": ("IMAGE",),
                "prompt": ("STRING", {"multiline": True, "default": "detailed, high quality, sharp focus"}),
                "style_preset": (STYLE_PRESETS, {"default": "none"}),
                "style_custom": ("STRING", {"multiline": True, "default": ""}),
                "negative_prompt": ("STRING", {"multiline": True, "default": default_negative}),
                "model": (MODELS, {"default": "nai-diffusion-5-full"}),
                "strength": ("FLOAT", {"default": 0.3, "min": 0.01, "max": 0.99, "step": 0.01}),
                "noise": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 0.99, "step": 0.01}),
                "steps": ("INT", {"default": 28, "min": 1, "max": 50}),
                "scale": ("FLOAT", {"default": 5.0, "min": 1.0, "max": 10.0, "step": 0.1}),
                "cfg_rescale": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 1.0, "step": 0.01}),
                "sampler": (SAMPLERS, {"default": "k_euler_ancestral"}),
                "noise_schedule": (NOISE_SCHEDULES, {"default": "native"}),
                "seed": ("INT", {"default": -1, "min": -1, "max": 0xFFFFFFFF}),
                "uc_preset": ("INT", {"default": 0, "min": 0, "max": 3}),
                "token": ("STRING", {"default": ""}),
            },
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("image", "info")
    FUNCTION = "refine"
    CATEGORY = "NovelAI"

    def refine(self, image, prompt, style_preset, style_custom, negative_prompt, model,
               strength, noise, steps, scale, cfg_rescale, sampler, noise_schedule,
               seed, uc_preset, token):
        auth = _resolve_token(token)

        style = _resolve_style(style_preset, style_custom)
        full_prompt = _apply_style(style, prompt)

        base = image[0] if image.dim() == 4 else image
        height, width = int(base.shape[0]), int(base.shape[1])
        png_b64 = base64.b64encode(_tensor_to_png_bytes(base)).decode("ascii")

        actual_seed = seed if seed >= 0 else random.randint(0, 2 ** 32 - 1)

        params = _build_parameters(
            model, width, height, steps, scale, sampler, noise_schedule,
            actual_seed, negative_prompt, 1, cfg_rescale, uc_preset,
        )
        params["image"] = png_b64
        params["strength"] = strength
        params["noise"] = noise
        params["extra_noise_seed"] = actual_seed
        params = _apply_v4_prompt(params, model, full_prompt, negative_prompt)

        payload = {
            "input": full_prompt,
            "model": model,
            "action": "img2img",
            "parameters": params,
        }

        images = _post_generate(auth, payload)
        image_tensor = _images_to_batch(images)

        info = (
            f"img2img model={model} seed={actual_seed} size={width}x{height} "
            f"strength={strength} noise={noise} style={style_preset}"
        )
        return (image_tensor, info)


def _describe_error(status, body):
    detail = ""
    try:
        data = json.loads(body)
        if isinstance(data, dict):
            detail = data.get("message") or data.get("error") or ""
    except Exception:
        detail = (body or "")[:300]
    suffix = f" | {detail}" if detail else ""
    if status == 400:
        return f"Permintaan ditolak (400), cek model/parameter.{suffix}"
    if status == 401:
        return f"Token ditolak (401), buat ulang persistent token.{suffix}"
    if status == 402:
        return f"Anlas habis atau model tidak termasuk langganan (402).{suffix}"
    if status == 403:
        return f"Akses ditolak (403), model butuh tier lebih tinggi.{suffix}"
    if status == 429:
        return f"Terlalu banyak permintaan (429), coba lagi nanti.{suffix}"
    return f"NovelAI error {status}.{suffix}"


def _list_upscale_models():
    folder = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "models", "upscale_models")
    try:
        files = [f for f in os.listdir(folder) if f.lower().endswith((".pth", ".safetensors", ".pt"))]
    except OSError:
        files = []
    return sorted(files) or ["4x-UltraSharp.pth"]


class NovelAIUpscale:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "image": ("IMAGE",),
                "model_name": (_list_upscale_models(), {}),
                "scale": ("FLOAT", {"default": 1.0, "min": 0.1, "max": 4.0, "step": 0.1}),
            },
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("image", "info")
    FUNCTION = "upscale"
    CATEGORY = "NovelAI"

    def upscale(self, image, model_name, scale):
        try:
            from comfy_extras.nodes_upscale_model import ImageUpscaleWithModel, UpscaleModelLoader
            import comfy.model_management as model_management
        except Exception as exc:
            raise NovelAIError(f"Node upscale ComfyUI tidak tersedia: {exc}") from exc

        loader = UpscaleModelLoader()
        (upscale_model,) = loader.load_model(model_name)

        upscaler = ImageUpscaleWithModel()
        try:
            output = upscaler.upscale(upscale_model, image)[0]
        finally:
            model_management.cleanup_models_gc()

        if abs(scale - 1.0) > 1e-3:
            import torch.nn.functional as F

            output = output.permute(0, 3, 1, 2)
            target_h = max(1, int(round(output.shape[2] * scale)))
            target_w = max(1, int(round(output.shape[3] * scale)))
            output = F.interpolate(output, size=(target_h, target_w), mode="bilinear", align_corners=False)
            output = output.permute(0, 2, 3, 1).clamp(0, 1)

        height, width = int(output.shape[1]), int(output.shape[2])
        return (output, f"upscale {model_name} -> {width}x{height}")


def _detect_faces(model, image_rgb, confidence):
    results = model.predict(image_rgb, conf=confidence, verbose=False)
    boxes = []
    if results:
        for box in results[0].boxes:
            x1, y1, x2, y2 = [float(v) for v in box.xyxy[0].tolist()]
            boxes.append((x1, y1, x2, y2))
    return boxes


def _feather_mask(size_h, size_w, fraction=0.12):
    mask = np.ones((size_h, size_w), dtype=np.float32)
    fy = max(1, int(size_h * fraction))
    fx = max(1, int(size_w * fraction))
    ramp_y = np.minimum(np.arange(size_h), np.arange(size_h)[::-1])
    ramp_x = np.minimum(np.arange(size_w), np.arange(size_w)[::-1])
    ramp_y = np.clip(ramp_y / fy, 0.0, 1.0)
    ramp_x = np.clip(ramp_x / fx, 0.0, 1.0)
    edge = np.minimum(ramp_y[:, None], ramp_x[None, :])
    return mask * edge


class NovelAIFaceDetail:
    FACE_PROMPT = "detailed face, detailed eyes, sharp focus, high quality, best quality"

    @classmethod
    def INPUT_TYPES(cls):
        default_negative = os.environ.get(
            "NOVELAI_NEGATIVE_PROMPT",
            "lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, "
            "fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, "
            "signature, watermark, username, blurry",
        )
        return {
            "required": {
                "image": ("IMAGE",),
                "face_prompt": ("STRING", {"multiline": True, "default": cls.FACE_PROMPT}),
                "negative_prompt": ("STRING", {"multiline": True, "default": default_negative}),
                "model": (MODELS, {"default": "nai-diffusion-5-full"}),
                "strength": ("FLOAT", {"default": 0.4, "min": 0.01, "max": 0.99, "step": 0.01}),
                "noise": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 0.99, "step": 0.01}),
                "confidence": ("FLOAT", {"default": 0.3, "min": 0.05, "max": 0.95, "step": 0.01}),
                "padding": ("FLOAT", {"default": 0.4, "min": 0.0, "max": 1.5, "step": 0.05}),
                "area_target": ("INT", {"default": 768, "min": 256, "max": 1536, "step": 64}),
                "steps": ("INT", {"default": 28, "min": 1, "max": 50}),
                "scale": ("FLOAT", {"default": 5.0, "min": 1.0, "max": 10.0, "step": 0.1}),
                "sampler": (SAMPLERS, {"default": "k_euler_ancestral"}),
                "seed": ("INT", {"default": -1, "min": -1, "max": 0xFFFFFFFF}),
                "token": ("STRING", {"default": ""}),
            },
        }

    RETURN_TYPES = ("IMAGE", "STRING")
    RETURN_NAMES = ("image", "info")
    FUNCTION = "fix_faces"
    CATEGORY = "NovelAI"

    def fix_faces(self, image, face_prompt, negative_prompt, model, strength, noise, confidence,
                  padding, area_target, steps, scale, sampler, seed, token):
        auth = _resolve_token(token)
        detector = _load_face_model(FACE_MODEL_FILE)

        batch = image if image.dim() == 4 else image[None,]
        outputs = []
        total_faces = 0

        for index in range(batch.shape[0]):
            base = batch[index]
            tensor_np = base.detach().cpu().numpy().astype(np.float32)
            height, width = tensor_np.shape[0], tensor_np.shape[1]
            image_uint8 = (np.clip(tensor_np, 0, 1) * 255.0).round().astype(np.uint8)

            boxes = _detect_faces(detector, image_uint8, confidence)
            result = tensor_np.copy()

            for box_index, (x1, y1, x2, y2) in enumerate(boxes):
                bw = x2 - x1
                bh = y2 - y1
                if bw <= 1 or bh <= 1:
                    continue
                cx, cy = (x1 + x2) / 2.0, (y1 + y2) / 2.0
                half_w = bw * (0.5 + padding)
                half_h = bh * (0.5 + padding)
                crop_x1 = max(0, int(round(cx - half_w)))
                crop_y1 = max(0, int(round(cy - half_h)))
                crop_x2 = min(width, int(round(cx + half_w)))
                crop_y2 = min(height, int(round(cy + half_h)))
                if crop_x2 - crop_x1 < 8 or crop_y2 - crop_y1 < 8:
                    continue

                crop = image_uint8[crop_y1:crop_y2, crop_x1:crop_x2]
                crop_pil = Image.fromarray(crop)
                scale_factor = area_target / max(crop_pil.width, crop_pil.height)
                target_w = max(64, int(round(crop_pil.width * scale_factor / 64.0)) * 64)
                target_h = max(64, int(round(crop_pil.height * scale_factor / 64.0)) * 64)
                resized = crop_pil.resize((target_w, target_h), Image.LANCZOS)

                buffer = io.BytesIO()
                resized.save(buffer, format="PNG")
                png_b64 = base64.b64encode(buffer.getvalue()).decode("ascii")

                actual_seed = seed if seed >= 0 else random.randint(0, 2 ** 32 - 1) + box_index
                params = _build_parameters(
                    model, target_w, target_h, steps, scale, sampler, "native",
                    actual_seed, negative_prompt, 1, 0.0, 0,
                )
                params["image"] = png_b64
                params["strength"] = strength
                params["noise"] = noise
                params["extra_noise_seed"] = actual_seed
                params = _apply_v4_prompt(params, model, face_prompt, negative_prompt)

                payload = {"input": face_prompt, "model": model, "action": "img2img", "parameters": params}
                refined_bytes = _post_generate(auth, payload)[0]
                refined = np.array(Image.open(io.BytesIO(refined_bytes)).convert("RGB").resize(
                    (crop_x2 - crop_x1, crop_y2 - crop_y1), Image.LANCZOS
                )).astype(np.float32) / 255.0

                mask = _feather_mask(crop_y2 - crop_y1, crop_x2 - crop_x1)
                region = result[crop_y1:crop_y2, crop_x1:crop_x2]
                blended = refined * mask[..., None] + region * (1.0 - mask[..., None])
                result[crop_y1:crop_y2, crop_x1:crop_x2] = blended
                total_faces += 1

            outputs.append(torch.from_numpy(result.astype(np.float32)))

        output_tensor = torch.stack(outputs, dim=0) if len(outputs) > 1 else outputs[0][None,]
        return (output_tensor, f"face detail: {total_faces} wajah diproses pada {len(outputs)} gambar")


NODE_CLASS_MAPPINGS = {
    "NovelAIGenerate": NovelAIGenerate,
    "NovelAIimg2img": NovelAIimg2img,
    "NovelAIUpscale": NovelAIUpscale,
    "NovelAIFaceDetail": NovelAIFaceDetail,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "NovelAIGenerate": "NovelAI Generate Image",
    "NovelAIimg2img": "NovelAI Image to Image",
    "NovelAIUpscale": "NovelAI Upscale (ESRGAN)",
    "NovelAIFaceDetail": "NovelAI Face Detail Fix (ADetailer-style)",
}
