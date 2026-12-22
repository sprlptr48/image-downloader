// The in-page panel. Injected on each toolbar tap; a second tap closes it.
"use strict";

(() => {
  if (globalThis.imageDownloader) return globalThis.imageDownloader.toggle();

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font: 14px/1.3 system-ui, sans-serif; }
    .panel { position: fixed; inset: 0; display: flex; flex-direction: column;
      background: #111827; color: #f9fafb; }
    header, footer { display: flex; flex-wrap: wrap; gap: 8px; padding: 10px; align-items: center; }
    header strong { flex: 1; }
    button { border: 0; border-radius: 8px; padding: 10px 12px; min-height: 40px;
      background: #374151; color: inherit; }
    button.primary { background: #2563eb; flex: 1; }
    button:disabled { opacity: .5; }
    .status { padding: 0 10px; color: #9ca3af; }
    .grid { flex: 1; overflow: auto; overscroll-behavior: contain; padding: 10px; display: grid;
      gap: 8px; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); align-content: start;
      grid-auto-rows: max-content; min-height: 0; }
    figure { margin: 0; background: #1f2937; border-radius: 8px; overflow: hidden;
      border: 3px solid transparent; }
    figure.selected { border-color: #3b82f6; }
    figure img { display: block; width: 100%; height: 130px; object-fit: contain; }
    figcaption { display: flex; justify-content: space-between; align-items: center; padding: 4px 6px; }
    .bar { position: fixed; left: 10px; right: 10px; bottom: 10px; display: flex; gap: 8px;
      align-items: center; padding: 10px; border-radius: 10px; background: #111827; color: #f9fafb; }
    .bar span { flex: 1; }
    [hidden] { display: none !important; }
  `;

  const make = (tag, props = {}, ...children) => {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children);
    return el;
  };
  const button = (text, onclick, className = "") =>
    make("button", { textContent: text, onclick, className });

  const host = make("div", { id: "image-downloader-host" });
  host.style.cssText = "position:fixed;inset:0;z-index:2147483647;";
  const shadow = host.attachShadow({ mode: "closed" });

  const title = make("strong", { textContent: "Images" });
  const status = make("div", { className: "status" });
  const grid = make("div", { className: "grid" });
  const smallToggle = make("input", { type: "checkbox", checked: true, onchange: () => render() });
  const zipButton = button("Download ZIP", () => downloadZip(), "primary");
  const filesButton = button("Save files", () => downloadSeparately(), "primary");
  const panel = make("div", { className: "panel" },
    make("header", {}, title,
      button("Rescan", () => scan()),
      button("Tap to pick", () => startPicking()),
      button("Close", () => close())),
    make("header", {}, make("label", {}, smallToggle, " Hide tiny images")),
    status, grid,
    make("footer", {},
      button("All / none", () => toggleAll()),
      filesButton, zipButton));

  const pickText = make("span", { textContent: "Tap an image on the page" });
  const bar = make("div", { className: "bar", hidden: true },
    pickText, button("Done", () => stopPicking()));
  shadow.append(make("style", { textContent: CSS }), panel, bar);

  let items = [];
  const selected = new Set();

  // ---- getting the bytes ------------------------------------------------

  const sniff = (bytes) => {
    const ascii = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpg";
    if (ascii(1, 4) === "PNG") return "png";
    if (ascii(0, 4) === "GIF8") return "gif";
    if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
    if (ascii(4, 8) === "ftyp" && /avi[fs]/.test(ascii(8, 12))) return "avif";
    if (ascii(0, 2) === "BM") return "bmp";
    if (ascii(0, 4) === "II*\0" || ascii(0, 4) === "MM\0*") return "tif";
    if (/<svg[\s>]/i.test(ascii(0, 1024))) return "svg";
    return null; // e.g. an HTML "please log in" page
  };

  // Last resort for a revoked blob: URL: redraw what is already on screen.
  const redraw = async (url) => {
    const img = [...document.images].find((i) => i.currentSrc === url && i.naturalWidth);
    if (!img) throw new Error("image is gone");
    const canvas = make("canvas", { width: img.naturalWidth, height: img.naturalHeight });
    canvas.getContext("2d").drawImage(img, 0, 0);
    // Not toBlob: Firefox denies content scripts access to the Blob it returns.
    return (await fetch(canvas.toDataURL("image/png"))).arrayBuffer();
  };

  const getImage = async (item) => {
    // content.fetch is the page's own fetch: same cookies and Referer as the site.
    const pageFetch = async () => {
      const f = typeof content !== "undefined" && /^https?:/.test(item.url) ? content.fetch : fetch;
      const res = await f(item.url, { cache: "force-cache" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.arrayBuffer();
    };
    const extensionFetch = async () => {
      const blob = await browser.runtime.sendMessage(
        { type: "fetch", url: item.url, referrer: item.referrer });
      return blob.arrayBuffer();
    };
    const attempts = [pageFetch];
    if (/^https?:/.test(item.url)) attempts.push(extensionFetch);
    else attempts.push(() => redraw(item.url));

    let failure;
    for (const attempt of attempts) {
      try {
        const bytes = new Uint8Array(await attempt());
        const ext = sniff(bytes);
        if (ext) return { bytes, ext };
        failure = new Error("server did not return an image");
      } catch (err) {
        failure = err;
      }
    }
    throw failure;
  };

  const MIME = {
    jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp",
    avif: "image/avif", bmp: "image/bmp", tif: "image/tiff", svg: "image/svg+xml",
  };

  const fileName = (url, ext, used) => {
    let base = "";
    if (/^https?:/.test(url)) {
      base = new URL(url).pathname.split("/").pop();
      try { base = decodeURIComponent(base); } catch { /* keep encoded */ }
    }
    base = base.replace(/\.(jpe?g|png|gif|webp|avif|bmp|tiff?|svg)$/i, "")
      .replace(/[\x00-\x1f\\/:*?"<>|]/g, "_").replace(/^\.+|\.+$/g, "")
      .slice(0, 80) || "image";
    let name = `${base}.${ext}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}-${n}.${ext}`;
    used.add(name.toLowerCase());
    return name;
  };

  // Android has no downloads API, so use a link with a download attribute.
  // The link stays detached so the page's click handlers never see it.
  const save = (blob, name) => {
    const url = URL.createObjectURL(blob);
    make("a", { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const saveOne = async (item, used = new Set()) => {
    status.textContent = "Fetching…";
    try {
      const { bytes, ext } = await getImage(item);
      const name = fileName(item.url, ext, used);
      // The real type, so Android files it as a picture. The bytes are untouched.
      save(new Blob([bytes], { type: MIME[ext] }), name);
      status.textContent = pickText.textContent = "Saving " + name;
      return true;
    } catch (err) {
      status.textContent = pickText.textContent = "Could not save: " + err.message;
      return false;
    }
  };

  // Each selected image as its own file, in its original format.
  const downloadSeparately = async () => {
    const chosen = items.filter((i) => selected.has(i.url));
    if (!chosen.length) return (status.textContent = "Select some images first.");
    filesButton.disabled = true;
    const used = new Set();
    let saved = 0;
    for (const item of chosen) {
      if (await saveOne(item, used)) saved++;
      // Back-to-back downloads can get dropped, so space them out.
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    status.textContent = `Sent ${saved} of ${chosen.length} file(s) to downloads.`;
    filesButton.disabled = false;
  };

  const downloadZip = async () => {
    const chosen = items.filter((i) => selected.has(i.url));
    if (!chosen.length) return (status.textContent = "Select some images first.");
    zipButton.disabled = true;
    const files = [];
    const used = new Set();
    let failed = 0;
    for (const [index, item] of chosen.entries()) {
      status.textContent = `Fetching ${index + 1} of ${chosen.length}…`;
      try {
        const { bytes, ext } = await getImage(item);
        files.push({ name: fileName(item.url, ext, used), bytes });
      } catch {
        failed++;
      }
    }
    if (files.length) {
      const site = location.hostname.replace(/[^\w.-]/g, "") || "page";
      save(globalThis.makeZip(files), `images-${site}-${Date.now()}.zip`);
    }
    status.textContent = `Zipped ${files.length} image(s)` + (failed ? `, ${failed} failed.` : ".");
    zipButton.disabled = false;
  };

  // ---- panel ------------------------------------------------------------

  const visible = () => items.filter((i) =>
    !smallToggle.checked || !i.width || Math.min(i.width, i.height) >= 100);

  const render = () => {
    const shown = visible();
    for (const url of [...selected]) if (!shown.some((i) => i.url === url)) selected.delete(url);
    title.textContent = `${shown.length} image(s)`;
    grid.replaceChildren(...shown.map((item) => {
      const size = make("span");
      const card = make("figure", { className: selected.has(item.url) ? "selected" : "" });
      const img = make("img", { loading: "lazy", src: item.thumb, alt: "" });
      const label = () => (size.textContent = item.width ? `${item.width}×${item.height}` : "");
      img.onload = () => {
        if (!item.width && item.thumb === item.url) {
          item.width = img.naturalWidth;
          item.height = img.naturalHeight;
        }
        label();
      };
      label();
      card.onclick = () => {
        if (!selected.delete(item.url)) selected.add(item.url);
        card.classList.toggle("selected");
      };
      const saveButton = button("Save", (e) => { e.stopPropagation(); saveOne(item); });
      card.append(img, make("figcaption", {}, size, saveButton));
      return card;
    }));
  };

  const toggleAll = () => {
    const shown = visible();
    const all = shown.every((i) => selected.has(i.url));
    selected.clear();
    if (!all) shown.forEach((i) => selected.add(i.url));
    render();
  };

  const scan = async () => {
    status.textContent = "Scanning…";
    host.style.display = "none"; // keep our own panel out of the measurements
    try {
      const results = await browser.runtime.sendMessage({ type: "scan" });
      items = [...new Map(results.map((i) => [i.url, i])).values()];
      status.textContent = items.length ? "Tap images to select them." : "No images found.";
    } catch (err) {
      status.textContent = "Scan failed: " + err.message;
    }
    host.style.display = "";
    render();
  };

  // ---- tap to pick: works under overlays and with right-click blocked ---

  const SWALLOW = ["pointerdown", "pointerup", "mousedown", "mouseup",
    "touchstart", "touchend", "contextmenu"];
  const ours = (event) => event.composedPath().includes(host);

  const swallow = (event) => {
    if (!ours(event)) event.stopImmediatePropagation();
  };

  const pick = (event) => {
    if (ours(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const x = event.clientX + scrollX;
    const y = event.clientY + scrollY;
    // Compare positions rather than hit-testing, so covers and
    // pointer-events:none cannot hide an image. Smallest match wins.
    const hit = items
      .filter(({ rect: r }) => r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)
      .sort((a, b) => a.rect.w * a.rect.h - b.rect.w * b.rect.h)[0];
    if (hit) saveOne(hit);
    else pickText.textContent = "No image there";
  };

  const startPicking = async () => {
    await scan(); // fresh positions
    panel.hidden = true;
    bar.hidden = false;
    pickText.textContent = "Tap an image on the page";
    host.style.inset = "auto";
    SWALLOW.forEach((type) => window.addEventListener(type, swallow, true));
    window.addEventListener("click", pick, true);
  };

  const stopPicking = () => {
    SWALLOW.forEach((type) => window.removeEventListener(type, swallow, true));
    window.removeEventListener("click", pick, true);
    host.style.inset = "0";
    panel.hidden = false;
    bar.hidden = true;
  };

  const close = () => {
    stopPicking();
    host.remove();
  };

  const toggle = () => {
    if (host.isConnected) return close();
    document.documentElement.append(host);
    scan();
  };

  globalThis.imageDownloader = { toggle };
  toggle();
})();
