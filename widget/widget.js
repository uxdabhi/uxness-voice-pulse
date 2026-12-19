/*!
 * UXness Voice Pulse - visitor widget (milestone 1)
 * Embed: <script src="widget.js" data-project="YOUR_PROJECT_ID" async></script>
 * Optional attributes: data-endpoint, data-prompt, data-privacy-url,
 * data-accent, data-position (left|right), data-label, data-retention-days,
 * data-test-key (show the widget only when the page address contains this word)
 */
(function () {
  'use strict';
  if (window.__uxnessVoicePulse) return;
  window.__uxnessVoicePulse = true;

  var MAX_SECONDS = 30;
  var MAX_BYTES = 400 * 1024;
  var BITRATE = 24000;

  var script = document.currentScript || document.querySelector('script[data-project]');
  function attr(name, fallback) {
    var v = script && script.getAttribute(name);
    return v ? v : fallback;
  }
  var cfg = {
    project: attr('data-project', ''),
    endpoint: attr('data-endpoint', ''),
    prompt: attr('data-prompt', 'Got 30 seconds? Tell us what you think of this page.'),
    privacyUrl: attr('data-privacy-url', 'https://uxness.in/'),
    accent: attr('data-accent', '#534AB7'),
    position: attr('data-position', 'right') === 'left' ? 'left' : 'right',
    label: attr('data-label', 'Voice note'),
    retention: attr('data-retention-days', '30')
  };

  // Optional test gate: when data-test-key is set, the widget only appears if the
  // page address contains that word (for example ?vptest). Everyone else sees nothing.
  var testKey = attr('data-test-key', '');
  if (testKey && String(location.search + location.hash).indexOf(testKey) === -1) return;

  var canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);

  var host = document.createElement('div');
  host.setAttribute('data-uxness-voice-pulse', '');
  var root = host.attachShadow({ mode: 'open' });

  var css = [
    ':host{all:initial}',
    '*{box-sizing:border-box}',
    '.wrap{position:fixed;bottom:16px;' + cfg.position + ':16px;z-index:2147483000;font:14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#1f1f1f}',
    '.pill{display:flex;align-items:center;gap:8px;border:0;border-radius:999px;padding:10px 16px;background:' + cfg.accent + ';color:#fff;font:inherit;font-weight:600;cursor:pointer;float:' + cfg.position + '}',
    '.pill:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid ' + cfg.accent + ';outline-offset:2px}',
    '.card{width:min(320px,calc(100vw - 32px));background:#fff;border:1px solid #ddd;border-radius:12px;padding:16px;margin-bottom:56px;box-shadow:0 4px 16px rgba(0,0,0,.12)}',
    '.card[hidden]{display:none}',
    '.top{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}',
    '.q{font-weight:600;margin:0 0 12px}',
    '.x{border:0;background:transparent;font-size:20px;line-height:1;cursor:pointer;color:#666;padding:0 4px}',
    '.meter{border:1px solid #e5e5e5;border-radius:8px;background:#f6f6f6;padding:10px}',
    '.row{display:flex;justify-content:space-between;font-size:12px;color:#555}',
    '.bar{height:3px;background:#ddd;border-radius:2px;margin-top:6px}',
    '.fill{height:3px;width:0;background:' + cfg.accent + ';border-radius:2px}',
    '.acts{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}',
    '.acts button{flex:1 1 auto;border:1px solid #bbb;background:#fff;border-radius:8px;padding:8px 10px;font:inherit;cursor:pointer;color:#1f1f1f}',
    '.acts button.main{background:' + cfg.accent + ';border-color:' + cfg.accent + ';color:#fff;font-weight:600;height:40px}',
    '.acts button.ico{flex:0 0 40px;height:40px;padding:0;display:flex;align-items:center;justify-content:center}',
    '.acts button[disabled]{opacity:.6;cursor:default}',
    '.consent{font-size:12px;color:#555;margin:12px 0 0}',
    '.consent a,.foot a{color:inherit}',
    '.msg{font-size:12px;color:#b3261e;min-height:16px;margin:8px 0 0}',
    '.done{text-align:center;padding:12px 0}',
    '.done p{margin:4px 0}',
    '.foot{text-align:center;font-size:11px;color:#777;margin:12px 0 0}'
  ].join('');

  root.innerHTML =
    '<style>' + css + '</style>' +
    '<div class="wrap">' +
      '<div class="card" role="dialog" aria-label="Send a voice note" hidden>' +
        '<div class="main-view">' +
          '<div class="top"><p class="q"></p><button class="x" type="button" aria-label="Close">&times;</button></div>' +
          '<div class="meter"><div class="row"><span class="state"></span><span class="time"></span></div><div class="bar"><div class="fill"></div></div></div>' +
          '<div class="acts"></div>' +
          '<p class="msg" role="alert"></p>' +
          '<p class="consent">Please record only if you\u2019re 18 or older. Your recording goes to the site owner and is deleted after <span class="days"></span> days. Don\u2019t share personal details. <a class="priv" target="_blank" rel="noopener">Privacy notice</a></p>' +
        '</div>' +
        '<div class="done" hidden><p><strong>Voice note sent</strong></p><p>Thanks for helping improve this page.</p><div class="acts"><button type="button" class="again">Send another</button></div></div>' +
        '<p class="foot">Powered by <a href="https://uxness.in" target="_blank" rel="noopener">UXness</a></p>' +
      '</div>' +
      '<button class="pill" type="button" aria-expanded="false"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/></svg><span class="plabel"></span></button>' +
    '</div>';

  function $(sel) { return root.querySelector(sel); }
  var card = $('.card'), pill = $('.pill'), acts = $('.main-view .acts');
  var stateEl = $('.state'), timeEl = $('.time'), fillEl = $('.fill'), msgEl = $('.msg');
  var mainView = $('.main-view'), doneView = $('.done');

  $('.q').textContent = cfg.prompt;
  $('.plabel').textContent = cfg.label;
  $('.days').textContent = cfg.retention;
  var priv = $('.priv');
  priv.setAttribute('href', cfg.privacyUrl);

  var state = 'idle', recorder = null, stream = null, chunks = [], mime = '';
  var startedAt = 0, ticker = null, blob = null, blobUrl = '', durationMs = 0, audio = null;

  function fmt(s) { s = Math.max(0, Math.floor(s)); return '0:' + (s < 10 ? '0' : '') + s; }
  function pickMime() {
    var list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (var i = 0; i < list.length; i++) {
      if (window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(list[i])) return list[i];
    }
    return '';
  }
  function button(label, fn, cls) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener('click', fn);
    return b;
  }
  var ICON = {
    play: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4l14 8-14 8z"/></svg>',
    pause: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4h4v16H7zM13 4h4v16h-4z"/></svg>',
    redo: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.5-5.8M20 4v5h-5"/></svg>',
    trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>'
  };
  function iconButton(label, svg, fn) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ico';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.innerHTML = svg;
    b.addEventListener('click', fn);
    return b;
  }
  function setMsg(t) { msgEl.textContent = t || ''; }
  function stopStream() {
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
  }
  function clearTicker() { if (ticker) { clearInterval(ticker); ticker = null; } }
  function discard() {
    clearTicker();
    if (audio) { audio.pause(); audio = null; }
    if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = ''; }
    blob = null; chunks = []; durationMs = 0;
    if (recorder && recorder.state !== 'inactive') { recorder.onstop = null; try { recorder.stop(); } catch (e) {} }
    recorder = null;
    stopStream();
  }

  function render() {
    acts.innerHTML = '';
    fillEl.style.width = '0';
    if (state === 'idle') {
      stateEl.textContent = canRecord ? 'Ready to record' : 'Recording isn\u2019t supported in this browser';
      timeEl.textContent = '0:00 / ' + fmt(MAX_SECONDS);
      if (canRecord) acts.appendChild(button('Record', startRecording, 'main'));
    } else if (state === 'recording') {
      stateEl.textContent = 'Recording\u2026';
      acts.appendChild(button('Stop', stopRecording));
    } else if (state === 'review' || state === 'playing') {
      stateEl.textContent = state === 'playing' ? 'Playing\u2026' : 'Review your note';
      timeEl.textContent = fmt(durationMs / 1000) + ' / ' + fmt(MAX_SECONDS);
      acts.appendChild(iconButton(state === 'playing' ? 'Pause' : 'Play', state === 'playing' ? ICON.pause : ICON.play, togglePlay));
      acts.appendChild(iconButton('Re-record', ICON.redo, function () { discard(); setState('idle'); startRecording(); }));
      acts.appendChild(iconButton('Delete', ICON.trash, function () { discard(); setState('idle'); }));
      acts.appendChild(button('Send', send, 'main'));
    } else if (state === 'sending') {
      stateEl.textContent = 'Sending\u2026';
      var b = button('Sending\u2026', function () {}, 'main');
      b.disabled = true;
      acts.appendChild(b);
    }
  }
  function setState(s) { state = s; render(); }

  function startRecording() {
    setMsg('');
    if (!canRecord) { setMsg('Your browser can\u2019t record audio.'); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
      stream = s;
      mime = pickMime();
      var opts = { audioBitsPerSecond: BITRATE };
      if (mime) opts.mimeType = mime;
      try { recorder = new MediaRecorder(stream, opts); }
      catch (e) { recorder = new MediaRecorder(stream); }
      chunks = [];
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      recorder.onstop = onRecorded;
      recorder.start();
      startedAt = Date.now();
      setState('recording');
      ticker = setInterval(function () {
        var el = (Date.now() - startedAt) / 1000;
        fillEl.style.width = Math.min(100, el / MAX_SECONDS * 100) + '%';
        timeEl.textContent = fmt(MAX_SECONDS - el) + ' left';
        if (el >= MAX_SECONDS) stopRecording();
      }, 200);
    }).catch(function () {
      setMsg('Microphone access was blocked. Allow it in your browser and try again.');
    });
  }
  function stopRecording() {
    clearTicker();
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }
  function onRecorded() {
    durationMs = Math.min(MAX_SECONDS * 1000, Date.now() - startedAt);
    stopStream();
    blob = new Blob(chunks, { type: (recorder && recorder.mimeType) || mime || 'audio/webm' });
    if (blob.size > MAX_BYTES) {
      discard(); setState('idle');
      setMsg('That recording is too large. Try a shorter note.');
      return;
    }
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = URL.createObjectURL(blob);
    audio = new Audio(blobUrl);
    audio.addEventListener('ended', function () { fillEl.style.width = '0'; setState('review'); });
    audio.addEventListener('timeupdate', function () {
      if (audio && durationMs) fillEl.style.width = Math.min(100, audio.currentTime * 1000 / durationMs * 100) + '%';
    });
    setState('review');
  }
  function togglePlay() {
    if (!audio) return;
    if (state === 'playing') { audio.pause(); setState('review'); }
    else { audio.play(); setState('playing'); }
  }

  function device() {
    var coarse = window.matchMedia && window.matchMedia('(pointer:coarse)').matches;
    return (coarse || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) ? 'mobile' : 'desktop';
  }
  function send() {
    if (!blob) return;
    if (audio) audio.pause();
    setMsg('');
    setState('sending');
    var meta = {
      project_id: cfg.project,
      page_url: location.origin + location.pathname,
      device: device(),
      duration_ms: String(Math.round(durationMs)),
      mime_type: blob.type
    };
    if (!cfg.endpoint) {
      console.log('[Voice Pulse] demo mode, nothing uploaded', meta, blob.size + ' bytes');
      setTimeout(finishSend, 600);
      return;
    }
    var fd = new FormData();
    Object.keys(meta).forEach(function (k) { fd.append(k, meta[k]); });
    fd.append('audio', blob, 'note');
    var FRIENDLY = {
      site_not_allowed: 'This website is not set up to collect notes yet.',
      too_many: 'Too many notes sent. Please try again in a few minutes.',
      bad_size: 'That recording is too large. Please record a shorter note.',
      bad_duration: 'That recording could not be accepted. Please try again.',
      bad_type: 'This browser\u2019s recording format is not supported.',
      bad_project: 'This widget is not set up correctly.'
    };
    function failed(text) { setState('review'); setMsg(text); }
    fetch(cfg.endpoint, { method: 'POST', body: fd }).then(function (r) {
      if (r.ok) { finishSend(); return; }
      return r.json().catch(function () { return {}; }).then(function (j) {
        var code = (j && j.error) || ('status_' + r.status);
        if (window.console) console.warn('[Voice Pulse] send failed:', r.status, code);
        failed(FRIENDLY[code] || 'Something went wrong on our side. Please try again later.');
      });
    }).catch(function (e) {
      if (window.console) console.warn('[Voice Pulse] send failed (network or blocked):', e && e.message);
      failed('Couldn\u2019t reach the server. Check your connection and try again.');
    });
  }
  function finishSend() {
    discard();
    mainView.hidden = true;
    doneView.hidden = false;
  }

  function open() {
    card.hidden = false;
    pill.setAttribute('aria-expanded', 'true');
  }
  function close() {
    card.hidden = true;
    pill.setAttribute('aria-expanded', 'false');
    if (state === 'recording' || state === 'review' || state === 'playing') { discard(); setState('idle'); }
    setMsg('');
  }
  pill.addEventListener('click', function () { if (card.hidden) open(); else close(); });
  $('.x').addEventListener('click', close);
  $('.again').addEventListener('click', function () {
    doneView.hidden = true; mainView.hidden = false; setState('idle');
  });
  root.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !card.hidden) close(); });

  render();
  function mount() { document.body.appendChild(host); }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
