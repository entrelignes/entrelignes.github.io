import { readZip } from './zip.js';
import { parseMiniMarkdown } from './markdown.js';
import {
  applyPracticeFillPauseState,
  areValidDocumentLines,
  filterValidDocumentLines,
  practiceElapsedMs,
  resolveEndedAudioPos,
  shouldSyncExternalPause,
  shouldSyncExternalPlay,
} from './readerHelpers.js';
import {
  saveBook,
  listBooks,
  getBook,
  getAudioBlob,
  getImageBlob,
  getBookBookmarks,
  saveBookBookmarks,
  requestPersistentStorage,
  createBlobLruCache,
  releaseImageCache,
  loadImageUrlCached,
  deleteBook,
  isQuotaExceededError,
  isValidBookId,
  isValidAudioKey,
} from './db.js';

const STRINGS = {
  en: {
    appName: 'Entrelignes Reader',
    openBook: 'Open a book (.elbook)',
    readingZip: 'Reading package…',
    importingAudio: 'Preparing audio {n}/{total}…',
    savingBook: 'Saving to device…',
    imported: 'Added “{title}”.',
    missingFiles: 'The package is missing manifest.json or book.json.',
    missingAudio: 'Audio file missing from package: {file}',
    invalidFormat: 'This file is not a valid Entrelignes book package.',
    unsupportedVersion: 'This book package version is not supported.',
    openFailed: 'Could not open the book: {error}',
    storageFull: 'Not enough storage space on this device. Remove a saved book and try again.',
    storedBooks: 'Saved books',
    noBooks: 'No books yet. Open a .elbook file to get started.',
    open: 'Open',
    delete: 'Delete',
    deleteConfirm: 'Delete “{title}” from this device?',
    replaceConfirm: '“{title}” is already saved on this device. Replace it?',
    deleteFailed: 'Could not delete the book: {error}',
    libraryError: 'Could not load the library: {error}',
    storageUsage: '{used} MB used of {quota} MB',
    theme: 'Theme',
    auto: 'Auto',
    light: 'Light',
    dark: 'Dark',
    language: 'Language',
    back: 'Library',
    chapter: 'Chapter',
    chapters: 'Jump to chapter',
    settings: 'Settings',
    translations: 'Translations',
    noTranslations: 'This book has no translations.',
    none: 'None',
    showOriginal: 'Show original text',
    pictures: 'Pictures',
    fontSize: 'Font size',
    speed: 'Speed',
    repeatAfterMe: 'Repeat after me',
    repeatOff: 'Off',
    repeatTip: 'After each sentence, the reading waits so that you can say it aloud.',
    yourTurn: 'Your turn',
    previousLine: 'Previous line',
    nextLine: 'Next line',
    play: 'Play',
    pause: 'Pause',
    playbackFailed: 'Could not play the audio.',
    noAudio: 'This line has no audio.',
    size: '{mb} MB',
    added: 'Added {date}',
    notes: 'Notes',
    notesTitle: 'Reading notes',
    notesClose: 'Close',
    lineNumbers: 'Line numbers',
    lineNumbersHover: 'On hover',
    lineNumbersAlways: 'Always',
    lineNumbersOff: 'Off',
    goToLine: 'Go to line',
    goToLinePlaceholder: 'Line number',
    go: 'Go',
    bookmarks: 'Bookmarks',
    bookmarksTitle: 'Bookmarks',
    bookmarksEmpty: 'No bookmarks yet.',
    bookmarkAdd: 'Bookmark this line',
    bookmarkEdit: 'Edit bookmark',
    bookmarkRemove: 'Remove bookmark',
    bookmarkGo: 'Go there',
    bookmarkLine: 'Line {line}',
    bookmarkNote: 'Note (optional)',
    bookmarkColor: 'Color',
    colorRed: 'Red',
    colorOrange: 'Orange',
    colorGreen: 'Green',
    colorBlue: 'Blue',
    colorPurple: 'Purple',
  },
  fr: {
    appName: 'Entrelignes Reader',
    openBook: 'Ouvrir un livre (.elbook)',
    readingZip: 'Lecture du paquet…',
    importingAudio: 'Préparation de l’audio {n}/{total}…',
    savingBook: 'Enregistrement sur l’appareil…',
    imported: '« {title} » a été ajouté.',
    missingFiles: 'Le paquet ne contient pas manifest.json ou book.json.',
    missingAudio: 'Fichier audio introuvable dans le paquet : {file}',
    invalidFormat: 'Ce fichier n’est pas un paquet de livre Entrelignes valide.',
    unsupportedVersion: 'Cette version de paquet de livre n’est pas prise en charge.',
    openFailed: 'Impossible d’ouvrir le livre : {error}',
    storageFull: 'Espace de stockage insuffisant sur cet appareil. Supprimez un livre enregistré puis réessayez.',
    storedBooks: 'Livres enregistrés',
    noBooks: 'Aucun livre pour le moment. Ouvrez un fichier .elbook pour commencer.',
    open: 'Ouvrir',
    delete: 'Supprimer',
    deleteConfirm: 'Supprimer « {title} » de cet appareil ?',
    replaceConfirm: '« {title} » est déjà enregistré sur cet appareil. Le remplacer ?',
    deleteFailed: 'Impossible de supprimer le livre : {error}',
    libraryError: 'Impossible de charger la bibliothèque : {error}',
    storageUsage: '{used} Mo utilisés sur {quota} Mo',
    theme: 'Thème',
    auto: 'Auto',
    light: 'Clair',
    dark: 'Sombre',
    language: 'Langue',
    back: 'Bibliothèque',
    chapter: 'Chapitre',
    chapters: 'Aller au chapitre',
    settings: 'Réglages',
    translations: 'Traductions',
    noTranslations: 'Ce livre n’a pas de traduction.',
    none: 'Aucune',
    showOriginal: 'Afficher le texte original',
    pictures: 'Images',
    fontSize: 'Taille du texte',
    speed: 'Vitesse',
    repeatAfterMe: 'Répétez après moi',
    repeatOff: 'Désactivé',
    repeatTip: 'Après chaque phrase, la lecture s’arrête pour que vous puissiez la dire à voix haute.',
    yourTurn: 'À vous',
    previousLine: 'Ligne précédente',
    nextLine: 'Ligne suivante',
    play: 'Lire',
    pause: 'Pause',
    playbackFailed: 'Impossible de lire l’audio.',
    noAudio: 'Aucun audio pour cette ligne.',
    size: '{mb} Mo',
    added: 'Ajouté le {date}',
    notes: 'Notes',
    notesTitle: 'Fiche de lecture',
    notesClose: 'Fermer',
    lineNumbers: 'Numéros de ligne',
    lineNumbersHover: 'Au survol',
    lineNumbersAlways: 'Toujours',
    lineNumbersOff: 'Désactivés',
    goToLine: 'Aller à la ligne',
    goToLinePlaceholder: 'Numéro de ligne',
    go: 'Aller',
    bookmarks: 'Signets',
    bookmarksTitle: 'Signets',
    bookmarksEmpty: 'Aucun signet pour le moment.',
    bookmarkAdd: 'Ajouter un signet',
    bookmarkEdit: 'Modifier le signet',
    bookmarkRemove: 'Supprimer le signet',
    bookmarkGo: 'Y aller',
    bookmarkLine: 'Ligne {line}',
    bookmarkNote: 'Note (facultatif)',
    bookmarkColor: 'Couleur',
    colorRed: 'Rouge',
    colorOrange: 'Orange',
    colorGreen: 'Vert',
    colorBlue: 'Bleu',
    colorPurple: 'Violet',
  },
  ja: {
    appName: 'Entrelignes Reader',
    openBook: '本を開く（.elbook）',
    readingZip: 'パッケージを読み込み中…',
    importingAudio: '音声を準備中 {n}/{total}…',
    savingBook: '端末に保存中…',
    imported: '「{title}」を追加しました。',
    missingFiles: 'パッケージに manifest.json または book.json がありません。',
    missingAudio: 'パッケージに音声ファイルがありません: {file}',
    invalidFormat: '有効な Entrelignes ブックパッケージではありません。',
    unsupportedVersion: 'このブックパッケージのバージョンには対応していません。',
    openFailed: '本を開けませんでした: {error}',
    storageFull: 'この端末の空き容量が足りません。保存した本を削除してからもう一度お試しください。',
    storedBooks: '保存した本',
    noBooks: 'まだ本がありません。.elbook ファイルを開いてください。',
    open: '開く',
    delete: '削除',
    deleteConfirm: '「{title}」をこの端末から削除しますか？',
    replaceConfirm: '「{title}」はすでにこの端末に保存されています。置き換えますか？',
    deleteFailed: '削除できませんでした: {error}',
    libraryError: '本の一覧を読み込めませんでした: {error}',
    storageUsage: '使用容量 {used} MB / {quota} MB',
    theme: 'テーマ',
    auto: '自動',
    light: 'ライト',
    dark: 'ダーク',
    language: '言語',
    back: '本棚',
    chapter: '章',
    chapters: '章へ移動',
    settings: '設定',
    translations: '翻訳',
    noTranslations: 'この本には翻訳がありません。',
    none: 'なし',
    showOriginal: '原文を表示',
    pictures: '画像',
    fontSize: '文字サイズ',
    speed: '再生速度',
    repeatAfterMe: 'リピート練習',
    repeatOff: 'オフ',
    repeatTip: '1文を読み終えるたびに、声に出して言えるよう間をあけます。',
    yourTurn: 'あなたの番',
    previousLine: '前の行',
    nextLine: '次の行',
    play: '再生',
    pause: '一時停止',
    playbackFailed: '音声を再生できませんでした。',
    noAudio: 'この行には音声がありません。',
    size: '{mb} MB',
    added: '追加日 {date}',
    notes: 'ノート',
    notesTitle: '読書ノート',
    notesClose: '閉じる',
    lineNumbers: '行番号',
    lineNumbersHover: 'ホバー時',
    lineNumbersAlways: '常に表示',
    lineNumbersOff: 'オフ',
    goToLine: '行へ移動',
    goToLinePlaceholder: '行番号',
    go: '移動',
    bookmarks: 'ブックマーク',
    bookmarksTitle: 'ブックマーク',
    bookmarksEmpty: 'ブックマークはまだありません。',
    bookmarkAdd: 'ブックマークを追加',
    bookmarkEdit: 'ブックマークを編集',
    bookmarkRemove: 'ブックマークを削除',
    bookmarkGo: 'この行へ移動',
    bookmarkLine: '{line} 行目',
    bookmarkNote: 'メモ（任意）',
    bookmarkColor: '色',
    colorRed: '赤',
    colorOrange: 'オレンジ',
    colorGreen: '緑',
    colorBlue: '青',
    colorPurple: '紫',
  },
};

