# XT-6

Extract the readable article from any web page as clean Markdown.

Point XT-6 at a URL, a local HTML file, or raw HTML on stdin. It strips
navigation, sidebars, footers, cookie banners, scripts and other boilerplate,
finds the real article, and gives you Markdown (or plain text, or JSON with
metadata, outline, links and images) that you can read, diff, archive, or feed
to an AI agent.

Zero runtime dependencies. Node.js 18 or newer. No account, no API key,
nothing leaves your machine except the page fetch you ask for.

## Quick start

```bash
git clone https://github.com/tunnabri-ops/XT-6.git
cd XT-6

node bin/xt6.js https://example.com/some-article          # Markdown
node bin/xt6.js https://example.com/some-article --format json
node bin/xt6.js examples/sample.html                      # local file
curl -s https://example.com/article | node bin/xt6.js -   # stdin
node bin/xt6.js studio                                    # web studio
```

The studio runs locally at <http://127.0.0.1:4173>: paste a URL or raw HTML
and copy the extracted Markdown.

## CLI

```
xt6 <url>                  Fetch a page and print Markdown
xt6 <file.html>            Extract from a local HTML file
cat page.html | xt6 -      Extract from stdin
xt6 studio [--port 4173]   Start the local web studio

--format <md|text|json>    Output format (default: md)
--base <url>               Base URL for resolving relative links
--out <file>               Write output to a file instead of stdout
--meta                     Also print metadata as JSON (to stderr)
```

Exit codes: `0` success, `1` fetch/parse failure, `2` usage error.

## Library

```js
const { extract, extractUrl } = require('./src/index');

// From HTML you already have (fully offline):
const result = extract(html, { baseUrl: 'https://example.com/post' });

// Or fetch and extract in one step:
const page = await extractUrl('https://example.com/post');
```

Every result contains:

| Field | Meaning |
|---|---|
| `title`, `description`, `author`, `publishedAt` | From Open Graph, JSON-LD, `<title>` and meta tags |
| `siteName`, `language`, `canonicalUrl`, `image` | Page identity metadata |
| `markdown` | The article as Markdown: headings, lists, tables, code blocks, quotes, links, images |
| `text` | The same article as plain text |
| `outline` | Heading outline (`{ level, text }`) |
| `links`, `images` | De-duplicated, resolved to absolute URLs |
| `wordCount`, `readingTimeMinutes` | At 200 words per minute |

## MCP server

XT-6 ships a small MCP stdio server so AI agents can read pages without
drowning in raw HTML:

```bash
node src/mcp.js
```

Tools: `extract_html` (offline; takes an HTML string and optional base URL)
and `extract_url` (fetches a public http/https page, then extracts).

## How it works

1. A forgiving, dependency-free HTML parser builds a lightweight tree —
   unclosed tags, implicit closes (`<p>one<p>two`), entities and raw
   `<script>`/`<style>` blocks are handled.
2. Boilerplate is removed: `nav`, `footer`, `aside`, forms, hidden elements,
   and anything whose class/id looks like a cookie banner, share widget,
   sidebar, newsletter box or similar.
3. Candidate containers (`article`, `main`, `section`, `div`) are scored by
   readable text length, link density, paragraph and heading counts. The
   best container wins; if nothing clearly beats the whole page, the whole
   cleaned page is used, so short pages still return everything readable.
4. The winning subtree is converted to Markdown with relative URLs resolved
   against the page URL.

## Honest limits

- XT-6 reads the HTML the server returns. It does **not** run JavaScript,
  so pages that render their article only in the browser may extract poorly
  or return a shell.
- It does not bypass paywalls, logins or robots restrictions, and it will
  not solve CAPTCHAs. Only extract pages you are allowed to read, and check
  a site's terms before bulk use.
- Extraction is heuristic. Unusual layouts can keep a stray block or drop a
  wanted one; `--format json` shows exactly what was picked.
- The studio binds to `127.0.0.1` only. Do not expose it to a network:
  its URL mode fetches whatever URL it is given.

## Development

```bash
npm test   # node:test suite, no dependencies to install
```

## License

MIT. See [LICENSE](LICENSE).

Inspired by [taehnkim/webxtract](https://github.com/taehnkim/webxtract).
