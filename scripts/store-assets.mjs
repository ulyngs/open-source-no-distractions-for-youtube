/**
 * Make the pictures for the App Store listing.
 *
 *   node scripts/store-assets.mjs        # writes store-listing/screenshots/
 *   node scripts/store-assets.mjs 02     # one slide only
 *   STORES=iphone node scripts/store-assets.mjs
 *
 * Each slide is a small HTML page: a heading, some words, and pictures of the
 * extension. The popup is drawn here, from the real popup.html, with a stand-in
 * for the browser's extension API: so a slide is never older than the popup.
 *
 * The YouTube pictures in store-listing/source-pictures/ are real pages, taken
 * with Digital Habits: Focus, which hides YouTube with the same rules and shows
 * the same Delay screen (see its scripts/focus-store-assets.mjs --capture).
 *
 * Sizes:
 *   mac     2880 x 1800  Mac App Store
 *   ipad    2064 x 2752  App Store, iPad 13" (portrait)
 *   iphone  1320 x 2868  App Store, iPhone 6.9"
 *
 * Playwright and lucide come from DH Planner (~/digital-habits-tools/digital-habits-planner),
 * as this repository has no node_modules. Set DH_PLANNER to use another copy.
 *
 * Font: Helvetica Neue, which a Mac has. Run this on a Mac.
 */

import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXT = path.join(ROOT, "Shared (Extension)/Resources");
const OUT = path.join(ROOT, "store-listing/screenshots");
const SRC = path.join(ROOT, "store-listing/source-pictures");
const require = createRequire(process.env.DH_PLANNER ?? path.join(os.homedir(), "digital-habits-tools/digital-habits-planner/package.json"));
const { chromium } = require("playwright");

const TARGETS = {
  mac: { width: 1440, height: 900, scale: 2 }, // 2880 x 1800
  ipad: { width: 1440, height: 1920, scale: 2064 / 1440, portrait: true }, // 2064 x 2752
  iphone: { width: 440, height: 956, scale: 3, phone: true }, // 1320 x 2868
};

// Its own look, apart from Digital Habits: Focus: black and white only.
const INK = "#1a1a1a";
const NAVY = "#141414"; // the dark slide
const PAPER = "#ffffff";
const BLUE = INK; // captions and ticks
const SKY = "#ffffff"; // the labels and arrows on the dark slide

const POPUP_W = 200; // the popup's width on a Mac or iPad (body { width } in popup.css)
const NAME = "‘No Distractions’ for YouTube";

/** Playwright's headless shell, or the newest one in its cache. */
function shellPath() {
  if (process.env.PW_CHROMIUM) return process.env.PW_CHROMIUM;
  const cache = path.join(os.homedir(), "Library/Caches/ms-playwright");
  const dirs = fs.existsSync(cache) ? fs.readdirSync(cache).sort().reverse() : [];
  for (const dir of dirs.filter((d) => d.startsWith("chromium_headless_shell-"))) {
    const exe = path.join(cache, dir, "chrome-headless-shell-mac-arm64/chrome-headless-shell");
    if (fs.existsSync(exe)) return exe;
  }
  return undefined;
}

const fileUri = (file) => `data:image/${file.endsWith(".svg") ? "svg+xml" : file.endsWith(".jpg") ? "jpeg" : "png"};base64,${fs.readFileSync(file).toString("base64")}`;
const pngUri = (buffer) => `data:image/png;base64,${buffer.toString("base64")}`;
const source = (name) => fileUri(path.join(SRC, name));

/** A Lucide icon as SVG markup. */
async function lucide(name, size) {
  const file = path.join(path.dirname(require.resolve("lucide-react")), `../esm/icons/${name}.mjs`);
  const { __iconNode } = await import(file);
  const shapes = __iconNode
    .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== "key").map(([k, v]) => `${k}="${v}"`).join(" ")}/>`)
    .join("");
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`;
}

// ---------------------------------------------------------------------------
// The popup
// ---------------------------------------------------------------------------

