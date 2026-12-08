// Runtime of a packed site. F maps "path/in/site" -> base64 content (defined before this script).
// Each page is shown in a fresh same-origin iframe (srcdoc), so the page's own scripts run as
// on a real site. Every URL a page touches is resolved against a fake origin; anything that
// lands on that origin is served from F (as blob: URLs) or, for pages, routed through #/path.
(() => {
  const HOST = 'vfs.invalid';
  const ORIGIN = 'http://' + HOST + '/';
  const MIME = {
    html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
    json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff',
    woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', txt: 'text/plain', pdf: 'application/pdf',
    mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wasm: 'application/wasm', xml: 'application/xml',
  };
  const mime = p => MIME[(p.match(/\.([^./]+)$/) || [])[1]?.toLowerCase()] || 'application/octet-stream';
  const bytes = p => Uint8Array.from(atob(F[p]), c => c.charCodeAt(0));
  const text = p => new TextDecoder().decode(bytes(p));

  // "dir/" and "" mean dir/index.html, like a web server.
  const lookup = p => {
    p = p.replace(/^\/+/, '');
    if (p in F) return p;
    const i = (p && !p.endsWith('/') ? p + '/' : p) + 'index.html';
    return i in F ? i : null;
  };
  // URL (relative to `base`) -> {path, hash} if it points into the site, else null.
  const resolve = (u, base) => {
    let x;
    try { x = new URL(u, base); } catch { return null; }
    if (x.host !== HOST) return null;
    let p;
    try { p = decodeURIComponent(x.pathname); } catch { p = x.pathname; }
    return { path: lookup(p), raw: p.slice(1), hash: x.hash };
  };

  const blobs = {};
  const blobFor = p => {
    if (!(p in blobs)) {
      const data = mime(p) === 'text/css' ? fixCss(text(p), ORIGIN + p) : bytes(p);
      blobs[p] = URL.createObjectURL(new Blob([data], { type: mime(p) }));
    }
    return blobs[p];
  };
  // Resource URL -> blob URL when it is in the site; otherwise unchanged.
  const map = (u, base) => {
    const r = typeof u === 'string' && !/^(blob|data|javascript|about|mailto):/i.test(u) && resolve(u, base);
    return r && r.path ? blobFor(r.path) + r.hash : u;
  };
  const fixCss = (css, base) => css
    .replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => 'url(' + q + map(u, base) + q + ')')
    .replace(/@import\s+(['"])([^'"]+)\1/g, (m, q, u) => '@import ' + q + map(u, base) + q);
  const fixSrcset = (s, base) => s.replace(/(^|,)\s*(\S+)/g, (m, c, u) => c + ' ' + map(u, base));

  // Rewrites the resource attributes of one element (links <a>/<area> are left for navigation).
  const fixEl = (el, base) => {
    for (const a of ['src', 'poster', 'data']) if (el.hasAttribute(a)) el.setAttribute(a, map(el.getAttribute(a), base));
    if (el.hasAttribute('href') && !/^(A|AREA|BASE)$/.test(el.tagName)) el.setAttribute('href', map(el.getAttribute('href'), base));
    if (el.hasAttribute('srcset')) el.setAttribute('srcset', fixSrcset(el.getAttribute('srcset'), base));
    if (el.hasAttribute('style')) el.setAttribute('style', fixCss(el.getAttribute('style'), base));
    if (el.tagName === 'STYLE') el.textContent = fixCss(el.textContent, base);
  };

  const frame = document.getElementById('page');
  let current = null;

  const scrollTo = hash => {
    const d = frame.contentDocument;
    if (!d) return;
    let id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch {}
    const t = id && (d.getElementById(id) || d.getElementsByName(id)[0]);
    t ? t.scrollIntoView() : frame.contentWindow.scrollTo(0, 0);
  };

  // Called by pages: go to a site path (+ #fragment).
  const go = (path, hash) => {
    // A plain file (pdf, image, ...): hand it to the browser, still inside the click gesture.
    if (path in F && mime(path) !== 'text/html') return void window.open(blobFor(path), '_blank');
    const h = '#/' + path + (hash || '');
    if (location.hash === h) render(); else location.hash = h;
  };

  function render() {
    const m = location.hash.match(/^#\/([^#]*)(#.*)?$/);
    let raw = m ? m[1] : '';
    try { raw = decodeURIComponent(raw); } catch {}
    const path = lookup(raw) || ('404.html' in F ? '404.html' : null);
    const hash = (m && m[2]) || '';
    if (path && path === current) return scrollTo(hash);
    current = path;
    if (!path) { frame.srcdoc = '<h1>Not found: ' + raw.replace(/</g, '&lt;') + '</h1>'; return; }
    if (mime(path) !== 'text/html') { frame.removeAttribute('srcdoc'); frame.src = blobFor(path); return; }
    frame.removeAttribute('src');

    const base = ORIGIN + path;
    const doc = new DOMParser().parseFromString(text(path), 'text/html');
    doc.querySelectorAll('base').forEach(b => b.remove());
    doc.querySelectorAll('*').forEach(el => fixEl(el, base));
    const b = doc.createElement('base');
    b.href = base;
    const shim = doc.createElement('script');
    shim.textContent = '(' + pageShim + ')()';
    doc.head.prepend(b, shim);
    frame.srcdoc = '<!DOCTYPE html>' + doc.documentElement.outerHTML;
    frame.onload = () => {
      document.title = frame.contentDocument.title || path;
      scrollTo(hash);
      frame.contentWindow.focus();
    };
  }

  // Runs first inside every page; reaches the runtime through parent.__site.
  function pageShim() {
    const S = parent.__site;
    const map = u => S.map(String(u), document.baseURI);
    const patch = (C, prop) => {
      const d = C && Object.getOwnPropertyDescriptor(C.prototype, prop);
      if (d && d.set) Object.defineProperty(C.prototype, prop, { ...d, set(v) { d.set.call(this, map(v)); } });
    };
    patch(window.HTMLScriptElement, 'src');
    patch(window.HTMLImageElement, 'src');
    patch(window.HTMLMediaElement, 'src');
    patch(window.HTMLSourceElement, 'src');
    patch(window.HTMLIFrameElement, 'src');
    patch(window.HTMLEmbedElement, 'src');
    patch(window.HTMLLinkElement, 'href');
    const setAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (n, v) {
      if (/^(src|href)$/i.test(n) && !/^(A|AREA|BASE)$/.test(this.tagName)) v = map(v);
      return setAttr.call(this, n, v);
    };
    // Elements inserted via innerHTML & co. bypass the setters above.
    new MutationObserver(ms => {
      for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) {
        S.fixEl(n, document.baseURI);
        n.querySelectorAll('*').forEach(e => S.fixEl(e, document.baseURI));
      }
    }).observe(document, { childList: true, subtree: true });
    const f = window.fetch;
    window.fetch = (u, o) => f(typeof u === 'string' || u instanceof URL ? map(u) : u, o);
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (m, u, ...r) { return open.call(this, m, map(u), ...r); };
    // The page lives at about:srcdoc, so URL rewrites to site paths would throw.
    for (const k of ['pushState', 'replaceState']) {
      const o = history[k].bind(history);
      history[k] = (s, t, u) => { try { o(s, t, u); } catch {} };
    }

    const nav = u => {
      const r = S.resolve(u, document.baseURI);
      if (!r) return false;
      S.go(r.path || r.raw, r.hash);
      return true;
    };
    addEventListener('click', e => {
      if (e.defaultPrevented || e.button !== 0) return;
      const a = e.target.closest && e.target.closest('a[href], area[href]');
      if (a && nav(a.href)) e.preventDefault();
    });
    // Catches script navigations (location.href = ..., location.assign) where supported.
    if (window.navigation) navigation.addEventListener('navigate', e => {
      if (e.cancelable && !e.destination.sameDocument && nav(e.destination.url)) e.preventDefault();
    });
  }

  window.__site = { map, resolve, fixEl, go };
  addEventListener('hashchange', render);
  render();
})();