const LANG_OPTIONS = [
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
  { value: 'ja', label: '日本語' },
];

const RATES = [0.75, 1, 1.25, 1.5];

const BOOKMARK_COLORS = ['red', 'orange', 'green', 'blue', 'purple'];
const BOOKMARK_COLOR_HEX = {
  red: '#ef4444',
  orange: '#f97316',
  green: '#22c55e',
  blue: '#3b82f6',
  purple: '#a855f7',
};
const BOOKMARK_COLOR_LABEL_KEYS = {
  red: 'colorRed',
  orange: 'colorOrange',
  green: 'colorGreen',
  blue: 'colorBlue',
  purple: 'colorPurple',
};
const BOOKMARK_EXCERPT_MAX = 80;
const BOOKMARK_NOTE_MAX = 500;
const MAX_PACKAGE_BOOKMARKS = 1000;
const MAX_PACKAGE_BOOKMARKS_BYTES = 1024 * 1024;

function isBookmarkColor(value) {
  return typeof value === 'string' && BOOKMARK_COLORS.includes(value);
}

function makeWebExcerpt(text) {
  return Array.from(String(text || '')).slice(0, BOOKMARK_EXCERPT_MAX).join('');
}

function newBookmarkId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function lineTextForBookmark(line) {
  if (!line || typeof line !== 'object') return '';
  const raw =
    line.displayText !== null && line.displayText !== undefined && line.displayText !== ''
      ? line.displayText
      : line.readingText || '';
  return String(raw);
}

function normalizeStoredBookmarks(bookId, stored) {
  if (!Array.isArray(stored)) return [];
  const result = [];
  for (const item of stored) {
    if (!item || typeof item !== 'object') continue;
    if (typeof item.id !== 'string' || !item.id) continue;
    if (!Number.isInteger(item.lineIndex) || item.lineIndex < 0) continue;
    if (!isBookmarkColor(item.color)) continue;
    result.push({
      id: item.id,
      bookId,
      bookTitle: typeof item.bookTitle === 'string' ? item.bookTitle : '',
      bookAuthor: typeof item.bookAuthor === 'string' ? item.bookAuthor : '',
      lineIndex: item.lineIndex,
      excerpt: typeof item.excerpt === 'string' ? makeWebExcerpt(item.excerpt) : '',
      color: item.color,
      note: typeof item.note === 'string' ? Array.from(item.note).slice(0, BOOKMARK_NOTE_MAX).join('') : '',
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
      machine: typeof item.machine === 'string' && item.machine ? item.machine : 'web',
    });
  }
  return result;
}

async function loadBookmarks(bookId) {
  try {
    const idbStored = await getBookBookmarks(bookId);
    if (idbStored !== null) {
      return normalizeStoredBookmarks(bookId, idbStored);
    }
  } catch {
    // Fall back to legacy localStorage copy below.
  }
  const legacyKey = `avreader:bookmarks:${bookId}`;
  const legacyRaw = safeGetItem(legacyKey);
  if (!legacyRaw) return [];
  const migrated = normalizeStoredBookmarks(bookId, loadJson(legacyKey, []));
  if (migrated.length > 0) {
    saveBookBookmarks(bookId, migrated)
      .then(() => {
        try {
          localStorage.removeItem(legacyKey);
        } catch {
          // ignore
        }
      })
      .catch(() => {});
  }
  return migrated;
}

function saveBookmarks(s) {
  if (!s || !s.book) return;
  const bookId = s.book.id;
  const list = s.bookmarks || [];
  saveBookBookmarks(bookId, list)
    .then(() => {
      try {
        localStorage.removeItem(`avreader:bookmarks:${bookId}`);
      } catch {
        // ignore
      }
    })
    .catch(() => {
      safeSetItem(`avreader:bookmarks:${bookId}`, JSON.stringify(list));
    });
}

function bookmarkForLine(s, lineIndex) {
  return (s.bookmarks || []).find((bookmark) => bookmark.lineIndex === lineIndex) || null;
}

function markBookmarkRibbons(s) {
  for (let pos = 0; pos < s.cards.length; pos += 1) {
    const card = s.cards[pos];
    if (!card) continue;
    const existing = card.querySelector('.bookmark-ribbon');
    if (existing) existing.remove();
    const bookmark = bookmarkForLine(s, pos);
    if (bookmark) {
      card.appendChild(
        h('span', {
          class: 'bookmark-ribbon',
          'aria-hidden': 'true',
          style: { background: BOOKMARK_COLOR_HEX[bookmark.color] || BOOKMARK_COLOR_HEX.red },
        }),
      );
    }
    card.classList.toggle('bookmarked', !!bookmark);
    const button = card.querySelector('.bookmark-line');
    if (button) {
      button.setAttribute('aria-label', bookmark ? t('bookmarkEdit') : t('bookmarkAdd'));
      button.setAttribute('title', bookmark ? t('bookmarkEdit') : t('bookmarkAdd'));
      button.setAttribute('aria-pressed', String(!!bookmark));
      if (bookmark) button.style.color = BOOKMARK_COLOR_HEX[bookmark.color] || '';
      else button.style.removeProperty('color');
    }
  }
}

function updateBookmarkButton(s) {
  if (!s || !s.bookmarkBtn) return;
  const count = (s.bookmarks || []).length;
  s.bookmarkBtn.textContent = `🔖 ${t('bookmarks')}${count ? ` (${count})` : ''}`;
  s.bookmarkBtn.setAttribute('aria-label', t('bookmarksTitle'));
}

function findBookmarkLine(s, lineIndex, excerpt) {
  const lines = s.lines || [];
  if (Number.isInteger(lineIndex) && lineIndex >= 0 && lineIndex < lines.length) return lineIndex;
  const needle = String(excerpt || '').trim();
  if (!needle) return null;
  let starts = null;
  let contains = null;
  for (let pos = 0; pos < lines.length; pos += 1) {
    const text = lineTextForBookmark(lines[pos]);
    if (text.startsWith(needle)) {
      if (starts === null || Math.abs(pos - lineIndex) < Math.abs(starts - lineIndex)) starts = pos;
    } else if (text.includes(needle)) {
      if (contains === null || Math.abs(pos - lineIndex) < Math.abs(contains - lineIndex)) contains = pos;
    }
  }
  return starts !== null ? starts : contains;
}

async function importBookmarksFromPackage(entries, manifest, project) {
  const bytes = entries.get('bookmarks.json');
  if (!bytes) return;
  const bookId = project.id;
  const marker = `avreader:bookmarks-imported:${bookId}`;
  if (safeGetItem(marker)) return;
  try {
    if (bytes.byteLength > MAX_PACKAGE_BOOKMARKS_BYTES) return;
    const payload = JSON.parse(new TextDecoder('utf-8').decode(bytes));
    if (!payload || typeof payload !== 'object' || payload.version !== 1) return;
    if (!Array.isArray(payload.bookmarks)) return;
    const lines = project.document && Array.isArray(project.document.lines) ? project.document.lines : [];
    const bookTitle = String(manifest.title || project.document.title || '');
    const bookAuthor = String(manifest.author || project.document.author || '');
    const now = new Date().toISOString();
    const imported = [];
    for (const raw of payload.bookmarks.slice(0, MAX_PACKAGE_BOOKMARKS)) {
      if (!raw || typeof raw !== 'object' || raw.deleted === true) continue;
      if (raw.bookId !== undefined && raw.bookId !== bookId) continue;
      if (!Number.isInteger(raw.lineIndex) || raw.lineIndex < 0) continue;
      const lineIndex = findBookmarkLine(
        { lines },
        raw.lineIndex,
        typeof raw.excerpt === 'string' ? raw.excerpt : '',
      );
      if (lineIndex === null) continue;
      imported.push({
        id: typeof raw.id === 'string' && raw.id ? raw.id : newBookmarkId(),
        bookId,
        bookTitle,
        bookAuthor,
        lineIndex,
        excerpt: typeof raw.excerpt === 'string'
          ? makeWebExcerpt(raw.excerpt)
          : makeWebExcerpt(lineTextForBookmark(lines[lineIndex])),
        color: isBookmarkColor(raw.color) ? raw.color : 'orange',
        note: typeof raw.note === 'string' ? Array.from(raw.note).slice(0, BOOKMARK_NOTE_MAX).join('') : '',
        createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now,
        updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : now,
        machine: typeof raw.machine === 'string' && raw.machine ? raw.machine : 'web',
      });
    }
    const existing = await loadBookmarks(bookId);
    const byId = new Map();
    for (const bookmark of [...existing, ...imported]) {
      const previous = byId.get(bookmark.id);
      if (!previous || (Date.parse(bookmark.updatedAt) || 0) >= (Date.parse(previous.updatedAt) || 0)) {
        byId.set(bookmark.id, bookmark);
      }
    }
    const merged = Array.from(byId.values());
    await saveBookBookmarks(bookId, merged);
    try {
      localStorage.removeItem(`avreader:bookmarks:${bookId}`);
    } catch {
      // ignore
    }
    safeSetItem(marker, '1');
  } catch {
    // Ignore malformed bookmark files; the book itself still imports.
  }
}

function pickInitialLang() {
  try {
    const stored = localStorage.getItem('avreader:lang');
    if (stored && STRINGS[stored]) return stored;
  } catch {
    // ignore storage failures
  }
  const nav = (typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en').toLowerCase();
  if (nav.startsWith('ja')) return 'ja';
  if (nav.startsWith('fr')) return 'fr';
  return 'en';
}

let uiLang = pickInitialLang();
let root = null;
let session = null;
let libraryRefs = null;
let audioUrl = null;
let playToken = 0;
let practiceTimer = null;

const audio = new Audio();
audio.preload = 'auto';

function t(key, vars) {
  const table = STRINGS[uiLang] || STRINGS.en;
  let template = table[key] !== undefined ? table[key] : STRINGS.en[key] !== undefined ? STRINGS.en[key] : key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      template = template.replaceAll(`{${name}}`, String(value));
    }
  }
  return template;
}

function langName(code) {
  if (!code) return '';
  try {
    if (typeof Intl !== 'undefined' && Intl.DisplayNames) {
      const display = new Intl.DisplayNames([uiLang], { type: 'language' });
      const name = display.of(code);
      if (name) return name;
    }
  } catch {
    // fall through
  }
  return String(code).toUpperCase();
}