/** The browser API, as much of it as popup.js uses, over a store in memory. */
function fakeExtensionApi({ tabUrl, store }) {
  const sync = { ...store };
  const read = (keys) => {
    if (keys == null) return { ...sync };
    if (typeof keys === "string") keys = [keys];
    if (Array.isArray(keys)) return Object.fromEntries(keys.filter((k) => k in sync).map((k) => [k, sync[k]]));
    return Object.fromEntries(Object.entries(keys).map(([k, d]) => [k, k in sync ? sync[k] : d]));
  };
  const later = (cb, value) => cb && setTimeout(() => cb(value));
  const area = {
    get: (keys, cb) => (later(cb, read(keys)), Promise.resolve(read(keys))),
    set: (values, cb) => (Object.assign(sync, values), later(cb), Promise.resolve()),
    remove: (keys, cb) => (later(cb), Promise.resolve()),
  };
  window.chrome = {
    runtime: {
      getManifest: () => ({ version: "store" }),
      getURL: (p) => p,
      lastError: undefined,
      onMessage: { addListener() {} },
      sendMessage: (message, cb) => later(cb, undefined),
    },
    storage: { sync: area, local: area, onChanged: { addListener() {} } },
    tabs: {
      query: (query, cb) => later(cb, [{ id: 1, url: tabUrl }]),
      create() {},
      // No content script answers: the popup reads its settings from storage.
      sendMessage: (id, message, cb) => later(cb, undefined),
    },
  };
  window.browser = window.chrome;
}

/**
 * The popup for a page, with these settings. Answers with the picture and
 * with the places of `spots` (text that the labels point at), in CSS pixels.
 * `phone` draws it as on an iPhone, where it fills the width of the sheet.
 */
async function popupPicture(browser, { url, store = {}, height = 600, phone = false, prepare, spots = {} }) {
  const width = phone ? 338 : POPUP_W;
  const context = await browser.newContext({
    viewport: { width, height },
    // The popup's CSS tells an iPhone from an iPad or a Mac by the screen's width.
    screen: phone ? { width: 430, height: 932 } : { width: 1440, height: 900 },
    deviceScaleFactor: 3,
  });
  await context.addInitScript(fakeExtensionApi, { tabUrl: url, store });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.warn("popup:", e.message));
  // popup.js is a module, which Chromium will not load from file://: serve the folder instead.
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
  await page.route("http://popup.test/**", (route) => {
    const file = path.join(EXT, decodeURIComponent(new URL(route.request().url()).pathname));
    if (!file.startsWith(EXT) || !fs.existsSync(file)) return route.fulfill({ status: 404 });
    route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] ?? "application/octet-stream" });
  });
  await page.goto("http://popup.test/popup.html");
  // The note about Digital Habits: Focus is for people who have the extension, not for the store.
  await page.addStyleTag({ content: "#sunsetBanner { display: none !important; }" });
  await page.waitForTimeout(1200);
  if (prepare) await prepare(page);
  const places = await page.evaluate((wanted) => {
    const out = {};
    for (const [name, text] of Object.entries(wanted)) {
      const el = [...document.querySelectorAll("body *")].find(
        (e) => e.offsetParent !== null && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().startsWith(text)),
      );
      const r = el?.getBoundingClientRect();
      out[name] = r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
    }
    return out;
  }, spots);
  for (const [name, spot] of Object.entries(places)) if (!spot) console.warn(`popup: no place for "${name}"`);
  const picture = await page.screenshot();
  await context.close();
  return { picture, spots: places, size: { width, height } };
}

// A close-up of the whole-site settings: the footer (Save settings) would cover them, so it is left out.
const closeUp = async (p) => {
  await p.addStyleTag({ content: "footer { display: none !important; }" });
};

// ---------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------

const SHADOW = "box-shadow: 0 0 0 1.5px rgba(47,58,74,0.22), 0 18px 44px rgba(20,30,45,0.22);";
const ICON = fileUri(path.join(EXT, "images/icon-resized-128.png"));

