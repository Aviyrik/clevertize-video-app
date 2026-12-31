// Reading tags out of a web page someone linked to. The page can be anything, up to several megabytes, and may be broken
// or made to be slow to read. Patterns such as /<meta[^>]*name=…[^>]*content=…/ look back over the same text again and
// again on such a page, and while they do, nobody else gets an answer. Everything here goes through the page once.

const lower = (s) => s.replace(/[A-Z]+/g, (c) => c.toLowerCase()); // letters only, so every position stays the same
const SPACE = /\s/;
const isNameEnd = (c) => c === undefined || c === ">" || c === "/" || SPACE.test(c);

/** The attributes of the tag whose name ends at `at`: { attrs, end } (end: just after its ">"), or null when it never ends. */
function readAttributes(html, at) {
  const attrs = {};
  let i = at;
  for (;;) {
    while (i < html.length && (SPACE.test(html[i]) || html[i] === "/")) i++;
    if (i >= html.length) return null;
    if (html[i] === ">") return { attrs, end: i + 1 };
    const from = i;
    while (i < html.length && !SPACE.test(html[i]) && !"=>/".includes(html[i])) i++;
    if (i === from) { i++; continue; } // a stray "="
    const name = html.slice(from, i).toLowerCase();
    while (i < html.length && SPACE.test(html[i])) i++;
    let value = "";
    if (html[i] === "=") {
      i++;
      while (i < html.length && SPACE.test(html[i])) i++;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, i + 1);
        if (close < 0) return null;
        value = html.slice(i + 1, close);
        i = close + 1;
      } else {
        const start = i;
        while (i < html.length && !SPACE.test(html[i]) && html[i] !== ">") i++;
        value = html.slice(start, i);
      }
    }
    if (!Object.prototype.hasOwnProperty.call(attrs, name)) attrs[name] = value;
  }
}

/** Every <name …> on the page: { attrs, start, end }. Stops at a tag that never ends: nothing after it can be trusted. */
function* tags(html, name, low = lower(html)) {
  const open = `<${name}`;
  let at = 0;
  while ((at = low.indexOf(open, at)) >= 0) {
    const nameEnd = at + open.length;
    if (!isNameEnd(html[nameEnd])) { at = nameEnd; continue; }
    const tag = readAttributes(html, nameEnd);
    if (!tag) return;
    yield { attrs: tag.attrs, start: at, end: tag.end };
    at = tag.end;
  }
}

/** Every <name …>…</name>: { attrs, start, end, inner }. */
function* blocks(html, name, low = lower(html)) {
  let past = 0;
  for (const t of tags(html, name, low)) {
    if (t.start < past) continue; // inside the last one
    const close = low.indexOf(`</${name}`, t.end);
    if (close < 0) return;
    const end = low.indexOf(">", close);
    past = end < 0 ? html.length : end + 1;
    yield { attrs: t.attrs, start: t.start, end: past, inner: html.slice(t.end, close) };
  }
}

/** The page without these blocks. */
function withoutBlocks(html, names) {
  let out = html;
  for (const name of names) {
    const kept = [];
    let from = 0;
    for (const b of blocks(out, name)) { kept.push(out.slice(from, b.start)); from = b.end; }
    kept.push(out.slice(from));
    out = kept.join(" ");
  }
  return out;
}

/** Text without tags: each tag becomes a space. */
function withoutTags(html) {
  const s = String(html || "");
  const kept = [];
  let from = 0;
  for (;;) {
    const open = s.indexOf("<", from);
    const close = open < 0 ? -1 : s.indexOf(">", open);
    if (close < 0) break;
    kept.push(s.slice(from, open));
    from = close + 1;
  }
  kept.push(s.slice(from));
  return kept.join(" ");
}

module.exports = { lower, tags, blocks, withoutBlocks, withoutTags };