function safeGetItem(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore storage failures
  }
}

function loadJson(key, fallback) {
  const raw = safeGetItem(key);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  safeSetItem(key, JSON.stringify(value));
}

function getThemePref() {
  const pref = safeGetItem('avreader:theme');
  return pref === 'light' || pref === 'dark' || pref === 'auto' ? pref : 'auto';
}

function applyTheme() {
  const pref = getThemePref();
  if (pref === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = pref;
}

function themeLabel(pref) {
  if (pref === 'light') return t('light');
  if (pref === 'dark') return t('dark');
  return t('auto');
}

function refreshThemeButtons() {
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.textContent = `${t('theme')}: ${themeLabel(getThemePref())}`;
  });
}

function cycleTheme() {
  const order = ['auto', 'light', 'dark'];
  const next = order[(order.indexOf(getThemePref()) + 1) % order.length];
  safeSetItem('avreader:theme', next);
  applyTheme();
  refreshThemeButtons();
}

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') {
        el.className = value;
      } else if (key === 'text') {
        el.textContent = String(value);
      } else if (key === 'on') {
        for (const [eventName, handler] of Object.entries(value)) {
          el.addEventListener(eventName, handler);
        }
      } else if (key === 'dataset') {
        Object.assign(el.dataset, value);
      } else if (key === 'style') {
        for (const [styleName, styleValue] of Object.entries(value)) {
          el.style.setProperty(styleName, styleValue);
        }
      } else if (key in el && typeof value !== 'string') {
        el[key] = value;
      } else {
        el.setAttribute(key, value === true ? '' : String(value));
      }
    }
  }
  const appendChild = (child) => {
    if (child === null || child === undefined || child === false) return;
    if (typeof child === 'string' || typeof child === 'number') {
      el.appendChild(document.createTextNode(String(child)));
    } else if (Array.isArray(child)) {
      child.forEach(appendChild);
    } else {
      el.appendChild(child);
    }
  };
  children.forEach(appendChild);
  return el;
}

function isValidImageBytes(bytes, file) {
  if (!bytes || bytes.byteLength < 12) return false;
  const ext = String(file).split('.').pop().toLowerCase();
  if (ext === 'jpg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (ext === 'png') {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return sig.every((value, i) => bytes[i] === value);
  }
  if (ext === 'gif') {
    const sig = [0x47, 0x49, 0x46, 0x38];
    return sig.every((value, i) => bytes[i] === value);
  }
  if (ext === 'webp') {
    const riff = [0x52, 0x49, 0x46, 0x46];
    const webp = [0x57, 0x45, 0x42, 0x50];
    return (
      riff.every((value, i) => bytes[i] === value) &&
      webp.every((value, i) => bytes[8 + i] === value)
    );
  }
  return false;
}

function renderInlineNodes(nodes) {
  return nodes.map((node) => {
    if (node.type === 'text') return document.createTextNode(node.text);
    if (node.type === 'strong') {
      return h('strong', null, renderInlineNodes(node.children));
    }
    if (node.type === 'emphasis') {
      return h('em', null, renderInlineNodes(node.children));
    }
    if (node.type === 'link') {
      return h(
        'a',
        { href: node.href, target: '_blank', rel: 'noopener noreferrer' },
        renderInlineNodes(node.children),
      );
    }
    return document.createTextNode('');
  });
}

function buildNotesMarkdown(source) {
  const rootEl = h('div', { class: 'notes-markdown' });
  for (const block of parseMiniMarkdown(source)) {
    if (block.type === 'heading') {
      const tag = block.level === 1 ? 'h1' : block.level === 2 ? 'h2' : 'h3';
      rootEl.appendChild(h(tag, null, renderInlineNodes(block.children)));
    } else if (block.type === 'paragraph') {
      rootEl.appendChild(h('p', null, renderInlineNodes(block.children)));
    } else if (block.type === 'bulletList' || block.type === 'numberedList') {
      const tag = block.type === 'bulletList' ? 'ul' : 'ol';
      rootEl.appendChild(
        h(
          tag,
          null,
          block.items.map((item) => h('li', null, renderInlineNodes(item))),
        ),
      );
    } else if (block.type === 'blockquote') {
      rootEl.appendChild(h('blockquote', null, renderInlineNodes(block.children)));
    } else if (block.type === 'hr') {
      rootEl.appendChild(h('hr'));
    }
  }
  return rootEl;
}

function setUiLang(lang) {
  if (!STRINGS[lang] || lang === uiLang) return;
  uiLang = lang;
  safeSetItem('avreader:lang', lang);
  document.documentElement.lang = lang;
  renderLibrary();
}

function langSelectElement() {
  const select = h(
    'select',
    {
      class: 'lang-select',
      'aria-label': t('language'),
      on: {
        change: (event) => setUiLang(event.target.value),
      },
    },
    LANG_OPTIONS.map((opt) => h('option', { value: opt.value, text: opt.label })),
  );
  select.value = uiLang;
  return select;
}

function themeButton() {
  return h('button', {
    class: 'btn ghost',
    type: 'button',
    'data-theme-toggle': '1',
    on: { click: cycleTheme },
    text: `${t('theme')}: ${themeLabel(getThemePref())}`,
  });
}

function clearPractice(s) {
  if (practiceTimer !== null) {
    clearTimeout(practiceTimer);
    practiceTimer = null;
  }
  if (s) {
    s.practicePause = null;
    removePracticePauseUI(s);
  }
}

function removePracticePauseUI(s) {
  if (!s || !s.screen) return;
  for (const el of s.screen.querySelectorAll('.practice-turn')) el.remove();
}

function renderPracticePauseUI(s) {
  removePracticePauseUI(s);
  const info = s.practicePause;
  if (!info || !s.screen) return;
  const card = s.cards[info.pos];
  const body = card ? card.querySelector('.line-body') : null;
  if (!body) return;
  const row = h('div', { class: 'practice-turn', role: 'status', 'aria-live': 'polite' });
  row.appendChild(h('span', { class: 'practice-turn-label', text: t('yourTurn') }));
  if (info.total > 1) {
    row.appendChild(h('span', { class: 'practice-turn-count', text: `${info.pass}/${info.total}` }));
  }
  const track = h('span', { class: 'practice-turn-track' });
  const fill = h('span', { class: 'practice-turn-fill' });
  fill.style.animationDuration = `${info.durationMs}ms`;
  const elapsed = practiceElapsedMs(info);
  if (elapsed > 0) {
    fill.style.animationDelay = `-${elapsed}ms`;
  }
  applyPracticeFillPauseState(fill, info.paused);
  track.appendChild(fill);
  row.appendChild(track);
  body.appendChild(row);
}

function updatePracticePauseUIState(s) {
  const info = s && s.practicePause;
  if (!info || !s.screen) return;
  const card = s.cards[info.pos];
  const fill = card ? card.querySelector('.practice-turn-fill') : null;
  if (fill) {
    applyPracticeFillPauseState(fill, info.paused);
  } else {
    renderPracticePauseUI(s);
  }
}

function schedulePracticePause(s) {
  const info = s.practicePause;
  if (!info) return;
  info.startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  practiceTimer = setTimeout(() => {
    if (session !== s || s.practicePause !== info) return;
    practiceTimer = null;
    finishPracticePause(s);
  }, info.remainingMs);
}

function beginPracticePause(s, pos, pass, total, durationMs) {
  clearPractice(s);
  const info = {
    pos,
    pass,
    total,
    durationMs,
    remainingMs: durationMs,
    startedAt: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    paused: false,
  };
  s.practicePause = info;
  s.isPlaying = true;
  renderPracticePauseUI(s);
  updatePlayerUI();
  schedulePracticePause(s);
}

function finishPracticePause(s) {
  const info = s.practicePause;
  if (!info) return;
  if (practiceTimer !== null) {
    clearTimeout(practiceTimer);
    practiceTimer = null;
  }
  const next = nextAudioPos(s, info.pos + 1);
  clearPractice(s);
  s.audioPos = null;
  if (next !== null) {
    startLine(next);
  } else {
    s.isPlaying = false;
    updatePlayerUI();
  }
}

function pausePractice(s) {
  const info = s.practicePause;
  if (!info || info.paused) return;
  if (practiceTimer !== null) {
    clearTimeout(practiceTimer);
    practiceTimer = null;
  }
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  info.remainingMs = Math.max(0, info.remainingMs - (now - info.startedAt));
  info.paused = true;
  s.isPlaying = false;
  updatePracticePauseUIState(s);
  updatePlayerUI();
}

function resumePractice(s) {
  const info = s.practicePause;
  if (!info || !info.paused) return;
  info.paused = false;
  s.isPlaying = true;
  updatePracticePauseUIState(s);
  updatePlayerUI();
  schedulePracticePause(s);
}

function repeatPauseMs(durationSeconds, playbackRate) {
  const rate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const duration =
    Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0;
  return Math.max(1000, Math.round(((duration * 1000) / rate) * 1.1) + 300);
}

function endSession() {
  playToken += 1;
  clearPractice(session);
  try {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  } catch {
    // ignore
  }
  if (audioUrl) {
    URL.revokeObjectURL(audioUrl);
    audioUrl = null;
  }
  if (session) {
    closePictureViewer(session);
    if (Array.isArray(session.pictureObservers)) {
      for (const observer of session.pictureObservers) observer.disconnect();
      session.pictureObservers = [];
    }
    releaseImageCache(session.imageUrls, session.imagePromises, (url) => URL.revokeObjectURL(url));
    if (session.blobCache) session.blobCache.clear();
  }
  session = null;
}

audio.addEventListener('ended', () => {
  const s = session;
  if (!s) return;
  const finishedPos = resolveEndedAudioPos(s);
  if (s.repeatTotal > 0 && s.repeatPass > 0) {
    if (s.repeatPass < s.repeatTotal) {
      const token = playToken;
      s.repeatPass += 1;
      try {
        audio.currentTime = 0;
      } catch {
        // ignore
      }
      audio.playbackRate = s.rate;
      const promise = audio.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {
          if (token !== playToken || session !== s) return;
          clearPractice(s);
          s.isPlaying = false;
          updatePlayerUI();
          setPlayerMessage(t('playbackFailed'));
        });
      }
      return;
    }
    beginPracticePause(
      s,
      finishedPos,
      s.repeatPass,
      s.repeatTotal,
      repeatPauseMs(audio.duration, s.rate),
    );
    return;
  }
  const next = nextAudioPos(s, finishedPos + 1);
  if (next !== null) {
    startLine(next);
  } else {
    s.isPlaying = false;
    s.audioPos = null;
    updatePlayerUI();
  }
});

