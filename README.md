# Naveen’s Prompt Library

A local-first workspace for capturing, organizing, finding, and reusing exact prompt text.

## Run locally

```sh
npm ci
npm run dev
```

Open the exact local address printed by Vite (normally `http://127.0.0.1:5173/`). Do not open `index.html` via `file://`; Vite resolves the source modules and produces the production assets.

Create and verify the production bundle separately:

```sh
npm run build
npm run preview
```

Open `http://127.0.0.1:4173/`. Run the backup regression suite with `npm test`.

## Data and recovery

- Prompts and categories live in IndexedDB in the browser that opened the app. Search only matches prompt titles.
- Unfinished editor content is kept as one local recovery draft. A prompt record changes only when Save succeeds.
- Export Backup creates a ZIP with `manifest.json` and `library.json`. It includes prompt and category data, not appearance or reminder preferences. The ZIP is not encrypted.
- Import Backup validates the full archive before merging. Existing prompts are never overwritten; title and ID duplicates are skipped.
- Emergency Recovery preserves the accessible current database separately before rebuilding from a validated backup.
- No login, account, cloud sync, AI service, external font request, or analytics is used.

The library starts empty. Prompt and category content is never seeded.
