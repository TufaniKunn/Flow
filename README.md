# Flow

Flow is a fast, private desktop voice-to-text and writing assistant for Windows, macOS and Linux. Speak naturally and Flow turns your words into the right output: a clean transcript, a polished email, a chat message, an AI prompt, meeting notes, documentation, or a custom format.

Designed and developed by **Sahil Shaikh**.

# UI

## Black Theme
<img width="1917" height="1012" alt="Screenshot 2026-12-18 211344" src="https://github.com/user-attachments/assets/a8120be7-2cc9-4423-bc3a-d4935596a04c" />

## White Theme
<img width="1917" height="1017" alt="Screenshot 2026-12-18 213026" src="https://github.com/user-attachments/assets/a373804d-3eb5-4ad3-8cef-b11476c43829" />



## Features

- **Output formats**: Classic, Structured (Email, Message, AI Prompt, Documentation, Meeting Notes, Professional, and more) and custom formats with your own instructions, tone, rules, examples and output language.
- **Context detection**: Manual, Automatic or Hybrid mode to pick the best format for each dictation.
- **Local speech recognition and optional AI writing**: Local speech recognition with Whisper, Parakeet and other GGUF models; optional writing providers including OpenAI, Gemini, Anthropic, OpenRouter, Groq, NVIDIA NIM and custom OpenAI-compatible endpoints.
- **Dictionary**: Custom vocabulary and automatic find-and-replace rules.
- **History**: Search, edit, rename, star and export your transcriptions.
- **Privacy controls**: Model profiles, local-only options and clear privacy indicators.
- **Shortcuts and automatic insertion**: Hold or tap a global shortcut and Flow types the result where your cursor is.

<img width="2688" height="1512" alt="Gemini_Generated_Image_b85c59d7f7d87c5a-clean" src="https://github.com/user-attachments/assets/1f834fae-b7fb-467b-a241-78aa53881394" />

## Development

Requirements: Rust, Bun, and CMake (for the local speech engine).

```bash
bun install
bun run tauri dev
bun run build
bun run tauri build
```

Lint and formatting:

```bash
bun run lint
bun run format
bun run check:translations
```

## Credits and license

Flow is based on the open-source Handy project and its dependencies. Flow keeps the MIT license and all required third-party attributions. Local speech recognition uses `transcribe.cpp` and `ggml`.

MIT License. Copyright (c) Sahil Shaikh and Handy contributors.
