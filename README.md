# calender

## License

Copyright (c) 2026 Zune (https://github.com/Zune-lab)

The **code** in this repository is released under the [MIT License](./LICENSE).
You can reuse it, but you must keep the copyright notice and the license text.

Personal content (photos, names, texts, audio, documents and anything that
belongs to the people or events featured here) is **not** licensed for reuse.
Please do not present this work as your own.

Original repository: https://github.com/Zune-lab/calender

## Folder structure

```
index.html, sw.js, manifest.json   # must stay at the root: home URL + service worker scope
core/      # shared by all pages: shared.ts, theme.ts, bg-sync.ts, supabase-config.ts, CSS, globals.d.ts (types only)
assets/    # app icons
home/      # Dashboard: index.css, main.ts, index*.ts (data, shell, hero, boot)
tkb/       # Timetable: calendar.html, js/, css/, assets/, 404-error-face.html
profile/   # Redirect only; the profile lives in Settings (tkb/)
vendor/    # self-hosted libraries and fonts
config/    # tsconfig*.json (npm run typecheck)
scripts/   # build-site.js builds _site/ and the sw.js precache list; supabase-slim.js is the source of vendor/supabase.js
tests/     # npm test
supabase/  # SQL + Edge Functions;   mobile/  # Android / iOS
```

Run locally with `npm run dev`, then open http://localhost:8000. Run it again after changing code.

## Modules

The source is **ES modules** in TypeScript. Each page has one entry point (`home/main.ts`, `tkb/js/main.ts`), which esbuild bundles into one script.

- `import` what you need from other files; there is no shared global scope.
- Imported variables cannot be reassigned, so shared state lives in objects (`dash` in `home/index.ts`, `tkbState` in `tkb/js/calendar-0-state.ts`).
- Don't use `onclick="..."`. On the timetable page, add `data-on-<event>` and register the action in `tkb/js/calendar-8-events.ts`. Elsewhere, use `addEventListener`.
- Add new files to `config/tsconfig*.json`.

## Offline and self-hosted libraries

- Inter, Font Awesome, a slim Supabase build, xlsx and html2canvas are in `vendor/`. xlsx and html2canvas load only when used.
- Timetable, exams, notes and plans can be viewed offline (read-only) from the last successful load (`OfflineStore` in `shared.ts`). Logging out deletes the copy.
- Open the app once online and logged in first. The service worker does not run on `localhost`, so test offline on the HTTPS deployment.
- `npm run build` generates the precache list and cache version.

## Slim Supabase build

`vendor/supabase.js` only has `auth`, `from`, `rpc` and `functions`, with **no Realtime or Storage**. To add them, edit `scripts/supabase-slim.js`. To upgrade, change the `@supabase/*` versions in `package.json` and `X-Client-Info` in `supabase-slim.js`, then run:

```bash
npm install
npm run vendor:supabase
```

Don't edit `vendor/supabase.js` by hand.

## Build

`npm run build` bundles the CSS and JS of each page into `_site/core/<page>.bundle.css` / `.js`. Don't edit `_site/`.

- Only tags written exactly as `<script src="..."></script>` and `<link rel="stylesheet" href="...">` are merged. `vendor/*.js` is not.

## Theme on page load

Each HTML page has two small inline scripts (in `<head>` and at the top of `<body>`) that set light or dark before painting. If you change the theme rules in `core/theme.ts`, update them too.

## Push notifications

The server sends all notifications every minute through the `planner-push-cron` Edge Function and pg_cron; the app only registers the device. One-time setup: run `supabase/push_setup.sql`, deploy the function, and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a real email, or iPhone rejects it). On iPhone, add the app to the Home Screen, open it from the icon, and send a test notification from Settings. Server tests: `supabase/functions/planner-push-cron/test/`.

## Performance

- The service worker serves HTML network-first, and versioned JS/CSS, fonts and images cache-first (tested in `tests/sw.test.js`).
- Font Awesome is subset to the icons in use. After adding an `fa-...` icon, run `python3 scripts/subset-fa.py --src <full Font Awesome folder>`.
- On screens up to 1024px, or with reduced motion, background blobs stay still and nested blur is removed.
