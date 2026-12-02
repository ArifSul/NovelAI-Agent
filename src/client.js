const DEFAULT_BASE_URL = "https://text.novelai.net";
const DEFAULT_IMAGE_BASE_URL = "https://image.novelai.net";
const DEFAULT_CHAT_MODEL = "glm-4-6";
const USER_AGENT = "novelai-agent/0.1.0";

export class NovelAIError extends Error {
  constructor(message, { status, detail } = {}) {
    super(message);
    this.name = "NovelAIError";
    this.status = status;
    this.detail = detail;
  }
}

export function buildReferenceParams(references = []) {
  if (!references.length) return {};
  return {
    director_reference_images: references.map((ref) => ref.image),
    director_reference_descriptions: references.map((ref) => ({
      caption: { base_caption: referenceCaption(ref), char_captions: [] },
      legacy_uc: false,
    })),
    director_reference_strength_values: references.map((ref) => ref.strength),
    director_reference_secondary_strength_values: references.map((ref) => 1 - ref.fidelity),
    director_reference_information_extracted: references.map(() => 1.0),
  };
}

// Caption yang dikirim untuk satu reference. Checkbox "Prefer same outfit"
// di web UI V5 dikodekan lewat caption: karakter + same outfit menjadi
// "character_mainoutfit"; tanpa itu caption tetap tipe slotnya ("character",
// "style", "outfit"). Pemetaan mengikuti implementasi community ComfyUI_RS
// untuk checkbox V5 (resolveReferences sudah menjamin sameOutfit hanya
// ter-set pada model V5 dan slot karakter).
function referenceCaption(ref) {
  if (ref.type === "character" && ref.sameOutfit) return "character_mainoutfit";
  return ref.type;
}

export class NovelAIClient {
  #token;
  #baseUrl;
  #imageBaseUrl;
  #timeoutMs;

  constructor({
    token,
    baseUrl = DEFAULT_BASE_URL,
    imageBaseUrl = DEFAULT_IMAGE_BASE_URL,
    timeoutMs = 120_000,
  } = {}) {
    if (!token) throw new NovelAIError("Token NovelAI kosong.");
    this.#token = token;
    this.#baseUrl = baseUrl.replace(/\/+$/, "");
    this.#imageBaseUrl = imageBaseUrl.replace(/\/+$/, "");
    this.#timeoutMs = timeoutMs;
  }

  async chat({ messages, model = DEFAULT_CHAT_MODEL, maxTokens = 300, temperature, onToken } = {}) {
    const body = { model, messages, max_tokens: maxTokens, stream: true };
    if (temperature !== undefined) body.temperature = temperature;

    const response = await this.#send("/oa/v1/chat/completions", { body });
    return this.#readSse(response, onToken);
  }

  async getUsage() {
    const response = await this.#send("/user/data", { method: "GET", baseUrl: this.#imageBaseUrl });
    const data = await response.json();
    const subscription = data.subscription ?? {};
    const perks = subscription.perks ?? {};
    const steps = subscription.trainingStepsLeft ?? {};

    return {
      tier: subscription.tier ?? null,
      active: subscription.active ?? false,
      expiresAt: subscription.expiresAt ?? null,
      usage: subscription.usage ?? null,
      priority: data.priority ?? null,
      anlas: (steps.fixedTrainingStepsLeft ?? 0) + (steps.purchasedTrainingSteps ?? 0),
      maxPriorityActions: perks.maxPriorityActions ?? null,
      unlimitedMaxPriority: perks.unlimitedMaxPriority ?? false,
    };
  }