/** A Safari-like window on a Mac: lights, an address, and the extension's button. `popup` hangs from the button. */
function browserWindow({ x, y, width, host, site, popup }) {
  const bar = 42;
  const viewH = width / 1.6; // the website pictures are 1280 x 800
  const pop = popup
    ? `<div style="position:absolute; right:${popup.right ?? 14}px; top:${bar - 4}px; width:${popup.width}px; height:${popup.width * popup.ratio}px;
         border-radius:10px; overflow:hidden; ${SHADOW}"><img src="${pngUri(popup.picture)}" style="width:100%; display:block"></div>`
    : "";
  return {
    viewH,
    bar,
    html: `<div style="position:absolute; left:${x}px; top:${y}px; width:${width}px; height:${bar + viewH}px; border-radius:12px; overflow:hidden; background:#fff; ${SHADOW}">
      <div style="height:${bar}px; background:#eceef1; display:flex; align-items:center; gap:14px; padding:0 14px; border-bottom:1px solid #d9dce1">
        <span style="display:flex; gap:7px">${["#ee6a5f", "#f5bd4f", "#61c454"].map((c) => `<i style="width:11px;height:11px;border-radius:50%;background:${c};display:block"></i>`).join("")}</span>
        <span style="flex:1; height:26px; border-radius:13px; background:#fff; color:#4a5565; font:14px/26px -apple-system, 'Helvetica Neue', sans-serif; padding:0 14px">${host}</span>
        <span style="width:30px; height:30px; border-radius:8px; display:grid; place-items:center; background:${popup ? "#d7dbe1" : "transparent"}"><img src="${ICON}" style="width:20px"></span>
      </div>
      <img src="${site}" style="width:100%; display:block">
    </div>${pop ? `<div style="position:absolute; left:${x}px; top:${y}px; width:${width}px; height:${bar + viewH}px">${pop}</div>` : ""}`,
  };
}

/** A phone, with the site and the extension's sheet over its lower part, as Safari on iPhone shows it. `sheetTop` is where the sheet starts (0..1). */
function phone({ x, y, width, site, popup, sheetTop = 0.42 }) {
  const bezel = 11;
  const bar = 44; // a status bar, so the site clears the rounded corners
  const screenW = width - bezel * 2;
  const screenH = screenW * (932 / 430);
  const sheet = popup
    ? `<div style="position:absolute; left:0; right:0; top:${screenH * sheetTop}px; bottom:0; background:#f4f4f4; border-radius:16px 16px 0 0; overflow:hidden; box-shadow:0 -6px 24px rgba(20,30,45,0.25)">
         <div style="width:38px; height:5px; border-radius:3px; background:#c9c9cc; margin:7px auto 0"></div>
         <div style="display:flex; align-items:center; justify-content:center; gap:7px; padding:8px 0 6px; font:600 13px -apple-system, 'Helvetica Neue', sans-serif; color:#222">
           <img src="${ICON}" style="width:18px">${NAME}</div>
         <img src="${pngUri(popup.picture)}" style="width:100%; display:block">
       </div>`
    : "";
  return `<div style="position:absolute; left:${x}px; top:${y}px; width:${width}px; height:${screenH + bezel * 2}px; border-radius:52px; background:#16191f; padding:${bezel}px; box-shadow:0 24px 50px rgba(20,30,45,0.35)">
    <div style="position:relative; width:${screenW}px; height:${screenH}px; border-radius:42px; overflow:hidden; background:#fff">
      <div style="height:${bar}px; display:flex; align-items:center; justify-content:space-between; padding:4px 30px 0; font:600 15px -apple-system, 'Helvetica Neue', sans-serif; color:#111">
        <span>9:41</span><i style="width:25px; height:12px; border:1.5px solid #111; border-radius:4px; display:block; box-shadow:inset 0 0 0 1.5px #fff; background:#111"></i></div>
      <img src="${site}" style="width:100%; display:block">
      <div style="position:absolute; left:50%; top:10px; width:96px; height:28px; margin-left:-48px; border-radius:16px; background:#000"></div>
      ${sheet}
    </div>
  </div>`;
}