audio.addEventListener('pause', () => {
  const s = session;
  if (shouldSyncExternalPause(s, audio)) {
    s.isPlaying = false;
    updatePlayerUI();
  }
});

audio.addEventListener('play', () => {
  const s = session;
  if (shouldSyncExternalPlay(s)) {
    s.isPlaying = true;
    updatePlayerUI();
  }
});

audio.addEventListener('error', () => {
  const s = session;
  if (!s) return;
  clearPractice(s);
  s.isPlaying = false;
  updatePlayerUI();
  if (s.audioPos !== null) setPlayerMessage(t('playbackFailed'));
});

function lineKeyForPos(s, pos) {
  const line = s.lines[pos];
  if (!line) return null;
  const byIndex = line.index !== undefined ? s.lineAudioKeys.get(Number(line.index)) : undefined;
  if (byIndex) return byIndex;
  return s.lineAudioKeys.get(pos) || null;
}

function nextAudioPos(s, fromPos) {
  for (const p of s.audioPositions) {
    if (p >= fromPos) return p;
  }
  return null;
}

function prevAudioPos(s, beforePos) {
  for (let i = s.audioPositions.length - 1; i >= 0; i -= 1) {
    if (s.audioPositions[i] < beforePos) return s.audioPositions[i];
  }
  return null;
}

function setAudioSource(blob) {
  if (audioUrl) {
    URL.revokeObjectURL(audioUrl);
    audioUrl = null;
  }
  audioUrl = URL.createObjectURL(blob);
  audio.src = audioUrl;
}

async function getBlobCached(s, key) {
  if (s.blobCache.has(key)) return s.blobCache.get(key);
  const blob = await getAudioBlob(s.book.id, key);
  if (blob) s.blobCache.set(key, blob);
  return blob;
}

function setPlayerMessage(message) {
  if (session && session.messageEl) session.messageEl.textContent = message || '';
}

function updateLineCounter(s) {
  if (!s || !s.lineCounter) return;
  const total = s.lines.length;
  const current = total > 0 && Number.isInteger(s.currentPos) ? s.currentPos + 1 : 0;
  s.lineCounter.textContent = `${current} / ${total}`;
  s.lineCounter.setAttribute('aria-label', `${t('goToLine')} (${current} / ${total})`);
  s.lineCounter.setAttribute('title', t('goToLine'));
}

function updatePlayerUI() {
  const s = session;
  if (!s) return;
  if (s.playBtn) {
    s.playBtn.textContent = s.isPlaying ? '⏸' : '▶';
    s.playBtn.setAttribute('aria-label', s.isPlaying ? t('pause') : t('play'));
  }
  if (s.repeatSelect) {
    s.repeatSelect.value = String(s.repeatMode || 0);
  }
  updateLineCounter(s);
}

function scrollCard(card, smooth) {
  if (!card) return;
  const rect = card.getBoundingClientRect();
  const target = window.scrollY + rect.top - Math.max(120, window.innerHeight * 0.28);
  window.scrollTo({ top: Math.max(0, target), behavior: smooth ? 'smooth' : 'auto' });
}

function selectPos(pos, options) {
  const s = session;
  if (!s) return;
  const opts = options || {};
  if (!Number.isInteger(pos) || pos < 0 || pos >= s.lines.length) return;
  const previous = s.currentPos;
  if (previous !== null && previous !== undefined && previous !== pos) {
    const oldCard = s.cards[previous];
    if (oldCard) oldCard.classList.remove('current');
  }
  s.currentPos = pos;
  const card = s.cards[pos];
  if (card) card.classList.add('current');
  if (opts.record !== false) safeSetItem(`avreader:pos:${s.book.id}`, String(pos));
  updateChapterSelect();
  updateLineCounter(s);
  if (opts.scroll && card) scrollCard(card, !!opts.smooth);
}

function updateChapterSelect() {
  const s = session;
  if (!s || !s.chapterSelect) return;
  const line = s.lines[s.currentPos];
  if (!line) return;
  let chapter = s.chapters.find((c) => Number(c.index) === Number(line.chapterIndex));
  if (!chapter) {
    for (const c of s.chapters) {
      if (Number(c.startLineIndex) <= s.currentPos) chapter = c;
    }
  }
  if (chapter && chapter.index !== undefined) s.chapterSelect.value = String(chapter.index);
}

async function startLine(pos, options) {
  const s = session;
  if (!s) return false;
  const opts = options || {};
  if (!Number.isInteger(pos) || pos < 0 || pos >= s.lines.length) return false;
  clearPractice(s);
  try {
    audio.pause();
  } catch {
    // ignore
  }
  const token = ++playToken;
  const line = s.lines[pos];
  const practiceable = !!line && line.type !== 'chapter';
  s.repeatTotal = practiceable ? s.repeatMode || 0 : 0;
  s.repeatPass = s.repeatTotal > 0 ? 1 : 0;
  selectPos(pos, { scroll: true, smooth: opts.smooth !== false, record: true });
  const key = lineKeyForPos(s, pos);
  if (!key) {
    s.repeatTotal = 0;
    s.repeatPass = 0;
    setPlayerMessage(t('noAudio'));
    if (s.isPlaying) {
      s.isPlaying = false;
      updatePlayerUI();
    }
    return false;
  }
  setPlayerMessage('');
  try {
    const blob = await getBlobCached(s, key);
    if (token !== playToken || session !== s) return false;
    if (!blob) {
      s.repeatTotal = 0;
      s.repeatPass = 0;
      setPlayerMessage(t('noAudio'));
      if (s.isPlaying) {
        s.isPlaying = false;
        updatePlayerUI();
      }
      return false;
    }
    setAudioSource(blob);
    s.audioPos = pos;
    audio.playbackRate = s.rate;
    s.isPlaying = true;
    updatePlayerUI();
    const promise = audio.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch(() => {
        if (token !== playToken || session !== s) return;
        s.isPlaying = false;
        updatePlayerUI();
        setPlayerMessage(t('playbackFailed'));
      });
    }
    if (token !== playToken || session !== s) return false;
    return true;
  } catch (err) {
    if (token !== playToken || session !== s) return false;
    s.isPlaying = false;
    updatePlayerUI();
    setPlayerMessage(t('playbackFailed'));
    return false;
  }
}

function togglePlay() {
  const s = session;
  if (!s) return;
  if (s.isPlaying) {
    if (s.practicePause) {
      pausePractice(s);
      return;
    }
    audio.pause();
    s.isPlaying = false;
    updatePlayerUI();
    return;
  }
  if (s.practicePause && s.practicePause.paused) {
    resumePractice(s);
    return;
  }
  if (s.audioPos === s.currentPos && audioUrl && audio.src) {
    setPlayerMessage('');
    audio.playbackRate = s.rate;
    s.isPlaying = true;
    updatePlayerUI();
    const promise = audio.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch(() => {
        if (session !== s) return;
        s.isPlaying = false;
        updatePlayerUI();
        setPlayerMessage(t('playbackFailed'));
      });
    }
    return;
  }
  const key = lineKeyForPos(s, s.currentPos);
  const target = key ? s.currentPos : nextAudioPos(s, s.currentPos);
  if (target === null) {
    setPlayerMessage(t('noAudio'));
    return;
  }
  startLine(target);
}

function goPrev() {
  const s = session;
  if (!s) return;
  const target = prevAudioPos(s, s.currentPos);
  if (target !== null) {
    startLine(target);
  } else if (lineKeyForPos(s, s.currentPos)) {
    startLine(s.currentPos);
  }
}

function goNext() {
  const s = session;
  if (!s) return;
  const target = nextAudioPos(s, s.currentPos + 1);
  if (target !== null) startLine(target);
}

function buildSettings(s) {
  const stored = loadJson(`avreader:settings:${s.book.id}`, {});
  const src = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  const available = s.translatedLangs;
  const availableSet = new Set(available);
  let chosen = null;
  if (Array.isArray(src.shownTranslations)) {
    chosen = src.shownTranslations.filter((lang) => typeof lang === 'string' && availableSet.has(lang));
  } else if (typeof src.trans1 === 'string' || typeof src.trans2 === 'string') {
    chosen = [];
    for (const lang of [src.trans1, src.trans2]) {
      if (typeof lang === 'string' && lang !== 'none' && availableSet.has(lang) && !chosen.includes(lang)) {
        chosen.push(lang);
      }
    }
  } else {
    chosen = available.slice(0, 2);
  }
  const chosenSet = new Set(chosen);
  const settings = {
    shownTranslations: available.filter((lang) => chosenSet.has(lang)),
    showOriginal: src.showOriginal !== false,
    showPictures: src.showPictures !== false,
    fontSize: Number.isFinite(Number(src.fontSize)) ? Math.round(Number(src.fontSize)) : 18,
    lineNumbers: ['hover', 'always', 'off'].includes(src.lineNumbers) ? src.lineNumbers : 'hover',
  };
  if (typeof src.showOriginal !== 'boolean') settings.showOriginal = true;
  settings.fontSize = Math.min(28, Math.max(14, settings.fontSize));
  return settings;
}

function saveSettings(s) {
  saveJson(`avreader:settings:${s.book.id}`, s.settings);
}

function refreshBookmarkUI(s) {
  if (!s) return;
  markBookmarkRibbons(s);
  updateBookmarkButton(s);
  if (s.bookmarksOpen && typeof s.renderBookmarkSheet === 'function') s.renderBookmarkSheet();
}

function setBookmarkSheetOpen(s, open) {
  if (!s) return;
  s.bookmarksOpen = !!open;
  if (s.bookmarkSheet) s.bookmarkSheet.hidden = !s.bookmarksOpen;
  if (s.bookmarkBtn) s.bookmarkBtn.setAttribute('aria-expanded', String(s.bookmarksOpen));
  if (s.bookmarksOpen && typeof s.renderBookmarkSheet === 'function') s.renderBookmarkSheet();
}

function openBookmarkSheet(s) {
  if (!s) return;
  if (s.notesSheet) s.notesSheet.hidden = true;
  s.notesOpen = false;
  if (s.notesBtn) s.notesBtn.setAttribute('aria-expanded', 'false');
  setBookmarkSheetOpen(s, true);
}

