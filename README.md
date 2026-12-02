# NovelAI Agent

A dependency-free Node.js CLI for NovelAI. Built primarily for **image generation** (default model: NAI Diffusion V5 Full), with text/chat modes as a bonus.

See [CHANGELOG.md](./CHANGELOG.md) for release history.

## Setup

1. Get a persistent token: log in to [novelai.net](https://novelai.net) → **Settings** → **Account** → **Get Persistent API Token**.
2. Copy the environment template:
   ```powershell
   Copy-Item .env.example .env
   ```
3. Fill in the token in `.env`:
   ```
   NOVELAI_TOKEN=pst-...
   ```
4. Try generating an image:
   ```powershell
   node src/cli.js image "1girl, silver hair, night city, cinematic lighting" --out output/hero.png
   ```

No `npm install` required. To run it as `nai`, use `npm link`.

## Image

```powershell
# Default: nai-diffusion-5-full, portrait 832x1216, 28 steps
node src/cli.js image "1girl, silver hair, night city"

# Size presets: portrait | landscape | square
node src/cli.js image "mountain lake, sunrise" --size landscape

# Custom size (must be a multiple of 64)
node src/cli.js image "cat portrait" --width 768 --height 768

# Four variations at once + a reproducible seed
node src/cli.js image "1girl, red dress" --samples 4 --seed 12345

# Override model / sampler / negative prompt
node src/cli.js image "city street, rain" --model nai-diffusion-5-curated --sampler k_euler --steps 36 --negative "blurry, lowres"
```

Output is saved to `<NOVELAI_OUTPUT_DIR>/image-<timestamp>.png` (default folder `output`, or `--out`), and the seed used is printed so the image can be reproduced.

Options:

| Option | Meaning | Default |
| --- | --- | --- |
| `--model` | image model | `nai-diffusion-5-full` |
| `--size` | `portrait` / `landscape` / `square` | `portrait` |
| `--width`, `--height` | custom size (multiple of 64) | from preset |
| `--steps` | sampling steps | `NOVELAI_STEPS` (28) |
| `--scale` | guidance / CFG scale | `NOVELAI_SCALE` (5) |
| `--rescale` | CFG rescale | `NOVELAI_CFG_RESCALE` (0) |
| `--sampler` | sampler | `NOVELAI_SAMPLER` (`k_euler_ancestral`) |
| `--negative` | negative prompt | `NOVELAI_NEGATIVE_PROMPT` from `.env` |
| `--style` | art style file | `styles/art-style.txt` |
| `--no-style` | disable art style | – |
| `--samples` | number of images (1–4) | `1` |
| `--seed` | reproducible seed | random |
| `--out` | output file | `output/image-<timestamp>.png` |
| `--no-open` | do not open the image automatically | – |

Available models depend on your subscription tier. Common ones: `nai-diffusion-5-full`, `nai-diffusion-5-full-medium` (fast, 14 steps, ignores the negative prompt), `nai-diffusion-5-curated`, `nai-diffusion-4-5-full`, `nai-diffusion-3`.

## Image references (Precise Reference)

Three slots, matching NovelAI's web UI — images are sent as Director References (`director_reference_*`) to the API. Supported on V4.5/V5 models only.

```powershell
# One reference: use the character Akito as a look reference
node src/cli.js image "1girl, street, night" --char-ref akito-clean.png

# All three slots at once: character + style + outfit
node src/cli.js image "1girl, stage, singing" --char-ref akito-clean.png --style-ref style.png --outfit-ref outfit.png

# Global strength/fidelity (0-1, applied to every slot)
node src/cli.js image "1girl, street" --char-ref akito-clean.png --ref-strength 0.56 --ref-fidelity 1

# Per-slot strength can differ (per-slot overrides win over the global value)
node src/cli.js image "1girl, street" --style-ref style.png --outfit-ref outfit.png --ref-strength 0.4 --outfit-ref-strength 0.7 --ref-fidelity 1
```

| Option | Meaning | Default |
| --- | --- | --- |
| `--char-ref <file>` | character reference image | – |
| `--style-ref <file>` | style reference image | – |
| `--outfit-ref <file>` | outfit reference image | – |
| `--ref-strength <0-1>` | reference strength (`director_reference_strength_values`) | `0.6` |
| `--ref-fidelity <0-1>` | reference fidelity (sent as `1 - fidelity`) | `0.5` (1 on V5) |
| `--char-ref-strength <0-1>` | character reference strength | `--ref-strength` |
| `--style-ref-strength <0-1>` | style reference strength | `--ref-strength` |
| `--outfit-ref-strength <0-1>` | outfit reference strength | `--ref-strength` |
| `--char-ref-fidelity <0-1>` | character reference fidelity | `--ref-fidelity` |
| `--style-ref-fidelity <0-1>` | style reference fidelity | `--ref-fidelity` |
| `--outfit-ref-fidelity <0-1>` | outfit reference fidelity | `--ref-fidelity` |
| `--char-ref-same-outfit` | character reference keeps the outfit from the reference image ("Prefer same outfit", V5 only) | off |

These can also be set via env: `NOVELAI_REF_STRENGTH`, `NOVELAI_REF_FIDELITY`.

Notes:
- Files must be images (`.png`, `.jpg`, `.jpeg`, `.webp`); they are read and sent as base64 as-is.
- Web UI strength values (slider 0–5) map to the API (0–1) by dividing by 5 — e.g. Outfit 2.8 in the UI ≈ `--ref-strength 0.56`, Style 2.0 ≈ `0.4`.
- `--ref-fidelity` defaults to 1 for V5 models (the V5 API only accepts fidelity 1) and 0.5 for other models; the CLI rejects non-1 fidelity on V5 early, before sending the request.
- The `outfit` type is sent as `base_caption: "outfit"` and has been verified accepted by the V5 API (Dec 2026); the public API docs only list `character`/`style`/`character&style`.
- `--char-ref-same-outfit` mirrors the web UI's "Prefer same outfit" checkbox (V5 only, Character Reference only; in the UI it defaults off for Character Reference and on for Character & Style). With the flag, the character slot is sent as `base_caption: "character_mainoutfit"` so the outfit in the reference image carries over; without it the caption stays `"character"`. The flag requires `--char-ref` and a V5 model — the CLI rejects it early otherwise.
- Cost: each reference costs 5 Anlas (1 reference = 5, 2 = 10, etc.).

## Prompt mode: direct vs engineered

By default (`--mode direct`) the prompt is sent as-is as tags. With `--mode engineered` (or `--engineered`), your description is first turned into clean **Danbooru tags** by an LLM, then assembled together with the style and `@alias` tags:

```powershell
# Free description → structured Danbooru tags (subject, action, outfit, background, camera, lighting)
node src/cli.js image "@ichika playing a brown acoustic guitar, sitting on a bench under a tree, full body" --engineered

# Show the generated tags (to stderr) without polluting stdout
node src/cli.js image "..." --engineered --show-tags

# Single request only (cheaper, slightly less tidy)
node src/cli.js image "..." --engineered --quick

# Add negative tags automatically from context (e.g. "rain" → negative "sunny, clear sky")
node src/cli.js image "..." --engineered --smart-negative
```

| Option | Meaning | Default |
| --- | --- | --- |
| `--mode direct\|engineered` | how the prompt is sent | `direct` |
| `--engineered` | shorthand for `--mode engineered` | – |
| `--quick` | single-step engineered | off |
| `--smart-negative` | automatic negative tags from context | off |
| `--show-tags` | print the final prompt + UC (separately) to stderr | off |
| `--engineer-model` | LLM used for tag engineering | `glm-4-6` |

These can also be set globally via env: `NOVELAI_PROMPT_MODE=engineered`, `NOVELAI_ENGINEER_MODEL`.

How it works: `@alias` tags are expanded first → the LLM returns a tag brief (JSON) → the code assembles the tag order, finds camera tags (`full body`, `from side`, etc.), appends `art-style.txt`, and handles multi-character captions. `chara sheet` mode also supports `--engineered` for its extra description.

**A character name is enough.** In engineered mode, physical feature tags (hair, eyes, hair length, etc.) are **not** added automatically — NovelAI already knows the character's appearance from the name. If you describe a different appearance yourself (e.g. "short hair", "glasses"), those tags are kept.

**`--show-tags` output** prints three separate sections to stderr:

```
Brief/tags (engineered): ...        ← engineered mode only
Prompt:
<style + final positive tags>

UC (negative):
<final UC list>
```

## Prompt vs UC conflicts

The CLI ensures the same tag does not appear in both the prompt **and** the UC, with the rule: **the UC entry is removed**, never the prompt.

- If a tag is in the positive prompt (including via `@alias`/`--char` or the art style), the same tag is dropped from the UC.
- Negative-marked blocks in the style template (e.g. `-5::artist collaboration, multiple views, text::`) only lose tags that also appear in the prompt. Example: prompt contains `text` → becomes `-5::artist collaboration, multiple views::`. Other tags in the block are left alone.
- The positive prompt is never changed because of the UC.

Applies to both `image` and `chara sheet`.

## Character aliases

`characters.json` maps short names to full tags, e.g. `ichika` → `hoshino ichika (project sekai)`.

```powershell
# Inline in the prompt
node src/cli.js image "@ichika, soft smile, upper body"

# Via flag (multiple allowed, comma-separated)
node src/cli.js image "duet on stage" --char mafuyu,kanade

# List all aliases
node src/cli.js chars
```

Covers all Leo/need, MORE MORE JUMP!, Vivid BAD SQUAD, Wonderlands x Showtime, Nightcord at 25:00, and VIRTUAL SINGER characters. Unknown aliases produce an error. To add or change an alias, just edit `characters.json`.

When `--char` is given **2–4 aliases** (e.g. `--char airi,shizuku` or `--char ichika,saki,honami,shiho`), the CLI automatically uses V5 character captions with positions spread left→right so each character shows up separately — far more accurate than listing several names in one prompt.

## Character sheet

One character, several views at once (a full-body turnaround plus a shoulder-up expression sheet).

```powershell
# Default: --kind combo (turnaround + expression sheet)
node src/cli.js chara sheet --char ena

# Lock the outfit so every panel uses the same clothing
node src/cli.js chara sheet --char ena --outfit "pink cardigan, blue plaid skirt, black tights, pink backpack"

# Turnaround only, or expressions only
node src/cli.js chara sheet --char ena --kind turnaround
node src/cli.js chara sheet --char ena --kind expressions

# Extra detail appended to the sheet prompt
node src/cli.js chara sheet --char ena "winter, scarf"
```

`--outfit` adds weighted outfit tags plus anti-variation guards (`different outfit`, `outfit change`, `multiple outfits`, etc.) to the negative prompt, so every panel wears identical clothing.

The default `--size` is `landscape` (1216x832) so the turnaround row fits. Output: `<NOVELAI_OUTPUT_DIR>/sheet-<kind>-<timestamp>.png`. All other `image` options (`--steps`, `--seed`, `--out`, `--no-style`, `--no-open`) still apply.

Sheets automatically use `styles/sheet-style.txt` (a compact style: quality + pastel + flat color) instead of `styles/art-style.txt`. The long artist list in the regular style pushes the model toward a single illustration, which breaks the sheet layout — override with `--style <file>` or disable with `--no-style`.

This command automatically strips tags that would break the sheet from the negative prompt and art style: `multiple views`, `collage`, `photo collage`, `polaroid`, `multiple photos`, `photo wall`, `picture frames`, `closed eyes`, and `project sekai` (this IP tag makes the model draw a regular illustration instead of a reference sheet). The sheet negative prompt also adds copyright-line guards (`copyright notice`, `copyright text`, `credits`, `studio logo`) because the sheet layout tempts the model to draw copyright text at the bottom. Regular `image` runs are unaffected.

## Text (optional)

```powershell
node src/cli.js text "Write the opening paragraph of a noir story." --length 200
node src/cli.js text "Continue:" --context story.txt --preamble "Style: first person, short sentences."
node src/cli.js chat --save output/chat.txt
```

Commands inside `chat`: `/help`, `/exit`, `/reset`, `/model <name>`, `/save [file]`.

Active text models: `glm-4-6` (default) and `xialong-v1`, via an OpenAI-compatible streaming endpoint. Older models such as Kayra/Erato have been retired by NovelAI.

## Notes

- The default Undesired Content template lives in `NOVELAI_NEGATIVE_PROMPT` (`.env`), so it is applied to every image generation. Override for a single run with `--negative "..."` (or `--negative ""` to clear it).
- The default art style is read from `styles/art-style.txt` and prepended to the prompt. Swap the file with `--style <file>`, or disable with `--no-style`. The default path can be changed via `NOVELAI_STYLE_FILE`.
- The default output folder is set via `NOVELAI_OUTPUT_DIR` (e.g. `D:\Anime\Other\NovelAI`); when empty, `output/` inside the project is used. `--out` still wins for a single run.
- The `--ar 3:4` part of the style template is not processed by NovelAI (it is syntax from another tool); the image ratio is still determined by `--size` / `--width` / `--height`.
- After generating, the image opens automatically in the default viewer. Disable with `--no-open` (useful for scripts/batch runs).
- After each generation, the CLI also prints an account summary: tier, Anlas, usage-limit percentage (`usagelimit.Status`) with the +1% refill time, and priority actions. For Opus, priority is marked `unlimited`.
- V5 models require the `v4_prompt` structure + `params_version: 4`; the CLI fills this in automatically.
- `401` = wrong/expired token, `402` = out of Anlas or the model is not in your subscription, `403` = the model requires a higher tier.
- For `--model nai-diffusion-5-full-medium`, use `--steps 14 --negative ""` because that model ignores/rejects the negative prompt.
- The token is only read from `.env`, which is already in `.gitignore`.

## Structure

```
src/cli.js         argument parsing + image/text/chat/chara sheet commands
src/references.js  Precise Reference resolution (strength/fidelity, slots, V5 fidelity + same-outfit rules)
characters.json    character alias map -> full tags
styles/art-style.txt    art style for `image`
styles/sheet-style.txt  compact art style for `chara sheet`
src/client.js      HTTP client (image.novelai.net, text.novelai.net, SSE streaming)
src/zip.js         built-in ZIP extractor for image responses
src/env.js         .env loader
test/              unit tests for tag helpers and reference resolution (node --test test/)
```
