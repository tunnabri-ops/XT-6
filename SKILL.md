# XT-6 skill

Use XT-6 when an agent needs the readable content of a web page as Markdown
instead of raw HTML full of navigation, ads and scripts.

## Commands

```bash
node bin/xt6.js https://example.com/article            # Markdown to stdout
node bin/xt6.js https://example.com/article --format json
node bin/xt6.js page.html --base https://example.com/  # local file
cat page.html | node bin/xt6.js -                      # stdin
```

## Library

```js
const { extract, extractUrl } = require('./src/index');
const result = await extractUrl('https://example.com/article');
// result: title, author, publishedAt, markdown, text, outline,
//         links, images, wordCount, readingTimeMinutes
```

## MCP

Run `node src/mcp.js` as a stdio MCP server. Tools: `extract_html`
(offline, takes an HTML string) and `extract_url` (fetches the page).

## Limits

XT-6 reads the HTML the server returns. It does not run JavaScript, so
pages that render their article only in the browser may extract poorly.
It does not bypass paywalls, logins or robots restrictions — only extract
pages you are allowed to read.