function addBookmarkAt(s, pos) {
  if (!s) return;
  if (bookmarkForLine(s, pos)) {
    openBookmarkSheet(s);
    return;
  }
  const line = s.lines[pos];
  if (!line) return;
  const storedColor = safeGetItem('avreader:bookmark-color');
  const color = isBookmarkColor(storedColor) ? storedColor : 'orange';
  const now = new Date().toISOString();
  s.bookmarks.push({
    id: newBookmarkId(),
    bookId: s.book.id,
    bookTitle: String(s.book.title || ''),
    bookAuthor: String(s.book.author || ''),
    lineIndex: pos,
    excerpt: makeWebExcerpt(lineTextForBookmark(line)),
    color,
    note: '',
    createdAt: now,
    updatedAt: now,
    machine: 'web',
  });
  saveBookmarks(s);
  refreshBookmarkUI(s);
  openBookmarkSheet(s);
}

function buildLineCard(s, line, pos) {
  const isChapter = line.type === 'chapter';
  const bookmark = bookmarkForLine(s, pos);
  const card = h('article', {
    class: `line-card${isChapter ? ' chapter-card' : ''}${line.type === 'dialogue' ? ' dialogue-card' : ''}${bookmark ? ' bookmarked' : ''}`,
    dataset: { pos: String(pos) },
  });
  const lineNumber = h('span', {
    class: 'line-number',
    'aria-hidden': 'true',
    text: String(pos + 1),
  });
  if (bookmark) {
    card.appendChild(
      h('span', {
        class: 'bookmark-ribbon',
        'aria-hidden': 'true',
        style: { background: BOOKMARK_COLOR_HEX[bookmark.color] || BOOKMARK_COLOR_HEX.orange },
      }),
    );
  }
  const playBtn = h('button', {
    class: 'play-line',
    type: 'button',
    'aria-label': t('play'),
    title: t('play'),
    text: '▶',
    on: {
      click: (event) => {
        event.stopPropagation();
        startLine(pos);
      },
    },
  });
  const bookmarkBtn = h('button', {
    class: 'bookmark-line',
    type: 'button',
    'aria-label': bookmark ? t('bookmarkEdit') : t('bookmarkAdd'),
    title: bookmark ? t('bookmarkEdit') : t('bookmarkAdd'),
    'aria-pressed': String(!!bookmark),
    text: '🔖',
    on: {
      click: (event) => {
        event.stopPropagation();
        if (bookmarkForLine(s, pos)) openBookmarkSheet(s);
        else addBookmarkAt(s, pos);
      },
    },
  });
  if (bookmark) bookmarkBtn.style.color = BOOKMARK_COLOR_HEX[bookmark.color] || '';
  const actions = h('div', { class: 'line-actions' }, playBtn, bookmarkBtn);
  const body = h('div', { class: 'line-body' });
  const text =
    line.displayText !== null && line.displayText !== undefined && line.displayText !== ''
      ? String(line.displayText)
      : String(line.readingText || '');

  if (isChapter) {
    body.appendChild(h('h2', { class: 'chapter-heading', text }));
  } else {
    if (line.type === 'dialogue' && line.character) {
      body.appendChild(h('div', { class: 'speaker-label', text: String(line.character) }));
    }
    if (s.settings.showOriginal) {
      body.appendChild(h('p', { class: 'original-text', text }));
    }
  }

  const shown = new Set(s.settings.shownTranslations || []);
  let visualIndex = 0;
  s.translatedLangs.forEach((lang) => {
    if (!shown.has(lang)) return;
    const translations = line.translations;
    if (!translations || typeof translations !== 'object') return;
    const raw = translations[lang];
    if (typeof raw !== 'string' || raw.trim() === '') return;
    const alt = visualIndex % 2 === 1;
    visualIndex += 1;
    body.appendChild(
      h(
        'div',
        { class: `translation-box${alt ? ' translation-2' : ''}` },
        h('span', { class: 'translation-lang', text: langName(lang) }),
        h('p', { class: 'translation-text', text: raw }),
      ),
    );
  });

  card.append(lineNumber, actions, body);
  card.addEventListener('click', (event) => {
    if (event.target && event.target.closest && event.target.closest('button')) return;
    selectPos(pos);
  });
  return card;
}

function closePictureViewer(s) {
  const viewer = s && s.viewer;
  if (!viewer) return;
  window.removeEventListener('keydown', viewer.onKey);
  if (viewer.el && viewer.el.parentNode) viewer.el.parentNode.removeChild(viewer.el);
  s.viewer = null;
}

function openPictureViewer(s, url, alt) {
  closePictureViewer(s);
  const closeBtn = h('button', {
    class: 'picture-viewer-close',
    type: 'button',
    'aria-label': t('notesClose'),
    title: t('notesClose'),
    text: '✕',
    on: {
      click: (event) => {
        event.stopPropagation();
        closePictureViewer(s);
      },
    },
  });
  const overlay = h(
    'div',
    {
      class: 'picture-viewer',
      role: 'dialog',
      'aria-modal': 'true',
      on: {
        click: () => closePictureViewer(s),
      },
    },
    closeBtn,
    h('img', {
      class: 'picture-viewer-img',
      src: url,
      alt: alt || '',
      title: alt || undefined,
      on: { click: (event) => event.stopPropagation() },
    }),
  );
  const onKey = (event) => {
    if (event.key === 'Escape') closePictureViewer(s);
  };
  window.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  s.viewer = { el: overlay, onKey };
}

function showPictureImage(s, picture, holder, url) {
  holder.textContent = '';
  holder.appendChild(
    h('img', {
      class: 'book-picture-img',
      src: url,
      alt: picture.alt || '',
      title: picture.alt || undefined,
      loading: 'lazy',
      on: {
        click: () => openPictureViewer(s, url, picture.alt || ''),
      },
    }),
  );
}

function loadPicture(s, picture, holder) {
  loadImageUrlCached({
    file: picture.file,
    imageUrls: s.imageUrls,
    imagePromises: s.imagePromises,
    fetchBlob: () => getImageBlob(s.book.id, picture.file),
    isActive: () => session === s && s.settings.showPictures,
    createUrl: (blob) => URL.createObjectURL(blob),
  }).then((url) => {
    if (!url || session !== s || !holder.isConnected) return;
    showPictureImage(s, picture, holder, url);
  });
}

function appendPicturesForLine(s, lineIndex, fragment) {
  if (!s.settings.showPictures) return;
  const pictures = s.imagesByLine.get(lineIndex);
  if (!pictures || pictures.length === 0) return;
  for (const picture of pictures) {
    const holder = h('figure', { class: 'book-picture' });
    fragment.appendChild(holder);
    if (typeof IntersectionObserver === 'undefined') {
      loadPicture(s, picture, holder);
    } else {
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          if (session === s && holder.isConnected) loadPicture(s, picture, holder);
        }
      });
      s.pictureObservers.push(observer);
      observer.observe(holder);
    }
  }
}

function renderLines(s) {
  const list = s.listEl;
  if (!list) return;
  if (Array.isArray(s.pictureObservers)) {
    for (const observer of s.pictureObservers) observer.disconnect();
  }
  s.pictureObservers = [];
  list.textContent = '';
  s.cards = [];
  const fragment = document.createDocumentFragment();
  s.lines.forEach((line, pos) => {
    const lineIndex = Number.isFinite(Number(line.index)) ? Number(line.index) : pos;
    appendPicturesForLine(s, lineIndex, fragment);
    const card = buildLineCard(s, line, pos);
    s.cards.push(card);
    fragment.appendChild(card);
  });
  appendPicturesForLine(s, s.lines.length, fragment);
  list.appendChild(fragment);
  if (s.currentPos !== null && s.currentPos !== undefined && s.cards[s.currentPos]) {
    s.cards[s.currentPos].classList.add('current');
  }
  if (s.practicePause) renderPracticePauseUI(s);
  markBookmarkRibbons(s);
  updateBookmarkButton(s);
}

function rerenderLinesPreservingPosition(s) {
  const marker = s.cards[s.currentPos];
  const beforeTop = marker ? marker.getBoundingClientRect().top : null;
  renderLines(s);
  if (beforeTop !== null && s.cards[s.currentPos]) {
    const afterTop = s.cards[s.currentPos].getBoundingClientRect().top;
    window.scrollBy(0, afterTop - beforeTop);
  }
}