/**
 * Part of an iPad in portrait, running off the foot of the slide, with Safari's
 * bar and the popover under the address. Drawn in iPad points (1032 wide) and
 * scaled to `width`. Answers with the HTML and `at(spot)`, which places a point
 * of the popover on the slide.
 */
async function ipad({ x, y, width, site, popup, host = "youtube.com" }) {
  const bezel = 18;
  const s = (width - bezel * 2) / 1032;
  const icon = async (name) => lucide(name, 22);
  const [sidebar, back, share, plus, tabs] = await Promise.all(["panel-left", "chevron-left", "share", "plus", "copy"].map(icon));
  const buttonX = 690; // the extension's button, at the right of the address (the address runs 295..715)
  const popX = buttonX - POPUP_W / 2;
  const popY = 24 + 50 + 6;
  const pop = popup
    ? `<div style="position:absolute; left:${popX}px; top:${popY}px; width:${POPUP_W}px; border-radius:14px; overflow:hidden; box-shadow:0 0 0 1px rgba(0,0,0,0.12), 0 16px 40px rgba(20,30,45,0.28)">
         <img src="${pngUri(popup.picture)}" style="width:100%; display:block"></div>
       <i style="position:absolute; left:${buttonX - 9}px; top:${popY - 8}px; width:18px; height:18px; background:#fff; transform:rotate(45deg); box-shadow:-1px -1px 0 rgba(0,0,0,0.08)"></i>`
    : "";
  const html = `<div style="position:absolute; left:${x}px; top:${y}px; width:${width}px; height:${1376 * s + bezel * 2}px; border-radius:${60 * s}px; background:#16191f; padding:${bezel}px; box-shadow:0 24px 60px rgba(20,30,45,0.35)">
    <div style="position:relative; width:${1032 * s}px; height:${1376 * s}px; border-radius:${42 * s}px; overflow:hidden; background:#fff">
      <div style="position:absolute; left:0; top:0; width:1032px; height:1376px; transform:scale(${s}); transform-origin:0 0; font-family:-apple-system, 'Helvetica Neue', sans-serif; color:#111">
        <div style="height:24px; display:flex; align-items:center; justify-content:space-between; padding:0 22px; font-size:13px; font-weight:600; background:#f7f7f7">
          <span>9:41&nbsp;&nbsp;Tue 21 Oct</span><i style="width:24px; height:11px; border:1.5px solid #111; border-radius:3px; display:block; box-shadow:inset 0 0 0 1.5px #f7f7f7; background:#111"></i></div>
        <div style="height:50px; display:flex; align-items:center; gap:18px; padding:0 18px; background:#f7f7f7; border-bottom:1px solid #dcdcde; color:#3478f6">
          ${sidebar}${back}
          <div style="flex:1; display:flex; justify-content:center"><div style="position:relative; width:420px; height:36px; border-radius:10px; background:#e9e9eb; display:flex; align-items:center; justify-content:center; font-size:15px; font-weight:600; color:#111">${host}
            <span style="position:absolute; left:${buttonX - 295 - 13}px; top:6px; width:26px; height:24px; border-radius:6px; display:grid; place-items:center; background:${popup ? "#d4d4d8" : "transparent"}"><img src="${ICON}" style="width:18px"></span></div></div>
          ${share}${plus}${tabs}
        </div>
        <img src="${site}" style="width:1032px; display:block">
        ${pop}
      </div>
    </div>
  </div>`;
  const at = (spot, dx = 0, dy = 0.5) => ({ x: x + bezel + (popX + spot.x + dx) * s, y: y + bezel + (popY + spot.y + spot.h * dy) * s });
  return { html, at, s };
}

