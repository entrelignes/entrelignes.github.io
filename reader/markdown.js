function isSafeHref(value) {
  const href = value.trim();
  return /^https?:\/\/\S+$/i.test(href);
}

const MAX_INLINE_DEPTH = 8;

function parseInline(src, start = 0, stop = null, depth = 0, failed = new Set()) {
  const nodes = [];
  let text = '';
  let i = start;

  const flush = () => {
    if (text) {
      nodes.push({ type: 'text', text });
      text = '';
    }
  };

  const tryDelim = (delim) => {
    if (depth >= MAX_INLINE_DEPTH) return null;
    const nextStart = i + delim.length;
    if (src.indexOf(delim, nextStart) === -1) return null;
    const failKey = `${delim}:${nextStart}:${depth + 1}`;
    if (failed.has(failKey)) return null;
    const inner = parseInline(src, nextStart, delim, depth + 1, failed);
    if (inner.closed && inner.nodes.length > 0) return inner;
    if (!inner.closed) failed.add(failKey);
    return null;
  };

  while (i < src.length) {
    if (stop && src.startsWith(stop, i)) {
      flush();
      return { nodes, index: i + stop.length, closed: true };
    }

    const ch = src[i];

    if (ch === '\\' && i + 1 < src.length && /[\\`*_{}[\]()#+\-.!>]/.test(src[i + 1])) {
      text += src[i + 1];
      i += 2;
      continue;
    }

    if (ch === '!' && src[i + 1] === '[') {
      const image = /^!\[[^\]]*\]\([^)]*\)/.exec(src.slice(i));
      if (image) {
        text += image[0];
        i += image[0].length;
        continue;
      }
    }

    if (src.startsWith('***', i)) {
      const inner = tryDelim('***');
      if (inner) {
        flush();
        nodes.push({
          type: 'strong',
          children: [{ type: 'emphasis', children: inner.nodes }],
        });
        i = inner.index;
        continue;
      }
    }

    if (src.startsWith('**', i)) {
      const inner = tryDelim('**');
      if (inner) {
        flush();
        nodes.push({ type: 'strong', children: inner.nodes });
        i = inner.index;
        continue;
      }
      text += '**';
      i += 2;
      continue;
    }

    if (ch === '*' || ch === '_') {
      const inner = tryDelim(ch);
      if (inner) {
        flush();
        nodes.push({ type: 'emphasis', children: inner.nodes });
        i = inner.index;
        continue;
      }
      text += ch;
      i += 1;
      continue;
    }

    if (ch === '[') {
      const link = /^\[([^\]]*)\]\(([^)]*)\)/.exec(src.slice(i));
      if (link) {
        const href = link[2].trim();
        if (isSafeHref(href)) {
          flush();
          const label =
            depth < MAX_INLINE_DEPTH
              ? parseInline(link[1], 0, null, depth + 1)
              : { nodes: [{ type: 'text', text: link[1] }] };
          nodes.push({ type: 'link', href, children: label.nodes });
          i += link[0].length;
          continue;
        }
        text += link[0];
        i += link[0].length;
        continue;
      }
    }

    text += ch;
    i += 1;
  }

  flush();
  return { nodes, index: i, closed: stop === null };
}

const HEADING_RE = /^\s*(#{1,3})\s+(.*?)\s*$/;
const HR_RE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const BULLET_RE = /^\s*[-*+]\s+(.*)$/;
const NUMBERED_RE = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE_RE = /^\s*>\s?(.*)$/;

function isBlockStart(line) {
  return (
    HEADING_RE.test(line) ||
    HR_RE.test(line) ||
    BULLET_RE.test(line) ||
    NUMBERED_RE.test(line) ||
    QUOTE_RE.test(line)
  );
}

function parseInlineText(text) {
  return parseInline(text).nodes;
}

export function parseMiniMarkdown(source) {
  const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = Math.min(3, Math.max(1, heading[1].length));
      blocks.push({ type: 'heading', level, children: parseInlineText(heading[2]) });
      i += 1;
      continue;
    }

    if (HR_RE.test(line)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    if (QUOTE_RE.test(line)) {
      const quoteLines = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        quoteLines.push(QUOTE_RE.exec(lines[i])[1]);
        i += 1;
      }
      blocks.push({ type: 'blockquote', children: parseInlineText(quoteLines.join('\n')) });
      continue;
    }

    if (BULLET_RE.test(line)) {
      const items = [];
      while (i < lines.length && BULLET_RE.test(lines[i])) {
        items.push(parseInlineText(BULLET_RE.exec(lines[i])[1]));
        i += 1;
      }
      blocks.push({ type: 'bulletList', items });
      continue;
    }

    if (NUMBERED_RE.test(line)) {
      const items = [];
      while (i < lines.length && NUMBERED_RE.test(lines[i])) {
        items.push(parseInlineText(NUMBERED_RE.exec(lines[i])[1]));
        i += 1;
      }
      blocks.push({ type: 'numberedList', items });
      continue;
    }

    const paragraphLines = [line];
    i += 1;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      paragraphLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: 'paragraph', children: parseInlineText(paragraphLines.join('\n')) });
  }

  return blocks;
}

export default parseMiniMarkdown;
