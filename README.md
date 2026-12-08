# HtmlPack

> [!CAUTION]
> ⚠️ **This is AI-SLOP, it was developed in one shot** ⚠️

Packs a static site folder (an mdBook `book/`, or any other static site) into
**one HTML file** that behaves like the original site: same CSS, JS, fonts,
images, search and page-to-page navigation.

```sh
zig build -Doptimize=ReleaseSafe          # Zig 0.16
mdbook build demo
zig-out/bin/htmlpack demo/book kb.html    # open kb.html in a browser
```

## How it works

- `htmlpack` embeds every file of the folder (base64) in the output.
- In the browser, each page is shown in an iframe with the page's own HTML and
  scripts. Every resource URL it uses (`<link>`, `<script>`, `<img>`, CSS `url()`,
  `@import`, `srcset`, elements added later by scripts, `fetch`, `XMLHttpRequest`)
  is served from the embedded files.
- Links and script navigations (`location.href = …`) between pages are caught
  and become `kb.html#/path/page.html#anchor`, so back/forward and bookmarks work.
  A link to a non-HTML file (PDF, ...) opens it in a new tab.

## Limits

- A page sees its own address as `about:srcdoc`, not its real path. Scripts that
  read `location` to work out the current page behave as if no page matched. In
  mdBook, the current chapter is not highlighted in the sidebar.
- Catching `location.href = …` needs the Navigation API (Chrome, Edge, recent
  Firefox). Without it, plain link clicks still work.
- External URLs (CDNs, mdBook's Rust playground) are still fetched from the network.

## Tests

```sh
zig build test                                    # packer
npm i playwright && npx playwright install chromium
zig-out/bin/htmlpack demo/book /tmp/kb.html && node test/e2e.js /tmp/kb.html
```