/** Arrows: a curve from each label to its place, with a head. */
function drawArrows(arrows, colour) {
  const paths = arrows
    .map(({ from, to, bend }) => {
      const mx = (from.x + to.x) / 2 + (bend.x ?? 0);
      const my = (from.y + to.y) / 2 + (bend.y ?? 0);
      const angle = Math.atan2(to.y - my, to.x - mx);
      const head = (turn) => `${to.x - 16 * Math.cos(angle + turn)},${to.y - 16 * Math.sin(angle + turn)}`;
      return `<path d="M${from.x},${from.y} Q${mx},${my} ${to.x},${to.y}"/><path d="M${head(0.45)} L${to.x},${to.y} L${head(-0.45)}"/>`;
    })
    .join("");
  return `<svg style="position:absolute; inset:0; width:100%; height:100%; overflow:visible; fill:none; stroke:${colour}; stroke-width:2.6; stroke-linecap:round; stroke-linejoin:round">${paths}</svg>`;
}

/** A slide page. The drawing is made for `stage`: 1440 x 900 for the Mac, 440 x 956 for the phone, 1440 x 1920 for the iPad. */
function page(target, { background, colour, body, css = "" }) {
  const stage = target.phone ? { width: 440, height: 956 } : { width: target.width, height: target.height };
  return `<!doctype html><meta charset="utf-8"><style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; }
    body { background: ${background}; color: ${colour}; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; }
    .stage { position: absolute; left: 50%; top: 50%; width: ${stage.width}px; height: ${stage.height}px; margin: -${stage.height / 2}px 0 0 -${stage.width / 2}px; }
    h1, h2 { font-weight: 700; letter-spacing: -0.02em; text-align: center; }
    .label { position: absolute; font-size: 28px; line-height: 1.22; white-space: nowrap; }
    ${css}
  </style><div class="stage">${body}</div>`;
}

// ---------------------------------------------------------------------------
// Slides
// ---------------------------------------------------------------------------

const HIDDEN = { youtubeShortsStatus: true, youtubeRecVidsStatus: true, youtubeCommentsStatus: true, youtubeRelatedStatus: true };

/** Slide 1: a calm YouTube home page, and the popup that made it so. */
async function slideHide(browser, target) {
  const icons = { feed: await lucide("eye-off", 30), shorts: await lucide("ban", 30), any: await lucide("mouse-pointer-click", 30) };
  const points = [
    [icons.feed, "Recommendations"],
    [icons.shorts, "Shorts & comments"],
    [icons.any, "and anything else you want"],
  ];
  if (target.phone) {
    const popup = await popupPicture(browser, { url: "https://m.youtube.com/", store: HIDDEN, height: 640, phone: true });
    return page(target, {
      background: NAVY,
      colour: "#ffffff",
      css: `h1 { font-size: 33px; line-height: 1.12; padding: 52px 24px 0; }
        ul { list-style: none; margin: 22px auto 0; width: max-content; } li { display: flex; align-items: center; gap: 12px; font-size: 21px; line-height: 1.75; }
        li svg { width: 24px; height: 24px; }`,
      body: `<h1>Hide distracting features on YouTube</h1>
        <ul>${points.map(([i, t]) => `<li>${i}<span>${t}</span></li>`).join("")}</ul>
        ${phone({ x: 40, y: 300, width: 360, site: source("youtube-mobile-home-hidden.png"), popup, sheetTop: 0.3 })}`,
    });
  }
  const popup = await popupPicture(browser, {
    url: "https://www.youtube.com/",
    store: HIDDEN,
    height: 470,
    spots: { pick: "Hide custom element", rec: "Shorts" },
  });
  if (target.portrait) {
    const pad = await ipad({ x: 110, y: 640, width: 1220, site: source("youtube-ipad-home-hidden.png"), popup });
    const { pick, rec } = popup.spots;
    const labels = [
      { text: "Click to hide<br>any element", x: 250, y: 900, from: { x: 520, y: 950 }, to: pad.at(pick, -10), bend: { y: -30 } },
      { text: "Ready-made<br>options", x: 300, y: 1180, from: { x: 520, y: 1230 }, to: pad.at(rec, -36), bend: { y: 26 } },
    ];
    return page(target, {
      background: NAVY,
      colour: "#ffffff",
      css: `h1 { font-size: 76px; line-height: 1.1; padding: 150px 60px 0; }
        ul { list-style: none; margin: 44px auto 0; width: max-content; } li { display: flex; align-items: center; gap: 18px; font-size: 46px; line-height: 1.6; }
        li svg { width: 46px; height: 46px; }`,
      body: `<h1>Hide distracting features on YouTube</h1>
        <ul>${points.map(([i, t]) => `<li>${i}<span>${t}</span></li>`).join("")}</ul>
        ${pad.html}
        ${labels.map((l) => `<div class="label" style="left:${l.x}px; top:${l.y}px; color:${SKY}; font-size:42px">${l.text}</div>`).join("")}
        ${drawArrows(labels, SKY)}`,
    });
  }
  const win = { x: 70, y: 250, width: 920 };
  const pop = { width: 250, ratio: popup.size.height / popup.size.width, right: 18 };
  const k = pop.width / popup.size.width;
  const popX = win.x + win.width - pop.right - pop.width;
  const popY = win.y + 42 - 4;
  const at = (s, fx, fy) => ({ x: popX + (s.x + s.w * fx) * k, y: popY + (s.y + s.h * fy) * k });
  const { html } = browserWindow({ ...win, host: "youtube.com", site: source("youtube-home-hidden.png"), popup: { ...popup, ...pop } });
  const labels = [
    { text: "Click to hide<br>any element", x: 1040, y: 330, from: { x: 1032, y: 352 }, to: at(popup.spots.pick, 1.05, 0.5), bend: { y: -20 } },
    { text: "Ready-made options:<br>Shorts, comments,<br>recommendations…", x: 1040, y: 640, from: { x: 1032, y: 665 }, to: at(popup.spots.rec, 1.6, 0.5), bend: { y: 26 } },
  ];
  return page(target, {
    background: NAVY,
    colour: "#ffffff",
    css: `h1 { font-size: 64px; padding-top: 58px; }
      ul { list-style: none; display: flex; justify-content: center; gap: 44px; margin-top: 30px; } li { display: flex; align-items: center; gap: 12px; font-size: 29px; }`,
    body: `<h1>Hide distracting features on YouTube</h1>
      <ul>${points.map(([i, t]) => `<li>${i}<span>${t}</span></li>`).join("")}</ul>
      ${html}
      ${labels.map((l) => `<div class="label" style="left:${l.x}px; top:${l.y}px; color:${SKY}">${l.text}</div>`).join("")}
      ${drawArrows(labels, SKY)}`,
  });
}

