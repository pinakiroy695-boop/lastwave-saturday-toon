/* ============================================================================
   SATURDAY TOON 2.6.6 — theme script for LastWave (apiVersion 1)
   ----------------------------------------------------------------------------
   Runs as a function body: LastWave and pluginId are in scope.
   Builds: hand-drawn icon pack, film-strip player bar, Home stage (Toon-O-Vision
   TV card), Toon Stage page (/app/saturday-toon),
   Pocket-TV mini player, settings card, and the ink spectrum drawing engine.
   ========================================================================== */
return (function () {
  'use strict';

  var ID = 'saturday-toon';
  var root = document.documentElement;
  var disposed = false;

  var cleanups = [];
  var unsubs = [];
  var intervals = [];
  var observers = [];
  var timeouts = [];
  var rafId = 0;
  var miniSyncRaf = 0;
  var mqRemove = null;
  var scrolling = false;
  var scrollTimer = 0;

  /* Fonts: heavy retro cartoon display, comic shout, hand-lettered UI and a TV OSD mono. */
  var FONT_LINK_ID = 'saturday-toon-fonts';
  try {
    var oldFont = document.getElementById(FONT_LINK_ID);
    if (oldFont) oldFont.remove();
    var fontLink = document.createElement('link');
    fontLink.id = FONT_LINK_ID;
    fontLink.rel = 'stylesheet';
    fontLink.href =
      'https://fonts.googleapis.com/css2?family=Bowlby+One+SC&family=Bangers&family=Kalam:wght@400;700&family=Space+Mono:wght@400;700&display=swap';
    document.head.appendChild(fontLink);
    cleanups.push(function () {
      try {
        fontLink.remove();
      } catch (_) {}
    });
  } catch (_) {}

  /* --------------------------------------------------------------------------
     Storage + preferences
     -------------------------------------------------------------------------- */
  var store = null;
  try {
    store = LastWave && LastWave.storage ? LastWave.storage(pluginId || ID) : null;
  } catch (_) {
    store = null;
  }

  var PREFS_VERSION = 2;

  function readPrefs() {
    /* 1.1.0: covers stay in colour and the doodle wallpaper is on by default.
       Older saves (no v: 2) are migrated instead of keeping the old ink artwork. */
    var out = {
      wiggle: true,
      grain: true,
      inkArt: false,
      wall: true,
      eqMode: 'bars',
      propMode: 'tv',
      cursor: true,
      remaining: false
    };
    var saved = null;
    try {
      saved = store && store.get ? store.get('prefs', null) : null;
    } catch (_) {}
    if (saved && typeof saved === 'object') {
      var current = saved.v === PREFS_VERSION;
      if (typeof saved.wiggle === 'boolean') out.wiggle = saved.wiggle;
      if (typeof saved.grain === 'boolean') out.grain = saved.grain;
      if (current && typeof saved.inkArt === 'boolean') out.inkArt = saved.inkArt;
      if (current && typeof saved.wall === 'boolean') out.wall = saved.wall;
      if (saved.eqMode === 'bars' || saved.eqMode === 'wave') out.eqMode = saved.eqMode;
      if (saved.propMode === 'tv' || saved.propMode === 'flip' || saved.propMode === 'vinyl') out.propMode = saved.propMode;
      if (typeof saved.cursor === 'boolean') out.cursor = saved.cursor;
      if (typeof saved.remaining === 'boolean') out.remaining = saved.remaining;
    }
    return out;
  }

  var prefs = readPrefs();

  function savePrefs() {
    try {
      if (store && store.set) {
        store.set('prefs', {
          v: PREFS_VERSION,
          wiggle: prefs.wiggle,
          grain: prefs.grain,
          inkArt: prefs.inkArt,
          wall: prefs.wall,
          eqMode: prefs.eqMode,
          propMode: prefs.propMode,
          cursor: prefs.cursor,
          remaining: prefs.remaining
        });
      }
    } catch (_) {}
  }

  /* --------------------------------------------------------------------------
     Small helpers
     -------------------------------------------------------------------------- */
  function clamp01(v) {
    v = Number(v);
    if (!isFinite(v)) return 0;
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function pad2(n) {
    n = Math.max(0, Math.floor(Number(n) || 0));
    return n < 10 ? '0' + n : String(n);
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    if (m >= 60) {
      var h = Math.floor(m / 60);
      m = m % 60;
      return h + ':' + pad2(m) + ':' + pad2(s);
    }
    return m + ':' + pad2(s);
  }

  function reducedMotion() {
    try {
      return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) {
      return false;
    }
  }

  function perfMode() {
    return root.getAttribute('data-performance') === 'true';
  }

  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text;
  }

  function htmlEl(markup) {
    var tpl = document.createElement('template');
    tpl.innerHTML = String(markup).trim();
    return tpl.content.firstElementChild;
  }

  function later(fn, ms) {
    var id = setTimeout(function () {
      if (disposed) return;
      fn();
    }, ms);
    timeouts.push(id);
    if (timeouts.length > 80) timeouts.shift();
  }

  function artistOf(t) {
    if (!t) return 'Unknown artist';
    var a = t.artist;
    if (!a && Array.isArray(t.artists)) a = t.artists.filter(Boolean).join(', ');
    return a || 'Unknown artist';
  }

  function artistLine(t) {
    return artistOf(t) + (t && t.album ? ' · ' + t.album : '');
  }

  function trackKey(t) {
    if (!t) return '';
    return (t.id || t.videoId || '') + '|' + (t.title || '') + '|' + (t.artworkUrl || '');
  }

  function catalogueNo(t) {
    if (!t) return 'TOON-0000';
    var s = String(t.id || t.videoId || t.title || '0');
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return 'TOON-' + String(h % 10000).padStart(4, '0');
  }

  /* Cover colour sampler + smooth RGB interpolation for subtle comic halftone mood */
  var tintState = {
    cur: [23, 19, 15],
    tgt: [23, 19, 15],
    swatches: [[23, 19, 15], [96, 86, 76], [168, 154, 138], [236, 226, 206]],
    lastUrl: '__init__',
    raf: 0
  };

  function defaultTintRgb() {
    var v = root.getAttribute('data-lw-theme-variant') || 'ink-paper';
    return v === 'night-reel' ? [241, 235, 219] : [23, 19, 15];
  }

  function parseHexRgb(hex) {
    if (!hex || typeof hex !== 'string') return null;
    var h = hex.replace('#', '').trim();
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function paintTintVar() {
    root.style.setProperty(
      '--toon-art-rgb',
      Math.round(tintState.cur[0]) + ', ' + Math.round(tintState.cur[1]) + ', ' + Math.round(tintState.cur[2])
    );
  }

  function transitionTint(rgb, swatches) {
    tintState.tgt = rgb.slice();
    if (swatches && swatches.length) {
      tintState.swatches = swatches;
      eachPart('syncSwatches', swatches);
    }
    if (tintState.raf) cancelAnimationFrame(tintState.raf);
    var s = tintState.cur.slice();
    var t0 = performance.now();
    var dur = (reducedMotion() || perfMode()) ? 0 : 620;
    function step(now) {
      if (disposed) return;
      var k = dur === 0 ? 1 : clamp01((now - t0) / dur);
      var e = 1 - Math.pow(1 - k, 3);
      for (var i = 0; i < 3; i++) tintState.cur[i] = s[i] + (tintState.tgt[i] - s[i]) * e;
      paintTintVar();
      if (k < 1) tintState.raf = requestAnimationFrame(step);
      else tintState.raf = 0;
    }
    tintState.raf = requestAnimationFrame(step);
  }

  function sampleTrackTint(t, force) {
    var fb = defaultTintRgb();
    if (!t || prefs.inkArt) {
      tintState.lastUrl = t ? (t.artworkUrl || '') : '';
      transitionTint(fb, [fb, [96, 86, 76], [168, 154, 138], [236, 226, 206]]);
      return;
    }
    var url = t.artworkUrl || '';
    if (!force && url === tintState.lastUrl) return;
    tintState.lastUrl = url;
    var accRgb = parseHexRgb(t.accentColor);
    if (!url || typeof Image === 'undefined') {
      transitionTint(accRgb || fb, [accRgb || fb, fb, [140, 128, 114], [232, 222, 204]]);
      return;
    }
    var img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () {
      if (disposed) return;
      try {
        var c = document.createElement('canvas');
        c.width = 24;
        c.height = 24;
        var ctx = c.getContext('2d');
        if (!ctx) throw new Error('2d');
        ctx.drawImage(img, 0, 0, 24, 24);
        var d = ctx.getImageData(0, 0, 24, 24).data;
        var buckets = [];
        for (var i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 180) continue;
          var r = d[i], g = d[i + 1], b = d[i + 2];
          var luma = 0.299 * r + 0.587 * g + 0.114 * b;
          if (luma < 22 || luma > 240) continue;
          var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          var sat = mx > 0 ? (mx - mn) / mx : 0;
          var sc = (sat * 1.9 + 0.2) * (1 - Math.abs(luma - 132) / 160);
          buckets.push({ rgb: [r, g, b], score: sc });
        }
        if (!buckets.length) throw new Error('empty');
        buckets.sort(function (x, y) { return y.score - x.score; });
        var pal = [buckets[0].rgb];
        for (var j = 1; j < buckets.length && pal.length < 4; j++) {
          var cand = buckets[j].rgb;
          var ok = true;
          for (var p = 0; p < pal.length; p++) {
            var dr = cand[0] - pal[p][0], dg = cand[1] - pal[p][1], db = cand[2] - pal[p][2];
            if (dr * dr + dg * dg + db * db < 2800) { ok = false; break; }
          }
          if (ok) pal.push(cand);
        }
        while (pal.length < 4) pal.push(fb);
        transitionTint(pal[0], pal);
      } catch (_) {
        transitionTint(accRgb || fb, [accRgb || fb, fb, [140, 128, 114], [232, 222, 204]]);
      }
    };
    img.onerror = function () {
      if (disposed) return;
      transitionTint(accRgb || fb, [accRgb || fb, fb, [140, 128, 114], [232, 222, 204]]);
    };
    img.src = url;
  }

  function readTrack() {
    try {
      return (LastWave && LastWave.player && LastWave.player.getCurrentTrack && LastWave.player.getCurrentTrack()) || null;
    } catch (_) {
      return null;
    }
  }

  function readPlaying() {
    try {
      return !!(LastWave && LastWave.player && LastWave.player.isPlaying && LastWave.player.isPlaying());
    } catch (_) {
      return false;
    }
  }

  function readBuffering() {
    try {
      return !!(LastWave && LastWave.player && LastWave.player.isBuffering && LastWave.player.isBuffering());
    } catch (_) {
      return false;
    }
  }

  function readPos() {
    try {
      var v = Number(LastWave.player.getPosition ? LastWave.player.getPosition() : 0);
      return isFinite(v) && v > 0 ? v : 0;
    } catch (_) {
      return 0;
    }
  }

  function readDur() {
    try {
      var v = Number(LastWave.player.getDuration ? LastWave.player.getDuration() : 0);
      if (!isFinite(v) || v <= 0) {
        var t = readTrack();
        if (t && t.durationSec) v = Number(t.durationSec) || 0;
      }
      return isFinite(v) && v > 0 ? v : 0;
    } catch (_) {
      return 0;
    }
  }

  /* --------------------------------------------------------------------------
     Hand-inked icon pack (all icons use 24x24, currentColor, round wobbly lines)
     -------------------------------------------------------------------------- */
  function svgWrap(inner) {
    return (
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
      inner +
      '</svg>'
    );
  }

  var SPK =
    '<path d="M4.2 9.7h3.2l4.3-3.6c.4-.3.9 0 .9.5v11c0 .5-.5.8-.9.5l-4.3-3.6H4.2c-.4 0-.7-.3-.7-.7v-3.2c0-.4.3-.7.7-.7Z"/>';

  var ICONS = {
    play: svgWrap('<path d="M8.4 5.3c-.1-.8.7-1.3 1.4-.9l9.3 6c.7.4.7 1.2 0 1.6l-9.3 6c-.7.4-1.5-.1-1.4-.9V5.3Z"/>'),
    pause: svgWrap(
      '<path d="M8.2 5.5c0-.7.5-1.1 1.1-1.1s1.1.4 1.1 1.1v13c0 .7-.5 1.1-1.1 1.1s-1.1-.4-1.1-1.1v-13ZM13.6 5.5c0-.7.5-1.1 1.1-1.1s1.1.4 1.1 1.1v13c0 .7-.5 1.1-1.1 1.1s-1.1-.4-1.1-1.1v-13Z"/>'
    ),
    next: svgWrap(
      '<path d="M17.7 5.6v12.9"/><path d="M5.6 6.1c0-.8.8-1.2 1.4-.8l8.6 5.2c.6.4.6 1.2 0 1.6l-8.6 5.2c-.6.4-1.4 0-1.4-.8V6.1Z"/>'
    ),
    prev: svgWrap(
      '<path d="M6.3 5.6v12.9"/><path d="M18.4 6.1c.8-.4 1.5 0 1.5.8v10.2c0 .8-.7 1.2-1.5.8l-8.6-5.1c-.6-.4-.6-1.2 0-1.6l8.6-5.1Z"/>'
    ),
    shuffle: svgWrap(
      '<path d="M3.6 7.3c2.7-.3 4.9.6 6.6 2.5l3.6 4.4c1.7 1.9 3.9 2.8 6.6 2.5"/><path d="M3.6 16.7c2.7.3 4.9-.5 6.6-2.5"/><path d="M13.8 9.8c1.7-1.9 3.9-2.8 6.6-2.5"/><path d="m17.6 4.5 3 2.8-3 2.7"/><path d="m17.6 14.2 3 2.5-3 2.7"/>'
    ),
    repeat: svgWrap(
      '<path d="M5.1 11.4V9.5c0-1.7 1.3-3 2.9-3h10.2"/><path d="m15.8 4.2 2.6 2.3-2.6 2.4"/><path d="M18.9 12.6v1.9c0 1.7-1.3 3-2.9 3H5.8"/><path d="m8.2 19.9-2.7-2.4 2.7-2.4"/>'
    ),
    repeatOne: svgWrap(
      '<path d="M5.1 11.4V9.5c0-1.7 1.3-3 2.9-3h10.2"/><path d="m15.8 4.2 2.6 2.3-2.6 2.4"/><path d="M18.9 12.6v1.9c0 1.7-1.3 3-2.9 3H5.8"/><path d="m8.2 19.9-2.7-2.4 2.7-2.4"/><path d="m10.6 11.8 1.6-1.1v4"/>'
    ),
    heart: svgWrap(
      '<path d="M12 19.7c-.3 0-.6-.1-.8-.3C7.7 16.3 4 13.4 4 9.5 4 7.1 5.9 5.2 8.3 5.2c1.4 0 2.8.7 3.7 1.9.9-1.2 2.3-1.9 3.7-1.9 2.4 0 4.3 1.9 4.3 4.3 0 3.9-3.7 6.8-7.2 9.9-.2.2-.5.3-.8.3Z"/>'
    ),
    volumeLow: svgWrap(SPK + '<path d="M15.2 9.8c1.4 1.2 1.4 3.2 0 4.4"/>'),
    volume: svgWrap(SPK + '<path d="M15.2 9.4c1.8 1.4 1.8 3.8 0 5.2"/><path d="M17.8 7.2c2.9 2.5 2.9 7.1 0 9.6"/>'),
    volumeHigh: svgWrap(
      SPK +
        '<path d="M14.8 9.6c1.6 1.3 1.6 3.5 0 4.8"/><path d="M17.2 7.4c2.8 2.4 2.8 6.8 0 9.2"/><path d="M19.4 5.5c3.9 3.7 3.9 9.3 0 13"/>'
    ),
    volumeMute: svgWrap(SPK + '<path d="m15.4 9.6 4.8 4.9M20.2 9.6l-4.8 4.9"/>'),
    home: svgWrap(
      '<path d="M4 11.4 12 4.4l8 7"/><path d="M6.2 9.8v9.2c0 .5.4.9.9.9h9.8c.5 0 .9-.4.9-.9V9.8"/><path d="M10 20v-5.1h4V20"/>'
    ),
    search: svgWrap('<circle cx="10.8" cy="10.6" r="6.1"/><path d="m15.5 15.4 4.6 4.7"/>'),
    library: svgWrap(
      '<path d="M4.8 19.4V6.6c0-.5.3-.8.8-.8h1.8c.5 0 .8.3.8.8v12.8"/><path d="M9.4 19.4V4.9c0-.5.4-.8.8-.8h1.8c.5 0 .8.3.8.8v14.5"/><path d="m15 5.7 3.1-.8c.5-.1.9.1 1 .6l2.3 12.5c.1.5-.1.9-.6 1l-2 .5c-.5.1-.9-.2-1-.7L15 5.7Z"/>'
    ),
    stats: svgWrap(
      '<path d="M4.5 19.7h15"/><path d="M7.3 16.9v-4.7"/><path d="M12 16.9V7.1"/><path d="M16.7 16.9V9.9"/>'
    ),
    settings: svgWrap(
      '<circle cx="12" cy="12" r="3.3"/><path d="M12 3.6v2.6M12 17.8v2.6M3.6 12h2.6M17.8 12h2.6M6.1 6.1l1.8 1.8M16.1 16.1l1.8 1.8M17.9 6.1l-1.8 1.8M7.9 16.1l-1.8 1.8"/>'
    ),
    miniPlayer: svgWrap(
      '<rect x="3.6" y="5.2" width="16.8" height="13.6" rx="2.4"/><rect x="11.2" y="11.2" width="7.2" height="5.4" rx="1.3"/>'
    ),
    miniContract: svgWrap(
      '<rect x="3.6" y="5.2" width="16.8" height="13.6" rx="2.4"/><path d="M7.4 12.4h3.4v3.2"/>'
    ),
    expand: svgWrap('<path d="M14 4.6h5.4V10M10 19.4H4.6V14M19.4 4.6l-6 6M4.6 19.4l6-6"/>'),
    minimize: svgWrap('<path d="M5.4 12.2h13.2"/>'),
    check: svgWrap('<path d="m5 12.6 4.4 4.3 9.6-10"/>'),
    clock: svgWrap('<circle cx="12" cy="12" r="8.1"/><path d="M12 7.4v5l3.2 1.9"/>'),
    music: svgWrap(
      '<path d="M9.2 17.4V6.1c0-.4.3-.8.7-.9l7.4-1.8c.5-.1 1 .3 1 .8v10.4"/><circle cx="6.8" cy="17.8" r="2.4"/><circle cx="15.9" cy="15.4" r="2.4"/>'
    ),
    lyrics: svgWrap(
      '<rect x="4" y="4.8" width="16" height="14.4" rx="2.6"/><path d="M7.6 9.2h8.8M7.6 13h5.6"/><circle cx="15.8" cy="15" r="1.4" fill="currentColor"/><path d="M17.2 15v-4.2l-2 .6"/>'
    ),
    album: svgWrap(
      '<circle cx="12" cy="12" r="8.4"/><circle cx="12" cy="12" r="2.4"/><path d="M12 7.4a4.6 4.6 0 0 1 4.6 4.6"/>'
    ),
    playlists: svgWrap(
      '<path d="M4.4 6.4h10M4.4 11h10M4.4 15.6h6"/><path d="M15.8 9.4c.3 2 .9 2.9 2.8 3.2-1.9.3-2.5 1.2-2.8 3.2-.3-2-.9-2.9-2.8-3.2 1.9-.3 2.5-1.2 2.8-3.2Z"/>'
    ),
    radio: svgWrap(
      '<circle cx="12" cy="13.2" r="6.4"/><circle cx="12" cy="13.2" r="1.5" fill="currentColor"/><path d="m7.4 5.6 11 3.2"/><path d="M12 6.8V4.4"/>'
    ),
    queue: svgWrap(
      '<path d="M4.2 6.4h10.6M4.2 11h10.6M4.2 15.6h6"/><path d="M16.6 15.8v-6.2l3.6-.9v6.2"/><circle cx="15.2" cy="16.8" r="1.6"/><circle cx="18.8" cy="15.9" r="1.6"/>'
    ),
    eq: svgWrap(
      '<path d="M6.2 19.6V11M12 19.6V5M17.8 19.6v-6.2"/><circle cx="6.2" cy="8.2" r="2"/><circle cx="12" cy="8.8" r="2"/><circle cx="17.8" cy="10.6" r="2"/>'
    ),
    visualizer: svgWrap(
      '<path d="M4.4 12h.2M7.8 8.8v6.4M11.2 5.4v13.2M14.6 8.2v7.6M18 10.2v3.6M20.4 12h.2"/>'
    ),
    sparkles: svgWrap(
      '<path d="M11 4.2c.4 3.2 1.8 4.7 5 5.2-3.2.5-4.6 2-5 5.2-.4-3.2-1.8-4.7-5-5.2 3.2-.5 4.6-2 5-5.2Z"/><path d="M18 14.4c.2 1.5.9 2.2 2.4 2.4-1.5.2-2.2.9-2.4 2.4-.2-1.5-.9-2.2-2.4-2.4 1.5-.2 2.2-.9 2.4-2.4Z"/>'
    ),
    arrowRight: svgWrap('<path d="M4.6 12.2h14M13.6 7l5 5.2-5 5"/>'),
    arrowLeft: svgWrap('<path d="M19.4 12.2h-14M10.4 7l-5 5.2 5 5"/>'),
    plus: svgWrap('<path d="M12 5.4v13.2M5.4 12h13.2"/>')
  };

  /* Private glyphs used by our own UI only (not part of the app icon-name list) */
  var ICON_CLOSE = svgWrap('<path d="m6.2 6.2 11.6 11.6M17.8 6.2 6.2 17.8"/>');

  var TOON_TV = svgWrap(
    '<rect x="3.8" y="6.8" width="16.4" height="11.6" rx="2.4"/><path d="m8.4 3.6 3.6 3.2M15.6 3.6 12 6.8"/><path d="M8.6 12.4h.2M15.4 12.4h.2"/>'
  );

  function antennaSvg() {
    return (
      '<svg class="toon-tv-antenna" viewBox="0 0 120 38" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true" focusable="false">' +
      '<path d="M58 36 26 9"/><path d="M61 36 93 7"/><circle cx="25" cy="7" r="4.2" fill="currentColor"/><circle cx="94" cy="5" r="4.2" fill="currentColor"/><path d="M50 36h20"/>' +
      '</svg>'
    );
  }

  function squiggleSvg() {
    return (
      '<svg class="toon-squiggle" viewBox="0 0 280 12" preserveAspectRatio="none" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" aria-hidden="true" focusable="false">' +
      '<path d="M4 8c13-6 22 4 35-1s26-5 39 0 26 5 39 0 26-6 39-1 26 5 39 0 26-6 39-1 14 4 30 2"/>' +
      '</svg>'
    );
  }

  function reelSvg() {
    return (
      '<svg class="toon-reel" viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" focusable="false">' +
      '<circle cx="32" cy="32" r="29" stroke-dasharray="4 7"/><circle cx="32" cy="32" r="25.5" stroke-dasharray="1.2 22" stroke-width="4.2"/>' +
      '</svg>'
    );
  }

  function tickerMarkup() {
    var words = [
      'NOW BROADCASTING',
      'CHANNEL 94',
      'SATURDAY MORNING CARTOONS',
      'ALL INK · ALL DAY',
      'TOON-O-VISION',
      'VOLUME UP · CEREAL OUT',
      'NEXT: THE BIG SCREEN'
    ];
    var one = '';
    for (var i = 0; i < words.length; i++) {
      one += '<span class="toon-tick">' + words[i] + '</span><span class="toon-tick-star" aria-hidden="true">✦</span>';
    }
    return (
      '<div class="toon-ticker" aria-hidden="true"><div class="toon-ticker-track">' +
      '<div class="toon-ticker-group">' + one + '</div>' +
      '<div class="toon-ticker-group">' + one + '</div>' +
      '</div></div>'
    );
  }

  /* --------------------------------------------------------------------------
     Baked doodle wallpaper: a seamless hand-inked cartoon pattern drawn on a
     2D canvas for the active paper stock. It becomes the --toon-wall CSS
     variable on <html>, so every surface shows the same unique wallpaper.
     -------------------------------------------------------------------------- */
  var WALL_TILE = 512;
  var WALL_PIXELS = 768;
  var WALL_INK = {
    'ink-paper': [23, 19, 15],
    'night-reel': [241, 235, 219],
    'newsprint': [22, 21, 20]
  };
  var WALL_ALPHA = { 'ink-paper': 0.14, 'night-reel': 0.125, 'newsprint': 0.14 };
  var wallDone = '';

  function variantId() {
    var v = '';
    try {
      if (LastWave && LastWave.theme && LastWave.theme.getVariant) v = LastWave.theme.getVariant();
    } catch (_) {}
    v = v || root.getAttribute('data-lw-theme-variant') || 'ink-paper';
    if (!WALL_INK[v]) v = 'ink-paper';
    return v;
  }

  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function ink(inkRgb, a) {
    return 'rgba(' + inkRgb[0] + ',' + inkRgb[1] + ',' + inkRgb[2] + ',' + a.toFixed(3) + ')';
  }

  /* Draw one doodle at every wrapped position so the tile repeats seamlessly. */
  function wrapDraw(ctx, S, cx, cy, pad, draw) {
    for (var gx = -1; gx <= 1; gx++) {
      for (var gy = -1; gy <= 1; gy++) {
        var x = cx + gx * S;
        var y = cy + gy * S;
        if (x + pad < 0 || x - pad > S || y + pad < 0 || y - pad > S) continue;
        ctx.save();
        ctx.translate(x, y);
        draw();
        ctx.restore();
      }
    }
  }

  function stroke(ctx, color) {
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  function doodleStar(ctx, r) {
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + (i * Math.PI) / 5;
      var rr = i % 2 ? r * 0.46 : r;
      var x = Math.cos(a) * rr;
      var y = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }

  function doodleSparkle(ctx, r) {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r * 0.16, -r * 0.16, r, 0);
    ctx.quadraticCurveTo(r * 0.16, r * 0.16, 0, r);
    ctx.quadraticCurveTo(-r * 0.16, r * 0.16, -r, 0);
    ctx.quadraticCurveTo(-r * 0.16, -r * 0.16, 0, -r);
    ctx.stroke();
  }

  function doodleBolt(ctx, s) {
    ctx.beginPath();
    ctx.moveTo(s * 0.16, -s * 0.5);
    ctx.lineTo(-s * 0.3, s * 0.08);
    ctx.lineTo(-s * 0.02, s * 0.08);
    ctx.lineTo(-s * 0.18, s * 0.5);
    ctx.lineTo(s * 0.32, -s * 0.1);
    ctx.lineTo(s * 0.04, -s * 0.1);
    ctx.closePath();
    ctx.stroke();
  }

  function doodleTv(ctx, s) {
    var w = s * 1.05;
    var h = s * 0.72;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 4, w, h, s * 0.14);
    else ctx.rect(-w / 2, -h / 4, w, h);
    ctx.stroke();
    /* screen */
    ctx.beginPath();
    ctx.rect(-w * 0.37, -h * 0.15, w * 0.62, h * 0.68);
    ctx.stroke();
    /* knobs */
    ctx.beginPath();
    ctx.arc(w * 0.38, 0, s * 0.055, 0, Math.PI * 2);
    ctx.moveTo(w * 0.38 + s * 0.055, h * 0.24);
    ctx.arc(w * 0.38, h * 0.24, s * 0.055, 0, Math.PI * 2);
    ctx.stroke();
    /* antenna */
    ctx.beginPath();
    ctx.moveTo(-w * 0.16, -h * 0.25);
    ctx.lineTo(-w * 0.32, -h * 0.62);
    ctx.moveTo(w * 0.14, -h * 0.25);
    ctx.lineTo(w * 0.32, -h * 0.62);
    ctx.stroke();
    /* stand */
    ctx.beginPath();
    ctx.moveTo(-w * 0.22, h * 0.75);
    ctx.lineTo(-w * 0.3, h * 0.95);
    ctx.moveTo(w * 0.22, h * 0.75);
    ctx.lineTo(w * 0.3, h * 0.95);
    ctx.stroke();
  }

  function doodleReel(ctx, r) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
    ctx.stroke();
    for (var i = 0; i < 5; i++) {
      var a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62, r * 0.17, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function doodleNote(ctx, s) {
    /* beamed pair of eighth notes */
    ctx.beginPath();
    ctx.moveTo(-s * 0.34, -s * 0.1);
    ctx.lineTo(-s * 0.34, -s * 0.58);
    ctx.lineTo(s * 0.3, -s * 0.7);
    ctx.lineTo(s * 0.3, -s * 0.22);
    ctx.moveTo(-s * 0.34, -s * 0.45);
    ctx.lineTo(s * 0.3, -s * 0.57);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-s * 0.44, -s * 0.04, s * 0.2, s * 0.14, -0.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(s * 0.2, -s * 0.16, s * 0.2, s * 0.14, -0.35, 0, Math.PI * 2);
    ctx.stroke();
  }

  function doodleBubble(ctx, s) {
    var w = s * 1.15;
    var h = s * 0.74;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, s * 0.22);
    else ctx.rect(-w / 2, -h / 2, w, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-w * 0.22, h / 2);
    ctx.lineTo(-w * 0.34, h * 0.88);
    ctx.lineTo(-w * 0.04, h / 2);
    ctx.stroke();
  }

  function doodlePow(ctx, r) {
    ctx.beginPath();
    for (var i = 0; i < 14; i++) {
      var a = (i * Math.PI * 2) / 14;
      var rr = i % 2 ? r * 0.56 : r;
      var x = Math.cos(a) * rr;
      var y = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }

  function doodleSwirl(ctx, r) {
    ctx.beginPath();
    for (var i = 0; i <= 40; i++) {
      var t = i / 40;
      var a = t * Math.PI * 4;
      var rr = r * (0.1 + t * 0.9);
      var x = Math.cos(a) * rr;
      var y = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  function doodleEye(ctx, s) {
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, 0);
    ctx.quadraticCurveTo(0, -s * 0.62, s * 0.5, 0);
    ctx.quadraticCurveTo(0, s * 0.62, -s * 0.5, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.18, 0, Math.PI * 2);
    ctx.stroke();
  }

  function doodleZig(ctx, s) {
    ctx.beginPath();
    ctx.moveTo(-s * 0.5, s * 0.06);
    ctx.lineTo(-s * 0.28, -s * 0.16);
    ctx.lineTo(-s * 0.06, s * 0.08);
    ctx.lineTo(s * 0.16, -s * 0.14);
    ctx.lineTo(s * 0.38, s * 0.06);
    ctx.stroke();
  }

  function doodleCloud(ctx, s) {
    ctx.beginPath();
    ctx.arc(-s * 0.28, s * 0.04, s * 0.2, Math.PI * 0.5, Math.PI * 1.5);
    ctx.arc(-s * 0.04, -s * 0.1, s * 0.22, Math.PI * 1.05, Math.PI * 1.95);
    ctx.arc(s * 0.24, s * 0.02, s * 0.2, Math.PI * 1.45, Math.PI * 0.45);
    ctx.closePath();
    ctx.stroke();
  }

  var WALL_DOODLES = [
    function (ctx, s) { doodleStar(ctx, s * 0.42); },
    function (ctx, s) { doodleSparkle(ctx, s * 0.42); },
    function (ctx, s) { doodleBolt(ctx, s); },
    function (ctx, s) { doodleTv(ctx, s); },
    function (ctx, s) { doodleReel(ctx, s * 0.44); },
    function (ctx, s) { doodleNote(ctx, s); },
    function (ctx, s) { doodleBubble(ctx, s); },
    function (ctx, s) { doodlePow(ctx, s * 0.5); },
    function (ctx, s) { doodleSwirl(ctx, s * 0.38); },
    function (ctx, s) { doodleEye(ctx, s); },
    function (ctx, s) { doodleZig(ctx, s); },
    function (ctx, s) { doodleCloud(ctx, s); }
  ];

  function drawWallTile(variant) {
    var canvas = document.createElement('canvas');
    canvas.width = WALL_PIXELS;
    canvas.height = WALL_PIXELS;
    var ctx = canvas.getContext('2d');
    if (!ctx) return '';
    var S = WALL_TILE;
    var k = WALL_PIXELS / S;
    ctx.scale(k, k);
    var rgb = WALL_INK[variant] || WALL_INK['ink-paper'];
    var base = WALL_ALPHA[variant] || 0.1;
    var rnd = mulberry(variant === 'night-reel' ? 9407 : variant === 'newsprint' ? 3131 : 6401);
    var cells = 4;
    var cell = S / cells;

    /* paper fibres and ink flecks */
    for (var f = 0; f < 150; f++) {
      var fx = rnd() * S;
      var fy = rnd() * S;
      var fl = 2 + rnd() * 7;
      var fa = base * (0.25 + rnd() * 0.45);
      ctx.beginPath();
      ctx.arc(fx, fy, fl * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = ink(rgb, fa);
      ctx.fill();
    }

    /* one main doodle per cell, jittered off the grid */
    for (var gy = 0; gy < cells; gy++) {
      for (var gx = 0; gx < cells; gx++) {
        (function () {
          var cx = (gx + 0.5) * cell + (rnd() - 0.5) * cell * 0.5;
          var cy = (gy + 0.5) * cell + (rnd() - 0.5) * cell * 0.5;
          var pick = Math.floor(rnd() * WALL_DOODLES.length);
          var size = 62 + rnd() * 34;
          var rot = (rnd() - 0.5) * 0.9;
          var a = base * (0.7 + rnd() * 0.3);
          var lw = 2.1 + rnd() * 0.9;
          var color = ink(rgb, a);
          wrapDraw(ctx, S, cx, cy, size, function () {
            ctx.rotate(rot);
            ctx.lineWidth = lw;
            ctx.strokeStyle = color;
            ctx.fillStyle = color;
            WALL_DOODLES[pick](ctx, size);
          });
        })();
      }
    }

    /* small stars, sparks and ink dots in the gaps */
    for (var n = 0; n < 24; n++) {
      (function () {
        var nx = rnd() * S;
        var ny = rnd() * S;
        var nr = 4 + rnd() * 7;
        var na = base * (0.45 + rnd() * 0.35);
        var kind = Math.floor(rnd() * 3);
        var nrot = rnd() * Math.PI;
        var ncolor = ink(rgb, na);
        wrapDraw(ctx, S, nx, ny, nr + 3, function () {
          ctx.lineWidth = 1.8;
          ctx.strokeStyle = ncolor;
          ctx.fillStyle = ncolor;
          if (kind === 0) {
            ctx.rotate(nrot);
            doodleSparkle(ctx, nr);
          } else if (kind === 1) {
            ctx.rotate(nrot);
            doodleStar(ctx, nr);
          } else {
            ctx.beginPath();
            ctx.arc(0, 0, Math.max(1.4, nr * 0.22), 0, Math.PI * 2);
            ctx.fill();
          }
        });
      })();
    }

    var url = '';
    try {
      url = canvas.toDataURL('image/webp', 0.82);
    } catch (_) {
      url = '';
    }
    if (!url || url.indexOf('data:image') !== 0) {
      try {
        url = canvas.toDataURL('image/png');
      } catch (_) {
        url = '';
      }
    }
    return url;
  }

  function clearWallpaper() {
    root.style.removeProperty('--toon-wall');
    root.style.removeProperty('--toon-wall-size');
    root.removeAttribute('data-toon-wall-live');
    wallDone = '';
  }

  function ensureWallpaper(force) {
    if (disposed) return;
    if (!prefs.wall || perfMode()) {
      if (wallDone) clearWallpaper();
      return;
    }
    var v = variantId();
    if (!force && wallDone === v) return;
    try {
      var url = drawWallTile(v);
      if (!url) {
        clearWallpaper();
        return;
      }
      root.style.setProperty('--toon-wall', 'url("' + url + '")');
      root.style.setProperty('--toon-wall-size', WALL_TILE + 'px');
      root.setAttribute('data-toon-wall-live', 'on');
      wallDone = v;
    } catch (_) {
      clearWallpaper();
    }
  }

  /* --------------------------------------------------------------------------
     Shared markup builders
     -------------------------------------------------------------------------- */
  function scrubMarkup(label) {
    var lbl = String(label || 'Seek track position').replace(/"/g, '&quot;');
    return (
      '<div class="toon-scrub-row">' +
      '<span class="toon-time toon-time--cur" data-toon="cur">0:00</span>' +
      '<div class="toon-scrub" data-toon="scrub" role="slider" tabindex="0" aria-label="' + lbl + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
      '<span class="toon-scrub-fill" data-toon="fill"></span>' +
      '<span class="toon-scrub-head" data-toon="head"></span>' +
      '</div>' +
      '<span class="toon-time toon-time--dur" data-toon="dur">0:00</span>' +
      '</div>'
    );
  }

  function playBigMarkup() {
    return (
      '<button type="button" class="toon-play-big" data-toon="play" aria-label="Play" title="Play">' +
      '<span class="toon-play-ico">' + ICONS.play + '</span>' +
      '<span class="toon-play-label">PLAY</span>' +
      '</button>'
    );
  }

  function navBtn(path, label, icon) {
    return (
      '<button type="button" class="toon-nav-btn" data-toon-nav="' + path + '" aria-label="' + label + '" title="' + label + '">' +
      icon +
      '</button>'
    );
  }

  function switchRow(key, label, desc) {
    return (
      '<div class="toon-switch-row">' +
      '<span class="toon-switch-text"><span class="toon-switch-label">' + label + '</span><span class="toon-switch-desc">' + desc + '</span></span>' +
      '<button type="button" class="toon-switch" role="switch" aria-checked="false" aria-label="' + label + '" data-toon="toggle" data-pref="' + key + '"></button>' +
      '</div>'
    );
  }

  function tvMarkup() {
    return (
      '<div class="toon-tv" data-toon="tv">' +
      antennaSvg() +
      '<span class="toon-tv-badge" aria-hidden="true">100%<small>CARTOON</small></span>' +
      '<button type="button" class="toon-tv-screen" data-toon="tv-play" aria-label="Play or pause" title="Play or pause">' +
      '<img class="toon-tv-art toon-art" alt="" draggable="false">' +
      '<span class="toon-tv-scan"></span>' +
      '<span class="toon-tv-off"><span class="toon-test-card" aria-hidden="true"></span><span class="toon-tv-off-ico">' + ICONS.play + '</span><span class="toon-tv-off-label">PLEASE STAND BY</span><small class="toon-tv-off-sub">TAP THE SCREEN TO TUNE IN</small></span>' +
      '<span class="toon-leader" aria-hidden="true"><span class="toon-leader-ring"></span><span class="toon-leader-num">3</span></span>' +
      '<span class="toon-tv-osd">CH 03</span>' +
      '<span class="toon-tv-onair"><span class="toon-onair-dot"></span>ON AIR</span>' +
      '<span class="toon-tv-hint">' + ICONS.play + ' PLAY / PAUSE</span>' +
      '</button>' +
      '<button type="button" class="toon-tv-ear toon-tv-ear--prev" data-toon="prev" aria-label="Previous channel" title="Previous track">' + ICONS.arrowLeft + '</button>' +
      '<button type="button" class="toon-tv-ear toon-tv-ear--next" data-toon="next" aria-label="Next channel" title="Next track">' + ICONS.arrowRight + '</button>' +
      '<div class="toon-tv-panel">' +
      '<span class="toon-tv-brand"><span class="toon-tv-brand-dot"></span>TOON-O-VISION</span>' +
      '<span class="toon-tv-hardware"><span class="toon-tv-grille"><span></span><span></span><span></span></span><span class="toon-knob"></span><span class="toon-knob"></span></span>' +
      '</div>' +
      '</div>'
    );
  }

  function tonearmSvg() {
    return (
      '<svg class="toon-wax-arm" viewBox="0 0 64 170" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="44" cy="20" r="11" fill="var(--toon-card-hi)" stroke="var(--toon-ink)"/>' +
      '<circle cx="44" cy="20" r="4" fill="var(--toon-ink)"/>' +
      '<path d="M44 31 L39 108 L21 138" stroke="var(--toon-ink)" stroke-width="4.5"/>' +
      '<rect x="11" y="133" width="16" height="22" rx="4" transform="rotate(28 19 144)" fill="var(--toon-ink)" stroke="var(--toon-card-hi)" stroke-width="2"/>' +
      '<rect x="38" y="3" width="12" height="10" rx="2" fill="var(--toon-ink)"/>' +
      '</svg>'
    );
  }

  function stagePropWrapMarkup() {
    return (
      '<div class="toon-tv-wrap" data-toon="prop-wrap" data-prop="tv">' +
      '<span class="toon-tv-burst-pulse" aria-hidden="true"><span class="toon-tv-burst"></span></span>' +
      '<span class="toon-sfx-pop" data-toon="sfx-pop" aria-hidden="true">ZAP!</span>' +
      tvMarkup() +
      '<div class="toon-flip-stage" data-toon="flip-stage">' +
      '<div class="toon-flip-scene" data-toon="flip-scene" role="group" aria-label="Interactive 360 comic sleeve. Drag to rotate or click Flip to read Side B liner notes.">' +
      '<div class="toon-flip-obj" data-toon="flip-obj">' +
      '<span class="toon-flip-slab" style="transform:translateZ(-4px)"></span>' +
      '<span class="toon-flip-slab" style="transform:translateZ(-2px)"></span>' +
      '<span class="toon-flip-slab" style="transform:translateZ(0px)"></span>' +
      '<span class="toon-flip-slab" style="transform:translateZ(2px)"></span>' +
      '<span class="toon-flip-slab" style="transform:translateZ(4px)"></span>' +
      '<div class="toon-flip-face toon-flip-front">' +
      '<div class="toon-flip-artbox">' +
      '<img class="toon-flip-art toon-art" data-toon="flip-art" alt="" draggable="false">' +
      '<span class="toon-flip-cat" data-toon="flip-cat">TOON-0000</span>' +
      '<span class="toon-flip-stamp">NOW PLAYING</span>' +
      '</div>' +
      '</div>' +
      '<div class="toon-flip-face toon-flip-back">' +
      '<div class="toon-sleeve-head"><span>SIDE B · LINER NOTES</span><span data-toon="flip-cat-b">TOON-0000</span></div>' +
      '<h3 class="toon-sleeve-title" data-toon="flip-title">Nothing on air</h3>' +
      '<div class="toon-sleeve-artist" data-toon="flip-artist">Pick a track to print liner credits</div>' +
      '<div class="toon-sleeve-swatches" data-toon="flip-swatches"></div>' +
      '<div class="toon-sleeve-list" data-toon="flip-list"></div>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="toon-flip-ctl">' +
      '<button type="button" class="toon-chip" data-toon="flip-turn">FLIP SIDE A / B</button>' +
      '<button type="button" class="toon-chip" data-toon="flip-reset">0° FRONT</button>' +
      '</div>' +
      '</div>' +
      '<div class="toon-wax-stage" data-toon="wax-stage">' +
      '<div class="toon-wax-plinth">' +
      '<div class="toon-wax-disc" data-toon="tv-play" title="Tap vinyl to play or pause">' +
      '<span class="toon-wax-shine"></span>' +
      '<div class="toon-wax-label"><img class="toon-art" data-toon="wax-art" alt="" draggable="false"><span class="toon-wax-spindle"></span></div>' +
      '</div>' +
      tonearmSvg() +
      '<span class="toon-wax-badge">45 RPM</span>' +
      '</div>' +
      '</div>' +
      '</div>'
    );
  }

  function propSwitchMarkup() {
    return (
      '<div class="toon-prop-switch" role="group" aria-label="Stage view mode">' +
      '<button type="button" class="toon-prop-btn is-active" data-toon="prop-mode" data-prop="tv" aria-pressed="true">TV SET</button>' +
      '<button type="button" class="toon-prop-btn" data-toon="prop-mode" data-prop="flip" aria-pressed="false">FLIP CEL</button>' +
      '<button type="button" class="toon-prop-btn" data-toon="prop-mode" data-prop="vinyl" aria-pressed="false">45 RPM</button>' +
      '</div>'
    );
  }

  function chipRowMarkup() {
    return (
      '<div class="toon-hero-chips">' +
      '<span class="toon-chip" data-toon="chip-codec"></span>' +
      '<span class="toon-chip" data-toon="chip-quality"></span>' +
      '<span class="toon-chip" data-toon="chip-length"></span>' +
      '</div>'
    );
  }

  function eqPanelMarkup(title, ariaLabel, studio) {
    return (
      '<section class="toon-panel toon-eq-card' + (studio ? ' toon-studio-eq' : ' toon-anim') + '" aria-label="' + ariaLabel + '">' +
      '<div class="toon-panel-head">' +
      '<h2 class="toon-panel-title">' + ICONS.eq + ' ' + title + '</h2>' +
      '<div class="toon-panel-tools">' +
      '<div class="toon-seg" role="group" aria-label="Equalizer style">' +
      '<button type="button" class="toon-seg-btn is-active" data-toon="eq-mode" data-mode="bars" aria-pressed="true" title="Ink bars">BARS</button>' +
      '<button type="button" class="toon-seg-btn" data-toon="eq-mode" data-mode="wave" aria-pressed="false" title="Ink wave">WAVE</button>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="toon-meters">' +
      '<span class="toon-meter">BASS <b data-toon="m-bass">0%</b></span>' +
      '<span class="toon-meter">MID <b data-toon="m-mid">0%</b></span>' +
      '<span class="toon-meter">TREBLE <b data-toon="m-high">0%</b></span>' +
      '<span class="toon-meter">LOUD <b data-toon="m-rms">0%</b></span>' +
      '</div>' +
      '<div class="toon-eq-wrap"><canvas class="toon-eq-canvas' + (studio ? ' toon-studio-meter-canvas' : '') + '" data-toon="eq-canvas" aria-label="' + ariaLabel + '"></canvas></div>' +
      '<div class="toon-eq-idle-note" data-toon="eq-note">Press play to wake the ink.</div>' +
      '</section>'
    );
  }

  /* --------------------------------------------------------------------------
     Film-strip scrubber: pointer drag + keyboard seek (shared by every player)
     -------------------------------------------------------------------------- */
  function makeScrub(rootEl) {
    var scrub = rootEl.querySelector('[data-toon="scrub"]');
    var fill = rootEl.querySelector('[data-toon="fill"]');
    var head = rootEl.querySelector('[data-toon="head"]');
    var curEl = rootEl.querySelector('[data-toon="cur"]');
    var durEl = rootEl.querySelector('[data-toon="dur"]');
    var st = { pos: 0, dur: 0, drag: null };

    if (!scrub || !fill || !head) {
      return { set: function () {}, isDragging: function () { return false; } };
    }

    function clamp(v, lo, hi) {
      return v < lo ? lo : v > hi ? hi : v;
    }

    function ratioFromEvent(e) {
      var r = scrub.getBoundingClientRect();
      if (!r.width) return 0;
      return clamp01((e.clientX - r.left) / r.width);
    }

    function paint(ratio) {
      ratio = clamp01(ratio);
      var pct = (ratio * 100).toFixed(2);
      fill.style.width = pct + '%';
      head.style.left = pct + '%';
      scrub.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
      scrub.setAttribute('aria-valuetext', fmtTime(ratio * st.dur) + ' of ' + fmtTime(st.dur));
    }

    function paintLabels(cur, dur) {
      if (curEl) setText(curEl, fmtTime(cur));
      if (durEl) {
        if (st.dur > 0 && prefs.remaining) {
          setText(durEl, '-' + fmtTime(Math.max(0, dur - cur)));
        } else {
          setText(durEl, st.dur > 0 ? fmtTime(dur) : '0:00');
        }
      }
    }

    if (durEl) {
      durEl.classList.add('is-clickable');
      durEl.title = 'Click to toggle remaining time';
      durEl.addEventListener('click', function () {
        prefs.remaining = !prefs.remaining;
        savePrefs();
        refreshProgress();
      });
    }

    function set(pos, dur) {
      st.pos = Math.max(0, Number(pos) || 0);
      st.dur = Math.max(0, Number(dur) || 0);
      if (st.drag) {
        paint(st.drag.ratio);
        paintLabels(st.drag.ratio * st.dur, st.dur);
        return;
      }
      paint(st.dur > 0 ? st.pos / st.dur : 0);
      paintLabels(st.pos, st.dur);
    }

    function seekTo(ratio) {
      ratio = clamp01(ratio);
      var t = ratio * st.dur;
      st.pos = t;
      try {
        if (st.dur > 0 && LastWave && LastWave.player && LastWave.player.seek) LastWave.player.seek(t);
      } catch (_) {}
      paint(st.dur > 0 ? ratio : 0);
      paintLabels(t, st.dur);
    }

    scrub.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button !== 0) return;
      if (!st.dur) return;
      e.preventDefault();
      st.drag = { id: e.pointerId, ratio: ratioFromEvent(e) };
      try {
        scrub.setPointerCapture(e.pointerId);
      } catch (_) {}
      scrub.classList.add('is-dragging');
      paint(st.drag.ratio);
      paintLabels(st.drag.ratio * st.dur, st.dur);
    });

    scrub.addEventListener('pointermove', function (e) {
      if (!st.drag || e.pointerId !== st.drag.id) return;
      st.drag.ratio = ratioFromEvent(e);
      paint(st.drag.ratio);
      paintLabels(st.drag.ratio * st.dur, st.dur);
    });

    function endDrag(e, commit) {
      if (!st.drag) return;
      if (e && e.pointerId !== undefined && e.pointerId !== st.drag.id) return;
      var ratio = st.drag.ratio;
      st.drag = null;
      scrub.classList.remove('is-dragging');
      if (commit) seekTo(ratio);
      else paint(st.dur > 0 ? st.pos / st.dur : 0);
    }

    scrub.addEventListener('pointerup', function (e) {
      endDrag(e, true);
    });
    scrub.addEventListener('pointercancel', function (e) {
      endDrag(e, false);
    });

    scrub.addEventListener('keydown', function (e) {
      if (!st.dur) return;
      var cur = st.drag ? st.drag.ratio * st.dur : st.pos;
      var next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = cur + 5;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = cur - 5;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = st.dur - 1;
      if (next === null) return;
      e.preventDefault();
      next = clamp(next, 0, st.dur);
      seekTo(st.dur > 0 ? next / st.dur : 0);
    });

    return {
      set: set,
      isDragging: function () {
        return !!st.drag;
      }
    };
  }

  /* --------------------------------------------------------------------------
     State + components
     -------------------------------------------------------------------------- */
  var currentTrack = null;
  var playing = false;
  var buffering = false;
  var loadHoldUntil = 0;
  var lastPos = 0;
  var lastDur = 0;
  var posAt = 0;
  var queueCache = [];

  /* Show the loading cartoon at once when a play command is given. The hold lasts until the
     app reports that it is playing or buffering, so no gap appears before loading starts. */
  function armLoading(ms) {
    if (disposed) return;
    var until = Date.now() + (ms || 2400);
    if (until > loadHoldUntil) loadHoldUntil = until;
    refreshState();
    later(function () {
      if (!disposed) refreshState();
    }, 240);
    later(function () {
      if (!disposed) refreshState();
    }, 800);
    later(function () {
      if (!disposed) refreshState();
    }, 1600);
  }

  var bar = { root: null, scrub: null };
  var homeStage = null;
  var homeScrub = null;
  var studio = { root: null, scrub: null };
  var mini = { root: null, scrub: null, queued: false };
  var settingsEl = null;

  function toggleStudioSettings(open) {
    if (!studio.root) return;
    var panel = studio.root.querySelector('[data-toon="studio-settings-panel"]');
    var backdrop = studio.root.querySelector('[data-toon="studio-settings-backdrop"]');
    if (!panel) return;
    var shouldOpen = (open === undefined) ? !panel.classList.contains('is-open') : !!open;
    panel.classList.toggle('is-open', shouldOpen);
    panel.setAttribute('aria-hidden', shouldOpen ? 'false' : 'true');
    if (backdrop) backdrop.classList.toggle('is-visible', shouldOpen);
    studio.root.classList.toggle('toon-studio-settings-open', shouldOpen);
    if (!shouldOpen) {
      try { document.removeEventListener('click', hideSettingsOnOutsideClick); } catch (_) {}
      try { document.removeEventListener('keydown', onStudioSettingsEsc); } catch (_) {}
    } else {
      try { document.addEventListener('click', hideSettingsOnOutsideClick); } catch (_) {}
      try { document.addEventListener('keydown', onStudioSettingsEsc); } catch (_) {}
    }
  }

  function onStudioSettingsEsc(e) {
    if (e && e.key === 'Escape') toggleStudioSettings(false);
  }

  function hideSettingsOnOutsideClick(e) {
    var backdrop = document.querySelector('[data-toon="studio-settings-backdrop"]');
    var panel = document.querySelector('[data-toon="studio-settings-panel"]');
    if (!backdrop || !panel) return;
    if (e.target === backdrop) {
      toggleStudioSettings(false);
    }
  }

  /* --------------------------------------------------------------------------
     Transport sync (play/pause/like/shuffle/repeat) for any mounted root
     -------------------------------------------------------------------------- */
  function syncTransport(rootEl, playingNow) {
    if (!rootEl) return;
    rootEl.classList.toggle('is-playing', !!playingNow);
    rootEl.classList.toggle('is-buffering', !!buffering);
    rootEl.setAttribute('aria-busy', buffering ? 'true' : 'false');
    var tvs = rootEl.querySelectorAll('.toon-tv, .toon-wax-stage');
    for (var tvn = 0; tvn < tvs.length; tvn++) tvs[tvn].classList.toggle('is-playing', !!playingNow);
    var icon = playingNow ? 'pause' : 'play';
    var playBtns = rootEl.querySelectorAll('[data-toon="play"]');
    for (var i = 0; i < playBtns.length; i++) {
      var b = playBtns[i];
      b.setAttribute('aria-label', playingNow ? 'Pause' : 'Play');
      b.title = playingNow ? 'Pause' : 'Play';
      if (b.hasAttribute('data-icon-only')) {
        if (b.getAttribute('data-icon-state') !== icon) {
          b.setAttribute('data-icon-state', icon);
          b.innerHTML = playingNow ? ICONS.pause : ICONS.play;
        }
      } else {
        var host = b.querySelector('.toon-play-ico');
        if (host && host.getAttribute('data-icon-state') !== icon) {
          host.setAttribute('data-icon-state', icon);
          host.innerHTML = playingNow ? ICONS.pause : ICONS.play;
        }
        var lbl = b.querySelector('.toon-play-label');
        if (lbl) setText(lbl, playingNow ? 'PAUSE' : 'PLAY');
      }
    }

    var t = currentTrack;
    var liked = false;
    try {
      liked = !!(t && LastWave.library && LastWave.library.isLiked && LastWave.library.isLiked(t.id));
    } catch (_) {}
    var likes = rootEl.querySelectorAll('[data-toon="like"]');
    for (var j = 0; j < likes.length; j++) {
      var lb = likes[j];
      lb.classList.toggle('is-liked', liked);
      lb.setAttribute('aria-pressed', String(liked));
      lb.disabled = !t;
      lb.setAttribute('aria-label', liked ? 'Remove from liked' : 'Like track');
      lb.title = liked ? 'Liked' : 'Like track';
    }

    var shuf = false;
    try {
      shuf = !!(LastWave.player.getShuffle && LastWave.player.getShuffle());
    } catch (_) {}
    var shufBtns = rootEl.querySelectorAll('[data-toon="shuffle"]');
    for (var s = 0; s < shufBtns.length; s++) {
      shufBtns[s].classList.toggle('is-on', shuf);
      shufBtns[s].setAttribute('aria-pressed', String(shuf));
      shufBtns[s].setAttribute('aria-label', shuf ? 'Shuffle on' : 'Shuffle off');
      shufBtns[s].title = shuf ? 'Shuffle: on' : 'Shuffle: off';
    }

    var rep = 'off';
    try {
      rep = (LastWave.player.getRepeat && LastWave.player.getRepeat()) || 'off';
    } catch (_) {}
    var repBtns = rootEl.querySelectorAll('[data-toon="repeat"]');
    var repIcon = rep === 'one' ? 'repeatOne' : 'repeat';
    for (var r = 0; r < repBtns.length; r++) {
      var rb = repBtns[r];
      if (rb.getAttribute('data-repeat-state') !== rep) {
        rb.setAttribute('data-repeat-state', rep);
        rb.innerHTML = ICONS[repIcon];
      }
      rb.classList.toggle('is-on', rep !== 'off');
      rb.setAttribute('aria-pressed', String(rep !== 'off'));
      rb.setAttribute('aria-label', 'Repeat ' + rep);
      rb.title = 'Repeat: ' + rep;
    }
  }

  /* --------------------------------------------------------------------------
     Media root sync for the TV hero (home + studio share the same structure)
     -------------------------------------------------------------------------- */
  function flickerTv(tv) {
    if (!tv) return;
    tv.classList.remove('is-changing');
    void tv.offsetWidth;
    tv.classList.add('is-changing');
    later(function () {
      tv.classList.remove('is-changing');
    }, 380);
  }

  /* 90s broadcast cue: a quick film-leader countdown (3-2-1) on track change. */
  function playLeader(tv) {
    if (!tv || reducedMotion() || perfMode() || !prefs.wiggle) return;
    var leader = tv.querySelector('.toon-leader');
    var num = tv.querySelector('.toon-leader-num');
    if (!leader) return;
    leader.classList.remove('is-on');
    void leader.offsetWidth;
    if (num) num.textContent = '3';
    leader.classList.add('is-on');
    later(function () {
      if (num) num.textContent = '2';
    }, 270);
    later(function () {
      if (num) num.textContent = '1';
    }, 540);
    later(function () {
      leader.classList.remove('is-on');
    }, 900);
  }

  function triggerSfxBurst(rootEl) {
    if (!rootEl || reducedMotion() || perfMode() || !prefs.wiggle) return;
    var pop = rootEl.querySelector('[data-toon="sfx-pop"]');
    if (!pop) return;
    var words = ['ZAP!', 'NEXT REEL!', 'TUNE IN!', 'POP!', 'POW!', 'SWITCH!'];
    var idx = Number(pop.getAttribute('data-word-i') || 0);
    pop.textContent = words[idx % words.length];
    pop.setAttribute('data-word-i', String((idx + 1) % words.length));
    pop.classList.remove('is-pop');
    void pop.offsetWidth;
    pop.classList.add('is-pop');
    later(function () {
      pop.classList.remove('is-pop');
    }, 700);
  }

  function triggerSongChangeChoreo(rootEl) {
    if (!rootEl || reducedMotion() || perfMode()) return;
    var target = rootEl.querySelector('.toon-hero') || rootEl;
    target.classList.remove('is-changing');
    void target.offsetWidth;
    target.classList.add('is-changing');
    later(function () {
      target.classList.remove('is-changing');
    }, 560);

    var flipObj = rootEl.querySelector('[data-toon="flip-obj"]');
    if (flipObj) {
      flipObj.classList.remove('is-stamp-slam');
      void flipObj.offsetWidth;
      flipObj.classList.add('is-stamp-slam');
      later(function () {
        flipObj.classList.remove('is-stamp-slam');
      }, 500);
    }

    var wax = rootEl.querySelector('[data-toon="wax-stage"]');
    if (wax) {
      wax.classList.remove('is-hopping');
      void wax.offsetWidth;
      wax.classList.add('is-hopping');
      later(function () {
        wax.classList.remove('is-hopping');
      }, 560);
    }

    triggerSfxBurst(rootEl);
  }

  function triggerDirectionNudge(dir) {
    if (reducedMotion() || perfMode() || !prefs.wiggle) return;
    var cls = dir === 'prev' ? 'is-nudge-prev' : 'is-nudge-next';
    var targets = [];
    if (bar.root) targets.push(bar.root);
    if (homeStage) {
      var hero = homeStage.querySelector('.toon-hero');
      if (hero) targets.push(hero);
    }
    if (studio.root) {
      var stv = studio.root.querySelector('.toon-studio-tvcard');
      if (stv) targets.push(stv);
    }
    for (var i = 0; i < targets.length; i++) {
      (function (el) {
        el.classList.remove('is-nudge-prev', 'is-nudge-next');
        void el.offsetWidth;
        el.classList.add(cls);
        later(function () {
          el.classList.remove('is-nudge-prev', 'is-nudge-next');
        }, 280);
      })(targets[i]);
    }
  }

  function syncFlipSwatches(rootEl, swatches) {
    if (!rootEl) return;
    var box = rootEl.querySelector('[data-toon="flip-swatches"]');
    if (!box) return;
    var list = swatches || tintState.swatches;
    box.innerHTML = '';
    var lbl = document.createElement('span');
    lbl.className = 'toon-chip';
    lbl.style.fontSize = '8.5px';
    lbl.textContent = 'INK PALETTE';
    box.appendChild(lbl);
    for (var i = 0; i < list.length; i++) {
      var dot = document.createElement('span');
      dot.className = 'toon-swatch-dot';
      dot.style.backgroundColor = 'rgb(' + Math.round(list[i][0]) + ',' + Math.round(list[i][1]) + ',' + Math.round(list[i][2]) + ')';
      box.appendChild(dot);
    }
  }

  function renderFlipSideList(rootEl) {
    if (!rootEl) return;
    var listEl = rootEl.querySelector('[data-toon="flip-list"]');
    if (!listEl) return;
    var q = queueCache && queueCache.length ? queueCache : [];
    listEl.innerHTML = '';
    if (!q.length) {
      var empty = document.createElement('div');
      empty.className = 'toon-sleeve-artist';
      empty.textContent = 'Queue empty — play a playlist to print liner tracks.';
      listEl.appendChild(empty);
      return;
    }
    var curIdx = findCurrentQueueIndex(q);
    var start = curIdx >= 0 ? Math.max(0, curIdx - 1) : 0;
    var slice = q.slice(start, start + 5);
    for (var i = 0; i < slice.length; i++) {
      (function (tr, idx) {
        if (!tr) return;
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'toon-sleeve-item' + (idx === curIdx ? ' is-cur' : '');
        var n = document.createElement('span');
        n.style.fontFamily = 'var(--toon-type)';
        n.style.fontSize = '9.5px';
        n.textContent = (idx < 3 ? 'A' : 'B') + ((idx % 3) + 1);
        var tx = document.createElement('span');
        tx.style.flex = '1 1 auto';
        tx.style.overflow = 'hidden';
        tx.style.textOverflow = 'ellipsis';
        tx.style.whiteSpace = 'nowrap';
        tx.textContent = (tr.title || 'Untitled') + ' — ' + artistOf(tr);
        b.appendChild(n);
        b.appendChild(tx);
        b.addEventListener('click', function (ev) {
          ev.stopPropagation();
          armLoading(2400);
          try {
            if (LastWave && LastWave.player && LastWave.player.playAt) LastWave.player.playAt(idx);
          } catch (_) {}
        });
        listEl.appendChild(b);
      })(slice[i], start + i);
    }
  }

  function wireFlipProp(rootEl) {
    if (!rootEl) return;
    var scene = rootEl.querySelector('[data-toon="flip-scene"]');
    var obj = rootEl.querySelector('[data-toon="flip-obj"]');
    var turnBtn = rootEl.querySelector('[data-toon="flip-turn"]');
    var resetBtn = rootEl.querySelector('[data-toon="flip-reset"]');
    if (!scene || !obj) return;

    var yaw = 0;
    var dragging = false;
    var startX = 0;
    var baseYaw = 0;

    function paintYaw() {
      obj.style.transform = 'rotateY(' + yaw.toFixed(1) + 'deg)';
    }

    scene.addEventListener('pointerdown', function (e) {
      if (e.target && e.target.closest && e.target.closest('button')) return;
      dragging = true;
      startX = e.clientX;
      baseYaw = yaw;
      obj.classList.add('is-dragging');
      try { scene.setPointerCapture(e.pointerId); } catch (_) {}
    });

    scene.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      yaw = baseYaw + (e.clientX - startX) * 0.75;
      paintYaw();
    });

    function stopDrag(e) {
      if (!dragging) return;
      dragging = false;
      obj.classList.remove('is-dragging');
      try { scene.releasePointerCapture(e.pointerId); } catch (_) {}
      // Snap cleanly toward Side A (0 mod 360) or Side B (180 mod 360)
      var nearestHalf = Math.round(yaw / 180) * 180;
      if (Math.abs(yaw - nearestHalf) < 35) {
        yaw = nearestHalf;
        paintYaw();
      }
    }

    scene.addEventListener('pointerup', stopDrag);
    scene.addEventListener('pointercancel', stopDrag);
    scene.addEventListener('dblclick', function (e) {
      if (e.target && e.target.closest && e.target.closest('button')) return;
      yaw = Math.round(yaw / 180) * 180 + 180;
      paintYaw();
    });

    if (turnBtn) {
      turnBtn.addEventListener('click', function () {
        yaw = Math.round(yaw / 180) * 180 + 180;
        paintYaw();
      });
    }
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        yaw = 0;
        paintYaw();
      });
    }
  }

  function syncMediaRoot(rootEl, t, withFlicker) {
    if (!rootEl) return;
    var tv = rootEl.querySelector('[data-toon="tv"]');
    var img = rootEl.querySelector('.toon-tv-art');
    var flipImg = rootEl.querySelector('[data-toon="flip-art"]');
    var waxImg = rootEl.querySelector('[data-toon="wax-art"]');
    var url = t ? (t.artworkUrl || '') : '';
    var cat = catalogueNo(t);
    var changed = false;

    if (tv && img) {
      var key = trackKey(t);
      var prevKey = tv.getAttribute('data-track-key') || '';
      if (withFlicker && prevKey && prevKey !== key) {
        changed = true;
        flickerTv(tv);
        playLeader(tv);
      }
      tv.setAttribute('data-track-key', key);
      if (url) {
        if (img.getAttribute('src') !== url) img.src = url;
        tv.classList.add('has-art');
      } else {
        img.removeAttribute('src');
        tv.classList.remove('has-art');
      }
    }
    if (flipImg) {
      if (url) { if (flipImg.getAttribute('src') !== url) flipImg.src = url; }
      else flipImg.removeAttribute('src');
    }
    if (waxImg) {
      if (url) { if (waxImg.getAttribute('src') !== url) waxImg.src = url; }
      else waxImg.removeAttribute('src');
    }

    setText(rootEl.querySelector('[data-toon="flip-cat"]'), cat);
    setText(rootEl.querySelector('[data-toon="flip-cat-b"]'), cat);
    setText(rootEl.querySelector('[data-toon="flip-title"]'), t ? (t.title || 'Untitled') : 'Nothing on air');
    setText(rootEl.querySelector('[data-toon="flip-artist"]'), t ? artistLine(t) : 'Pick a track and tune in.');
    syncFlipSwatches(rootEl, tintState.swatches);
    renderFlipSideList(rootEl);

    setText(rootEl.querySelector('[data-toon="title"]'), t ? (t.title || 'Untitled') : 'Nothing on air');
    setText(rootEl.querySelector('[data-toon="artist"]'), t ? artistLine(t) : 'Pick a track and tune in.');

    var codec = t && t.codec ? String(t.codec).toUpperCase() : '';
    var quality = '';
    if (t) {
      var parts = [];
      if (Number(t.bitDepth) > 0) parts.push(t.bitDepth + '-BIT');
      if (Number(t.sampleRateHz) > 0) parts.push(Math.round(Number(t.sampleRateHz) / 100) / 10 + ' KHZ');
      quality = parts.join(' · ');
    }
    var length = t && Number(t.durationSec) > 0 ? 'RUNTIME ' + fmtTime(t.durationSec) : '';
    setText(rootEl.querySelector('[data-toon="chip-codec"]'), codec);
    setText(rootEl.querySelector('[data-toon="chip-quality"]'), quality);
    setText(rootEl.querySelector('[data-toon="chip-length"]'), length);

    if (changed) triggerSongChangeChoreo(rootEl);
  }

  function updateEqNote(rootEl) {
    if (!rootEl) return;
    var el = rootEl.querySelector('[data-toon="eq-note"]');
    if (!el) return;
    setText(el, playing ? 'LIVE FROM THE INKWELL · 48 BANDS · 30 FPS' : 'PAUSED · PRESS PLAY TO WAKE THE INK');
  }

  /* --------------------------------------------------------------------------
     Queue rendering (Home "Up Next" and studio "The Queue")
     -------------------------------------------------------------------------- */
  function makeEmpty(title, sub) {
    var d = document.createElement('div');
    d.className = 'toon-empty';
    d.innerHTML = ICONS.radio + '<span></span><small></small>';
    var span = d.querySelector('span');
    var small = d.querySelector('small');
    if (span) span.textContent = title;
    if (small) small.textContent = sub;
    return d;
  }

  function findCurrentQueueIndex(q) {
    if (!currentTrack) return -1;
    var curId = currentTrack.id || currentTrack.videoId;
    var i;
    if (curId != null) {
      for (i = 0; i < q.length; i++) {
        if (q[i] && (q[i].id || q[i].videoId) === curId) return i;
      }
    }
    for (i = 0; i < q.length; i++) {
      if (q[i] && q[i].title === currentTrack.title && q[i].artist === currentTrack.artist) return i;
    }
    return -1;
  }

  function renderQueueFor(rootEl, container, wide) {
    if (!rootEl || !container) return;
    var q = [];
    try {
      if (LastWave && LastWave.player && LastWave.player.getQueue) q = LastWave.player.getQueue() || [];
    } catch (_) {
      q = [];
    }
    if (!Array.isArray(q)) q = [];
    queueCache = q;
    var curIdx = findCurrentQueueIndex(q);
    var start = curIdx >= 0 ? curIdx : 0;
    var items = q.slice(start, start + 60);

    while (container.firstChild) container.removeChild(container.firstChild);

    if (!q.length) {
      container.appendChild(makeEmpty('The queue is empty.', 'Pick a track and press play.'));
    } else if (!items.length) {
      container.appendChild(makeEmpty('End of the reel.', 'Add more tracks to keep the show going.'));
    } else {
      var cols = document.createElement('div');
      cols.className = 'toon-queue-cols' + (wide ? ' toon-queue-cols--wide' : '');
      cols.setAttribute('aria-hidden', 'true');
      cols.innerHTML = '<span>CH</span><span></span><span>SHOW</span><span>TIME</span>';
      container.appendChild(cols);

      var list = document.createElement('ul');
      list.className = 'toon-queue-list' + (wide ? ' toon-queue-list--wide' : '');
      list.setAttribute('aria-label', wide ? 'All queue tracks' : 'Up next tracks');
      for (var n = 0; n < items.length; n++) {
        (function (tr, idx) {
          if (!tr) return;
          var li = document.createElement('li');
          li.className = 'toon-queue-item';
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'toon-qrow' + (idx === curIdx ? ' is-current' : '');
          var title = tr.title || 'Untitled';
          var artist = artistOf(tr);
          btn.setAttribute('aria-label', (idx === curIdx ? 'Now playing: ' : 'Play ') + title + ' by ' + artist);
          btn.title = idx === curIdx ? 'Now playing' : 'Jump to this track';

          var num = document.createElement('span');
          num.className = 'toon-qnum';
          if (idx === curIdx) num.innerHTML = ICONS.play;
          else num.textContent = pad2(idx + 1);

          var meta = document.createElement('span');
          meta.className = 'toon-qmeta';
          var titleRow = document.createElement('span');
          titleRow.className = 'toon-qtitle-row';
          var tEl = document.createElement('span');
          tEl.className = 'toon-qtitle';
          tEl.textContent = title;
          titleRow.appendChild(tEl);
          if (idx === curIdx) {
            var nowTag = document.createElement('span');
            nowTag.className = 'toon-qnow';
            nowTag.textContent = 'ON AIR';
            titleRow.appendChild(nowTag);
          }
          var aEl = document.createElement('span');
          aEl.className = 'toon-qartist';
          aEl.textContent = artist;
          meta.appendChild(titleRow);
          meta.appendChild(aEl);

          var thumb = document.createElement('span');
          thumb.className = 'toon-qthumb';
          if (tr.artworkUrl) {
            var timg = document.createElement('img');
            timg.src = tr.artworkUrl;
            timg.alt = '';
            timg.loading = 'lazy';
            timg.draggable = false;
            timg.addEventListener('error', function () {
              this.style.visibility = 'hidden';
            });
            thumb.appendChild(timg);
          } else {
            thumb.innerHTML = ICONS.music;
          }

          var dur = document.createElement('span');
          dur.className = 'toon-qdur';
          var durSec = Number(tr.durationSec || tr.duration || 0);
          dur.textContent = durSec > 0 ? fmtTime(durSec) : '–';

          btn.appendChild(num);
          btn.appendChild(thumb);
          btn.appendChild(meta);
          btn.appendChild(dur);
          btn.addEventListener('click', function () {
            armLoading(2400);
            try {
              if (LastWave && LastWave.player && LastWave.player.playAt) LastWave.player.playAt(idx);
            } catch (_) {}
          });

          li.appendChild(btn);
          list.appendChild(li);
        })(items[n], start + n);
      }
      container.appendChild(list);
    }

    setText(rootEl.querySelector('[data-toon="queue-count"]'), q.length + ' IN QUEUE');
    updateEpLabel(rootEl);
  }

  /* --------------------------------------------------------------------------
     Preferences → root attributes, switches and EQ mode chips
     -------------------------------------------------------------------------- */
  function applyPrefs() {
    root.setAttribute('data-toon-wiggle', prefs.wiggle ? 'on' : 'off');
    root.setAttribute('data-toon-grain', prefs.grain ? 'on' : 'off');
    root.setAttribute('data-toon-inkart', prefs.inkArt ? 'on' : 'off');
    root.setAttribute('data-toon-wall', prefs.wall ? 'on' : 'off');
    root.setAttribute('data-toon-cursor', prefs.cursor ? 'on' : 'off');
    root.setAttribute('data-toon-prop', prefs.propMode || 'tv');

    var toggles = document.querySelectorAll('[data-toon="toggle"]');
    for (var i = 0; i < toggles.length; i++) {
      var key = toggles[i].getAttribute('data-pref');
      toggles[i].setAttribute('aria-checked', String(!!prefs[key]));
    }
    var modes = document.querySelectorAll('[data-toon="eq-mode"]');
    for (var k = 0; k < modes.length; k++) {
      var active = modes[k].getAttribute('data-mode') === prefs.eqMode;
      modes[k].classList.toggle('is-active', active);
      modes[k].setAttribute('aria-pressed', String(active));
    }
    var wraps = document.querySelectorAll('[data-toon="prop-wrap"]');
    for (var w = 0; w < wraps.length; w++) {
      var curProp = wraps[w].getAttribute('data-prop');
      if (curProp !== prefs.propMode) {
        wraps[w].setAttribute('data-prop', prefs.propMode);
        wraps[w].classList.remove('is-prop-entering');
        void wraps[w].offsetWidth;
        wraps[w].classList.add('is-prop-entering');
      }
    }
    var pbtns = document.querySelectorAll('[data-toon="prop-mode"]');
    for (var p = 0; p < pbtns.length; p++) {
      var on = pbtns[p].getAttribute('data-prop') === prefs.propMode;
      pbtns[p].classList.toggle('is-active', on);
      pbtns[p].setAttribute('aria-pressed', String(on));
    }
    sampleTrackTint(currentTrack, true);
    markEqDirty();
  }

  /* --------------------------------------------------------------------------
     Mini player takeover helpers
     -------------------------------------------------------------------------- */
  function miniIsActive() {
    if (disposed) return false;
    if (!document.querySelector('[data-lw="mini-player"]')) return false;
    try {
      if (LastWave && LastWave.window) {
        if (typeof LastWave.window.isMiniPlayer === 'function' && !LastWave.window.isMiniPlayer()) return false;
        if (typeof LastWave.window.isMiniPlayerThemed === 'function' && !LastWave.window.isMiniPlayerThemed()) return false;
      }
    } catch (_) {}
    if (root.getAttribute('data-lw-mini-themed') === 'false') return false;
    return true;
  }

  function miniClickNative(labels) {
    var nativeRoot = document.querySelector('[data-lw="mini-player"]');
    if (!nativeRoot) return false;
    for (var i = 0; i < labels.length; i++) {
      var btn = nativeRoot.querySelector('button[aria-label="' + labels[i] + '"]');
      if (btn) {
        try {
          btn.click();
          return true;
        } catch (_) {}
      }
    }
    return false;
  }

  /* Unsupported Tauri fallback, guarded and only used when the native glyph click fails. */
  function miniInvoke(command) {
    try {
      var internals = window.__TAURI_INTERNALS__;
      if (internals && typeof internals.invoke === 'function') {
        Promise.resolve(internals.invoke(command, { label: 'main' })).catch(function () {});
      }
    } catch (_) {}
  }

  function readNativeLyric() {
    var node = document.querySelector('[data-lw="mini-player-lyrics"]');
    if (!node) return '';
    var txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
    if (!txt || txt === '♪' || txt === '♪︎') return '';
    return txt;
  }

  function buildMiniMarkup() {
    return (
      '<button type="button" class="toon-mini-art" data-toon="mini-expand" aria-label="Expand to window" title="Expand to window">' +
      '<span class="toon-mini-art-screen">' +
      '<img class="toon-mini-art-img toon-art" alt="" draggable="false" hidden>' +
      '<span class="toon-mini-art-scan"></span>' +
      '<span class="toon-mini-art-ico">' + TOON_TV + '</span>' +
      '</span>' +
      '</button>' +
      '<div class="toon-mini-main" data-tauri-drag-region>' +
      '<div class="toon-mini-head" data-tauri-drag-region>' +
      '<span class="toon-mini-title" data-toon="title" data-tauri-drag-region>No track playing</span>' +
      '<span class="toon-mini-artist" data-toon="artist" data-tauri-drag-region>Saturday Toon</span>' +
      '</div>' +
      scrubMarkup('Seek track position') +
      '</div>' +
      '<div class="toon-mini-ctl">' +
      '<div class="toon-mini-transport">' +
      '<button type="button" class="toon-mini-btn toon-mini-like" data-toon="like" aria-label="Like track" title="Like track" aria-pressed="false">' + ICONS.heart + '</button>' +
      '<button type="button" class="toon-mini-btn" data-toon="prev" aria-label="Previous" title="Previous">' + ICONS.prev + '</button>' +
      '<button type="button" class="toon-mini-btn toon-mini-play" data-toon="play" data-icon-only aria-label="Play" title="Play">' + ICONS.play + '</button>' +
      '<button type="button" class="toon-mini-btn" data-toon="next" aria-label="Next" title="Next">' + ICONS.next + '</button>' +
      '</div>' +
      '<div class="toon-mini-winrow">' +
      '<button type="button" class="toon-mini-winbtn" data-toon="min" aria-label="Minimize" title="Minimize">' + ICONS.minimize + '</button>' +
      '<button type="button" class="toon-mini-winbtn" data-toon="max" aria-label="Expand to window" title="Expand to window">' + ICONS.expand + '</button>' +
      '<button type="button" class="toon-mini-winbtn" data-toon="close" aria-label="Close mini player" title="Close mini player">' + ICON_CLOSE + '</button>' +
      '</div>' +
      '</div>' +
      '<div class="toon-mini-lyric" data-toon="mini-lyric" data-tauri-drag-region hidden></div>'
    );
  }

  function mountMini() {
    if (mini.root || disposed) return;
    var el = document.createElement('aside');
    el.id = 'toon-mini';
    el.className = 'toon-mini';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'Saturday Toon Mini Player');
    el.setAttribute('data-tauri-drag-region', '');
    el.innerHTML = buildMiniMarkup();
    document.body.appendChild(el);
    mini.root = el;
    document.body.classList.add('toon-mini-custom');
    mini.scrub = makeScrub(el);
    wireActions(el);
    bindActionsDirect(el);
    applyPrefs();
    miniPart.syncTrack(currentTrack);
    miniPart.syncState();
    miniPart.syncProgress(lastPos, lastDur);
  }

  function unmountMini() {
    if (mini.root && mini.root.parentNode) mini.root.parentNode.removeChild(mini.root);
    mini.root = null;
    mini.scrub = null;
    document.body.classList.remove('toon-mini-custom');
  }

  function syncMiniPresence() {
    if (disposed) return;
    if (miniIsActive()) {
      if (!mini.root || !document.body.contains(mini.root)) {
        unmountMini();
        mountMini();
      }
    } else if (mini.root) {
      unmountMini();
    }
  }

  function scheduleMiniSync() {
    if (disposed || mini.queued) return;
    mini.queued = true;
    miniSyncRaf = requestAnimationFrame(function () {
      mini.queued = false;
      miniSyncRaf = 0;
      if (!disposed) syncMiniPresence();
    });
  }

  /* --------------------------------------------------------------------------
     Spectrum bus + ink equalizer drawing engine
     -------------------------------------------------------------------------- */
  var spectrum = {
    bins: new Float32Array(48),
    smooth: new Float32Array(48),
    shown: new Float32Array(48),
    bass: 0,
    mid: 0,
    high: 0,
    rms: 0,
    sb: 0,
    sm: 0,
    sh: 0,
    sr: 0,
    lastAt: 0
  };

  var eqTargets = [];
  var staticDirty = true;
  var lastDrawAt = 0;

  function markEqDirty() {
    staticDirty = true;
  }

  function updateEpLabel(rootEl) {
    var epEl = rootEl && rootEl.querySelector('[data-toon="ep"]');
    if (!epEl) return;
    var q = queueCache || [];
    var curIdx = findCurrentQueueIndex(q);
    setText(epEl, curIdx >= 0 ? 'EP. ' + pad2(curIdx + 1) + ' / ' + pad2(q.length) : 'EP. 00');
  }

  function addEqTarget(canvas, bars, meterRoot) {
    if (!canvas) return function () {};
    var target = {
      canvas: canvas,
      bars: bars || 24,
      meterRoot: meterRoot || null,
      peaks: [],
      colorKey: '',
      ink: '#f2ead6',
      bg: '#15120f'
    };
    eqTargets.push(target);
    markEqDirty();
    return function () {
      var idx = eqTargets.indexOf(target);
      if (idx >= 0) eqTargets.splice(idx, 1);
    };
  }

  function decaySpectrum(dtMs) {
    /* Same decay per 1/30 s whatever the frame rate is. */
    var f = Math.pow(0.9, Math.min(100, Math.max(1, dtMs)) / (1000 / 30));
    for (var i = 0; i < 48; i++) {
      spectrum.smooth[i] *= f;
      spectrum.bins[i] *= f;
      if (spectrum.smooth[i] < 0.0005) spectrum.smooth[i] = 0;
    }
    spectrum.bass *= f;
    spectrum.mid *= f;
    spectrum.high *= f;
    spectrum.rms *= f;
    if (spectrum.bass < 0.001) spectrum.bass = 0;
    if (spectrum.mid < 0.001) spectrum.mid = 0;
    if (spectrum.high < 0.001) spectrum.high = 0;
    if (spectrum.rms < 0.001) spectrum.rms = 0;
  }

  /* Ease the drawn spectrum toward the fresh audio frame on every screen frame, so the
     visualizer moves at 60 fps even when audio frames arrive slower. */
  function followSpectrum(dtMs) {
    var a = 1 - Math.exp(-Math.min(100, Math.max(1, dtMs)) / 45);
    for (var i = 0; i < 48; i++) {
      var t = spectrum.smooth[i];
      var s = spectrum.shown[i];
      s += (t - s) * a;
      if (Math.abs(t - s) < 0.0005) s = t;
      spectrum.shown[i] = s;
    }
    spectrum.sb += (spectrum.bass - spectrum.sb) * a;
    spectrum.sm += (spectrum.mid - spectrum.sm) * a;
    spectrum.sh += (spectrum.high - spectrum.sh) * a;
    spectrum.sr += (spectrum.rms - spectrum.sr) * a;
  }

  function readColors(target, canvas) {
    var key =
      (root.getAttribute('data-lw-theme-variant') || '') + '|' + (root.getAttribute('data-toon-inkart') || '');
    if (target.colorKey === key && target.ink) return;
    target.colorKey = key;
    try {
      var cs = getComputedStyle(canvas);
      var ink = (cs.getPropertyValue('--toon-screen-ink') || '').trim();
      var bg = (cs.getPropertyValue('--toon-screen') || '').trim();
      target.ink = ink || '#f2ead6';
      target.bg = bg || '#15120f';
    } catch (_) {}
  }

  function aggregateBins(bars) {
    var out = [];
    for (var i = 0; i < bars; i++) {
      var a = Math.floor((i * 48) / bars);
      var b = Math.max(a + 1, Math.floor(((i + 1) * 48) / bars));
      var sum = 0;
      var n = 0;
      for (var k = a; k < b && k < 48; k++) {
        sum += spectrum.shown[k] || 0;
        n++;
      }
      out.push(n ? sum / n : 0);
    }
    return out;
  }

  function updateMeters(target) {
    var mr = target.meterRoot;
    if (!mr || !mr.isConnected) return;
    var vals = {
      bass: Math.round(clamp01(spectrum.bass) * 100),
      mid: Math.round(clamp01(spectrum.mid) * 100),
      high: Math.round(clamp01(spectrum.high) * 100),
      rms: Math.round(clamp01(spectrum.rms) * 100)
    };
    var keys = ['bass', 'mid', 'high', 'rms'];
    for (var i = 0; i < keys.length; i++) {
      var el = mr.querySelector('[data-toon="m-' + keys[i] + '"]');
      if (el) setText(el, vals[keys[i]] + '%');
    }
  }

  function drawBars(ctx, w, h, target, ink, t, active, still, dtMs) {
    var n = target.bars;
    var vals = aggregateBins(n);
    if (target.peaks.length !== n) {
      target.peaks = [];
      for (var z = 0; z < n; z++) target.peaks.push(0);
    }
    var padX = n > 30 ? 5 : 4;
    var padTop = 6;
    var padBottom = 8;
    var usableH = Math.max(4, h - padTop - padBottom);
    var gap = n > 30 ? 2 : n > 20 ? 3 : 4;
    var barW = Math.max(1.5, (w - padX * 2 - gap * (n - 1)) / n);

    for (var i = 0; i < n; i++) {
      var level;
      if (still) {
        level =
          0.14 + 0.24 * Math.abs(Math.sin(i * 0.52 + 0.7)) * (0.62 + 0.38 * Math.abs(Math.cos(i * 0.21 + 0.3)));
      } else if (active) {
        level = Math.max(0.035, vals[i]);
      } else {
        level = 0.05 + 0.04 * (0.5 + 0.5 * Math.sin(t * 1.7 + i * 0.62));
      }
      var peak = target.peaks[i] || 0;
      if (level >= peak) peak = level;
      else peak = Math.max(level * 0.9, peak - (still ? 0.4 : 0.018 * Math.min(3, Math.max(0.2, dtMs) / (1000 / 30))));
      target.peaks[i] = peak;

      var wob = still ? 0 : Math.sin(t * 3.1 + i * 1.7) * 0.55;
      var x0 = padX + i * (barW + gap) + wob;
      var bh = Math.max(2, level * usableH * 0.94);
      var y = padTop + usableH - bh;
      var skew = i % 2 === 0 ? 0.9 : -0.9;

      ctx.beginPath();
      ctx.moveTo(x0 + skew, y + 1.2);
      ctx.lineTo(x0 + barW - 0.6, y);
      ctx.lineTo(x0 + barW, h - padBottom);
      ctx.lineTo(x0, h - padBottom);
      ctx.closePath();
      ctx.fillStyle = ink;
      ctx.fill();

      if (peak > 0.08) {
        var py = Math.max(1, padTop + usableH - peak * usableH * 0.94 - 5);
        ctx.fillRect(x0 + 0.8, py, Math.max(1.2, barW - 1.6), 2.2);
      }
    }

    /* wobbly ink baseline */
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    for (var x = 0; x <= w; x += 10) {
      var by = h - padBottom + 2.2 + (still ? 0 : Math.sin(x * 0.13 + t * 2) * 0.7);
      if (x === 0) ctx.moveTo(x, by);
      else ctx.lineTo(x, by);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawWave(ctx, w, h, ink, t, active, still) {
    var mid = h * 0.52;
    var amp = h * 0.3;

    ctx.strokeStyle = ink;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 6]);
    ctx.beginPath();
    ctx.moveTo(4, mid);
    ctx.lineTo(w - 4, mid);
    ctx.stroke();
    ctx.setLineDash([]);

    for (var layer = 0; layer < 2; layer++) {
      ctx.beginPath();
      for (var px = 0; px <= w; px += 4) {
        var u = w > 0 ? px / w : 0;
        var bi = Math.min(47, Math.max(0, Math.floor(u * 47)));
        var v = spectrum.shown[bi] || 0;
        var dv;
        if (still) {
          dv = 0.18 + 0.16 * Math.abs(Math.sin(u * 9.4 + layer * 1.6));
        } else if (!active) {
          dv = 0.14 + 0.08 * (0.5 + 0.5 * Math.sin(t * 1.8 + u * 6.4 + layer * 1.5));
        } else {
          dv = v;
        }
        var phase = u * 12.6 + t * (layer ? 2.3 : 1.7) + layer * 1.5;
        var yv = mid + Math.sin(phase) * (0.16 + dv * 0.55) * amp * (layer ? 0.55 : 1) + (dv - 0.32) * amp * 0.5;
        if (px === 0) ctx.moveTo(px, yv);
        else ctx.lineTo(px, yv);
      }
      ctx.globalAlpha = layer ? 0.5 : 1;
      ctx.lineWidth = layer ? 1.5 : 2.5;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawEq(target, now, still, dtMs) {
    var canvas = target.canvas;
    if (!canvas || !canvas.isConnected) return;
    var rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(2, Math.round(rect.width));
    var h = Math.max(2, Math.round(rect.height));
    var pw = Math.round(w * dpr);
    var ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    var ctx = null;
    try {
      ctx = canvas.getContext('2d');
    } catch (_) {
      ctx = null;
    }
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    readColors(target, canvas);
    var ink = target.ink;
    var bg = target.bg;
    ctx.globalAlpha = 1;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    var t = still ? 0 : now * 0.001;
    var active = playing && !still && now - spectrum.lastAt < 900;
    if (prefs.eqMode === 'wave') drawWave(ctx, w, h, ink, t, active, still);
    else drawBars(ctx, w, h, target, ink, t, active, still, dtMs || 16.7);
    if (still || now - lastMeterAt >= 100) {
      lastMeterAt = now;
      updateMeters(target);
    }
  }

  var lastMeterAt = 0;

  function pushSpectrumCssVars() {
    root.style.setProperty('--toon-bass', spectrum.sb.toFixed(3));
    root.style.setProperty('--toon-mid', spectrum.sm.toFixed(3));
    root.style.setProperty('--toon-high', spectrum.sh.toFixed(3));
    root.style.setProperty('--toon-rms', spectrum.sr.toFixed(3));
  }

  function eqFrame(now) {
    if (disposed) {
      rafId = 0;
      return;
    }
    rafId = requestAnimationFrame(eqFrame);
    if (document.hidden) {
      lastDrawAt = now;
      return;
    }

    var still = perfMode() || reducedMotion();
    if (scrolling) return;
    if (still) {
      if (!staticDirty || !eqTargets.length) return;
      if (now - lastDrawAt < 120) return;
      lastDrawAt = now;
      staticDirty = false;
      for (var s = 0; s < eqTargets.length; s++) {
        try {
          drawEq(eqTargets[s], now, true, 120);
        } catch (_) {}
      }
      return;
    }

    /* Draw on every screen frame (60 fps on a 60 Hz screen). */
    var dt = lastDrawAt ? Math.min(100, Math.max(1, now - lastDrawAt)) : 16.7;
    lastDrawAt = now;
    if (scrolling) return;
    syncScrubber(now);
    if (!eqTargets.length) return;
    if (now - spectrum.lastAt > 220) decaySpectrum(dt);
    followSpectrum(dt);
    pushSpectrumCssVars();
    for (var i = 0; i < eqTargets.length; i++) {
      try {
        drawEq(eqTargets[i], now, false, dt);
      } catch (_) {}
    }
  }

  /* Move the scrubber every screen frame between app progress updates. */
  function syncScrubber(now) {
    if (!playing || lastDur <= 0) return;
    var est = lastPos + Math.min(1000, Math.max(0, now - posAt)) / 1000;
    if (est > lastDur) est = lastDur;
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part || typeof part.syncScrub !== 'function') continue;
      try {
        var r = part.root ? part.root() : null;
        if (r && r.isConnected) part.syncScrub(est, lastDur);
      } catch (_) {}
    }
  }

  /* --------------------------------------------------------------------------
     Action wiring (event delegation per mounted root)
     -------------------------------------------------------------------------- */
  function handleDataToon(act, rootEl, el) {
    var p = LastWave && LastWave.player;

    switch (act) {
        case 'play':
        case 'tv-play': {
          var wantPlay = !readPlaying();
          if (wantPlay) armLoading(2200);
          try {
            if (p) {
              if (wantPlay) {
                if (p.play) p.play();
                else if (p.togglePlay) p.togglePlay();
              } else if (p.pause) p.pause();
              else if (p.togglePlay) p.togglePlay();
            }
          } catch (_) {}
          refreshState();
          later(function () {
            if (disposed) return;
            refreshState();
            refreshProgress();
          }, 170);
          later(function () {
            if (disposed) return;
            refreshState();
          }, 700);
          break;
        }
        case 'prev':
          triggerDirectionNudge('prev');
          armLoading(1600);
          try {
            if (p && p.previous) p.previous();
          } catch (_) {}
          refreshState();
          break;
        case 'next':
          triggerDirectionNudge('next');
          armLoading(1600);
          try {
            if (p && p.next) p.next();
          } catch (_) {}
          refreshState();
          break;
        case 'like':
          try {
            if (currentTrack && LastWave.library && LastWave.library.toggleLike) LastWave.library.toggleLike(currentTrack);
          } catch (_) {}
          if (el.classList.contains('toon-round-btn') || el.classList.contains('toon-tbtn')) {
            el.classList.remove('is-burst');
            void el.offsetWidth;
            el.classList.add('is-burst');
            later(function () {
              el.classList.remove('is-burst');
            }, 580);
          }
          refreshState();
          break;
        case 'shuffle':
          try {
            if (p && p.toggleShuffle) p.toggleShuffle();
          } catch (_) {}
          refreshState();
          break;
        case 'repeat':
          try {
            if (p && p.cycleRepeat) p.cycleRepeat();
          } catch (_) {}
          refreshState();
          break;
        case 'mute':
          try {
            if (p && p.toggleMute) p.toggleMute();
          } catch (_) {}
          refreshVolume();
          break;
        case 'queue-panel':
          try {
            if (LastWave.window && LastWave.window.toggleRightPanel) LastWave.window.toggleRightPanel('queue');
          } catch (_) {}
          refreshPanels();
          break;
        case 'lyrics-panel':
          try {
            var curPath = (LastWave.nav && LastWave.nav.getPath && LastWave.nav.getPath()) || '';
            var onNp = curPath === '/now-playing' || !!document.querySelector('[data-lw="now-playing"]');
            if (onNp) {
              if (LastWave.nav && LastWave.nav.back) LastWave.nav.back();
              else if (LastWave.nav && LastWave.nav.navigate) LastWave.nav.navigate('/home');
            } else if (LastWave.nav && LastWave.nav.navigate) {
              LastWave.nav.navigate('/now-playing');
            }
          } catch (_) {}
          later(refreshPanels, 60);
          break;
        case 'eq-panel':
          try {
            if (LastWave.window && LastWave.window.toggleRightPanel) LastWave.window.toggleRightPanel('eq');
          } catch (_) {}
          refreshPanels();
          break;
        case 'mini':
          try {
            if (LastWave.window && LastWave.window.toggleMiniPlayer) LastWave.window.toggleMiniPlayer();
          } catch (_) {}
          break;
        case 'toggle': {
          var key = el.getAttribute('data-pref');
          if (key && Object.prototype.hasOwnProperty.call(prefs, key) && typeof prefs[key] === 'boolean') {
            prefs[key] = !prefs[key];
            savePrefs();
            applyPrefs();
            if (key === 'wall') ensureWallpaper(true);
          }
          break;
        }
        case 'eq-mode': {
          var mode = el.getAttribute('data-mode');
          if (mode === 'bars' || mode === 'wave') {
            if (prefs.eqMode !== mode) {
              prefs.eqMode = mode;
              savePrefs();
              applyPrefs();
            }
          }
          break;
        }
        case 'prop-mode': {
          var prop = el.getAttribute('data-prop');
          if (prop === 'tv' || prop === 'flip' || prop === 'vinyl') {
            if (prefs.propMode !== prop) {
              prefs.propMode = prop;
              savePrefs();
              applyPrefs();
            }
          }
          break;
        }
        case 'min':
          if (!miniClickNative(['Minimize'])) miniInvoke('plugin:window:minimize');
          break;
        case 'max':
        case 'mini-expand':
          if (miniClickNative(['Expand to window', 'Expand'])) break;
          try {
            if (LastWave.window && LastWave.window.toggleMiniPlayer) LastWave.window.toggleMiniPlayer();
          } catch (_) {}
          break;
        case 'close':
          if (!miniClickNative(['Close mini player', 'Close'])) miniInvoke('plugin:window:close');
          break;
        case 'studio-settings':
          toggleStudioSettings(true);
          break;
        case 'studio-settings-close':
          toggleStudioSettings(false);
          break;
        case 'studio-settings-backdrop':
          toggleStudioSettings(false);
          break;
        default:
          break;
      }
  }

  /* --------------------------------------------------------------------------
     Action wiring (event delegation per mounted root)
     -------------------------------------------------------------------------- */
  function wireActions(rootEl) {
    rootEl.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('[data-toon-nav], [data-toon]') : null;
      if (!el || !rootEl.contains(el)) return;

      var nav = el.getAttribute('data-toon-nav');
      if (nav) {
        e.preventDefault();
        try {
          if (LastWave && LastWave.nav && LastWave.nav.navigate) LastWave.nav.navigate(nav);
        } catch (_) {}
        return;
      }

      var act = el.getAttribute('data-toon');
      if (!act) return;
      handleDataToon(act, rootEl, el);
    });
  }

  /* --------------------------------------------------------------------------
     Direct action binding (fallback for unreliable delegation)
     -------------------------------------------------------------------------- */
  function bindActionsDirect(rootEl) {
    try {
      var els = rootEl.querySelectorAll('[data-toon-nav], [data-toon]');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (el.dataset && el.dataset.toonBound === '1') continue;
        /* Skip elements nested inside another actionable element so clicks bubble to the parent button. */
        var parent = el.parentElement;
        var nested = false;
        while (parent && parent !== rootEl) {
          if (parent.hasAttribute && (parent.hasAttribute('data-toon') || parent.hasAttribute('data-toon-nav'))) { nested = true; break; }
          parent = parent.parentElement;
        }
        if (nested) continue;
        if (el.dataset) el.dataset.toonBound = '1';
        el.addEventListener('click', function (e) {
          try { e.stopPropagation(); } catch (_) {}
          var nav = this.getAttribute('data-toon-nav');
          if (nav) {
            e.preventDefault();
            try {
              if (LastWave && LastWave.nav && LastWave.nav.navigate) LastWave.nav.navigate(nav);
            } catch (_) {}
            return;
          }
          var act = this.getAttribute('data-toon');
          if (act) handleDataToon(act, rootEl, this);
        });
      }
    } catch (_) {}
  }

  /* --------------------------------------------------------------------------
     Volume + panel state (bar)
     -------------------------------------------------------------------------- */
  function refreshVolume() {
    if (!bar.root || !bar.root.isConnected) return;
    var slider = bar.root.querySelector('.toon-vol-input');
    var muteBtn = bar.root.querySelector('[data-toon="mute"]');
    var vol = 0;
    var muted = false;
    try {
      vol = Number(LastWave.player.getVolume ? LastWave.player.getVolume() : 0);
      if (!isFinite(vol)) vol = 0;
      muted = !!(LastWave.player.isMuted && LastWave.player.isMuted());
    } catch (_) {}
    vol = clamp01(vol);
    if (slider && document.activeElement !== slider) slider.value = String(Math.round(vol * 100));
    if (slider) slider.setAttribute('aria-valuetext', Math.round(vol * 100) + '%');
    if (muteBtn) {
      var iconName = muted || vol <= 0.001 ? 'volumeMute' : vol < 0.34 ? 'volumeLow' : vol < 0.72 ? 'volume' : 'volumeHigh';
      if (muteBtn.getAttribute('data-icon-name') !== iconName) {
        muteBtn.setAttribute('data-icon-name', iconName);
        muteBtn.innerHTML = ICONS[iconName];
      }
      muteBtn.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
      muteBtn.title = muted ? 'Unmute' : 'Mute';
      muteBtn.setAttribute('aria-pressed', String(muted));
      muteBtn.classList.toggle('is-on', muted);
    }
  }

  function refreshPanels() {
    if (!bar.root || !bar.root.isConnected) return;
    var panel = 'none';
    var curPath = '';
    try {
      panel = (LastWave.window && LastWave.window.getRightPanel && LastWave.window.getRightPanel()) || 'none';
    } catch (_) {}
    try {
      curPath = (LastWave.nav && LastWave.nav.getPath && LastWave.nav.getPath()) || '';
    } catch (_) {}
    var onNp = curPath === '/now-playing' || !!document.querySelector('[data-lw="now-playing"]');
    var btns = bar.root.querySelectorAll('[data-toon="queue-panel"], [data-toon="eq-panel"], [data-toon="lyrics-panel"]');
    for (var i = 0; i < btns.length; i++) {
      var act = btns[i].getAttribute('data-toon');
      var on = act === 'lyrics-panel' ? onNp : panel === (act === 'queue-panel' ? 'queue' : 'eq');
      if (btns[i].classList.contains('is-on') !== on) {
        btns[i].classList.toggle('is-on', on);
        btns[i].setAttribute('aria-pressed', String(on));
      }
    }
  }

  /* --------------------------------------------------------------------------
     Component: film-strip player bar
     -------------------------------------------------------------------------- */
  function barMarkup() {
    return (
      '<div class="toon-bar" role="region" aria-label="Saturday Toon player bar">' +
      '<div class="toon-bar-left">' +
      '<button type="button" class="toon-bar-puck" data-toon-nav="/now-playing" aria-label="Open Now Playing" title="Open Now Playing">' +
      reelSvg() +
      '<img class="toon-bar-art toon-art" alt="" draggable="false" hidden>' +
      '<span class="toon-bar-puck-ico">' + ICONS.album + '</span>' +
      '</button>' +
      '<div class="toon-bar-meta">' +
      '<button type="button" class="toon-bar-title" data-toon-nav="/now-playing" title="Open Now Playing">Not Playing</button>' +
      '<span class="toon-bar-artist">Saturday Toon</span>' +
      '</div>' +
      '</div>' +
      '<div class="toon-bar-center">' +
      '<div class="toon-bar-transport">' +
      '<button type="button" class="toon-tbtn" data-toon="shuffle" aria-label="Shuffle off" title="Shuffle: off" aria-pressed="false">' + ICONS.shuffle + '</button>' +
      '<button type="button" class="toon-tbtn" data-toon="prev" aria-label="Previous" title="Previous">' + ICONS.prev + '</button>' +
      '<button type="button" class="toon-tbtn toon-tbtn--play" data-toon="play" data-icon-only aria-label="Play" title="Play">' + ICONS.play + '</button>' +
      '<button type="button" class="toon-tbtn" data-toon="next" aria-label="Next" title="Next">' + ICONS.next + '</button>' +
      '<button type="button" class="toon-tbtn" data-toon="repeat" aria-label="Repeat off" title="Repeat: off" aria-pressed="false">' + ICONS.repeat + '</button>' +
      '<button type="button" class="toon-tbtn" data-toon="like" aria-label="Like track" title="Like track" aria-pressed="false">' + ICONS.heart + '</button>' +
      '</div>' +
      scrubMarkup('Seek track position') +
      '</div>' +
      '<div class="toon-bar-right">' +
      '<canvas class="toon-bar-eq" data-toon="eq-canvas" aria-hidden="true"></canvas>' +
      '<div class="toon-bar-vol">' +
      '<button type="button" class="toon-tbtn" data-toon="mute" aria-label="Mute" title="Mute" aria-pressed="false">' + ICONS.volume + '</button>' +
      '<input class="toon-vol-input" type="range" min="0" max="100" step="1" value="80" aria-label="Volume">' +
      '</div>' +
      '<div class="toon-bar-panels">' +
      '<button type="button" class="toon-round-btn toon-panel-btn" data-toon="lyrics-panel" aria-label="Lyrics and Now Playing" title="Lyrics / Now Playing" aria-pressed="false">' + ICONS.lyrics + '</button>' +
      '<button type="button" class="toon-round-btn toon-panel-btn" data-toon="queue-panel" aria-label="Queue panel" title="Queue" aria-pressed="false">' + ICONS.queue + '</button>' +
      '<button type="button" class="toon-round-btn toon-panel-btn toon-panel-eq" data-toon="eq-panel" aria-label="Equalizer panel" title="Equalizer" aria-pressed="false">' + ICONS.eq + '</button>' +
      '<button type="button" class="toon-round-btn toon-panel-btn toon-panel-mini" data-toon="mini" aria-label="Mini player" title="Mini player">' + ICONS.miniPlayer + '</button>' +
      '</div>' +
      '</div>' +
      '</div>'
    );
  }

  function buildBar(container) {
    container.innerHTML = '';
    var el = htmlEl(barMarkup());
    container.appendChild(el);
    bar.root = el;
    bar.scrub = makeScrub(el);
    wireActions(el);
    bindActionsDirect(el);

    var offEq = addEqTarget(el.querySelector('[data-toon="eq-canvas"]'), 16, null);

    var volInput = el.querySelector('.toon-vol-input');
    if (volInput) {
      volInput.addEventListener('input', function () {
        var v = clamp01((Number(volInput.value) || 0) / 100);
        try {
          if (LastWave && LastWave.player) {
            if (v > 0 && LastWave.player.isMuted && LastWave.player.isMuted() && LastWave.player.toggleMute) {
              LastWave.player.toggleMute();
            }
            if (LastWave.player.setVolume) LastWave.player.setVolume(v);
          }
        } catch (_) {}
        refreshVolume();
      });
    }

    barPart.syncTrack(currentTrack);
    barPart.syncState();
    barPart.syncProgress(lastPos, lastDur);
    refreshPanels();
    refreshVolume();

    return function () {
      try {
        offEq();
      } catch (_) {}
      if (bar.root === el) {
        bar.root = null;
        bar.scrub = null;
      }
      if (el.parentNode) el.parentNode.removeChild(el);
      container.innerHTML = '';
    };
  }

  /* --------------------------------------------------------------------------
     Component: Home stage (Toon-O-Vision TV card; no queue or equalizer)
     -------------------------------------------------------------------------- */
  function buildHome() {
    return htmlEl(
      '<section class="toon-home" aria-label="Saturday Toon stage">' +
      '<header class="toon-home-top toon-anim">' +
      '<div class="toon-home-titles">' +
      '<div class="toon-cover-line">' +
      '<span class="toon-kicker"><span class="toon-blip"></span>WEEKLY FUNNIES · ISSUE #94</span>' +
      '<span class="toon-cover-date">SATURDAY MORNING EDITION</span>' +
      '</div>' +
      '<h1 class="toon-home-title">Saturday Toon<span class="toon-title-star" aria-hidden="true">★</span><span class="toon-cover-price" aria-hidden="true">10¢</span>' + squiggleSvg() + '</h1>' +
      '<p class="toon-cover-dek">All cartoons. All ink. All morning.</p>' +
      '</div>' +
      '<nav class="toon-nav" aria-label="Quick links">' +
      navBtn('/app/saturday-toon', 'Toon Stage', TOON_TV) +
      navBtn('/now-playing', 'Now Playing', ICONS.music) +
      navBtn('/library', 'Library', ICONS.library) +
      navBtn('/liked', 'Liked Songs', ICONS.heart) +
      navBtn('/stats', 'Stats', ICONS.stats) +
      '</nav>' +
      '</header>' +
      tickerMarkup() +
      '<div class="toon-home-grid">' +
      '<div class="toon-hero toon-anim">' +
      stagePropWrapMarkup() +
      '<div class="toon-hero-info">' +
      '<div class="toon-hero-tags"><span class="toon-stamp">NOW SHOWING</span><span class="toon-ep" data-toon="ep">EP. 00</span>' + propSwitchMarkup() + '</div>' +
      '<h2 class="toon-hero-title" data-toon="title">Nothing on air</h2>' +
      '<p class="toon-hero-artist" data-toon="artist">Pick a track and tune in.</p>' +
      chipRowMarkup() +
      scrubMarkup('Seek track position') +
      '<div class="toon-hero-actions">' +
      playBigMarkup() +
      '<button type="button" class="toon-round-btn" data-toon="prev" aria-label="Previous" title="Previous">' + ICONS.prev + '</button>' +
      '<button type="button" class="toon-round-btn" data-toon="next" aria-label="Next" title="Next">' + ICONS.next + '</button>' +
      '<button type="button" class="toon-round-btn" data-toon="like" aria-label="Like track" title="Like track" aria-pressed="false">' + ICONS.heart + '</button>' +
      '<button type="button" class="toon-round-btn" data-toon="shuffle" aria-label="Shuffle off" title="Shuffle: off" aria-pressed="false">' + ICONS.shuffle + '</button>' +
      '<button type="button" class="toon-link-btn" data-toon-nav="/app/saturday-toon">Full stage ' + ICONS.arrowRight + '</button>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '</section>'
    );
  }

  function ensureHomeStage() {
    if (disposed) return;
    var home = document.querySelector('[data-lw="home-page"]');
    if (!home) return;
    if (homeStage && homeStage.parentNode === home) return;

    if (!homeStage) {
      homeStage = buildHome();
      homeScrub = makeScrub(homeStage);
      wireActions(homeStage);
      wireFlipProp(homeStage);
    } else if (!homeStage.dataset || !homeStage.dataset.toonWired) {
      wireActions(homeStage);
      if (homeStage.dataset) homeStage.dataset.toonWired = '1';
    }

    if (homeStage.dataset) homeStage.dataset.toonWired = '1';

    /* Direct click binding on all home controls (more reliable than delegation). */
    bindActionsDirect(homeStage);

    home.insertBefore(homeStage, home.firstChild);
    applyPrefs();
    homePart.syncTrack(currentTrack);
    syncTransport(homeStage, playing);
    if (homeScrub) homeScrub.set(lastPos, lastDur);
    updateEpLabel(homeStage);
    renderFlipSideList(homeStage);
  }

  /* --------------------------------------------------------------------------
     Component: Toon Stage page (/app/saturday-toon)
     -------------------------------------------------------------------------- */
  function buildStudio() {
    return htmlEl(
      '<div class="toon-studio">' +
      '<header class="toon-home-top toon-anim">' +
      '<div class="toon-home-titles">' +
      '<div class="toon-cover-line">' +
      '<span class="toon-kicker"><span class="toon-blip"></span>STUDIO 94 · LIVE BROADCAST</span>' +
      '<span class="toon-cover-date">TOON STAGE · BIG SCREEN</span>' +
      '</div>' +
      '<h1 class="toon-home-title">The Big Screen<span class="toon-title-star" aria-hidden="true">★</span><span class="toon-cover-price toon-cover-price--live" aria-hidden="true">LIVE</span>' + squiggleSvg() + '</h1>' +
      '<p class="toon-cover-dek">One screen. One queue. All ink.</p>' +
      '</div>' +
      '<nav class="toon-nav" aria-label="Quick links">' +
      navBtn('/home', 'Home', ICONS.home) +
      navBtn('/now-playing', 'Now Playing', ICONS.music) +
      navBtn('/library', 'Library', ICONS.library) +
      navBtn('/liked', 'Liked Songs', ICONS.heart) +
      navBtn('/stats', 'Stats', ICONS.stats) +
      '<button type="button" class="toon-nav-btn" data-toon="studio-settings" aria-label="Picture settings" title="Picture settings">' + ICONS.settings + '</button>' +
      '</nav>' +
      '</header>' +
      tickerMarkup() +
      '<div class="toon-studio-grid">' +
      '<section class="toon-panel toon-studio-tvcard toon-anim" aria-label="Big screen">' +
      '<div class="toon-panel-head"><h2 class="toon-panel-title">' + TOON_TV + ' BROADCAST DECK</h2>' + propSwitchMarkup() + '</div>' +
      stagePropWrapMarkup() +
      scrubMarkup('Seek track position') +
      '<div class="toon-hero-actions toon-studio-transport">' +
      '<button type="button" class="toon-round-btn" data-toon="prev" aria-label="Previous" title="Previous">' + ICONS.prev + '</button>' +
      playBigMarkup() +
      '<button type="button" class="toon-round-btn" data-toon="next" aria-label="Next" title="Next">' + ICONS.next + '</button>' +
      '<button type="button" class="toon-round-btn" data-toon="like" aria-label="Like track" title="Like track" aria-pressed="false">' + ICONS.heart + '</button>' +
      '<button type="button" class="toon-round-btn" data-toon="shuffle" aria-label="Shuffle off" title="Shuffle: off" aria-pressed="false">' + ICONS.shuffle + '</button>' +
      '<button type="button" class="toon-round-btn" data-toon="repeat" aria-label="Repeat off" title="Repeat: off" aria-pressed="false">' + ICONS.repeat + '</button>' +
      '<button type="button" class="toon-link-btn" data-toon-nav="/now-playing">Lyrics screen ' + ICONS.arrowRight + '</button>' +
      '</div>' +
      '</section>' +
      '<div class="toon-studio-side">' +
      '<section class="toon-panel toon-studio-now toon-anim" aria-label="Now showing">' +
      '<div class="toon-panel-head">' +
      '<h2 class="toon-panel-title">' + ICONS.album + ' NOW SHOWING</h2>' +
      '<span class="toon-ticket" data-toon="ep">EP. 00</span>' +
      '</div>' +
      '<h2 class="toon-hero-title" data-toon="title">Nothing on air</h2>' +
      '<p class="toon-hero-artist" data-toon="artist">Pick a track and tune in.</p>' +
      chipRowMarkup() +
      '</section>' +
      eqPanelMarkup('STAGE EQ', 'Stage ink equalizer', true) +
      '</div>' +
      '</div>' +
      '<div class="toon-studio-settings-backdrop" data-toon="studio-settings-backdrop"></div>' +
      '<aside class="toon-studio-settings-panel" data-toon="studio-settings-panel" aria-hidden="true">' +
      '<div class="toon-studio-settings-head">' +
      '<h2 class="toon-panel-title">' + ICONS.settings + ' PICTURE SETTINGS</h2>' +
      '<button type="button" class="toon-round-btn" data-toon="studio-settings-close" aria-label="Close settings" title="Close settings">' + ICONS.close + '</button>' +
      '</div>' +
      '<div class="toon-switch-list">' +
      switchRow('wiggle', 'Line boil', 'Wobbly lines and floating doodles') +
      switchRow('grain', 'Film grain', 'Moving paper noise') +
      switchRow('wall', 'Doodle wallpaper', 'Hand-inked cartoon doodles behind the app') +
      switchRow('cursor', 'Ink cursors', 'Hand-drawn arrow, pointing glove and ink text cursor') +
      switchRow('inkArt', 'Ink-only artwork', 'Show covers in black and white') +
      '</div>' +
      '</aside>' +
      '<section class="toon-panel toon-studio-queue toon-anim" aria-label="The queue">' +
      '<div class="toon-panel-head">' +
      '<h2 class="toon-panel-title">' + ICONS.queue + ' THE QUEUE</h2>' +
      '<span class="toon-ticket" data-toon="queue-count">0 IN QUEUE</span>' +
      '</div>' +
      '<div data-toon="queue-body"></div>' +
      '<div class="toon-panel-foot"><span>CLICK A ROW TO JUMP</span><span>ALL TRACKS · LIVE</span></div>' +
      '</section>' +
      '<p class="toon-studio-foot">TIP: Click the TV to play or pause. Drag the film strip to seek. Arrow keys seek by 5 seconds. Change paper stock from the Store theme variant chips.</p>' +
      '</div>'
    );
  }

  function registerStudio() {
    if (LastWave && LastWave.ui && LastWave.ui.registerCustomApp) {
      var off = LastWave.ui.registerCustomApp(
        {
          id: 'saturday-toon-stage',
          route: '/app/saturday-toon',
          title: 'Toon Stage',
          mount: function (container) {
            container.innerHTML = '';
            var rootEl = buildStudio();
            container.appendChild(rootEl);
            studio.root = rootEl;
            studio.scrub = makeScrub(rootEl);
            wireActions(rootEl);
            bindActionsDirect(rootEl);
            wireFlipProp(rootEl);
            var offEq = addEqTarget(rootEl.querySelector('[data-toon="eq-canvas"]'), 48, rootEl);
            applyPrefs();
            studioPart.syncTrack(currentTrack);
            studioPart.syncState();
            studioPart.syncProgress(lastPos, lastDur);
            studioPart.syncQueue();
            return function () {
              try {
                offEq();
              } catch (_) {}
              if (studio.root === rootEl) {
                studio.root = null;
                studio.scrub = null;
              }
              container.innerHTML = '';
            };
          }
        },
        pluginId
      );
      if (typeof off === 'function') cleanups.push(off);
    }
    if (LastWave && LastWave.ui && LastWave.ui.registerSidebarItem) {
      var offNav = LastWave.ui.registerSidebarItem(
        {
          id: 'saturday-toon-nav',
          label: 'Toon Stage',
          route: '/app/saturday-toon',
          icon: 'visualizer'
        },
        pluginId
      );
      if (typeof offNav === 'function') cleanups.push(offNav);
    }
  }

  /* --------------------------------------------------------------------------
     Now Playing: a comic splash page header injected into the app's stage.
     The app keeps its own synced lyrics; only a head and a caption are added.
     -------------------------------------------------------------------------- */
  var NP_CLASS = 'toon-np-article';

  function fillNowPlaying(box, force) {
    var t = currentTrack || readTrack() || {};
    var key = trackKey(t);
    if (!force && box.getAttribute('data-toon-np-key') === key) return;
    box.setAttribute('data-toon-np-key', key);

    var head = box.querySelector('.toon-np-head');
    if (head) {
      var prevKey = head.getAttribute('data-np-key') || '';
      if (prevKey && prevKey !== key && !reducedMotion() && !perfMode()) {
        head.classList.remove('is-changing');
        void head.offsetWidth;
        head.classList.add('is-changing');
        later(function () {
          if (head) head.classList.remove('is-changing');
        }, 520);
      }
      head.setAttribute('data-np-key', key);
    }
    var q = function (c) {
      return box.querySelector('.' + c);
    };
    setText(q('toon-np-title'), t.title || 'Between cartoons');
    setText(
      q('toon-np-deck'),
      t.artist
        ? t.artist + (t.album && t.album !== t.title ? ' · from ' + t.album : '') + ' — in full colour on this page.'
        : 'The set is warming up.'
    );
    setText(q('toon-np-by'), t.artist ? 'Starring ' + t.artist : '');
    setText(q('toon-np-run'), t.durationSec > 0 ? 'Running time ' + fmtTime(t.durationSec) : '');
    setText(q('toon-np-date'), new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }));
    setText(q('toon-np-cap'), t.title ? 'Cover art: ' + (t.album || t.title) + (t.artist ? ' — ' + t.artist : '') + '.' : '');
    syncNowPlayingLike();
  }

  function syncNowPlayingLike() {
    var btns = document.querySelectorAll('.toon-np-like');
    if (!btns.length) return;
    var t = currentTrack || readTrack();
    var liked = false;
    try {
      liked = !!(t && LastWave.library && LastWave.library.isLiked && LastWave.library.isLiked(t.id));
    } catch (_) {}
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      b.classList.toggle('is-liked', liked);
      b.setAttribute('aria-pressed', String(liked));
      b.disabled = !t;
      b.setAttribute('aria-label', liked ? 'Remove from liked' : 'Like track');
      b.title = liked ? 'Liked' : 'Like track';
      setText(b.querySelector('[data-toon="like-label"]'), liked ? 'LIKED' : 'LIKE');
    }
  }

  function dropNowPlaying(box) {
    box.classList.remove(NP_CLASS, 'toon-np-bleed', 'toon-np-min');
    box.removeAttribute('data-toon-np-key');
    var nodes = box.querySelectorAll(':scope > .toon-np-head, :scope > .toon-np-cap');
    for (var i = 0; i < nodes.length; i++) nodes[i].remove();
  }

  function ensureNowPlaying(forceFill) {
    if (disposed) return;
    var np = document.querySelector('[data-lw="now-playing"]');
    var hasImm = !!document.querySelector('[data-lw="immersive-player-dock"]');
    if (root.classList.contains('toon-np-immersive') !== hasImm) {
      root.classList.toggle('toon-np-immersive', hasImm);
    }
    var box = np ? np.querySelector(':scope > .relative.h-full.w-full.overflow-hidden') : null;
    if (!box) return;
    var bleed = !!box.querySelector(':scope > .absolute.top-0.right-0.bottom-0');
    var min = !bleed && !!box.querySelector(':scope > .relative.z-10.flex');
    if (!bleed && !min) {
      if (box.classList.contains(NP_CLASS)) dropNowPlaying(box);
      return;
    }
    if (box.classList.contains('toon-np-bleed') !== bleed) box.classList.toggle('toon-np-bleed', bleed);
    if (box.classList.contains('toon-np-min') !== min) box.classList.toggle('toon-np-min', min);
    var created = false;
    if (!box.querySelector(':scope > .toon-np-head')) {
      box.classList.add(NP_CLASS);
      var head = document.createElement('header');
      head.className = 'toon-np-head';
      head.innerHTML =
        '<button type="button" class="toon-np-like" data-toon="like" aria-label="Like track" title="Like track" aria-pressed="false">' + ICONS.heart + '<span data-toon="like-label">LIKE</span></button>' +
        '<span class="toon-np-kicker">Saturday Morning Funnies · Now Playing<span class="toon-np-onair" aria-hidden="true"><i></i>ON AIR</span></span>' +
        '<h1 class="toon-np-title"></h1>' +
        '<p class="toon-np-deck"></p>' +
        '<div class="toon-np-byline"><span class="toon-np-by"></span><span class="toon-np-run"></span><span class="toon-np-date"></span></div>';
      wireActions(head);
      bindActionsDirect(head);
      var cap = document.createElement('p');
      cap.className = 'toon-np-cap';
      box.appendChild(head);
      box.appendChild(cap);
      created = true;
    }
    fillNowPlaying(box, !!(created || forceFill));
  }

  /* --------------------------------------------------------------------------
     Component: settings card (injected into [data-lw="settings-page"])
     -------------------------------------------------------------------------- */
  function buildSettingsCard() {
    return htmlEl(
      '<section class="toon-settings-card" aria-label="Saturday Toon options">' +
      '<div class="toon-settings-intro">' +
      '<h2 class="toon-settings-title">' + TOON_TV + ' SATURDAY TOON</h2>' +
      '<p class="toon-settings-note">Paper stock, line boil, film grain, doodle wallpaper, ink cursors and ink-only artwork. Pick another paper stock from the Store theme variants.</p>' +
      '<div class="toon-settings-actions">' +
      '<button type="button" class="toon-btn toon-btn--ink" data-toon-nav="/app/saturday-toon">' + TOON_TV + ' Open Toon Stage</button>' +
      '<button type="button" class="toon-btn" data-toon-nav="/home">' + ICONS.home + ' Toon Home</button>' +
      '</div>' +
      '</div>' +
      '<div class="toon-switch-list">' +
      switchRow('wiggle', 'Line boil', 'Wobbly lines and floating doodles') +
      switchRow('grain', 'Film grain', 'Moving paper noise') +
      switchRow('wall', 'Doodle wallpaper', 'Hand-inked cartoon doodles behind the app') +
      switchRow('cursor', 'Ink cursors', 'Hand-drawn arrow, pointing glove and ink text cursor') +
      switchRow('inkArt', 'Ink-only artwork', 'Show covers in black and white') +
      '</div>' +
      '</section>'
    );
  }

  function ensureSettingsCard() {
    if (disposed) return;
    var page = document.querySelector('[data-lw="settings-page"]');
    if (!page) return;
    if (settingsEl && settingsEl.parentNode === page) return;

    if (!settingsEl) {
      settingsEl = buildSettingsCard();
      wireActions(settingsEl);
      bindActionsDirect(settingsEl);
    }
    if (settingsEl.parentNode) settingsEl.parentNode.removeChild(settingsEl);

    var anchor = page.firstElementChild || null;
    var kids = page.children;
    for (var i = 0; i < kids.length && i < 4; i++) {
      var k = kids[i];
      if (k === settingsEl) continue;
      if (k.matches && (k.matches('header, .page-head') || /^H[12]$/.test(k.tagName))) {
        anchor = k.nextElementSibling;
        break;
      }
    }
    page.insertBefore(settingsEl, anchor);
    applyPrefs();
  }

  /* --------------------------------------------------------------------------
     Parts registry: one sync interface for every live component
     -------------------------------------------------------------------------- */
  var barPart = {
    root: function () {
      return bar.root;
    },
    syncTrack: function (t) {
      var r = bar.root;
      if (!r) return;
      var k = trackKey(t);
      var prev = r.getAttribute('data-bar-track') || '';
      if (prev && prev !== k && !reducedMotion() && !perfMode()) {
        r.classList.remove('is-changing');
        void r.offsetWidth;
        r.classList.add('is-changing');
        later(function () {
          if (r) r.classList.remove('is-changing');
        }, 540);
      }
      r.setAttribute('data-bar-track', k);
      setText(r.querySelector('.toon-bar-title'), t ? t.title || 'Untitled' : 'Not Playing');
      setText(r.querySelector('.toon-bar-artist'), t ? artistLine(t) : 'Saturday Toon');
      var art = r.querySelector('.toon-bar-art');
      var ico = r.querySelector('.toon-bar-puck-ico');
      var url = t ? t.artworkUrl || '' : '';
      if (art) {
        if (url) {
          if (art.getAttribute('src') !== url) art.src = url;
          art.hidden = false;
          if (ico) ico.style.display = 'none';
        } else {
          art.removeAttribute('src');
          art.hidden = true;
          if (ico) ico.style.display = '';
        }
      }
    },
    syncState: function () {
      if (!bar.root) return;
      syncTransport(bar.root, playing);
      bar.root.classList.toggle('is-buffering', buffering);
      bar.root.setAttribute('aria-busy', String(buffering));
    },
    syncProgress: function () {
      if (bar.scrub) bar.scrub.set(lastPos, lastDur);
      refreshVolume();
    },
    syncScrub: function (pos, dur) {
      if (bar.scrub) bar.scrub.set(pos, dur);
    }
  };

  var homePart = {
    root: function () {
      return homeStage;
    },
    syncTrack: function (t) {
      if (homeStage) syncMediaRoot(homeStage, t, true);
    },
    syncState: function () {
      if (!homeStage) return;
      syncTransport(homeStage, playing);
    },
    syncProgress: function () {
      if (homeScrub) homeScrub.set(lastPos, lastDur);
    },
    syncScrub: function (pos, dur) {
      if (homeScrub) homeScrub.set(pos, dur);
    },
    syncQueue: function () {
      if (homeStage) {
        updateEpLabel(homeStage);
        renderFlipSideList(homeStage);
      }
    },
    syncSwatches: function (pal) {
      if (homeStage) syncFlipSwatches(homeStage, pal);
    }
  };

  var studioPart = {
    root: function () {
      return studio.root;
    },
    syncTrack: function (t) {
      if (studio.root) syncMediaRoot(studio.root, t, true);
    },
    syncState: function () {
      if (!studio.root) return;
      syncTransport(studio.root, playing);
      updateEqNote(studio.root);
    },
    syncProgress: function () {
      if (studio.scrub) studio.scrub.set(lastPos, lastDur);
    },
    syncScrub: function (pos, dur) {
      if (studio.scrub) studio.scrub.set(pos, dur);
    },
    syncQueue: function () {
      if (studio.root) {
        renderQueueFor(studio.root, studio.root.querySelector('[data-toon="queue-body"]'), true);
        renderFlipSideList(studio.root);
      }
    },
    syncSwatches: function (pal) {
      if (studio.root) syncFlipSwatches(studio.root, pal);
    }
  };

  var miniPart = {
    root: function () {
      return mini.root;
    },
    syncTrack: function (t) {
      var r = mini.root;
      if (!r) return;
      setText(r.querySelector('[data-toon="title"]'), t ? t.title || 'Untitled' : 'No track playing');
      setText(r.querySelector('[data-toon="artist"]'), t ? artistLine(t) : 'Saturday Toon');
      var art = r.querySelector('.toon-mini-art-img');
      var ico = r.querySelector('.toon-mini-art-ico');
      var url = t ? t.artworkUrl || '' : '';
      if (art) {
        if (url) {
          if (art.getAttribute('src') !== url) art.src = url;
          art.hidden = false;
          if (ico) ico.style.display = 'none';
        } else {
          art.removeAttribute('src');
          art.hidden = true;
          if (ico) ico.style.display = '';
        }
      }
    },
    syncState: function () {
      if (mini.root) syncTransport(mini.root, playing);
    },
    syncScrub: function (pos, dur) {
      if (mini.scrub) mini.scrub.set(pos, dur);
    },
    syncProgress: function () {
      if (mini.scrub) mini.scrub.set(lastPos, lastDur);
      var r = mini.root;
      if (!r) return;
      var lyricEl = r.querySelector('[data-toon="mini-lyric"]');
      if (lyricEl) {
        var txt = readNativeLyric();
        setText(lyricEl, txt);
        lyricEl.hidden = !txt;
        if (txt) lyricEl.title = txt;
      }
    }
  };

  var parts = [barPart, homePart, studioPart, miniPart];

  function eachPart(method, arg) {
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (!part || typeof part[method] !== 'function') continue;
      try {
        var r = part.root ? part.root() : null;
        if (r && r.isConnected) part[method](arg);
      } catch (_) {}
    }
  }

  function refreshTrack(t) {
    currentTrack = t || null;
    sampleTrackTint(currentTrack, false);
    eachPart('syncTrack', currentTrack);
  }

  function refreshState() {
    playing = readPlaying();
    if (playing) loadHoldUntil = 0;
    buffering = !playing && (readBuffering() || Date.now() < loadHoldUntil);
    document.body.classList.toggle('toon-is-playing', playing);
    document.body.classList.toggle('toon-is-buffering', buffering);
    eachPart('syncState');
    syncNowPlayingLike();
  }

  function refreshProgress() {
    eachPart('syncProgress');
    refreshPanels();
  }

  function refreshQueue() {
    try {
      if (LastWave && LastWave.player && LastWave.player.getQueue) {
        var q = LastWave.player.getQueue();
        if (Array.isArray(q)) queueCache = q;
      }
    } catch (_) {}
    eachPart('syncQueue');
  }

  /* --------------------------------------------------------------------------
     Events, polling fallback, observers
     -------------------------------------------------------------------------- */
  function subscribe(ev, fn) {
    try {
      if (LastWave && LastWave.events && LastWave.events.on) {
        var off = LastWave.events.on(ev, function (payload) {
          if (disposed) return;
          try {
            fn(payload);
          } catch (_) {}
        });
        if (typeof off === 'function') unsubs.push(off);
      }
    } catch (_) {}
  }

  /* Native play commands outside the theme's own cards (app shelves, track rows, key keys,
     media keys, mini window buttons): arm the loader before the app starts loading. */
  function onGlobalPlayClick(e) {
    if (disposed || (e && e.button > 0)) return;
    var t = e && e.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-lw="track-row"]')) {
      armLoading(2200);
      return;
    }
    var ctl = t.closest('button, [role="button"], a');
    if (!ctl) return;
    if (ctl.closest('.toon-home, .toon-studio, .toon-bar, .toon-mini, .toon-settings-card')) return;
    var label = ((ctl.getAttribute('aria-label') || '') + ' ' + (ctl.getAttribute('title') || '')).toLowerCase().trim();
    if (!label) label = (ctl.textContent || '').toLowerCase().trim().slice(0, 48);
    if (!label) return;
    if ((/(next|previous|prev)\b/.test(label) && /(track|song|channel)/.test(label)) || /^(next|previous|prev)( track| song)?$/.test(label)) {
      armLoading(1800);
      return;
    }
    if (/\b(resume|play all|shuffle play)\b/.test(label)) {
      armLoading(2200);
      return;
    }
    if (/\bplay\b/.test(label) && !/play ?(next|last|queue)/.test(label) && !/playlist/.test(label)) {
      armLoading(2200);
    }
  }

  function onGlobalPlayKey(e) {
    if (disposed || !e || e.defaultPrevented) return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.code === 'Space' || e.key === ' ' || e.key === 'MediaPlayPause') {
      if (!readPlaying()) armLoading(2200);
    } else if (e.key === 'MediaTrackNext' || e.key === 'MediaTrackPrevious') {
      armLoading(1800);
    }
  }

  function bootEvents() {
    try {
      document.addEventListener('click', onGlobalPlayClick, true);
      document.addEventListener('keydown', onGlobalPlayKey, true);
      cleanups.push(function () {
        try {
          document.removeEventListener('click', onGlobalPlayClick, true);
          document.removeEventListener('keydown', onGlobalPlayKey, true);
        } catch (_) {}
      });
    } catch (_) {}

    subscribe('trackChange', function (track) {
      var next = track || readTrack();
      if (next && trackKey(next) !== trackKey(currentTrack) && !readPlaying()) {
        loadHoldUntil = Math.max(loadHoldUntil, Date.now() + 1800);
      }
      lastPos = 0;
      lastDur = 0;
      posAt = performance.now();
      refreshTrack(next);
      refreshState();
      refreshQueue();
      refreshProgress();
      ensureNowPlaying(true);
    });
    subscribe('playState', function () {
      refreshState();
    });
    subscribe('progress', function (ev) {
      if (!ev) return;
      var pos = ev.positionSec != null ? ev.positionSec : ev.position;
      var dur = ev.durationSec != null ? ev.durationSec : ev.duration;
      if (pos != null) {
        lastPos = Math.max(0, Number(pos) || 0);
        posAt = performance.now();
      }
      if (dur != null) lastDur = Math.max(0, Number(dur) || 0);
      refreshProgress();
    });
    subscribe('queueUpdate', function (q) {
      if (Array.isArray(q)) queueCache = q;
      refreshQueue();
    });
    try {
      if (LastWave && LastWave.theme && LastWave.theme.onVariantChange) {
        var offVariant = LastWave.theme.onVariantChange(function () {
          markEqDirty();
          ensureWallpaper(true);
        });
        if (typeof offVariant === 'function') unsubs.push(offVariant);
      }
    } catch (_) {}

    /* Pause heavy work while the page is scrolling. */
    try {
      var onScroll = function () {
        scrolling = true;
        document.body.classList.add('toon-scrolling');
        if (scrollTimer) clearTimeout(scrollTimer);
        scrollTimer = setTimeout(function () {
          scrolling = false;
          document.body.classList.remove('toon-scrolling');
        }, 180);
      };
      window.addEventListener('scroll', onScroll, { passive: true, capture: true });
      cleanups.push(function () {
        try { window.removeEventListener('scroll', onScroll, { capture: true }); } catch (_) {}
      });
    } catch (_) {}
  }

  var ticks = 0;
  function tick() {
    if (disposed || document.hidden) return;
    if (scrolling) return;
    ticks++;
    try {
      var t = readTrack();
      if (trackKey(t) !== trackKey(currentTrack)) {
        if (t && !readPlaying()) loadHoldUntil = Math.max(loadHoldUntil, Date.now() + 1600);
        lastPos = 0;
        lastDur = 0;
        posAt = performance.now();
        refreshTrack(t);
        refreshState();
        refreshQueue();
      }
      var p = readPlaying();
      var b = p ? false : readBuffering() || Date.now() < loadHoldUntil;
      if (p !== playing || b !== buffering) {
        if (p) loadHoldUntil = 0;
        playing = p;
        buffering = b;
        document.body.classList.toggle('toon-is-playing', playing);
        document.body.classList.toggle('toon-is-buffering', buffering);
        eachPart('syncState');
      }
      var pos = readPos();
      var dur = readDur();
      if (pos !== lastPos || dur !== lastDur) {
        lastPos = pos;
        lastDur = dur;
        posAt = performance.now();
        refreshProgress();
      } else if (ticks % 5 === 0) {
        refreshPanels();
        refreshVolume();
      }
      ensureHomeStage();
      ensureSettingsCard();
      ensureNowPlaying();
      if (ticks % 2 === 0) syncMiniPresence();
    } catch (_) {}
  }

  /* Dusk-inspired smooth horizontal mouse-wheel scroll on the top comic strip */
  var navWheelEl = null;
  var navWheelFn = null;
  function detachNavWheel() {
    if (navWheelEl && navWheelFn) {
      try { navWheelEl.removeEventListener('wheel', navWheelFn); } catch (_) {}
    }
    navWheelEl = null;
    navWheelFn = null;
  }
  function ensureNavWheel() {
    if (disposed) return;
    var sb = document.querySelector('[data-lw="sidebar"]');
    if (!sb) return;
    if (navWheelEl === sb && sb.isConnected) return;
    detachNavWheel();
    navWheelEl = sb;
    navWheelFn = function (e) {
      var scroller = sb.querySelector('.rail-scroll') || sb.querySelector('.rail-nav') || sb;
      if (!scroller || scroller.scrollWidth <= scroller.clientWidth + 1) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      scroller.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    sb.addEventListener('wheel', navWheelFn, { passive: false });
  }

  var shellScanRaf = 0;
  function bootObservers() {
    ensureNavWheel();
    /* App route DOM changes: coalesce via rAF so Svelte renders and karaoke ticks never spin */
    try {
      var target = document.querySelector('[data-lw="main-stage"]') || document.body;
      var shellObs = new MutationObserver(function () {
        if (disposed || shellScanRaf) return;
        shellScanRaf = requestAnimationFrame(function () {
          shellScanRaf = 0;
          if (disposed || scrolling) return;
          ensureHomeStage();
          ensureSettingsCard();
          ensureNowPlaying(false);
          ensureNavWheel();
          refreshPanels();
        });
      });
      shellObs.observe(target, { childList: true, subtree: true });
      observers.push(shellObs);
    } catch (_) {}

    /* Mini player window opens/closes */
    try {
      var miniObs = new MutationObserver(function () {
        scheduleMiniSync();
      });
      miniObs.observe(document.body, { childList: true });
      observers.push(miniObs);
    } catch (_) {}

    /* Variant + performance switches redraw the static canvases */
    try {
      var attrObs = new MutationObserver(function () {
        if (disposed) return;
        markEqDirty();
        ensureWallpaper();
      });
      attrObs.observe(root, {
        attributes: true,
        attributeFilter: ['data-lw-theme-variant', 'data-performance']
      });
      observers.push(attrObs);
    } catch (_) {}

    /* Resize + reduced-motion changes redraw the static canvases */
    function onViewportChange() {
      if (!disposed) markEqDirty();
    }
    try {
      window.addEventListener('resize', onViewportChange, { passive: true });
    } catch (_) {
      window.addEventListener('resize', onViewportChange, false);
    }
    cleanups.push(function () {
      try {
        window.removeEventListener('resize', onViewportChange);
      } catch (_) {}
    });

    try {
      if (window.matchMedia) {
        var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        if (mq) {
          var handler = function () {
            markEqDirty();
          };
          if (mq.addEventListener) {
            mq.addEventListener('change', handler);
            mqRemove = function () {
              mq.removeEventListener('change', handler);
            };
          } else if (mq.addListener) {
            mq.addListener(handler);
            mqRemove = function () {
              mq.removeListener(handler);
            };
          }
        }
      }
    } catch (_) {}
  }

  /* --------------------------------------------------------------------------
     Registration + boot
     -------------------------------------------------------------------------- */
  function registerIcons() {
    if (!LastWave || !LastWave.ui || !LastWave.ui.registerIconPack) return;
    var off = LastWave.ui.registerIconPack(ICONS, pluginId);
    if (typeof off === 'function') cleanups.push(off);
  }

  function registerBar() {
    if (!LastWave || !LastWave.ui || !LastWave.ui.registerPlayerBar) return;
    var off = LastWave.ui.registerPlayerBar(
      {
        id: 'saturday-toon-bar',
        mount: function (container) {
          return buildBar(container);
        }
      },
      pluginId
    );
    if (typeof off === 'function') cleanups.push(off);
  }

  function hydrate() {
    currentTrack = readTrack();
    playing = readPlaying();
    lastPos = readPos();
    lastDur = readDur();
    posAt = performance.now();
    document.body.classList.toggle('toon-is-playing', playing);
    applyPrefs();
    ensureWallpaper(true);
    ensureHomeStage();
    ensureSettingsCard();
    ensureNowPlaying();
    refreshTrack(currentTrack);
    refreshState();
    refreshQueue();
    refreshProgress();
    syncMiniPresence();
  }

  try {
    registerIcons();
  } catch (err) {
    console.warn('[saturday-toon] icon pack failed:', err);
  }
  try {
    registerBar();
  } catch (err) {
    console.warn('[saturday-toon] player bar failed:', err);
  }
  try {
    registerStudio();
  } catch (err) {
    console.warn('[saturday-toon] studio page failed:', err);
  }

  bootEvents();
  try {
    bootObservers();
  } catch (_) {}

  /* Spectrum subscription */
  try {
    if (LastWave && LastWave.player && LastWave.player.onSpectrum) {
      var offSpec = LastWave.player.onSpectrum(function (frame) {
        if (disposed || !frame) return;
        var bins = frame.bins || [];
        var bassSum = 0;
        var midSum = 0;
        var highSum = 0;
        for (var i = 0; i < 48; i++) {
          var raw = clamp01(bins[i] || 0);
          spectrum.bins[i] = raw;
          spectrum.smooth[i] = spectrum.smooth[i] * 0.55 + raw * 0.45;
          if (i < 8) bassSum += raw;
          else if (i < 26) midSum += raw;
          else highSum += raw;
        }
        spectrum.bass = spectrum.bass * 0.45 + (bassSum / 8) * 0.55;
        spectrum.mid = spectrum.mid * 0.45 + (midSum / 18) * 0.55;
        spectrum.high = spectrum.high * 0.45 + (highSum / 22) * 0.55;
        spectrum.rms = spectrum.rms * 0.45 + clamp01(frame.rms || 0) * 0.55;
        spectrum.lastAt = performance.now();
      });
      if (typeof offSpec === 'function') unsubs.push(offSpec);
    }
  } catch (_) {}

  rafId = requestAnimationFrame(eqFrame);
  intervals.push(setInterval(tick, 220));

  hydrate();

  /* --------------------------------------------------------------------------
     Teardown
     -------------------------------------------------------------------------- */
  return function cleanup() {
    disposed = true;
    var i;
    for (i = 0; i < observers.length; i++) {
      try {
        observers[i].disconnect();
      } catch (_) {}
    }
    observers.length = 0;
    for (i = 0; i < unsubs.length; i++) {
      try {
        if (typeof unsubs[i] === 'function') unsubs[i]();
      } catch (_) {}
    }
    unsubs.length = 0;
    for (i = 0; i < intervals.length; i++) {
      try {
        clearInterval(intervals[i]);
      } catch (_) {}
    }
    intervals.length = 0;
    for (i = 0; i < timeouts.length; i++) {
      try {
        clearTimeout(timeouts[i]);
      } catch (_) {}
    }
    timeouts.length = 0;
    if (rafId) {
      try {
        cancelAnimationFrame(rafId);
      } catch (_) {}
      rafId = 0;
    }
    if (miniSyncRaf) {
      try {
        cancelAnimationFrame(miniSyncRaf);
      } catch (_) {}
      miniSyncRaf = 0;
    }
    if (shellScanRaf) {
      try {
        cancelAnimationFrame(shellScanRaf);
      } catch (_) {}
      shellScanRaf = 0;
    }
    if (mqRemove) {
      try {
        mqRemove();
      } catch (_) {}
      mqRemove = null;
    }
    eqTargets.length = 0;
    try {
      unmountMini();
    } catch (_) {}
    try {
      if (homeStage && homeStage.parentNode) homeStage.parentNode.removeChild(homeStage);
    } catch (_) {}
    homeStage = null;
    homeScrub = null;
    try {
      if (settingsEl && settingsEl.parentNode) settingsEl.parentNode.removeChild(settingsEl);
    } catch (_) {}
    settingsEl = null;
    bar.root = null;
    bar.scrub = null;
    studio.root = null;
    studio.scrub = null;
    for (i = 0; i < cleanups.length; i++) {
      try {
        cleanups[i]();
      } catch (_) {}
    }
    cleanups.length = 0;
    try {
      document.body.classList.remove('toon-mini-custom');
      document.body.classList.remove('toon-is-playing');
    } catch (_) {}
    try {
      clearWallpaper();
    } catch (_) {}
    try {
      var npHeads = document.querySelectorAll('.toon-np-head, .toon-np-cap');
      for (i = 0; i < npHeads.length; i++) npHeads[i].remove();
      var npBoxes = document.querySelectorAll('.toon-np-article');
      for (i = 0; i < npBoxes.length; i++) npBoxes[i].classList.remove('toon-np-article', 'toon-np-bleed', 'toon-np-min');
      root.classList.remove('toon-np-immersive');
    } catch (_) {}
    if (tintState.raf) {
      try {
        cancelAnimationFrame(tintState.raf);
      } catch (_) {}
      tintState.raf = 0;
    }
    detachNavWheel();
    root.removeAttribute('data-toon-wiggle');
    root.removeAttribute('data-toon-grain');
    root.removeAttribute('data-toon-inkart');
    root.removeAttribute('data-toon-wall');
    root.removeAttribute('data-toon-wall-live');
    root.removeAttribute('data-toon-cursor');
    root.removeAttribute('data-toon-prop');
    root.style.removeProperty('--toon-art-rgb');
    root.style.removeProperty('--toon-bass');
    root.style.removeProperty('--toon-mid');
    root.style.removeProperty('--toon-high');
    root.style.removeProperty('--toon-rms');
  };
})();