function renderReading() {
  const s = session;
  if (!s || !root) return;
  root.textContent = '';

  const screen = h('div', {
    class: 'screen reader-screen',
    dataset: { lineNumbers: s.settings.lineNumbers || 'hover' },
    style: { '--reader-font-size': `${s.settings.fontSize}px` },
  });
  s.screen = screen;

  const listEl = h('main', { class: 'lines' });
  s.listEl = listEl;
  s.pictureObservers = [];

  const chapterOptions = s.chapters.map((chapter) =>
    h('option', {
      value: String(chapter.index),
      text: chapter.title ? String(chapter.title) : `${t('chapter')} ${chapter.index}`,
    }),
  );
  const chapterSelect = h(
    'select',
    {
      class: 'chapter-select',
      'aria-label': t('chapters'),
      on: {
        change: (event) => {
          const chapter = s.chapters.find((c) => String(c.index) === event.target.value);
          if (!chapter) return;
          playToken += 1;
          clearPractice(s);
          audio.pause();
          s.isPlaying = false;
          s.audioPos = null;
          updatePlayerUI();
          const start = Math.min(
            s.lines.length - 1,
            Math.max(0, Number.isFinite(Number(chapter.startLineIndex)) ? Number(chapter.startLineIndex) : 0),
          );
          selectPos(start, { scroll: true, smooth: true, record: true });
        },
      },
    },
    chapterOptions,
  );
  s.chapterSelect = chapterSelect;

  const settingsBtn = h('button', {
    class: 'btn ghost',
    type: 'button',
    'aria-label': t('settings'),
    'aria-expanded': String(!!s.settingsOpen),
    text: `⚙ ${t('settings')}`,
    on: {
      click: () => {
        s.settingsOpen = !s.settingsOpen;
        if (panel) panel.hidden = !s.settingsOpen;
        settingsBtn.setAttribute('aria-expanded', String(!!s.settingsOpen));
      },
    },
  });

  const noteLangs = Object.keys(s.notes || {}).sort((a, b) => {
    const bookLang = String(s.language || '').toLowerCase().split(/[-_]/)[0];
    if (a === bookLang && b !== bookLang) return -1;
    if (b === bookLang && a !== bookLang) return 1;
    return a.localeCompare(b);
  });
  const hasNotes = noteLangs.length > 0;
  let notesSheet = null;
  let renderNoteIfNeeded = null;
  const notesBtn = hasNotes
    ? h('button', {
        class: 'btn ghost notes-btn',
        type: 'button',
        'aria-label': t('notesTitle'),
        'aria-expanded': String(!!s.notesOpen),
        text: `📝 ${t('notes')}`,
        on: {
          click: () => {
            s.notesOpen = !s.notesOpen;
            if (s.notesOpen) {
              renderNoteIfNeeded?.();
              setBookmarkSheetOpen(s, false);
            }
            if (notesSheet) notesSheet.hidden = !s.notesOpen;
            notesBtn.setAttribute('aria-expanded', String(!!s.notesOpen));
          },
        },
      })
    : null;

  const bookmarkBtn = h('button', {
    class: 'btn ghost bookmark-btn',
    type: 'button',
    'aria-label': t('bookmarksTitle'),
    'aria-expanded': String(!!s.bookmarksOpen),
    text: `🔖 ${t('bookmarks')}`,
    on: {
      click: () => {
        if (s.bookmarksOpen) setBookmarkSheetOpen(s, false);
        else openBookmarkSheet(s);
      },
    },
  });
  s.bookmarkBtn = bookmarkBtn;
  s.notesBtn = notesBtn;

  const top = h(
    'header',
    { class: 'top-bar' },
    h('button', {
      class: 'btn ghost',
      type: 'button',
      text: `← ${t('back')}`,
      on: { click: () => renderLibrary() },
    }),
    h('div', { class: 'top-title', text: s.book.title || '' }),
    h('div', { class: 'top-actions' }, chapterSelect, bookmarkBtn, notesBtn, settingsBtn),
  );

  const translationRows = [];
  if (s.translatedLangs.length > 0) {
    translationRows.push(
      h('div', { class: 'setting-group-title', text: t('translations') }),
    );
    for (const lang of s.translatedLangs) {
      const toggle = h('input', {
        type: 'checkbox',
        class: 'switch',
        'aria-label': langName(lang),
        on: {
          change: (event) => {
            const checked = event.target.checked;
            const current = new Set(s.settings.shownTranslations || []);
            if (checked) current.add(lang);
            else current.delete(lang);
            s.settings.shownTranslations = s.translatedLangs.filter((code) => current.has(code));
            saveSettings(s);
            rerenderLinesPreservingPosition(s);
          },
        },
      });
      toggle.checked = (s.settings.shownTranslations || []).includes(lang);
      translationRows.push(
        h(
          'label',
          { class: 'setting-row setting-check translation-toggle' },
          h('span', { text: langName(lang) }),
          toggle,
        ),
      );
    }
  } else {
    translationRows.push(
      h('div', { class: 'setting-group-note', text: t('noTranslations') }),
    );
  }

  const showOriginalInput = h('input', {
    type: 'checkbox',
    on: {
      change: (event) => {
        s.settings.showOriginal = event.target.checked;
        saveSettings(s);
        rerenderLinesPreservingPosition(s);
      },
    },
  });
  showOriginalInput.checked = s.settings.showOriginal;

  const picturesInput = h('input', {
    type: 'checkbox',
    on: {
      change: (event) => {
        s.settings.showPictures = event.target.checked;
        saveSettings(s);
        if (!s.settings.showPictures) {
          closePictureViewer(s);
          releaseImageCache(s.imageUrls, s.imagePromises, (url) => URL.revokeObjectURL(url));
        }
        rerenderLinesPreservingPosition(s);
      },
    },
  });
  picturesInput.checked = s.settings.showPictures;

  const pictureRows =
    Array.isArray(s.images) && s.images.length > 0
      ? [
          h(
            'label',
            { class: 'setting-row setting-check' },
            h('span', { text: t('pictures') }),
            picturesInput,
          ),
        ]
      : [];

  const fontSizeValue = h('span', { class: 'font-size-value', text: `${s.settings.fontSize}px` });
  const fontSizeInput = h('input', {
    type: 'range',
    min: '14',
    max: '28',
    step: '1',
    'aria-label': t('fontSize'),
    on: {
      input: (event) => {
        const value = Math.min(28, Math.max(14, Number(event.target.value) || 18));
        s.settings.fontSize = value;
        saveSettings(s);
        screen.style.setProperty('--reader-font-size', `${value}px`);
        fontSizeValue.textContent = `${value}px`;
      },
    },
  });
  fontSizeInput.value = String(s.settings.fontSize);

  const lineNumbersSelect = h(
    'select',
    {
      class: 'speed-select line-numbers-select',
      'aria-label': t('lineNumbers'),
      on: {
        change: (event) => {
          const value = ['hover', 'always', 'off'].includes(event.target.value)
            ? event.target.value
            : 'hover';
          s.settings.lineNumbers = value;
          saveSettings(s);
          screen.dataset.lineNumbers = value;
        },
      },
    },
    [
      h('option', { value: 'hover', text: t('lineNumbersHover') }),
      h('option', { value: 'always', text: t('lineNumbersAlways') }),
      h('option', { value: 'off', text: t('lineNumbersOff') }),
    ],
  );
  lineNumbersSelect.value = s.settings.lineNumbers || 'hover';

  const panel = h(
    'section',
    { class: 'settings-panel' },
    h(
      'div',
      { class: 'settings-grid' },
      ...translationRows,
      h(
        'label',
        { class: 'setting-row setting-check' },
        h('span', { text: t('showOriginal') }),
        showOriginalInput,
      ),
      ...pictureRows,
      h(
        'label',
        { class: 'setting-row' },
        h('span', { text: t('fontSize') }),
        h('span', { class: 'range-wrap' }, fontSizeInput, fontSizeValue),
      ),
      h(
        'label',
        { class: 'setting-row' },
        h('span', { text: t('lineNumbers') }),
        lineNumbersSelect,
      ),
      h('div', { class: 'setting-row' }, h('span', { text: t('theme') }), themeButton()),
    ),
  );
  panel.hidden = !s.settingsOpen;

  if (hasNotes) {
    const tabsEl = h('div', { class: 'notes-tabs' });
    const contentEl = h('div', { class: 'notes-content' });
    const closeBtn = h('button', {
      class: 'btn ghost notes-close',
      type: 'button',
      'aria-label': t('notesClose'),
      title: t('notesClose'),
      text: '✕',
      on: {
        click: () => {
          s.notesOpen = false;
          notesSheet.hidden = true;
          notesBtn.setAttribute('aria-expanded', 'false');
        },
      },
    });
    const active = noteLangs.includes(s.notesLang) ? s.notesLang : noteLangs[0];
    s.notesLang = active;
    const renderNote = () => {
      tabsEl.textContent = '';
      contentEl.textContent = '';
      for (const lang of noteLangs) {
        tabsEl.appendChild(
          h('button', {
            class: `notes-tab${lang === s.notesLang ? ' active' : ''}`,
            type: 'button',
            'aria-pressed': String(lang === s.notesLang),
            text: langName(lang),
            on: {
              click: () => {
                s.notesLang = lang;
                renderNote();
              },
            },
          }),
        );
      }
      contentEl.appendChild(buildNotesMarkdown(s.notes[s.notesLang] || ''));
    };
    notesSheet = h(
      'aside',
      { class: 'notes-sheet', 'aria-label': t('notesTitle') },
      h(
        'div',
        { class: 'notes-header' },
        h('h2', { class: 'notes-title', text: t('notesTitle') }),
        closeBtn,
      ),
      tabsEl,
      contentEl,
    );
    let notesRendered = false;
    renderNoteIfNeeded = () => {
      if (notesRendered) return;
      notesRendered = true;
      renderNote();
    };
    notesSheet.hidden = !s.notesOpen;
    if (s.notesOpen) renderNoteIfNeeded();
  }
  s.notesSheet = notesSheet;

  const bookmarkContentEl = h('div', { class: 'bookmark-list' });
  const bookmarkSheet = h(
    'aside',
    { class: 'notes-sheet bookmark-sheet', 'aria-label': t('bookmarksTitle') },
    h(
      'div',
      { class: 'notes-header' },
      h('h2', { class: 'notes-title', text: t('bookmarksTitle') }),
      h('button', {
        class: 'btn ghost notes-close',
        type: 'button',
        'aria-label': t('notesClose'),
        title: t('notesClose'),
        text: '✕',
        on: { click: () => setBookmarkSheetOpen(s, false) },
      }),
    ),
    bookmarkContentEl,
  );
  bookmarkSheet.hidden = !s.bookmarksOpen;
  s.bookmarkSheet = bookmarkSheet;
  s.renderBookmarkSheet = () => {
    bookmarkContentEl.textContent = '';
    const sorted = [...(s.bookmarks || [])].sort(
      (a, b) => a.lineIndex - b.lineIndex || a.id.localeCompare(b.id),
    );
    if (sorted.length === 0) {
      bookmarkContentEl.appendChild(
        h('p', { class: 'bookmark-empty', text: t('bookmarksEmpty') }),
      );
      return;
    }
    for (const bookmark of sorted) {
      const colorButtons = BOOKMARK_COLORS.map((color) =>
        h('button', {
          class: `bookmark-color-btn${bookmark.color === color ? ' active' : ''}`,
          type: 'button',
          'aria-label': `${t('bookmarkColor')}: ${t(BOOKMARK_COLOR_LABEL_KEYS[color])}`,
          title: t(BOOKMARK_COLOR_LABEL_KEYS[color]),
          'aria-pressed': String(bookmark.color === color),
          style: { background: BOOKMARK_COLOR_HEX[color] },
          on: {
            click: () => {
              bookmark.color = color;
              bookmark.updatedAt = new Date().toISOString();
              safeSetItem('avreader:bookmark-color', color);
              saveBookmarks(s);
              refreshBookmarkUI(s);
            },
          },
        }),
      );
      const noteInput = h('input', {
        class: 'bookmark-note-input',
        type: 'text',
        maxlength: String(BOOKMARK_NOTE_MAX),
        placeholder: t('bookmarkNote'),
        'aria-label': t('bookmarkNote'),
        value: bookmark.note || '',
        on: {
          input: (event) => {
            bookmark.note = String(event.target.value || '').slice(0, BOOKMARK_NOTE_MAX);
            bookmark.updatedAt = new Date().toISOString();
            saveBookmarks(s);
          },
        },
      });
      const excerpt =
        bookmark.excerpt ||
        makeWebExcerpt(lineTextForBookmark(s.lines[bookmark.lineIndex]));
      bookmarkContentEl.appendChild(
        h(
          'div',
          { class: 'bookmark-item', dataset: { id: bookmark.id } },
          h(
            'div',
            { class: 'bookmark-item-head' },
            h('span', {
              class: 'bookmark-line-label',
              text: t('bookmarkLine', { line: bookmark.lineIndex + 1 }),
            }),
            h('span', { class: 'bookmark-swatch', style: { background: BOOKMARK_COLOR_HEX[bookmark.color] } }),
          ),
          h('p', { class: 'bookmark-excerpt', text: excerpt || t('bookmarkLine', { line: bookmark.lineIndex + 1 }) }),
          h('div', { class: 'bookmark-colors' }, colorButtons),
          noteInput,
          h(
            'div',
            { class: 'bookmark-item-actions' },
            h('button', {
              class: 'btn primary',
              type: 'button',
              text: t('bookmarkGo'),
              on: {
                click: () => {
                  setBookmarkSheetOpen(s, false);
                  selectPos(bookmark.lineIndex, { scroll: true, smooth: true, record: true });
                },
              },
            }),
            h('button', {
              class: 'btn ghost',
              type: 'button',
              text: t('bookmarkRemove'),
              on: {
                click: () => {
                  s.bookmarks = s.bookmarks.filter((item) => item.id !== bookmark.id);
                  saveBookmarks(s);
                  refreshBookmarkUI(s);
                },
              },
            }),
          ),
        ),
      );
    }
  };
  s.renderBookmarkSheet();
  updateBookmarkButton(s);

  const prevBtn = h('button', {
    class: 'player-btn',
    type: 'button',
    'aria-label': t('previousLine'),
    title: t('previousLine'),
    text: '⏮',
    on: { click: goPrev },
  });
  const playBtn = h('button', {
    class: 'player-btn primary-play',
    type: 'button',
    'aria-label': t('play'),
    text: '▶',
    on: { click: togglePlay },
  });
  const nextBtn = h('button', {
    class: 'player-btn',
    type: 'button',
    'aria-label': t('nextLine'),
    title: t('nextLine'),
    text: '⏭',
    on: { click: goNext },
  });
  const speedSelect = h(
    'select',
    {
      class: 'speed-select',
      'aria-label': t('speed'),
      on: {
        change: (event) => {
          const rate = Number(event.target.value);
          if (!RATES.includes(rate)) return;
          s.rate = rate;
          audio.playbackRate = rate;
          safeSetItem('avreader:rate', String(rate));
        },
      },
    },
    RATES.map((rate) => h('option', { value: String(rate), text: `${rate}×` })),
  );
  speedSelect.value = String(s.rate);
  const repeatSelect = h(
    'select',
    {
      class: 'speed-select repeat-select',
      'aria-label': t('repeatAfterMe'),
      title: t('repeatTip'),
      on: {
        change: (event) => {
          const mode = Number(event.target.value);
          if (![0, 1, 2, 3].includes(mode)) return;
          s.repeatMode = mode;
          safeSetItem('avreader:repeat', String(mode));
          updatePlayerUI();
        },
      },
    },
    [
      h('option', { value: '0', text: t('repeatOff') }),
      h('option', { value: '1', text: '1×' }),
      h('option', { value: '2', text: '2×' }),
      h('option', { value: '3', text: '3×' }),
    ],
  );
  repeatSelect.value = String(s.repeatMode || 0);
  const repeatOption = h(
    'label',
    { class: 'repeat-option', title: t('repeatTip') },
    h('span', { class: 'repeat-label', text: t('repeatAfterMe') }),
    repeatSelect,
  );
  const lineCounter = h('button', {
    class: 'player-btn line-counter',
    type: 'button',
    'aria-label': t('goToLine'),
    title: t('goToLine'),
    text: '0 / 0',
    on: {
      click: () => {
        goToForm.hidden = !goToForm.hidden;
        if (!goToForm.hidden) {
          goToInput.value = String((s.currentPos || 0) + 1);
          goToInput.focus();
          goToInput.select();
        }
      },
    },
  });
  const goToInput = h('input', {
    class: 'go-to-input',
    type: 'number',
    min: '1',
    max: String(Math.max(1, s.lines.length)),
    step: '1',
    inputmode: 'numeric',
    placeholder: t('goToLinePlaceholder'),
    'aria-label': t('goToLinePlaceholder'),
  });
  const goToForm = h(
    'form',
    {
      class: 'go-to-form',
      hidden: true,
      on: {
        submit: (event) => {
          event.preventDefault();
          const n = Number(goToInput.value);
          if (!Number.isFinite(n) || !goToInput.value.trim()) {
            goToInput.focus();
            goToInput.select();
            return;
          }
          const target = Math.max(1, Math.min(s.lines.length, Math.trunc(n)));
          goToForm.hidden = true;
          selectPos(target - 1, { scroll: true, smooth: true, record: true });
        },
      },
    },
    goToInput,
    h('button', { class: 'btn primary', type: 'submit', text: t('go') }),
    h('button', {
      class: 'btn ghost',
      type: 'button',
      'aria-label': t('notesClose'),
      title: t('notesClose'),
      text: '✕',
      on: { click: () => { goToForm.hidden = true; } },
    }),
  );
  goToInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') goToForm.hidden = true;
  });
  const messageEl = h('div', { class: 'player-message', role: 'status' });
  s.playBtn = playBtn;
  s.repeatSelect = repeatSelect;
  s.lineCounter = lineCounter;
  s.messageEl = messageEl;

  const playerBar = h(
    'footer',
    { class: 'player-bar' },
    h('div', { class: 'player-controls' }, prevBtn, playBtn, nextBtn, lineCounter),
    h('div', { class: 'player-options' }, speedSelect, repeatOption),
    goToForm,
    messageEl,
  );

  renderLines(s);
  // The panel lives inside the sticky top bar so it is visible wherever the reader has scrolled.
  top.append(panel);
  screen.append(top, listEl, playerBar);
  if (notesSheet) screen.appendChild(notesSheet);
  screen.appendChild(bookmarkSheet);
  root.appendChild(screen);

  updatePlayerUI();
  updateChapterSelect();
  audio.playbackRate = s.rate;
  document.title = s.book.title ? `${s.book.title} — ${t('appName')}` : t('appName');
}

