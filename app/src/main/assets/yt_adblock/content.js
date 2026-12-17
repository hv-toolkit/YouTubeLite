(function () {
  if (window.__ytLiteInjected) return;
  window.__ytLiteInjected = true;

  // 1. Background playback & ad-stripping via Gecko wrappedJSObject (bypasses page CSP cleanly)
  try {
    const win = window.wrappedJSObject || window;
    const doc = document.wrappedJSObject || document;
    const docProto = (win.Document && win.Document.prototype) || doc;
    const defineProp = win.Object ? win.Object.defineProperty : Object.defineProperty;
    const exp = typeof exportFunction === "function" ? exportFunction : (fn) => fn;

    const falseGetter = exp(() => false, win);
    const visibleGetter = exp(() => "visible", win);

    const descFalse = new win.Object();
    descFalse.get = falseGetter;
    descFalse.configurable = true;
    descFalse.enumerable = true;

    const descVisible = new win.Object();
    descVisible.get = visibleGetter;
    descVisible.configurable = true;
    descVisible.enumerable = true;

    for (const target of [docProto, doc]) {
      try {
        defineProp(target, "hidden", descFalse);
        defineProp(target, "webkitHidden", descFalse);
        defineProp(target, "visibilityState", descVisible);
      } catch (err) {
        console.warn("YTL_VIS_ERR", String(err));
      }
    }

    const stopVis = exp((e) => {
      e.stopImmediatePropagation();
    }, win);
    win.addEventListener("visibilitychange", stopVis, true);
    doc.addEventListener("visibilitychange", stopVis, true);
    win.addEventListener("webkitvisibilitychange", stopVis, true);
    doc.addEventListener("webkitvisibilitychange", stopVis, true);
    win.addEventListener("pagehide", stopVis, true);
    win.addEventListener("blur", stopVis, true);
    doc.addEventListener("blur", stopVis, true);

    const hasFocusTrue = exp(() => true, win);
    try {
      docProto.hasFocus = hasFocusTrue;
      doc.hasFocus = hasFocusTrue;
    } catch (_) {}

    let allowNativePause = false;
    let origVideoPause = null;
    let nativeInPip = null;
    let nativeInBg = false;

    try {
      const mediaProto = win.HTMLMediaElement && win.HTMLMediaElement.prototype;
      if (mediaProto && mediaProto.pause) {
        const origPause = mediaProto.pause;
        origVideoPause = origPause;
        mediaProto.pause = exp(function() {
          const isFs = !!(doc.fullscreenElement || doc.webkitFullscreenElement);
          const isSmallPipSize = win.innerHeight > 0 && win.innerHeight < 340 && win.innerWidth < 500;
          const isPip = !isFs && isSmallPipSize && nativeInPip !== false;
          if ((isPip || nativeInBg) && !allowNativePause) {
            return;
          }
          allowNativePause = false;
          return origPause.call(this);
        }, win);
      }
    } catch (_) {}

    if (window === window.top && typeof browser !== "undefined" && browser.runtime && browser.runtime.connect) {
      try {
        const port = browser.runtime.connect({ name: "ytl-ctrl" });
        port.onMessage.addListener((msg) => {
          if (!msg || !msg.cmd) return;
          if (msg.cmd === "bg") {
            nativeInBg = !!msg.inBg;
            return;
          }
          if (msg.cmd === "pip") {
            nativeInPip = !!msg.inPip;
            document.documentElement.classList.toggle("ytl-pip", nativeInPip);
            if (!nativeInPip) {
              const v = doc.querySelector("video");
              if (v && !v.paused) {
                v.dispatchEvent(new win.Event("play"));
                v.dispatchEvent(new win.Event("playing"));
              }
            }
            return;
          }
          const v = doc.querySelector("video");
          if (msg.cmd === "pause") {
            allowNativePause = true;
            if (v && origVideoPause) {
              origVideoPause.call(v);
            } else if (v) {
              v.pause();
            }
            setTimeout(() => { allowNativePause = false; }, 300);
          } else if (msg.cmd === "play") {
            if (v) v.play();
          } else if (msg.cmd === "next") {
            const btn = doc.querySelector(".ytp-next-button, button[aria-label*='Next' i], a.ytp-next-button");
            if (btn) btn.click();
          } else if (msg.cmd === "prev") {
            const btn = doc.querySelector(".ytp-prev-button, button[aria-label*='Previous' i], a.ytp-prev-button");
            if (btn && !btn.disabled && btn.getAttribute("aria-disabled") !== "true") {
              btn.click();
            } else if (v && v.currentTime > 3) {
              v.currentTime = 0;
            } else {
              history.back();
            }
          } else if (msg.cmd === "seek" && typeof msg.posSec === "number") {
            if (v) v.currentTime = msg.posSec;
          }
        });
      } catch (_) {}
    }
  } catch (_) {}

  function applyPlayerQuality(q) {
    try {
      const doc = document.wrappedJSObject || document;
      const player = doc.getElementById("movie_player") || doc.querySelector(".html5-video-player");
      if (!player || !q || q === "auto") return;
      if (typeof player.setPlaybackQualityRange === "function") {
        player.setPlaybackQualityRange(q, q);
      }
      if (typeof player.setPlaybackQuality === "function") {
        player.setPlaybackQuality(q);
      }
    } catch (_) {}
  }

  // 2. Native YouTube-themed styles
  const style = document.createElement("style");
  style.id = "yt-lite-adblock-css";
  style.textContent = [
    "ytd-ad-slot-renderer",
    "ytd-banner-promo-renderer",
    "ytd-promoted-sparkles-web-renderer",
    "ytd-display-ad-renderer",
    "ytd-companion-slot-renderer",
    "ytd-in-feed-ad-layout-renderer",
    "ytm-promoted-sparkles-web-renderer",
    "ytm-promoted-sparkles-text-search-renderer",
    "ytm-companion-slot-renderer",
    "ytm-mealbar-promo-renderer",
    "yt-mealbar-promo-renderer",
    "ytd-statement-banner-renderer",
    "ytm-app-banner-renderer",
    "ad-slot-renderer",
    ".ytp-ad-module",
    ".ytp-ad-overlay-container",
    ".ytp-ad-player-overlay",
    ".ytp-ad-image-overlay",
    ".ytp-ad-text-overlay",
    "#player-ads",
    "#masthead-ad",
    "ytd-merch-shelf-renderer",
    ".ad-showing .ytp-ad-preview-container"
  ].join(",") + " { display: none !important; visibility: hidden !important; height: 0 !important; }" +
  `
    html, body {
      overscroll-behavior-y: contain !important;
      -webkit-tap-highlight-color: transparent !important;
      touch-action: pan-y;
    }
    * {
      -webkit-touch-callout: none !important;
      -webkit-user-select: none !important;
      user-select: none !important;
    }
    input, textarea, [contenteditable="true"] {
      -webkit-user-select: text !important;
      user-select: text !important;
    }
    .ytl-menu-item {
      display: flex !important;
      align-items: center !important;
      width: 100% !important;
      padding: 13px 16px !important;
      background: transparent !important;
      border: none !important;
      font-family: Roboto, Arial, sans-serif !important;
      font-size: 16px !important;
      text-align: left !important;
      gap: 20px !important;
      box-sizing: border-box !important;
      cursor: pointer !important;
    }
    .ytl-menu-icon {
      width: 24px !important;
      text-align: center !important;
      font-size: 19px !important;
      flex-shrink: 0 !important;
    }
    .ytl-menu-label {
      flex: 1 !important;
      font-weight: 400 !important;
    }
    .ytl-menu-val {
      font-size: 14px !important;
      opacity: 0.65 !important;
    }
    .ytl-action-chip {
      display: inline-flex !important;
      align-items: center !important;
      gap: 6px !important;
      height: 36px !important;
      padding: 0 14px !important;
      border-radius: 18px !important;
      border: none !important;
      font-family: Roboto, Arial, sans-serif !important;
      font-size: 13px !important;
      font-weight: 500 !important;
      margin-left: 8px !important;
      flex-shrink: 0 !important;
      white-space: nowrap !important;
    }
    #ytl-enhancer-backdrop {
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      background: rgba(0, 0, 0, 0.55);
      display: none;
      align-items: flex-end;
      justify-content: center;
    }
    #ytl-enhancer-sheet {
      width: 100%;
      max-width: 520px;
      border-radius: 16px 16px 0 0;
      padding: 10px 16px 24px;
      font-family: Roboto, Arial, sans-serif;
      font-size: 14px;
      box-sizing: border-box;
    }
    #ytl-enhancer-sheet .ytl-handle {
      width: 38px;
      height: 4px;
      border-radius: 2px;
      background: rgba(128, 128, 128, 0.45);
      margin: 4px auto 14px;
    }
    #ytl-enhancer-sheet .ytl-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 14px;
      gap: 8px;
      flex-wrap: wrap;
    }
    #ytl-enhancer-sheet .ytl-chip {
      border: none;
      border-radius: 16px;
      padding: 6px 11px;
      font-size: 12px;
      font-weight: 500;
    }
    #ytl-enhancer-sheet .ytl-chip.active {
      background: #ff0033 !important;
      color: #fff !important;
      font-weight: 700;
    }
    html.ytl-pip, html.ytl-pip body {
      overflow: hidden !important;
      background: #000 !important;
    }
    html.ytl-pip * {
      animation: none !important;
      transition: none !important;
    }
    html.ytl-pip #header-bar,
    html.ytl-pip ytm-mobile-topbar-renderer,
    html.ytl-pip ytm-pivot-bar-renderer,
    html.ytl-pip ytm-watch-metadata,
    html.ytl-pip ytm-item-section-renderer,
    html.ytl-pip .ytp-chrome-top,
    html.ytl-pip .ytp-chrome-bottom,
    html.ytl-pip .player-controls-content,
    html.ytl-pip #ytl-enhancer-backdrop {
      display: none !important;
    }
    html.ytl-pip #player-container-id,
    html.ytl-pip .player-container,
    html.ytl-pip .html5-video-player {
      position: fixed !important;
      inset: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      max-width: 100vw !important;
      max-height: 100vh !important;
      z-index: 2147483647 !important;
      background: #000 !important;
    }
    html.ytl-pip video {
      position: fixed !important;
      inset: 0 !important;
      width: 100vw !important;
      height: 100vh !important;
      object-fit: contain !important;
      background: #000 !important;
    }
  `;
  (document.head || document.documentElement).appendChild(style);

  let gainNode = null;
  let boostedVideo = null;
  let lastQualityApplied = "";

  function isElementDark(el) {
    let cur = el || document.body || document.documentElement;
    while (cur && cur !== document) {
      const bg = getComputedStyle(cur).backgroundColor;
      const m = bg && bg.match(/\d+(\.\d+)?/g);
      if (m && m.length >= 3) {
        const alpha = m.length >= 4 ? Number(m[3]) : 1;
        if (alpha > 0.2) {
          const lum = (Number(m[0]) + Number(m[1]) + Number(m[2])) / 3;
          return lum < 128;
        }
      }
      cur = cur.parentElement;
    }
    return true;
  }

  function applyEnhancer() {
    const q = localStorage.getItem("ytl_quality") || "hd1080";
    const speed = parseFloat(localStorage.getItem("ytl_speed") || "1");
    const boost = parseFloat(localStorage.getItem("ytl_boost") || "1");
    const loop = localStorage.getItem("ytl_loop") === "1";

    const video = document.querySelector("video");
    if (video) {
      if (Math.abs(video.playbackRate - speed) > 0.01) video.playbackRate = speed;
      if (video.loop !== loop) video.loop = loop;
      if (boost > 1 && video !== boostedVideo) {
        try {
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const src = ctx.createMediaElementSource(video);
          gainNode = ctx.createGain();
          gainNode.gain.value = boost;
          src.connect(gainNode);
          gainNode.connect(ctx.destination);
          boostedVideo = video;
        } catch (_) {}
      } else if (gainNode && Math.abs(gainNode.gain.value - boost) > 0.01) {
        gainNode.gain.value = boost;
      }
    }

    if (q !== "auto" && q !== lastQualityApplied) {
      lastQualityApplied = q;
      applyPlayerQuality(q);
    }
  }

  function openEnhancerSheet(preferDark) {
    let backdrop = document.getElementById("ytl-enhancer-backdrop");
    if (!backdrop && document.body) {
      backdrop = document.createElement("div");
      backdrop.id = "ytl-enhancer-backdrop";
      backdrop.innerHTML = `<div id="ytl-enhancer-sheet"></div>`;
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.style.display = "none";
      });
      document.body.appendChild(backdrop);
    }
    if (!backdrop) return;
    renderEnhancerSheet(document.getElementById("ytl-enhancer-sheet"), preferDark);
    backdrop.style.display = "flex";
  }

  function renderEnhancerSheet(sheet, dark) {
    sheet.style.background = dark ? "#212121" : "#ffffff";
    sheet.style.color = dark ? "#f1f1f1" : "#0f0f0f";
    const chipBg = dark ? "#333333" : "#f2f2f2";
    const chipFg = dark ? "#f1f1f1" : "#0f0f0f";

    const curQ = localStorage.getItem("ytl_quality") || "hd1080";
    const curS = localStorage.getItem("ytl_speed") || "1";
    const curB = localStorage.getItem("ytl_boost") || "1";
    const curL = localStorage.getItem("ytl_loop") || "0";

    const qualities = [
      ["hd2160", "4K"], ["hd1440", "1440p"], ["hd1080", "1080p"],
      ["hd720", "720p"], ["large", "480p"], ["auto", "Auto"]
    ];
    const speeds = ["1", "1.25", "1.5", "2", "2.5", "3"];
    const boosts = [["1", "100%"], ["1.5", "150%"], ["2", "200%"], ["3", "300%"]];

    sheet.innerHTML = `
      <div class="ytl-handle"></div>
      <div class="ytl-row">
        <strong>Quality</strong>
        <div>${qualities.map(([v, l]) =>
          `<button class="ytl-chip ${curQ === v ? "active" : ""}" style="background:${chipBg};color:${chipFg}" data-k="ytl_quality" data-v="${v}">${l}</button>`
        ).join(" ")}</div>
      </div>
      <div class="ytl-row">
        <strong>Speed</strong>
        <div>${speeds.map((v) =>
          `<button class="ytl-chip ${curS === v ? "active" : ""}" style="background:${chipBg};color:${chipFg}" data-k="ytl_speed" data-v="${v}">${v}x</button>`
        ).join(" ")}</div>
      </div>
      <div class="ytl-row">
        <strong>Audio Boost</strong>
        <div>${boosts.map(([v, l]) =>
          `<button class="ytl-chip ${curB === v ? "active" : ""}" style="background:${chipBg};color:${chipFg}" data-k="ytl_boost" data-v="${v}">${l}</button>`
        ).join(" ")}</div>
      </div>
      <div class="ytl-row">
        <strong>Loop Video</strong>
        <div>
          <button class="ytl-chip ${curL === "1" ? "active" : ""}" style="background:${chipBg};color:${chipFg}" data-k="ytl_loop" data-v="${curL === "1" ? "0" : "1"}">${curL === "1" ? "On" : "Off"}</button>
        </div>
      </div>
    `;

    sheet.querySelectorAll(".ytl-chip").forEach((el) => {
      el.addEventListener("click", () => {
        if (el.dataset.k === "ytl_quality") lastQualityApplied = "";
        localStorage.setItem(el.dataset.k, el.dataset.v);
        applyEnhancer();
        renderEnhancerSheet(sheet, dark);
      });
    });
  }

  function closeYouTubeSheet() {
    const backdrop = document.querySelector(".bottom-sheet-backdrop, c3-overlay, .dialog-backdrop");
    if (backdrop) backdrop.click();
  }

  // Find the "Stats for nerds" menu item directly and append Enhance / Download / Offline into its parent list
  function injectIntoSettingsSheet() {
    if (document.querySelector(".ytl-menu-item")) return;

    const candidates = document.querySelectorAll(
      "ytm-menu-item, ytm-list-item-renderer, yt-list-item-view-model, [role='menuitem'], [role='listitem'], button, div"
    );
    let statsRow = null;
    for (const el of candidates) {
      if (el.children.length > 4) continue;
      const t = (el.textContent || "").trim();
      if (t === "Stats for nerds" || t === "Copy Debug Info") {
        statsRow = el;
      }
    }
    if (!statsRow || !statsRow.parentElement) return;

    // Walk up to the list container that has multiple sibling menu rows
    let listParent = statsRow.parentElement;
    while (listParent && listParent.children.length < 3 && listParent.parentElement) {
      listParent = listParent.parentElement;
    }
    if (!listParent || listParent.querySelector(".ytl-menu-item")) return;

    const dark = isElementDark(listParent);
    const fg = dark ? "#f1f1f1" : "#0f0f0f";

    const makeRow = (icon, label, val, onClick) => {
      const btn = document.createElement("button");
      btn.className = "ytl-menu-item";
      btn.style.color = fg;
      btn.innerHTML = `
        <span class="ytl-menu-icon">${icon}</span>
        <span class="ytl-menu-label">${label}</span>
        <span class="ytl-menu-val">${val} &rsaquo;</span>
      `;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        closeYouTubeSheet();
        onClick();
      });
      return btn;
    };

    const curQ = (localStorage.getItem("ytl_quality") || "hd1080").replace("hd", "").toUpperCase();
    const firstChild = listParent.firstChild;
    listParent.insertBefore(makeRow("⚡", "Enhance", curQ, () => openEnhancerSheet(dark)), firstChild);
    listParent.insertBefore(
      makeRow("⬇", "Download video", "Select quality", () => {
        browser.runtime.sendMessage({ action: "download", dark });
      }),
      firstChild
    );
  }

  // Inject "Downloads" (Offline library) into the "You" tab right below "Your videos"
  function injectIntoYouTab() {
    if (document.querySelector(".ytl-you-downloads")) return;
    if (!location.pathname.startsWith("/feed/")) return;

    const candidates = document.querySelectorAll(
      "ytm-compact-link-renderer, ytm-list-item-renderer, ytm-item-section-renderer a, ytm-item-section-renderer button, a, div"
    );
    let yourVideosRow = null;
    for (const el of candidates) {
      if (el.children.length > 4) continue;
      if ((el.textContent || "").trim() === "Your videos") {
        yourVideosRow = el;
        break;
      }
    }
    if (!yourVideosRow) return;

    let rowContainer = yourVideosRow;
    while (rowContainer.parentElement && rowContainer.parentElement.children.length < 3) {
      rowContainer = rowContainer.parentElement;
    }
    const listParent = rowContainer.parentElement;
    if (!listParent || listParent.querySelector(".ytl-you-downloads")) return;

    const dark = isElementDark(listParent);
    const fg = dark ? "#f1f1f1" : "#0f0f0f";

    const btn = document.createElement("button");
    btn.className = "ytl-menu-item ytl-you-downloads";
    btn.style.color = fg;
    btn.innerHTML = `
      <span class="ytl-menu-icon">⬇</span>
      <span class="ytl-menu-label">Downloads</span>
      <span class="ytl-menu-val">Offline &rsaquo;</span>
    `;
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      browser.runtime.sendMessage({ action: "offline", dark });
    });

    if (rowContainer.nextSibling) {
      listParent.insertBefore(btn, rowContainer.nextSibling);
    } else {
      listParent.appendChild(btn);
    }
  }

  // Inject Download chip into YouTube's video action bar (next to Like / Share)
  function injectActionBarDownload() {
    if (!location.pathname.startsWith("/watch")) return;
    if (document.querySelector(".ytl-action-chip")) return;

    const bar = document.querySelector(
      ".slim-video-action-bar-actions, ytm-slim-video-action-bar-renderer .slim-video-action-bar-actions, ytm-slim-video-action-bar-renderer"
    );
    if (!bar) return;

    const dark = isElementDark(bar);
    const btn = document.createElement("button");
    btn.className = "ytl-action-chip";
    btn.style.background = dark ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.05)";
    btn.style.color = dark ? "#f1f1f1" : "#0f0f0f";
    btn.textContent = "⬇ Download";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      browser.runtime.sendMessage({ action: "download", dark });
    });
    bar.appendChild(btn);
  }

  function skipVideoAd() {
    const skipBtn = document.querySelector(
      ".ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button"
    );
    if (skipBtn) skipBtn.click();

    const player = document.querySelector(".html5-video-player");
    const video = document.querySelector("video");
    if (player && player.classList.contains("ad-showing") && video) {
      video.muted = true;
      if (isFinite(video.duration) && video.duration > 0) {
        video.currentTime = video.duration;
      }
    }
  }

  function updatePipLayout() {
    const isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    const isWatch = location.pathname.startsWith("/watch") || location.pathname.startsWith("/shorts");
    const isSmallPipSize = window.innerHeight > 0 && window.innerHeight < 340 && window.innerWidth < 500;
    const isPipWindow = !isFs && isWatch && isSmallPipSize && nativeInPip !== false;
    document.documentElement.classList.toggle("ytl-pip", isPipWindow);
  }

  window.addEventListener("resize", updatePipLayout);

  window.addEventListener("yt-navigate-finish", () => {
    lastQualityApplied = "";
    applyEnhancer();
    injectActionBarDownload();
    injectIntoYouTab();
    updatePipLayout();
    setTimeout(() => {
      injectActionBarDownload();
      injectIntoYouTab();
    }, 800);
  });

  document.addEventListener("click", () => {
    setTimeout(injectIntoSettingsSheet, 150);
    setTimeout(injectIntoSettingsSheet, 400);
    setTimeout(injectIntoYouTab, 250);
  }, true);

  setInterval(() => {
    if (location.pathname.startsWith("/watch") || location.pathname.startsWith("/shorts")) {
      skipVideoAd();
      applyEnhancer();
    }
  }, 1500);
})();