/** Slide 2: Delay. */
async function slideDelay(browser, target) {
  const check = await lucide("circle-check-big", 30);
  const points = ["Wait a few seconds before YouTube opens, and remember why you came", "Add a wait before your settings open, so a change takes time"];
  const store = { ...HIDDEN, youtubeAccessDelayStatus: true, youtubeAccessDelaySeconds: 10 };
  if (target.phone) {
    return page(target, {
      background: PAPER,
      colour: INK,
      css: `h1 { font-size: 34px; line-height: 1.12; padding: 52px 20px 0; }
        ul { list-style: none; margin: 22px 34px 0; } li { display: flex; gap: 10px; font-size: 18px; line-height: 1.3; margin-bottom: 10px; } li svg { width: 22px; height: 22px; flex-shrink: 0; color: ${BLUE}; }`,
      body: `<h1>Pause before you watch</h1>
        <ul>${points.map((t) => `<li>${check}<span>${t}</span></li>`).join("")}</ul>
        ${phone({ x: 40, y: 330, width: 360, site: source("youtube-mobile-home-delay.png") })}`,
    });
  }
  const popup = await popupPicture(browser, { url: "https://www.youtube.com/", store, height: 155, prepare: closeUp });
  const popCard = (x, y, w) => `<div style="position:absolute; left:${x}px; top:${y}px; width:${w}px; border-radius:12px; overflow:hidden; ${SHADOW}"><img src="${pngUri(popup.picture)}" style="width:100%; display:block"></div>`;
  if (target.portrait) {
    return page(target, {
      background: PAPER,
      colour: INK,
      css: `h1 { font-size: 84px; line-height: 1.1; padding: 150px 80px 0; }
        ul { list-style: none; margin: 50px auto 0; width: 1120px; } li { display: flex; gap: 20px; font-size: 42px; line-height: 1.3; margin-bottom: 22px; }
        li svg { width: 48px; height: 48px; flex-shrink: 0; margin-top: 2px; color: ${BLUE}; }
        .shot { position: absolute; left: 200px; top: 600px; width: 1120px; height: 900px; border-radius: 16px; overflow: hidden; ${SHADOW} }
        .shot img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 53%; display: block; }`,
      body: `<h1>Pause before you watch</h1>
        <ul>${points.map((t) => `<li>${check}<span>${t}</span></li>`).join("")}</ul>
        <div class="shot"><img src="${source("youtube-ipad-home-delay.png")}"></div>
        ${popCard(100, 1400, 560)}`,
    });
  }
  const { html } = browserWindow({ x: 560, y: 220, width: 820, host: "youtube.com", site: source("youtube-home-delay.png") });
  return page(target, {
    background: PAPER,
    colour: INK,
    css: `h1 { font-size: 64px; padding-top: 60px; }
      ul { position: absolute; left: 80px; top: 220px; width: 430px; list-style: none; } li { display: flex; gap: 16px; font-size: 29px; line-height: 1.3; margin-bottom: 30px; }
      li svg { width: 34px; height: 34px; flex-shrink: 0; margin-top: 2px; color: ${BLUE}; }`,
    body: `<h1>Pause before you watch</h1>
      <ul>${points.map((t) => `<li>${check}<span>${t}</span></li>`).join("")}</ul>
      ${html}${popCard(80, 560, 400)}`,
  });
}

