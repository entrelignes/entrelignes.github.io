# Entrelignes Reader

A standalone, offline-first web app that opens `.elbook` packages exported by the Entrelignes desktop
app and lets you read and listen to them in any modern browser — iPad, Android phone, or computer.

Everything runs locally in the browser: packages are read with a small built-in ZIP reader and stored in
IndexedDB (book metadata, the project text, and the MP3 audio). There is no build step, no npm packages,
and **no network requests** — no CDNs, no web fonts, no analytics. Your books never leave the device.

## Features

- Open one or more `.elbook` files from your device and keep them in an offline library.
- Reading screen with original text, up to two translated languages side by side (tinted boxes), chapter
  jumps, adjustable font size, optional line numbers (on hover, always, or off), and a light/dark/auto
  theme.
- Continuous audio playback with play/pause, previous/next line, playback speed (0.75×–1.5×), and a
  Repeat after me (Off/1×/2×/3×) practice mode with timed “Your turn” pauses. The player bar shows a
  clickable current/total line counter for jumping to any line.
- Bookmarks kept on the device with the book: add one from the current line, choose one of five colours,
  write a note, browse the list, and jump back to any bookmark. When a package includes `bookmarks.json`,
  its bookmarks are imported once on first import.
- Remembers your reading position per book and your per-book translation/font/line-number settings.
- UI available in English, French, and Japanese.
- Installable PWA (web app manifest + `icon.svg`), with a service worker that caches the app shell
  when served over HTTPS or localhost.

## Serve it locally

```sh
python3 -m http.server -d web-reader 8000
```

Then open <http://localhost:8000> in your browser.

To use it offline on a phone or tablet, host the `web-reader/` folder on any static HTTPS host, open
it once, and add it to your home screen. The service worker caches the app shell; books are saved in
IndexedDB and remain readable without a connection.

## Privacy

- No network requests are made at runtime (other than loading the app's own static files when online).
- Uploaded `.elbook` files are read in the browser and stored only in this device's IndexedDB.
- Deleting a book in the library removes its text, audio, settings, reading position, and bookmarks from
  the device.