async function openBook(bookId) {
  try {
    const book = await getBook(bookId);
    if (!book) return;
    const project = book.project && typeof book.project === 'object' ? book.project : {};
    const doc = project.document && typeof project.document === 'object' ? project.document : {};
    const lines = filterValidDocumentLines(doc.lines);
    const chapters = Array.isArray(doc.chapters)
      ? doc.chapters.filter((c) => c && typeof c === 'object')
      : [];
    const images = Array.isArray(doc.images)
      ? doc.images
          .filter(
            (image) =>
              image &&
              typeof image.file === 'string' &&
              /^[0-9a-f]{24}\.(jpg|png|gif|webp)$/.test(image.file) &&
              Number.isInteger(Number(image.beforeLine)) &&
              Number(image.beforeLine) >= 0,
          )
          .map((image) => ({
            file: image.file,
            beforeLine: Number(image.beforeLine),
            alt: typeof image.alt === 'string' ? image.alt : '',
          }))
      : [];
    const imagesByLine = new Map();
    for (const image of images) {
      const list = imagesByLine.get(image.beforeLine);
      if (list) list.push(image);
      else imagesByLine.set(image.beforeLine, [image]);
    }
    const manifest = book.manifest && typeof book.manifest === 'object' ? book.manifest : {};
    const translatedLangs = Array.isArray(manifest.translatedLangs)
      ? manifest.translatedLangs.filter((lang) => typeof lang === 'string' && lang)
      : Array.isArray(book.translatedLangs)
        ? book.translatedLangs.filter((lang) => typeof lang === 'string' && lang)
        : [];

    endSession();

    const rawNotes =
      book.notes && typeof book.notes === 'object' && !Array.isArray(book.notes) ? book.notes : {};
    const notes = {};
    for (const [lang, text] of Object.entries(rawNotes)) {
      if (/^[a-z]{2,3}$/.test(lang) && typeof text === 'string' && text.trim()) {
        notes[lang] = text;
      }
    }

    const initialBookmarks = await loadBookmarks(book.id);

    const s = {
      book,
      manifest,
      project,
      doc,
      lines,
      chapters,
      images,
      imagesByLine,
      imageUrls: new Map(),
      imagePromises: new Map(),
      pictureObservers: [],
      viewer: null,
      translatedLangs,
      notes,
      notesOpen: false,
      notesLang: '',
      bookmarks: initialBookmarks,
      bookmarksOpen: false,
      bookmarkSheet: null,
      bookmarkBtn: null,
      language: book.language || doc.language || '',
      lineAudioKeys: new Map(),
      audioPositions: [],
      blobCache: createBlobLruCache(20),
      cards: [],
      currentPos: 0,
      audioPos: null,
      isPlaying: false,
      repeatMode: loadRepeatMode(),
      repeatPass: 0,
      repeatTotal: 0,
      practicePause: null,
      rate: loadRate(),
      settingsOpen: false,
    };

    const audioList = Array.isArray(manifest.audio) ? manifest.audio : [];
    for (const item of audioList) {
      if (!item || typeof item.key !== 'string') continue;
      const lineIndex = Number(item.lineIndex);
      if (!Number.isFinite(lineIndex)) continue;
      if (!s.lineAudioKeys.has(lineIndex)) s.lineAudioKeys.set(lineIndex, item.key);
    }
    for (let pos = 0; pos < lines.length; pos += 1) {
      if (lineKeyForPos(s, pos)) s.audioPositions.push(pos);
    }

    s.settings = buildSettings(s);
    saveSettings(s);

    let startPos = 0;
    if (lines.length > 0) {
      const saved = safeGetItem(`avreader:pos:${book.id}`);
      if (saved !== null && saved !== '') {
        const n = Number(saved);
        if (Number.isInteger(n) && n >= 0 && n < lines.length) startPos = n;
      } else if (
        Number.isInteger(project.lastLineIndex) &&
        project.lastLineIndex >= 0 &&
        project.lastLineIndex < lines.length
      ) {
        startPos = project.lastLineIndex;
      }
    }
    s.currentPos = startPos;

    session = s;
    libraryRefs = null;
    renderReading();
    requestAnimationFrame(() => {
      if (session === s && s.cards[startPos]) scrollCard(s.cards[startPos], false);
    });
  } catch (err) {
    renderLibrary();
    setLibraryStatus(t('openFailed', { error: err && err.message ? err.message : String(err) }), true);
  }
}