/** Slide 3: Greyscale and Redirect. */
async function slideLessTempting(browser, target) {
  const card = (p, w) =>
    `<div style="width:${w}px; height:${(w * p.size.height) / p.size.width}px; border-radius:12px; overflow:hidden; ${SHADOW}"><img src="${pngUri(p.picture)}" style="width:100%; display:block"></div>`;
  const redirect = await popupPicture(browser, {
    url: "https://www.youtube.com/",
    store: { youtubeRedirectStatus: true, youtubeRedirectUrl: "/feed/subscriptions" },
    height: target.phone ? 197 : 216,
    phone: target.phone,
    prepare: closeUp,
  });
  // Half in colour, half in greyscale: the same page, with a line between at `top`..`bottom` (0..1).
  const split = (colour, grey, w, h, [top, bottom] = [0.55, 0.45]) => `<div style="position:relative; width:${w}px; height:${h}px; overflow:hidden">
      <img src="${colour}" style="position:absolute; inset:0; width:100%">
      <div style="position:absolute; inset:0; clip-path:polygon(${top * 100}% 0, 100% 0, 100% 100%, ${bottom * 100}% 100%)"><img src="${grey}" style="width:100%"></div>
      <svg style="position:absolute; inset:0" width="${w}" height="${h}"><line x1="${w * top}" y1="0" x2="${w * bottom}" y2="${h}" stroke="#fff" stroke-width="4"/></svg>
      ${["Before", "Greyscale"].map((t, i) => `<span style="position:absolute; bottom:${h * 0.04}px; ${i ? "right" : "left"}:${w * 0.03}px; background:rgba(30,40,55,0.82); color:#fff; border-radius:999px; padding:${w * 0.006}px ${w * 0.018}px; font-size:${Math.max(13, w * 0.022)}px">${t}</span>`).join("")}
    </div>`;
  if (target.phone) {
    const w = 338;
    const h = w * (932 / 430) * 0.5;
    return page(target, {
      background: PAPER,
      colour: INK,
      css: `h1 { font-size: 34px; line-height: 1.12; padding: 52px 20px 0; }
        .cap { color: ${BLUE}; font-size: 19px; line-height: 1.25; text-align: center; }`,
      body: `<h1>Make YouTube less tempting</h1>
        <div class="cap" style="margin-top:16px">Greyscale takes the colour out of YouTube</div>
        <div style="position:absolute; left:51px; top:180px; border-radius:22px; overflow:hidden; ${SHADOW}">${split(source("youtube-mobile-search-colour.png"), source("youtube-mobile-search-greyscale.png"), w, h)}</div>
        <div class="cap" style="position:absolute; left:0; right:0; top:${180 + h + 26}px">Redirect the home page<br>to your subscriptions</div>
        <div style="position:absolute; left:51px; top:${180 + h + 90}px">${card(redirect, w)}</div>`,
    });
  }
  if (target.portrait) {
    const w = 1180;
    const h = w / 1.6;
    return page(target, {
      background: PAPER,
      colour: INK,
      css: `h1 { font-size: 84px; line-height: 1.1; padding: 150px 80px 0; } .cap { position: absolute; left: 0; right: 0; color: ${BLUE}; font-size: 44px; text-align: center; }`,
      body: `<h1>Make YouTube less tempting</h1>
        <div class="cap" style="top:330px">Greyscale takes the colour out of YouTube</div>
        <div style="position:absolute; left:${(1440 - w) / 2}px; top:410px; border-radius:16px; overflow:hidden; ${SHADOW}">${split(source("youtube-ipad-search-colour.jpg"), source("youtube-ipad-search-greyscale.jpg"), w, h, [0.34, 0.28])}</div>
        <div class="cap" style="top:${410 + h + 50}px">Redirect the home page to your subscriptions</div>
        <div style="position:absolute; left:${(1440 - 600) / 2}px; top:${410 + h + 130}px">${card(redirect, 600)}</div>`,
    });
  }
  const winW = 860;
  const winH = winW / 1.6;
  return page(target, {
    background: PAPER,
    colour: INK,
    css: `h1 { font-size: 64px; padding-top: 60px; }
      .cap { position: absolute; color: ${BLUE}; font-size: 28px; line-height: 1.25; }`,
    body: `<h1>Make YouTube less tempting</h1>
      <div class="cap" style="left:70px; top:192px">Greyscale takes the colour out of YouTube</div>
      <div style="position:absolute; left:70px; top:250px; border-radius:12px; overflow:hidden; ${SHADOW}">${split(source("youtube-search-colour.png"), source("youtube-search-greyscale.png"), winW, winH, [0.3, 0.24])}</div>
      <div class="cap" style="left:1000px; top:192px">Redirect the home page<br>to your subscriptions</div>
      <div style="position:absolute; left:1000px; top:290px">${card(redirect, 370)}</div>`,
  });
}