  async generateImage({
    prompt,
    model = "nai-diffusion-5-full",
    width = 832,
    height = 1216,
    steps = 28,
    scale = 5,
    sampler = "k_euler_ancestral",
    negativePrompt = "",
    samples = 1,
    seed,
    cfgRescale = 0,
    characterCaptions,
    references = [],
  } = {}) {
    const isV4 = /^nai-diffusion-[45]/.test(model);
    const captions = characterCaptions?.map((entry) => ({
      char_caption: entry.caption,
      centers: [{ x: entry.x ?? 0.5, y: entry.y ?? 0.5 }],
    }));
    const parameters = {
      width,
      height,
      steps,
      scale,
      sampler,
      n_samples: samples,
      ...(seed === undefined ? {} : { seed }),
      ucPreset: 0,
      qualityToggle: true,
      sm: false,
      sm_dyn: false,
      dynamic_thresholding: false,
      controlnet_strength: 1,
      legacy: false,
      add_original_image: false,
      cfg_rescale: cfgRescale,
      noise_schedule: "native",
      negative_prompt: negativePrompt,
      ...buildReferenceParams(references),
      ...(isV4
        ? {
            params_version: model.startsWith("nai-diffusion-5") ? 4 : 3,
            v4_prompt: {
              caption: { base_caption: prompt, char_captions: captions ?? [] },
              use_coords: Boolean(captions?.length),
              use_order: true,
            },
            v4_negative_prompt: { caption: { base_caption: negativePrompt, char_captions: [] } },
          }
        : {}),
    };

    const response = await this.#send("/ai/generate-image", {
      body: { input: prompt, model, action: "generate", parameters },
      baseUrl: this.#imageBaseUrl,
    });
    return Buffer.from(await response.arrayBuffer());
  }

  async #send(pathname, { method = "POST", body, baseUrl = this.#baseUrl, timeoutMs = this.#timeoutMs } = {}) {
    let response;
    try {
      response = await fetch(baseUrl + pathname, {
        method,
        headers: {
          Authorization: `Bearer ${this.#token}`,
          "Content-Type": "application/json",
          "User-Agent": USER_AGENT,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (error.name === "TimeoutError" || error.name === "AbortError") {
        throw new NovelAIError(`NovelAI tidak merespons dalam ${Math.round(timeoutMs / 1000)} detik.`);
      }
      throw new NovelAIError(`Gagal terhubung ke NovelAI: ${error.message}`);
    }

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new NovelAIError(describeError(response.status, text), {
        status: response.status,
        detail: text,
      });
    }

    return response;
  }

  async #readSse(response, onToken) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let output = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let newline;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;

        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;

        let chunk;
        try {
          chunk = JSON.parse(payload);
        } catch {
          continue;
        }

        const text = chunk.choices?.[0]?.delta?.content;
        if (typeof text === "string" && text.length > 0) {
          output += text;
          onToken?.(text);
        }
      }
    }

    return output;
  }
}

function describeError(status, body) {
  const detail = extractDetail(body);
  const suffix = detail ? `\nDetail: ${detail}` : "";
  switch (status) {
    case 400:
      return `Permintaan ditolak (400). Cek nama model dan parameter.${suffix}`;
    case 401:
      return `Token ditolak (401). Buat ulang persistent token di NovelAI > Settings > Account.${suffix}`;
    case 402:
      return "Anlas tidak cukup atau langganan tidak mencakup model ini (402).";
    case 403:
      return `Akses ditolak (403). Model ini mungkin butuh tier Opus.${suffix}`;
    case 429:
      return "Terlalu banyak permintaan (429). Tunggu sebentar lalu coba lagi.";
    case 500:
    case 502:
    case 503:
      return `Server NovelAI sedang bermasalah (${status}). Coba lagi nanti.${suffix}`;
    default:
      return `NovelAI mengembalikan error ${status}.${suffix}`;
  }
}

function extractDetail(body) {
  if (!body) return "";
  try {
    const parsed = JSON.parse(body);
    if (typeof parsed?.message === "string") return parsed.message;
    if (typeof parsed?.error === "string") return parsed.error;
  } catch {
    // body bukan JSON, tampilkan apa adanya
  }
  return body.slice(0, 500);
}
