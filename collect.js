// Runs in every frame. The value of the last expression (a promise) is the result.
(async () => {
  "use strict";

  const IMAGE_LINK = /\.(jpe?g|png|gif|webp|avif|bmp|tiff?|svg)([?#]|$)/i;
  const LAZY_ATTRS = ["data-src", "data-original", "data-full", "data-large",
    "data-zoom-image", "data-hires", "data-lazy-src"];
  const found = new Map();
  const isTop = window === window.top;

  const absolute = (url) => {
    try { return new URL(url, document.baseURI).href; } catch { return null; }
  };

  // Largest candidate in a srcset, by width (w) or density (x).
  const largest = (srcset) => {
    let best = null;
    let bestSize = -1;
    // URLs may contain commas, so split only on commas followed by space,
    // or commas that follow a descriptor.
    for (const part of (srcset || "").split(/,\s+|(?<=\d[wx]),/)) {
      const [url, descriptor] = part.trim().split(/\s+/);
      const size = parseFloat(descriptor) || 1;
      if (url && size > bestSize) { best = url; bestSize = size; }
    }
    return best;
  };

  const add = (rawUrl, el, extra = {}) => {
    const url = rawUrl && absolute(rawUrl);
    if (!url || !/^(https?|data|blob):/i.test(url) || found.has(url)) return;
    const box = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    found.set(url, {
      url,
      thumb: url,
      width: 0,
      height: 0,
      // Position is only meaningful in the top frame (used by "tap to pick").
      rect: isTop && box && box.width && box.height
        ? { x: box.left + scrollX, y: box.top + scrollY, w: box.width, h: box.height }
        : null,
      referrer: location.href,
      ...extra,
    });
  };

  const visitImg = (img) => {
    const shown = img.currentSrc || img.src;
    const candidates = [];
    const link = img.closest("a[href]");
    if (link && IMAGE_LINK.test(link.href)) candidates.push(link.href);
    for (const name of LAZY_ATTRS) {
      const value = img.getAttribute(name);
      if (value) candidates.push(value);
    }
    if (img.parentElement && img.parentElement.localName === "picture") {
      const source = [...img.parentElement.querySelectorAll("source")]
        .find((s) => s.srcset && (!s.media || matchMedia(s.media).matches));
      if (source) candidates.push(largest(source.srcset));
    }
    candidates.push(largest(img.getAttribute("srcset")));

    // Prefer a bigger version if there is one, but keep the shown one as preview.
    const best = candidates.find(Boolean) || shown;
    const same = absolute(best) === absolute(shown);
    add(best, img, {
      thumb: absolute(shown) || best,
      width: same ? img.naturalWidth : 0,
      height: same ? img.naturalHeight : 0,
    });
  };

  const visitBackgrounds = (el) => {
    for (const pseudo of [null, "::before", "::after"]) {
      const bg = getComputedStyle(el, pseudo).backgroundImage;
      if (!bg || bg === "none") continue;
      for (const match of bg.matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)) {
        add(match[1].replace(/\\(.)/g, "$1"), el);
      }
    }
  };

  const visitCanvas = (canvas) => {
    if (canvas.width < 32 || canvas.height < 32) return;
    try {
      const data = canvas.toDataURL("image/png");
      add(data, canvas, { width: canvas.width, height: canvas.height });
    } catch {
      // Tainted by cross-origin pixels: the browser forbids reading it.
    }
  };

  const walk = (root) => {
    for (const el of root.querySelectorAll("*")) {
      if (el.id === "image-downloader-host") continue;
      switch (el.localName) {
        case "img": visitImg(el); break;
        case "canvas": visitCanvas(el); break;
        case "image": add(el.getAttribute("href") || el.getAttribute("xlink:href"), el); break;
        case "video": add(el.getAttribute("poster"), el); break;
        case "input": if (el.type === "image") add(el.src, el); break;
        case "a": if (IMAGE_LINK.test(el.href)) add(el.href, el); break;
        case "meta":
          if (/^(og|twitter):image$/.test(el.getAttribute("property") || el.name)) {
            add(el.content, null);
          }
          break;
      }
      visitBackgrounds(el);
      // Content scripts can see closed shadow roots as well as open ones.
      const shadow = el.openOrClosedShadowRoot || el.shadowRoot;
      if (shadow) walk(shadow);
    }
  };

  walk(document);

  const items = [...found.values()];

  // A blob: URL only works in the frame that made it, so copy it out of iframes.
  if (!isTop) {
    for (const item of items) {
      if (!item.url.startsWith("blob:")) continue;
      try {
        const blob = await (await fetch(item.url)).blob();
        item.url = item.thumb = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
      } catch {
        // Already revoked; leave the URL and let the download report it.
      }
    }
  }

  return items;
})();