function loadRate() {
  const raw = safeGetItem('avreader:rate');
  const n = Number(raw);
  return RATES.includes(n) ? n : 1;
}

function loadRepeatMode() {
  const raw = safeGetItem('avreader:repeat');
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 3 ? n : 0;
}

function setLibraryStatus(message, isError) {
  const refs = libraryRefs;
  if (!refs) return;
  refs.statusEl.textContent = message || '';
  refs.statusEl.classList.toggle('error', !!isError);
}

function buildBookItem(book) {
  const title = book.title || t('appName');
  const badges = [];
  if (book.language) {
    badges.push(h('span', { class: 'badge', text: String(book.language).toUpperCase() }));
  }
  const langs = Array.isArray(book.translatedLangs) ? book.translatedLangs : [];
  for (const lang of langs) {
    badges.push(h('span', { class: 'badge translated', text: `→ ${langName(lang)}` }));
  }
  const sizeMb = ((Number(book.sizeBytes) || 0) / (1024 * 1024)).toFixed(2);
  let added = '';
  try {
    const date = new Date(book.addedAt);
    if (!Number.isNaN(date.getTime())) added = t('added', { date: date.toLocaleDateString(uiLang) });
  } catch {
    added = '';
  }
  return h(
    'li',
    { class: 'book-item' },
    h(
      'div',
      { class: 'book-info' },
      h('h3', { class: 'book-title', text: title }),
      h('p', { class: 'book-author', text: book.author ? String(book.author) : '' }),
      h('div', { class: 'badges' }, badges),
      h(
        'p',
        { class: 'book-meta', text: [t('size', { mb: sizeMb }), added].filter(Boolean).join(' · ') },
      ),
    ),
    h(
      'div',
      { class: 'book-actions' },
      h('button', {
        class: 'btn primary',
        type: 'button',
        text: t('open'),
        on: { click: () => openBook(book.id) },
      }),
      h('button', {
        class: 'btn danger',
        type: 'button',
        text: t('delete'),
        on: { click: () => handleDeleteBook(book) },
      }),
    ),
  );
}

async function handleDeleteBook(book) {
  const title = book.title || t('appName');
  if (!window.confirm(t('deleteConfirm', { title }))) return;
  try {
    await deleteBook(book.id);
    try {
      localStorage.removeItem(`avreader:bookmarks:${book.id}`);
      localStorage.removeItem(`avreader:bookmarks-imported:${book.id}`);
      localStorage.removeItem(`avreader:settings:${book.id}`);
      localStorage.removeItem(`avreader:pos:${book.id}`);
    } catch {
      // ignore
    }
    setLibraryStatus('');
    await refreshBookList();
  } catch (err) {
    setLibraryStatus(t('deleteFailed', { error: err && err.message ? err.message : String(err) }), true);
  }
}

async function refreshBookList() {
  const refs = libraryRefs;
  if (!refs) return;
  let books;
  try {
    books = await listBooks();
  } catch (err) {
    setLibraryStatus(t('libraryError', { error: err && err.message ? err.message : String(err) }), true);
    return;
  }
  if (libraryRefs !== refs) return;
  refs.listEl.textContent = '';
  if (!books.length) {
    refs.listEl.appendChild(h('li', { class: 'empty-state', text: t('noBooks') }));
  } else {
    for (const book of books) {
      refs.listEl.appendChild(buildBookItem(book));
    }
  }
  updateStorageInfo(refs.storageEl);
}

async function updateStorageInfo(el) {
  if (!el) return;
  if (!navigator.storage || typeof navigator.storage.estimate !== 'function') {
    el.textContent = '';
    return;
  }
  try {
    const estimate = await navigator.storage.estimate();
    const used = Number(estimate && estimate.usage) || 0;
    const quota = Number(estimate && estimate.quota) || 0;
    const toMB = (bytes) => (bytes / (1024 * 1024)).toFixed(1);
    el.textContent = t('storageUsage', { used: toMB(used), quota: toMB(quota) });
  } catch {
    el.textContent = '';
  }
}

let importingPackage = false;

function setImportControlsDisabled(disabled) {
  if (!libraryRefs) return;
  if (libraryRefs.openBtn) libraryRefs.openBtn.disabled = disabled;
  if (libraryRefs.fileInput) libraryRefs.fileInput.disabled = disabled;
}

async function handlePackageFile(file) {
  if (importingPackage) return;
  importingPackage = true;
  setImportControlsDisabled(true);
  setLibraryStatus(t('readingZip'));
  try {
    const buffer = await file.arrayBuffer();
    const entries = await readZip(buffer);
    const manifestBytes = entries.get('manifest.json');
    const bookBytes = entries.get('book.json');
    if (!manifestBytes || !bookBytes) throw new Error(t('missingFiles'));

    let manifest;
    let project;
    try {
      manifest = JSON.parse(new TextDecoder('utf-8').decode(manifestBytes));
    } catch {
      throw new Error(t('invalidFormat'));
    }
    try {
      project = JSON.parse(new TextDecoder('utf-8').decode(bookBytes));
    } catch {
      throw new Error(t('invalidFormat'));
    }
    if (
      !manifest ||
      typeof manifest !== 'object' ||
      !['entrelignes-book-package', 'aozoravoice-book-package'].includes(manifest.format)
    ) {
      throw new Error(t('invalidFormat'));
    }
    if (manifest.version !== 1) throw new Error(t('unsupportedVersion'));
    if (
      !project ||
      typeof project !== 'object' ||
      !isValidBookId(project.id) ||
      !project.document ||
      !areValidDocumentLines(project.document.lines)
    ) {
      throw new Error(t('invalidFormat'));
    }

    const existing = await getBook(project.id);
    if (existing) {
      const existingTitle = existing.title || manifest.title || project.document.title || project.id;
      if (!window.confirm(t('replaceConfirm', { title: existingTitle }))) {
        setLibraryStatus('');
        return;
      }
    }

    const audioList = Array.isArray(manifest.audio) ? manifest.audio : [];
    const audioMap = new Map();
    const uniqueKeys = new Set();
    for (const item of audioList) {
      if (item && typeof item.key === 'string') {
        if (!isValidAudioKey(item.key)) throw new Error(t('invalidFormat'));
        if (!uniqueKeys.has(item.key)) uniqueKeys.add(item.key);
      }
    }
    const total = uniqueKeys.size;
    let done = 0;
    for (const item of audioList) {
      if (!item || typeof item.key !== 'string' || typeof item.file !== 'string') continue;
      if (audioMap.has(item.key)) continue;
      const data = entries.get(item.file);
      if (!data) throw new Error(t('missingAudio', { file: item.file }));
      audioMap.set(item.key, data);
      done += 1;
      setLibraryStatus(t('importingAudio', { n: done, total }));
      if (done % 20 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }

    const imageMap = new Map();
    let totalImageBytes = 0;
    for (const [name, data] of entries.entries()) {
      const match = /^images\/([^/]+)$/.exec(name);
      if (!match) continue;
      const file = match[1];
      if (!/^[0-9a-f]{24}\.(jpg|png|gif|webp)$/.test(file)) continue;
      if (!data || data.byteLength === 0 || data.byteLength > 10 * 1024 * 1024) continue;
      if (totalImageBytes + data.byteLength > 150 * 1024 * 1024) break;
      if (!isValidImageBytes(data, file)) continue;
      imageMap.set(file, data);
      totalImageBytes += data.byteLength;
    }

    const notes = {};
    const noteEntries = [...entries.entries()]
      .filter(([name]) => /^notes\/[a-z]{2,3}\.md$/.test(name))
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 6);
    for (const [name, data] of noteEntries) {
      if (!data || data.byteLength > 200 * 1024) continue;
      const lang = name.slice('notes/'.length, -'.md'.length);
      const text = new TextDecoder('utf-8').decode(data);
      if (!text) continue;
      notes[lang] = text;
    }

    setLibraryStatus(t('savingBook'));
    await saveBook(manifest, project, audioMap, notes, imageMap);
    await importBookmarksFromPackage(entries, manifest, project);

    void requestPersistentStorage(
      typeof navigator !== 'undefined' ? navigator.storage : null,
      () => safeGetItem('avreader:persisted'),
      (val) => safeSetItem('avreader:persisted', val),
    );

    const title = manifest.title || project.document.title || '';
    setLibraryStatus(t('imported', { title }));
    await refreshBookList();
  } catch (err) {
    if (isQuotaExceededError(err)) {
      setLibraryStatus(t('storageFull'), true);
    } else {
      setLibraryStatus(t('openFailed', { error: err && err.message ? err.message : String(err) }), true);
    }
  } finally {
    importingPackage = false;
    setImportControlsDisabled(false);
  }
}

function renderLibrary() {
  if (!root) return;
  if (session) endSession();
  root.textContent = '';
  document.title = t('appName');

  const screen = h('div', { class: 'screen library-screen' });

  const statusEl = h('p', { class: 'status', role: 'status' });
  const storageEl = h('p', { class: 'storage-info' });
  const listEl = h('ul', { class: 'book-list' });

  const fileInput = h('input', {
    type: 'file',
    // No accept filter: iPadOS greys out files whose extension it does not know (.elbook/.avbook).
    // The package is checked after it is chosen.
    class: 'visually-hidden',
    tabindex: '-1',
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (file) handlePackageFile(file);
  });

  const openBtn = h('button', {
    class: 'btn primary big',
    type: 'button',
    text: t('openBook'),
    on: { click: () => fileInput.click() },
  });

  const header = h(
    'header',
    { class: 'library-header' },
    h('h1', { class: 'app-name', text: t('appName') }),
    h('div', { class: 'header-actions' }, langSelectElement(), themeButton()),
  );

  screen.append(
    header,
    h(
      'section',
      { class: 'library-open' },
      openBtn,
      fileInput,
      statusEl,
      storageEl,
    ),
    h('h2', { class: 'section-title', text: t('storedBooks') }),
    listEl,
  );
  root.appendChild(screen);

  libraryRefs = { statusEl, storageEl, listEl, openBtn, fileInput };
  setImportControlsDisabled(importingPackage);
  refreshBookList();
}

function boot() {
  root = document.getElementById('app');
  if (!root) {
    root = document.createElement('div');
    root.id = 'app';
    document.body.appendChild(root);
  }
  document.documentElement.lang = uiLang;
  applyTheme();
  renderLibrary();
  window.addEventListener('beforeunload', () => {
    endSession();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
