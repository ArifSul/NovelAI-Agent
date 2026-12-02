# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the versioning follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Image references (Precise Reference) for `image`: `--char-ref <file>`,
  `--style-ref <file>`, `--outfit-ref <file>` (max. 3 slots, matching the web UI).
  Sent as Director Reference (`director_reference_images`,
  `director_reference_descriptions`, `director_reference_strength_values`,
  `director_reference_secondary_strength_values`,
  `director_reference_information_extracted`) to the API. `--ref-strength`
  (default 0.6) and `--ref-fidelity` (default 0.5, sent as
  `1 - fidelity`) apply to all slots, but each slot can be overridden
  individually (`--<slot>-strength` / `--<slot>-fidelity`, e.g.
  `--outfit-ref-strength 0.7 --style-ref-strength 0.4`); also via env
  `NOVELAI_REF_STRENGTH` / `NOVELAI_REF_FIDELITY`. The `Reference:` log now
  shows each slot's strength/fidelity. V4.5/V5 models only
  (warning for other models). Tests: `test/references.test.js`.
- `--char-ref-same-outfit` for `image`: the V5 "Prefer same outfit" checkbox
  for the character slot (default off, matching the web UI default for
  Character Reference). With the flag, the character slot is sent as
  `base_caption: "character_mainoutfit"` so the outfit in the reference image
  carries over; without it the caption stays `"character"`. Requires
  `--char-ref` and a V5 model; the CLI rejects it early otherwise.
  The `Reference:` log marks it (`character (0.6/1, same-outfit)`).
  Covered by tests in `test/references.test.js` (3 new tests).
- Image prompt mode `--mode direct|engineered` (alias `--engineered`).
  - `engineered` turns a free-form description (Indonesian) into structured Danbooru
    tags via LLM (`glm-4-6`), then assembles the tags, art style, `@alias`,
    and multi-character captions.
  - `--quick` for single-step engineered (cheaper).
  - `--smart-negative` adds automatic UC tags from the prompt context
    (e.g. `rain` → `sunny`, `clear sky`).
  - `--engineer-model` (or `NOVELAI_ENGINEER_MODEL`) to pick the LLM that
    builds the tags.
- `--show-tags` now prints the final prompt **and** the final UC separately
  (plus the engineered brief) to stderr, without polluting stdout. Applies to
  `image` and `chara sheet`.
- Engineered mode for `chara sheet` (fills in the extra description).

### Changed
- Engineered mode **no longer adds character appearance tags** (hair, eyes,
  hair length, etc.) on its own initiative; the character name alone is enough. Appearance
  tags are still used when the user mentions them.
- Prompt vs UC conflict resolution: tags present in the positive prompt are automatically removed
  from the UC (the UC gives way, not the prompt). Applies to `image` and
  `chara sheet`.
- Negative-weighted blocks in the style template (e.g. `-5::multiple views, text::`)
  only lose the tags that match the prompt; other tags are kept.
- The final prompt's tags are automatically deduped.
- The `stripSheetConflicts` helper now shares `stripPromptTags`.

### Fixed
- Default `--ref-fidelity` is now 1 for V5 models (the V5 API only accepts
  fidelity 1; the old default of 0.5 was always rejected with 400), and the CLI rejects early
  when non-1 fidelity is used with V5, before the request is sent.
- Reference logic moved from `src/cli.js` to `src/references.js`
  (`resolveReferences`, plus `defaultFidelityForModel` / `isV5Model`);
  `test/references.test.js` now has 8 tests (3 old + 5 new).
- No more duplicate `characters.json` entries in the README Structure section.

### Internal
- New unit test `test/tags.test.js` for `flattenTags` and `dedupeTags`
  (`node --test test/`).

## [0.1.0]

### Initial
- Dependency-free CLI for NovelAI: `image`, `text`, `chat`, `chars`,
  `chara sheet`.
- Art style template, character aliases (`characters.json`), V5 character captions
  for 2–4 characters, account usage summary.
