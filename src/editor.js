'use strict';
(() => {
  const B = Blot, $ = id => document.getElementById(id);
  const picture = $('picture'), frame = $('frame'), viewport = $('viewport'), mat = $('mat');
  const displaySurface = document.createElement('canvas');
  let imageDrawQueued = false;
  const coords = ['x', 'y', 'w', 'h'];
  const fmt = number => number.toLocaleString('en-US');
  const size = r => r.w + ' × ' + r.h;
  const copy = item => JSON.parse(JSON.stringify(item));
  const tools = ['mask', 'move', 'crop'];
  const actionKeys = ['open', 'mask', 'move', 'crop', 'add', 'export', 'undo', 'redo', 'done', 'resetCrop'];
  let source = null, bounds, edit, demo = false, selected = null, kind, nextId;
  let past = [], future = [], mode = 'mask', ink = 'black', drag = null;
  let zoom = 1, fitZoom = 1, fitted = true, showing = false, holdKey = false;
  let toastTimer, previewUrl, busy = false;
  let reviewMasks = [];
  const reviewSelect = $('reviewMask'), preview = $('result').parentElement;
  const view = () => mode === 'crop' ? bounds : edit.crop;
  const target = () => mode === 'crop' ? edit.crop : edit.masks.find(m => m.id === selected);
  const title = m => m.label || 'Mask ' + String(m.id).padStart(2, '0');
  const modalOpen = () => !!document.querySelector('dialog[open]');
  const active = () => !!source && !busy && !modalOpen();

  function note(message) {
    clearTimeout(toastTimer);
    $('toast').textContent = message;
    if (message) toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 4400);
  }
  function setBusy(value) {
    busy = value;
    $('page').inert = value;
    $('page').setAttribute('aria-busy', String(value));
  }
  function ask(clear) {
    const d = $('discard');
    $('discardTitle').textContent = clear ? 'Clear this image?' : 'Replace this image?';
    $('confirm').textContent = clear ? 'Clear image' : 'Replace image';
    d.returnValue = '';
    return new Promise(resolve => {
      d.addEventListener('close', () => resolve(d.returnValue === 'yes'), { once: true });
      d.showModal();
    });
  }
  for (const b of document.querySelectorAll('.close')) b.onclick = () => b.closest('dialog').close();
  $('confirm').onclick = () => $('discard').close('yes');
  $('help').onclick = () => { stopReveal(); $('guide').showModal(); };
  $('open').onclick = $('choose').onclick = () => { stopReveal(); $('file').click(); };
  $('file').onchange = e => { openFiles(e.target.files); e.target.value = ''; };
  $('try').onclick = startSample;
  $('clear').onclick = async () => {
    if (!active() || drag) return;
    stopReveal();
    if (await ask(true)) {
      reset(null);
      $('choose').focus();
    }
  };

  // No filename, clipboard text, file URL or image data is stored across sessions.
  function surface(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }
  function release(c) {
    if (c) { c.width = 0; c.height = 0; }
  }
  async function decode(blob) {
    if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
    const img = new Image();
    const url = URL.createObjectURL(blob);
    try { img.src = url; await img.decode(); return img; }
    finally { URL.revokeObjectURL(url); }
  }
  async function openFiles(files) {
    if (busy || drag || modalOpen() || !files?.length) return;
    if (files.length !== 1) { note('Open one still image at a time.'); return; }
    stopReveal();
    const file = files[0];
    let decoded, next;
    try {
      if (file.size > B.MAX_BYTES) throw new Error('Choose an image up to 24 MiB.');
      setBusy(true); note('Reading image locally…');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const info = B.inspect(bytes);
      decoded = await decode(new Blob([bytes], { type: info.type }));
      const { width: w, height: h } = decoded;
      B.validSize(w, h);
      if (!((info.w === w && info.h === h) || (info.h === w && info.w === h))) {
        throw new Error('The decoded dimensions do not match. Try a different image.');
      }
      next = surface(w, h);
      const c = next.getContext('2d', { alpha: false });
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.drawImage(decoded, 0, 0);
      note('');
      if (source && (!demo || past.length || future.length) && !await ask(false)) return;
      reset(next, info.type.split('/')[1].toUpperCase()); next = null;
      note('Image opened. Drag a box over each detail to hide.');
    } catch (error) {
      note(error.constructor === Error ? error.message : 'Unable to read this image. Try a different file.');
    } finally {
      decoded?.close?.(); release(next); setBusy(false);
    }
  }
  const isFile = e => Array.from(e.dataTransfer?.types || []).includes('Files');
  document.addEventListener('dragover', e => {
    e.preventDefault();
    if (isFile(e) && !modalOpen() && !busy) { e.dataTransfer.dropEffect = 'copy'; $('drop').hidden = false; }
  });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').hidden = true; });
  document.addEventListener('drop', e => { e.preventDefault(); $('drop').hidden = true; openFiles(e.dataTransfer?.files); });
  document.addEventListener('paste', e => {
    if (e.clipboardData?.files.length) { e.preventDefault(); openFiles(e.clipboardData.files); }
  });
  function startSample() {
    const c = surface(1, 1);
    reset(c, 'Sample ticket', ticket(c));
  }
  function reset(next, name = '', masks = []) {
    note(''); stopReveal(); release(source); release(picture); release(displaySurface);
    source = next; kind = name; demo = name === 'Sample ticket';
    bounds = source ? B.box(source.width, source.height) : B.box(1, 1);
    edit = { crop: { ...bounds }, masks };
    past = []; future = []; selected = null; nextId = masks.length + 1;
    mode = 'mask'; ink = 'black'; fitted = true;
    $('empty').hidden = !!source; viewport.hidden = !source;
    picture.setAttribute('aria-label', demo ? name : 'Your image');
    render();
  }

  function checkpoint(before) {
    if (JSON.stringify(before) === JSON.stringify(edit)) return;
    past.push(before);
    if (past.length > 80) past.shift();
    future.length = 0;
  }
  function change(fn) {
    if (!active() || drag) return;
    stopReveal();
    const before = copy(edit); fn(); checkpoint(before); render();
  }
  function history(back) {
    if (!active() || drag) return;
    const from = back ? past : future, to = back ? future : past;
    if (!from.length) return;
    stopReveal(); to.push(edit);
    const prev = from.pop();
    if (!B.same(prev.crop, edit.crop) || mode === 'crop') fitted = true;
    edit = prev; mode = 'mask'; selected = null; render();
  }
  $('undo').onclick = () => history(true);
  $('redo').onclick = () => history(false);

  // The working image is never used for export: it may include outlines or a reveal.
  function paintCanvas(ctx, region, masks) {
    ctx.drawImage(source, region.x, region.y, region.w, region.h, 0, 0, region.w, region.h);
    for (const m of masks) {
      ctx.fillStyle = B.colors[m.ink];
      ctx.fillRect(m.x, m.y, m.w, m.h);
    }
  }
  function draw() {
    if (!source) return;
    const r = view();
    if (displaySurface.width !== r.w || displaySurface.height !== r.h) {
      displaySurface.width = r.w; displaySurface.height = r.h;
    }
    const ctx = displaySurface.getContext('2d', { alpha: false });
    paintCanvas(ctx, r, showing ? [] : B.projected(edit.masks, r));
    if (mode === 'crop') {
      const a = edit.crop;
      ctx.fillStyle = 'rgba(14,16,12,.64)';
      ctx.fillRect(0, 0, r.w, a.y);
      ctx.fillRect(0, B.bottom(a), r.w, r.h - B.bottom(a));
      ctx.fillRect(0, a.y, a.x, a.h);
      ctx.fillRect(B.right(a), a.y, r.w - B.right(a), a.h);
    }
    // Resample the already flattened frame, not the original under a fractional CSS box.
    // This keeps fine text legible when a wide screenshot fits on a phone.
    const ratio = Math.min(1, zoom * window.devicePixelRatio);
    const w = Math.max(1, Math.round(r.w * ratio)), h = Math.max(1, Math.round(r.h * ratio));
    if (picture.width !== w || picture.height !== h) { picture.width = w; picture.height = h; }
    const screen = picture.getContext('2d', { alpha: false });
    screen.imageSmoothingQuality = 'high';
    screen.drawImage(displaySurface, 0, 0, w, h);
    const selectedBox = target();
    const outline = !showing && selectedBox && B.intersect(selectedBox, r);
    $('overlay').hidden = !outline;
    if (outline) Object.assign($('overlay').style, {
      left: (outline.x - r.x) / r.w * 100 + '%', top: (outline.y - r.y) / r.h * 100 + '%',
      width: outline.w / r.w * 100 + '%', height: outline.h / r.h * 100 + '%'
    });
  }
  function center() {
    const b = frame.getBoundingClientRect(), v = viewport.getBoundingClientRect();
    return { x: (v.left + viewport.clientWidth / 2 - b.left) / b.width,
      y: (v.top + viewport.clientHeight / 2 - b.top) / b.height };
  }
  function layout(focus = null) {
    if (!source) return;
    const previousZoom = zoom;
    const v = view(), w = viewport.offsetWidth, h = viewport.offsetHeight;
    if (!w || !h) return;
    const pad = Math.min(w * .057, h * .089, 58);
    fitZoom = Math.min((w - pad * 2) / v.w, (h - pad * 2) / v.h, 16);
    const max = Math.min(32, 65000 / Math.max(v.w, v.h));
    zoom = fitted ? fitZoom : B.clamp(zoom, Math.min(fitZoom, 1), max);
    if (Math.abs(zoom - fitZoom) < .00001) fitted = true;
    frame.style.width = Math.max(1, zoom * v.w) + 'px';
    frame.style.height = Math.max(1, zoom * v.h) + 'px';
    mat.style.padding = Math.max(4, pad - 1) + 'px';
    if (focus) {
      const p = frame.getBoundingClientRect(), vbox = viewport.getBoundingClientRect();
      viewport.scrollLeft += p.left - vbox.left + p.width * focus.x - viewport.clientWidth / 2;
      viewport.scrollTop += p.top - vbox.top + p.height * focus.y - viewport.clientHeight / 2;
    }
    if (zoom !== previousZoom && !imageDrawQueued) {
      imageDrawQueued = true;
      requestAnimationFrame(() => { imageDrawQueued = false; draw(); });
    }
    $('zoomActual').textContent = Math.round(zoom * 100) + '%';
    $('zoomActual').setAttribute('aria-label', $('zoomActual').textContent + ' · Zoom to actual pixels');
    $('zoomOut').disabled = zoom <= Math.min(fitZoom, 1) + .00001;
    $('zoomIn').disabled = zoom >= max - .00001;
    $('fit').setAttribute('aria-pressed', String(fitted));
  }
  function scale(value) {
    if (!active() || drag) return;
    const focus = center(); fitted = value === 0; zoom = value; layout(focus); draw();
  }
  $('zoomOut').onclick = () => scale(zoom / 1.42);
  $('zoomIn').onclick = () => scale(zoom * 1.42);
  $('fit').onclick = () => scale(0);
  $('zoomActual').onclick = () => scale(1);
  new ResizeObserver(() => layout()).observe(viewport);
  const ic = name => '<svg aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  function layers() {
    const list = $('layers');
    const previous = list.contains(document.activeElement) && document.activeElement.id;
    const scroll = list.scrollTop;
    list.replaceChildren();
    for (const m of edit.masks) {
      const row = document.createElement('div');
      row.className = 'layer' + (selected === m.id ? ' on' : '');
      const visible = B.intersect(m, edit.crop);
      const label = title(m);
      const smaller = visible && !B.same(visible, m);
      const details = !visible ? 'Outside crop' : size(visible) + (smaller ? ' · clipped' : ' px');
      // All titles are generated locally; the file name is intentionally never used.
      const pick = document.createElement('button');
      pick.id = 'select' + m.id;
      pick.className = 'select'; pick.setAttribute('aria-pressed', String(selected === m.id));
      pick.innerHTML = '<span class="stamp"></span><span>' + label + '<span class="measure">' + details + '</span></span>';
      pick.style.setProperty('--h', B.clamp(28 * m.h / m.w, 7, 20) + 'px');
      pick.style.setProperty('--swatch', B.colors[m.ink]);
      pick.onclick = () => {
        if (!visible) { note('This mask is outside the crop. Reset crop to edit it.'); return; }
        setMode('move', m.id);
        const v = view();
        layout({ x: (visible.x + visible.w / 2 - v.x) / v.w, y: (visible.y + visible.h / 2 - v.y) / v.h });
      };
      const remove = document.createElement('button');
      remove.id = 'delete' + m.id; remove.className = 'icon remove'; remove.innerHTML = ic('close');
      remove.setAttribute('aria-label', 'Remove ' + label);
      remove.title = 'Remove ' + label;
      remove.onclick = () => { removeMask(m.id); $('add').focus({ preventScroll: true }); };
      row.append(pick, remove); list.append(row);
    }
    list.scrollTop = scroll;
    const current = $('select' + selected);
    if (current) {
      const item = current.getBoundingClientRect(), panel = list.getBoundingClientRect();
      if (item.bottom > panel.bottom) list.scrollTop += item.bottom - panel.bottom;
      if (item.top < panel.top) list.scrollTop -= panel.top - item.top;
    }
    if (previous) $(previous)?.focus({ preventScroll: true });
  }
  function render() {
    frame.style.removeProperty('cursor');
    const crop = mode === 'crop', sel = target(), current = !crop && sel ? sel.ink : ink;
    const count = B.projected(edit.masks, edit.crop).length;
    for (const name of tools) $(name).setAttribute('aria-pressed', String(mode === name));
    frame.dataset.tool = mode;
    for (const id of [...actionKeys, 'clear', 'fit', 'zoomIn', 'zoomOut', 'zoomActual', 'reveal', 'black', 'white']) {
      if (id !== 'open') $(id).disabled = !source;
    }
    $('undo').disabled = !past.length; $('redo').disabled = !future.length;
    $('add').disabled = !source || edit.masks.length >= B.MAX_MASKS;
    $('reveal').disabled = !source || !edit.masks.length;
    $('fileType').textContent = kind || 'No image';
    $('size').textContent = source ? size(bounds) : '';
    $('outSize').textContent = source ? size(edit.crop) + ' px' : '—';
    $('count').textContent = String(edit.masks.length);
    $('none').hidden = !!edit.masks.length || !source;
    $('layers').hidden = !edit.masks.length;
    $('warning').textContent = !source ? 'Open a screenshot to get started.' : count ?
      'Check all sensitive areas before saving.' : 'No masks inside the output frame.';
    $('hint').textContent = !source ? 'Start by opening an image.' : crop ?
      'Drag a crop or adjust the corners. Choose Done to return.' :
      mode === 'mask' ? 'Drag over anything you want to hide.' :
      sel ? 'Drag to move. Pull a corner to resize.' : 'Select a mask or switch to Mask to draw.';
    $('colorLabel').textContent = !crop && sel ? 'Selected mask' : 'New mask';
    for (const name of ['black', 'white']) $(name).setAttribute('aria-pressed', String(current === name));
    $('fields').hidden = !sel;
    $('layers').classList.toggle('compact', !!sel);
    if (sel) {
      $('editing').textContent = crop ? 'Crop · px' : 'Position · px';
      for (const k of coords) {
        $(k).value = sel[k];
        $(k).max = (k === 'x' ? bounds.w - 1 : k === 'y' ? bounds.h - 1 : k === 'w' ? bounds.w : bounds.h);
      }
    }
    $('resetCrop').hidden = !source || B.same(bounds, edit.crop);
    layers(); layout(); draw();
  }
  function setMode(to, id = null) {
    if (!active() || drag) return;
    stopReveal();
    if (mode === 'crop' || to === 'crop') fitted = true;
    mode = to; selected = id; render();
  }
  for (const name of tools) $(name).onclick = () => setMode(name === 'crop' && mode === 'crop' ? 'mask' : name);
  $('done').onclick = () => setMode('mask');
  $('resetCrop').onclick = () => change(() => { edit.crop = { ...bounds }; fitted = true; });
  for (const name of ['black', 'white']) $(name).onclick = () => change(() => {
    if (selected) target().ink = name;
    else ink = name;
  });
  for (const k of coords) $(k).onchange = () => {
    const input = $(k), r = target();
    if (!r || drag || !active()) return;
    const number = input.valueAsNumber;
    if (!Number.isInteger(number)) { input.value = r[k]; note('Use whole pixels.'); return; }
    const exact = B.clamp(number, Number(input.min), Number(input.max));
    const next = { ...r, [k]: exact };
    if (k === 'x') next.w = Math.min(next.w, bounds.w - next.x);
    if (k === 'y') next.h = Math.min(next.h, bounds.h - next.y);
    const adjusted = B.fit(next, bounds);
    if (number !== exact || !B.same({ ...r, [k]: exact }, adjusted)) note('Adjusted to fit inside the source image.');
    change(() => { Object.assign(r, adjusted); });
  };
  function removeMask(id) {
    change(() => {
      edit.masks = edit.masks.filter(m => m.id !== id);
      if (id === selected) { selected = null; mode = 'mask'; }
    });
  }
  $('add').onclick = () => {
    if (edit.masks.length >= B.MAX_MASKS) return;
    change(() => {
      const v = edit.crop, w = Math.max(1, Math.round(v.w / 3)), h = Math.max(1, Math.round(v.h / 9));
      const offset = edit.masks.length % 5;
      const r = B.fit(B.box(w, h, v.x + (v.w - w) / 2, v.y + (v.h - h) / 2 + offset * h * .4), v);
      selected = nextId++;
      edit.masks.push({ ...r, id: selected, ink });
      if (mode === 'crop') fitted = true;
      mode = 'move';
    });
    $('layers').scrollTop = $('layers').scrollHeight;
    const m = target(), v = view();
    if (m) layout({ x: (m.x + m.w / 2 - v.x) / v.w, y: (m.y + m.h / 2 - v.y) / v.h });
    viewport.focus({ preventScroll: true });
  };

  function point(e) {
    const f = frame.getBoundingClientRect(), v = view();
    return { x: v.x + (e.clientX - f.left) / f.width * v.w, y: v.y + (e.clientY - f.top) / f.height * v.h };
  }
  function hit(p) {
    return edit.masks.slice().reverse().find(m => B.contains(m, p));
  }
  function corner(p, touch) {
    const r = target();
    if (!r) return;
    const radius = (touch ? 22 : 12) / zoom;
    const shown = B.intersect(r, view());
    if (!shown) return;
    const left = Math.abs(p.x - shown.x) < Math.abs(p.x - B.right(shown));
    const top = Math.abs(p.y - shown.y) < Math.abs(p.y - B.bottom(shown));
    const x = left ? shown.x : B.right(shown), y = top ? shown.y : B.bottom(shown);
    if (Math.abs(p.x - x) <= radius && Math.abs(p.y - y) <= radius) {
      return { x: left ? B.right(r) : r.x, y: top ? B.bottom(r) : r.y, diagonal: left === top };
    }
  }
  function cancelDrag() {
    if (!drag) return;
    const op = drag; drag = null;
    edit = op.before; selected = op.prevId;
    mat.classList.remove('panning');
    if (viewport.hasPointerCapture(op.pid)) viewport.releasePointerCapture(op.pid);
    render();
  }
  viewport.onpointerdown = e => {
    if (!active() || drag || showing || !e.isPrimary || e.button !== 0 || e.target === viewport) return;
    const p = point(e), v = view(), grip = corner(p, e.pointerType === 'touch');
    const mask = B.contains(v, p) && hit(p);
    let action;
    if (grip) action = 'resize';
    else if (!B.contains(v, p)) action = 'pan';
    else if (mode === 'crop') action = 'crop';
    else if (mode === 'move') action = mask ? 'move' : 'pan';
    else action = 'mask';
    if (action === 'mask' && edit.masks.length >= B.MAX_MASKS) { note('Limit reached: 100 masks.'); return; }
    e.preventDefault();
    viewport.focus({ preventScroll: true });
    viewport.setPointerCapture(e.pointerId);
    drag = { action, pid: e.pointerId, p, cx: e.clientX, cy: e.clientY, grip, mask,
      before: copy(edit), prevId: selected, sx: viewport.scrollLeft, sy: viewport.scrollTop };
    if (action === 'move') { selected = mask.id; drag.origin = { ...mask }; draw(); }
    if (action === 'pan') mat.classList.add('panning');
  };
  function motion(e) {
    if (!source || showing) return;
    if (!drag) {
      if (e.pointerType !== 'mouse') return;
      const p = point(e), grip = corner(p);
      frame.style.cursor = grip ? (grip.diagonal ? 'nwse-resize' : 'nesw-resize') :
        mode !== 'move' ? 'crosshair' : hit(p) ? 'move' : 'grab';
      return;
    }
    const op = drag;
    if (op.pid !== e.pointerId) return;
    const dx = e.clientX - op.cx, dy = e.clientY - op.cy;
    if (!op.moved && Math.max(Math.abs(dx), Math.abs(dy)) < 2) return;
    op.moved = true;
    if (op.action === 'pan') {
      viewport.scrollLeft = op.sx - dx; viewport.scrollTop = op.sy - dy; return;
    }
    const p = point(e);
    if (op.action === 'move') {
      const r = op.origin;
      const next = B.fit(B.box(r.w, r.h, r.x + p.x - op.p.x, r.y + p.y - op.p.y), bounds);
      // Keep at least one pixel of a dragged mask inside the active crop.
      next.x = B.clamp(next.x, edit.crop.x - r.w + 1, B.right(edit.crop) - 1);
      next.y = B.clamp(next.y, edit.crop.y - r.h + 1, B.bottom(edit.crop) - 1);
      Object.assign(target(), next);
    } else {
      const r = B.fromPoints(op.grip || op.p, p, op.action === 'resize' ? bounds : view());
      if (!r) return;
      if (op.action === 'crop') edit.crop = r;
      else if (op.action === 'resize') Object.assign(target(), r);
      else if (op.action === 'mask') {
        if (!selected) { selected = nextId++; edit.masks.push({ ...r, ink, id: selected }); }
        else Object.assign(target(), r);
      }
    }
    draw();
  }
  viewport.onpointermove = motion;
  viewport.onpointerup = e => {
    if (!drag || drag.pid !== e.pointerId) return;
    motion(e);
    const op = drag; drag = null; mat.classList.remove('panning');
    if (!op.moved && op.action === 'pan' && mode === 'move') selected = null;
    if (op.action === 'mask') {
      selected = null;
      if (!op.moved && op.mask) { mode = 'move'; selected = op.mask.id; }
      else if (!op.moved) note('Drag a rectangle, or choose Add for exact coordinates.');
    }
    checkpoint(op.before); render();
    if (op.action === 'mask' && op.moved) $('layers').scrollTop = $('layers').scrollHeight;
  };
  viewport.onpointercancel = viewport.onlostpointercapture = e => {
    if (drag?.pid === e.pointerId) cancelDrag();
  };
  function reveal(on) {
    if (on && (!active() || !edit.masks.length || drag)) return;
    showing = on;
    $('revealed').hidden = !on;
    $('reveal').classList.toggle('active', on);
    draw();
  }
  function stopReveal() { holdKey = false; if (showing) reveal(false); }
  $('reveal').onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault(); $('reveal').setPointerCapture(e.pointerId); reveal(true);
  };
  $('reveal').onpointerup = $('reveal').onpointercancel = $('reveal').onlostpointercapture = stopReveal;
  $('reveal').oncontextmenu = e => e.preventDefault();
  $('reveal').onblur = stopReveal;
  window.addEventListener('blur', () => { stopReveal(); cancelDrag(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { stopReveal(); cancelDrag(); } });
  window.addEventListener('pagehide', stopReveal);
  document.addEventListener('keyup', e => {
    if (e.key.toLowerCase() === 'b' || (holdKey && [' ', 'Enter'].includes(e.key))) stopReveal();
  });
  document.addEventListener('keydown', e => {
    if (e.isComposing || modalOpen() || busy) return;
    const key = e.key.toLowerCase();
    if (e.target instanceof HTMLInputElement) {
      if (key === 'escape' || key === 'enter') { e.preventDefault(); e.target.blur(); viewport.focus({ preventScroll: true }); }
      return;
    }
    if (drag || showing) {
      if (key === 'escape') { stopReveal(); cancelDrag(); }
      return;
    }
    if (key === '?' && !e.metaKey && !e.ctrlKey) { $('help').click(); return; }
    if (!active()) return;
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z' || key === 'y') { e.preventDefault(); history(key === 'z' && !e.shiftKey); }
      return;
    }
    if (e.target === $('reveal') && [' ', 'enter'].includes(key)) {
      e.preventDefault(); holdKey = true; reveal(true); return;
    }
    const arrows = { arrowup: [0,-1], arrowdown: [0,1], arrowleft: [-1,0], arrowright: [1,0] };
    if (Object.hasOwn(arrows, key) && target()) {
      e.preventDefault();
      const [dx, dy] = arrows[key], step = e.shiftKey ? 10 : 1, r = target();
      change(() => {
        if (e.altKey) {
          r.w = B.clamp(r.w + dx * step, 1, bounds.w - r.x);
          r.h = B.clamp(r.h + dy * step, 1, bounds.h - r.y);
        } else Object.assign(r, B.fit(B.box(r.w, r.h, r.x + dx * step, r.y + dy * step), bounds));
      });
      return;
    }
    if (e.altKey) return;
    if (key === 'b') { e.preventDefault(); reveal(true); }
    else if (key === 'delete' && selected) { e.preventDefault(); removeMask(selected); }
    else if (key === 'escape') setMode('mask');
    else {
      const shortcut = { m:'mask', v:'move', c:'crop', a:'add', '=':'zoomIn', '+':'zoomIn', '-':'zoomOut', '0':'fit', '1':'zoomActual' };
      if (Object.hasOwn(shortcut, key) && !e.repeat) { e.preventDefault(); $(shortcut[key]).click(); }
    }
  });

  function encode(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The browser could not encode this image.')), 'image/png');
    });
  }
  async function proof() {
    const crop = edit.crop, masks = B.projected(edit.masks, crop);
    const output = surface(crop.w, crop.h);
    let decoded;
    try {
      const c = output.getContext('2d', { alpha: false, willReadFrequently: true });
      if (!c) throw new Error('Not enough memory. Try a smaller image.');
      paintCanvas(c, crop, masks);
      const png = new Uint8Array(await (await encode(output)).arrayBuffer());
      const blob = new Blob(B.cleanPNG(png, crop.w, crop.h), { type: 'image/png' });
      // Reopen the exact bytes offered for download. Never trust just a CSS overlay.
      decoded = await decode(blob);
      if (decoded.width !== crop.w || decoded.height !== crop.h) throw new Error('Output dimensions changed.');
      // Use an alpha-capable surface here: a forced-opaque decoder would hide failures.
      release(output);
      const strip = surface(crop.w, Math.min(128, crop.h));
      let covered = 0;
      try {
        const read = strip.getContext('2d', { willReadFrequently: true });
        read.globalCompositeOperation = 'copy';
        for (let y = 0; y < crop.h; y += strip.height) {
          const h = Math.min(strip.height, crop.h - y);
          read.drawImage(decoded, 0, y, crop.w, h, 0, 0, crop.w, h);
          covered += B.verifyRows(read.getImageData(0, 0, crop.w, h).data, crop.w, y, masks);
        }
      } finally { release(strip); }
      return { blob, covered, masks };
    } finally { decoded?.close?.(); release(output); }
  }
  function prepareMaskReview(masks) {
    reviewMasks = masks;
    reviewSelect.length = 1;
    reviewSelect.value = '';
    for (const [i, m] of masks.entries()) reviewSelect.add(new Option(title(m), String(i)));
    $('inspectMask').disabled = true;
    $('reviewJump').hidden = !masks.length;
    $('reviewFocus').textContent = '';
  }
  function clearProof() {
    $('result').removeAttribute('src');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    prepareMaskReview([]);
  }
  function actual(on) {
    preview.classList.toggle('actual', on);
    $('actual').textContent = on ? 'Fit preview' : 'Actual pixels';
  }
  $('actual').onclick = () => {
    $('reviewFocus').textContent = '';
    actual(!preview.classList.contains('actual'));
    preview.scrollLeft = preview.scrollTop = 0;
  };
  reviewSelect.onchange = () => {
    $('inspectMask').disabled = reviewSelect.value === '';
    $('reviewFocus').textContent = '';
  };
  $('inspectMask').onclick = () => {
    const m = reviewMasks[reviewSelect.value];
    if (!m) return;
    actual(true);
    const scrollHint = m.w > preview.clientWidth || m.h > preview.clientHeight
      ? ' Scroll within the preview to see every edge.' : '';
    $('reviewFocus').textContent = title(m) + ' · ' + size(m) + ' px in the saved frame.' + scrollHint;
    // These are pixels in the decoded PNG, not editor or original-image coordinates.
    preview.scrollLeft = Math.round(m.x + (m.w - preview.clientWidth) / 2);
    preview.scrollTop = Math.round(m.y + (m.h - preview.clientHeight) / 2);
  };
  $('review').addEventListener('close', clearProof);
  $('export').onclick = async () => {
    if (!active() || drag) return;
    stopReveal(); setBusy(true); note('Checking the encoded PNG…');
    try {
      const { blob, covered, masks } = await proof();
      clearProof(); previewUrl = URL.createObjectURL(blob);
      $('result').src = previewUrl;
      await $('result').decode();
      $('fileStats').textContent = size(edit.crop) + ' px · ' +
        (blob.size >= 1048576 ? (blob.size / 1048576).toFixed(2) + ' MiB' : Math.ceil(blob.size / 1024) + ' KiB');
      $('coverage').textContent = covered ? fmt(covered) + ' covered pixels checked' : 'No masks in frame';
      $('coverage').previousElementSibling.style.display = covered ? '' : 'none';
      $('manual').classList.toggle('caution', !covered);
      $('manual').textContent = covered ?
        'Inspect the image before sharing. Only the areas you marked were checked for coverage.' :
        'No masks in this image. Anything visible in the crop will be included.';
      prepareMaskReview(masks);
      actual(false);
      preview.scrollLeft = preview.scrollTop = 0;
      note('');
      $('review').showModal();
    } catch (error) {
      clearProof();
      note(error.constructor === Error ? error.message : 'The PNG could not be checked. No file was saved.');
    } finally { setBusy(false); }
  };
  $('save').onclick = () => {
    if (!previewUrl || !$('review').open) return;
    const a = document.createElement('a');
    a.href = previewUrl; a.download = 'blotframe.png';
    document.body.append(a); a.click(); a.remove();
  };
  startSample();
})();