// The order of the store listing. The first ones show before a person scrolls.
const SLIDES = [
  { id: "01-hide-distractions", make: slideHide },
  { id: "02-delay", make: slideDelay },
  { id: "03-less-tempting", make: slideLessTempting },
];

const only = process.argv.slice(2).find((a) => !a.startsWith("--"));
const stores = (process.env.STORES ?? Object.keys(TARGETS).join(",")).split(",");
const browser = await chromium.launch({ executablePath: shellPath() });
const shrink = (...args) => new Promise((ok, fail) => execFile("sips", args, (e) => (e ? fail(e) : ok())));
await Promise.all(
  stores.map(async (store) => {
    const target = TARGETS[store];
    const dir = path.join(OUT, store, "en");
    fs.mkdirSync(dir, { recursive: true });
    for (const slide of SLIDES) {
      if (only && !slide.id.startsWith(only)) continue;
      const html = await slide.make(browser, target);
      // Drawn at twice the size, then shrunk: cleaner text than drawing small.
      const context = await browser.newContext({ viewport: { width: target.width, height: target.height }, deviceScaleFactor: target.scale * 2 });
      const tab = await context.newPage();
      await tab.setContent(html, { waitUntil: "load" });
      await tab.waitForTimeout(300);
      const file = path.join(dir, `${slide.id}.png`);
      await tab.screenshot({ path: file + ".big.png" });
      await context.close();
      await shrink("-z", String(Math.round(target.height * target.scale)), String(Math.round(target.width * target.scale)), file + ".big.png", "--out", file);
      fs.rmSync(file + ".big.png");
      console.log(path.relative(ROOT, file));
    }
  }),
);
await browser.close();
