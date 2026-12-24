/* Simple Inventory — UI. Vanilla JS, hash routing, no build step. */
(() => {
  // Version and build come from the newest entry in changelog.js. For a release,
  // add an entry there and bump VERSION in sw.js to match so phones update.
  const RELEASES = window.CHANGELOG || [];
  const APP_VERSION = RELEASES[0]?.version || '?';
  const APP_BUILD = RELEASES[0]?.build || 0;
  const COMMITS_URL = 'https://github.com/Swiftcoyote/Simple-Inventory/commits/main';
  /** The live app, for Settings › Share this app (1.22). */
  const APP_URL = 'https://swiftcoyote.github.io/Simple-Inventory/';

  const $view = document.getElementById('view');
  const $title = document.getElementById('title');
  const $back = document.getElementById('backBtn');
  const $menu = document.getElementById('menuBtn');
  const $tabbar = document.getElementById('tabbar');
  const $sheetRoot = document.getElementById('sheetRoot');
  const $toast = document.getElementById('toast');

  // ---------- helpers ----------
  const ss = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} },
  };
  const ls = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };
  // Build 39: Settings › App › Low-stock warnings switch (on unless switched off).
  const lowPrefs = { on: () => ls.get('lowWarn') !== 'off', set: (on) => { ls.set('lowWarn', on ? 'on' : 'off'); DB.setWarnings(on); } };
  DB.setWarnings(lowPrefs.on());
  // Build 40: Settings › App › Appearance. 'auto' follows the phone's light/dark setting.
  const LOOKS = [
    ['auto', 'Match phone (light or dark)'],
    ['light', 'Light'],
    ['dark', 'Dark'],
    ['contrast', 'High contrast (for bright sun)'],
  ];
  const COLOURS = [
    ['blue', 'Blue', '#1f6feb'],
    ['teal', 'Teal', '#0b7a83'],
    ['purple', 'Purple', '#7537e0'],
    ['orange', 'Orange', '#c2410c'],
    ['graphite', 'Graphite', '#39424f'],
  ];
  const lookPrefs = {
    get: () => { const v = ls.get('look'); return LOOKS.some(l => l[0] === v) ? v : 'auto'; },
    colour: () => { const v = ls.get('colour'); return COLOURS.some(c => c[0] === v) ? v : 'blue'; },
    apply: () => {
      const v = lookPrefs.get(), c = lookPrefs.colour();
      const root = document.documentElement;
      if (v === 'auto') delete root.dataset.theme; else root.dataset.theme = v;
      if (c === 'blue') delete root.dataset.accent; else root.dataset.accent = c;
      const dark = v === 'dark' || (v === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
      const meta = document.querySelector('meta[name=theme-color]');
      if (meta) meta.content = v === 'contrast' ? '#ffffff' : dark ? '#0f1216' : '#f4f6fa';
    },
    set: (v) => { ls.set('look', v); lookPrefs.apply(); },
    setColour: (c) => { ls.set('colour', c); lookPrefs.apply(); },
  };
  lookPrefs.apply();
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => lookPrefs.apply()); } catch {}
  // 1.23: the online barcode lookup was removed; forget its old settings.
  try { localStorage.removeItem('lookupOn'); localStorage.removeItem('lookupRelay'); } catch {}
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content; };

  let urls = [];
  const blobUrl = (b) => { const u = URL.createObjectURL(b); urls.push(u); return u; };

  /** "Today, 9:41 PM" · "Yesterday" · "Fri, Nov 20, 3:05 PM". dateOnly leaves the time off. */
  const fmtWhen = (iso, dateOnly = false) => {
    const d = new Date(iso);
    const today = new Date();
    const y = new Date(); y.setDate(today.getDate() - 1);
    const time = dateOnly ? '' : `, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    if (d.toDateString() === today.toDateString()) return `Today${time}`;
    if (d.toDateString() === y.toDateString()) return `Yesterday${time}`;
    const sameYear = d.getFullYear() === today.getFullYear();
    return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }) + time;
  };
  /** Local calendar date as YYYY-MM-DD (what <input type="date"> uses). */
  const toDateInput = (d = new Date()) => {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  /** A picked YYYY-MM-DD at the clock time of `timeFrom` (keeps entries on that day in order). */
  const dateAt = (ymd, timeFrom = new Date()) => {
    const [y, m, d] = ymd.split('-').map(Number);
    const t = new Date(timeFrom);
    return new Date(y, m - 1, d, t.getHours(), t.getMinutes(), t.getSeconds(), t.getMilliseconds()).toISOString();
  };
  /** A number with thousands commas, e.g. 10553 → 10,553 (1.28). For screens only, never CSV. */
  const N = (n) => typeof n === 'number' && isFinite(n) ? n.toLocaleString('en-US') : String(n ?? '');
  /** "removed or moved out", "added, removed or moved in". */
  const orList = (a) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a[a.length - 1]}`;
  const signed = (n) => `${n > 0 ? '+' : '−'}${N(Math.abs(n))}`;
  // 1.30: project names, so a move between projects can name the other project.
  let PNAME = {};
  const isXfer = (m) => m.kind === 'xout' || m.kind === 'xin';
  const isMv = (m) => m.kind === 'move' || isXfer(m);
  const mvQty = (m) => m.kind === 'move' ? m.qty : Math.abs(m.delta);
  const otherProj = (m) => PNAME[m.peerProjectId] || 'another project';
  const moveLabel = (m) => m.kind === 'count' ? 'Count correction' : m.kind === 'move' ? 'Moved'
    : m.kind === 'xout' ? `Moved to ${otherProj(m)}` : m.kind === 'xin' ? `Moved from ${otherProj(m)}` : m.delta > 0 ? 'Added' : 'Removed';
  /** "Added 5", "Moved 10 to Eastside" (HTML). */
  // 1.33: p (the product) adds its unit: "Added 4 boxes".
  const qWords = (n, p) => p ? NU(n, p) : N(n);
  const entryWhat = (m, p) => isXfer(m) ? `Moved ${qWords(mvQty(m), p)} ${m.kind === 'xout' ? 'to' : 'from'} ${esc(otherProj(m))}` : `${moveLabel(m)} ${qWords(mvQty(m), p)}`;
  const badgeHtml = (m) => `<div class="d ${isMv(m) ? 'mv' : m.delta > 0 ? 'in' : 'out'}">${isMv(m) ? `⇄${N(mvQty(m))}` : signed(m.delta)}</div>`;
  /** For CSV: [quantity, from location, from owner, to location, to owner] of an entry. */
  const csvMove = (m) => m.kind === 'move' ? [m.qty, orName(m.location), orName(m.owner), orName(m.toLocation), orName(m.toOwner)]
    : m.kind === 'xout' ? [m.delta, orName(m.location), orName(m.owner), orName(m.peerLocation), orName(m.peerOwner)]
    : m.kind === 'xin' ? [m.delta, orName(m.peerLocation), orName(m.peerOwner), orName(m.location), orName(m.owner)]
    : [m.delta, orName(m.location), orName(m.owner), '', ''];
  const productName = (p) => p.partNumber || p.description || 'Untitled';
  const plural = (n, w) => `${N(n)} ${w}${n === 1 ? '' : 's'}`;

  // ---------- units (1.33) ----------
  // Each product has one unit, the same in every project. Feet, meters and units the person
  // adds can hold decimals; Each, Box, Bag and Spool are whole numbers. A box can also say how
  // many are in one ("Box of 100"), only as a reminder: counts stay in boxes.
  const UNITS = [
    { key: 'each', name: 'Each', one: 'each', many: 'each' },
    { key: 'ft', name: 'Feet', one: 'ft', many: 'ft', dec: true },
    { key: 'm', name: 'Meters', one: 'm', many: 'm', dec: true },
    { key: 'box', name: 'Box', one: 'box', many: 'boxes', pack: true },
    { key: 'bag', name: 'Bag', one: 'bag', many: 'bags' },
    { key: 'spool', name: 'Spool', one: 'spool', many: 'spools' },
  ];
  /** "Roll" → "rolls", "Case" → "cases", "Battery" → "batteries"; "pcs" stays. */
  const pluralWord = (w) => /s$/i.test(w) ? w : /(x|z|ch|sh)$/i.test(w) ? `${w}es` : /[^aeiou]y$/i.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`;
  /** The unit of a product (or a unit key / added unit name). */
  const unitOf = (x) => {
    const k = String((typeof x === 'string' ? x : x?.unit) || 'each');
    const u = UNITS.find(v => v.key === k);
    if (u) return u;
    const w = k.toLowerCase();
    return { key: k, name: k, one: w, many: pluralWord(w), dec: true, custom: true };
  };
  const uWord = (p, n) => n === 1 ? unitOf(p).one : unitOf(p).many;
  /** "14 boxes", "630 ft", "24" (build 41: Each is left out of sentences: "Moved 3"). */
  const NU = (n, p) => `${N(n)}${uTail(p, n)}`;
  /** The unit after a number in a sentence, with its space: " boxes", " ft", or '' for Each. */
  const uTail = (p, n) => unitOf(p).key === 'each' ? '' : ` ${uWord(p, n)}`;
  /** Title-case word for labels: "Boxes removed", "Feet added". */
  const uCap = (p) => { const u = unitOf(p); const w = u.key === 'ft' ? 'Feet' : u.key === 'm' ? 'Meters' : u.key === 'each' ? 'Quantity' : u.many; return w[0].toUpperCase() + w.slice(1); };
  /** "Box of 100", or '' (the reminder only shows on boxes). */
  const packText = (p) => unitOf(p).pack && p?.perUnit ? `Box of ${N(p.perUnit)}` : '';
  /** The Unit dropdown: built-in units and the ones the person added, A to Z (build 38), then
   *  "Add a new unit…". */
  const unitOptionsHtml = (cur, added) => {
    const extra = [...new Set([...added, ...(UNITS.some(u => u.key === cur) ? [] : [cur])])].filter(Boolean);
    return [...UNITS.map(u => [u.key, u.name]), ...extra.map(k => [k, k])]
      .sort((a, b) => a[1].localeCompare(b[1], undefined, { sensitivity: 'base' }))
      .map(([k, n]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(n)}</option>`).join('')
      + '<option value="__new">+ Add a new unit…</option>';
  };
  /** Reads a quantity box: decimals (2 places) for units that allow them, else whole numbers. */
  const readQty = (v, p) => { const n = unitOf(p).dec ? DB.q2(parseFloat(v)) : parseInt(v, 10); return isNaN(n) ? 0 : n; };
  /** step / min / inputmode for a quantity box. */
  const qtyAttrs = (p, min = 1) => unitOf(p).dec ? `inputmode="decimal" step="any" min="${min ? '0.01' : '0'}"` : `inputmode="numeric" step="1" min="${min}"`;

  const ICON = {
    plus: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
    chev: '<svg class="chev" viewBox="0 0 24 24" width="20" height="20"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    camera: '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    chart: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 20V11M12 20V5M19 20v-6"/></svg>',
    barcode: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3M7 8v8M10 8v8M13 8v8M17 8v8"/></svg>',
    text: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3M8 9V8h8v1M12 8v8M10 16h4"/></svg>',
    pencil: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
    torch: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M13 2L5 14h6l-1 8 8-12h-6z"/></svg>',
    box: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/></svg>',
  };

  // ---------- toast ----------
  let toastTimer;
  function toast(msg, actions = []) {
    clearTimeout(toastTimer);
    $toast.innerHTML = `<span class="msg">${esc(msg)}</span>` +
      actions.map((a, i) => `<button data-i="${i}">${esc(a.label)}</button>`).join('');
    $toast.hidden = false;
    $toast.querySelectorAll('button').forEach(b => b.onclick = () => { hideToast(); actions[+b.dataset.i].run(); });
    toastTimer = setTimeout(hideToast, actions.length ? 5000 : 2500);
  }
  function hideToast() { clearTimeout(toastTimer); $toast.hidden = true; }

  // ---------- bottom sheet ----------
  // Build 41: everything in #sheetRoot (sheets, camera, scanner, photo viewer) has _dismiss(),
  // which closes it properly (the camera stops). The phone's Back button uses it too.
  // onDismiss runs when a sheet is closed without picking a button.
  function dismissAll() { for (const el of [...$sheetRoot.children]) if (el._dismiss) el._dismiss(); else el.remove(); }
  function sheet(innerHtml, onMount, { still = false, onDismiss = null } = {}) {
    hideToast();
    const node = h(`<div class="backdrop ${still ? 'still' : ''}"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${innerHtml}</div></div>`);
    const back = node.firstElementChild;
    const close = () => back.remove();
    back._dismiss = () => { close(); onDismiss?.(); };
    back.addEventListener('click', (e) => { if (e.target === back) back._dismiss(); });
    dismissAll();
    $sheetRoot.append(back);
    onMount?.(back.querySelector('.sheet'), close);
    return close;
  }

  function confirmSheet(title, body, okLabel = 'Delete', noLabel = 'Cancel') {
    return new Promise((resolve) => {
      sheet(`<h3>${esc(title)}</h3><p class="desc">${esc(body)}</p>
        <div class="actions"><button class="btn" data-a="no">${esc(noLabel)}</button><button class="btn out" data-a="ok">${esc(okLabel)}</button></div>`,
        (el, close) => {
          el.querySelector('[data-a=no]').onclick = () => { close(); resolve(false); };
          el.querySelector('[data-a=ok]').onclick = () => { close(); resolve(true); };
        }, { onDismiss: () => resolve(false) });
    });
  }

  /** check(v): a warning to show under the box, or ''. The person can fix the text or save it anyway. */
  function textSheet(title, { value = '', placeholder = '', label = 'Save', multiline = false, check = null } = {}) {
    return new Promise((resolve) => {
      const field = multiline
        ? `<textarea class="input" name="v" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
        : `<input class="input" name="v" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" enterkeyhint="done">`;
      sheet(`<h3>${esc(title)}</h3><form>${field}<p class="hint warn-txt" data-warn hidden></p>
        <div class="actions"><button type="button" class="btn" data-a="no">Cancel</button><button class="btn primary">${esc(label)}</button></div></form>`,
        (el, close) => {
          const f = el.querySelector('form');
          const inp = f.elements.v;
          setTimeout(() => inp.focus(), 50);
          el.querySelector('[data-a=no]').onclick = () => { close(); resolve(null); };
          const okd = warnOnce(f, check);
          f.onsubmit = (e) => { e.preventDefault(); const v = inp.value.trim(); if (!okd(v)) return; close(); resolve(v); };
        });
    });
  }

  /** Shows check(v)'s warning in the form's [data-warn] line the first time a value is saved.
   *  Saving the same value again goes ahead. */
  function warnOnce(f, check) {
    let seen = null;
    const p = f.querySelector('[data-warn]'), b = f.querySelector('.btn.primary'), label = b.textContent;
    f.addEventListener('input', () => { p.hidden = true; b.textContent = label; seen = null; });
    return (v) => {
      const msg = check && v !== seen ? check(v) : '';
      if (!msg) return true;
      seen = v; p.textContent = msg; p.hidden = false; b.textContent = 'Use it anyway';
      return false;
    };
  }

  function menuSheet(title, items, desc = '') {
    sheet(`<h3>${esc(title)}</h3>${desc ? `<p class="desc" style="margin-top:-8px">${esc(desc)}</p>` : ''}<div class="menu">${items.map((it, i) =>
      `<button class="btn ${it.danger ? 'danger' : ''}" data-i="${i}">${esc(it.label)}</button>`).join('')}
      <button class="btn ghost" data-close>Cancel</button></div>`,
      (el, close) => {
        el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { close(); items[+b.dataset.i].run(); });
        el.querySelector('[data-close]').onclick = close;
      });
  }

  // ---------- locations & owners ----------
  const NOT_SET = 'Not set';
  const placeLabel = (l, o) => `${l || NOT_SET} · ${o || NOT_SET}`;
  const nameHtml = (n) => n ? esc(n) : `<span class="unset">${NOT_SET}</span>`;
  const placeHtml = (l, o) => `${nameHtml(l)} · ${nameHtml(o)}`;
  const lastPlace = {
    get: (pid) => { try { return JSON.parse(ls.get(`lastPlace:${pid}`)) || {}; } catch { return {}; } },
    set: (pid, v) => ls.set(`lastPlace:${pid}`, JSON.stringify(v)),
  };

  // People (1.6): one app-wide list (Lists › Team Members since 1.10). The last name picked on this
  // phone is preselected, so a person using their own phone picks it once.
  const lastPerson = { get: () => ls.get('lastPerson') || '', set: (v) => { if (v) ls.set('lastPerson', v); } };
  const personStart = (people, entry) => entry ? (entry.person || '') : people.includes(lastPerson.get()) ? lastPerson.get() : null;
  const personHtml = (people, entry) => pickHtml('who', 'Team Member', people, personStart(people, entry), 'team member');
  const WHO_MSG = 'Choose or type the team member doing this';

  // Storage locations and product owners (1.10): one app-wide list of each, loaded on
  // every render. Each project's own names (project.locations / owners) show first.
  let NAMES = { locations: [], owners: [] };
  const refreshNames = async () => {
    [NAMES, PNAME] = await Promise.all([DB.listNames().catch(() => NAMES), DB.projectNames().catch(() => PNAME)]);
  };
  const nameSort = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  /** Build 41: "bin a " and "Bin A" are the same name. */
  const tidyName = (v) => (v || '').replace(/\s+/g, ' ').trim();
  const sameName = (a, b) => tidyName(a).toLowerCase() === tidyName(b).toLowerCase();
  /** The name to rename `from` to, or null. When it's already another name on the list, asks
   *  first, because the two become one everywhere and can't be split again. */
  async function renameTo(from, typed, names) {
    const v = tidyName(typed);
    if (!v || v === from) return null;
    const other = names.find(n => n !== from && sameName(n, v));
    if (!other) return v;
    return await confirmSheet(`Combine with “${other}”?`, `“${other}” is already on the list. “${from}” will become “${other}” in every project and in all of History. This can't be undone, so the two can't be split again.`, 'Combine') ? other : null;
  }
  /** A warning when another project already has this name, or ''. */
  const projNameCheck = async (exceptId = null) => {
    const all = (await DB.listProjects()).filter(p => p.id !== exceptId);
    return (v) => { const p = all.find(x => sameName(x.name, v)); return p ? `You already have “${p.name}”${p.archivedAt ? ' (archived)' : ''}. Pick a different name so you can tell them apart.` : ''; };
  };
  /** For pickHtml: { all, top } where top is what this project uses. */
  const namesFor = (project, kind) => ({ all: NAMES[kind], top: project?.[kind] || [] });
  /** The project's product owner when it has exactly one (preselected on new stock). */
  const soleOwner = (project) => (project?.owners || []).length === 1 ? project.owners[0] : null;
  const locPick = (project, value) => pickHtml('loc', 'Storage Location', namesFor(project, 'locations'), value, 'storage location');
  const ownPick = (project, value) => pickHtml('own', 'Product Owner', namesFor(project, 'owners'), value, 'product owner');

  /** A dropdown of names with "+ New …" that opens a text box. names is a list, or
   *  { all, top }: top (the project's own names) shows first under "This project".
   *  value: the name to preselect; '' preselects "Not set" (old entries); null = none. */
  function pickHtml(name, label, names, value, word) {
    const all = Array.isArray(names) ? names : names.all || [];
    const top = Array.isArray(names) ? [] : [...new Set(names.top || [])].sort(nameSort);
    const rest = all.filter(n => !top.includes(n));
    if (value && !top.includes(value) && !rest.includes(value)) (top.length ? top : rest).unshift(value);
    const list = [...top, ...rest];
    const sel = value == null ? (list.length ? '__none' : '__new') : value === '' ? '__notset' : value;
    const opts = (l) => l.map(n => `<option value="${esc(n)}" ${sel === n ? 'selected' : ''}>${esc(n)}</option>`).join('');
    return `<div class="field pick"><label><span>${label}</span>
      <select class="input" name="${name}" data-pick>
        ${list.length ? `<option value="__none" disabled ${sel === '__none' ? 'selected' : ''}>Choose ${word}…</option>` : ''}
        ${value === '' ? `<option value="__notset" selected>${NOT_SET}</option>` : ''}
        ${top.length && rest.length ? `<optgroup label="This project">${opts(top)}</optgroup><optgroup label="Other ${word}s">${opts(rest)}</optgroup>` : opts(list)}
        <option value="__new" ${sel === '__new' ? 'selected' : ''}>+ New ${word}…</option>
      </select></label>
      <input class="input new-name" name="${name}New" placeholder="New ${word} name" autocomplete="off" enterkeyhint="done" ${sel === '__new' ? '' : 'hidden'}>
    </div>`;
  }
  function wirePicks(el, onChange) {
    el.querySelectorAll('select[data-pick]').forEach(s => {
      const inp = s.form.elements[`${s.name}New`];
      s.addEventListener('change', () => {
        inp.hidden = s.value !== '__new';
        if (!inp.hidden) setTimeout(() => inp.focus(), 30);
        onChange?.();
      });
      inp.addEventListener('input', () => onChange?.());
    });
  }
  /** The chosen name ('' = Not set), or null when nothing is chosen yet. */
  function readPick(f, name) {
    const v = f.elements[name].value;
    if (v === '__none') return null;
    if (v === '__notset') return '';
    if (v === '__new') {   // build 41: a typed name that is already on the list uses that one
      const typed = tidyName(f.elements[`${name}New`].value);
      return [...f.elements[name].options].map(o => o.value).find(o => !o.startsWith('__') && sameName(o, typed)) || typed || null;
    }
    return v;
  }
  /** Dropdown of the places that hold stock: "Bin A · Us (10)". */
  // build 38: p (the product) adds the unit: "Bin A · Us (12.5 ft)"
  function fromHtml(buckets, chosen, p = null) {
    const sel = chosen != null ? chosen : buckets.length === 1 ? 0 : -1;
    return `<label class="field"><span>Take from</span>
      <select class="input" name="from">
        ${sel < 0 ? `<option value="" disabled selected>Choose where from…</option>` : ''}
        ${buckets.map((b, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(placeLabel(b.location, b.owner))} (${esc(p ? NU(b.qty, p) : N(b.qty))})</option>`).join('')}
      </select></label>`;
  }
  const qtyAt = (buckets, l, o) => buckets.find(b => b.location === (l || '') && b.owner === (o || ''))?.qty || 0;

  /** Stock per place for a product, leaving out one entry (the one being edited). */
  const bucketsWithout = (moves, entry) => DB.bucketsOf(entry ? moves.filter(m => m.id !== entry.id) : moves);

  const dateHtml = (v, today) => `<label class="field"><span>Date</span>
    <input class="input" name="date" type="date" value="${v}" max="${today}" required></label>`;
  // 1.32: withAll adds an "All" button that fills in everything at the "Take from" place.
  // 1.33: p (the product) sets the unit: the label names it and feet/meters take decimals.
  // Build 41: a div, not a <label>: tapping a label taps the first button inside it, the −.
  const qtyHtml = (label, v, min = 1, withAll = false, p = null) => `<div class="field"><span>${label}</span>
    <div class="stepper">
      <button type="button" class="qbtn minus" data-s="-1" aria-label="One less">−</button>
      <input class="input" name="qty" type="number" ${qtyAttrs(p, min)} value="${v}" aria-label="${label}" required>
      <button type="button" class="qbtn plus" data-s="1" aria-label="One more">+</button>
      ${withAll ? `<button type="button" class="qbtn all" data-a="all" disabled aria-label="All of it"><span>All</span><small>–</small></button>` : ''}
    </div></div>`;
  /** 1.32: wires the All button. avail() is how many are at the chosen "Take from" place
   *  (null when none is chosen). While "All" is on, picking another place follows it.
   *  Returns refresh(), to call when the place changes. */
  function wireAll(el, f, avail, onQty) {
    const b = el.querySelector('[data-a=all]');
    if (!b) return () => {};
    const q = f.elements.qty;
    let following = false;
    const paint = () => {
      const a = avail();
      b.disabled = !(a > 0);
      b.querySelector('small').textContent = a > 0 ? N(a) : '–';
      const on = a > 0 && parseFloat(q.value) === a;
      b.classList.toggle('on', on);
      return a;
    };
    b.onclick = () => { const a = avail(); if (!(a > 0)) return; q.value = a; following = true; onQty(); paint(); navigator.vibrate?.(15); };
    q.addEventListener('input', () => { following = false; paint(); });
    el.querySelectorAll('[data-s]').forEach(x => x.addEventListener('click', () => { following = false; paint(); }));
    return () => { const a = avail(); if (following && a > 0) { q.value = a; onQty(); } paint(); };
  }
  const noteHtml = (v, ph) => `<label class="field"><span>Note (optional)</span>
    <input class="input" name="note" value="${esc(v)}" placeholder="${esc(ph)}" autocomplete="off" enterkeyhint="done"></label>
    <div class="chips" hidden></div>`;

  /** Recent-note chips under a Note box. Returns a function that swaps in a new list of
   *  notes (Add inventory reloads them when the project changes). onPick runs after a chip is tapped. */
  function wireNoteChips(el, noteEl, notes, onPick) {
    const chips = el.querySelector('.chips');
    if (!noteEl || !chips) return () => {};
    const drawChips = () => {
      const t = noteEl.value.trim().toLowerCase();
      const list = notes.filter(n => n.toLowerCase() !== t && (!t || n.toLowerCase().includes(t))).slice(0, 5);
      chips.hidden = !list.length;
      chips.innerHTML = list.length ? `<span class="chips-lbl">Recent notes</span>` +
        list.map(n => `<button type="button" class="chip">${esc(n)}</button>`).join('') : '';
    };
    chips.onclick = (e) => { const c = e.target.closest('.chip'); if (c) { noteEl.value = c.textContent; drawChips(); onPick?.(); } };
    noteEl.oninput = drawChips;
    drawChips();
    return (next) => { notes = next || []; drawChips(); };
  }
  /** Recent-note chips, the quantity stepper and the date rules shared by every stock form. */
  function wireCommon(el, f, notes, onQty, min = 1, p = null) {
    const q = f.elements.qty;
    wireNoteChips(el, f.elements.note, notes);
    const qty = () => readQty(q.value, p);
    q.oninput = onQty;
    // − stops at 1 (0 for a count); a decimal like 0.5 ft stays as it is rather than jumping up
    el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
      const n = qty(), next = DB.q2(n + (+b.dataset.s));
      q.value = next >= min ? next : Math.min(n, Math.max(min, next)) || min; onQty();
    });
    return qty;
  }
  /** { at, dateOnly } from the date box, or null (with a toast) if it's not valid. */
  /** 1.28: a back-dated (or edited) entry can't take stock from a place before it got there.
   *  Returns the message to show, or '' when the dates work out. */
  function dipMsg(moves, entry, cand) {
    const next = moves.filter(m => !entry || m.id !== entry.id).concat({ createdAt: entry ? entry.createdAt : new Date().toISOString(), ...cand });
    const d = DB.firstNewDip(moves, next);
    if (!d) return '';
    return `On ${fmtDay(toDateInput(new Date(d.at)))}, ${placeLabel(d.location, d.owner)} didn't have enough yet (it would go to ${signed(d.qty)}). Pick a later date, or change the date the stock was added.`;
  }
  function readDate(f, today, entry, startDate) {
    const date = f.elements.date.value;
    if (!date) { toast('Pick a date'); return null; }
    if (date > today) { toast("The date can't be in the future"); return null; }
    if (entry && date === startDate) return { at: entry.at, dateOnly: !!entry.dateOnly };
    if (!entry && date === today) return { at: new Date().toISOString(), dateOnly: false };
    return { at: dateAt(date, entry ? new Date(entry.at) : new Date()), dateOnly: true };
  }

  // Project choice (1.11): Add, Move and Remove from the Inventory tab ask for the project too.
  // choices = [{ product, project }]; for Add, a project that doesn't have the product yet
  // has a stub product (no id) that is created when the stock is saved.
  const projChoiceHtml = (choices, product, label = 'Project') => !choices ? '' : `<label class="field"><span>${label}</span>
    <select class="input" name="proj">${choices.map((c, i) => `<option value="${i}" ${c.product === product ? 'selected' : ''}>${esc(c.project.name)} ${c.product.id ? `(${esc(NU(c.product.stock, c.product))} in stock)` : '(new in this project)'}</option>`).join('')}</select></label>`;
  /** What the person already filled in, so switching project keeps it. */
  const formVals = (f) => Object.fromEntries(['date', 'who', 'whoNew', 'qty', 'note', 'lowStockAt'].filter(k => f.elements[k]).map(k => [k, f.elements[k].value]));
  function applyVals(f, v) {
    if (!v) return;
    for (const [k, val] of Object.entries(v)) {
      const e = f.elements[k];
      if (!e || (k === 'lowStockAt')) continue;
      if (e.tagName === 'SELECT' && ![...e.options].some(o => o.value === val)) continue;
      e.value = val;
    }
    if (f.elements.whoNew) f.elements.whoNew.hidden = f.elements.who.value !== '__new';
  }
  /** Re-opens the same form for another project when the Project dropdown changes. */
  function wireProjChoice(f, choices, close, resolve, reopen) {
    if (!f.elements.proj) return;
    f.elements.proj.onchange = async () => {
      const c = choices[+f.elements.proj.value];
      const keep = formVals(f);
      resolve(await reopen(c.product, { choices, keep, still: true }));
    };
  }

  /** Add stock, remove stock, or edit an existing entry: date, place, quantity, optional note.
   *  dir is 'in' or 'out'. Pass `entry` to edit it. Resolves with
   *  { delta, at, dateOnly, note, location, owner } or null if cancelled. */
  async function movementSheet(product, dir, entry = null, opts = {}) {
    const isOut = dir === 'out';
    const isCount = entry?.kind === 'count';
    const { choices, keep, still } = opts;
    const [notes, project, moves, people] = await Promise.all([
      DB.recentNotes(product.projectId).catch(() => []), DB.getProject(product.projectId), product.id ? DB.listMovements(product.id) : [], DB.listPeople(),
    ]);
    const today = toDateInput();
    const base = bucketsWithout(moves, entry);        // stock per place without this entry
    const baseTotal = entry ? product.stock - entry.delta : product.stock;
    const startQty = entry ? Math.abs(entry.delta) : 1;
    const startDate = entry ? toDateInput(new Date(entry.at)) : today;
    const verb = entry ? 'Save' : isOut ? 'Remove' : 'Add';
    const title = entry ? `Edit ${isCount ? 'count correction' : isOut ? 'removal' : 'addition'}` : isOut ? 'Remove stock' : 'Add stock';
    // Remove: pick one of the places that hold stock. Add: pick location and owner.
    const sources = isOut ? base.filter(b => b.qty > 0 || (entry && b.location === (entry.location || '') && b.owner === (entry.owner || ''))) : [];
    if (isOut && entry && !sources.some(b => b.location === (entry.location || '') && b.owner === (entry.owner || ''))) {
      sources.push({ location: entry.location || '', owner: entry.owner || '', qty: 0 });
    }
    const last = lastPlace.get(product.projectId);
    const startLoc = entry ? (entry.location || '') : (project.locations || []).includes(last.location) ? last.location : null;
    const startOwner = entry ? (entry.owner || '') : (project.owners || []).includes(last.owner) ? last.owner : soleOwner(project);
    const startFrom = entry && isOut ? sources.findIndex(b => b.location === (entry.location || '') && b.owner === (entry.owner || '')) : null;
    return new Promise((resolve) => {
      sheet(`<h3>${title}</h3>
        <p class="desc" style="margin-top:-8px">${esc(productName(product))}</p>
        ${!entry && !isOut && product.id && !product.barcode ? `<div class="bc-link"><button type="button" class="link-btn" data-a="linkbc">${ICON.barcode}Scan its barcode</button>
          <small class="hint">so next time, scanning it finds this product</small></div>` : ''}
        <form class="move-form">
          ${projChoiceHtml(choices, product)}
          ${dateHtml(startDate, today)}
          ${personHtml(people, entry)}
          ${isOut ? fromHtml(sources, startFrom, product)
            : locPick(project, startLoc) + ownPick(project, startOwner)}
          ${qtyHtml(`${uCap(product)} ${isOut ? 'removed' : 'added'}`, startQty, 1, isOut && !isCount, product)}
          <div class="preview" aria-live="polite"></div>
          ${noteHtml(entry?.note, isOut ? 'e.g. 10 for sections 15A' : 'e.g. delivery from supplier, PO 5521')}
          ${entry || isOut || !DB.warnOn() || product.lowOff ? '' : `<label class="field"><span>Low-stock warning (optional)</span>
            <input class="input" name="lowStockAt" type="number" ${qtyAttrs(product, 0)} value="${product.lowStockAt ?? ''}" placeholder="Off">
            <small class="hint low-hint"></small>
          </label>`}
          <div class="actions">
            <button type="button" class="btn" data-a="no">Cancel</button>
            <button class="btn ${entry ? 'primary' : isOut ? 'out' : 'in'}">${verb}</button>
          </div>
        </form>`,
        (el, close) => {
          const f = el.querySelector('form');
          const preview = el.querySelector('.preview');
          const place = () => {
            if (isOut) { const b = sources[parseInt(f.elements.from.value, 10)]; return b ? { location: b.location, owner: b.owner } : null; }
            const l = readPick(f, 'loc'), o = readPick(f, 'own');
            return { location: l, owner: o };
          };
          const draw = () => {
            const n = qty(), pl = place();
            const totalAfter = DB.q2(baseTotal + (isOut ? -n : n));
            let html = '';
            if (pl && pl.location != null && pl.owner != null) {
              const here = qtyAt(base, pl.location, pl.owner);
              const hereAfter = DB.q2(here + (isOut ? -n : n));
              html += `${esc(placeLabel(pl.location, pl.owner))}: <b>${N(here)}</b> → <b class="${hereAfter < 0 ? 'bad' : ''}">${N(hereAfter)}</b>${isOut && here > 0 && hereAfter === 0 ? ' <span class="muted">(empty)</span>' : ''}<br>`;
            }
            html += `Total ${entry ? 'now' : 'in stock'} <b>${N(product.stock)}</b> → <b class="${totalAfter < 0 ? 'bad' : ''}">${N(totalAfter)}</b>${esc(uTail(product, totalAfter))} after`;
            preview.innerHTML = html;
            const lowEl = f.elements.lowStockAt, hint = el.querySelector('.low-hint');
            if (lowEl && hint) {
              const lv = lowEl.value.trim() === '' ? null : readQty(lowEl.value, product);
              const on = lv != null && !isNaN(lv) && totalAfter <= lv;
              hint.textContent = lv == null || isNaN(lv) ? 'Warn when the total is at or below this number. Leave empty for no warning.'
                : on ? `The total after (${N(totalAfter)}) is at or below ${N(lv)}, so this product will show Low.` : `Warns when the total is ${NU(lv, product)} or less.`;
              hint.classList.toggle('low-txt', on);
            }
          };
          applyVals(f, keep);
          const qty = wireCommon(el, f, notes, draw, 1, product);
          wirePicks(el, draw);
          const allRefresh = wireAll(el, f, () => { const pl = isOut ? place() : null; return pl ? qtyAt(base, pl.location, pl.owner) : null; }, draw);
          if (f.elements.from) f.elements.from.onchange = () => { allRefresh(); draw(); };
          if (f.elements.lowStockAt) f.elements.lowStockAt.oninput = draw;
          wireProjChoice(f, choices, close, resolve, (p, o) => movementSheet(p, dir, null, o));
          allRefresh();
          draw();
          const linkBtn = el.querySelector('[data-a=linkbc]');
          if (linkBtn) linkBtn.onclick = () => scanCode(async (v) => {
            const box = linkBtn.parentElement;
            if (!isStoreBarcode(v)) { toast(`${v} isn't a store barcode (UPC or EAN), so nothing was linked`); return; }
            const r = await linkBarcode(product, v);
            if (r.taken) { toast(`That barcode is already linked to ${r.taken}`); return; }
            product.barcode = v;
            box.innerHTML = `<div class="bc-line"><span class="bc-code">${ICON.barcode}${esc(v)}</span><span class="grow">Barcode linked. Next time, scanning it finds this product.</span></div>`;
            navigator.vibrate?.(30);
          }, { title: 'Scan its barcode', mode: 'code' });
          el.querySelector('[data-a=no]').onclick = () => { close(); resolve(null); };
          f.onsubmit = (e) => {
            e.preventDefault();
            const pl = place();
            const person = readPick(f, 'who');
            if (person == null) { toast(WHO_MSG); return; }
            if (isOut && !pl) { toast('Choose where it comes from'); return; }
            if (!isOut && pl.location == null) { toast('Choose or type a storage location'); return; }
            if (!isOut && pl.owner == null) { toast('Choose or type a product owner'); return; }
            const n = qty();
            if (!(n > 0)) { toast('Enter a quantity above 0'); f.elements.qty.focus(); return; }
            if (isOut) {
              const here = qtyAt(base, pl.location, pl.owner);
              if (n > here) { toast(`Only ${NU(here, product)} at ${placeLabel(pl.location, pl.owner)}`); f.elements.qty.value = here; draw(); return; }
            }
            let lowStockAt;            // undefined = unchanged
            if (f.elements.lowStockAt) {
              const raw = f.elements.lowStockAt.value.trim();
              const v = raw === '' ? null : unitOf(product).dec ? parseFloat(raw) : parseInt(raw, 10);
              if (raw !== '' && (isNaN(v) || v < 0)) { toast('Low-stock warning must be 0 or more'); return; }
              if (v !== (product.lowStockAt ?? null)) lowStockAt = v;
            }
            const d = readDate(f, today, entry, startDate);
            if (!d) return;
            const dip = dipMsg(moves, entry, { kind: isCount ? 'count' : isOut ? 'out' : 'in', delta: isOut ? -n : n, ...d, location: pl.location, owner: pl.owner });
            if (dip) { toast(dip); return; }
            if (!isOut) lastPlace.set(product.projectId, pl);
            if (!entry) lastPerson.set(person);
            close();
            resolve({ delta: isOut ? -n : n, ...d, note: f.elements.note.value, ...pl, person, lowStockAt, product });
          };
        }, { still });
    });
  }

  /** Move stock from one place to another (or edit a move). 1.30: "Move to" can also pick
   *  another project; the stock then leaves this project and arrives in that one (the product
   *  is added there if needed). entry: a 'move' or the 'xout' half of a move between projects. */
  async function moveSheet(product, entry = null, opts = {}) {
    const { choices, keep, still } = opts;
    const xEdit = !!entry && entry.kind === 'xout';
    const [notes, project, moves, people, projects, inv] = await Promise.all([
      DB.recentNotes(product.projectId).catch(() => []), DB.getProject(product.projectId), DB.listMovements(product.id), DB.listPeople(),
      entry && !xEdit ? [] : DB.listProjects(), entry && !xEdit ? null : inventoryItems({ withArchived: xEdit }),
    ]);
    const today = toDateInput();
    const base = bucketsWithout(moves, entry);
    const same = (b, l, o) => b.location === (l || '') && b.owner === (o || '');
    const sources = base.filter(b => b.qty > 0 || (entry && same(b, entry.location, entry.owner)));
    if (entry && !sources.some(b => same(b, entry.location, entry.owner))) sources.push({ location: entry.location || '', owner: entry.owner || '', qty: 0 });
    const startFrom = entry ? sources.findIndex(b => same(b, entry.location, entry.owner)) : null;
    const startDate = entry ? toDateInput(new Date(entry.at)) : today;
    // Where it can go: this project first, then the other projects (with this product's copy
    // there, if any). Editing a move between projects keeps its project.
    const item = inv?.items.find(i => i.key === invKey(product));
    const copyIn = (pid) => item?.rows.find(r => r.project.id === pid) || null;
    let targets = [{ project, product, moves, base }];
    let peer = null;
    if (xEdit) {
      const c = copyIn(entry.peerProjectId);
      peer = c?.moves.find(m => m.id === entry.peerId) || null;
      targets = [{ project: c?.project || { id: entry.peerProjectId, name: otherProj(entry) }, product: c?.product || null, moves: c?.moves || [],
        base: bucketsWithout(c?.moves || [], peer) }];
    } else if (!entry) {
      for (const pr of projects.filter(x => x.id !== product.projectId && !x.archivedAt)) {
        const c = copyIn(pr.id);
        targets.push({ project: pr, product: c?.product || null, moves: c?.moves || [], base: DB.bucketsOf(c?.moves || []) });
      }
    }
    const projOpt = (t, i) => `<option value="${i}">${esc(t.project.name)} ${t.product === product ? '(this project)' : t.product ? `(${esc(NU(t.product.stock, t.product))} in stock)` : '(new here)'}</option>`;
    const toPicks = (t, l, o) => `${locPick(t.project, l)}${ownPick(t.project, o)}`;
    return new Promise((resolve) => {
      sheet(`<h3>${xEdit ? 'Edit move between projects' : entry ? 'Edit move' : 'Move stock'}</h3>
        <p class="desc" style="margin-top:-8px">${esc(productName(product))}</p>
        <form class="move-form">
          ${projChoiceHtml(choices, product, 'From project')}
          ${dateHtml(startDate, today)}
          ${personHtml(people, entry)}
          ${fromHtml(sources, startFrom, product)}
          <div class="to-group">
            <div class="to-lbl">Move to</div>
            ${targets.length > 1 || xEdit ? `<label class="field"><span>Project</span>
              <select class="input" name="toProj" ${xEdit ? 'disabled' : ''}>${targets.map(projOpt).join('')}</select></label>` : ''}
            <div class="card banner xnote" hidden></div>
            <div class="to-picks">${toPicks(targets[0], entry ? (xEdit ? entry.peerLocation || '' : entry.toLocation || '') : null,
              entry ? (xEdit ? entry.peerOwner || '' : entry.toOwner || '') : null)}</div>
          </div>
          ${qtyHtml(`${uCap(product)} moved`, entry ? mvQty(entry) : 1, 1, true, product)}
          <div class="preview" aria-live="polite"></div>
          ${noteHtml(entry?.note, 'e.g. loaded on truck for site')}
          <div class="actions">
            <button type="button" class="btn" data-a="no">Cancel</button>
            <button class="btn primary">${entry ? 'Save' : 'Move'}</button>
          </div>
        </form>`,
        (el, close) => {
          const f = el.querySelector('form');
          const preview = el.querySelector('.preview'), xnote = el.querySelector('.xnote'), picks = el.querySelector('.to-picks');
          const from = () => sources[parseInt(f.elements.from.value, 10)] || null;
          const tgt = () => targets[f.elements.toProj && !xEdit ? +f.elements.toProj.value : 0];
          const other = () => xEdit || tgt().product !== product;
          // Owner usually stays the same when stock moves: follow the "from" owner until picked.
          let ownerTouched = !!entry;
          const followOwner = () => {
            const fr = from(), sel = f.elements.own;
            if (fr && !ownerTouched && fr.owner && [...sel.options].some(op => op.value === fr.owner)) {
              sel.value = fr.owner; f.elements.ownNew.hidden = true;
            }
          };
          const wireTo = (scope) => { f.elements.own.addEventListener('change', () => { ownerTouched = true; }); wirePicks(scope, draw); };
          const draw = () => {
            const n = qty(), fr = from(), l = readPick(f, 'loc'), o = readPick(f, 'own'), t = tgt();
            const lines = [];
            if (other()) {
              const srcTot = DB.q2(product.stock - (entry ? entry.delta : 0)), tTot = DB.q2((t.product?.stock || 0) - (peer ? peer.delta : 0));
              lines.push(`<b>${esc(project?.name || '')}</b>: <b>${N(srcTot)}</b> → <b class="${fr && fr.qty - n < 0 ? 'bad' : ''}">${N(DB.q2(srcTot - n))}</b>${esc(uTail(product, DB.q2(srcTot - n)))}`);
              if (fr) lines.push(`<span class="pv-sub">${esc(placeLabel(fr.location, fr.owner))}: ${N(fr.qty)} → ${N(DB.q2(fr.qty - n))}${fr.qty > 0 && fr.qty === n ? ' (empty)' : ''}</span>`);
              lines.push(`<b>${esc(t.project.name)}</b>: <b>${N(tTot)}</b> → <b>${N(DB.q2(tTot + n))}</b>${esc(uTail(product, DB.q2(tTot + n)))}`);
              if (l != null && o != null) { const q = qtyAt(t.base, l, o); lines.push(`<span class="pv-sub">${esc(placeLabel(l, o))}: ${N(q)} → ${N(DB.q2(q + n))}</span>`); }
            } else {
              if (fr) lines.push(`${esc(placeLabel(fr.location, fr.owner))}: <b>${N(fr.qty)}</b> → <b class="${fr.qty - n < 0 ? 'bad' : ''}">${N(DB.q2(fr.qty - n))}</b>${fr.qty > 0 && fr.qty === n ? ' <span class="muted">(empty)</span>' : ''}`);
              if (l != null && o != null) { const q = qtyAt(base, l, o); lines.push(`${esc(placeLabel(l, o))}: <b>${N(q)}</b> → <b>${N(DB.q2(q + n))}</b>`); }
              lines.push(`Total stays <b>${NU(product.stock, product)}</b>`);
            }
            preview.innerHTML = lines.join('<br>');
          };
          const setTarget = () => {
            const t = tgt();
            xnote.hidden = !!t.product || xEdit;
            if (!xnote.hidden) xnote.innerHTML = `${esc(productName(product))} isn't in <b>${esc(t.project.name)}</b> yet. It will be added there with the same description, photos and barcode.`;
            if (xEdit) return;
            // keep what was picked when the name is on the list (lists are app-wide)
            const l = readPick(f, 'loc'), o = readPick(f, 'own');
            picks.innerHTML = toPicks(t, l, o);
            wireTo(picks);
            if (o == null) followOwner();
            draw();
          };
          applyVals(f, keep);
          const qty = wireCommon(el, f, notes, draw, 1, product);
          const allRefresh = wireAll(el, f, () => from()?.qty ?? null, draw);
          f.elements.from.onchange = () => { followOwner(); allRefresh(); draw(); };
          wireTo(el);
          wireProjChoice(f, choices, close, resolve, (p, o) => moveSheet(p, null, o));
          if (f.elements.toProj && !xEdit) f.elements.toProj.onchange = setTarget;
          if (xEdit) setTarget();
          if (startFrom == null && sources.length === 1) f.elements.from.onchange();
          allRefresh();
          draw();
          el.querySelector('[data-a=no]').onclick = () => { close(); resolve(null); };
          f.onsubmit = (e) => {
            e.preventDefault();
            const fr = from(), l = readPick(f, 'loc'), o = readPick(f, 'own'), n = qty(), t = tgt();
            if (readPick(f, 'who') == null) { toast(WHO_MSG); return; }
            if (!fr) { toast('Choose where it comes from'); return; }
            if (l == null) { toast('Choose or type where it goes'); return; }
            if (o == null) { toast('Choose or type a product owner'); return; }
            const person = readPick(f, 'who');
            if (person == null) { toast(WHO_MSG); return; }
            if (!other() && fr.location === l && fr.owner === o) { toast('Pick a different storage location, product owner or project to move to'); return; }
            if (!(n > 0)) { toast('Enter a quantity above 0'); return; }
            if (n > fr.qty) { toast(`Only ${NU(fr.qty, product)} at ${placeLabel(fr.location, fr.owner)}`); f.elements.qty.value = fr.qty; draw(); return; }
            const d = readDate(f, today, entry, startDate);
            if (!d) return;
            const cand = other() ? { kind: 'xout', delta: -n, ...d, location: fr.location, owner: fr.owner }
              : { kind: 'move', delta: 0, qty: n, ...d, location: fr.location, owner: fr.owner, toLocation: l, toOwner: o };
            const dip = dipMsg(moves, entry, cand);
            if (dip) { toast(dip); return; }
            if (!entry) lastPerson.set(person);
            close();
            const common = { qty: n, ...d, note: f.elements.note.value, location: fr.location, owner: fr.owner, toLocation: l, toOwner: o, person, product };
            resolve(other() ? { kind: 'xfer', ...common, toProjectId: t.project.id, toProductId: t.product?.id || null, toName: t.project.name } : { kind: 'move', ...common });
          };
        }, { still });
    });
  }

  /** Correct the count at one place. */
  async function countSheet(product) {
    const [project, moves, people] = await Promise.all([DB.getProject(product.projectId), DB.listMovements(product.id), DB.listPeople()]);
    const buckets = DB.bucketsOf(moves);
    const held = buckets.filter(b => b.qty > 0);
    const one = held.length === 1 ? held[0] : null;
    const hasUnsetLoc = buckets.some(b => !b.location && b.qty), hasUnsetOwn = buckets.some(b => !b.owner && b.qty);
    return new Promise((resolve) => {
      sheet(`<h3>Correct stock count</h3>
        <p class="desc" style="margin-top:-8px">${esc(productName(product))}. Enter what is actually there for one storage location and product owner.</p>
        <form class="move-form">
          ${personHtml(people)}
          ${locPick(project, one ? one.location : hasUnsetLoc && !NAMES.locations.length ? '' : null)}
          ${ownPick(project, one ? one.owner : hasUnsetOwn && !NAMES.owners.length ? '' : soleOwner(project))}
          ${qtyHtml(`Actual count here${unitOf(product).key === 'each' ? '' : ` (${esc(unitOf(product).many)})`}`, one ? one.qty : 0, 0, false, product)}
          <div class="preview" aria-live="polite"></div>
          <div class="actions">
            <button type="button" class="btn" data-a="no">Cancel</button>
            <button class="btn primary">Set count</button>
          </div>
        </form>`,
        (el, close) => {
          const f = el.querySelector('form');
          // "Not set" stays choosable while old stock sits there.
          for (const [name, has] of [['loc', hasUnsetLoc], ['own', hasUnsetOwn]]) {
            const s = f.elements[name];
            if (has && ![...s.options].some(o => o.value === '__notset')) s.add(new Option(NOT_SET, '__notset'), 1);
          }
          const preview = el.querySelector('.preview');
          const draw = () => {
            const l = readPick(f, 'loc'), o = readPick(f, 'own');
            if (l == null || o == null) { preview.textContent = ''; return; }
            const here = qtyAt(buckets, l, o), n = qty();
            const tot = DB.q2(product.stock - here + n);
            preview.innerHTML = `Recorded at ${esc(placeLabel(l, o))}: <b>${N(here)}</b> → <b>${N(n)}</b><br>Total <b>${N(product.stock)}</b> → <b>${N(tot)}</b>${esc(uTail(product, tot))}`;
          };
          const qty = wireCommon(el, f, [], draw, 0, product);
          wirePicks(el, draw);
          draw();
          el.querySelector('[data-a=no]').onclick = () => { close(); resolve(null); };
          f.onsubmit = (e) => {
            e.preventDefault();
            const l = readPick(f, 'loc'), o = readPick(f, 'own'), n = qty();
            if (l == null) { toast('Choose or type a storage location'); return; }
            if (o == null) { toast('Choose or type a product owner'); return; }
            if (n < 0) { toast('Enter 0 or more'); return; }
            const person = readPick(f, 'who');
            if (person == null) { toast(WHO_MSG); return; }
            lastPerson.set(person);
            close();
            resolve({ location: l, owner: o, person, count: n });
          };
        });
    });
  }

  const entryPlaceHtml = (m) => m.kind === 'move' ? `${placeHtml(m.location, m.owner)} → ${placeHtml(m.toLocation, m.toOwner)}`
    : m.kind === 'xout' ? `From ${placeHtml(m.location, m.owner)} → ${placeHtml(m.peerLocation, m.peerOwner)}`
    : m.kind === 'xin' ? `From ${placeHtml(m.peerLocation, m.peerOwner)} → ${placeHtml(m.location, m.owner)}`
    : placeHtml(m.location, m.owner);

  /** Stock before and after one entry, from a product's entries (any order). */
  function balanceAt(moves, id) {
    const list = DB.sortMoves(moves, { newest: true });
    let bal = DB.q2(list.reduce((t, m) => t + m.delta, 0));
    for (const m of list) { const after = bal; bal = DB.q2(bal - m.delta); if (m.id === id) return { before: bal, after }; }
    return null;
  }

  /** Details of one History entry, with Edit and Delete (build 41: not in an archived project). */
  async function entrySheet(product, m, before, after, { lookOnly = false } = {}) {
    const edits = m.edits || [];
    const isMove = m.kind === 'move', xf = isXfer(m);
    // 1.30: a move between projects shows both ends; Edit and Delete change both projects.
    let peer = null, peerBal = null, srcP = product, out = m;
    if (xf) {
      const pm = await DB.listMovements(m.peerProductId).catch(() => []);
      peer = pm.find(x => x.id === m.peerId) || null;
      if (peer) peerBal = balanceAt(pm, peer.id);
      if (m.kind === 'xin' && peer) { out = peer; srcP = await DB.getProduct(m.peerProductId); }
    }
    const here = PNAME[m.projectId] || 'This project', there = otherProj(m);
    const [fromProj, toProj] = m.kind === 'xout' ? [here, there] : [there, here];
    const fromPlace = m.kind === 'xout' ? placeHtml(m.location, m.owner) : placeHtml(m.peerLocation, m.peerOwner);
    const toPlace = m.kind === 'xout' ? placeHtml(m.peerLocation, m.peerOwner) : placeHtml(m.location, m.owner);
    // For each earlier version: "from"/"to" place of a move, the one place of anything else.
    const sides = (e) => m.kind === 'move' ? [[e.location, e.owner], [e.toLocation, e.toOwner]]
      : m.kind === 'xout' ? [[e.location, e.owner], [e.peerLocation, e.peerOwner]]
      : m.kind === 'xin' ? [[e.peerLocation, e.peerOwner], [e.location, e.owner]] : [[e.location, e.owner]];
    const q = (e) => isMove ? e.qty : xf ? Math.abs(e.delta) : e.delta;
    sheet(`<h3>${xf ? `Moved ${esc(NU(mvQty(m), product))} between projects` : `${moveLabel(m)} ${esc(NU(mvQty(m), product))}`}</h3>
      <dl class="entry">
        <dt>Date</dt><dd>${esc(fmtWhen(m.at, m.dateOnly))}</dd>
        ${xf ? `<dt>From</dt><dd><b>${esc(fromProj)}</b><br>${fromPlace}</dd><dt>To</dt><dd><b>${esc(toProj)}</b><br>${toPlace}</dd>`
          : isMove ? `<dt>From</dt><dd>${placeHtml(m.location, m.owner)}</dd><dt>To</dt><dd>${placeHtml(m.toLocation, m.toOwner)}</dd>`
          : `<dt>Storage Location</dt><dd>${nameHtml(m.location)}</dd><dt>Product Owner</dt><dd>${nameHtml(m.owner)}</dd>`}
        <dt>Team Member</dt><dd>${nameHtml(m.person)}</dd>
        ${xf ? `<dt>${esc(here)}</dt><dd>${N(before)} → ${esc(NU(after, product))}</dd>${peerBal ? `<dt>${esc(there)}</dt><dd>${N(peerBal.before)} → ${esc(NU(peerBal.after, product))}</dd>` : ''}`
          : `<dt>Total</dt><dd>${N(before)} → ${esc(NU(after, product))}</dd>`}
        <dt>Note</dt><dd>${m.note ? esc(m.note) : '<span class="muted">None</span>'}</dd>
      </dl>
      ${xf && !lookOnly ? `<p class="hint">${peer ? 'Editing or deleting this changes both projects.' : `The other half of this move is gone (its product or project was deleted). You can only delete this entry.`}</p>` : ''}
      ${edits.length ? `<h2 class="section">Edited ${plural(edits.length, 'time')}</h2>
        <ul class="edits">${edits.slice().reverse().map((e, i, arr) => {
          const next = i === 0 ? m : arr[i - 1];
          const diffs = [];
          const two = isMove || xf;
          if (q(e) !== q(next)) diffs.push(two ? `quantity ${N(q(e))} → ${N(q(next))}` : `quantity ${signed(e.delta)} → ${signed(next.delta)}`);
          if (e.at !== next.at) diffs.push(`date ${esc(fmtWhen(e.at, e.dateOnly))} → ${esc(fmtWhen(next.at, next.dateOnly))}`);
          const [a, b] = [sides(e), sides(next)];
          a.forEach(([l, o], k) => {
            const [l2, o2] = b[k], pre = two ? (k ? 'to ' : 'from ') : '';
            if ((l || '') !== (l2 || '')) diffs.push(`${pre}storage location ${esc(l || NOT_SET)} → ${esc(l2 || NOT_SET)}`);
            if ((o || '') !== (o2 || '')) diffs.push(`${pre}product owner ${esc(o || NOT_SET)} → ${esc(o2 || NOT_SET)}`);
          });
          if ((e.person || '') !== (next.person || '')) diffs.push(`team member ${esc(e.person || NOT_SET)} → ${esc(next.person || NOT_SET)}`);
          if ((e.note || '') !== (next.note || '')) diffs.push(`note “${esc(e.note || '')}” → “${esc(next.note || '')}”`);
          return `<li><span class="muted">${esc(fmtWhen(e.editedAt))}:</span> ${diffs.join('; ') || 'no change'}</li>`;
        }).join('')}</ul>` : ''}
      ${lookOnly ? '<p class="hint">This project is archived. Unarchive it to edit or delete entries.</p>' : `<div class="actions">
        <button class="btn danger" data-a="del">Delete</button>
        ${xf && !peer ? '' : '<button class="btn primary" data-a="edit">Edit</button>'}
      </div>`}
      <button class="btn ghost wide" data-close>Close</button>`,
      (el, close) => {
        el.querySelector('[data-close]').onclick = close;
        const ed = el.querySelector('[data-a=edit]');
        if (ed) ed.onclick = async () => {
          close();
          const r = xf ? await moveSheet(srcP, out) : isMove ? await moveSheet(product, m) : await movementSheet(product, m.delta > 0 ? 'in' : 'out', m);
          if (!r) return;
          try {
            const { changed } = xf ? await DB.updateTransfer(out.id, r) : await DB.updateMovement(m.id, r);
            toast(changed ? 'Entry updated' : 'No changes');
          } catch (err) { toast(err.code === 'NEGATIVE' ? `Can't save: ${err.message}` : 'Could not save'); }
          render();
        };
        if (!lookOnly) el.querySelector('[data-a=del]').onclick = async () => {
          close();
          const body = xf ? (peer ? `The ${NU(mvQty(m), product)} moved go back to ${placeLabel(out.location, out.owner)} in ${fromProj}, and the entry is removed from History in both projects.`
              : `Stock at ${placeLabel(m.location, m.owner)} will change by ${signed(-m.delta)} to undo it, and the entry is removed from History.`)
            : isMove ? `The ${NU(m.qty, product)} moved go back to ${placeLabel(m.location, m.owner)}, and the entry is removed from History.`
            : `Stock at ${placeLabel(m.location, m.owner)} will change by ${signed(-m.delta)} to undo it, and the entry is removed from History.`;
          if (await confirmSheet('Delete this entry?', body)) {
            try { await DB.deleteMovement(m.id); toast('Entry deleted'); }
            catch (err) { toast(err.code === 'NEGATIVE' ? `Can't delete: ${err.message}. Fix the later entry first.` : 'Could not delete'); }
            render();
          }
        };
      });
  }

  // ---------- photo ----------
  const DRAFT_DAYS = 3;   // an unsaved Add inventory form is kept this long (build 16)
  /** A product's photos, main photo first (1.11: `photo` + `morePhotos`). */
  const productPhotos = (p) => [p.photo, ...(p.morePhotos || [])].filter(Boolean);
  async function shrinkPhoto(file, max = 1280) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.82));
    } finally { URL.revokeObjectURL(url); }
  }

  /** In-app camera (build 16). Opening the phone's Camera app sends the browser to the
   *  background, and on phones short of memory Android closes it, so the photo is lost
   *  ("low memory, couldn't complete previous action"). This camera runs inside the app, so
   *  the app never leaves the screen. `fallback` is the file input for the phone camera,
   *  used where the in-app camera can't start. Calls onBlob(blob) with the shrunk photo. */
  function takePhoto(fallback, onBlob) {
    if (!navigator.mediaDevices?.getUserMedia) { fallback.click(); return; }
    hideToast();
    const node = h(`<div class="camera" role="dialog" aria-modal="true" aria-label="Camera">
      <div class="cam-top"><button class="icon-btn" data-a="close" aria-label="Close">✕</button>
        <span class="cam-title">Take photo</span><button class="icon-btn cam-torch" data-a="torch" aria-label="Flashlight" hidden>${ICON.torch}</button></div>
      <div class="cam-view"><video playsinline muted autoplay></video><img alt="" hidden>
        <div class="cam-msg" hidden></div></div>
      <div class="cam-bar">
        <div class="cam-live"><button class="link-btn" data-a="phone">Use phone camera</button>
          <button class="cam-shutter" data-a="snap" aria-label="Take photo" disabled></button><span></span></div>
        <div class="cam-review" hidden><button class="btn" data-a="retake">Retake</button><button class="btn primary" data-a="use">Use photo</button></div>
      </div>
    </div>`);
    const el = node.firstElementChild;
    const video = el.querySelector('video'), still = el.querySelector('.cam-view img'), msg = el.querySelector('.cam-msg');
    const snapBtn = el.querySelector('[data-a=snap]'), torchBtn = el.querySelector('[data-a=torch]');
    let stream = null, blob = null, stillUrl = null, closed = false, torchOn = false;
    const stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
    const close = () => {
      closed = true; stop(); if (stillUrl) URL.revokeObjectURL(stillUrl);
      el.remove(); document.removeEventListener('visibilitychange', onVis);
    };
    const fail = (text) => {
      stop(); video.hidden = true; snapBtn.disabled = true; torchBtn.hidden = true;
      msg.hidden = false; el.querySelector('.cam-live').hidden = true;
      msg.innerHTML = `${esc(text)}<button class="btn primary" data-a="phone2">Use phone camera</button>`;
      msg.querySelector('[data-a=phone2]').onclick = () => { close(); fallback.click(); };
    };
    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
        if (closed) { stop(); return; }
        video.srcObject = stream;
        await video.play().catch(() => {});
        snapBtn.disabled = false;
        const track = stream.getVideoTracks()[0];
        if (track?.getCapabilities?.().torch) torchBtn.hidden = false;
      } catch (e) {
        if (closed) return;
        fail(e?.name === 'NotAllowedError'
          ? 'The camera is blocked for this app. To allow it, tap the icon left of the web address › Permissions › Camera › Allow. Or use the phone camera for now.'
          : "The camera couldn't start here. Use the phone camera instead.");
      }
    };
    // Turning the screen off or switching apps stops the camera; it starts again on return.
    const onVis = () => {
      if (document.hidden) { stop(); snapBtn.disabled = true; torchOn = false; torchBtn.classList.remove('on'); }
      else if (!blob && !closed && msg.hidden) start();
    };
    document.addEventListener('visibilitychange', onVis);

    el.querySelector('[data-a=close]').onclick = close;
    el.querySelector('[data-a=phone]').onclick = () => { close(); fallback.click(); };
    torchBtn.onclick = async () => {
      const track = stream?.getVideoTracks()[0];
      try { await track.applyConstraints({ advanced: [{ torch: !torchOn }] }); torchOn = !torchOn; torchBtn.classList.toggle('on', torchOn); } catch {}
    };
    snapBtn.onclick = async () => {
      const w = video.videoWidth, hgt = video.videoHeight;
      if (!w || !hgt) return;
      const scale = Math.min(1, 1280 / Math.max(w, hgt));
      const c = document.createElement('canvas');
      c.width = Math.round(w * scale); c.height = Math.round(hgt * scale);
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.82));
      if (!blob) { toast('Could not take the photo'); return; }
      stop();
      stillUrl = URL.createObjectURL(blob);
      still.src = stillUrl; still.hidden = false; video.hidden = true; torchBtn.hidden = true;
      el.querySelector('.cam-live').hidden = true; el.querySelector('.cam-review').hidden = false;
    };
    el.querySelector('[data-a=retake]').onclick = () => {
      blob = null; if (stillUrl) URL.revokeObjectURL(stillUrl); stillUrl = null;
      still.hidden = true; video.hidden = false; snapBtn.disabled = true;
      el.querySelector('.cam-live').hidden = false; el.querySelector('.cam-review').hidden = true;
      start();
    };
    el.querySelector('[data-a=use]').onclick = () => { const b = blob; close(); onBlob(b); };
    el._dismiss = close;
    dismissAll();
    $sheetRoot.append(el);
    start();
  }

  // ---------- scan (1.15) ----------
  // Everything here runs on the phone with no internet. Barcodes: Android Chrome's built-in
  // reader (BarcodeDetector), or the bundled ZXing library where that's missing. Text: the
  // bundled Tesseract reader in vendor/ocr, downloaded once on first use and then kept by
  // the service worker. Nothing is sent anywhere.
  const scripts = {};
  const loadScript = (src) => scripts[src] ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res;
    s.onerror = () => { delete scripts[src]; s.remove(); rej(new Error(`Could not load ${src}`)); };
    document.head.append(s);
  });
  let scanPrefill = null;   // { pn } or { barcode } from Scan to find, for the next Add inventory form
  let pendingAdd = null;    // 1.23: product id whose Add stock sheet opens when its page shows
  /** A store barcode (UPC-A/E, EAN-8/13, GTIN-14): only digits. It is not the model number,
   *  so it is linked to a product instead of being typed into Model / part number (1.16). */
  const isStoreBarcode = (v) => /^(\d{8}|\d{12,14})$/.test(String(v).trim());
  const sameBarcode = (a, b) => !!a && !!b && a.replace(/^0+/, '') === b.replace(/^0+/, '');   // UPC-A 0… = EAN-13
  /** 1.23: link a scanned barcode to a product you already have, and to its copies in other
   *  projects (same part number). Returns { taken: name } if another product already has it. */
  async function linkBarcode(product, code) {
    const { items } = await inventoryItems({ withArchived: true });
    const key = invKey(product);
    const rows = items.flatMap(i => i.rows);
    const other = rows.find(r => sameBarcode(r.product.barcode, code) && invKey(r.product) !== key);
    if (other) return { taken: `${productName(other.product)} in ${other.project.name}` };
    const mine = (items.find(i => i.key === key)?.rows.map(r => r.product) || [product]).filter(p => p.id && !p.barcode);
    for (const p of mine) await DB.saveProduct({ id: p.id, partNumber: p.partNumber, description: p.description, barcode: code });
    return { taken: null, n: mine.length };
  }
  let nativeDetector;   // undefined: not checked yet · null: not available on this phone
  async function getNativeDetector() {
    if (nativeDetector !== undefined) return nativeDetector;
    nativeDetector = null;
    try {
      if ('BarcodeDetector' in window) {
        const formats = await window.BarcodeDetector.getSupportedFormats();
        if (formats.length) nativeDetector = new window.BarcodeDetector({ formats });
      }
    } catch {}
    return nativeDetector;
  }
  let zxReader = null;
  async function zxingDecode(canvas) {
    if (!zxReader) {
      await loadScript('vendor/zxing.min.js');
      const Z = window.ZXing;
      zxReader = new Z.MultiFormatReader();
      zxReader.setHints(new Map([[Z.DecodeHintType.TRY_HARDER, true]]));
    }
    const Z = window.ZXing;
    try {
      const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)));
      return [zxReader.decodeWithState(bmp).getText()];
    } catch { return []; }
  }
  /** Barcode values in a canvas (more than one when the label has several codes). */
  async function readBarcodes(canvas) {
    const det = await getNativeDetector();
    if (det) {
      try { return [...new Set((await det.detect(canvas)).map(b => (b.rawValue || '').trim()).filter(Boolean))]; } catch {}
    }
    return (await zxingDecode(canvas)).map(s => s.trim()).filter(Boolean);
  }

  let ocrWorker = null, ocrProgress = null;
  const ocrLoaded = () => ls.get('ocrReady') === '1';
  function getOcr() {
    ocrWorker ||= (async () => {
      await loadScript('vendor/ocr/tesseract.min.js');
      const base = new URL('vendor/ocr/', location.href).href;
      // A failed download is reported to errorHandler (createWorker would otherwise wait
      // forever); give up after 3 minutes too, for a connection that stalls.
      const w = await new Promise((res, rej) => {
        const timer = setTimeout(() => rej(new Error('Text reader download timed out')), 180000);
        window.Tesseract.createWorker('eng', 1, {
          workerPath: `${base}worker.min.js`, corePath: base, langPath: base, gzip: true,
          workerBlobURL: false, cacheMethod: 'none', logger: (m) => ocrProgress?.(m),
          errorHandler: (e) => { clearTimeout(timer); rej(e instanceof Error ? e : new Error(String(e))); },
        }).then((wk) => { clearTimeout(timer); res(wk); }, (e) => { clearTimeout(timer); rej(e); });
      });
      // Labels are short lines of letters, digits and a few symbols.
      await w.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' });
      ls.set('ocrReady', '1');
      return w;
    })().catch((e) => { ocrWorker = null; throw e; });
    return ocrWorker;
  }

  /** Words and lines from a label, best part-number guesses first. A part number usually
   *  mixes letters and digits (3M-2097, SKU 48-22-8424), so those come first. */
  function textCandidates(text) {
    const LBL = '(?:p/?n|part(?:no|num|number)?|model(?:no)?|mdl|cat(?:alog)?(?:no)?|item(?:no)?|sku|mfr|ref|no)';
    const IS_LABEL = new RegExp(`^${LBL}[#:.]*$`, 'i'), LABEL_IN = new RegExp(`^${LBL}[#:.]+`, 'i');
    const trim = (s) => s.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    const lines = text.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => trim(l).length >= 2);
    const words = new Map();
    for (const line of lines) {
      const toks = line.split(' ');
      toks.forEach((raw, i) => {
        let t = trim(raw);
        const afterLabel = i > 0 && IS_LABEL.test(toks[i - 1].replace(/\.$/, '.'));
        const stripped = trim(raw.replace(/^[^A-Za-z0-9]+/, '').replace(LABEL_IN, ''));   // "P/N:3M-2097" → "3M-2097"
        if (stripped !== t && /\d/.test(stripped)) t = stripped;
        if (t.length < 3) return;
        const dig = (t.match(/\d/g) || []).length, alpha = (t.match(/[A-Za-z]/g) || []).length;
        if (!dig) return;
        let score = (alpha ? 4 : 2) + Math.min(t.length, 12) / 4 + (/[-./]/.test(t) ? 1 : 0) + (afterLabel ? 3 : 0);
        if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(t)) score -= 4;   // looks like a date
        const k = t.toUpperCase();
        if (!words.has(k) || words.get(k).score < score) words.set(k, { s: t, score });
      });
    }
    const best = [...words.values()].sort((a, b) => b.score - a.score).slice(0, 8).map(w => w.s);
    const seen = new Set(best.map(s => s.toUpperCase()));
    const other = [];
    for (const l of lines) {
      const t = trim(l);
      if (t.length > 40 || seen.has(t.toUpperCase())) continue;
      seen.add(t.toUpperCase()); other.push(t);
    }
    return { best, other: other.slice(0, 10) };
  }

  /** In-app scanner: Barcode mode reads barcodes and QR codes on its own; Read text mode
   *  takes a picture and lists the words it finds. onPick(text) gets the value the user chose.
   *  Nothing fills in by itself from text, because the reader can misread letters. */
  function scanCode(onPick, { title = 'Scan', mode: startMode = null } = {}) {
    if (!navigator.mediaDevices?.getUserMedia) { toast("This phone's browser can't use the camera here"); return; }
    hideToast();
    let mode = startMode || (ls.get('scanMode') === 'text' ? 'text' : 'code');
    const node = h(`<div class="camera scan" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="cam-top"><button class="icon-btn" data-a="close" aria-label="Close">✕</button>
        <span class="cam-title">${esc(title)}</span><button class="icon-btn cam-torch" data-a="torch" aria-label="Flashlight" hidden>${ICON.torch}</button></div>
      <div class="cam-view"><video playsinline muted autoplay></video><img alt="" hidden>
        <div class="scan-frame"><div class="scan-box"><i></i><div class="scan-hint"></div></div></div>
        <div class="cam-msg" hidden></div></div>
      <div class="cam-bar">
        <div class="scan-live">
          <div class="scan-modes" role="tablist">
            <button role="tab" data-m="code">${ICON.barcode}Barcode</button>
            <button role="tab" data-m="text">${ICON.text}Read text</button>
          </div>
          <button class="cam-shutter" data-a="snap" aria-label="Read the text" hidden disabled></button>
        </div>
        <div class="scan-out" hidden></div>
      </div>
    </div>`);
    const el = node.firstElementChild;
    const video = el.querySelector('video'), still = el.querySelector('.cam-view img'), msg = el.querySelector('.cam-msg');
    const frame = el.querySelector('.scan-frame'), hint = el.querySelector('.scan-hint');
    const live = el.querySelector('.scan-live'), out = el.querySelector('.scan-out');
    const snapBtn = el.querySelector('[data-a=snap]'), torchBtn = el.querySelector('[data-a=torch]');
    let stream = null, closed = false, torchOn = false, paused = false, loopTimer = null, busy = false, stillUrl = null;

    const stop = () => { clearTimeout(loopTimer); stream?.getTracks().forEach(t => t.stop()); stream = null; };
    const close = () => {
      closed = true; stop(); ocrProgress = null; if (stillUrl) URL.revokeObjectURL(stillUrl);
      el.remove(); document.removeEventListener('visibilitychange', onVis);
    };
    const pick = (v) => { navigator.vibrate?.(60); close(); onPick(v, mode); };
    const fail = (text) => {
      stop(); video.hidden = true; frame.hidden = true; torchBtn.hidden = true; live.hidden = true; out.hidden = true;
      msg.hidden = false;
      msg.innerHTML = `${esc(text)}<button class="btn primary" data-a="ok">OK</button>`;
      msg.querySelector('[data-a=ok]').onclick = close;
    };
    /** The part of the picture inside the aiming box, as a canvas (`max` = longest side). */
    const grab = (max) => {
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh) return null;
      const box = el.querySelector('.scan-box').getBoundingClientRect(), vr = video.getBoundingClientRect();
      // The video fills the screen (object-fit: cover, edges cut off); map the box from
      // screen to video pixels.
      const s = Math.max(vr.width / vw, vr.height / vh);
      const ox = vr.left + (vr.width - vw * s) / 2, oy = vr.top + (vr.height - vh * s) / 2;
      const pad = mode === 'code' ? 0.15 : 0.05;
      let x = (box.left - ox) / s, y = (box.top - oy) / s, w = box.width / s, hh = box.height / s;
      x -= w * pad; y -= hh * pad; w *= 1 + 2 * pad; hh *= 1 + 2 * pad;
      x = Math.max(0, x); y = Math.max(0, y); w = Math.min(vw - x, w); hh = Math.min(vh - y, hh);
      const k = Math.min(1, max / Math.max(w, hh));
      const c = document.createElement('canvas');
      c.width = Math.round(w * k); c.height = Math.round(hh * k);
      c.getContext('2d').drawImage(video, x, y, w, hh, 0, 0, c.width, c.height);
      return c;
    };
    const chips = (vals, cls = '') => vals.map(v => `<button class="scan-chip ${cls}" data-v="${esc(v)}">${esc(v)}</button>`).join('');
    const showOut = (html) => {
      out.innerHTML = html; out.hidden = false; live.hidden = true;
      out.querySelectorAll('[data-v]').forEach(b => b.onclick = () => pick(b.dataset.v));
      out.querySelector('[data-a=again]')?.addEventListener('click', resume);
    };
    const resume = () => {
      paused = false; out.hidden = true; live.hidden = false; still.hidden = true; video.hidden = false; frame.hidden = false;
      if (stillUrl) { URL.revokeObjectURL(stillUrl); stillUrl = null; }
      if (!stream) start(); else loop();
    };

    // Barcode mode: look at the picture a few times a second until a code is read.
    const loop = () => {
      clearTimeout(loopTimer);
      if (closed || paused || mode !== 'code' || !stream) return;
      loopTimer = setTimeout(async () => {
        if (closed || paused || mode !== 'code' || busy) return loop();
        busy = true;
        let codes = [];
        let failed = false;
        try { const c = grab(1000); if (c) codes = await readBarcodes(c); } catch (e) { console.error(e); failed = true; }
        busy = false;
        if (closed || paused || mode !== 'code') return;
        // build 41: phones with no barcode reader of their own download one the first time
        if (failed && !window.ZXing) {
          paused = true;
          return showOut(`<div class="scan-q">This phone needs to download the barcode reader once. Connect to Wi-Fi or data, then try again. After that it works with no internet.</div>
            <button class="btn" data-a="again">Try again</button>`);
        }
        if (codes.length === 1) return pick(codes[0]);
        if (codes.length > 1) {
          paused = true; navigator.vibrate?.(40);
          return showOut(`<div class="scan-q">Found ${codes.length} codes. Tap the right one:</div>
            <div class="scan-chips">${chips(codes)}</div>
            <button class="btn" data-a="again">Scan again</button>`);
        }
        loop();
      }, 220);
    };

    const setMode = (m) => {
      mode = m; if (!startMode) ls.set('scanMode', m);
      el.querySelectorAll('[data-m]').forEach(b => { b.classList.toggle('on', b.dataset.m === m); b.setAttribute('aria-selected', b.dataset.m === m); });
      frame.classList.toggle('text', m === 'text');
      hint.textContent = m === 'code' ? 'Point at the barcode or QR code' : 'Fit the part number inside the box, then tap the button';
      snapBtn.hidden = m !== 'text';
      if (m === 'code') loop();
      else if (!ocrLoaded()) getOcr().catch(() => {});   // start the one-time download early
    };

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (closed) { stop(); return; }
        video.srcObject = stream;
        await video.play().catch(() => {});
        snapBtn.disabled = false;
        const track = stream.getVideoTracks()[0];
        // Close-up labels: ask for continuous autofocus where the phone allows it.
        try { if (track?.getCapabilities?.().focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch {}
        torchBtn.hidden = !track?.getCapabilities?.().torch;
        if (torchOn) track.applyConstraints({ advanced: [{ torch: true }] }).catch(() => {});
        loop();
      } catch (e) {
        if (closed) return;
        fail(e?.name === 'NotAllowedError'
          ? 'The camera is blocked for this app. To allow it, tap the icon left of the web address › Permissions › Camera › Allow.'
          : "The camera couldn't start here.");
      }
    };
    const onVis = () => {
      if (document.hidden) { stop(); snapBtn.disabled = true; }
      else if (!closed && !stillUrl && msg.hidden) start();
    };
    document.addEventListener('visibilitychange', onVis);

    el.querySelector('[data-a=close]').onclick = close;
    el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => setMode(b.dataset.m));
    torchBtn.onclick = async () => {
      const track = stream?.getVideoTracks()[0];
      try { await track.applyConstraints({ advanced: [{ torch: !torchOn }] }); torchOn = !torchOn; torchBtn.classList.toggle('on', torchOn); } catch {}
    };

    // Read text mode: freeze the picture, read it, list what was found.
    snapBtn.onclick = async () => {
      const c = grab(1600);
      if (!c) return;
      paused = true;
      const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.9));
      stillUrl = URL.createObjectURL(blob);
      still.src = stillUrl; still.hidden = false; video.hidden = true; frame.hidden = true;
      stop(); torchBtn.hidden = true;
      const first = !ocrLoaded();
      showOut(`<div class="scan-q"><span class="spin"></span><span class="scan-status">${first
        ? 'Getting the text reader ready. This is a one-time download of about 6 MB, then it works with no internet.'
        : 'Reading the label…'}</span></div><div class="scan-bar"><i></i></div>`);
      const status = out.querySelector('.scan-status'), bar = out.querySelector('.scan-bar i');
      ocrProgress = (m) => {
        if (closed || !bar.isConnected) return;
        if (m.status === 'recognizing text') status.textContent = 'Reading the label…';
        else if (/loading|initializ/.test(m.status) && first) status.textContent = `Getting the text reader ready (one-time download, about 6 MB)…`;
        bar.style.width = `${Math.round((m.progress || 0) * 100)}%`;
      };
      let text = '';
      try {
        const w = await getOcr();
        if (closed) return;
        text = (await w.recognize(c)).data.text || '';
      } catch (e) {
        console.error(e);
        if (closed) return;
        return showOut(`<div class="scan-q">${first
          ? "Couldn't download the text reader. Connect to Wi-Fi or data and try again. You only need internet this once."
          : "Couldn't read the text. Try again."}</div><button class="btn" data-a="again">Try again</button>`);
      }
      if (closed) return;
      const { best, other } = textCandidates(text);
      showOut(best.length || other.length ? `
        ${best.length ? `<div class="scan-q">Tap the part number:</div><div class="scan-chips">${chips(best, 'best')}</div>` : ''}
        ${other.length ? `<details class="scan-more" ${best.length ? '' : 'open'}><summary>Other text it found (${other.length})</summary><div class="scan-chips">${chips(other)}</div></details>` : ''}
        <div class="scan-note">Check it matches the label. You can fix it in the box after.</div>
        <button class="btn" data-a="again">Retake</button>`
        : `<div class="scan-q">No text found. Get closer, hold steady, and use ⚡ in the dark.</div><button class="btn" data-a="again">Retake</button>`);
    };

    el._dismiss = close;
    $sheetRoot.append(el);   // on top of an open sheet (Add stock › Scan its barcode), which stays
    setMode(mode);
    start();
  }

  // ---------- chrome ----------
  function setChrome({ title, back, menu }) {
    $title.textContent = title;
    $title.classList.toggle("long", title.length > 22);   // 1.28: long project names get 2 smaller lines instead of being cut off
    document.title = title === 'Projects' ? 'Simple Inventory' : `${title} · Inventory`;
    $back.hidden = !back;
    $back.onclick = back ? () => tryBack(back) : null;
    $menu.hidden = !menu;
    $menu.onclick = menu || null;
  }

  // ---------- list helpers (1.28) ----------
  const SORTS = [['pn', 'Part number'], ['desc', 'Description'], ['low', 'Lowest stock first']];
  /** Sort for a product list: by part number, description or lowest stock (x.qty) first. */
  const listSort = (sort, pn, desc) => ({ pn: (a, b) => natCmp(pn(a), pn(b)), desc: (a, b) => natCmp(desc(a), desc(b)),
    low: (a, b) => a.qty - b.qty || natCmp(pn(a), pn(b)) }[sort] || ((a, b) => natCmp(pn(a), pn(b))));
  /** "8 products" (1.33: no "16,005 units" total any more: boxes, feet and rolls don't add up). */
  const summaryHtml = (n, there) => `<span>${plural(n, 'product')}${there ? ' there' : ''}</span>`;
  const filtBtnHtml = (n, open) => `<button type="button" class="filt-btn ${n || open ? 'on' : ''}" id="filtBtn" aria-label="Filters and sort" aria-expanded="${!!open}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M7 12h10M10 17h4"/></svg><span class="badge" ${n ? '' : 'hidden'}>${n}</span></button>`;
  /** Wires the Filters button and its form. st.filtOpen or st.open = shown; keys = filter fields reset by Clear. */
  function wireFilters(frag, st, keys, nFilters, draw) {
    const f = frag.querySelector('form.inv-filters');
    if (!f) return;
    const openKey = 'open' in st ? 'open' : 'filtOpen';
    const fb = frag.getElementById('filtBtn'), badge = fb.querySelector('.badge');
    const sync = () => {
      const n = nFilters();
      badge.textContent = n; badge.hidden = !n;
      fb.classList.toggle('on', !!n || !!st[openKey]);
      fb.setAttribute('aria-expanded', !!st[openKey]);
      f.hidden = !st[openKey];
      f.querySelector('[data-a="clear"]').hidden = !n;
    };
    fb.onclick = () => { st[openKey] = !st[openKey]; sync(); };
    f.querySelector('[data-a="done"]').onclick = () => { st[openKey] = false; sync(); };
    f.addEventListener('change', (e) => { st[e.target.name] = e.target.value; sync(); draw(); });
    f.querySelector('[data-a="clear"]').onclick = () => {
      for (const n of keys) { st[n] = ALL; f.elements[n].value = ALL; }
      sync(); draw();
    };
  }

  // ---------- views ----------
  async function viewHome() {
    setChrome({ title: 'Projects' });
    const all = await DB.listProjects();
    const projects = all.filter(p => !p.archivedAt);   // 1.31: archived ones have their own page
    const nArch = all.length - projects.length;
    const frag = h(`<div>
      ${backupBannerHtml(projects.length > 0)}
      ${projects.length ? `<div class="list">${projects.map(p => `
        <a class="card row" href="#/p/${p.id}">
          <div class="proj-icon">${esc((p.name.trim()[0] || '?').toUpperCase())}</div>
          <div class="grow"><div class="t wrap2">${esc(p.name)}</div>
            <div class="s">${plural(p.items, 'product')}</div></div>
          ${p.low ? `<button type="button" class="tag low proj-low" data-low="${p.id}" aria-label="Show the ${p.low} low-stock ${p.low === 1 ? 'product' : 'products'}">${N(p.low)} low</button>` : ''}
          ${ICON.chev}
        </a>`).join('')}</div>`
      : `<div class="empty">${ICON.box}<b>No projects yet</b>Create a project to start tracking its inventory.</div>`}
      ${nArch ? `<a class="card row arch-row" href="#/archived">
          <div class="proj-icon arch">${ICON.box}</div>
          <div class="grow"><div class="t">Archived projects</div><div class="s">${plural(nArch, 'finished project')} · hidden from lists</div></div>
          ${ICON.chev}
        </a>` : ''}
      <button class="fab" id="newProj" aria-label="New project">${ICON.plus}<span class="fab-txt">New project</span></button>
    </div>`);
    frag.getElementById('newProj').onclick = async () => {
      const r = await projectSheet({ title: 'New project', name: '', okLabel: 'Create', check: await projNameCheck() });
      if (r) { const p = await DB.saveProject({ name: r.name, owners: r.owners }); go(`#/p/${p.id}`); }
    };
    // 1.28: "n low" opens the project with only its low-stock products showing.
    frag.querySelectorAll('[data-low]').forEach(b => b.onclick = (e) => {
      e.preventDefault(); e.stopPropagation();
      projFilt = { ...PROJ_FILT, id: b.dataset.low }; searchTerm = ''; lowOnly = true;
      go(`#/p/${b.dataset.low}`);
    });
    wireBackupBanner(frag);
    return frag;
  }

  let searchTerm = '', lowOnly = false;
  // 1.28: Filters and sort inside a project (like the Inventory tab). Kept while you stay
  // in the same project; a different project starts with no filters.
  const PROJ_FILT = { id: null, loc: '__all', own: '__all', sort: 'pn', open: false };  // '__all' = ALL (defined further down)
  let projFilt = { ...PROJ_FILT };
  async function viewProject(id) {
    const project = await DB.getProject(id);
    if (!project) return notFound();
    const arch = !!project.archivedAt;   // 1.31: look-only, with an Unarchive banner
    setChrome({
      title: project.name, back: arch ? '#/archived' : '#/',
      menu: () => menuSheet(project.name, [
        ...(arch ? [] : [{ label: 'Remove several products', run: () => go(`#/p/${id}/remove`) }]),
        { label: 'Reports', run: () => { repState.proj = id; repState.prod = ALL; saveRep(); go('#/reports', true); } },
        { label: 'Product owners for this project', run: async () => {
          const r = await projectSheet({ title: 'Product owners for this project', chosen: project.owners || [] });
          if (r) { await DB.setProjectNames(id, 'owners', r.owners); toast('Product owners saved'); render(); }
        } },
        { label: 'Storage locations and product owners', run: () => { slideDir = 1; go(listHash(lastList.get() === 'team' ? 'locations' : lastList.get()), true); } },
        { label: 'Export to spreadsheet (CSV)', run: () => exportSheet(id) },
        { label: 'Rename project', run: async () => {
          const name = await textSheet('Rename project', { value: project.name, check: await projNameCheck(id) });
          if (name) { await DB.saveProject({ id, name }); render(); }
        } },
        arch ? { label: 'Unarchive project', run: async () => {
          await DB.setArchived(id, false); toast(`${project.name} is back in Projects`); render();
        } } : { label: 'Archive project (finished)', run: () => archiveProject(project) },
        { label: 'Delete project', danger: true, run: async () => {
          if (await confirmSheet('Delete project?', `"${project.name}" and all its products and History will be deleted from this phone. A safety copy is kept, so you can undo this from Settings › Your data.`)) {
            await DB.deleteProject(id); goBack('#/');
            toast('Project deleted', [{ label: 'Undo', run: undoRestore }]);
          }
        } },
      ]),
    });
    const [products, { rows: stock }] = await Promise.all([DB.listProducts(id), DB.stockRows()]);
    const isLow = (p) => !arch && DB.isLow(p);
    const lowCount = products.filter(isLow).length;
    if (!lowCount) lowOnly = false;
    if (projFilt.id !== id) projFilt = { ...PROJ_FILT, id };
    const st = projFilt;
    const places = {};  // productId -> [{ location, owner, qty }] (in stock only)
    for (const r of stock) if (r.project.id === id) (places[r.product.id] || (places[r.product.id] = [])).push(r);
    const locs = new Set(), owns = new Set();
    for (const r of Object.values(places).flat()) { locs.add(r.location); owns.add(r.owner); }
    (project.locations || []).forEach(n => locs.add(n)); (project.owners || []).forEach(n => owns.add(n));
    if (st.loc !== ALL && !locs.has(st.loc)) st.loc = ALL;
    if (st.own !== ALL && !owns.has(st.own)) st.own = ALL;
    const nFilters = () => [st.loc, st.own].filter(v => v !== ALL).length;
    const opts = (set, cur) => [...set].sort((a, b) => (a === '') - (b === '') || natCmp(a, b))
      .map(n => `<option value="${esc(n)}" ${cur === n ? 'selected' : ''}>${esc(n || NOT_SET)}</option>`).join('');
    const sel = (name, label, inner, cur) => `<label class="field"><span>${label}</span>
      <select class="input" name="${name}"><option value="${ALL}" ${cur === ALL ? 'selected' : ''}>All</option>${inner}</select></label>`;

    const frag = h(`<div>
      ${arch ? archivedBannerHtml(project) : ''}
      ${products.length ? `
        <div class="search-wrap two"><input class="search" type="search" placeholder="Search part #, description" value="${esc(searchTerm)}" autocomplete="off" enterkeyhint="search">
          ${filtBtnHtml(nFilters(), st.open)}
          <button type="button" class="scan-btn" id="scanFind" aria-label="Scan to find a product">${ICON.barcode}</button></div>
        <form class="card rfilters inv-filters" autocomplete="off" ${st.open ? '' : 'hidden'}>
          <div class="filt-head"><b>Filters and sort</b><button type="button" class="link-btn" data-a="done">Done</button></div>
          <div class="more-filters">
            ${sel('loc', 'Storage Location', opts(locs, st.loc), st.loc)}
            ${sel('own', 'Product Owner', opts(owns, st.own), st.own)}
            <label class="field"><span>Sort by</span><select class="input" name="sort">
              ${SORTS.map(([v, l]) => `<option value="${v}" ${st.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select></label>
            <button type="button" class="link-btn" data-a="clear" ${nFilters() ? '' : 'hidden'}>Clear filters</button>
          </div>
        </form>
        <div class="summary-row">
          <div class="summary" id="projSum"></div>
          ${lowCount ? `<button class="filter ${lowOnly ? 'on' : ''}" id="lowOnly" aria-pressed="${lowOnly}">Low (${lowCount})</button>` : ''}
          ${viewSwitchHtml()}
        </div>
        ${!arch && stock.some(r => r.project.id === id) ? removeManyBtn(`#/p/${id}/remove`) : ''}
        <div class="list" id="plist"></div>`
      : `<div class="empty">${ICON.camera}<b>No products yet</b>${arch ? 'This project had no products.' : 'Tap <i>Add inventory</i> to snap a photo and record a part.'}</div>`}
      ${arch ? '' : `<button class="fab" id="newProd" aria-label="Add inventory">${ICON.plus}<span class="fab-txt">Add inventory</span></button>`}
    </div>`);

    const list = frag.getElementById('plist');
    const drawList = () => {
      if (!list) return;
      const q = searchTerm.trim().toLowerCase();
      const placed = st.loc === ALL && st.own === ALL;
      const placeOk = (b) => (st.loc === ALL || b.location === st.loc) && (st.own === ALL || b.owner === st.own);
      let shown = q ? products.filter(p => `${p.partNumber} ${p.description}`.toLowerCase().includes(q)) : products;
      if (lowOnly) shown = shown.filter(isLow);
      shown = shown.map(p => ({ p, qty: placed ? p.stock : DB.q2((places[p.id] || []).filter(placeOk).reduce((a, b) => a + b.qty, 0)) }))
        .filter(x => placed || (places[x.p.id] || []).some(placeOk));
      shown.sort(listSort(st.sort, x => x.p.partNumber || x.p.description, x => x.p.description || x.p.partNumber));
      sumEl.replaceChildren(h(summaryHtml(shown.length, !placed)));
      const view = listView();
      list.className = `list view-${view}`;
      list.replaceChildren(h(shown.length ? shown.map(({ p, qty }) => productItemHtml({ href: `#/i/${p.id}`, peek: p.id, photo: p.photo, pn: p.partNumber,
          low: isLow(p), desc: p.description, qty, unit: esc(uWord(p, qty)), lowCls: isLow(p) ? 'low' : '' }, view)).join('')
        : `<div class="empty">${q || nFilters() ? `No products match${q ? ` “${esc(searchTerm)}”` : ''}${lowOnly ? ' in low stock' : ''}${nFilters() ? ' with these filters' : ''}.` : 'No low-stock products.'}</div>`));
    };
    const sumEl = frag.getElementById('projSum');
    wireFilters(frag, st, ['loc', 'own'], nFilters, () => drawList());
    drawList();
    wireViewSwitch(frag, list, drawList);
    wirePeek(list, (pid) => productPhotos(products.find(p => p.id === pid) || {}));

    const s = frag.querySelector('.search');
    if (s) s.oninput = () => { searchTerm = s.value; drawList(); };
    // Scan to find (1.15): one match opens it; no match offers Add inventory with that number.
    const sf = frag.getElementById('scanFind');
    if (sf) sf.onclick = () => scanCode((v, mode) => {
      const byCode = mode === 'code' && isStoreBarcode(v) ? products.filter(p => sameBarcode(p.barcode, v)) : [];
      const hit = byCode.length ? byCode : products.filter(p => (p.partNumber || '').trim().toLowerCase() === v.toLowerCase());
      if (hit.length === 1) return go(`#/i/${hit[0].id}`);
      const bcNew = mode === 'code' && isStoreBarcode(v);
      if (!bcNew || hit.length) { searchTerm = s.value = v; lowOnly = false; drawList(); }
      if (!hit.length && arch) return toast(`${v} isn't in this project`);
      if (!hit.length) menuSheet(bcNew ? `Barcode ${v} isn't in this project` : `${v} isn't in this project`, [
        { label: bcNew ? 'Add inventory with this barcode' : `Add inventory with ${v}`, run: () => { scanPrefill = bcNew ? { barcode: v } : { pn: v }; go(`#/p/${id}/new`); } },
      ], bcNew ? 'Already have this product? Open it, tap + Add, then Scan its barcode. It will be linked from then on.' : '');
    }, { title: 'Scan to find' });
    const lo = frag.getElementById('lowOnly');
    if (lo) lo.onclick = () => { lowOnly = !lowOnly; lo.classList.toggle('on', lowOnly); lo.setAttribute('aria-pressed', lowOnly); drawList(); };
    const np = frag.getElementById('newProd');
    if (np) np.onclick = () => go(`#/p/${id}/new`);
    wireArchivedBanner(frag, project);
    return frag;
  }

  /** build 38: asks before rounding stock with decimals when the unit changes to a whole-number
   *  unit (Each, Box, Bag, Spool). rows = [{ product, location, owner, qty }]. */
  function roundSheet(rows, unit) {
    const u = unitOf(unit);
    return new Promise((resolve) => {
      sheet(`<h3>Round to whole numbers?</h3>
        <p class="desc">${esc(u.name)} is counted in whole numbers, but this stock has decimals:</p>
        <ul class="round-list">${rows.map(r => `<li>${esc(PNAME[r.product.projectId] || 'This project')} · ${esc(placeLabel(r.location, r.owner))}: <b>${N(r.qty)} → ${N(Math.round(r.qty))}</b></li>`).join('')}</ul>
        <p class="desc">Each change is saved as a Count correction in History. Or pick Cancel and keep the old unit.</p>
        <div class="actions"><button class="btn" data-a="no">Cancel</button><button class="btn primary" data-a="ok">Round and save</button></div>`,
        (el, close) => {
          el.querySelector('[data-a=no]').onclick = () => { close(); resolve(false); };
          el.querySelector('[data-a=ok]').onclick = () => { close(); resolve(true); };
        }, { onDismiss: () => resolve(false) });
    });
  }

  /** Build 41: a part number has one unit in every project. When the form's unit is not the one
   *  other projects use, asks which to go with: 'keep' (theirs), 'change' (everywhere) or null. */
  function unitAskSheet(name, where, theirs, mine) {
    return new Promise((resolve) => {
      sheet(`<h3>${esc(name)} is counted in ${esc(theirs)}</h3>
        <p class="desc">That's its unit in ${esc(where)}, and a part number has the same unit in every project. This form says ${esc(mine)}.</p>
        <div class="menu"><button class="btn primary" data-a="keep">Use ${esc(theirs)}</button>
          <button class="btn" data-a="change">Change every project to ${esc(mine)}</button>
          <button class="btn ghost" data-a="no">Cancel</button></div>`,
        (el, close) => el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { close(); resolve(b.dataset.a === 'no' ? null : b.dataset.a); }),
        { onDismiss: () => resolve(null) });
    });
  }

  /** New inventory (in a project, or from the Inventory tab with `fromInv`: then the form
   *  starts with a Project dropdown) or Edit product. allKey (1.14): edit every project's
   *  copy of an Inventory tab item at once (part number, description, photos). */
  async function viewProductForm(projectId, productId, fromInv = false, allKey = null) {
    const [allProjects, people, { items }, addedUnits] = await Promise.all([DB.listProjects(), DB.listPeople(), inventoryItems(), DB.listUnits()]);
    const notesFor = (pid) => pid ? DB.recentNotes(pid).catch(() => []) : Promise.resolve([]);
    const today = toDateInput();
    const allItem = allKey ? items.find(i => i.key === allKey) : null;
    if (allKey && !allItem) return notFound();
    const copies = allItem ? allItem.rows.map(r => r.product) : null;
    if (allItem) productId = copies[0].id;
    const existing = productId ? await DB.getProduct(productId) : null;
    if (productId && !existing) return notFound();
    projectId = projectId || existing?.projectId || null;
    // 1.31: archived projects can't take new stock (editing a product already in one is fine)
    const archivedHere = allProjects.find(p => p.id === projectId && p.archivedAt);
    if (archivedHere && !existing) return archivedBlock(archivedHere);
    const projects = allProjects.filter(p => !p.archivedAt || p.id === existing?.projectId);
    projects.sort((a, b) => natCmp(a.name, b.name));
    if (fromInv && !projectId) {
      const remembered = ss.get('invLastProj');
      projectId = projects.some(p => p.id === remembered) ? remembered : projects.length === 1 ? projects[0].id : null;
    }
    let project = projects.find(p => p.id === projectId) || null;
    if (!fromInv && !project) return notFound();
    if (fromInv && !projects.length) return h(`<div class="empty">${ICON.box}<b>No projects yet</b>Inventory is kept in projects. Tap <b>Projects</b> at the bottom of the screen and create one first.</div>`);
    setChrome({ title: existing ? 'Edit product' : 'Add inventory',
      back: allItem ? `#/inventory/${encodeURIComponent(allKey)}` : existing ? `#/i/${productId}` : fromInv ? '#/inventory' : `#/p/${projectId}` });

    const photos = allItem ? allItem.photos.slice() : productPhotos(existing || {});   // main photo first
    // 1.33: the unit (the same in every project's copy of a part number)
    const startUnit = allItem ? allItem.unit : existing?.unit || 'each';
    const startPer = allItem ? allItem.perUnit : existing?.perUnit ?? null;
    const placeStart = (pr) => {
      const last = pr ? lastPlace.get(pr.id) : {};
      return { loc: (pr?.locations || []).includes(last.location) ? last.location : null,
        own: (pr?.owners || []).includes(last.owner) ? last.owner : soleOwner(pr) };
    };
    const { loc: startLoc, own: startOwner } = placeStart(project);
    const frag = h(`<form autocomplete="off">
      <div class="card banner draft-note" hidden></div>
      ${allItem ? `<div class="card banner"><b>Editing all ${allItem.rows.length} projects</b>: ${esc(allItem.rows.map(r => r.project.name).join(', '))}. The part number, description and photos you save here are used in every one of them. Stock doesn't change.</div>` : ''}
      ${fromInv ? `<label class="field"><span>Project</span>
        <select class="input" name="proj">
          ${project ? '' : '<option value="" disabled selected>Choose project…</option>'}
          ${projects.map(p => `<option value="${esc(p.id)}" ${p.id === projectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select></label>` : ''}
      ${existing ? '' : `<div class="card id-step" id="idStep">
        <div class="id-t">Scan it first</div>
        <button type="button" class="btn primary id-scan" data-a="scan">${ICON.barcode}Scan barcode</button>
        <div class="id-more">
          <button type="button" class="btn" data-a="read">${ICON.text}Read model number</button>
          <button type="button" class="btn" data-a="type">${ICON.pencil}Type it in</button>
        </div>
        <small class="hint">A barcode the app knows fills everything in. A new one is saved with this product, so next time it does. No barcode? Read the model number off the label, or type it in.</small>
      </div>`}
      <button type="button" class="photo-pick" id="pick">
        <div>${ICON.camera}<div>Tap to take a photo</div></div>
      </button>
      <div class="photo-actions" id="photoActions">
        <button type="button" class="link-btn" id="fromLib">Choose from library</button>
      </div>
      <div class="ptiles" id="ptiles" hidden></div>
      <input type="file" accept="image/*" id="camInput" capture="environment" hidden>
      <input type="file" accept="image/*" id="libInput" hidden>
      <label class="field"><span>Model / part number</span>
        <div class="scan-input"><input class="input" name="partNumber" value="${esc(existing?.partNumber)}" placeholder="e.g. 3M-2097" autocapitalize="characters" spellcheck="false" enterkeyhint="next">
          <button type="button" class="scan-btn" id="scanPn" aria-label="Scan a barcode or read the label">${ICON.barcode}<span>Scan</span></button></div>
      </label>
      <div class="bc-note" hidden></div>
      <div class="card banner dup-note" hidden></div>
      <label class="field"><span>Description</span>
        <textarea class="input" name="description" placeholder="What is it? Size, color, where it's used…">${esc(existing?.description)}</textarea>
      </label>
      <label class="field"><span>Unit</span>
        <select class="input" name="unit">${unitOptionsHtml(startUnit, addedUnits)}</select>
        <input class="input" name="unitNew" placeholder="Name of the new unit, e.g. Roll or Case" autocapitalize="words" hidden>
        <small class="hint">How it's counted. Feet, meters and units you add can have decimals.${existing || allItem ? " Changing it doesn't change the numbers, only what they count (decimals are rounded if you pick Each, Box, Bag or Spool). It changes in every project that has this part number, archived ones too." : ''}</small>
      </label>
      <label class="field" id="perBox" ${unitOf(startUnit).pack ? '' : 'hidden'}><span>How many in one box? (optional)</span>
        <input class="input" name="perUnit" type="number" inputmode="decimal" min="0" step="any" value="${startPer ?? ''}" placeholder="e.g. 100">
        <small class="hint">Only a reminder, shown as “Box of 100”. Counts stay in boxes.</small>
      </label>
      ${existing ? '' : `<div class="field"><span id="qtyLbl">${unitOf(startUnit).key === 'each' ? 'Quantity' : `Quantity (${esc(unitOf(startUnit).many)})`}</span>
        <div class="stepper">
          <button type="button" class="qbtn minus" data-s="-1" aria-label="One less">−</button>
          <input class="input" name="initialStock" type="number" ${qtyAttrs(startUnit, 0)} value="1" aria-labelledby="qtyLbl">
          <button type="button" class="qbtn plus" data-s="1" aria-label="One more">+</button>
        </div></div>
        <div id="startPlace">
          ${personHtml(people)}
          <div id="placePicks">${locPick(project, startLoc)}${ownPick(project, startOwner)}</div>
          <label class="field"><span>Date</span>
            <input class="input" name="date" type="date" value="${today}" max="${today}" required>
            <small class="hint">Today, unless you're catching up on a delivery from an earlier day.</small></label>
          ${noteHtml('', 'e.g. PO 4417, delivery from supplier')}
        </div>`}
      ${allItem ? '' : `<label class="field" ${DB.warnOn() && !existing?.lowOff ? '' : 'hidden'}><span>Low-stock warning (optional)</span>
        <input class="input" name="lowStockAt" type="number" ${qtyAttrs(startUnit, 0)} value="${existing?.lowStockAt ?? ''}" placeholder="Off">
        <small class="hint">Flag this product when the total in stock is at or below this number. Leave empty for no warning.</small>
      </label>`}
      <div class="actions" style="margin-top:20px">
        <button type="button" class="btn" id="cancel">Cancel</button>
        <button class="btn primary">${existing ? 'Save' : 'Add inventory'}</button>
      </div>
    </form>`);

    const form = frag.querySelector('form');
    // Photos (1.11): any number; the first is the main photo (shown in lists and at the top).
    const pick = frag.getElementById('pick');
    const actions = frag.getElementById('photoActions');
    const tiles = frag.getElementById('ptiles');
    const cam = frag.getElementById('camInput'), lib = frag.getElementById('libInput');
    const showPhoto = () => {
      const has = photos.length > 0;
      pick.hidden = has; actions.hidden = has; tiles.hidden = !has;
      if (!has) { tiles.replaceChildren(); return; }
      tiles.innerHTML = `<div class="pt-main"><img alt="" src="${blobUrl(photos[0])}"><span class="pt-badge">★ Main photo</span></div>
        <div class="pt-row">${photos.map((b, i) => `<button type="button" class="pt ${i ? '' : 'on'}" data-i="${i}" aria-label="Photo ${i + 1}${i ? '' : ', main photo'}">
          <img alt="" src="${blobUrl(b)}">${i ? '' : '<span>★</span>'}</button>`).join('')}
          <button type="button" class="pt add" data-a="add" aria-label="Add photo">${ICON.plus}<small>Add</small></button></div>
        <p class="hint" style="margin:6px 0 12px">Tap a photo to make it the main photo or remove it. The main photo shows in lists.</p>`;
      tiles.querySelector('[data-a=add]').onclick = () => menuSheet('Add photo', [
        { label: 'Take photo', run: () => takePhoto(cam, addPhoto) },
        { label: 'Choose from library', run: () => lib.click() },
      ]);
      tiles.querySelectorAll('.pt[data-i]').forEach(t => t.onclick = () => {
        const i = +t.dataset.i;
        menuSheet(i ? `Photo ${i + 1}` : 'Main photo', [
          ...(i ? [{ label: '★ Make main photo', run: () => { photos.unshift(...photos.splice(i, 1)); showPhoto(); saveDraft(); } }] : []),
          { label: 'Remove photo', danger: true, run: () => { photos.splice(i, 1); showPhoto(); saveDraft(); } },
        ]);
      });
    };
    const addPhoto = (blob) => { photos.push(blob); showPhoto(); saveDraft(); };
    const onFile = async (input) => {
      const f = input.files?.[0];
      if (!f) return;
      try { addPhoto(await shrinkPhoto(f)); } catch { toast('Could not read that photo'); }
      input.value = '';
    };
    pick.onclick = () => takePhoto(cam, addPhoto);
    cam.onchange = () => onFile(cam);
    lib.onchange = () => onFile(lib);
    frag.getElementById('fromLib').onclick = () => lib.click();
    showPhoto();

    // Starting stock needs a location and owner; those fields show once the quantity is above 0.
    const startPlace = frag.getElementById('startPlace');
    // Unit (1.33): "Add a new unit…" shows a box to type it; Box shows "How many in one box?".
    // The quantity and low-stock boxes follow the unit (decimals for feet, meters and added units).
    const unitSel = form.elements.unit, unitNew = form.elements.unitNew;
    let unitTouched = false;
    const curUnit = () => unitSel.value === '__new' ? (unitNew.value.trim() || 'each') : unitSel.value;
    const setNumAttrs = (input, min) => { if (!input) return; const t = document.createElement('div'); t.innerHTML = `<input ${qtyAttrs(curUnit(), min)}>`;
      for (const a of ['inputmode', 'step', 'min']) input.setAttribute(a, t.firstChild.getAttribute(a)); };
    const syncUnit = () => {
      const u = unitOf(curUnit());
      unitNew.hidden = unitSel.value !== '__new';
      form.querySelector('#perBox').hidden = !u.pack;
      const lbl = form.querySelector('#qtyLbl');
      if (lbl) lbl.textContent = u.key === 'each' ? 'Quantity' : `Quantity (${u.many})`;
      setNumAttrs(form.elements.initialStock, 0); setNumAttrs(form.elements.lowStockAt, 0);
      // whole-number units drop any decimals already typed
      if (!u.dec && form.elements.initialStock) { const v = parseFloat(form.elements.initialStock.value); if (!isNaN(v) && v !== Math.trunc(v)) form.elements.initialStock.value = Math.trunc(v); }
    };
    /** Picks a unit in the dropdown, adding an option for a unit that isn't on it yet. */
    const pickUnit = (k) => {
      k = k || 'each';
      if (![...unitSel.options].some(o => o.value === k)) unitSel.add(new Option(unitOf(k).name, k), unitSel.options.length - 1);
      unitSel.value = k; syncUnit();
    };
    unitSel.addEventListener('change', () => {
      unitTouched = true; syncUnit();
      if (unitSel.value === '__new') setTimeout(() => unitNew.focus(), 30);
    });
    unitNew.addEventListener('input', syncUnit);
    const syncStart = () => { if (startPlace) startPlace.hidden = !(readQty(form.elements.initialStock.value, curUnit()) > 0); };
    frag.querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
      const q = form.elements.initialStock;
      q.value = Math.max(0, DB.q2(readQty(q.value, curUnit()) + (+b.dataset.s)));
      syncStart();
    });
    let setNotes = () => {};
    if (startPlace) {
      form.elements.initialStock.oninput = syncStart; wirePicks(startPlace);
      // Date and note for the starting stock (1.29): the date can be back-dated to catch up a delivery.
      setNotes = wireNoteChips(startPlace, form.elements.note, [], () => saveDraft());
      notesFor(projectId).then(setNotes);
    }
    frag.getElementById('cancel').onclick = () => { if (!existing) DB.clearDraft().catch(() => {}); $back.click(); };

    // Same part number already in inventory (1.12): in this project, point to it instead of
    // making a second copy; in other projects, offer to fill in its description and photos.
    // Store barcodes (1.16): the number under a UPC/EAN barcode isn't the model number. It is
    // linked to this product instead (saved with it), so the next scan of the same barcode
    // fills in the model number, description and photos.
    const allProducts = items.flatMap(i => i.rows.map(r => ({ product: r.product, project: r.project })));
    const myIds = new Set(copies ? copies.map(c => c.id) : existing ? [existing.id] : []);
    let barcode = (copies ? copies.find(c => c.barcode)?.barcode : existing?.barcode) || null;
    const dup = frag.querySelector('.dup-note');
    const pnEl = form.elements.partNumber;
    let dupHere = null, unitFrom = null;
    const checkDup = () => {
      dupHere = null;
      const pn = pnEl.value.trim();
      const it = pn && items.find(i => i.key === `pn:${pn.toLowerCase()}`);
      const rows = it ? it.rows.filter(r => copies ? !copies.some(c => c.id === r.product.id) : r.product.id !== existing?.id) : [];
      // 1.23: a scanned barcode that is already linked to a product in this project counts too.
      const bcHere = !existing && barcode && projectId
        ? allProducts.find(x => x.project.id === projectId && !myIds.has(x.product.id) && sameBarcode(x.product.barcode, barcode)) : null;
      if (!rows.length && !bcHere) { dup.hidden = true; return; }
      const here = copies ? rows.find(r => copies.some(c => c.projectId === r.project.id))
        : (projectId && rows.find(r => r.project.id === projectId)) || bcHere;
      dup.hidden = false;
      if (here) {
        dupHere = here.product;
        const name = pn || productName(here.product);
        if (existing) {
          dup.innerHTML = `<b>${esc(name)} is already in ${esc(here.project.name)}</b> (${esc(NU(here.product.stock, here.product))} in stock). Add stock to it instead, so it isn't listed twice.
            <div class="actions"><button type="button" class="btn primary" data-a="open">Open it</button></div>`;
          dup.querySelector('[data-a=open]').onclick = () => go(`#/i/${here.product.id}`, true);
        } else {
          // 1.23: straight to Add stock on that product, instead of a second copy.
          dup.innerHTML = `<b>You already have ${esc(name)} in ${esc(here.project.name)}</b> (${esc(NU(here.product.stock, here.product))} in stock). Add stock to it, so it isn't listed twice.
            <div class="actions"><button type="button" class="btn primary" data-a="open">+ Add stock to it</button></div>`;
          dup.querySelector('[data-a=open]').onclick = async () => {
            await DB.clearDraft().catch(() => {});
            if (barcode && !here.product.barcode) await DB.saveProduct({ id: here.product.id, partNumber: here.product.partNumber, description: here.product.description, barcode }).catch(() => {});
            pendingAdd = here.product.id; go(`#/i/${here.product.id}`, true);
          };
        }
      } else if (rows.length && !existing) {
        const src = rows[0].product;
        // 1.33: the unit is the same in every project, so a part number already in use brings its unit
        // (build 41: also when a unit was picked first)
        if (unitFrom !== it.key) {
          unitFrom = it.key;
          if ((src.unit || 'each') !== curUnit()) pickUnit(src.unit);
          if (it.perUnit && !form.elements.perUnit.value) form.elements.perUnit.value = it.perUnit;
        }
        dup.innerHTML = `<b>${esc(pn)} is already in ${esc(rows.map(r => r.project.name).join(', '))}.</b> It will show once on the Inventory tab, with the total of every project.
          ${(!form.elements.description.value.trim() && src.description) || (!photos.length && productPhotos(src).length) ? `<div class="actions"><button type="button" class="btn" data-a="fill">Use its description and photos</button></div>` : ''}`;
        const fill = dup.querySelector('[data-a=fill]');
        if (fill) fill.onclick = () => {
          if (!form.elements.description.value.trim()) form.elements.description.value = src.description || '';
          if (!photos.length) { photos.push(...productPhotos(src)); showPhoto(); }
          if (src.lowStockAt != null && form.elements.lowStockAt.value === '') form.elements.lowStockAt.value = src.lowStockAt;
          checkDup();
        };
      } else dup.hidden = true;
    };
    pnEl.addEventListener('input', checkDup);
    checkDup();
    // Scan (1.15): barcode / QR code, or read the printed part number from the label.
    const fillPn = (v, quiet = false) => {
      pnEl.value = v; pnEl.dispatchEvent(new Event('input', { bubbles: true }));
      if (!quiet) toast(`Part number filled in: ${v}`);
    };
    // 1.23: scan first. Scan barcode → a barcode the app knows fills everything in; a new one is
    // saved with this product and the camera goes on to Read model number. Type it in is last.
    let bc = barcode ? { status: 'linked' } : null;
    const bcEl = frag.querySelector('.bc-note');
    const descEl = form.elements.description;
    const readPn = () => scanCode(onScan, { title: 'Read the model number', mode: 'text' });
    const typePn = () => { pnEl.scrollIntoView({ block: 'center' }); pnEl.focus(); };
    // After a scan, bring what changed on screen (the form is long, the scan card is at the top).
    const reveal = (node) => setTimeout(() => { if (form.isConnected && !node.hidden) node.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 120);
    const drawBc = () => {
      bcEl.hidden = !barcode;
      if (!barcode) { bcEl.replaceChildren(); return; }
      const code = `<span class="bc-code">${ICON.barcode}${esc(barcode)}</span>`;
      const html = {
        linked: `<div class="bc-line">${code}<span class="grow">Barcode linked to this product</span><button type="button" class="link-btn" data-a="unlink">Unlink</button></div>`,
        known: `<div class="card banner ok"><b>Barcode matched.</b> Filled in from ${esc(bc.from || 'your inventory')}. ${code}</div>`,
        fresh: `<div class="card banner"><b>New barcode</b> ${code}<br>It will be saved with this product, so next time this barcode fills everything in.${pnEl.value.trim() ? '' : ` Now add the model number:
          <div class="actions"><button type="button" class="btn" data-a="read">${ICON.text}Read model number</button><button type="button" class="btn" data-a="type">${ICON.pencil}Type it in</button></div>
          <button type="button" class="link-btn" data-a="asis">Use the barcode number as the part number</button>`}</div>`,
      }[bc.status];
      bcEl.innerHTML = html;
      const on = (a, f) => { const b = bcEl.querySelector(`[data-a=${a}]`); if (b) b.onclick = f; };
      on('unlink', () => { barcode = null; bc = null; drawBc(); checkDup(); saveDraft(); toast('Barcode unlinked. Tap Save to keep the change.'); });
      on('read', readPn);
      on('type', typePn);
      on('asis', () => { fillPn(barcode); bc = { status: 'linked' }; drawBc(); });
    };
    /** A scanned store barcode: fill in the product it is linked to, else keep it as new. */
    function useBarcode(code, { next = true } = {}) {
      barcode = code;
      const hits = allProducts.filter(x => !myIds.has(x.product.id) && sameBarcode(x.product.barcode, code));
      const hit = hits.find(x => x.project.id === projectId) || hits[0];
      if (hit) {
        if (hit.product.partNumber) fillPn(hit.product.partNumber, true);
        if (!descEl.value.trim() && hit.product.description) descEl.value = hit.product.description;
        if (!unitTouched && (hit.product.unit || 'each') !== curUnit()) pickUnit(hit.product.unit);
        if (!photos.length && productPhotos(hit.product).length) { photos.push(...productPhotos(hit.product)); showPhoto(); }
        bc = { status: 'known', from: hit.project.name }; drawBc(); checkDup(); saveDraft();
        toast(`Barcode matched: ${productName(hit.product)}`);
        reveal(dupHere ? dup : bcEl);
        return;
      }
      bc = { status: 'fresh' }; drawBc(); checkDup(); saveDraft();
      reveal(dupHere ? dup : bcEl);
      // No model number yet: go on to reading it off the label (Close to type it instead).
      if (next && !pnEl.value.trim()) {
        toast('New barcode saved. Now read the model number.');
        setTimeout(() => { if (form.isConnected && barcode === code && !pnEl.value.trim()) readPn(); }, 400);
      }
    }
    pnEl.addEventListener('change', () => { if (bc?.status === 'fresh') drawBc(); });
    function onScan(v, mode) {
      if (mode === 'code' && isStoreBarcode(v)) return useBarcode(v);
      fillPn(v);
      if (bc?.status === 'fresh') drawBc();
      reveal(pnEl.closest('.field'));
    }
    frag.getElementById('scanPn').onclick = () => scanCode(onScan, { title: 'Scan part number' });
    const idStep = frag.getElementById('idStep');
    if (idStep) {
      idStep.querySelector('[data-a=scan]').onclick = () => scanCode(onScan, { title: 'Scan barcode', mode: 'code' });
      idStep.querySelector('[data-a=read]').onclick = readPn;
      idStep.querySelector('[data-a=type]').onclick = typePn;
    }
    drawBc();

    if (form.elements.proj) form.elements.proj.onchange = () => {
      projectId = form.elements.proj.value;
      project = projects.find(p => p.id === projectId);
      const keepWho = form.elements.who.value;
      const st = placeStart(project);
      const box = form.querySelector('#placePicks');
      box.innerHTML = locPick(project, st.loc) + ownPick(project, st.own);
      wirePicks(box);
      form.elements.who.value = keepWho;
      notesFor(projectId).then(setNotes);
      checkDup();
    };
    if (form.elements.proj) form.elements.proj.addEventListener('change', () => saveDraft());

    // Build 41: Edit product with unsaved changes asks before Back or Cancel drops them.
    const snap = () => JSON.stringify([...new FormData(form)].filter(([, v]) => typeof v === 'string'));
    const startSnap = snap(), startPhotos = photos.slice(), startBarcode = barcode;
    const backHash = allItem ? `#/inventory/${encodeURIComponent(allKey)}` : `#/i/${productId}`;
    function checkDirty() {
      if (!form.isConnected || saving) return;
      const dirty = snap() !== startSnap || barcode !== startBarcode || photos.length !== startPhotos.length || photos.some((b, i) => b !== startPhotos[i]);
      if (dirty !== !!leave) setLeave(dirty ? { back: backHash } : null);
    }
    if (existing) { form.addEventListener('input', checkDirty); form.addEventListener('change', checkDirty); }

    // Unsaved form (build 16): kept as you type, so if the phone closes the browser (for
    // example while the camera app is open) the form comes back filled in. New inventory only.
    const draftKey = fromInv ? 'inv' : `p:${projectId}`;
    const PICKS = ['who', 'loc', 'own'];
    let draftTimer = null;
    function readFields() {
      const f = form.elements;
      const o = { proj: projectId, partNumber: f.partNumber.value, description: f.description.value,
        initialStock: f.initialStock?.value, lowStockAt: f.lowStockAt.value, barcode,
        unit: f.unit.value, unitNew: f.unitNew.value, perUnit: f.perUnit.value,
        // Only a changed date is kept, so a form picked up the next day doesn't quietly back-date itself.
        date: f.date && f.date.value !== toDateInput() ? f.date.value : '', note: f.note?.value || '' };
      for (const n of PICKS) if (f[n]) o[n] = { v: f[n].value, t: f[`${n}New`].value };
      return o;
    }
    async function writeDraft() {
      clearTimeout(draftTimer); draftTimer = null;
      if (existing || !form.isConnected) return;
      const fields = readFields();
      const has = photos.length || barcode || fields.partNumber.trim() || fields.description.trim() || fields.lowStockAt.trim() || fields.date || fields.note.trim() || fields.unit !== 'each';
      try {
        if (has) await DB.setDraft({ key: draftKey, route: location.hash, at: Date.now(), fields, photos: photos.slice() });
        else { const d = await DB.getDraft(); if (d?.key === draftKey) await DB.clearDraft(); }
      } catch (e) { console.error(e); }
    }
    function saveDraft() { if (existing) { checkDirty(); return; } clearTimeout(draftTimer); draftTimer = setTimeout(writeDraft, 400); }
    if (!existing) {
      form.addEventListener('input', saveDraft);
      form.addEventListener('change', saveDraft);
      frag.querySelectorAll('[data-s]').forEach(b => b.addEventListener('click', saveDraft));
      // Leaving the screen (camera app, home button, another app) saves straight away.
      const onHide = () => {
        if (!form.isConnected) { document.removeEventListener('visibilitychange', onHide); return; }
        if (document.hidden) writeDraft();
      };
      document.addEventListener('visibilitychange', onHide);
      const d = await DB.getDraft().catch(() => null);
      if (d && d.key === draftKey && Date.now() - d.at < DRAFT_DAYS * 864e5) {
        const f = d.fields || {};
        if (form.elements.proj && f.proj && f.proj !== projectId && projects.some(p => p.id === f.proj)) {
          form.elements.proj.value = f.proj; form.elements.proj.onchange();
        }
        form.elements.partNumber.value = f.partNumber || '';
        form.elements.description.value = f.description || '';
        if (form.elements.initialStock && f.initialStock != null) form.elements.initialStock.value = f.initialStock;
        form.elements.lowStockAt.value = f.lowStockAt || '';
        if (f.unit) {
          if (f.unit !== '__new') pickUnit(f.unit); else { unitSel.value = '__new'; unitNew.value = f.unitNew || ''; syncUnit(); }
          unitTouched = f.unit !== 'each';
          form.elements.perUnit.value = f.perUnit || '';
        }
        if (form.elements.date && f.date && f.date <= toDateInput()) form.elements.date.value = f.date;
        if (form.elements.note) { form.elements.note.value = f.note || ''; form.elements.note.oninput?.(); }
        for (const n of PICKS) {
          const sel = form.elements[n], inp = form.elements[`${n}New`], v = f[n];
          if (!sel || !v) continue;
          if ([...sel.options].some(o => o.value === v.v)) sel.value = v.v;
          else if (!v.v.startsWith('__')) { sel.value = '__new'; inp.value = v.v; }
          if (v.t) inp.value = v.t;
          inp.hidden = sel.value !== '__new';
        }
        photos.splice(0, photos.length, ...(d.photos || []).filter(Boolean));
        if (f.barcode) { barcode = f.barcode; bc = { status: 'fresh' }; drawBc(); }
        showPhoto(); syncStart(); checkDup();
        const note = frag.querySelector('.draft-note');
        note.hidden = false;
        const when = new Date(d.at).toDateString() === new Date().toDateString()
          ? new Date(d.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : fmtStamp(new Date(d.at).toISOString());
        note.innerHTML = `<b>Picked up where you left off</b> at ${esc(when)}. This form wasn't saved yet.
          <div class="actions"><button type="button" class="btn" data-a="fresh">Start over</button></div>`;
        note.querySelector('[data-a=fresh]').onclick = async () => { await DB.clearDraft().catch(() => {}); render(); };
      }
    }

    if (!existing && scanPrefill) {
      const pre = scanPrefill; scanPrefill = null;
      if (pre.barcode) useBarcode(pre.barcode); else { pnEl.value = pre.pn; checkDup(); saveDraft(); }
    }

    // Build 41: a second tap while the first one is still saving does nothing.
    let saving = false;
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (saving) return;
      saving = true;
      try { saving = await saveForm(); } catch (err) { console.error(err); saving = false; toast('Could not save'); }
    };
    /** Resolves true when it saved and is leaving the form. */
    const saveForm = async () => {
      const partNumber = form.elements.partNumber.value.trim();
      const description = form.elements.description.value.trim();
      if (fromInv && !projectId) { toast('Choose the project to add it to'); form.elements.proj.focus(); return false; }
      if (!partNumber && !description) { toast('Add a part number or description'); form.elements.partNumber.focus(); return false; }
      if (dupHere) { toast(existing ? `Already in ${project.name}. Tap Open it to go to that one, or use another part number.` : `Already in ${project.name}. Tap + Add stock to it to add stock there.`); dup.scrollIntoView({ block: 'center' }); return false; }
      // 1.33: unit. A typed unit that matches one on the list (e.g. "feet", "box") uses that one.
      let unit = unitSel.value, newUnit = null;
      if (unit === '__new') {
        const typed = unitNew.value.trim();
        if (!typed) { toast('Type the name of the new unit'); unitNew.focus(); return false; }
        const t = typed.toLowerCase();
        unit = UNITS.find(u => [u.key, u.name.toLowerCase(), u.one, u.many].includes(t))?.key
          || [...unitSel.options].map(o => o.value).find(v => v !== '__new' && v.toLowerCase() === t) || typed;
        newUnit = unit;
      }
      const perRaw = form.elements.perUnit.value.trim();
      let perUnit = unitOf(unit).pack && perRaw !== '' && parseFloat(perRaw) > 0 ? DB.q2(parseFloat(perRaw)) : null;
      // build 38: every copy of this part number shares the unit, archived projects included
      let unitCopies = [];
      const oldKey = allItem ? allKey : existing ? invKey(existing) : null;
      if (existing || partNumber) {
        const key = allItem && !partNumber ? allKey : invKey({ ...(existing || {}), partNumber });
        const all = key.startsWith('pn:') ? (await inventoryItems({ withArchived: true })).items.find(i => i.key === key) : null;
        unitCopies = (all?.rows || []).map(r => ({ product: r.product, buckets: r.buckets }));
        if (existing && !unitCopies.some(c => c.product.id === existing.id)) unitCopies.push({ product: existing, buckets: DB.bucketsOf(await DB.listMovements(existing.id)) });
        for (const r of allItem?.rows || []) if (!unitCopies.some(c => c.product.id === r.product.id)) unitCopies.push({ product: r.product, buckets: r.buckets });
        // Build 41: joining a part number other projects already have. It brings its unit with it;
        // a different unit on this form is only used after asking.
        const theirs = key === oldKey ? [] : (all?.rows || []).filter(r => !myIds.has(r.product.id));
        if (theirs.length) {
          const u0 = theirs[0].product.unit || 'each', per0 = theirs.find(r => r.product.perUnit)?.product.perUnit ?? null;
          if (unit === u0 && perUnit == null) perUnit = per0;
          if (unit !== u0 || (per0 != null && perUnit !== per0)) {
            const nameOf = (u, per) => unitOf(u).pack && per ? `Box of ${N(per)}` : unitOf(u).name;
            const ans = await unitAskSheet(partNumber, theirs.map(r => r.project.name).join(', '), nameOf(u0, per0), nameOf(unit, perUnit));
            if (!ans) return false;
            if (ans === 'keep') {
              pickUnit(u0); form.elements.perUnit.value = per0 ?? '';
              toast(existing ? `Unit is now ${unitOf(u0).name}. Tap Save.` : `Unit is now ${unitOf(u0).name}. Check the quantity, then tap Add inventory.`);
              form.querySelector('#qtyLbl')?.scrollIntoView({ block: 'center' });
              return false;
            }
          }
        }
      }
      // build 38: Each, Box, Bag and Spool are whole numbers. Stock with decimals (from feet or
      // meters) is rounded with a Count correction, so Remove, Move and All keep working.
      const toRound = unitOf(unit).dec ? [] : unitCopies.flatMap(c => c.buckets.filter(b => !Number.isInteger(b.qty)).map(b => ({ product: c.product, ...b })));
      const lowToRound = unitOf(unit).dec ? [] : unitCopies.filter(c => c.product.lowStockAt != null && !Number.isInteger(c.product.lowStockAt)).map(c => c.product);
      if (toRound.length && !await roundSheet(toRound, unit)) return false;
      if (newUnit) await DB.addUnit(newUnit);
      const doRound = async () => {
        for (const b of toRound) {
          await DB.setCount({ productId: b.product.id, location: b.location, owner: b.owner, person: lastPerson.get(), count: Math.round(b.qty),
            note: `Rounded to a whole number when the unit changed to ${unitOf(unit).name}` }).catch(() => {});
        }
        for (const p2 of lowToRound) await DB.setLowStock(p2.id, Math.round(p2.lowStockAt)).catch(() => {});
      };
      if (allItem) {
        for (const c of copies) await DB.saveProduct({ id: c.id, projectId: c.projectId, partNumber, description, barcode, photo: photos[0] || null, morePhotos: photos.slice(1), unit, perUnit });
        for (const { product: c } of unitCopies) {
          if (copies.some(x => x.id === c.id) || ((c.unit || 'each') === unit && (c.perUnit ?? null) === perUnit)) continue;
          await DB.saveProduct({ id: c.id, partNumber: c.partNumber, description: c.description, unit, perUnit });
        }
        await doRound();
        toast(`Saved in ${plural(copies.length, 'project')}`);
        noteRename(allKey, invKey({ ...copies[0], partNumber }));
        goBack(`#/inventory/${encodeURIComponent(invKey({ ...copies[0], partNumber }))}`);
        return true;
      }
      const lowRaw = form.elements.lowStockAt.value.trim();
      const lowStockAt = lowRaw === '' ? null : readQty(lowRaw, unit);
      if (lowRaw !== '' && (isNaN(lowStockAt) || lowStockAt < 0)) { toast('Low-stock warning must be 0 or more'); return false; }
      const initialStock = existing ? undefined : Math.max(0, readQty(form.elements.initialStock.value, unit));
      let location, owner, person, when, note;
      if (initialStock > 0) {
        when = readDate(form, toDateInput(), null);
        if (!when) return false;
        note = form.elements.note.value.trim();
        location = readPick(form, 'loc'); owner = readPick(form, 'own'); person = readPick(form, 'who');
        if (person == null) { toast('Choose or type who is adding the starting stock'); return false; }
        if (location == null) { toast('Choose or type a storage location for the starting stock'); return false; }
        if (owner == null) { toast('Choose or type a product owner for the starting stock'); return false; }
        lastPlace.set(projectId, { location, owner });
        lastPerson.set(person);
      }
      const rec = await DB.saveProduct({
        id: existing?.id, projectId, partNumber, description, barcode, photo: photos[0] || null, morePhotos: photos.slice(1),
        initialStock, location, owner, person, lowStockAt, at: when?.at, dateOnly: when?.dateOnly, note, unit, perUnit,
      });
      // 1.33: the unit is the same in every project's copy of this part number (build 38:
      // archived projects too).
      for (const { product: c } of unitCopies) {
        if (c.id === rec.id || ((c.unit || 'each') === unit && (c.perUnit ?? null) === perUnit)) continue;
        await DB.saveProduct({ id: c.id, partNumber: c.partNumber, description: c.description, unit, perUnit });
      }
      await doRound();
      if (!existing) { clearTimeout(draftTimer); draftTimer = null; await DB.clearDraft().catch(() => {}); }
      if (fromInv) ss.set('invLastProj', projectId);
      const onDay = when?.dateOnly ? ` on ${fmtDay(toDateInput(new Date(when.at)))}` : '';
      toast(existing ? 'Saved' : initialStock > 0 ? `Added ${NU(initialStock, unit)} to ${project.name}${onDay}` : `Added to ${project.name}`);
      if (existing) noteRename(oldKey, invKey(rec));
      goBack(existing ? `#/i/${rec.id}` : fromInv ? `#/inventory/${encodeURIComponent(invKey(rec))}` : `#/p/${projectId}`);
      return true;
    };
    return frag;
  }

  // ---------- product pages (1.11) ----------
  // Both product pages share: a swipeable photo strip (main photo first), a stock card with a
  // Storage Location / Product Owner / Qty table, and Remove · Move · Add buttons.
  const ICO_PIN = '<svg class="ti" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
  const ICO_USER = '<svg class="ti" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6"/></svg>';
  const sortPlaces = (list) => list.slice().sort((a, b) => (a.location === '') - (b.location === '') || natCmp(a.location, b.location) || natCmp(a.owner, b.owner));
  /** Storage Location | Product Owner | Qty, one row per place that holds stock. */
  /** 1.28: a storage location or product owner name that opens its page under Lists. Works
   *  inside a card that is itself a link (the click is caught before the card's link). */
  const listLinkHtml = (kind, n) => n ? `<span class="list-link" role="link" tabindex="0" data-list="${kind}" data-name="${esc(n)}">${esc(n)}</span>` : nameHtml(n);
  document.addEventListener('click', (e) => {
    const t = e.target.closest?.('[data-list]');
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    go(listHash(t.dataset.list, t.dataset.name));
  }, true);
  /** 1.33: the unit under a product's name in report tables: "Unit: Box (of 100)". */
  const unitLineHtml = (p) => `<div class="rp-ds rp-u">Unit: ${esc(unitOf(p).name)}${packText(p) ? ` (of ${N(p.perUnit)})` : ''}</div>`;
  /** 1.33: "Box of 100" under the product name, when set. */
  const packTagHtml = (p) => packText(p) ? `<p class="pack-tag"><span>${esc(packText(p))}</span></p>` : '';
  /** 1.33: the Qty column is named for the unit ("Boxes", "Feet"); p is the product. */
  const placeTableHtml = (places, p) => `<table class="ptable">
    <thead><tr><th>Storage Location</th><th>Product Owner</th><th class="n">${unitOf(p).key === 'each' ? 'Qty' : esc(uCap(p))}</th></tr></thead>
    <tbody>${sortPlaces(places).map(b => `<tr><td>${ICO_PIN}${listLinkHtml('locations', b.location)}</td><td>${ICO_USER}${listLinkHtml('owners', b.owner)}</td><td class="n">${N(b.qty)}</td></tr>`).join('')}</tbody></table>`;

  // ---------- 1.19: product list views (List / Big photos / Grid) ----------
  const VIEWS = [
    ['list', 'List', '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1"/></svg>'],
    ['big', 'Big photos', '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><path d="M14 7h7M14 16h7" stroke-linecap="round"/></svg>'],
    ['grid', 'Grid', '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>'],
  ];
  const listView = () => { const v = ls.get('listView'); return VIEWS.some(x => x[0] === v) ? v : 'big'; };
  const viewSwitchHtml = () => `<div class="view-switch" role="group" aria-label="How to show products">${VIEWS.map(([v, l, ico]) =>
    `<button type="button" data-view="${v}" aria-label="${l}" title="${l}" aria-pressed="${listView() === v}" class="${listView() === v ? 'on' : ''}">${ico}</button>`).join('')}</div>`;
  /** Wires the switch; redraw() repaints the list in the new view. */
  function wireViewSwitch(frag, list, redraw) {
    const sw = frag.querySelector('.view-switch');
    if (!sw) return;
    sw.querySelectorAll('button').forEach(b => b.onclick = () => {
      ls.set('listView', b.dataset.view);
      sw.querySelectorAll('button').forEach(x => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
      redraw();
    });
  }
  /** Press and hold a product's photo in a list to see its photos full screen without
   *  opening the product. photosOf(peek) gives the photos for an item's data-peek key. */
  function wirePeek(list, photosOf) {
    if (!list) return;
    let t = 0, start = null, fired = false;
    const cancel = () => { clearTimeout(t); start = null; };
    list.addEventListener('pointerdown', (e) => {
      const th = e.target.closest('img.thumb');
      const a = th?.closest('[data-peek]');
      fired = false;
      if (!a) return;
      start = { x: e.clientX, y: e.clientY };
      t = setTimeout(() => {
        start = null;
        const photos = photosOf(a.dataset.peek).filter(Boolean);
        if (!photos.length) return;
        fired = true;
        navigator.vibrate?.(15);
        photoViewer(photos.map((photo, i) => ({ photo, label: i ? `Photo ${i + 1}` : 'Main photo' })), 0);
      }, 450);
    });
    list.addEventListener('pointermove', (e) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel(); });
    list.addEventListener('pointerup', cancel);
    list.addEventListener('pointercancel', cancel);
    list.addEventListener('contextmenu', (e) => { if (e.target.closest('img.thumb')) e.preventDefault(); });
    // The tap that ends a press-and-hold must not also open the product.
    list.addEventListener('click', (e) => { if (fired) { e.preventDefault(); e.stopPropagation(); fired = false; } }, true);
  }
  /** One product in the current view. r: { href, photo, pn, low, desc, sub, qty, unit, lowCls, peek } */
  function productItemHtml(r, view) {
    const thumb = r.photo ? `<img class="thumb" alt="" loading="lazy" src="${blobUrl(r.photo)}">` : `<div class="thumb">${ICON.box}</div>`;
    // 1.28: the Low tag sits under the count, so a long part number can't push it off the card.
    const count = `<div class="count ${r.qty ? '' : 'zero'} ${r.lowCls || ''}"><span class="n">${N(r.qty)}</span><span class="l">${r.unit}</span>${r.low ? '<span class="tag low">Low</span>' : ''}</div>`;
    if (view === 'grid') return `<a class="card gcard" href="${r.href}" data-peek="${esc(r.peek)}">
        <div class="gphoto">${thumb}<span class="gqty ${r.qty ? '' : 'zero'}">${N(r.qty)}${r.unit && r.unit !== 'each' ? ` <small>${r.unit}</small>` : ''}</span>${r.low ? '<span class="tag low">Low</span>' : ''}</div>
        <div class="gtext"><div class="t pn2">${esc(r.pn || '—')}</div><div class="s">${esc(r.desc)}</div></div></a>`;
    return `<a class="card row" href="${r.href}" data-peek="${esc(r.peek)}">${thumb}
        <div class="grow"><div class="t pn2">${esc(r.pn || '—')}</div><div class="s">${esc(r.desc)}</div>${r.sub ? `<div class="s inv-where">${r.sub}</div>` : ''}</div>
        ${count}</a>`;
  }

  function galleryHtml(photos) {
    if (!photos.length) return `<div class="hero">${ICON.camera}</div>`;
    const many = photos.length > 1;
    return `<div class="gallery ${many ? 'multi' : ''}">${photos.map((b, i) => `<button type="button" class="g-ph" data-i="${i}" aria-label="${i ? `Photo ${i + 1}` : 'Main photo'}, tap to see full size">
        <img alt="" src="${blobUrl(b)}">${many && !i ? '<span class="g-main">★ Main</span>' : ''}</button>`).join('')}</div>
      ${many ? `<div class="g-dots" aria-hidden="true">${photos.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}`;
  }
  function wireGallery(frag, photos) {
    const g = frag.querySelector('.gallery');
    if (!g) return;
    g.querySelectorAll('.g-ph').forEach(b => b.onclick = () =>
      photoViewer(photos.map((photo, i) => ({ photo, label: i ? `Photo ${i + 1}` : 'Main photo' })), +b.dataset.i));
    const dots = frag.querySelectorAll('.g-dots i');
    if (dots.length) g.addEventListener('scroll', () => {
      const w = g.firstElementChild.offsetWidth + 8;
      const i = Math.min(dots.length - 1, Math.round(g.scrollLeft / w));
      dots.forEach((d, k) => d.classList.toggle('on', k === i));
    }, { passive: true });
  }

  /** Add / Remove / Move, then a toast with Undo. choices (Inventory tab) adds a Project
   *  dropdown; picking a project that doesn't have the product yet creates it there. */
  async function stockAction(dir, product, choices = null) {
    const r = dir === 'move' ? await moveSheet(product, null, { choices }) : await movementSheet(product, dir, null, { choices });
    if (!r) return;
    if (r.kind === 'xfer') return transferAction(r, choices);
    const { lowStockAt, product: target, ...entry } = r;
    if (choices) ss.set('invLastProj', target.projectId);
    let pid = target.id, created = false, res;
    try {
      if (!pid) {
        const rec = await DB.saveProduct({ projectId: target.projectId, partNumber: target.partNumber, description: target.description, barcode: target.barcode || null,
          photo: target.photo || null, morePhotos: target.morePhotos || [], lowStockAt: lowStockAt ?? null, initialStock: 0, unit: target.unit, perUnit: target.perUnit });
        pid = rec.id; created = true;
      }
      res = await DB.addMovement({ productId: pid, ...entry });
      if (lowStockAt !== undefined && !created) res.product = await DB.setLowStock(pid, lowStockAt);
    } catch (err) {
      toast(err.code === 'NEGATIVE' ? `Can't save: ${err.message}` : 'Could not save');
      if (created) await DB.deleteProduct(pid).catch(() => {});
      render(); return;
    }
    const { product: after, movement } = res;
    render();
    if (!movement) return;
    const pName = choices ? choices.find(c => c.product === target)?.project.name : null;
    const there = pName ? ` there` : ' in stock';
    const msg = r.kind === 'move' ? `Moved ${NU(r.qty, after)} to ${placeLabel(r.toLocation, r.toOwner)}${pName ? ` in ${pName}` : ''}`
      : `${r.delta > 0 ? 'Added' : 'Removed'} ${NU(Math.abs(r.delta), after)}${pName ? ` ${r.delta > 0 ? 'to' : 'from'} ${pName}` : ''} · ${N(after.stock)}${there}`;
    const lowNote = lowStockAt !== undefined ? (lowStockAt == null ? ' · Warning off' : ` · Warns at ${N(lowStockAt)}`) : '';
    if (r.delta < 0 && await offerArchiveIfEmpty(target.projectId)) return;   // 1.31
    toast(msg + lowNote + (DB.isLow(after) && r.delta < 0 ? ' · Low stock' : ''), [
      { label: 'Undo', run: async () => {
        await DB.deleteMovement(movement.id);
        if (created) await DB.deleteProduct(pid);
        toast('Undone'); render();
      } },
    ]);
  }
  // ---------- remove several products at once (1.37) ----------
  // Tick what was used, enter how many from each place, then save it all with one date,
  // team member and note. What is ticked is kept on this phone until the end of the day,
  // per project, so leaving the screen (or the phone closing the app) doesn't lose it.
  const removePicks = {
    all() { try { const d = JSON.parse(ls.get('removePicks')); return d && d.day === toDateInput() ? d.proj : {}; } catch { return {}; } },
    get(pid) { return this.all()[pid] || {}; },
    set(pid, picks) {
      const proj = this.all();
      if (Object.keys(picks).length) proj[pid] = picks; else delete proj[pid];
      ls.set('removePicks', JSON.stringify({ day: toDateInput(), proj }));
    },
  };
  /** The button above a product list that opens the screen. */
  const removeManyBtn = (hash) => `<a class="btn many-btn" href="${hash}">− Remove several products</a>`;

  /** projectId = opened inside that project; without it (Inventory tab) the project is picked on top. */
  async function viewRemoveMany(projectId = null) {
    const { rows, projects } = await activeStock();
    const fromInv = !projectId, back = fromInv ? '#/inventory' : `#/p/${projectId}`;
    const choices = projects.filter(p => rows.some(r => r.project.id === p.id)).sort((a, b) => natCmp(a.name, b.name));
    if (fromInv) {
      const wants = [ss.get('removeProj'), invState.proj, ss.get('invLastProj')];
      projectId = (choices.length === 1 ? choices[0] : choices.find(p => p.id === wants.find(w => choices.some(c => c.id === w))))?.id || null;
    }
    const project = projects.find(p => p.id === projectId) || null;
    if (!fromInv && !project) return notFound();
    setChrome({ title: 'Remove several', back });
    if (fromInv ? !choices.length : !choices.includes(project)) {
      return h(`<div class="empty">${ICON.box}<b>Nothing in stock</b>There is nothing to remove${fromInv ? '' : ' in this project'}.</div>`);
    }

    const items = [];            // [{ p, places: [{ key, location, owner, qty }] }]
    for (const r of rows) {
      if (r.project.id !== projectId) continue;
      let it = items.find(x => x.p.id === r.product.id);
      if (!it) items.push(it = { p: r.product, places: [] });
      it.places.push({ key: `${r.location}\u0001${r.owner}`, location: r.location, owner: r.owner, qty: r.qty });
    }
    items.sort((a, b) => natCmp(productName(a.p), productName(b.p)));
    // picks[productId][place] = what is typed in that box. Products and places that ran out are dropped.
    const picks = {}, kept = projectId ? removePicks.get(projectId) : {};
    for (const it of items) {
      if (!kept[it.p.id]) continue;
      picks[it.p.id] = Object.fromEntries(it.places.map(b => [b.key, kept[it.p.id][b.key] ?? '']));
    }
    const save = () => removePicks.set(projectId, picks);

    const frag = h(`<div class="many-page">
      ${fromInv ? `<label class="field"><span>Project</span><select class="input" id="rmProj">
        ${project ? '' : '<option value="" disabled selected>Choose a project…</option>'}
        ${choices.map(c => `<option value="${esc(c.id)}" ${c.id === projectId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`
      : `<p class="cc-hint">From <b>${esc(project.name)}</b></p>`}
      ${project ? `<p class="cc-hint">Tick what was used and enter how many. The date, team member and note come next, once for everything.</p>
        <div class="search-wrap"><input class="search" type="search" placeholder="Search part #, description" autocomplete="off" enterkeyhint="search">
          <button type="button" class="scan-btn" id="rmScan" aria-label="Scan to tick a product">${ICON.barcode}</button></div>
        <div class="sel-bar"><span data-a="count" aria-live="polite"></span><button type="button" class="link-btn" data-a="clear">Clear all</button></div>
        <div id="rmList"></div>
        <div class="empty" id="rmNone" hidden></div>
        <div class="cc-foot"><button type="button" class="btn primary wide" data-a="next" disabled></button></div>` : ''}
    </div>`);
    const sel = frag.getElementById('rmProj');
    if (sel) sel.onchange = () => { ss.set('removeProj', sel.value); render(); };
    if (!project) return frag;

    const list = frag.getElementById('rmList'), none = frag.getElementById('rmNone'), next = frag.querySelector('[data-a=next]');
    const countEl = frag.querySelector('[data-a=count]'), clearBtn = frag.querySelector('[data-a=clear]'), search = frag.querySelector('.search');
    /** What a box holds: { n } or { err }. Empty counts as 0. */
    const readBox = (it, b) => {
      const raw = String(picks[it.p.id]?.[b.key] ?? '').trim();
      if (!raw) return { n: 0 };
      const v = Number(raw);
      if (isNaN(v) || v < 0) return { err: 'Enter 0 or more' };
      if (!unitOf(it.p).dec && !Number.isInteger(v)) return { err: 'Whole numbers only' };
      if (DB.q2(v) > b.qty) return { err: `Only ${NU(b.qty, it.p)} here` };
      return { n: DB.q2(v) };
    };
    const drawBar = () => {
      const n = Object.keys(picks).length;
      countEl.textContent = n ? `${plural(n, 'product')} ticked` : 'Nothing ticked yet';
      clearBtn.hidden = !n;
      next.disabled = !n;
      next.textContent = n ? `Next: ${plural(n, 'product')}` : 'Tick what was used';
    };
    const cards = new Map();
    const drawCard = (it) => {
      const { p, places } = it, on = !!picks[p.id], many = places.length > 1, pack = packText(p);
      const node = h(`<div class="card many ${on ? 'on' : ''}">
        <label class="many-top"><input type="checkbox" class="check" ${on ? 'checked' : ''}>
          ${p.photo ? `<img class="thumb" alt="" src="${blobUrl(p.photo)}">` : `<div class="thumb">${ICON.box}</div>`}
          <span class="grow"><span class="t">${esc(p.partNumber || 'No part number')}</span>
            <span class="s">${esc([p.description, pack].filter(Boolean).join(' · '))}</span>
            <span class="s">${many ? plural(places.length, 'place') : esc(placeLabel(places[0].location, places[0].owner))}</span></span>
          <span class="rec">In stock<b>${N(p.stock)}</b>${esc(uWord(p, p.stock))}</span></label>
        ${on ? places.map((b, i) => `<div class="many-line" data-i="${i}">
          ${many ? `<div class="many-place">${esc(placeLabel(b.location, b.owner))} <span class="muted">(${esc(NU(b.qty, p))})</span></div>` : ''}
          <div class="stepper"><button type="button" class="qbtn minus" data-s="-1" aria-label="One less">−</button>
            <input class="input" type="number" ${qtyAttrs(p, 0)} value="${esc(picks[p.id][b.key])}" placeholder="0" aria-label="${esc(`${productName(p)}, removed from ${placeLabel(b.location, b.owner)}`)}" enterkeyhint="done">
            <button type="button" class="qbtn plus" data-s="1" aria-label="One more">+</button>
            <button type="button" class="qbtn all" data-a="all"><span>All</span><small>${N(b.qty)}</small></button></div>
          <div class="many-err" role="alert" hidden></div></div>`).join('') : ''}
      </div>`).firstElementChild;
      node.querySelector('.check').onchange = (e) => {
        if (e.target.checked) picks[p.id] = Object.fromEntries(places.map(b => [b.key, many ? '' : '1']));
        else delete picks[p.id];
        save(); drawCard(it); drawBar();
        cards.get(p.id).querySelector('.check').focus({ preventScroll: true });
      };
      node.querySelectorAll('.many-line').forEach(line => {
        const b = places[+line.dataset.i], q = line.querySelector('input'), errEl = line.querySelector('.many-err'), all = line.querySelector('.all');
        const paint = () => {
          const v = readBox(it, b);
          errEl.hidden = !v.err; errEl.textContent = v.err || '';
          all.classList.toggle('on', v.n === b.qty);
        };
        const set = (v) => { q.value = v; picks[p.id][b.key] = String(v); save(); paint(); };
        // a half-typed or invalid number reads as '' in a number box: keep it as an error, not as empty
        q.oninput = () => { picks[p.id][b.key] = q.validity.badInput ? 'x' : q.value; save(); paint(); };
        q.onkeydown = (e) => { if (e.key === 'Enter') q.blur(); };
        line.querySelectorAll('[data-s]').forEach(x => x.onclick = () => set(Math.min(b.qty, Math.max(0, DB.q2((parseFloat(q.value) || 0) + (+x.dataset.s))))));
        all.onclick = () => { set(b.qty); navigator.vibrate?.(15); };
        paint();
      });
      const old = cards.get(p.id);
      if (old) { node.hidden = old.hidden; old.replaceWith(node); } else list.append(node);
      cards.set(p.id, node);
    };
    const filter = () => {
      const q = search.value.trim().toLowerCase();
      let n = 0;
      for (const it of items) {
        const ok = !q || `${it.p.partNumber} ${it.p.description}`.toLowerCase().includes(q);
        cards.get(it.p.id).hidden = !ok; if (ok) n++;
      }
      none.hidden = !!n; none.textContent = n ? '' : `Nothing in stock here matches “${search.value.trim()}”.`;
    };
    const show = (it) => {
      search.value = ''; filter();
      const c = cards.get(it.p.id);
      c.scrollIntoView({ block: 'center' });
      return c;
    };
    const tick = (it) => { const c = show(it).querySelector('.check'); if (!c.checked) c.click(); };
    items.forEach(drawCard);
    drawBar();
    search.oninput = filter;
    clearBtn.onclick = async () => {
      if (!await confirmSheet('Clear everything ticked?', 'Nothing has been removed from your stock yet.', 'Clear all', 'Keep')) return;
      for (const k of Object.keys(picks)) delete picks[k];
      save(); items.forEach(drawCard); drawBar();
    };
    frag.getElementById('rmScan').onclick = () => scanCode((v, mode) => {
      const code = mode === 'code' && isStoreBarcode(v);
      const it = (code && items.find(x => sameBarcode(x.p.barcode, v))) || items.find(x => sameName(x.p.partNumber || '', v));
      if (it) tick(it); else toast(`${code ? `Barcode ${v}` : v} isn't in stock in ${project.name}`);
    }, { title: 'Scan to tick' });

    next.onclick = () => {
      const lines = [];
      for (const it of items) {
        if (!picks[it.p.id]) continue;
        const read = it.places.map(b => ({ b, ...readBox(it, b) }));
        const bad = read.find(x => x.err);
        const stop = bad ? bad.err : read.some(x => x.n > 0) ? '' : 'Enter how many, or untick it';
        if (stop) {
          show(it).querySelectorAll('.many-line input')[bad ? read.indexOf(bad) : 0].focus({ preventScroll: true });
          toast(`${productName(it.p)}: ${stop}`); return;
        }
        for (const x of read) if (x.n > 0) lines.push({ p: it.p, ...x.b, n: x.n });
      }
      removeManySheet(project, lines, { onSaved: () => { for (const k of Object.keys(picks)) delete picks[k]; save(); goBack(back); } });
    };
    return frag;
  }

  /** The last step: everything about to be removed, with one date, team member and note. */
  async function removeManySheet(project, lines, { onSaved }) {
    const ids = [...new Set(lines.map(l => l.p.id))];
    const [notes, people, ...hist] = await Promise.all([
      DB.recentNotes(project.id).catch(() => []), DB.listPeople(), ...ids.map(id => DB.listMovements(id)),
    ]);
    const moves = Object.fromEntries(ids.map((id, i) => [id, hist[i]]));
    const today = toDateInput();
    const left = (p) => DB.q2(p.stock - lines.filter(l => l.p.id === p.id).reduce((a, l) => a + l.n, 0));
    const prodOf = (id) => lines.find(l => l.p.id === id).p;
    const lowAfter = (p) => DB.isLow({ ...p, stock: left(p) });
    sheet(`<h3>Remove ${plural(ids.length, 'product')}</h3>
      <p class="desc" style="margin-top:-8px">From ${esc(project.name)}</p>
      <div class="card rv-list many-rv">${ids.map(id => {
        const p = prodOf(id), mine = lines.filter(l => l.p.id === id);
        return `<div class="rv-row"><span><b>${esc(productName(p))}</b>${mine.map(l =>
          `<br><small class="desc">${mine.length > 1 ? `${N(l.n)} from ` : ''}${esc(placeLabel(l.location, l.owner))}</small>`).join('')}</span>
          <span class="many-n"><b>−${esc(NU(DB.q2(p.stock - left(p)), p))}</b><small>${N(left(p))} left${lowAfter(p) ? ' · <i>Low</i>' : ''}</small></span></div>`;
      }).join('')}</div>
      <form class="move-form" autocomplete="off">
        ${dateHtml(today, today)}
        ${personHtml(people)}
        ${noteHtml('', 'e.g. 2nd floor, sections 15A')}
        <div class="actions"><button type="button" class="btn" data-a="no">Back</button>
          <button class="btn out">Remove</button></div>
      </form>`, (el, close) => {
      const f = el.querySelector('form');
      wirePicks(el);
      wireNoteChips(el, f.elements.note, notes);
      el.querySelector('[data-a=no]').onclick = close;
      let busy = false;
      f.onsubmit = async (e) => {
        e.preventDefault();
        if (busy) return;
        const person = readPick(f, 'who');
        if (person == null) { toast(WHO_MSG); return; }
        const d = readDate(f, today, null, today);
        if (!d) return;
        for (const l of lines) {
          const dip = dipMsg(moves[l.p.id], null, { kind: 'out', delta: -l.n, ...d, location: l.location, owner: l.owner });
          if (dip) { toast(`${productName(l.p)}: ${dip}`); return; }
        }
        busy = true;
        let saved;
        try {
          saved = await DB.removeMany(lines.map(l => ({ productId: l.p.id, location: l.location, owner: l.owner, qty: l.n })),
            { ...d, person, note: f.elements.note.value });
        } catch (err) {
          busy = false;
          toast(err.code === 'NEGATIVE' ? `Nothing was removed: ${err.message}` : 'Could not save. Nothing was removed.');
          return;
        }
        lastPerson.set(person);
        const nLow = ids.filter(id => lowAfter(prodOf(id))).length;
        close();
        onSaved();
        // shown after the screen changes, so it stays up; the archive offer needs the new screen too
        afterRender = async () => {
          if (await offerArchiveIfEmpty(project.id)) return;
          toast(`Removed ${plural(ids.length, 'product')} from ${project.name}${nLow ? ` · ${N(nLow)} low` : ''}`, [{ label: 'Undo', run: async () => {
            try { await DB.deleteMovements(saved.map(m => m.id)); toast('Undone'); } catch { toast('Could not undo. Check History.'); }
            render();
          } }]);
        };
      };
    });
  }

  /** 1.30: saves a move to another project, then a toast with Undo (which takes it out of both). */
  async function transferAction(r, choices) {
    const { product: src, toName, kind, ...data } = r;
    if (choices) ss.set('invLastProj', src.projectId);
    let res;
    try { res = await DB.addTransfer({ productId: src.id, ...data }); }
    catch (err) { toast(err.code === 'NEGATIVE' ? `Can't save: ${err.message}` : 'Could not save'); render(); return; }
    render();
    if (!res.movement) return;
    const fromName = PNAME[src.projectId] || 'this project';
    if (await offerArchiveIfEmpty(src.projectId)) return;   // 1.31
    toast(`Moved ${NU(r.qty, src)} to ${toName} · ${N(res.product.stock)} left in ${fromName}`, [
      { label: 'Undo', run: async () => {
        try {
          await DB.deleteMovement(res.movement.id);
          if (res.created) await DB.deleteProduct(res.created.id);
          toast('Undone');
        } catch (err) { toast(err.code === 'NEGATIVE' ? `Can't undo: ${err.message}` : 'Could not undo'); }
        render();
      } },
    ]);
  }
  const actionsHtml = (canTake) => `<div class="move-actions three">
      <button class="btn out" data-act="out" ${canTake ? '' : 'disabled'}>− Remove</button>
      <button class="btn" data-act="move" ${canTake ? '' : 'disabled'}>⇄ Move</button>
      <button class="btn in" data-act="in">+ Add</button>
    </div>`;
  const histItemHtml = (m, extra = '', p = null) => `
        ${badgeHtml(m)}
        <div class="grow hbody">
          <div class="what">${entryWhat(m, p)}${m.editedAt ? ' <span class="tag">edited</span>' : ''}${extra}</div>
          <div class="when">${esc(fmtWhen(m.at, m.dateOnly))}</div>
          <div class="where">${entryPlaceHtml(m)}</div>
          ${m.person ? `<div class="who">By ${esc(m.person)}</div>` : ''}
          ${m.note ? `<div class="note">${esc(m.note)}</div>` : ''}
        </div>`;

  /** Low-stock warning (1.13), set from the product pages: one number per project's copy of
   *  the product. rows = [{ product, name }]. Empty = no warning. Build 39: a switch at the top
   *  turns the warning off for this product (every copy in the sheet) and keeps the numbers. */
  function lowStockSheet(rows) {
    const wasOn = !rows.every(r => r.product.lowOff);
    sheet(`<h3>Low-stock warning</h3>
      <form>
        <label class="card row switch-row low-switch">
          <div class="grow"><div class="t">Warn when it runs low</div><div class="s">Off hides <b>Low</b> for this product${rows.length > 1 ? ' in every project' : ''}. The ${rows.length > 1 ? 'numbers are' : 'number is'} kept for when you turn it back on.</div></div>
          <input type="checkbox" class="switch" name="on" ${wasOn ? 'checked' : ''}>
        </label>
        <div class="low-nums">
        <p class="desc">Show <b>Low</b> when the stock is at or below this number. Leave empty for no warning.</p>
        ${rows.map((r, i) => `<label class="field"><span>${esc(r.name)} · ${esc(NU(r.product.stock, r.product))} in stock</span>
        <input class="input" name="low${i}" type="number" ${qtyAttrs(r.product, 0)} value="${r.product.lowStockAt ?? ''}" placeholder="Off"></label>`).join('')}
        </div>
        <div class="actions"><button type="button" class="btn" data-a="no">Cancel</button><button class="btn primary">Save</button></div></form>`,
      (el, close) => {
        const f = el.querySelector('form');
        const nums = el.querySelector('.low-nums');
        const dim = () => { const on = f.elements.on.checked; nums.classList.toggle('off', !on); nums.querySelectorAll('input').forEach(x => x.disabled = !on); };
        f.elements.on.onchange = dim; dim();
        el.querySelector('[data-a=no]').onclick = close;
        f.onsubmit = async (e) => {
          e.preventDefault();
          const on = f.elements.on.checked;
          const vals = rows.map((r, i) => { const raw = f.elements[`low${i}`].value.trim(); return raw === '' ? null : unitOf(r.product).dec ? DB.q2(parseFloat(raw)) : parseInt(raw, 10); });
          if (on && vals.some(v => v != null && (isNaN(v) || v < 0))) { toast('Low-stock warning must be 0 or more'); return; }
          close();
          let n = 0;
          for (const [i, r] of rows.entries()) {
            const v = on ? vals[i] : r.product.lowStockAt ?? null;
            if (v !== (r.product.lowStockAt ?? null) || !on !== !!r.product.lowOff) { await DB.setLowStock(r.product.id, v, !on); n++; }
          }
          toast(!n ? 'No changes' : !on ? 'Low-stock warning switched off' : rows.length === 1 ? (vals[0] == null ? 'Low-stock warning off' : `Warns at ${NU(vals[0], rows[0].product)} or less`) : 'Low-stock warnings saved');
          render();
        };
      });
  }
  /** Build 39: the product-page row's value. Off = switched off; the number stays saved. */
  const lowRowText = (ps, unitOfP) => {
    const set = ps.filter(p => p.lowStockAt != null);
    if (ps.every(p => p.lowOff)) return set.length === 1 && ps.length === 1 ? `Off (${NU(set[0].lowStockAt, unitOfP)} saved)` : 'Off';
    return null;
  };
  const lowRowHtml = (text) => `<button type="button" class="low-row" data-a="low">
      <span class="lr-l">Low-stock warning</span><span class="lr-v">${text}</span>${ICON.chev}</button>`;

  async function correctCount(p) {
    const r = await countSheet(p);
    if (!r) return;
    try {
      const { movement } = await DB.setCount({ productId: p.id, ...r });
      toast(movement ? `Count set: ${NU(r.count, p)} at ${placeLabel(r.location, r.owner)}` : 'Count already matches');
    } catch { toast('Could not save'); }
    render();
  }
  async function deleteProductAsk(p, where = '') {
    if (!await confirmSheet('Delete product?', `${productName(p)}${where}, its photos and its History will be deleted from this phone. A safety copy is kept, so you can undo this from Settings › Your data.`)) return false;
    await DB.deleteProducts([p.id]);
    return true;
  }

  /** A product inside one project: its stock there, where it is, and its History. */
  async function viewProduct(id) {
    const p = await DB.getProduct(id);
    if (!p) return notFound();
    const [project, moves, { items }] = await Promise.all([DB.getProject(p.projectId), DB.listMovements(id), inventoryItems()]);
    const item = items.find(i => i.key === invKey(p));
    // build 38: an archived product isn't in the Inventory tab's item, so it isn't one of its rows
    const inItem = !!item?.rows.some(r => r.product.id === p.id);
    const others = item ? item.rows.length - (inItem ? 1 : 0) : 0;
    const arch = !!project?.archivedAt;   // 1.31: look-only
    setChrome({
      title: project?.name || 'Product', back: `#/p/${p.projectId}`,
      menu: () => menuSheet(productName(p), [
        { label: 'Edit product and photos', run: () => go(`#/i/${id}/edit`) },
        ...(item ? [{ label: 'See in all projects', run: () => go(`#/inventory/${encodeURIComponent(item.key)}`, true) }] : []),
        ...(arch ? [] : [
          ...(DB.warnOn() ? [{ label: 'Low-stock warning', run: () => lowStockSheet([{ product: p, name: project?.name || 'This project' }]) }] : []),
          { label: 'Correct stock count', run: () => correctCount(p) },
        ]),
        { label: 'Delete product', danger: true, run: async () => {
          if (!await deleteProductAsk(p)) return;
          goBack(`#/p/${p.projectId}`);
          toast('Product deleted', [{ label: 'Undo', run: undoRestore }]);
        } },
      ]),
    });

    // stock before and after each entry, newest first
    let bal = p.stock;
    const rows = moves.map(m => { const after = bal; bal = DB.q2(bal - m.delta); return { m, before: bal, after }; });
    const places = DB.bucketsOf(moves).filter(b => b.qty !== 0);
    const low = !arch && DB.isLow(p);
    const photos = productPhotos(p);

    const frag = h(`<div>
      ${arch ? archivedBannerHtml(project, true) : ''}
      <div class="prod-title"><h2>${esc(p.partNumber || p.description || 'Untitled')}</h2>${p.partNumber && p.description ? `<p>${esc(p.description)}</p>` : ''}${packTagHtml(p)}</div>
      ${galleryHtml(photos)}
      <div class="card stockbox-wrap ${low ? 'is-low' : ''}">
        <div class="stockbox">
          <div><div class="lbl strong">In stock in this project${low ? ' <span class="tag low">Low</span>' : ''}</div>
            <div class="low-line">${esc(project?.name || '')}</div></div>
          <div class="big ${p.stock ? '' : 'zero'} ${low ? 'low' : ''}">${N(p.stock)}<small class="big-u">${esc(uWord(p, p.stock))}</small></div>
        </div>
        ${places.length ? placeTableHtml(places, p) : `<div class="ptable-empty">None in stock here.</div>`}
        ${arch || !DB.warnOn() ? '' : lowRowHtml(lowRowText([p], p) || (p.lowStockAt != null ? `At ${NU(p.lowStockAt, p)} or less` : 'Off'))}
      </div>
      ${arch ? '' : actionsHtml(p.stock > 0)}
      ${others > 0 ? `<a class="card row all-link" href="#/inventory/${encodeURIComponent(item.key)}">
        <div class="grow"><div class="t">${inItem ? 'In all projects' : 'In other projects'}: ${esc(NU(item.total, p))}</div><div class="s">Also in ${plural(others, 'other project')}</div></div>${ICON.chev}</a>` : ''}
      <h2 class="section">History</h2>
      ${rows.length ? `<ul class="card hist">${rows.map(({ m, before, after }) => `
        <li data-id="${m.id}">${histItemHtml(m, '', p)}
          <div class="bal" aria-label="Stock before and after">${N(before)} → <b>${N(after)}</b></div>
        </li>`).join('')}</ul>`
      : `<div class="card empty" style="padding:24px">No stock changes yet.</div>`}
    </div>`);

    wireGallery(frag, photos);
    frag.querySelectorAll('[data-act]').forEach(b => b.onclick = () => stockAction(b.dataset.act, p));
    frag.querySelectorAll('.hist li').forEach(li => li.onclick = () => {
      const r = rows.find(x => x.m.id === li.dataset.id);
      entrySheet(p, r.m, r.before, r.after, { lookOnly: arch });
    });
    if (arch) { wireArchivedBanner(frag, project); return frag; }
    if (pendingAdd === id) { pendingAdd = null; setTimeout(() => stockAction('in', p), 150); }
    const lowBtn = frag.querySelector('[data-a=low]');
    if (lowBtn) lowBtn.onclick = () => lowStockSheet([{ product: p, name: project?.name || 'This project' }]);
    return frag;
  }

  // ---------- Inventory tab (1.9): every product from every project ----------
  // Products with the same part number in different projects are one item here,
  // with a combined total. Products without a part number stay on their own.
  const invKey = (p) => (p.partNumber || '').trim() ? `pn:${p.partNumber.trim().toLowerCase()}` : `id:${p.id}`;
  // Build 41: part numbers changed in this visit, old key → new key, so Back finds the product.
  const renamed = {};
  let justRenamed = null;          // the one saved a moment ago, until the next screen has shown
  function noteRename(from, to) { if (from === to) return; delete renamed[to]; renamed[from] = to; justRenamed = from; }
  const invState = { q: '', proj: '__all', loc: '__all', own: '__all', low: false, sort: 'pn' };
  const natCmp = (a, b) => (a || '').localeCompare(b || '', undefined, { numeric: true, sensitivity: 'base' });

  /** 1.31: archived projects are left out unless withArchived (editing a move between
   *  projects whose other half is in an archived project). */
  async function inventoryItems({ withArchived = false } = {}) {
    const data = await DB.exportAll();
    if (!withArchived) data.projects = data.projects.filter(p => !p.archivedAt);
    const projById = Object.fromEntries(data.projects.map(p => [p.id, p]));
    const movesBy = {};
    for (const m of data.movements) (movesBy[m.productId] || (movesBy[m.productId] = [])).push(m);
    const items = new Map();
    for (const p of data.products) {
      if (!projById[p.projectId]) continue;
      const k = invKey(p);
      const it = items.get(k) || { key: k, partNumber: p.partNumber || '', description: '', photo: null, rows: [] };
      if (!it.description && p.description) it.description = p.description;
      if (!it.photo && p.photo) it.photo = p.photo;
      it.rows.push({ product: p, project: projById[p.projectId], moves: movesBy[p.id] || [], buckets: DB.bucketsOf(movesBy[p.id] || []) });
      items.set(k, it);
    }
    for (const it of items.values()) {
      it.rows.sort((a, b) => natCmp(a.project.name, b.project.name));
      it.total = DB.q2(it.rows.reduce((a, r) => a + r.product.stock, 0));
      it.unit = it.rows[0].product.unit || 'each';     // 1.33: the same in every project
      it.perUnit = it.rows.find(r => r.product.perUnit)?.product.perUnit || null;
      it.low = it.rows.some(r => DB.isLow(r.product));
      it.locations = new Set(it.rows.flatMap(r => r.buckets.filter(b => b.qty).map(b => b.location)));
      // every photo of every project's copy, the item's main photo first; copies made from
      // the Inventory tab hold the same pictures, so same size and type counts as the same photo
      const seen = new Set();
      it.photos = [it.photo, ...it.rows.flatMap(r => productPhotos(r.product))].filter(b => {
        if (!b) return false;
        const k = `${b.size}:${b.type}`;
        if (seen.has(k)) return false;
        seen.add(k); return true;
      });
    }
    return { items: [...items.values()], projects: data.projects.slice().sort((a, b) => natCmp(a.name, b.name)) };
  }

  async function viewInventory() {
    setChrome({ title: 'Inventory', menu: () => menuSheet('Inventory', [
      { label: 'Remove several products', run: () => go('#/inventory/remove') },
      { label: 'Count a storage location', run: pickCountLocation },
    ]) });
    const { items, projects } = await inventoryItems();
    const st = invState;
    const locs = new Set(), owns = new Set();
    for (const it of items) for (const r of it.rows) for (const b of r.buckets) { locs.add(b.location); owns.add(b.owner); }
    for (const p of projects) { (p.locations || []).forEach(n => locs.add(n)); (p.owners || []).forEach(n => owns.add(n)); }
    if (st.proj !== ALL && !projects.some(p => p.id === st.proj)) st.proj = ALL;
    if (st.loc !== ALL && !locs.has(st.loc)) st.loc = ALL;
    if (st.own !== ALL && !owns.has(st.own)) st.own = ALL;
    const opts = (set, cur) => [...set].sort((a, b) => (a === '') - (b === '') || natCmp(a, b))
      .map(n => `<option value="${esc(n)}" ${cur === n ? 'selected' : ''}>${esc(n || NOT_SET)}</option>`).join('');
    const sel = (name, label, inner, cur) => `<label class="field"><span>${label}</span>
      <select class="input" name="${name}"><option value="${ALL}" ${cur === ALL ? 'selected' : ''}>All</option>${inner}</select></label>`;
    const nFilters = () => [st.proj, st.loc, st.own].filter(v => v !== ALL).length;
    const lowCount = items.filter(i => i.low).length;
    if (!lowCount) st.low = false;

    const frag = h(`<div>
      ${items.length ? `
        <div class="search-wrap two"><input class="search" type="search" placeholder="Search part #, description or project" value="${esc(st.q)}" autocomplete="off" enterkeyhint="search">
          ${filtBtnHtml(nFilters(), st.filtOpen)}
          <button type="button" class="scan-btn" id="scanFind" aria-label="Scan to find a product">${ICON.barcode}</button></div>
        <form class="card rfilters inv-filters" autocomplete="off" ${st.filtOpen ? '' : 'hidden'}>
          <div class="filt-head"><b>Filters and sort</b><button type="button" class="link-btn" data-a="done">Done</button></div>
          <div class="more-filters">
            ${sel('proj', 'Project', projects.map(p => `<option value="${esc(p.id)}" ${st.proj === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join(''), st.proj)}
            ${sel('loc', 'Storage Location', opts(locs, st.loc), st.loc)}
            ${sel('own', 'Product Owner', opts(owns, st.own), st.own)}
            <label class="field"><span>Sort by</span><select class="input" name="sort">
              ${SORTS.map(([v, l]) => `<option value="${v}" ${st.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
            </select></label>
            <button type="button" class="link-btn" data-a="clear" ${nFilters() ? '' : 'hidden'}>Clear filters</button>
          </div>
        </form>
        <div class="summary-row">
          <div class="summary" id="invSum"></div>
          ${lowCount ? `<button class="filter ${st.low ? 'on' : ''}" id="lowOnly" aria-pressed="${st.low}">Low (${lowCount})</button>` : ''}
          ${viewSwitchHtml()}
        </div>
        ${items.some(i => i.rows.some(r => r.product.stock > 0)) ? removeManyBtn('#/inventory/remove') : ''}
        <div class="list" id="ilist"></div>`
      : `<div class="empty">${ICON.box}<b>No products yet</b>Tap <i>Add inventory</i> to add your first product. Products from every project show up here, all in one list.</div>`}
      <button class="fab" id="newInv" aria-label="Add inventory">${ICON.plus}<span class="fab-txt">Add inventory</span></button>
    </div>`);
    frag.getElementById('newInv').onclick = () => go('#/inventory/new');

    const list = frag.getElementById('ilist'), sumEl = frag.getElementById('invSum'), lo = frag.getElementById('lowOnly');
    const draw = () => {
      if (!list) return;
      const q = st.q.trim().toLowerCase();
      const shown = [];
      for (const it of items) {
        let rows = it.rows.filter(r => st.proj === ALL || r.project.id === st.proj);
        const placeOk = (b) => (st.loc === ALL || b.location === st.loc) && (st.own === ALL || b.owner === st.own);
        const placed = st.loc === ALL && st.own === ALL;
        if (!placed) rows = rows.filter(r => r.buckets.some(b => b.qty && placeOk(b)));   // build 41: only where some is left
        if (!rows.length) continue;
        if (q && !`${it.partNumber} ${it.description} ${it.rows.map(r => `${r.product.description} ${r.project.name}`).join(' ')}`.toLowerCase().includes(q)) continue;
        // build 41: low, and how many places, in the projects being shown (not in every project)
        const low = rows.some(r => DB.isLow(r.product));
        if (st.low && !low) continue;
        const qty = DB.q2(placed ? rows.reduce((a, r) => a + r.product.stock, 0)
          : rows.reduce((a, r) => a + r.buckets.filter(placeOk).reduce((s, b) => s + b.qty, 0), 0));
        const nLoc = new Set(rows.flatMap(r => r.buckets.filter(b => b.qty && placeOk(b)).map(b => b.location))).size;
        shown.push({ it, rows, qty, low, nLoc });
      }
      const cmp = { pn: (a, b) => natCmp(a.it.partNumber || a.it.description, b.it.partNumber || b.it.description),
        desc: (a, b) => natCmp(a.it.description || a.it.partNumber, b.it.description || b.it.partNumber),
        low: (a, b) => a.qty - b.qty || natCmp(a.it.partNumber, b.it.partNumber) }[st.sort];
      shown.sort(cmp);
      sumEl.replaceChildren(h(summaryHtml(shown.length, st.loc !== ALL || st.own !== ALL)));
      if (lo) {
        const n = items.filter(i => i.rows.some(r => (st.proj === ALL || r.project.id === st.proj) && DB.isLow(r.product))).length;
        lo.textContent = `Low (${n})`; lo.hidden = !n && !st.low;
      }
      const view = listView();
      list.className = `list view-${view}`;
      list.replaceChildren(h(shown.length ? shown.map(({ it, rows, qty, low, nLoc }) => {
        const projNames = rows.map(r => r.project.name);
        const where = projNames.length === 1 ? esc(projNames[0]) : `${projNames.length} projects`;
        return productItemHtml({ href: `#/inventory/${encodeURIComponent(it.key)}`, peek: it.key, photo: it.photo, pn: it.partNumber, low,
          desc: it.description, sub: `${where}${nLoc ? ` · ${plural(nLoc, 'storage location')}` : ''}`, qty,
          unit: esc(uWord(it, qty)) }, view);
      }).join('') : `<div class="empty">No products match${q ? ` “${esc(st.q)}”` : ''}${st.low ? ' in low stock' : ''}${nFilters() ? ' with these filters' : ''}.</div>`));
    };

    const s = frag.querySelector('.search');
    wireViewSwitch(frag, list, draw);
    wirePeek(list, (k) => { const it = items.find(x => x.key === k); return it ? (it.photos || [it.photo]) : []; });
    if (s) s.oninput = () => { st.q = s.value; draw(); };
    // Scan to find (1.15): opens the product with that part number, or offers to add it.
    const sf = frag.getElementById('scanFind');
    if (sf) sf.onclick = () => scanCode((v, mode) => {
      const bcNew = mode === 'code' && isStoreBarcode(v);
      const byCode = bcNew && items.find(i => i.rows.some(r => sameBarcode(r.product.barcode, v)));
      if (byCode) return go(`#/inventory/${encodeURIComponent(byCode.key)}`);
      const k = `pn:${v.trim().toLowerCase()}`;
      if (items.some(i => i.key === k)) return go(`#/inventory/${encodeURIComponent(k)}`);
      if (!bcNew) { st.q = s.value = v; draw(); }
      menuSheet(bcNew ? `Barcode ${v} isn't in your inventory` : `${v} isn't in your inventory`, [
        { label: bcNew ? 'Add inventory with this barcode' : `Add inventory with ${v}`, run: () => { scanPrefill = bcNew ? { barcode: v } : { pn: v }; go('#/inventory/new'); } },
      ], bcNew ? 'Already have this product? Open it, tap + Add, then Scan its barcode. It will be linked from then on.' : '');
    }, { title: 'Scan to find' });
    if (lo) lo.onclick = () => { st.low = !st.low; lo.classList.toggle('on', st.low); lo.setAttribute('aria-pressed', st.low); draw(); };
    wireFilters(frag, st, ['proj', 'loc', 'own'], nFilters, draw);
    draw();
    return frag;
  }

  /** One product across every project (1.11): photos, total, then each project with its
   *  storage locations, product owners and quantities, and the latest activity. */
  async function viewInventoryItem(key) {
    const [{ items }, allProjects] = await Promise.all([inventoryItems(), DB.listProjects()]);
    const projects = allProjects.filter(p => !p.archivedAt);
    let it = items.find(i => i.key === key);
    // Build 41: the part number was just changed, so this page moves to the new one.
    const to = renamed[key] && (!it || justRenamed === key) ? items.find(i => i.key === renamed[key]) : null;
    if (to) {
      it = to; key = to.key;
      history.replaceState(history.state, '', `#/inventory/${encodeURIComponent(key)}`); shown = location.hash;
    }
    if (!it) return notFound();
    // ⋮ menu (1.14): the same options as inside a project. With more than one project,
    // each option first asks which project (Edit can also change all of them at once).
    const which = (title, rows, run, extra = []) => {
      if (rows.length === 1 && !extra.length) return run(rows[0]);
      menuSheet(title, [...extra, ...rows.map(r => ({ label: `${r.project.name} · ${NU(r.product.stock, r.product)} in stock`, run: () => run(r) }))], 'Which project?');
    };
    const name = it.partNumber || it.description || 'Product';
    setChrome({
      title: 'Inventory', back: '#/inventory',
      menu: () => menuSheet(name, [
        { label: 'Edit product and photos', run: () => which('Edit product and photos', it.rows, r => go(`#/i/${r.product.id}/edit`),
          it.rows.length > 1 ? [{ label: `All ${it.rows.length} projects`, run: () => go(`#/inventory/${encodeURIComponent(key)}/edit`) }] : []) },
        ...(it.total > 0 ? [{ label: 'Move stock', run: () => $view.querySelector('[data-act=move]')?.click() }] : []),
        ...(DB.warnOn() ? [{ label: 'Low-stock warning', run: () => lowStockSheet(it.rows.map(r => ({ product: r.product, name: r.project.name }))) }] : []),
        { label: 'Correct stock count', run: () => which('Correct stock count', it.rows, r => correctCount(r.product)) },
        { label: 'Delete product', danger: true, run: () => which('Delete product', it.rows, async r => {
          if (!await deleteProductAsk(r.product, it.rows.length > 1 ? ` in ${r.project.name}` : '')) return;
          if (it.rows.length === 1) goBack('#/inventory'); else render();
          toast(`Deleted from ${r.project.name}`, [{ label: 'Undo', run: undoRestore }]);
        }) },
      ]),
    });
    const nLoc = new Set(it.rows.flatMap(r => r.buckets.filter(b => b.qty).map(b => b.location))).size;
    const descs = [...new Set(it.rows.map(r => r.product.description).filter(Boolean))];
    const low = it.rows.some(r => DB.isLow(r.product));
    const recent = DB.sortMoves(it.rows.flatMap(r => r.moves.map(m => ({ m, r }))), { newest: true, get: x => x.m });
    const frag = h(`<div>
      <div class="prod-title"><h2>${esc(it.partNumber || descs[0] || 'Untitled')}</h2>${(it.partNumber ? descs : descs.slice(1)).map(d => `<p>${esc(d)}</p>`).join('')}${packTagHtml(it)}</div>
      ${galleryHtml(it.photos)}
      <div class="card stockbox-wrap ${low ? 'is-low' : ''}">
        <div class="stockbox">
          <div><div class="lbl strong">Total in stock${low ? ' <span class="tag low">Low</span>' : ''}</div>
            <div class="low-line">in ${plural(it.rows.length, 'project')} · ${plural(nLoc, 'storage location')}</div></div>
          <div class="big ${it.total ? '' : 'zero'}">${N(it.total)}<small class="big-u">${esc(uWord(it, it.total))}</small></div>
        </div>
        ${!DB.warnOn() ? '' : lowRowHtml((() => {
          const off = lowRowText(it.rows.map(r => r.product), it);
          if (off) return off;
          const set = it.rows.filter(r => r.product.lowStockAt != null);
          if (!set.length) return 'Off';
          if (it.rows.length === 1) return `At ${NU(set[0].product.lowStockAt, it)} or less`;
          return `Set in ${set.length} of ${plural(it.rows.length, 'project')}`;
        })())}
      </div>
      ${actionsHtml(it.total > 0)}
      <h2 class="section">Where it is</h2>
      <div class="list">${it.rows.map(({ product: p, project, buckets }) => {
        const lowP = DB.isLow(p), places = buckets.filter(b => b.qty);
        return `<a class="card pcard" href="#/i/${p.id}">
          <div class="row">
            <div class="proj-icon">${esc((project.name.trim()[0] || '?').toUpperCase())}</div>
            <div class="grow"><div class="t wrap2">${esc(project.name)}</div>
              ${DB.warns(p) ? `<div class="s">Warns at ${esc(NU(p.lowStockAt, p))} or less</div>` : ''}</div>
            <div class="count ${p.stock ? '' : 'zero'} ${lowP ? 'low' : ''}"><span class="n">${N(p.stock)}</span><span class="l">${esc(uWord(p, p.stock))}</span>${lowP ? '<span class="tag low">Low</span>' : ''}</div>
            ${ICON.chev}
          </div>
          ${places.length ? placeTableHtml(places, p) : `<div class="ptable-empty">None in stock in this project.</div>`}
        </a>`;
      }).join('')}</div>
      <h2 class="section">Recent activity</h2>
      ${recent.length ? `<ul class="card hist feed">${recent.slice(0, 5).map(({ m, r }) => `
        <li data-p="${r.product.id}">${histItemHtml(m, ` · <span class="feed-proj">${esc(r.project.name)}</span>`, r.product)}</li>`).join('')}</ul>
        <button class="btn wide" data-a="reports">🔎 See all activity</button>`
      : `<div class="card empty" style="padding:24px">No stock changes yet.</div>`}
    </div>`);

    wireGallery(frag, it.photos);
    const lowBtn = frag.querySelector('[data-a=low]');
    if (lowBtn) lowBtn.onclick = () => lowStockSheet(it.rows.map(r => ({ product: r.product, name: r.project.name })));
    // Add can go to any project (a project without this product gets it); Remove and Move only
    // where there is stock.
    const byProj = new Map(it.rows.map(r => [r.project.id, r]));
    const lastProj = ss.get('invLastProj');
    frag.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
      const dir = b.dataset.act;
      const ref = it.rows[0].product;
      const choices = (dir === 'in' ? projects.slice().sort((x, y) => natCmp(x.name, y.name)) : it.rows.filter(r => r.product.stock > 0).map(r => r.project))
        .map(project => ({ project, product: byProj.get(project.id)?.product || {
          id: null, projectId: project.id, partNumber: ref.partNumber, description: ref.description, barcode: ref.barcode || null,
          photo: ref.photo || null, morePhotos: ref.morePhotos || [], stock: 0, lowStockAt: null, unit: ref.unit || 'each', perUnit: ref.perUnit ?? null } }));
      if (!choices.length) return;
      const start = choices.find(c => c.project.id === lastProj && (dir === 'in' || c.product.stock > 0))
        || choices.find(c => c.product.id && (dir === 'in' || c.product.stock > 0)) || choices[0];
      stockAction(dir, start.product, choices);
    });
    frag.querySelectorAll('.feed li').forEach(li => li.onclick = () => go(`#/i/${li.dataset.p}`));
    const rep = frag.querySelector('[data-a=reports]');
    if (rep) rep.onclick = () => openActivity({ prod: it.key, period: 'all' });
    return frag;
  }

  // ---------- Lists tab (1.10) ----------
  // Storage Locations, Product Owners and Team Members, one app-wide list of each, on
  // three swipeable sub-tabs. A storage location or product owner opens its own page:
  // what's stored there (or owned) in every project, and for locations, named photos.
  const LIST_TABS = [['locations', 'Storage<br>Locations'], ['owners', 'Product<br>Owners'], ['team', 'Team<br>Members']];
  const LIST_KEYS = LIST_TABS.map(t => t[0]);
  const LIST_WORD = { locations: 'storage location', owners: 'product owner' };
  const listHash = (kind, name) => `#/lists/${kind}${name != null ? `/${encodeURIComponent(name)}` : ''}`;
  const lastList = { get: () => LIST_KEYS.includes(ss.get('listTab')) ? ss.get('listTab') : 'locations', set: (v) => ss.set('listTab', v) };
  const PIN = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';
  // 1.28: first letters of the first two words ("Our stock" OS, "Owner furnished" OF), so
  // names that start with the same letter don't get the same icon.
  const initial = (n) => esc((n.match(/[\p{L}\p{N}]+/gu) || ['?']).slice(0, 2).map(w => w[0]).join('').toUpperCase());

  function listTabsHtml(cur) {
    return `<nav class="seg" aria-label="Lists">${LIST_TABS.map(([k, t]) =>
      `<a href="${listHash(k)}" data-sub="${k}" class="${k === cur ? 'on' : ''}" ${k === cur ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
  }

  /** 1.31: stock right now in projects that aren't archived. */
  const activeStock = async () => {
    const { rows, projects } = await DB.stockRows();
    return { rows: rows.filter(r => !r.project.archivedAt), projects: projects.filter(p => !p.archivedAt) };
  };
  /** Every storage location or product owner name: on the list, or only in History. */
  async function allNames(kind) {
    const { movements } = await DB.exportAll();
    const keys = kind === 'locations' ? ['location', 'toLocation'] : ['owner', 'toOwner'];
    return [...new Set([...NAMES[kind], ...movements.flatMap(m => keys.map(k => m[k]))])].filter(Boolean);
  }
  /** How each name is used: projects that use it and units stored there right now. */
  async function nameUsage(kind) {
    const { rows, projects } = await activeStock();
    const key = kind === 'locations' ? 'location' : 'owner';
    const use = {};
    const u = (n) => use[n] || (use[n] = { projects: new Set(), products: new Set() });
    for (const p of projects) for (const n of p[kind] || []) u(n).projects.add(p.id);
    for (const r of rows) if (r[key] && r.qty) { u(r[key]).products.add(r.product.id); u(r[key]).projects.add(r.project.id); }
    return use;
  }
  const usageLine = (kind, x) => {
    if (!x || (!x.projects.size && !x.products.size)) return 'Not used in a project yet';
    const bits = [`Used in ${plural(x.projects.size, 'project')}`];
    if (x.products.size) bits.push(kind === 'locations' ? `${plural(x.products.size, 'product')} here` : `owns ${plural(x.products.size, 'product')}`);
    return bits.join(' · ');
  };

  async function viewLists(sub) {
    if (!LIST_KEYS.includes(sub)) sub = lastList.get();
    lastList.set(sub);
    setChrome({ title: 'Lists' });
    let body;
    if (sub === 'team') body = await teamHtml();
    else body = await namesHtml(sub);
    const frag = h(`<div class="lists">${listTabsHtml(sub)}<div class="sub-body"></div></div>`);
    frag.querySelector('.sub-body').append(body);
    frag.querySelectorAll('.seg a').forEach(a => a.onclick = (e) => {
      e.preventDefault();
      const to = a.dataset.sub;
      if (to === sub) return;
      slideDir = Math.sign(LIST_KEYS.indexOf(to) - LIST_KEYS.indexOf(sub));
      go(listHash(to), true);
    });
    return frag;
  }

  async function namesHtml(kind) {
    const word = LIST_WORD[kind];
    const [use, photos] = await Promise.all([nameUsage(kind), kind === 'locations' ? DB.listLocPhotos() : {}]);
    const names = NAMES[kind];
    const frag = h(`<div>
      <p class="desc">${kind === 'locations'
        ? 'Where stock is kept, for example Bin A, Truck or Site trailer. Every project uses this one list. Tap one to add photos and see what is stored there.'
        : 'Who owns the material, for example your company, the client or the general contractor. Every project uses this one list. Tap one to see what they own.'}</p>
      ${names.length ? `<div class="list">${names.map(n => {
        const ph = photos[n] || [];
        const icon = kind === 'locations'
          ? (ph.length ? `<img class="thumb sm" alt="" src="${blobUrl(ph[0].photo)}">` : `<div class="thumb sm">${PIN}</div>`)
          : `<div class="proj-icon">${initial(n)}</div>`;
        return `<a class="card row" href="${listHash(kind, n)}">${icon}
          <div class="grow"><div class="t wrap2">${esc(n)}</div><div class="s">${esc(usageLine(kind, use[n]))}${ph.length ? ` · ${plural(ph.length, 'photo')}` : ''}</div></div>${ICON.chev}</a>`;
      }).join('')}</div>`
      : `<div class="card banner">No ${word}s yet. Add one here, or choose <b>+ New ${word}…</b> when you add stock.</div>`}
      <button class="btn wide" data-a="add">+ Add ${word}</button>
    </div>`);
    frag.querySelector('[data-a=add]').onclick = async () => {
      const v = await textSheet(`New ${word}`, { placeholder: kind === 'locations' ? 'e.g. Bin A, Truck, Site trailer' : 'e.g. Our company, Client, GC', label: 'Add' });
      if (!v) return;
      const had = names.find(n => sameName(n, v));
      if (had) { toast(`${had} is already on the list`); return; }
      await DB.addName(kind, tidyName(v)); toast(`Added ${tidyName(v)}`); render();
    };
    return frag;
  }

  /** Entries per team member (1.28): { [name]: { entries, added, removed, moved, last, moves: [{ m, product, project }] } }.
   *  Build 41: added, removed and moved are { [unit]: how many }, because feet and boxes don't add up. */
  async function personUsage() {
    const data = await DB.exportAll();
    const prod = Object.fromEntries(data.products.map(p => [p.id, p])), proj = Object.fromEntries(data.projects.map(p => [p.id, p]));
    const use = {};
    for (const m of data.movements) {
      if (!m.person || !prod[m.productId] || !proj[m.projectId]) continue;
      if (m.kind === 'xin' && prod[m.peerProductId]) continue;   // the other half of a move already listed (its 'xout')
      const u = use[m.person] || (use[m.person] = { entries: 0, added: {}, removed: {}, moved: {}, last: '', moves: [] });
      u.entries++;
      const unit = prod[m.productId].unit || 'each';
      const sum = isMv(m) ? u.moved : m.kind === 'in' ? u.added : m.kind === 'out' ? u.removed : null;
      if (sum) sum[unit] = DB.q2((sum[unit] || 0) + mvQty(m));
      if (m.at > u.last) u.last = m.at;
      u.moves.push({ m, product: prod[m.productId], project: proj[m.projectId] });
    }
    for (const u of Object.values(use)) u.moves = DB.sortMoves(u.moves, { newest: true, get: x => x.m });
    return use;
  }
  const personLine = (u) => !u ? 'No entries yet' : `${plural(u.entries, 'entry').replace(/entrys$/, 'entries')} · last ${fmtWhen(u.last, true)}`;

  /** A team member's page (1.28): what they added, removed and moved, with a shortcut to Find activity. */
  async function viewPerson(name) {
    const [people, use] = await Promise.all([DB.listPeople(), personUsage()]);
    const u = use[name] || { entries: 0, added: {}, removed: {}, moved: {}, moves: [] };
    const lines = (sums, sign) => Object.entries(sums).filter(([, n]) => n).map(([k, n]) => `${sign}${esc(N(n))} ${esc(uWord(k, n))}`);
    const mixed = Math.max(...[u.added, u.removed, u.moved].map(x => Object.keys(x).length)) > 1;
    const cell = (sums, sign, cls, label) => { const l = lines(sums, sign); return `<div>${l.length ? l.map(x => `<b class="${cls}">${x}</b>`).join('') : '<b>0</b>'}<span>${label}</span></div>`; };
    const onList = people.includes(name);
    setChrome({
      title: name, back: listHash('team'),
      menu: () => menuSheet(name, [
        { label: 'Rename team member', run: async () => {
          const v = await renameTo(name, await textSheet('Rename team member', { value: name }), [...new Set([...people, ...Object.keys(use)])]);
          if (!v) return;
          await DB.renamePerson(name, v);
          if (lastPerson.get() === name) lastPerson.set(v);
          toast('Renamed on every entry'); go(listHash('team', v), true);
        } },
        ...(onList ? [{ label: 'Remove team member', danger: true, run: async () => {
          if (!await confirmSheet(`Remove “${name}”?`, `They won't be offered for new entries. History already recorded with their name stays as it is.`, 'Remove')) return;
          await DB.removePerson(name); toast(`Removed ${name}`); goBack(listHash('team'));
        } }] : []),
      ]),
    });
    const frag = h(`<div>
      ${onList ? '' : `<div class="card banner">“${esc(name)}” is not on the Team Members list any more. Entries recorded with their name are shown below.</div>`}
      <div class="card stat-row units ${mixed ? 'mixed' : ''}">${cell(u.added, '+', 'in-txt', 'added')}${cell(u.removed, '−', 'out-txt', 'removed')}${cell(u.moved, '', '', 'moved')}</div>
      <button class="btn wide" data-a="activity">🔎 Search what they added, removed and moved</button>
      <h2 class="section">Recent activity</h2>
      ${u.moves.length ? `<ul class="card hist feed">${u.moves.slice(0, 10).map(({ m, product, project }) => `
        <li data-p="${product.id}">${histItemHtml({ ...m, person: '' }, ` · ${esc(productName(product))} <span class="feed-proj">· ${esc(project.name)}</span>`, product)}</li>`).join('')}</ul>
        ${u.moves.length > 10 ? `<p class="hint">Showing the latest 10 of ${N(u.moves.length)}. Tap Search above to see them all.</p>` : ''}`
      : `<div class="card empty" style="padding:24px">No stock changes by ${esc(name)} yet.</div>`}
    </div>`);
    frag.querySelector('[data-a=activity]').onclick = () => openActivity({ who: name, more: true, period: 'all' });
    frag.querySelectorAll('.feed li').forEach(li => li.onclick = () => go(`#/i/${li.dataset.p}`));
    return frag;
  }

  async function teamHtml() {
    const [people, use] = await Promise.all([DB.listPeople(), personUsage()]);
    const frag = h(`<div>
      <p class="desc">Names to pick under <b>Team Member</b> when you add, remove, move or count stock. Every project uses this one list. Tap a name to see what they added, removed and moved.</p>
      ${people.length ? `<div class="list">${people.map(n => `
        <a class="card row" href="${listHash('team', n)}"><div class="proj-icon">${initial(n)}</div>
          <div class="grow"><div class="t wrap2">${esc(n)}</div><div class="s">${esc(personLine(use[n]))}</div></div>${ICON.chev}</a>`).join('')}</div>`
      : `<div class="card banner">No names yet. Add one here, or choose <b>+ New team member…</b> on the Add or Remove form.</div>`}
      <button class="btn wide" data-a="add">+ Add team member</button>
    </div>`);
    frag.querySelector('[data-a=add]').onclick = async () => {
      const v = await textSheet('New team member', { placeholder: 'Name, e.g. Sam R.', label: 'Add' });
      if (!v) return;
      const had = people.find(n => sameName(n, v));
      if (had) { toast(`${had} is already on the list`); return; }
      await DB.addPerson(tidyName(v)); toast(`Added ${tidyName(v)}`); render();
    };
    return frag;
  }

  /** A storage location's or product owner's page. */
  async function viewListItem(kind, name) {
    const word = LIST_WORD[kind];
    const isLoc = kind === 'locations';
    const [{ rows, projects }, allPhotos, locCounts, drafts] = await Promise.all([activeStock(), isLoc ? DB.listLocPhotos() : {}, isLoc ? DB.getLocCounts() : {}, isLoc ? DB.getCountDrafts() : {}]);
    const photos = allPhotos[name] || [];
    const key = isLoc ? 'location' : 'owner', other = isLoc ? 'owner' : 'location';
    const here = rows.filter(r => r[key] === name);
    const nHere = new Set(here.map(r => r.product.id)).size;
    const usedIn = projects.filter(p => (p[kind] || []).includes(name) || here.some(r => r.project.id === p.id));
    const onList = NAMES[kind].includes(name);
    setChrome({
      title: name, back: listHash(kind),
      menu: () => menuSheet(name, [
        { label: `Rename ${word}`, run: async () => {
          const v = await renameTo(name, await textSheet(`Rename ${word}`, { value: name }), await allNames(kind));
          if (!v) return;
          await DB.renameName(kind, name, v);
          for (const p of projects) {
            const lp = lastPlace.get(p.id);
            if (lp[key] === name) lastPlace.set(p.id, { ...lp, [key]: v });
          }
          toast('Renamed in every project and in History');
          go(listHash(kind, v), true);
        } },
        { label: `Remove ${word}`, danger: true, run: async () => {
          if (!await confirmSheet(`Remove “${name}”?`, `It won't be offered for new entries in any project.${photos.length ? ` Its ${plural(photos.length, 'photo')} will be deleted.` : ''} Stock and History already recorded with it stay as they are.`, 'Remove')) return;
          await DB.removeName(kind, name);
          toast(`Removed ${name}`);
          goBack(listHash(kind));
        } },
      ]),
    });
    // stock here, grouped by project
    const byProj = new Map();
    for (const r of here) { if (!byProj.has(r.project.id)) byProj.set(r.project.id, { project: r.project, rows: [] }); byProj.get(r.project.id).rows.push(r); }
    const groups = [...byProj.values()].sort((a, b) => nameSort(a.project.name, b.project.name));
    for (const g of groups) g.rows.sort((a, b) => nameSort(productName(a.product), productName(b.product)) || nameSort(a[other], b[other]));
    const frag = h(`<div>
      ${onList ? '' : `<div class="card banner">“${esc(name)}” is not on the ${word} list any more. Stock recorded with it is shown below.</div>`}
      <div class="card stat-row"><div><b>${N(nHere)}</b><span>${nHere === 1 ? 'product' : 'products'} ${isLoc ? 'stored here' : 'owned'}</span></div>
        <div><b>${usedIn.length}</b><span>${usedIn.length === 1 ? 'project' : 'projects'}</span></div></div>
      ${isLoc ? `<h2 class="section">Photos</h2>
        ${photos.length ? `<div class="photo-grid">${photos.map((p, i) => `
          <button class="photo-tile" data-i="${i}"><img alt="" src="${blobUrl(p.photo)}"><span>${esc(p.label || 'Photo')}</span></button>`).join('')}</div>`
        : `<p class="desc">No photos yet. Add photos of the door, the shelves, the area, or anything that helps someone find it.</p>`}
        <button class="btn wide" data-a="photo">+ Add photo</button>
        <input type="file" accept="image/*" capture="environment" id="camInput" hidden>
        <input type="file" accept="image/*" id="libInput" hidden>` : ''}
      ${isLoc ? `<button class="btn primary wide" data-a="count" style="margin-top:12px">✓ ${drafts[name] ? 'Continue counting' : 'Count everything here'}</button>
        <p class="desc last-count">${drafts[name] ? `Count in progress: ${plural(Object.keys(drafts[name].rows || {}).length, 'product')} checked. ` : ''}${lastCountHtml(locCounts[name])}</p>` : ''}
      <button class="btn wide" data-a="activity" style="margin-top:12px">🔎 See what came in and went out</button>
      <h2 class="section">${isLoc ? 'Stored here' : 'Owned stock'}</h2>
      ${groups.length ? groups.map(g => `
        <div class="sub-head">${esc(g.project.name)}</div>
        <div class="list">${g.rows.map(r => `
          <a class="card row" href="#/i/${r.product.id}">
            ${r.product.photo ? `<img class="thumb" alt="" src="${blobUrl(r.product.photo)}">` : `<div class="thumb">${ICON.box}</div>`}
            <div class="grow"><div class="t wrap2">${esc(r.product.partNumber || '—')}</div><div class="s">${esc(r.product.description)}</div>
              <div class="s">${isLoc ? 'Product Owner' : 'Storage Location'}: ${nameHtml(r[other])}</div></div>
            <div class="count"><span class="n">${N(r.qty)}</span><span class="l">${esc(uWord(r.product, r.qty))}</span></div>
          </a>`).join('')}</div>`).join('')
      : `<div class="card banner">Nothing in stock ${isLoc ? 'here' : `for ${esc(name)}`} right now.</div>`}
      ${usedIn.length ? `<p class="desc used-in">Used in: ${usedIn.map(p => `<a href="#/p/${p.id}">${esc(p.name)}</a>`).join(', ')}</p>` : ''}
    </div>`);
    frag.querySelector('[data-a=activity]').onclick = () => openActivity(isLoc ? { loc: name } : { own: name });
    if (isLoc) {
      frag.querySelector('[data-a=count]').onclick = () => go(countHash(name));
      const cam = frag.getElementById('camInput'), lib = frag.getElementById('libInput');
      const onFile = async (input) => {
        const f = input.files?.[0];
        input.value = '';
        if (!f) return;
        let blob;
        try { blob = await shrinkPhoto(f); } catch { toast('Could not read that photo'); return; }
        onBlob(blob);
      };
      cam.onchange = () => onFile(cam);
      lib.onchange = () => onFile(lib);
      const onBlob = async (blob) => {
        const label = await textSheet('Name this photo', { placeholder: 'e.g. Door, Shelves, Area', label: 'Save photo' });
        if (label == null) return;      // cancelled: photo not saved
        await DB.addLocPhoto(name, label || `Photo ${photos.length + 1}`, blob);
        toast('Photo saved'); render();
      };
      frag.querySelector('[data-a=photo]').onclick = () => menuSheet('Add photo', [
        { label: 'Take photo', run: () => takePhoto(cam, onBlob) },
        { label: 'Choose from library', run: () => lib.click() },
      ]);
      frag.querySelectorAll('.photo-tile').forEach(t => t.onclick = () => photoViewer(photos, +t.dataset.i, {
        rename: async (p) => {
          const v = await textSheet('Rename photo', { value: p.label });
          if (v != null && v !== p.label) { await DB.renameLocPhoto(name, p.id, v || p.label); render(); }
        },
        remove: async (p) => {
          if (await confirmSheet(`Delete photo “${p.label}”?`, 'The photo will be deleted from this phone.', 'Delete')) { await DB.removeLocPhoto(name, p.id); render(); }
        },
      }));
    }
    return frag;
  }

  // ---------- count a storage location (1.34) ----------
  // Go to one storage location and check every product stored there, in every active
  // project. Each product can be marked "Matches" or given the real count; the count is
  // kept (meta 'countDrafts') while you work, so leaving the screen loses nothing.
  // Review and save records each difference as a normal Count correction.
  const countHash = (loc, review) => `#/count/${encodeURIComponent(loc)}${review ? '/review' : ''}`;
  const ckey = (pid, owner) => JSON.stringify([pid, owner || '']);
  /** "today", "yesterday" or "Dec 3, 2026". */
  const dayWord = (iso) => {
    const d = toDateInput(new Date(iso)), t = toDateInput();
    const y = toDateInput(new Date(Date.now() - 864e5));
    return d === t ? 'today' : d === y ? 'yesterday' : fmtDay(d);
  };
  /** "Last counted: today by Sam · 2 corrected" (HTML). */
  const lastCountHtml = (c) => !c ? 'Last counted: never'
    : `Last counted: <b>${esc(dayWord(c.at))}${c.person ? ` by ${esc(c.person)}` : ''}</b> · ${c.corrected ? `${N(c.corrected)} corrected` : 'all matched'}`;

  /** Everything the count screens need: the products at `loc` (plus ones found there), the
   *  saved progress and the active projects with their products. */
  async function countData(loc) {
    const [data, drafts] = await Promise.all([DB.exportAll(), DB.getCountDrafts()]);
    const projects = data.projects.filter(p => !p.archivedAt).sort((a, b) => natCmp(a.name, b.name));
    const projById = Object.fromEntries(projects.map(p => [p.id, p]));
    const movesBy = {};
    for (const m of data.movements) (movesBy[m.productId] || (movesBy[m.productId] = [])).push(m);
    const products = data.products.filter(p => projById[p.projectId]);
    const prodById = Object.fromEntries(products.map(p => [p.id, p]));
    const bucketsBy = {};
    for (const p of products) bucketsBy[p.id] = DB.bucketsOf(movesBy[p.id] || []);
    const draft = drafts[loc] || { at: new Date().toISOString(), rows: {}, extra: [] };
    const items = new Map();
    const add = (p, owner, found) => {
      const k = ckey(p.id, owner);
      if (items.has(k)) return;
      const b = bucketsBy[p.id].find(x => x.location === loc && x.owner === (owner || ''));
      items.set(k, { key: k, product: p, project: projById[p.projectId], owner: owner || '', rec: b ? b.qty : 0, found });
    };
    for (const p of products) for (const b of bucketsBy[p.id]) if (b.location === loc && b.qty > 0) add(p, b.owner, false);
    for (const k of draft.extra || []) {
      let pid, owner;
      try { [pid, owner] = JSON.parse(k); } catch { continue; }
      if (prodById[pid]) add(prodById[pid], owner, true);
    }
    // drop progress for products that are gone (deleted or archived)
    draft.recs = draft.recs || {};
    for (const k of Object.keys(draft.rows)) if (!items.has(k)) { delete draft.rows[k]; delete draft.recs[k]; }
    // build 38: a check is only good for the number it was checked against. If stock was added,
    // removed or moved here since, the card goes back to unchecked with a note, so saving the
    // count can't quietly undo that change.
    for (const k of Object.keys(draft.rows)) {
      const it = items.get(k), was = draft.recs[k];
      if (was != null && DB.q2(was) !== it.rec) { it.stale = { was, counted: draft.rows[k] }; delete draft.rows[k]; delete draft.recs[k]; }
    }
    const list = [...items.values()].sort((a, b) => natCmp(a.project.name, b.project.name)
      || natCmp(productName(a.product), productName(b.product)) || natCmp(a.owner, b.owner));
    // build 38: stock of archived projects that is recorded here. It isn't counted, but the
    // count page names it so it isn't mistaken for extra stock of an active project.
    const archProj = Object.fromEntries(data.projects.filter(p => p.archivedAt).map(p => [p.id, p]));
    const archived = [];
    for (const p of data.products) {
      if (!archProj[p.projectId]) continue;
      for (const b of DB.bucketsOf(movesBy[p.id] || [])) if (b.location === loc && b.qty > 0) archived.push({ project: archProj[p.projectId], product: p, qty: b.qty });
    }
    archived.sort((a, b) => natCmp(a.project.name, b.project.name) || natCmp(productName(a.product), productName(b.product)));
    return { list, draft, projects, products, bucketsBy, archived };
  }
  const isCounted = (draft, it) => typeof draft.rows[it.key] === 'number';

  /** The count screen: one card per product (and product owner) at the location. */
  async function viewCount(loc) {
    const { list, draft, projects, products, bucketsBy, archived } = await countData(loc);
    const save = () => DB.setCountDraft(loc, draft).catch(() => {});
    setChrome({
      title: `Count: ${loc}`, back: listHash('locations', loc),
      menu: () => menuSheet(`Count: ${loc}`, [
        { label: 'Start over', danger: true, run: async () => {
          if (!await confirmSheet('Start the count over?', 'Everything you checked in this count is cleared. Nothing has been saved to your stock yet.', 'Start over')) return;
          await DB.setCountDraft(loc, null); render();
        } },
      ]),
    });
    const frag = h(`<div class="count-page">
      <p class="cc-hint">Check each product on ${esc(loc)}. Tap <b>✓ Matches</b> if the number is right, or type what is actually there and tap <b>✓ Use</b>. Your progress is kept if you leave.</p>
      <div class="cc-prog"><div class="bar"><i></i></div><b></b></div>
      ${archived.length ? `<div class="card banner cc-arch"><b>Archived projects also have stock here.</b> It isn't part of this count, so don't count it as extra:
        <ul>${archived.map(a => `<li>${esc(productName(a.product))}: ${esc(NU(a.qty, a.product))} · ${esc(a.project.name)}</li>`).join('')}</ul>
        To count it, unarchive the project first.</div>` : ''}
      <div id="ccList"></div>
      <button class="btn wide" data-a="found" style="margin-top:4px">+ Found something else here</button>
      <div class="cc-foot"><button class="btn primary wide" data-a="review">Review and save</button></div>
    </div>`);
    const box = frag.getElementById('ccList');
    const prog = frag.querySelector('.cc-prog');
    const drawProg = () => {
      const n = list.filter(it => isCounted(draft, it)).length;
      prog.querySelector('i').style.width = list.length ? `${n / list.length * 100}%` : '0';
      prog.querySelector('b').textContent = `${N(n)} of ${N(list.length)} checked`;
    };
    const resText = (it) => {
      const c = draft.rows[it.key], d = DB.q2(c - it.rec);
      if (!d) return `✓ ${NU(c, it.product)}, matches`;
      return `Counted ${N(c)} · ${NU(Math.abs(d), it.product)} ${d < 0 ? 'fewer' : 'more'}`;
    };
    const cardHtml = (it) => {
      const p = it.product, done = isCounted(draft, it);
      const st = done ? (DB.q2(draft.rows[it.key] - it.rec) ? 'diff' : 'ok') : '';
      const pack = packText(p);
      return `<div class="card cc ${st}" data-k="${esc(it.key)}">
        <div class="top">
          ${p.photo ? `<img class="thumb" alt="" src="${blobUrl(p.photo)}">` : `<div class="thumb">${ICON.box}</div>`}
          <div class="grow"><div class="t">${esc(p.partNumber || '—')}</div>
            <div class="s">${esc(p.description || '')}${pack ? ` · ${esc(pack)}` : ''}</div>
            <div class="s">Product Owner: ${nameHtml(it.owner)}</div>
            ${it.found ? '<div class="s found">Found here</div>' : ''}</div>
          <div class="rec">Recorded<b>${N(it.rec)}</b>${esc(uWord(p, it.rec))}</div>
        </div>
        ${!done && it.stale ? `<div class="cc-stale">Changed since you checked it: Recorded was ${esc(NU(it.stale.was, p))}, now ${esc(NU(it.rec, p))}. Check it again.</div>` : ''}
        ${done ? `<div class="res"><span>${esc(resText(it))}</span><button type="button" class="link-btn" data-a="change">Change</button></div>`
        : `<form class="ctl" autocomplete="off">
            <button type="submit" class="btn match">✓ Matches</button>
            <button type="button" class="qbtn" data-s="-1" aria-label="One less">−</button>
            <input class="input" name="qty" type="number" ${qtyAttrs(p, 0)} placeholder="Count" aria-label="Actual count" enterkeyhint="done">
            <button type="button" class="qbtn" data-s="1" aria-label="One more">+</button>
          </form>`}
      </div>`;
    };
    const wireCard = (el, it) => {
      const ch = el.querySelector('[data-a=change]');
      if (ch) ch.onclick = () => { const v = draft.rows[it.key]; delete draft.rows[it.key]; delete draft.recs[it.key]; save(); redraw(it, v); };
      const f = el.querySelector('form.ctl');
      if (!f) return;
      const q = f.elements.qty, btn = f.querySelector('.match');
      const label = () => {
        const has = q.value.trim() !== '';
        // build 38: Each, Box, Bag and Spool take whole numbers; say so instead of "Use 12" for 12.5
        const whole = has && !unitOf(it.product).dec && !Number.isInteger(parseFloat(q.value));
        btn.textContent = whole ? 'Whole numbers only' : has ? `✓ Use ${N(readQty(q.value, it.product))}` : '✓ Matches';
        btn.disabled = whole;
        btn.classList.toggle('primary', has && !whole);
      };
      q.oninput = label;
      f.querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
        const cur = q.value.trim() === '' ? it.rec : readQty(q.value, it.product);
        q.value = Math.max(0, DB.q2(cur + (+b.dataset.s)));
        label();
      });
      f.onsubmit = (e) => {
        e.preventDefault();
        const has = q.value.trim() !== '';
        const n = has ? readQty(q.value, it.product) : it.rec;
        if (n < 0) { toast('Enter 0 or more'); return; }
        draft.rows[it.key] = n;
        draft.recs[it.key] = it.rec;
        delete it.stale;
        save(); q.blur(); redraw(it);
      };
      label();
    };
    const redraw = (it, refill) => {
      const old = box.querySelector(`.cc[data-k="${CSS.escape(it.key)}"]`);
      const node = h(cardHtml(it)).firstElementChild;
      old.replaceWith(node);
      wireCard(node, it);
      if (refill != null) { const q = node.querySelector('[name=qty]'); q.value = refill; q.dispatchEvent(new Event('input')); }
      drawProg();
    };
    let g0 = null, html = '';
    for (const it of list) {
      if (it.project.id !== g0) { html += `<div class="sub-head">${esc(it.project.name)}</div>`; g0 = it.project.id; }
      html += cardHtml(it);
    }
    box.innerHTML = list.length ? html
      : `<div class="card banner">Nothing is recorded on ${esc(loc)} right now. If you find something here, tap <b>+ Found something else here</b>.</div>`;
    for (const it of list) wireCard(box.querySelector(`.cc[data-k="${CSS.escape(it.key)}"]`), it);
    drawProg();
    frag.querySelector('[data-a=review]').onclick = () => {
      if (!list.some(it => isCounted(draft, it))) { toast('Check at least one product first'); return; }
      go(countHash(loc, true));
    };
    frag.querySelector('[data-a=found]').onclick = async () => {
      const r = await foundSheet(loc, projects, products, bucketsBy, list);
      if (!r) return;
      const k = ckey(r.product.id, r.owner);
      if (!list.some(it => it.key === k)) draft.extra = [...(draft.extra || []), k];
      draft.rows[k] = r.count;
      draft.recs[k] = bucketsBy[r.product.id].find(b => b.location === loc && b.owner === r.owner)?.qty || 0;
      await save();
      toast(`${productName(r.product)} added to the count`);
      render();
    };
    return frag;
  }

  /** "Found something else here": a product the app has, but not at this spot. */
  function foundSheet(loc, projects, products, bucketsBy, list) {
    if (!projects.length) { toast('Add a project first'); return Promise.resolve(null); }
    const lastProj = list[0]?.project.id || projects[0].id;
    const prodOpts = (pid) => products.filter(p => p.projectId === pid)
      .sort((a, b) => natCmp(productName(a), productName(b)))
      .map(p => {
        const where = bucketsBy[p.id].filter(b => b.qty > 0);
        const at = where.length === 1 ? ` (${NU(where[0].qty, p)} at ${where[0].location || NOT_SET})` : where.length ? ` (${NU(p.stock, p)} in ${plural(where.length, 'spot')})` : ' (none in stock)';
        const listed = list.some(it => it.product.id === p.id) ? ' · on this count' : '';   // build 38: first, so it isn't cut off
        return `<option value="${esc(p.id)}">${esc(productName(p))}${listed}${esc(at)}${p.description && p.partNumber ? ` · ${esc(p.description)}` : ''}</option>`;
      }).join('');
    return new Promise((resolve) => {
      sheet(`<h3>Found something else here</h3>
        <p class="desc" style="margin-top:-8px">A product the app doesn't list on ${esc(loc)}. Pick it, then enter how many are here.</p>
        <form class="move-form" autocomplete="off">
          <label class="field"><span>Project</span><select class="input" name="proj">
            ${projects.map(p => `<option value="${esc(p.id)}" ${p.id === lastProj ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
          <label class="field"><span>Product</span><select class="input" name="prod"></select></label>
          <div class="own-slot"></div>
          <div class="qty-slot"></div>
          <p class="desc">Not in the app at all? Use <b>Add inventory</b> instead.</p>
          <div class="actions">
            <button type="button" class="btn" data-a="no">Cancel</button>
            <button class="btn primary">Add to count</button>
          </div>
        </form>`,
        (el, close) => {
          const f = el.querySelector('form');
          let qty = () => 0;
          const prodOf = () => products.find(p => p.id === f.elements.prod.value);
          const fillQty = () => {
            const p = prodOf();
            // owner: where the product already is when that's one owner, else the project's only owner
            const project = projects.find(x => x.id === f.elements.proj.value);
            const owners = p ? [...new Set(bucketsBy[p.id].filter(b => b.qty > 0).map(b => b.owner))] : [];
            el.querySelector('.own-slot').innerHTML = ownPick(project, owners.length === 1 ? owners[0] : soleOwner(project));
            wirePicks(el.querySelector('.own-slot'));
            el.querySelector('.qty-slot').innerHTML = qtyHtml(`Count here${p && unitOf(p).key !== 'each' ? ` (${esc(unitOf(p).many)})` : ''}`, 1, 0, false, p);
            qty = wireCommon(el.querySelector('.qty-slot'), f, [], () => {}, 0, p);
          };
          const fillProj = () => {
            const opts = prodOpts(f.elements.proj.value);
            f.elements.prod.innerHTML = opts || '<option value="" disabled selected>No products in this project yet</option>';
            fillQty();
          };
          f.elements.proj.onchange = fillProj;
          f.elements.prod.onchange = fillQty;
          fillProj();
          el.querySelector('[data-a=no]').onclick = () => { close(); resolve(null); };
          f.onsubmit = (e) => {
            e.preventDefault();
            const p = prodOf();
            if (!p) { toast('Pick a product'); return; }
            const o = readPick(f, 'own');
            if (o == null) { toast('Choose or type a product owner'); return; }
            const n = qty();
            if (n < 0) { toast('Enter 0 or more'); return; }
            // build 38: a product already on the count is changed on its own card, not replaced here
            if (list.some(it => it.key === ckey(p.id, o))) { toast(`${productName(p)} (${o || NOT_SET}) is already on this count. Use its card.`); return; }
            close();
            resolve({ product: p, owner: o, count: n });
          };
        });
    });
  }

  /** Review and save: only the differences are saved, as Count corrections. */
  async function viewCountReview(loc) {
    const [{ list, draft }, people] = await Promise.all([countData(loc), DB.listPeople()]);
    setChrome({ title: 'Review count', back: countHash(loc) });
    const checked = list.filter(it => isCounted(draft, it));
    if (!checked.length) { setTimeout(() => go(countHash(loc), true)); return h('<div></div>'); }
    const changes = checked.filter(it => DB.q2(draft.rows[it.key] - it.rec));
    const matched = checked.length - changes.length, left = list.length - checked.length;
    const frag = h(`<div>
      <div class="card stat-row"><div><b>${N(checked.length)}</b><span>checked</span></div>
        <div><b>${N(matched)}</b><span>${matched === 1 ? 'matches' : 'match'}</span></div>
        <div><b>${N(changes.length)}</b><span>different</span></div></div>
      ${changes.length ? `<h2 class="section">Changes to save</h2>
        <div class="card rv-list">${changes.map(it => `
          <div class="rv-row"><span><b>${esc(productName(it.product))}</b> · ${esc(it.project.name)}<br><small class="desc">${nameHtml(it.owner)}</small></span>
            <span class="d">${N(it.rec)} → ${N(draft.rows[it.key])}${esc(uTail(it.product, draft.rows[it.key]))}</span></div>`).join('')}</div>`
      : `<div class="card banner">Everything you checked matches. Saving records that ${esc(loc)} was counted.</div>`}
      <p class="desc">${matched ? `The ${plural(matched, 'product')} that ${matched === 1 ? 'matches is' : 'match are'} not changed. ` : ''}${left ? `${plural(left, 'product')} you didn't check ${left === 1 ? 'stays' : 'stay'} as recorded. ` : ''}Nothing is saved until you tap <b>Save count</b>.</p>
      <form class="move-form" autocomplete="off">
        ${pickHtml('who', 'Who counted?', people, personStart(people), 'team member')}
        <label class="field"><span>Note</span><input class="input" name="note" value="${esc(`Counted ${loc}`)}" enterkeyhint="done"></label>
        <div class="actions">
          <button type="button" class="btn" data-a="back">Back to counting</button>
          <button class="btn primary">Save count</button>
        </div>
      </form>
    </div>`);
    const f = frag.querySelector('form');
    wirePicks(frag);
    frag.querySelector('[data-a=back]').onclick = () => goBack(countHash(loc));
    let busy = false;
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (busy) return;
      const person = readPick(f, 'who');
      if (person == null) { toast(WHO_MSG); return; }
      const note = f.elements.note.value.trim() || `Counted ${loc}`;
      busy = true;
      lastPerson.set(person);
      let fixed = 0;
      const failed = [];
      for (const it of changes) {
        try {
          const { movement } = await DB.setCount({ productId: it.product.id, location: loc, owner: it.owner, person, count: draft.rows[it.key], note });
          if (movement) fixed++;
        } catch { failed.push(productName(it.product)); }
      }
      if (!changes.length) await DB.addPerson(person).catch(() => {});
      await DB.saveLocCount(loc, { at: new Date().toISOString(), person, checked: checked.length, corrected: fixed });
      if (failed.length) {
        // keep only what didn't save, so it can be tried again
        const keep = new Set(changes.filter(it => failed.includes(productName(it.product))).map(it => it.key));
        for (const k of Object.keys(draft.rows)) if (!keep.has(k)) delete draft.rows[k];
        await DB.setCountDraft(loc, draft);
        toast(`Could not save ${failed.join(', ')}. The rest is saved.`);
      } else {
        await DB.setCountDraft(loc, null);
        toast(`Count saved: ${N(fixed)} corrected, ${N(matched)} matched`);
      }
      go(listHash('locations', loc), true);
    };
    return frag;
  }

  /** Inventory tab ⋮ › Count a storage location: pick which one. */
  async function pickCountLocation() {
    const [{ rows }, drafts] = await Promise.all([activeStock(), DB.getCountDrafts()]);
    const n = {};
    for (const r of rows) if (r.location) (n[r.location] || (n[r.location] = new Set())).add(r.product.id);
    const names = [...new Set([...NAMES.locations, ...Object.keys(n)])].sort(nameSort);
    if (!names.length) { toast('Add a storage location first (Lists › Storage Locations)'); return; }
    menuSheet('Count a storage location', names.map(name => ({
      label: `${name}${drafts[name] ? ' (in progress)' : ` (${plural(n[name]?.size || 0, 'product')})`}`,
      run: () => go(countHash(name)),
    })), 'Pick the spot you are standing at.');
  }

  /** Full-screen photos (1.19): swipe between photos, pinch or double-tap to zoom, drag
   *  to look around a zoomed photo, tap once to hide the buttons. The phone's Back button
   *  closes the viewer instead of leaving the page. */
  function photoViewer(photos, start, { rename, remove } = {}) {
    hideToast();
    let i = start;
    const many = photos.length > 1;
    const src = photos.map(p => URL.createObjectURL(p.photo));
    const node = h(`<div class="viewer" role="dialog" aria-modal="true" aria-label="Photo">
      <div class="viewer-top"><span class="viewer-label"></span><button class="icon-btn" data-a="close" aria-label="Close">✕</button></div>
      <div class="viewer-stage"><div class="viewer-track">${src.map(u => `<div class="viewer-slide"><img alt="" draggable="false" src="${u}"></div>`).join('')}</div></div>
      ${many ? '<button class="viewer-nav prev" aria-label="Previous photo">‹</button><button class="viewer-nav next" aria-label="Next photo">›</button>' : ''}
      ${many ? `<div class="viewer-thumbs">${src.map((u, k) => `<button type="button" data-k="${k}" aria-label="Photo ${k + 1}"><img alt="" src="${u}"></button>`).join('')}</div>` : ''}
      <div class="viewer-bar"><span class="viewer-n"></span>
        ${rename ? '<button class="link-btn" data-a="ren">Rename</button>' : ''}${remove ? '<button class="link-btn danger" data-a="rm">Delete</button>' : ''}</div>
    </div>`);
    const el = node.firstElementChild;
    const stage = el.querySelector('.viewer-stage'), track = el.querySelector('.viewer-track');
    const imgs = [...el.querySelectorAll('.viewer-slide img')];
    let z = 1, x = 0, y = 0;                 // zoom and pan of the photo on screen
    const img = () => imgs[i];
    /** Size of the photo as shown (object-fit: contain) at zoom 1. */
    const shown = () => {
      const W = stage.clientWidth, H = stage.clientHeight, im = img();
      const ar = im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : W / H;
      const w = Math.min(W, H * ar);
      return { W, H, w, h: w / ar };
    };
    const clampPan = () => {
      const { W, H, w, h: ht } = shown();
      const mx = Math.max(0, (w * z - W) / 2), my = Math.max(0, (ht * z - H) / 2);
      x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
    };
    const paint = (anim) => {
      const im = img();
      im.style.transition = anim ? 'transform .2s ease-out' : 'none';
      im.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
      el.classList.toggle('zoomed', z > 1.01);
    };
    const slide = (dx = 0, anim = true) => {
      track.style.transition = anim ? 'transform .25s ease-out' : 'none';
      track.style.transform = `translateX(calc(${-i * 100}% + ${dx}px))`;
    };
    const resetZoom = (anim) => { z = 1; x = 0; y = 0; paint(anim); };
    const draw = () => {
      el.querySelector('.viewer-label').textContent = photos[i].label || 'Photo';
      el.querySelector('.viewer-n').textContent = many ? `${i + 1} of ${photos.length}` : '';
      if (many) {
        el.querySelector('.prev').hidden = i === 0;
        el.querySelector('.next').hidden = i === photos.length - 1;
        el.querySelectorAll('.viewer-thumbs button').forEach((t, k) => t.classList.toggle('on', k === i));
        el.querySelector('.viewer-thumbs .on')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
      }
    };
    const goTo = (n) => {
      n = Math.max(0, Math.min(photos.length - 1, n));
      if (n !== i) { resetZoom(false); i = n; draw(); }
      slide();
    };

    let open = true;
    const teardown = () => {
      if (!open) return;
      open = false;
      window.removeEventListener('resize', onResize);
      el.remove(); src.forEach(u => URL.revokeObjectURL(u));
    };
    const onResize = () => { clampPan(); paint(); slide(0, false); };
    const close = teardown;
    window.addEventListener('resize', onResize);

    el.querySelector('[data-a=close]').onclick = close;
    if (many) {
      el.querySelector('.prev').onclick = () => goTo(i - 1);
      el.querySelector('.next').onclick = () => goTo(i + 1);
      el.querySelectorAll('.viewer-thumbs button').forEach(t => t.onclick = () => goTo(+t.dataset.k));
    }
    if (rename) el.querySelector('[data-a=ren]').onclick = () => { const p = photos[i]; close(); rename(p); };
    if (remove) el.querySelector('[data-a=rm]').onclick = () => { const p = photos[i]; close(); remove(p); };

    // Touch: one finger swipes (or pans when zoomed), two fingers pinch.
    const pts = new Map();
    let g = null, lastTap = null, tapTimer = 0;
    const center = () => { const r = stage.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; };
    const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; };
    const begin = (afterPinch = false) => {
      if (pts.size >= 2) {
        const t = two();
        g = { kind: 'pinch', d0: t.d, z0: z, x0: x, y0: y, mx0: t.mx, my0: t.my };
      } else if (pts.size === 1) {
        const p = [...pts.values()][0];
        g = { kind: 'one', sx: p.x, sy: p.y, x0: x, y0: y, t0: Date.now(), moved: afterPinch };   // the finger left after a pinch is not a tap
      } else g = null;
    };
    /** Zoom to nz keeping the screen point (px, py) still. */
    const zoomAt = (nz, px, py, fromZ = z, fromX = x, fromY = y) => {
      const { cx, cy } = center();
      const ux = (px - cx - fromX) / fromZ, uy = (py - cy - fromY) / fromZ;
      z = Math.max(1, Math.min(6, nz));
      x = px - cx - ux * z; y = py - cy - uy * z;
      clampPan();
    };
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture?.(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      begin();
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId) || !g) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (g.kind === 'pinch' && pts.size >= 2) {
        const t = two();
        zoomAt(g.z0 * t.d / g.d0, t.mx, t.my, g.z0, g.x0 + (t.mx - g.mx0), g.y0 + (t.my - g.my0));
        paint();
      } else if (g.kind === 'one') {
        const dx = e.clientX - g.sx, dy = e.clientY - g.sy;
        if (Math.hypot(dx, dy) > 8) g.moved = true;
        if (z > 1.01) { x = g.x0 + dx; y = g.y0 + dy; clampPan(); paint(); }
        else if (many) {
          const edge = (i === 0 && dx > 0) || (i === photos.length - 1 && dx < 0);
          slide(edge ? dx / 3 : dx, false);
        }
      }
    });
    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      const was = g;
      pts.delete(e.pointerId);
      if (was?.kind === 'one') {
        const dx = e.clientX - was.sx, dt = Date.now() - was.t0;
        if (z <= 1.01 && many && was.moved) {
          const fast = Math.abs(dx) > 30 && dt < 300;
          goTo(Math.abs(dx) > stage.clientWidth / 4 || fast ? i + (dx < 0 ? 1 : -1) : i);
        } else if (!was.moved && dt < 300 && e.type === 'pointerup') {
          const now = Date.now();
          if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
            clearTimeout(tapTimer); lastTap = null;                      // double-tap: zoom in or out
            if (z > 1.01) resetZoom(true); else { zoomAt(2.5, e.clientX, e.clientY); paint(true); }
          } else {
            lastTap = { t: now, x: e.clientX, y: e.clientY };
            tapTimer = setTimeout(() => { lastTap = null; el.classList.toggle('bare'); }, 320);   // single tap: hide/show buttons
          }
        }
      }
      if (z < 1.01 && z !== 1) resetZoom(true);
      begin(was?.kind === 'pinch' || !!was?.moved);   // a finger left a pinch: carry on with the other one
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    // Mouse wheel / trackpad zoom (for a computer).
    stage.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(z * (e.deltaY < 0 ? 1.2 : 1 / 1.2), e.clientX, e.clientY); paint(); }, { passive: false });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft') goTo(i - 1);
      else if (e.key === 'ArrowRight') goTo(i + 1);
    });
    imgs.forEach(im => im.addEventListener('load', () => { if (im === img()) { clampPan(); paint(); } }));

    el._dismiss = close;             // phone Back button
    dismissAll();
    $sheetRoot.append(el);
    el.tabIndex = -1; el.focus({ preventScroll: true });
    slide(0, false);
    draw();
  }

  /** New project (name + optional product owners), or the owners of an existing one.
   *  Resolves with { name, owners } or null. */
  function projectSheet({ title, name = null, chosen = [], okLabel = 'Save', check = null }) {
    return new Promise((resolve) => {
      const picked = new Set(chosen);
      const all = [...new Set([...NAMES.owners, ...chosen])].sort(nameSort);
      sheet(`<h3>${esc(title)}</h3><form autocomplete="off">
        ${name != null ? `<label class="field"><span>Project name</span><input class="input" name="name" value="${esc(name)}" placeholder="e.g. Main St. renovation" enterkeyhint="next"></label><p class="hint warn-txt" data-warn hidden></p>` : ''}
        <div class="field"><span>Product owners${name != null ? ' (optional)' : ''}</span>
          <small class="hint" style="margin:0 0 8px">Who owns the material on this project. Tap to pick. They show first when you add stock here, and if there's only one, it's filled in for you.</small>
          <div class="chips owner-chips"></div>
          <div class="add-inline"><input class="input" name="newOwner" placeholder="New product owner" enterkeyhint="done">
            <button type="button" class="btn" data-a="addOwner">Add</button></div>
        </div>
        <div class="actions"><button type="button" class="btn" data-a="no">Cancel</button><button class="btn primary">${esc(okLabel)}</button></div></form>`,
        (el, close) => {
          const f = el.querySelector('form'), box = el.querySelector('.owner-chips');
          const draw = () => {
            box.innerHTML = all.length ? all.map(n => `<button type="button" class="chip ${picked.has(n) ? 'on' : ''}" aria-pressed="${picked.has(n)}">${picked.has(n) ? '✓ ' : ''}${esc(n)}</button>`).join('')
              : `<span class="chips-lbl">No product owners yet. Type one below.</span>`;
            box.querySelectorAll('.chip').forEach((c, i) => c.onclick = () => { const n = all[i]; picked.has(n) ? picked.delete(n) : picked.add(n); draw(); });
          };
          const addOwner = () => {
            let v = tidyName(f.elements.newOwner.value);
            if (!v) return;
            v = all.find(n => sameName(n, v)) || v;
            if (!all.includes(v)) { all.push(v); all.sort(nameSort); }
            picked.add(v); f.elements.newOwner.value = ''; draw();
          };
          draw();
          const okd = check && f.elements.name ? warnOnce(f, check) : () => true;
          if (f.elements.name) setTimeout(() => f.elements.name.focus(), 50);
          el.querySelector('[data-a=addOwner]').onclick = addOwner;
          f.elements.newOwner.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addOwner(); } };
          el.querySelector('[data-a=no]').onclick = () => { close(); resolve(null); };
          f.onsubmit = (e) => {
            e.preventDefault();
            if (f.elements.newOwner.value.trim()) addOwner();
            const nm = f.elements.name ? f.elements.name.value.trim() : null;
            if (f.elements.name && !nm) { toast('Type a project name'); f.elements.name.focus(); return; }
            if (!okd(nm)) { f.elements.name.scrollIntoView({ block: 'center' }); return; }
            close(); resolve({ name: nm, owners: all.filter(n => picked.has(n)) });
          };
        });
    });
  }

  // ---------- backup, restore & export ----------
  // Since 1.38 a backup is a .zip: inventory.json = { app, format: 2, version, build,
  // createdAt, counts, data }, plus every photo as a normal picture in photos/. data holds
  // every project, product and entry exactly as stored, with { file, type } in place of each
  // photo. Before 1.38 it was one JSON file (format 1) with the photos as data: URLs, which
  // stopped working at about 1,300 photos because the browser limits how long one text can
  // be. Restore still reads those. Nothing leaves the phone unless the user shares or saves
  // the file themselves.
  const BACKUP_APP = 'simple-inventory', BACKUP_FORMAT = 2, BACKUP_DATA = 'inventory.json';
  const REMIND_DAYS = 7;
  const DAY = 86400000;

  function dataUrlToBlob(u) {
    const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(u || '');
    if (!m) return null;
    const bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: m[1] || 'image/jpeg' });
  }
  const fmtSize = (n) => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1024 ** 3 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`;
  const countsOf = (d) => ({
    projects: d.projects.length, products: d.products.length, entries: d.movements.length,
    photos: d.products.reduce((a, p) => a + (p.photo ? 1 : 0) + (p.morePhotos || []).length, 0) + Object.values(d.locPhotos || {}).reduce((a, l) => a + l.length, 0),
  });
  const countsText = (c) => `${plural(c.projects, 'project')}, ${plural(c.products, 'product')}, ${N(c.entries)} History ${c.entries === 1 ? 'entry' : 'entries'} and ${plural(c.photos, 'photo')}`;
  /** "3 days ago" style, for the last backup. */
  function ago(iso) {
    const d = Math.floor((Date.now() - new Date(iso)) / DAY);
    if (d <= 0) return `today, ${new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    return d === 1 ? 'yesterday' : `${d} days ago`;
  }
  const fmtStamp = (iso) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

  const backupPrefs = {
    last: () => ls.get('lastBackup'),
    remind: () => ls.get('backupReminder') !== 'off',
    due() {
      if (!this.remind()) return false;
      const snooze = ls.get('backupSnooze');
      if (snooze && Date.now() < +new Date(snooze)) return false;
      const last = this.last();
      return !last || Date.now() - new Date(last) > REMIND_DAYS * DAY;
    },
  };

  /** A sheet with a progress bar. step(text, done, total) updates it, and throws { code:
   *  'CANCELLED' } once the person has tapped Cancel or closed the sheet. */
  function progressSheet(title, text) {
    let stopped = false, $text, $bar;
    const close = sheet(`<h3>${esc(title)}</h3><p class="desc" data-a="text" role="status">${esc(text)}</p>
      <progress class="wait-bar" max="1" value="0"></progress>
      <p class="desc hint">Keep the app open until this is done.</p>
      <div class="menu"><button class="btn ghost" data-a="no">Cancel</button></div>`,
      (el, shut) => {
        $text = el.querySelector('[data-a=text]'); $bar = el.querySelector('progress');
        el.querySelector('[data-a=no]').onclick = () => { stopped = true; shut(); };
      }, { still: true, onDismiss: () => { stopped = true; } });
    return {
      close,
      step(t, done, total) {
        if (stopped) throw Object.assign(new Error('Cancelled'), { code: 'CANCELLED' });
        $text.textContent = t; $bar.value = total ? done / total : 0;
      },
    };
  }

  /** Makes a photo's file name in the backup from words like the project and part number,
   *  so the pictures make sense when the zip is opened on a computer. */
  function photoNamer() {
    const used = new Set();
    const clean = (t) => Array.from(String(t || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim()).slice(0, 60).join('').replace(/[. ]+$/, '') || 'Unnamed';
    return (folder, name, blob) => {
      const ext = { 'image/png': 'png', 'image/webp': 'webp' }[blob.type] || 'jpg';
      const base = `photos/${clean(folder)}/${clean(name)}`;
      let file = `${base}.${ext}`;
      for (let n = 2; used.has(file.toLowerCase()); n++) file = `${base} (${n}).${ext}`;
      used.add(file.toLowerCase());
      return file;
    };
  }

  async function makeBackupFile(step) {
    const data = await DB.exportAll();
    const photos = [], nameFor = photoNamer();
    const put = (folder, name, blob) => {
      const file = nameFor(folder, name, blob);
      photos.push({ name: file, blob });
      return { file, type: blob.type || 'image/jpeg' };
    };
    const projName = Object.fromEntries(data.projects.map(p => [p.id, p.name]));
    const products = data.products.map(p => {
      const save = (b) => put(projName[p.projectId], p.partNumber || p.description, b);
      return { ...p, photo: p.photo ? save(p.photo) : null, morePhotos: (p.morePhotos || []).map(save) };
    });
    const locPhotos = {};
    for (const [n, list] of Object.entries(data.locPhotos || {})) {
      locPhotos[n] = list.map(x => ({ ...x, photo: put('Storage locations', `${n} - ${x.label}`, x.photo) }));
    }
    const out = {
      app: BACKUP_APP, format: BACKUP_FORMAT, version: APP_VERSION, build: APP_BUILD, createdAt: new Date().toISOString(),
      counts: countsOf(data), data: {
        projects: data.projects, products, movements: data.movements, people: data.people,
        locations: data.locations, owners: data.owners, locPhotos, units: data.units, locCounts: data.locCounts,
      },
    };
    const files = [{ name: BACKUP_DATA, blob: new Blob([JSON.stringify(out)], { type: 'application/json' }) }, ...photos];
    const total = photos.length;
    // Making the file is the first half of the bar and checking it the second.
    const zip = await Zip.build(files, (i) => step(i ? `Photo ${N(i)} of ${N(total)}` : 'Preparing your backup…', i, files.length * 2));
    const file = new File([zip], `inventory-backup-${toDateInput()}.zip`, { type: 'application/zip' });
    await checkBackup(file, files, out, step);
    return { file, counts: out.counts };
  }

  /** Reads a finished backup back, start to end, and throws unless everything is in it. */
  async function checkBackup(file, files, out, step) {
    const zip = await Zip.open(file);
    if (zip.names.length !== files.length) throw new Error('Backup check: files are missing');
    for (let i = 0; i < files.length; i++) {
      step(i ? `Checking photo ${N(i)} of ${N(files.length - 1)}` : 'Checking the backup…', files.length + i, files.length * 2);
      const bytes = await zip.read(files[i].name);
      if (bytes.length !== files[i].blob.size) throw new Error(`Backup check: ${files[i].name} is wrong`);
      if (!i && JSON.stringify(JSON.parse(new TextDecoder().decode(bytes)).counts) !== JSON.stringify(out.counts)) throw new Error('Backup check: counts are wrong');
    }
  }

  /** Opens the phone's Share sheet. true = shared, false = cancelled. */
  async function shareFile(file) {
    try { await navigator.share({ files: [file], title: file.name }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; throw e; }
  }
  const canShareFile = (file) => { try { return !!navigator.canShare?.({ files: [file] }); } catch { return false; } };
  function saveFile(file) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  /** Chrome and other Android browsers say they can share a .zip and then refuse it. */
  const REFUSES_ZIP = /Android|Chrome\//.test(navigator.userAgent);

  /** The file is ready: Share (when the phone can) or Save to phone. Built first and
   *  shared on a fresh tap, because phones only open the Share sheet straight after a tap.
   *  saveFirst: Save to phone is the main button, with Share under it. */
  function fileReadySheet(files, { title, desc, onSent, saveFirst = false }) {
    const share = files.every(canShareFile) && (files.length === 1 || canShareMany(files))
      && !(REFUSES_ZIP && files.some(f => f.type === 'application/zip'));
    const shareBtn = share ? `<button class="btn ${saveFirst ? '' : 'primary'}" data-a="share">Share or save…</button>` : '';
    const saveBtn = `<button class="btn ${share && !saveFirst ? '' : 'primary'}" data-a="save">Save to phone (Downloads)</button>`;
    const size = files.reduce((a, f) => a + f.size, 0);
    sheet(`<h3>${esc(title)}</h3>
      <p class="desc">${desc}</p>
      <div class="file-list">${files.map(f => `<div class="file-name">${esc(f.name)}</div>`).join('')}<div class="muted">${fmtSize(size)}</div></div>
      <div class="menu">
        ${saveFirst ? saveBtn + shareBtn : shareBtn + saveBtn}
        <button class="btn ghost" data-a="no">Close</button>
      </div>`,
      (el, close) => {
        el.querySelector('[data-a=no]').onclick = close;
        el.querySelector('[data-a=save]').onclick = () => { files.forEach(saveFile); close(); onSent?.('saved'); };
        const sb = el.querySelector('[data-a=share]');
        if (sb) sb.onclick = async () => {
          try {
            const ok = await (files.length === 1 ? shareFile(files[0]) : navigator.share({ files, title }).then(() => true, e => { if (e.name === 'AbortError') return false; throw e; }));
            if (ok) { close(); onSent?.('shared'); }
          } catch (e) { console.error(e); toast('Could not share. Try Save to phone.'); }
        };
      });
  }
  const canShareMany = (files) => { try { return !!navigator.canShare?.({ files }); } catch { return false; } };

  async function backupNow() {
    const prog = progressSheet('Back up', 'Preparing your backup…');
    let made;
    try { made = await makeBackupFile(prog.step); }
    catch (e) {
      if (e.code === 'CANCELLED') { toast('Backup cancelled'); return; }
      console.error(e); prog.close();
      infoSheet("Couldn't make the backup", e.code === 'TOO_BIG'
        ? 'Your photos are more than one backup file can hold (4 GB). Delete some photos or finished projects, then try again.'
        : 'Your inventory is safe and nothing was changed. Your phone may be low on space: free some up, then try again.');
      return;
    }
    fileReadySheet([made.file], {
      title: 'Backup ready', saveFirst: true,
      desc: `Checked, and everything is in it: ${esc(countsText(made.counts))}. Save it, then keep a copy somewhere off this phone.`,
      onSent: (how) => {
        ls.set('lastBackup', new Date().toISOString());
        render();
        if (how === 'saved') afterSaveSheet(made.file.name); else toast('Backup saved');
      },
    });
  }

  /** After Save to phone: how to get the backup off the phone. */
  const afterSaveSheet = (name) => sheet(`<h3>Now copy it off this phone</h3>
    <p class="desc">The backup is saving to your <b>Downloads</b>. A big one can take a minute. If this phone is lost, a copy somewhere else is what saves you.</p>
    <div class="file-list"><div class="file-name">${esc(name)}</div></div>
    <ol class="steps">
      <li>Wait until your phone says the download is done.</li>
      <li>Open the <b>Google Drive</b> app.</li>
      <li>Tap <b>+</b>, then <b>Upload</b>.</li>
      <li>Open <b>Downloads</b> and tap the file above.</li>
    </ol>
    <div class="menu"><button class="btn primary" data-a="ok">Done</button></div>`,
    (el, close) => { el.querySelector('[data-a=ok]').onclick = close; });

  const infoSheet = (title, text) => sheet(`<h3>${esc(title)}</h3><p class="desc">${esc(text)}</p><div class="menu"><button class="btn" data-a="ok">OK</button></div>`,
    (el, close) => { el.querySelector('[data-a=ok]').onclick = close; });

  /** Reads a backup file, .zip (1.38) or .json (before). Throws with a message for the
   *  user if it isn't one. */
  async function readBackup(file, step) {
    const DAMAGED = 'This backup file is damaged or incomplete, so nothing was changed.';
    let obj, zip = null;
    if (await Zip.isZip(file).catch(() => { throw new Error("Couldn't open this file. If it's in Google Drive, download it to your phone first, then try again."); })) {
      try { zip = await Zip.open(file); } catch { throw new Error(DAMAGED); }
      if (!zip.names.includes(BACKUP_DATA)) throw new Error("This isn't a Simple Inventory backup file.");
      try { obj = JSON.parse(new TextDecoder().decode(await zip.read(BACKUP_DATA))); } catch { throw new Error(DAMAGED); }
    } else {
      try { obj = JSON.parse(await file.text()); } catch { throw new Error("This isn't a Simple Inventory backup file."); }
    }
    if (!obj || obj.app !== BACKUP_APP || !obj.data) throw new Error("This isn't a Simple Inventory backup file.");
    if (obj.format > BACKUP_FORMAT || obj.build > APP_BUILD) throw new Error(`This backup was made by a newer version (${obj.version} build ${obj.build}). Update the app first: close it fully and open it again.`);
    const { projects, products, movements, people, locations, owners, locPhotos, units, locCounts } = obj.data;
    const ok = Array.isArray(projects) && Array.isArray(products) && Array.isArray(movements)
      && projects.every(p => p && p.id && typeof p.name === 'string')
      && products.every(p => p && p.id && p.projectId)
      && movements.every(m => m && m.id && m.productId && typeof m.at === 'string' && typeof m.delta === 'number');
    if (!ok) throw new Error(DAMAGED);
    if (zip) await loadPhotos(obj, zip, step).catch(e => { throw e.code === 'CANCELLED' ? e : new Error(DAMAGED); });
    const toBlob = (x) => x instanceof Blob ? x : typeof x === 'string' ? dataUrlToBlob(x) : null;
    const data = {
      projects,
      products: products.map(p => ({ ...p, photo: toBlob(p.photo),
        morePhotos: (Array.isArray(p.morePhotos) ? p.morePhotos : []).map(toBlob).filter(Boolean) })),
      movements,
    };
    if (Array.isArray(people)) data.people = people.filter(n => typeof n === 'string');
    if (Array.isArray(units)) data.units = units.filter(n => typeof n === 'string');   // 1.33: added units
    // 1.34: when each storage location was last counted
    if (locCounts && typeof locCounts === 'object' && !Array.isArray(locCounts)) {
      data.locCounts = {};
      for (const [n, c] of Object.entries(locCounts)) if (c && typeof c.at === 'string') data.locCounts[n] = { at: c.at, person: String(c.person || ''), checked: +c.checked || 0, corrected: +c.corrected || 0 };
    }
    // 1.10: app-wide storage locations and product owners, and location photos
    if (Array.isArray(locations)) data.locations = locations.filter(n => typeof n === 'string');
    if (Array.isArray(owners)) data.owners = owners.filter(n => typeof n === 'string');
    if (locPhotos && typeof locPhotos === 'object') {
      data.locPhotos = {};
      for (const [n, list] of Object.entries(locPhotos)) {
        const ok = (Array.isArray(list) ? list : []).filter(Boolean)
          .map(x => ({ id: x.id || String(Math.random()).slice(2), label: String(x.label || 'Photo'), at: x.at, photo: toBlob(x.photo) }))
          .filter(x => x.photo);
        if (ok.length) data.locPhotos[n] = ok;
      }
    }
    return { createdAt: obj.createdAt, version: obj.version, build: obj.build, data, counts: countsOf(data) };
  }

  /** Swaps each { file, type } in a .zip backup's data for the photo itself, read and
   *  checked one at a time. Throws if any photo is missing or damaged. */
  async function loadPhotos(obj, zip, step) {
    const slots = [];
    const add = (o, k) => { if (o[k]) slots.push([o, k]); };
    for (const p of obj.data.products) {
      add(p, 'photo');
      if (Array.isArray(p.morePhotos)) p.morePhotos.forEach((_, i) => add(p.morePhotos, i));
    }
    for (const list of Object.values(obj.data.locPhotos || {})) for (const x of list) add(x, 'photo');
    for (let i = 0; i < slots.length; i++) {
      const [o, k] = slots[i];
      step(`Photo ${N(i + 1)} of ${N(slots.length)}`, i, slots.length);
      o[k] = new Blob([await zip.read(o[k].file)], { type: o[k].type || 'image/jpeg' });
    }
  }

  /** Bytes of photos in some data. */
  const photoBytes = (d) => d.products.reduce((a, p) => productPhotos(p).reduce((b, x) => b + x.size, a), 0)
    + Object.values(d.locPhotos || {}).flat().reduce((a, x) => a + (x.photo?.size || 0), 0);

  const noRoomSheet = (need) => infoSheet('Not enough room to restore',
    `This needs about ${fmtSize(need)} free, for the backup and a safety copy of what's on this phone now. Nothing was changed. Delete some files or apps, then try again.`);

  function restorePick() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.zip,.json,application/zip,application/x-zip-compressed,application/json';
    inp.onchange = async () => {
      const file = inp.files?.[0];
      if (!file) return;
      const prog = progressSheet('Reading the backup', 'Opening the file…');
      let b, now;
      try {
        b = await readBackup(file, prog.step);
        now = await DB.exportAll();
        prog.step('Checking for room…', 1, 1);
      } catch (e) {
        if (e.code === 'CANCELLED') { toast('Restore cancelled. Nothing was changed.'); return; }
        console.error(e); prog.close();
        infoSheet("Can't restore", e.message);
        return;
      }
      // Until the restore is done, the phone holds the backup's photos and a second copy of
      // its own. Browsers only give a rough idea of the room left, so running out while
      // saving is handled below too (nothing is changed then either).
      const need = Math.ceil((photoBytes(b.data) + photoBytes(now)) * 1.05);
      const room = await DB.storageInfo();
      if (room?.quota && need > room.quota - room.usage) { noRoomSheet(need); return; }
      sheet(`<h3>Restore this backup?</h3>
        <dl class="entry">
          <dt>Made</dt><dd>${b.createdAt ? esc(fmtStamp(b.createdAt)) : 'Unknown'}</dd>
          <dt>App</dt><dd>Version ${esc(b.version)} · Build ${esc(b.build)}</dd>
          <dt>Holds</dt><dd>${esc(countsText(b.counts))}</dd>
        </dl>
        <p class="desc warn-box"><b>Everything on this phone will be replaced</b> (now ${esc(countsText(countsOf(now)))}). A safety copy of it is kept, so you can undo this from Settings › Your data.</p>
        <div class="actions"><button class="btn" data-a="no">Cancel</button><button class="btn out" data-a="ok">Replace</button></div>`,
        (el, close) => {
          el.querySelector('[data-a=no]').onclick = close;
          el.querySelector('[data-a=ok]').onclick = async () => {
            const done = sheet('<h3>Restoring…</h3><p class="desc" role="status">Saving everything to this phone. Keep the app open until this is done.</p>', null, { still: true });
            try { await DB.replaceAll(b.data); }
            catch (e) {
              console.error(e); done();
              infoSheet('Restore failed', 'Nothing was changed. Your phone may be out of space: delete some files or apps, then try again.');
              return;
            }
            done();
            toast('Backup restored');
            go('#/');
          };
        });
    };
    inp.click();
  }

  /** What the safety copy was kept for: 'restore' or 'delete'. */
  const safeWord = (safe) => safe?.reason === 'delete' || safe?.reason === 'deleteAll' ? 'delete' : 'restore';

  async function undoRestore() {
    const safe = await DB.beforeRestore();
    if (!safe) return;
    const w = safeWord(safe);
    const c = countsOf(safe.data);
    if (!await confirmSheet(`Undo the ${w}?`, `This puts back what was on this phone before the ${w} on ${fmtStamp(safe.savedAt)}: ${countsText(c)}. Everything there now will be replaced.`, `Undo ${w}`)) return;
    try { await DB.replaceAll(safe.data, { undo: true }); }
    catch (e) { console.error(e); toast('Could not undo. Nothing was changed.'); return; }
    toast(w === 'delete' ? 'Delete undone' : 'Restore undone');
    if (/^#?\/?$/.test(location.hash)) render(); else go('#/'); // the toast's Undo can run on the Inventory screen
  }

  // ---------- delete projects / delete all (1.5) ----------
  // Both keep a safety copy first (see DB.deleteProjects / DB.deleteAll), so the
  // "Undo last delete" row in Settings and the toast's Undo can put everything back.
  const backupLine = () => {
    const last = backupPrefs.last();
    return last ? `Last backup: ${esc(ago(last))}` : 'You have never made a backup';
  };

  async function viewDeleteProjects() {
    setChrome({ title: 'Delete projects', back: '#/settings/data' });
    const projects = await DB.listProjects();
    if (!projects.length) return h(`<div class="empty">${ICON.box}<b>No projects</b>There is nothing to delete.</div>`);
    const frag = h(`<div class="del-page">
      <p class="desc">Tick the projects to delete. Their products, photos and History go with them. Storage locations, product owners and team members stay on the Lists tab.</p>
      <div class="sel-bar"><span data-a="count">None selected</span><button type="button" class="link-btn" data-a="all">Select all</button></div>
      <div class="list">${projects.map(p => `
        <label class="card row check-row">
          <input type="checkbox" class="check" value="${esc(p.id)}">
          <div class="grow"><div class="t wrap2">${esc(p.name)}${p.archivedAt ? ' <span class="tag">archived</span>' : ''}</div>
            <div class="s">${plural(p.items, 'product')}</div></div>
        </label>`).join('')}</div>
      <div class="del-bar"><button class="btn out wide" data-a="del" disabled>Delete selected</button></div>
    </div>`);
    const boxes = [...frag.querySelectorAll('.check')];
    const $count = frag.querySelector('[data-a=count]');
    const $all = frag.querySelector('[data-a=all]');
    const $del = frag.querySelector('[data-a=del]');
    const picked = () => boxes.filter(b => b.checked).map(b => b.value);
    const update = () => {
      const n = picked().length;
      $count.textContent = n ? `${plural(n, 'project')} selected` : 'None selected';
      $all.textContent = n === boxes.length ? 'Clear all' : 'Select all';
      $del.disabled = !n;
      $del.textContent = n ? `Delete ${plural(n, 'project')}` : 'Delete selected';
      boxes.forEach(b => b.closest('.check-row').classList.toggle('on', b.checked));
    };
    boxes.forEach(b => b.onchange = update);
    $all.onclick = () => { const on = picked().length !== boxes.length; boxes.forEach(b => b.checked = on); update(); };
    $del.onclick = () => deleteProjectsSheet(picked());
    return frag;
  }

  async function viewDeleteItems() {
    setChrome({ title: 'Delete inventory', back: '#/settings/data' });
    const projects = (await DB.listProjects()).filter(p => p.items);
    if (!projects.length) return h(`<div class="empty">${ICON.box}<b>No inventory</b>There are no products to delete.</div>`);
    const nat = (a, b) => (a || '').localeCompare(b || '', undefined, { numeric: true, sensitivity: 'base' });
    const groups = await Promise.all(projects.map(async p => ({ p,
      items: (await DB.listProducts(p.id)).sort((a, b) => nat(a.partNumber, b.partNumber) || nat(a.description, b.description)) })));
    const frag = h(`<div>
      <p class="desc">Tick the products to delete. Their photos and History go with them. The projects and the Lists stay.</p>
      <div class="sel-bar"><span data-a="count">None selected</span></div>
      ${groups.map(({ p, items }) => `<div class="del-group" data-p="${esc(p.id)}">
        <div class="sel-bar group-head"><h2 class="section">${esc(p.name)}${p.archivedAt ? ' (archived)' : ''}</h2><button type="button" class="link-btn" data-a="grp">Select all</button></div>
        <div class="list">${items.map(it => `
          <label class="card row check-row">
            <input type="checkbox" class="check" value="${esc(it.id)}">
            ${it.photo ? `<img class="thumb" alt="" src="${blobUrl(it.photo)}">` : `<div class="thumb">${ICON.box}</div>`}
            <div class="grow"><div class="t wrap2">${esc(it.partNumber || 'No part number')}</div>
              <div class="s">${esc(it.description || '')}${it.description ? ' · ' : ''}${esc(NU(it.stock, it))} in stock</div></div>
          </label>`).join('')}</div>
      </div>`).join('')}
      <div class="del-bar"><button class="btn out wide" data-a="del" disabled>Delete selected</button></div>
    </div>`);
    const boxes = [...frag.querySelectorAll('.check')];
    const $count = frag.querySelector('[data-a=count]');
    const $del = frag.querySelector('[data-a=del]');
    const picked = () => boxes.filter(b => b.checked).map(b => b.value);
    const update = () => {
      const n = picked().length;
      $count.textContent = n ? `${plural(n, 'product')} selected` : 'None selected';
      $del.disabled = !n;
      $del.textContent = n ? `Delete ${plural(n, 'product')}` : 'Delete selected';
      boxes.forEach(b => b.closest('.check-row').classList.toggle('on', b.checked));
      groupEls.forEach(g => {
        const gb = [...g.querySelectorAll('.check')];
        g.querySelector('[data-a=grp]').textContent = gb.every(b => b.checked) ? 'Clear all' : 'Select all';
      });
    };
    const groupEls = [...frag.querySelectorAll('.del-group')];
    groupEls.forEach(g => {
      g.querySelector('[data-a=grp]').onclick = () => {
        const gb = [...g.querySelectorAll('.check')];
        const on = !gb.every(b => b.checked);
        gb.forEach(b => b.checked = on); update();
      };
    });
    boxes.forEach(b => b.onchange = update);
    $del.onclick = () => deleteItemsSheet(picked());
    return frag;
  }

  async function deleteItemsSheet(ids) {
    if (!ids.length) return;
    const data = await DB.exportAll();
    const drop = new Set(ids);
    const items = data.products.filter(p => drop.has(p.id));
    const pName = Object.fromEntries(data.projects.map(p => [p.id, p.name]));
    const entries = data.movements.filter(m => drop.has(m.productId)).length;
    const photos = items.reduce((a, p) => a + productPhotos(p).length, 0);
    const withStock = items.filter(p => p.stock > 0).length;
    const n = items.length;
    const shown = items.slice(0, 8);
    sheet(`<h3>Delete ${n === 1 ? 'this product' : `these ${n} products`}?</h3>
      <div class="file-list">${shown.map(p => `<div><span class="file-name">${esc(p.partNumber || 'No part number')}</span> · ${esc(pName[p.projectId] || '')}</div>`).join('')}${n > shown.length ? `<div>and ${n - shown.length} more</div>` : ''}</div>
      <p class="desc warn-box">This deletes ${esc(plural(n, 'product'))}${withStock ? ` (${withStock === n ? (n === 1 ? 'it still has' : 'all still have') : `${N(withStock)} still ${withStock === 1 ? 'has' : 'have'}`} stock)` : ''}, ${N(entries)} History ${entries === 1 ? 'entry' : 'entries'} and ${esc(plural(photos, 'photo'))} from this phone. The projects stay. A safety copy is kept, so you can undo this from Settings › Your data.</p>
      <button class="btn wide" data-a="backup">Back up first</button>
      <p class="desc hint">${backupLine()}</p>
      <div class="actions"><button class="btn" data-a="no">Cancel</button><button class="btn out" data-a="ok">Delete</button></div>`,
      (el, close) => {
        el.querySelector('[data-a=no]').onclick = close;
        el.querySelector('[data-a=backup]').onclick = backupNow;
        el.querySelector('[data-a=ok]').onclick = async () => {
          close();
          try { await DB.deleteProducts(ids); }
          catch (e) { console.error(e); toast('Could not delete. Nothing was changed.'); return; }
          go('#/settings/data', true);
          toast(n === 1 ? 'Product deleted' : `${n} products deleted`, [{ label: 'Undo', run: undoRestore }]);
        };
      });
  }

  async function deleteProjectsSheet(ids) {
    if (!ids.length) return;
    const data = await DB.exportAll();
    const drop = new Set(ids);
    const gone = countsOf({
      projects: data.projects.filter(p => drop.has(p.id)),
      products: data.products.filter(p => drop.has(p.projectId)),
      movements: data.movements.filter(m => drop.has(m.projectId)),
    });
    const names = data.projects.filter(p => drop.has(p.id)).map(p => p.name)
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    const n = names.length;
    sheet(`<h3>Delete ${n === 1 ? 'this project' : `these ${n} projects`}?</h3>
      <div class="file-list">${names.map(x => `<div class="file-name">${esc(x)}</div>`).join('')}</div>
      <p class="desc warn-box">This deletes ${esc(countsText(gone))} from this phone. A safety copy is kept, so you can undo this from Settings › Your data.</p>
      <button class="btn wide" data-a="backup">Back up first</button>
      <p class="desc hint">${backupLine()}</p>
      <div class="actions"><button class="btn" data-a="no">Cancel</button><button class="btn out" data-a="ok">Delete</button></div>`,
      (el, close) => {
        el.querySelector('[data-a=no]').onclick = close;
        el.querySelector('[data-a=backup]').onclick = backupNow;
        el.querySelector('[data-a=ok]').onclick = async () => {
          close();
          try { await DB.deleteProjects(ids); }
          catch (e) { console.error(e); toast('Could not delete. Nothing was changed.'); return; }
          go('#/settings/data', true);
          toast(n === 1 ? 'Project deleted' : `${n} projects deleted`, [{ label: 'Undo', run: undoRestore }]);
        };
      });
  }

  async function deleteAllSheet() {
    const cur = countsOf(await DB.exportAll());
    if (!cur.projects && !cur.products && !cur.entries) { toast('There is no data to delete'); return; }
    sheet(`<h3>Delete all data?</h3>
      <p class="desc warn-box"><b>Everything on this phone will be erased:</b> ${esc(countsText(cur))}. Your team members, the units you added and your settings stay. A safety copy is kept, so you can undo this from Settings › Your data.</p>
      <button class="btn wide" data-a="backup">Back up first</button>
      <p class="desc hint">${backupLine()}</p>
      <form>
        <label class="desc" for="wipe-word">Type <b>DELETE</b> to confirm</label>
        <input class="input" id="wipe-word" name="v" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="done">
        <div class="actions"><button type="button" class="btn" data-a="no">Cancel</button><button class="btn out" data-a="ok" disabled>Delete all</button></div>
      </form>`,
      (el, close) => {
        const f = el.querySelector('form');
        const ok = el.querySelector('[data-a=ok]');
        const typed = () => f.elements.v.value.trim().toUpperCase() === 'DELETE';
        f.elements.v.oninput = () => { ok.disabled = !typed(); };
        el.querySelector('[data-a=no]').onclick = close;
        el.querySelector('[data-a=backup]').onclick = backupNow;
        f.onsubmit = async (e) => {
          e.preventDefault();
          if (!typed()) return;
          close();
          try { await DB.deleteAll(); }
          catch (e2) { console.error(e2); toast('Could not delete. Nothing was changed.'); return; }
          go('#/');
          toast('All data deleted', [{ label: 'Undo', run: undoRestore }]);
        };
      });
  }

  // CSV: opens in Excel, Google Sheets or Numbers. UTF-8 with a BOM so Excel reads
  // accents correctly. Text starting with = + - @ gets a leading ' so spreadsheets
  // don't treat it as a formula.
  const csvCell = (v) => {
    if (v == null) return '';
    if (typeof v === 'number') return String(DB.q2(v));
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csvFile = (name, rows) => new File(['﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'], name, { type: 'text/csv' });
  const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const orName = (n) => n || NOT_SET;
  const kindWord = moveLabel;

  async function makeCsvFiles(projectId, which) {
    const data = await DB.exportAll();
    const projects = data.projects.filter(p => !projectId || p.id === projectId);
    const pName = Object.fromEntries(projects.map(p => [p.id, p.name]));
    const nat = (a, b) => (a || '').localeCompare(b || '', undefined, { numeric: true, sensitivity: 'base' });
    const products = data.products.filter(p => pName[p.projectId] != null)
      .sort((a, b) => nat(pName[a.projectId], pName[b.projectId]) || nat(a.partNumber, b.partNumber) || nat(a.description, b.description));
    const byProduct = {};
    for (const m of data.movements) (byProduct[m.productId] ||= []).push(m);
    const tag = projectId ? pName[projectId] : 'All projects';
    const files = [];

    if (which !== 'history') {
      const rows = [['Project', 'Part number', 'Description', 'Unit', 'Storage Location', 'Product Owner', 'Quantity', 'Product total', 'Low-stock warning at', 'Low', 'How many in one box']];
      for (const p of products) {
        const moves = byProduct[p.id] || [];
        const total = DB.q2(moves.reduce((a, m) => a + m.delta, 0));
        const low = DB.isLow({ ...p, stock: total }) ? 'Yes' : '';
        const buckets = DB.bucketsOf(moves).filter(b => b.qty !== 0);
        const base = [pName[p.projectId], p.partNumber || '', p.description || '', unitOf(p).one];
        const tail = [total, p.lowStockAt ?? '', low, unitOf(p).pack ? p.perUnit ?? '' : ''];
        if (!buckets.length) rows.push([...base, '', '', 0, ...tail]);
        for (const b of buckets) rows.push([...base, orName(b.location), orName(b.owner), b.qty, ...tail]);
      }
      files.push(csvFile(`${reportFileName('Stock list', tag, toDateInput())}.csv`, rows));
    }
    if (which !== 'stock') {
      const rows = [['Date', 'Time', 'Project', 'Part number', 'Description', 'Unit', 'Type', 'Quantity', 'Storage Location', 'Product Owner', 'Moved to Storage Location', 'Moved to Product Owner', 'Team Member', 'Product total after', 'Note', 'Edited']];
      const all = [];
      for (const p of products) {
        let run = 0;
        for (const m of DB.sortMoves(byProduct[p.id] || [])) { run = DB.q2(run + m.delta); all.push({ m, p, after: run }); }
      }
      for (const { m, p, after } of DB.sortMoves(all, { get: x => x.m })) {
        const d = new Date(m.at);
        rows.push([toDateInput(d), m.dateOnly ? '' : hhmm(d), pName[p.projectId], p.partNumber || '', p.description || '', unitOf(p).one,
          kindWord(m), ...csvMove(m), orName(m.person), after, m.note || '', m.edits?.length ? 'Yes' : '']);
      }
      files.push(csvFile(`${reportFileName('History', tag, toDateInput())}.csv`, rows));
    }
    return { files, products: products.length };
  }

  async function exportSheet(projectId = '') {
    const projects = await DB.listProjects();
    if (!projects.length) { toast('No projects to export yet'); return; }
    sheet(`<h3>Export to spreadsheet</h3>
      <p class="desc">Makes CSV files that open in Excel, Google Sheets or Numbers.</p>
      <form>
        <label class="field"><span>Project</span>
          <select class="input" name="proj">
            <option value="">${projects.some(p => p.archivedAt) ? 'All projects (with archived)' : 'All projects'}</option>
            ${projOptionsHtml(projects, projectId)}
          </select></label>
        <div class="field"><span>What to export</span>
          <label class="radio"><input type="radio" name="which" value="both" checked><span><b>Stock and History</b> (2 files)</span></label>
          <label class="radio"><input type="radio" name="which" value="stock"><span><b>Stock list</b>: what's in stock now, one row per storage location and product owner</span></label>
          <label class="radio"><input type="radio" name="which" value="history"><span><b>History</b>: every add, remove, move and count, with notes</span></label>
        </div>
        <div class="actions"><button type="button" class="btn" data-a="no">Cancel</button><button class="btn primary">Create</button></div>
      </form>`,
      (el, close) => {
        el.querySelector('[data-a=no]').onclick = close;
        const f = el.querySelector('form');
        f.onsubmit = async (e) => {
          e.preventDefault();
          let made;
          try { made = await makeCsvFiles(f.elements.proj.value, f.elements.which.value); }
          catch (err) { console.error(err); toast('Could not make the file'); return; }
          const pn = projects.find(p => p.id === f.elements.proj.value)?.name;
          fileReadySheet(made.files, {
            title: made.files.length > 1 ? 'Files ready' : 'File ready',
            desc: `${esc(pn || 'All projects')}: ${plural(made.products, 'product')}.`,
            onSent: (how) => toast(how === 'saved' ? 'Saved to Downloads' : 'Shared'),
          });
        };
      });
  }

  // ---------- reports (1.6) ----------
  // A report covers a date range (inclusive, by the phone's local date) for one project
  // or all, optionally narrowed to one location, owner, person or product. Each entry is
  // split into "legs" per place: a move is a leg out of one place and a leg into another,
  // so totals per location/owner come out right. Start = stock before the first day,
  // End = stock at the end of the last day (for the places picked).
  const ALL = '__all';
  const PERIODS = [
    ['asof', 'As of a day'], ['week', 'This week'], ['lastweek', 'Last week'], ['2weeks', 'Last 2 weeks'], ['month', 'This month'],
    ['lastmonth', 'Last month'], ['3months', 'Last 3 months'], ['whole', 'Whole project'], ['custom', 'Custom'],
  ];
  // 1.17: what's in the report. Each section has a checkbox; the big report buttons
  // (presets) tick a set of boxes and pick dates. Changing a box makes it a custom report.
  const REP_SECTIONS = [
    ['reorder', 'Reorder list', 'Products at or below their low-stock warning right now, or at the end of the As of day', 'simple'],
    ['totals', 'Totals', 'Total added, used and in stock', 'simple'],
    ['stock', 'Stock on hand', 'One row per product, with the columns you tick below', 'simple'],
    ['colAdded', 'Added', 'How many were added in these dates', 'simple', 'stock'],
    ['colUsed', 'Used', 'How many were used in these dates', 'simple', 'stock'],
    ['colEnd', 'In stock', 'How many we have at the end of these dates', 'simple', 'stock'],
    ['colLow', 'Low-stock level', 'The number each product warns at (Low at)', 'simple', 'stock'],
    ['colLeft', 'Left before low', 'How many are left before the warning: in stock minus Low at', 'simple', 'stock'],
    ['sortLow', 'Closest to low first', 'Put the products nearest their warning at the top. Otherwise in part-number order', 'simple', 'stock'],
    ['locs', 'Show storage locations', 'Where each product is kept', 'simple', 'stock'],
    ['monthly', 'Used each month', 'One column per month, with a total', 'simple'],
    ['byProd', 'By product', 'Start, added, used and end for each product, and when it was last used', 'details'],
    ['byLoc', 'By storage location', '', 'details'],
    ['byOwn', 'By product owner', '', 'details'],
    ['byWho', 'By team member', 'Who added and who used', 'details'],
    ['byNote', 'By note', '', 'details'],
    ['entries', 'Every entry', 'Each add, remove and move: what, when, who and the note', 'details'],
  ];
  const ALL_SECS = REP_SECTIONS.map(x => x[0]);
  // 1.20 As of a day: stock on one day. These need a date range, so they're off in that mode.
  // Build 39: the parts about low stock, left out while low-stock warnings are off in Settings
  const LOW_SECS = ['reorder', 'colLow', 'colLeft', 'sortLow'];
  const noLowSecs = (secs) => DB.warnOn() ? secs : { ...secs, ...Object.fromEntries(LOW_SECS.map(k => [k, false])) };
  const ASOF_OFF = ['totals', 'colAdded', 'colUsed', 'monthly', 'byProd', 'byLoc', 'byOwn', 'byWho', 'byNote', 'entries'];
  const secSet = (...keys) => Object.fromEntries(ALL_SECS.map(k => [k, keys.includes(k)]));
  const PRESETS = [
    { key: 'stock', icon: '📦', name: 'Stock & reorder', desc: 'How many we have and what to reorder', title: 'Stock & reorder report', period: 'asof', secs: secSet('reorder', 'totals', 'stock', 'colEnd', 'colLow', 'colLeft') },
    { key: 'monthly', icon: '📅', name: 'Monthly use', desc: 'How much was used each month', title: 'Monthly use report', period: '3months', secs: secSet('totals', 'monthly') },
    { key: 'total', icon: '🏁', name: 'Project total', desc: 'Everything used from start to end', title: 'Project total report', period: 'whole', secs: secSet('totals', 'stock', 'colAdded', 'colUsed', 'colEnd', 'monthly') },
    { key: 'detail', icon: '🔍', name: 'Detailed report', desc: 'Who added or took what, and when', title: 'Detailed report', period: null, secs: secSet(...ALL_SECS) },
  ];
  const repState = (() => {
    let saved = {};
    try { saved = JSON.parse(ls.get('report') || ss.get('report')) || {}; } catch {}  // 1.17: kept between visits
    const st = { proj: '', period: '2weeks', from: '', to: '', loc: ALL, own: ALL, who: ALL, prod: ALL, preset: 'stock', ...saved };
    // reports saved before 1.17 have no section boxes: start them on Stock & reorder
    if (!st.secs) { st.preset = 'stock'; st.secs = { ...PRESETS[0].secs }; st.period = PRESETS[0].period; st.asof = ''; }  // 1.28: first visit starts on As of today, like tapping the button
    // 1.18: Stock on hand columns. Reports saved by 1.17 showed all three.
    if (!('colEnd' in st.secs)) st.secs.colAdded = st.secs.colUsed = st.secs.colEnd = true;
    // 1.20: Stock & reorder now also shows Low at and Left before low
    // and starts on As of today
    if (!('colLow' in st.secs) && st.preset === 'stock') { st.secs.colLow = st.secs.colLeft = true; st.period = 'asof'; st.asof = ''; }
    for (const k of ALL_SECS) st.secs[k] = !!st.secs[k];
    if (st.period === '30') st.period = 'month';
    return st;
  })();
  const saveRep = () => ls.set('report', JSON.stringify(repState));

  function periodRange(key) {
    const t = new Date(); t.setHours(12, 0, 0, 0);
    const day = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
    const monday = day(t, -((t.getDay() + 6) % 7));
    switch (key) {
      case 'asof': return [toDateInput(t), toDateInput(t)];
      case 'week': return [toDateInput(monday), toDateInput(t)];
      case 'lastweek': return [toDateInput(day(monday, -7)), toDateInput(day(monday, -1))];
      case 'lastmonth': return [toDateInput(new Date(t.getFullYear(), t.getMonth() - 1, 1, 12)), toDateInput(new Date(t.getFullYear(), t.getMonth(), 0, 12))];
      case '30': return [toDateInput(day(t, -29)), toDateInput(t)];
      case '2weeks': return [toDateInput(day(t, -13)), toDateInput(t)];
      case '3months': return [toDateInput(new Date(t.getFullYear(), t.getMonth() - 2, 1, 12)), toDateInput(t)];
      default: return [toDateInput(new Date(t.getFullYear(), t.getMonth(), 1, 12)), toDateInput(t)];
    }
  }
  const fmtDay = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

  const legsOf = (m) => m.kind === 'move'
    ? [{ l: m.location || '', o: m.owner || '', q: -m.qty, type: 'moveOut' }, { l: m.toLocation || '', o: m.toOwner || '', q: m.qty, type: 'moveIn' }]
    : isXfer(m) ? [{ l: m.location || '', o: m.owner || '', q: m.delta, type: m.kind === 'xout' ? 'moveOut' : 'moveIn' }]   // 1.30: not added or used
    : [{ l: m.location || '', o: m.owner || '', q: m.delta, type: m.kind === 'count' ? 'count' : m.delta > 0 ? 'in' : 'out' }];
  // build 38: xIn / xOut = the part of movedIn / movedOut that came from or went to another project
  const newAcc = () => ({ start: 0, added: 0, used: 0, count: 0, movedIn: 0, movedOut: 0, xIn: 0, xOut: 0, end: 0, entries: 0, lastUsed: null, _e: new Set() });
  function addLeg(a, leg, m) {
    if (leg.type === 'in') a.added = DB.q2(a.added + leg.q);
    else if (leg.type === 'out') { a.used = DB.q2(a.used - leg.q); if (!a.lastUsed || m.at > a.lastUsed.at) a.lastUsed = m; }
    else if (leg.type === 'count') a.count = DB.q2(a.count + leg.q);
    else if (leg.type === 'moveIn') { a.movedIn = DB.q2(a.movedIn + leg.q); if (isXfer(m)) a.xIn = DB.q2(a.xIn + leg.q); }
    else { a.movedOut = DB.q2(a.movedOut - leg.q); if (isXfer(m)) a.xOut = DB.q2(a.xOut - leg.q); }
    a._e.add(m.id); a.entries = a._e.size;
  }

  /** Builds the report from all data. Returns everything the screen and the CSV need. */
  async function buildReport(st) {
    const data = await DB.exportAll();
    const nat = (a, b) => (a || '').localeCompare(b || '', undefined, { numeric: true, sensitivity: 'base' });
    // 1.31: All projects leaves archived projects out; pick one to report on it
    const projects = data.projects.filter(p => st.proj ? p.id === st.proj : !p.archivedAt);
    const pName = Object.fromEntries(projects.map(p => [p.id, p.name]));
    const allProducts = data.products.filter(p => pName[p.projectId] != null)
      .sort((a, b) => nat(pName[a.projectId], pName[b.projectId]) || nat(a.partNumber, b.partNumber) || nat(a.description, b.description));
    // product filter: one product id, or (1.11, all projects) a part number across projects
    const products = allProducts.filter(p => st.prod === ALL || p.id === st.prod || invKey(p) === st.prod);
    const pById = Object.fromEntries(products.map(p => [p.id, p]));
    const moves = DB.sortMoves(data.movements.filter(m => pById[m.productId]));
    // pick lists for the filters, from the projects in scope and their entries
    const lists = { locations: new Set(), owners: new Set(), people: new Set(data.people || []) };
    for (const p of projects) { (p.locations || []).forEach(n => lists.locations.add(n)); (p.owners || []).forEach(n => lists.owners.add(n)); }
    for (const m of data.movements) if (pName[m.projectId] != null) {
      for (const g of legsOf(m)) { lists.locations.add(g.l); lists.owners.add(g.o); }
      lists.people.add(m.person || '');
    }

    // 1.17 Whole project: from the project's first entry (or all projects' first entry)
    if (st.period === 'whole') {
      let first = '';
      for (const m of data.movements) if (pName[m.projectId] != null) { const d = toDateInput(new Date(m.at)); if (!first || d < first) first = d; }
      st.from = first && first < st.to ? first : st.to;
    }
    const { from, to } = st;
    const many = !st.proj;
    // 1.20: each product's whole stock at the end of the last day (all places), so Low and
    // the Reorder list follow the picked day. Today or later = the stock right now.
    const pastDay = to < toDateInput();
    const dayStock = new Map();
    if (pastDay) for (const m of data.movements) if (pName[m.projectId] != null && toDateInput(new Date(m.at)) <= to) dayStock.set(m.productId, DB.q2((dayStock.get(m.productId) || 0) + (m.delta || 0)));
    const stockOn = (p) => pastDay ? (dayStock.get(p.id) || 0) : p.stock;
    const lowOn = (p) => DB.warns(p) && stockOn(p) <= p.lowStockAt;   // build 39: not when switched off
    const keyOf = (p) => many ? invKey(p) : p.id;
    // months in the range, as 'YYYY-MM', for Used each month
    const months = [];
    for (let y = +from.slice(0, 4), mo = +from.slice(5, 7); `${y}-${String(mo).padStart(2, '0')}` <= to.slice(0, 7); mo === 12 ? (y++, mo = 1) : mo++) {
      months.push(`${y}-${String(mo).padStart(2, '0')}`);
      if (months.length > 240) break;
    }
    const monthly = new Map();   // product key -> Map(month -> used)
    const placeOk = (g) => (st.loc === ALL || g.l === st.loc) && (st.own === ALL || g.o === st.own);
    const whoOk = (m) => st.who === ALL || (m.person || '') === st.who;
    const total = newAcc(), byProd = new Map(), byLoc = new Map(), byOwn = new Map(), byWho = new Map(), byNote = new Map();
    const acc = (map, k) => { if (!map.has(k)) map.set(k, newAcc()); return map.get(k); };
    const entries = [];
    const hand = new Map();      // productId -> Map(place -> qty) at the end date (1.11)
    for (const m of moves) {
      const d = toDateInput(new Date(m.at));
      if (d > to) continue;
      const legs = legsOf(m).filter(placeOk);
      if (!legs.length) continue;
      const inRange = d >= from && whoOk(m);
      for (const g of legs) {
        if (!hand.has(m.productId)) hand.set(m.productId, new Map());
        const hk = `${g.l}\u0000${g.o}`, hm = hand.get(m.productId);
        hm.set(hk, DB.q2((hm.get(hk) || 0) + g.q));
        const targets = [total, acc(byProd, m.productId), acc(byLoc, g.l), acc(byOwn, g.o)];
        for (const a of targets) { a.end = DB.q2(a.end + g.q); if (d < from) a.start = DB.q2(a.start + g.q); }
        if (!inRange) continue;
        for (const a of targets) addLeg(a, g, m);
        addLeg(acc(byWho, m.person || ''), g, m);
        if (m.note) addLeg(acc(byNote, m.note.trim()), g, m);
        if (g.type === 'out') {
          const k = keyOf(pById[m.productId]);
          if (!monthly.has(k)) monthly.set(k, new Map());
          const mm = monthly.get(k), ym = d.slice(0, 7);
          mm.set(ym, DB.q2((mm.get(ym) || 0) - g.q));
        }
      }
      if (inRange) entries.push(m);
    }
    // keep rows that had activity, or hold stock (unless a person filter is on)
    const keep = (a) => a.entries > 0 || (st.who === ALL && (a.start || a.end));
    const sortNames = (map) => [...map].filter(([, a]) => keep(a)).sort((x, y) => (x[0] === '') - (y[0] === '') || nat(x[0], y[0]));
    // Stock on hand (1.11): per part number, then per project, then per place, like the product pages
    const onHand = new Map();
    for (const p of products) {
      const places = [...(hand.get(p.id) || [])].filter(([, q]) => q).map(([k, qty]) => { const [location, owner] = k.split('\u0000'); return { location, owner, qty }; });
      if (!places.length) continue;
      const k = invKey(p);
      if (!onHand.has(k)) onHand.set(k, { key: k, product: p, total: 0, rows: [] });
      const o = onHand.get(k), qty = DB.q2(places.reduce((a, b) => a + b.qty, 0));
      o.total = DB.q2(o.total + qty);
      o.rows.push({ product: p, project: pName[p.projectId], qty, places });
    }
    // 1.17 simple tables, in part-number order. In All projects, the same part number in
    // different projects is one row (like the Inventory tab), with each project listed.
    const pnSort = (a, b) => nat(a.partNumber || a.description, b.partNumber || b.description) || nat(pName[a.projectId], pName[b.projectId]);
    const simple = new Map();
    for (const p of [...products].sort(pnSort)) {
      const a = byProd.get(p.id);
      if (!a || !keep(a)) continue;
      const k = keyOf(p);
      if (!simple.has(k)) simple.set(k, { key: k, product: p, added: 0, used: 0, end: 0, count: 0, xIn: 0, xOut: 0, low: false, projects: [], places: new Map(), copies: 0, levels: [] });
      const o = simple.get(k);
      o.added = DB.q2(o.added + a.added); o.used = DB.q2(o.used + a.used); o.end = DB.q2(o.end + a.end); o.copies++;
      o.count = DB.q2(o.count + a.count); o.xIn = DB.q2(o.xIn + a.xIn); o.xOut = DB.q2(o.xOut + a.xOut);   // build 38
      if (lowOn(p)) o.low = true;
      const lv = DB.warns(p) ? p.lowStockAt : null;
      if (a.end || lowOn(p) || lv != null) o.projects.push([pName[p.projectId], a.end, lowOn(p), lv]);
      if (lv != null) o.levels.push({ end: a.end, level: lv });
      for (const [hk, q] of hand.get(p.id) || []) { const l = hk.split('\u0000')[0]; if (q) o.places.set(l, DB.q2((o.places.get(l) || 0) + q)); }
    }
    // 1.20: Low at and Left before low. One copy: its number. Several projects: Low at is
    // listed per project, and Left before low is the closest one (smallest).
    for (const o of simple.values()) {
      o.lowAt = o.copies === 1 && o.levels.length ? o.levels[0].level : null;
      o.left = o.levels.length ? DB.q2(Math.min(...o.levels.map(x => x.end - x.level))) : null;
    }
    if (st.secs?.sortLow && DB.warnOn()) {
      const ordered = [...simple.values()].sort((a, b) => (a.left == null) - (b.left == null) || (a.left ?? 0) - (b.left ?? 0));
      simple.clear(); for (const o of ordered) simple.set(o.key, o);   // stable sort keeps part-number order within ties
    }
    const used = [...monthly].map(([k, mm]) => {
      const p = products.find(x => keyOf(x) === k);
      return { key: k, product: p, months: mm, total: DB.q2([...mm.values()].reduce((x, y) => x + y, 0)) };
    }).filter(x => x.total).sort((a, b) => pnSort(a.product, b.product));
    // Reorder list: low right now (current stock), one row per project
    const reorder = allProducts.filter(p => lowOn(p) && (st.prod === ALL || p.id === st.prod || invKey(p) === st.prod)).sort(pnSort)
      .map(p => ({ ...p, stock: stockOn(p) }));
    return {
      months, simple: [...simple.values()], used, reorder, pastDay,
      onHand: [...onHand.values()].sort((a, b) => nat(a.product.partNumber || a.product.description, b.product.partNumber || b.product.description)),
      pName, pById, products, allProducts, lists, entries: entries.reverse(), total,
      byProd: products.filter(p => byProd.has(p.id) && keep(byProd.get(p.id))).sort(pnSort).map(p => [p, byProd.get(p.id)]),
      byLoc: sortNames(byLoc), byOwn: sortNames(byOwn),
      byWho: [...byWho].filter(([, a]) => a.entries).sort((x, y) => (x[0] === '') - (y[0] === '') || nat(x[0], y[0])),
      byNote: [...byNote].sort((x, y) => (y[1].used - x[1].used) || (y[1].added - x[1].added) || nat(x[0], y[0])),
    };
  }

  const nEntries = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
  const numCell = (lbl, n, cls = '') => `<div class="${cls}"><span>${lbl}</span><b>${N(n)}</b></div>`;
  const plusN = (n) => n ? `+${N(n)}` : '0';
  const minusN = (n) => n ? `−${N(n)}` : '0';
  /** Count corrections and moves under the numbers. split: show moves in and out
   *  separately (locations and owners); otherwise a move inside the group is one line. */
  function extrasHtml(a, split = false) {
    const x = [];
    if (a.count) x.push(`Count corrections ${signed(a.count)}`);
    if (!split && a.movedIn && a.movedIn === a.movedOut) x.push(`Moved ${N(a.movedIn)} between places`);
    else {
      if (a.movedIn) x.push(`Moved in ${N(a.movedIn)}`);
      if (a.movedOut) x.push(`Moved out ${N(a.movedOut)}`);
    }
    return x.length ? `<div class="rg-extra">${x.join(' · ')}</div>` : '';
  }
  function groupHtml(name, a, { showStock, sub = '', last = false, split = false }) {
    return `<div class="card rgroup">
      <div class="rg-name">${name}</div>${sub ? `<div class="rg-sub">${sub}</div>` : ''}
      <div class="rnums ${showStock ? '' : 'two'}">
        ${showStock ? numCell('Start', a.start) : ''}
        ${numCell('Added', plusN(a.added), a.added ? 'in' : '')}
        ${numCell('Used', minusN(a.used), a.used ? 'out' : '')}
        ${showStock ? numCell('End', a.end) : ''}
      </div>
      ${extrasHtml(a, split)}
      ${last && a.lastUsed ? `<div class="rg-extra">Last used ${esc(fmtWhen(a.lastUsed.at, a.lastUsed.dateOnly))}</div>` : ''}
    </div>`;
  }

  const setPreview = (on) => { document.documentElement.classList.toggle('previewing', on); pump(); };

  async function viewReports() {
    setChrome({ title: 'Reports' });
    const projects = await DB.listProjects();
    if (!projects.length) return h(`<div class="empty"><b>Nothing to report yet</b>Create a project and add some stock first.</div>`);
    const st = repState;
    if (st.proj && !projects.some(p => p.id === st.proj)) st.proj = '';
    if (st.period === 'asof') st.from = st.to = st.asof && st.asof < toDateInput() ? st.asof : toDateInput();   // '' = follow today
    else if (st.period !== 'custom' || !st.from || !st.to) [st.from, st.to] = periodRange(st.period === 'custom' ? 'month' : st.period);
    if (st.from > st.to) [st.from, st.to] = [st.to, st.from];
    const asOf = st.period === 'asof';
    let r = await buildReport(st);
    // a filter whose name no longer exists in this scope goes back to All
    let reset = false;
    for (const [k, list] of [['loc', r.lists.locations], ['own', r.lists.owners], ['who', r.lists.people]]) if (st[k] !== ALL && !list.has(st[k])) { st[k] = ALL; reset = true; }
    if (st.prod !== ALL && !st.proj && r.pById[st.prod]) { st.prod = invKey(r.pById[st.prod]); reset = true; }
    if (st.prod !== ALL && st.proj && !r.pById[st.prod] && r.products.length === 1) { st.prod = r.products[0].id; reset = true; }
    if (st.prod !== ALL && !r.allProducts.some(p => p.id === st.prod || invKey(p) === st.prod)) { st.prod = ALL; reset = true; }
    if (reset) r = await buildReport(st);
    saveRep();

    const nat = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    const opts = (set, cur) => [...set].sort((a, b) => (a === '') - (b === '') || nat(a, b))
      .map(n => `<option value="${esc(n)}" ${cur === n ? 'selected' : ''}>${esc(n || NOT_SET)}</option>`).join('');
    const sel = (name, label, inner, cur) => `<label class="field"><span>${label}</span>
      <select class="input" name="${name}"><option value="${ALL}" ${cur === ALL ? 'selected' : ''}>All</option>${inner}</select></label>`;
    const projLabel = st.proj ? r.pName[st.proj] : 'All projects';
    const filterBits = [
      st.loc !== ALL && `Storage Location: ${st.loc || NOT_SET}`, st.own !== ALL && `Product Owner: ${st.own || NOT_SET}`,
      st.who !== ALL && `Team Member: ${st.who || NOT_SET}`, st.prod !== ALL && `Product: ${productName(r.products[0] || {})}`,
    ].filter(Boolean);
    const showStock = st.who === ALL;
    const t = r.total;
    const many = !st.proj;
    const prodName = (p) => `${esc(productName(p))}${p.partNumber && p.description ? ` <span class="muted">${esc(p.description)}</span>` : ''}`;

    const secs = noLowSecs(asOf ? { ...st.secs, ...Object.fromEntries(ASOF_OFF.map(k => [k, false])) } : st.secs);
    const dateLbl = asOf ? `Stock as of ${fmtDay(st.to)}` : `${fmtDay(st.from)} to ${fmtDay(st.to)}`;
    const preset = PRESETS.find(x => x.key === st.preset);
    const repTitle = preset ? preset.title : 'Inventory report';
    const TOP_SECS = REP_SECTIONS.filter(x => !x[4] && (DB.warnOn() || !LOW_SECS.includes(x[0]))).map(x => x[0]);   // sections, not their options
    const nOn = TOP_SECS.filter(k => secs[k]).length;
    const onNames = REP_SECTIONS.filter(x => secs[x[0]] && !x[4]).map(x => x[1]);
    const nOff = asOf ? TOP_SECS.filter(k => st.secs[k] && ASOF_OFF.includes(k)).length : 0;
    const monName = (ym, long) => new Date(`${ym}-15T12:00:00`).toLocaleDateString([], { month: long ? 'long' : 'short', ...(r.months[0].slice(0, 4) !== r.months[r.months.length - 1].slice(0, 4) ? { year: '2-digit' } : {}) });
    const pCell = (p, sub = '') => `<td><div class="rp-pn">${esc(p.partNumber || p.description || 'Untitled')}</div>${p.partNumber && p.description ? `<div class="rp-ds">${esc(p.description)}</div>` : ''}${unitLineHtml(p)}${sub}</td>`;
    const anyData = t.entries || r.simple.length;

    const reorderHtml = () => `<h2 class="section">⚠ Reorder list (${r.reorder.length})</h2>
      ${r.reorder.length ? `<div class="lowbox"><table class="stbl">
        <thead><tr><th>Product</th><th class="n">In stock</th><th class="n">Low at</th></tr></thead>
        <tbody>${r.reorder.map(p => `<tr class="tap" data-go="#/i/${p.id}">${pCell(p, many ? `<div class="rp-ds">${esc(r.pName[p.projectId])}</div>` : '')}<td class="n warn">${N(p.stock)}</td><td class="n">${N(p.lowStockAt)}</td></tr>`).join('')}</tbody></table></div>`
        : `<div class="card banner">Nothing ${r.pastDay ? `was running low at the end of ${esc(fmtDay(st.to))}` : 'is running low right now'}.</div>`}`;
    // 1.33: totals across products mix units (boxes + feet) when the products differ
    const mixedUnits = new Set([...r.simple.map(o => o.product), ...r.used.map(u => u.product)].map(p => unitOf(p).key)).size > 1;
    const totalsHtml = () => `<h2 class="section">Totals</h2>
      <div class="big3 ${showStock ? '' : 'two'}">
        <div><b class="${t.added ? 'in-txt' : ''}">${plusN(t.added)}</b><span>Added</span></div>
        <div><b class="${t.used ? 'out-txt' : ''}">${minusN(t.used)}</b><span>Used</span></div>
        ${showStock ? `<div><b>${N(t.end)}</b><span>In stock</span></div>` : ''}
      </div>
      ${(() => {   // build 38: moves to and from other projects too, so the totals add up
        const x = [t.count ? `Count corrections ${signed(t.count)}` : ''];
        if (!many || t.xIn !== t.xOut) x.push(t.xOut ? `Moved to other projects −${N(t.xOut)}` : '', t.xIn ? `Moved from other projects +${N(t.xIn)}` : '');
        const txt = x.filter(Boolean).join(' · ');
        return txt ? `<div class="rg-extra">${txt}</div>` : '';
      })()}
      ${mixedUnits ? `<p class="hint">These add up every product's numbers, whatever its unit (boxes, feet…). See each product below for its own unit.</p>` : ''}
      ${showStock ? '' : `<p class="hint">In stock is left out while a team member is picked, because stock isn't owned by a team member.</p>`}`;
    // 1.18: the Added, Used and In stock columns each have a checkbox
    const cA = secs.colAdded, cU = secs.colUsed, cE = secs.colEnd && showStock;
    const cL = secs.colLow, cR = secs.colLeft && showStock;   // 1.20
    const leftTxt = (n) => n == null ? '–' : n > 0 ? `+${N(n)}` : n < 0 ? `−${N(-n)}` : '0';
    const stockHtml = () => `<h2 class="section">Stock on hand</h2>
      ${r.simple.length ? `<div class="card tcard"><table class="stbl soh">
        <tbody>${r.simple.map(o => {
          const sub = [
            many && (cE || cL || cR) && o.projects.length ? `<div class="loc">${o.projects.map(([n, q, lo, lv]) => `${esc(n)}: ${lo ? `<b class="warn">${N(q)} ⚠</b>` : N(q)}${(cL || cR) && lv != null ? ` (low at ${N(lv)})` : ''}`).join(' · ')}</div>` : '',
            secs.locs && o.places.size ? `<div class="loc">📍 ${[...o.places].sort((a, b) => (a[0] === '') - (b[0] === '') || nat(a[0], b[0])).map(([l, q]) => `${esc(l || NOT_SET)}: ${N(q)}`).join(' · ')}</div>` : '',
          ].join('');
          // 1.28: the product on top, then each number on its own labelled line under it,
          // so a long list never needs the column titles at the top. Tap a product to open it.
          const goTo = o.copies > 1 || many ? `#/inventory/${encodeURIComponent(invKey(o.product))}` : `#/i/${o.product.id}`;
          const line = (label, val, cls = '') => `<div class="kv"><span>${label}</span><b class="${cls}">${val}</b></div>`;
          const u = (n) => esc(NU(n, o.product));   // 1.33: "14 boxes"
          // build 38: count corrections and moves to or from other projects, so the lines add up
          // (in All projects a move between two of the projects is inside the report: left out)
          const xShow = !many || o.xIn !== o.xOut;
          const lines = [
            cA ? line('Added', u(o.added)) : '',
            cU ? line('Used', u(o.used)) : '',
            (cA || cU) && xShow && o.xOut ? line('Moved to other projects', `−${u(o.xOut)}`) : '',
            (cA || cU) && xShow && o.xIn ? line('Moved from other projects', `+${u(o.xIn)}`) : '',
            (cA || cU) && o.count ? line('Count corrections', `${o.count > 0 ? '+' : '−'}${u(Math.abs(o.count))}`) : '',
            cE ? line('In stock', `${u(o.end)}${o.low && !many ? ' ⚠' : ''}`, o.low && !many ? 'warn' : '') : '',
            cL ? line('Low at', o.lowAt != null ? u(o.lowAt) : o.levels.length ? 'set in each project' : '–') : '',
            cR ? line('Left before low', leftTxt(o.left), o.left != null && o.left <= 0 ? 'warn' : '') : '',
          ].join('');
          return `<tr class="tap" data-go="${goTo}">${pCell(o.product, sub + (lines ? `<div class="kvs">${lines}</div>` : ''))}</tr>`;
        }).join('')}</tbody></table></div>
        ${(() => {   // 1.28: each meaning on its own line
          const notes = [
            cE && r.simple.some(o => o.low) ? `<b>⚠</b> = at or below its low-stock warning${many ? ' in that project' : ''}.` : '',
            cL ? '<b>Low at</b> = the low-stock warning number.' : '',
            cL && r.simple.some(o => o.lowAt == null && o.levels.length) ? '<b>set in each project</b> = the projects have different warning numbers, shown under the product name.' : '',
            cR ? `<b>Left before low</b> = in stock minus Low at${many ? ', for the project closest to its warning' : ''}. 0 or less is in red.` : '',
            cL || cR ? '<b>–</b> = no warning set.' : '',
          ].filter(Boolean);
          return notes.length ? `<ul class="hint key-list">${notes.map(n => `<li>${n}</li>`).join('')}</ul>` : '';
        })()}`
        : `<div class="card banner">Nothing was added, used or in stock for these dates.</div>`}`;
    const monthlyHtml = () => {
      if (!r.used.length) return `<h2 class="section">Used each month</h2><div class="card banner">Nothing was used in these dates.</div>`;
      const chunks = [];
      for (let i = 0; i < r.months.length; i += 4) chunks.push(r.months.slice(i, i + 4));   // 4 months per table fits a phone
      const sumM = (ym) => N(DB.q2(r.used.reduce((a, u) => a + (u.months.get(ym) || 0), 0)));
      const grand = N(DB.q2(r.used.reduce((a, u) => a + u.total, 0)));
      const oneUnit = new Set(r.used.map(u => unitOf(u.product).key)).size === 1;   // 1.33
      return `<h2 class="section">Used each month</h2>${chunks.map((ms, ci) => {
        const last = ci === chunks.length - 1;
        return `<div class="card tcard mtbl"><table class="stbl">
          <thead><tr><th>Product</th>${ms.map(ym => `<th class="n">${esc(monName(ym))}</th>`).join('')}${last ? '<th class="n">Total</th>' : ''}</tr></thead>
          <tbody>${r.used.map(u => `<tr>${pCell(u.product)}${ms.map(ym => `<td class="n ${u.months.get(ym) ? '' : 'zero'}">${N(u.months.get(ym) || 0)}</td>`).join('')}${last ? `<td class="n">${N(u.total)}</td>` : ''}</tr>`).join('')}
          ${oneUnit && r.used.length > 1 ? `<tr class="tot"><td>All products</td>${ms.map(ym => `<td class="n">${sumM(ym)}</td>`).join('')}${last ? `<td class="n">${grand}</td>` : ''}</tr>` : ''}</tbody></table></div>`;
      }).join('')}`;
    };
    const detailsHtml = () => `
      ${secs.byProd ? `<h2 class="section">By product</h2>
      ${r.byProd.length ? `<div class="list">${r.byProd.map(([p, a]) => groupHtml(prodName(p), a, { showStock, sub: [many ? esc(r.pName[p.projectId]) : '', `Unit: ${esc(unitOf(p).name)}${packText(p) ? ` (of ${N(p.perUnit)})` : ''}`].filter(Boolean).join(' · '), last: true })).join('')}</div>` : `<div class="card banner">No products in these dates.</div>`}` : ''}

      ${secs.byLoc ? `<h2 class="section">By storage location</h2>
      ${r.byLoc.length ? `<div class="list">${r.byLoc.map(([n, a]) => groupHtml(nameHtml(n), a, { showStock, split: true })).join('')}</div>` : `<div class="card banner">Nothing in these dates.</div>`}` : ''}

      ${secs.byOwn ? `<h2 class="section">By product owner</h2>
      ${r.byOwn.length ? `<div class="list">${r.byOwn.map(([n, a]) => groupHtml(nameHtml(n), a, { showStock, split: true })).join('')}</div>` : `<div class="card banner">Nothing in these dates.</div>`}` : ''}

      ${secs.byWho ? `<h2 class="section">By team member</h2>
      ${r.byWho.length ? `<div class="list">${r.byWho.map(([n, a]) => groupHtml(nameHtml(n), a, { showStock: false, sub: nEntries(a.entries) })).join('')}</div>`
        : `<div class="card banner">No entries in these dates.</div>`}` : ''}

      ${secs.byNote ? `<h2 class="section">By note</h2>
      ${r.byNote.length ? `<div class="card rtable"><div class="rt-row rt-head"><span>Note</span><span>Added</span><span>Used</span></div>
        ${r.byNote.map(([n, a]) => `<div class="rt-row"><span>${esc(n)}</span><span class="in-txt">${plusN(a.added)}</span><span class="out-txt">${minusN(a.used)}</span></div>`).join('')}</div>`
        : `<div class="card banner">No notes on entries in these dates.</div>`}` : ''}

      ${secs.entries ? `<h2 class="section">Every entry (${r.entries.length})</h2>
      ${r.entries.length ? `<ul class="card hist rentries">${r.entries.map(m => {
        const p = r.pById[m.productId];
        return `<li>
          ${badgeHtml(m)}
          <div style="flex:1;min-width:0">
            <div class="what">${entryWhat(m, p)} · ${esc(productName(p))}</div>
            <div class="when">${esc(fmtWhen(m.at, m.dateOnly))}${many ? ` · ${esc(r.pName[m.projectId])}` : ''}</div>
            <div class="where">${entryPlaceHtml(m)}</div>
            <div class="who">By ${nameHtml(m.person)}</div>
            ${m.note ? `<div class="note">${esc(m.note)}</div>` : ''}
          </div>
        </li>`;
      }).join('')}</ul>` : `<div class="card banner">No entries in these dates.</div>`}` : ''}`;

    const frag = h(`<div class="report">
      <div class="no-print">
        <div class="pick-title">Pick a report</div>
        <button type="button" class="preset find-btn" data-a="find"><span class="ic" aria-hidden="true">🔎</span>
          <span><b>Find activity</b><span>Search what was added, moved or removed, for example what was taken from the office</span></span></button>
        <div class="presets">${PRESETS.map(x => `<button type="button" class="preset ${st.preset === x.key ? 'on' : ''}" data-preset="${x.key}" aria-pressed="${st.preset === x.key}">
          <span class="ic" aria-hidden="true">${x.icon}</span><b>${esc(x.name)}</b><span>${esc(x.desc)}</span></button>`).join('')}</div>
      </div>
      <form class="card rfilters no-print" autocomplete="off">
        <label class="field"><span>Project</span>
          <select class="input" name="proj"><option value="">All projects</option>
            ${projOptionsHtml(projects, st.proj)}
          </select></label>
        <div class="field"><span>Dates</span>
          <select class="input period-sel" data-period aria-label="Dates">${PERIODS.map(([k, l]) => `<option value="${k}" ${st.period === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          ${asOf ? `<div class="daterow asof">
            <span class="muted">As of</span>
            <input class="input" type="date" name="day" value="${st.to}" max="${toDateInput()}" aria-label="As of">
            <button type="button" class="btn small ${st.to === toDateInput() ? 'on' : ''}" data-a="today">Today</button>
          </div>
          <p class="hint" style="margin:8px 0 0">Shows what you have at the end of this day. Pick a date range to see added and used.</p>` : `<div class="daterow">
            <input class="input" type="date" name="from" value="${st.from}" max="${toDateInput()}" aria-label="From">
            <span class="muted">to</span>
            <input class="input" type="date" name="to" value="${st.to}" max="${toDateInput()}" aria-label="To">
          </div>`}
        </div>
        <details class="more-filters secs-box" ${st.secsOpen ? 'open' : ''}>
          <summary>What's in the report (${nOn} of ${TOP_SECS.length})</summary>
          <div class="secs-now">${onNames.length ? esc(onNames.join(' · ')) : 'Nothing ticked yet'}</div>
          ${asOf ? `<p class="hint" style="margin:6px 0 0">The grayed-out boxes need a date range, so they're left out of an As of a day report.${nOff ? ` ${nOff === 1 ? 'One ticked box is' : `${nOff} ticked boxes are`} left out.` : ''}</p>` : ''}
          ${['simple', 'details'].map(g => `<div class="secs-h">${g === 'simple' ? 'Simple' : 'Details'}</div>
            ${REP_SECTIONS.filter(x => x[3] === g && (DB.warnOn() || !LOW_SECS.includes(x[0]))).map(([k, l, d, , parent]) => `<label class="ck ${parent ? 'sub' : ''}">
              <input type="checkbox" name="sec-${k}" ${st.secs[k] ? 'checked' : ''} ${(parent && !st.secs[parent]) || (asOf && ASOF_OFF.includes(k)) ? 'disabled' : ''}>
              <div><div class="l">${esc(l)}</div>${d ? `<div class="d">${esc(d)}</div>` : ''}</div></label>`).join('')}`).join('')}
        </details>
        <details class="more-filters" ${filterBits.length ? 'open' : ''}>
          <summary>Filters${filterBits.length ? ` (${filterBits.length})` : ''}</summary>
          ${sel('loc', 'Storage Location', opts(r.lists.locations, st.loc), st.loc)}
          ${sel('own', 'Product Owner', opts(r.lists.owners, st.own), st.own)}
          ${sel('who', 'Team Member', opts(r.lists.people, st.who), st.who)}
          ${sel('prod', 'Product', many
            ? [...new Map(r.allProducts.map(p => [invKey(p), p]))].map(([k, p]) => `<option value="${esc(k)}" ${st.prod === k ? 'selected' : ''}>${esc(productName(p))}${p.partNumber && p.description ? ` · ${esc(p.description)}` : ''}</option>`).join('')
            : r.allProducts.map(p => `<option value="${esc(p.id)}" ${st.prod === p.id ? 'selected' : ''}>${esc(productName(p))}</option>`).join(''), st.prod)}
          ${filterBits.length ? `<button type="button" class="link-btn" data-a="clear">Clear filters</button>` : ''}
        </details>
      </form>
      <button class="btn primary wide no-print" data-a="preview" style="margin-top:4px">Preview report</button>
      <div class="actions no-print">
        <button class="btn" data-a="pdf">Print / save PDF</button>
        <button class="btn" data-a="csv">Share spreadsheet</button>
      </div>
      <div class="preview-bar">
        <div class="pv-lbl">Preview: this is how the PDF and printout will look</div>
        <div class="actions">
          <button class="btn" data-a="close-preview">Close</button>
          <button class="btn primary" data-a="pdf">Print / save PDF</button>
        </div>
      </div>

      <div class="report-head">
        <div class="rh-title">${esc(repTitle)}</div>
        <div class="rh-sub">${esc(projLabel)} · ${esc(dateLbl)}${filterBits.length ? ` · ${esc(filterBits.join(' · '))}` : ''}</div>
        <div class="rh-sub print-only">Made ${esc(fmtStamp(new Date().toISOString()))} with Simple Inventory</div>
      </div>

      ${!nOn ? `<div class="card empty" style="padding:24px">Tick at least one box under <b>What's in the report</b>, or tap one of the big buttons.</div>` : `
      ${secs.reorder ? reorderHtml() : ''}
      ${anyData ? `
        ${secs.totals ? totalsHtml() : ''}
        ${secs.stock ? stockHtml() : ''}
        ${secs.monthly ? monthlyHtml() : ''}
        ${detailsHtml()}`
      : ALL_SECS.some(k => k !== 'reorder' && secs[k]) ? `<div class="card empty" style="padding:24px">Nothing was added, used or in stock for these dates and filters.</div>` : ''}`}
    </div>`);

    frag.querySelector('[data-a=find]').onclick = () => go('#/reports/activity');
    // 1.28: tap a product in the Reorder list or Stock on hand to open it.
    frag.querySelectorAll('tr[data-go]').forEach(tr => tr.onclick = () => go(tr.dataset.go));
    const f = frag.querySelector('form');
    const redo = () => { saveRep(); render(); };
    frag.querySelectorAll('[data-preset]').forEach(b => b.onclick = () => {
      const x = PRESETS.find(y => y.key === b.dataset.preset);
      st.preset = x.key; st.secs = { ...x.secs };
      if (x.period) { st.period = x.period; st.asof = ''; [st.from, st.to] = periodRange(x.period); }
      redo();
    });
    const sb = f.querySelector('.secs-box');
    sb.ontoggle = () => { st.secsOpen = sb.open; saveRep(); };
    for (const k of ALL_SECS.filter(k => f.elements[`sec-${k}`])) f.elements[`sec-${k}`].onchange = (e) => {
      st.secs[k] = e.target.checked;
      if (k === 'stock' && !e.target.checked) st.secs.locs = st.secs.sortLow = false;
      // still matches a big button? keep it picked; otherwise it's a custom report
      const same = PRESETS.find(x => x.key === st.preset && ALL_SECS.every(s => !!x.secs[s] === !!st.secs[s]));
      if (!same) st.preset = 'custom';
      redo();
    };
    f.elements.proj.onchange = () => { st.proj = f.elements.proj.value; st.prod = ALL; redo(); };
    f.querySelector('[data-period]').onchange = (e) => {
      st.period = e.target.value;
      if (st.period === 'asof') st.asof = '';
      else if (st.period !== 'custom') [st.from, st.to] = periodRange(st.period);
      redo();
    };
    if (asOf) {
      f.elements.day.onchange = () => { const v = f.elements.day.value; if (!v) return; st.asof = v >= toDateInput() ? '' : v; redo(); };
      f.querySelector('[data-a=today]').onclick = () => { st.asof = ''; redo(); };
    } else for (const k of ['from', 'to']) f.elements[k].onchange = () => {
      if (!f.elements[k].value) return;
      st[k] = f.elements[k].value; st.period = 'custom'; redo();
    };
    for (const k of ['loc', 'own', 'who', 'prod']) f.elements[k].onchange = () => { st[k] = f.elements[k].value; redo(); };
    const clr = f.querySelector('[data-a=clear]');
    if (clr) clr.onclick = () => { st.loc = st.own = st.who = st.prod = ALL; redo(); };
    // 1.21: saved files are named "Report - Project - date". The date is the day it's
    // saved, or the picked day for As of a day. A PDF takes its name from the page title,
    // so the title is set just before printing (the next screen sets it back).
    const fileBase = reportFileName(preset ? preset.name : repTitle, projLabel, asOf ? st.to : toDateInput());
    const printNow = () => {
      document.title = fileBase;
      try { window.print(); } catch { toast("This phone can't print from here. Try Share spreadsheet."); }
    };
    frag.querySelectorAll('[data-a=pdf]').forEach(b => b.onclick = printNow);
    // Preview: the same page the printout uses (html.previewing applies the print
    // styles on screen), with a bar at the bottom to print or close.
    frag.querySelector('[data-a=preview]').onclick = () => { setPreview(true); window.scrollTo(0, 0); };
    frag.querySelector('[data-a=close-preview]').onclick = () => { setPreview(false); window.scrollTo(0, 0); };
    frag.querySelector('[data-a=csv]').onclick = () => {
      if (!nOn) return toast("Tick at least one box under What's in the report first.");
      const files = reportCsvFiles(r, { ...st, secs }, fileBase, projLabel, filterBits, repTitle, dateLbl);
      fileReadySheet(files, {
        title: 'Report ready',
        desc: `${esc(projLabel)}, ${esc(dateLbl)}. ${files.length > 1 ? 'Two files: the report and every entry.' : 'One file with the sections you ticked.'} They open in Excel, Google Sheets or Numbers.`,
        onSent: (how) => toast(how === 'saved' ? 'Saved to Downloads' : 'Shared'),
      });
    };
    return frag;
  }

  // ---------- Find activity (1.26) ----------
  // Search History across every project: what was added, removed, moved out of or into a
  // place, and count fixes, with a search box and filters. Built for questions like
  // "what did we take from the office?". Reached from Reports, a storage location or
  // product owner page, and See all activity on an Inventory product page.
  const ACT_KINDS = [
    ['in', '+ Added', 'Added'], ['out', '− Removed', 'Removed'], ['moveOut', '⇄ Moved out', 'Moved out'],
    ['moveIn', '⇄ Moved in', 'Moved in'], ['count', 'Count fixes', 'Count fixes'],
  ];
  const ACT_PERIODS = [
    ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['lastweek', 'Last week'], ['2weeks', 'Last 2 weeks'],
    ['month', 'This month'], ['lastmonth', 'Last month'], ['3months', 'Last 3 months'], ['all', 'All time'], ['custom', 'Custom'],
  ];
  const actDefaults = () => ({ q: '', kinds: { in: false, out: true, moveOut: true, moveIn: false, count: false },
    loc: ALL, own: ALL, who: ALL, prod: ALL, proj: '', period: 'today', from: '', to: '', more: false });
  const actState = (() => {
    let saved = {};
    try { saved = JSON.parse(ls.get('activity')) || {}; } catch {}
    const st = { ...actDefaults(), ...saved };
    st.kinds = { ...actDefaults().kinds, ...(saved.kinds || {}) };
    return st;
  })();
  const saveAct = () => ls.set('activity', JSON.stringify(actState));
  /** Opens Find activity with these filters (the rest back to All, every kind ticked, All time unless given). */
  function openActivity(over) {
    Object.assign(actState, { ...actDefaults(), kinds: Object.fromEntries(ACT_KINDS.map(k => [k[0], true])), period: 'all' }, over);
    saveAct(); go('#/reports/activity');
  }
  function actRange(st, firstDay) {
    const t = toDateInput();
    if (st.period === 'today') return [t, t];
    if (st.period === 'yesterday') { const d = new Date(); d.setDate(d.getDate() - 1); const y = toDateInput(d); return [y, y]; }
    if (st.period === 'all') return [firstDay && firstDay < t ? firstDay : t, t];
    if (st.period === 'custom' && st.from && st.to) return st.from <= st.to ? [st.from, st.to] : [st.to, st.from];
    return periodRange(st.period === 'custom' ? 'month' : st.period);
  }

  /** Every entry that matches the filters, newest first, with the part of it that matched. */
  async function findActivity(st) {
    const data = await DB.exportAll();
    const nat = (a, b) => (a || '').localeCompare(b || '', undefined, { numeric: true, sensitivity: 'base' });
    const pName = Object.fromEntries(data.projects.map(p => [p.id, p.name]));
    const archived = new Set(data.projects.filter(p => p.archivedAt).map(p => p.id));
    const pById = Object.fromEntries(data.products.map(p => [p.id, p]));
    const lists = { locations: new Set(), owners: new Set(), people: new Set(data.people || []) };
    for (const p of data.projects) { (p.locations || []).forEach(n => lists.locations.add(n)); (p.owners || []).forEach(n => lists.owners.add(n)); }
    let firstDay = '';
    for (const m of data.movements) {
      for (const g of legsOf(m)) { lists.locations.add(g.l); lists.owners.add(g.o); }
      lists.people.add(m.person || '');
      const d = toDateInput(new Date(m.at)); if (!firstDay || d < firstDay) firstDay = d;
    }
    const [from, to] = actRange(st, firstDay);
    const q = st.q.trim().toLowerCase();
    const words = q ? q.split(/\s+/) : [];
    let found = [];
    for (const m of data.movements) {
      const p = pById[m.productId];
      if (!p || pName[m.projectId] == null) continue;
      if (st.proj && m.projectId !== st.proj) continue;
      if (!st.proj && archived.has(m.projectId)) continue;   // 1.31
      if (st.prod !== ALL && invKey(p) !== st.prod) continue;
      if (st.who !== ALL && (m.person || '') !== st.who) continue;
      const d = toDateInput(new Date(m.at));
      if (d < from || d > to) continue;
      if (words.length) {
        const hay = [p.partNumber, p.description, p.barcode, m.note].filter(Boolean).join(' ').toLowerCase();
        if (!words.every(w => hay.includes(w))) continue;
      }
      // a move has two legs (out of one place, into another): each is checked on its own
      const legs = legsOf(m).filter(g => st.kinds[g.type] && (st.loc === ALL || g.l === st.loc) && (st.own === ALL || g.o === st.own));
      if (!legs.length) continue;
      // without a place filter both legs of a move match; count the move once
      const ways = new Set(legs.map(g => g.type));
      // build 38: with no Storage Location or Product Owner picked, a move between places (or,
      // in All projects, between two of the projects) keeps the stock inside what is searched,
      // so it is listed but not counted as taken or brought in
      const internal = st.loc === ALL && st.own === ALL && (m.kind === 'move'
        || (isXfer(m) && !st.proj && pName[m.peerProjectId] != null && !archived.has(m.peerProjectId)));
      found.push({ m, p, legs: m.kind === 'move' && legs.length === 2 ? [legs[0]] : legs, ways, internal });
    }
    found = DB.sortMoves(found, { newest: true, get: x => x.m });
    // By product: one row per part number (and per project when one project is picked)
    const byProd = new Map();
    for (const f of found) {
      const k = invKey(f.p);
      if (!byProd.has(k)) byProd.set(k, { product: f.p, n: { in: 0, out: 0, moveOut: 0, moveIn: 0, count: 0 }, inner: { moveOut: 0, moveIn: 0 }, projects: new Map() });
      const row = byProd.get(k);
      for (const t of f.ways) {
        const q2 = f.m.kind === 'move' ? f.m.qty : t === 'count' ? f.m.delta : Math.abs(f.m.delta);
        row.n[t] = DB.q2(row.n[t] + q2);
        if (f.internal && t in row.inner) row.inner[t] = DB.q2(row.inner[t] + q2);
        if (t !== 'count') row.projects.set(pName[f.m.projectId], DB.q2((row.projects.get(pName[f.m.projectId]) || 0) + q2));
      }
    }
    const rows = [...byProd.values()].sort((a, b) => nat(a.product.partNumber || a.product.description, b.product.partNumber || b.product.description));
    const products = [...new Map(data.products.filter(p => pName[p.projectId] != null && (!st.proj || p.projectId === st.proj)).map(p => [invKey(p), p]))]
      .sort((a, b) => nat(productName(a[1]), productName(b[1])));
    return { found, rows, lists, pName, from, to, products, projects: data.projects.slice().sort((a, b) => nat(a.name, b.name)) };
  }

  async function viewActivity() {
    setChrome({ title: 'Find activity', back: '#/reports' });
    const st = actState;
    let r = await findActivity(st);
    if (st.proj && !r.projects.some(p => p.id === st.proj)) { st.proj = ''; r = await findActivity(st); }
    if (st.prod !== ALL && !r.products.some(([k]) => k === st.prod)) { st.prod = ALL; r = await findActivity(st); }   // renamed or deleted
    const nat = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    const opts = (set, cur) => [...set].sort((a, b) => (a === '') - (b === '') || nat(a, b))
      .map(n => `<option value="${esc(n)}" ${cur === n ? 'selected' : ''}>${esc(n || NOT_SET)}</option>`).join('');
    const sel = (name, label, inner, cur) => `<label class="field"><span>${label}</span>
      <select class="input" name="${name}"><option value="${ALL}" ${cur === ALL ? 'selected' : ''}>All</option>${inner}</select></label>`;
    const nMore = [st.own, st.who, st.prod].filter(v => v !== ALL).length;
    const frag = h(`<div class="report activity">
      <form class="card rfilters no-print" autocomplete="off" onsubmit="return false">
        <label class="field"><span>Search</span>
          <input class="input" type="search" name="q" value="${esc(st.q)}" placeholder="Part number, description or note" enterkeyhint="search"></label>
        <div class="field"><span>What happened</span>
          <div class="kind-chips">${ACT_KINDS.map(([k, l]) => `<button type="button" class="chip ${st.kinds[k] ? 'on' : ''}" data-k="${k}" aria-pressed="${!!st.kinds[k]}">${esc(l)}</button>`).join('')}</div>
        </div>
        ${sel('loc', 'Storage Location', opts(r.lists.locations, st.loc), st.loc)}
        <label class="field"><span>Project</span>
          <select class="input" name="proj"><option value="">All projects</option>
            ${projOptionsHtml(r.projects, st.proj)}
          </select></label>
        <div class="field"><span>Dates</span>
          <select class="input period-sel" name="period" aria-label="Dates">${ACT_PERIODS.map(([k, l]) => `<option value="${k}" ${st.period === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <div class="daterow">
            <input class="input" type="date" name="from" value="${r.from}" max="${toDateInput()}" aria-label="From">
            <span class="muted">to</span>
            <input class="input" type="date" name="to" value="${r.to}" max="${toDateInput()}" aria-label="To">
          </div>
        </div>
        <details class="more-filters" ${st.more || nMore ? 'open' : ''}>
          <summary>More filters${nMore ? ` (${nMore})` : ''}</summary>
          ${sel('own', 'Product Owner', opts(r.lists.owners, st.own), st.own)}
          ${sel('who', 'Team Member', opts(r.lists.people, st.who), st.who)}
          ${sel('prod', 'Product', r.products.map(([k, p]) => `<option value="${esc(k)}" ${st.prod === k ? 'selected' : ''}>${esc(productName(p))}${p.partNumber && p.description ? ` · ${esc(p.description)}` : ''}</option>`).join(''), st.prod)}
        </details>
        <button type="button" class="link-btn" data-a="reset">Start over</button>
      </form>
      <div class="act-results"></div>
      <div class="preview-bar">
        <div class="pv-lbl">Preview: this is how the PDF and printout will look</div>
        <div class="actions">
          <button class="btn" data-a="close-preview">Close</button>
          <button class="btn primary" data-a="pdf">Print / save PDF</button>
        </div>
      </div>
    </div>`);
    const f = frag.querySelector('form'), out = frag.querySelector('.act-results');
    let info = {};

    const draw = () => {
      const kinds = ACT_KINDS.filter(k => st.kinds[k[0]]);
      const takes = kinds.length && kinds.every(k => k[0] === 'out' || k[0] === 'moveOut');
      const brings = kinds.length && kinds.every(k => k[0] === 'in' || k[0] === 'moveIn');
      const place = st.loc !== ALL ? orName(st.loc) : st.own !== ALL ? orName(st.own) : '';
      let title = takes ? (place ? `Taken from ${place}` : 'Removed and moved out')
        : brings ? (place ? `Brought to ${place}` : 'Added and moved in')
        : place ? `Activity at ${place}` : 'Activity';
      const prodRow = st.prod !== ALL && r.products.find(([k]) => k === st.prod);
      if (title === 'Activity' && prodRow) title = `Activity for ${productName(prodRow[1])}`;
      const projLabel = st.proj ? r.pName[st.proj] : 'All projects';
      const dateLbl = r.from === r.to ? fmtDay(r.from) : `${fmtDay(r.from)} to ${fmtDay(r.to)}`;
      const bits = [
        kinds.length < ACT_KINDS.length && kinds.map(k => k[2]).join(', '),
        st.loc !== ALL && `Storage Location: ${orName(st.loc)}`, st.own !== ALL && `Product Owner: ${orName(st.own)}`,
        st.who !== ALL && `Team Member: ${orName(st.who)}`, prodRow && `Product: ${productName(prodRow[1])}`,
        st.q.trim() && `Search: “${st.q.trim()}”`,
      ].filter(Boolean);
      const cols = ACT_KINDS.filter(k => st.kinds[k[0]] && r.rows.some(x => x.n[k[0]]));
      const flow = cols.filter(k => k[0] !== 'count');
      const sameWay = flow.length > 1 && flow.every(k => ['out', 'moveOut'].includes(k[0])) || flow.length > 1 && flow.every(k => ['in', 'moveIn'].includes(k[0]));
      // build 38: moves that stay inside the search (see findActivity) aren't taken or brought in
      const net = (x, k) => DB.q2(x.n[k] - (x.inner[k] || 0));
      const units = DB.q2(r.rows.reduce((a, x) => a + flow.reduce((b, k) => b + net(x, k[0]), 0), 0));
      const innerAny = r.rows.some(x => flow.some(k => x.inner[k[0]]));
      // 1.33: totals across products only add up when they share one unit
      const oneUnit = new Set(r.rows.map(x => unitOf(x.product).key)).size === 1 ? r.rows[0]?.product : null;
      // the total line follows the columns that have numbers: all taken out, or all brought in
      const oneWay = flow.length === 1 || sameWay;
      const outWay = flow.length && flow.every(k => ['out', 'moveOut'].includes(k[0]));
      const inWay = flow.length && flow.every(k => ['in', 'moveIn'].includes(k[0]));
      const head = { in: 'Added', out: 'Removed', moveOut: 'Moved<br>out', moveIn: 'Moved<br>in', count: 'Count<br>fixes' };
      const many = !st.proj;
      info = { title, projLabel, dateLbl, bits, cols, sameWay };
      // day headings, newest first
      const days = [];
      for (const fd of r.found) {
        const d = toDateInput(new Date(fd.m.at));
        if (!days.length || days[days.length - 1].d !== d) days.push({ d, items: [] });
        days[days.length - 1].items.push(fd);
      }
      const dayName = (d) => { const s = fmtWhen(`${d}T12:00:00`, true); return /^(Today|Yesterday)$/.test(s) ? `${s} · ${fmtDay(d)}` : s; };
      out.innerHTML = `
        <div class="report-head">
          <div class="rh-title">${esc(title)}</div>
          <div class="rh-sub">${esc(projLabel)} · ${esc(dateLbl)}${bits.length ? ` · ${esc(bits.join(' · '))}` : ''}</div>
          <div class="rh-sub print-only">Made ${esc(fmtStamp(new Date().toISOString()))} with Simple Inventory</div>
        </div>
        ${!kinds.length ? `<div class="card empty" style="padding:24px">Tap at least one button under <b>What happened</b>.</div>`
        : !r.found.length ? `<div class="card empty act-empty" style="padding:20px">
            <b>Nothing found</b>No ${kinds.length < ACT_KINDS.length ? `${esc(orList(kinds.map(k => k[0] === 'count' ? 'count fix' : k[2].toLowerCase())))} ` : ''}entries ${r.from === r.to ? `on ${esc(fmtDay(r.from))}` : 'in these dates'}${bits.length > 1 || st.q.trim() ? ' with these filters' : ''}.
            ${st.period !== 'all' ? `<div class="no-print" style="margin-top:12px">Look further back:</div>
            <div class="act-wider no-print">${[['week', 'This week'], ['month', 'This month'], ['3months', 'Last 3 months'], ['all', 'All time']]
              .filter(([k]) => k !== st.period).map(([k, l]) => `<button type="button" class="chip" data-period="${k}">${l}</button>`).join('')}</div>` : ''}
          </div>`
        : `<div class="card stat-row act-sum">
            ${oneWay && oneUnit ? `<div><b class="${outWay ? 'out-txt' : inWay ? 'in-txt' : ''}">${N(units)}</b><span>${esc(`${uTail(oneUnit, units)} ${outWay ? 'taken' : 'in'}`.trim())}</span></div>` : ''}
            <div><b>${r.rows.length}</b><span>${r.rows.length === 1 ? 'product' : 'products'}</span></div>
            <div><b>${r.found.length}</b><span>${r.found.length === 1 ? 'entry' : 'entries'}</span></div>
          </div>
          <h2 class="section">By product</h2>
          <div class="card tcard act-tbl ${cols.length + (sameWay ? 1 : 0) > 3 ? 'many' : ''}"><table class="stbl">
            <thead><tr><th>Product</th>${cols.map(k => `<th class="n">${head[k[0]]}</th>`).join('')}${sameWay ? '<th class="n">Total</th>' : ''}</tr></thead>
            <tbody>${r.rows.map(x => `<tr><td><div class="rp-pn">${esc(x.product.partNumber || x.product.description || 'Untitled')}</div>
                ${x.product.partNumber && x.product.description ? `<div class="rp-ds">${esc(x.product.description)}</div>` : ''}
                ${unitLineHtml(x.product)}
                ${many && x.projects.size ? `<div class="rp-ds">${[...x.projects].sort((a, b) => nat(a[0], b[0])).map(([n, q]) => `${esc(n)}${x.projects.size > 1 && oneWay ? ` ${N(q)}` : ''}`).join(' · ')}</div>` : ''}</td>
                ${cols.map(k => `<td class="n ${x.n[k[0]] ? '' : 'zero'}">${k[0] === 'count' && x.n.count ? signed(x.n.count) : N(x.n[k[0]])}</td>`).join('')}
                ${sameWay ? `<td class="n"><b>${N(DB.q2(flow.reduce((b, k) => b + net(x, k[0]), 0)))}</b></td>` : ''}</tr>`).join('')}
              ${r.rows.length > 1 && oneUnit ? `<tr class="tot"><td>All products</td>${cols.map(k => { const s = DB.q2(r.rows.reduce((a, x) => a + x.n[k[0]], 0)); return `<td class="n">${k[0] === 'count' && s ? signed(s) : N(s)}</td>`; }).join('')}${sameWay ? `<td class="n">${N(units)}</td>` : ''}</tr>` : ''}
            </tbody></table></div>
          ${innerAny && (oneWay || sameWay) ? `<p class="hint">${st.proj ? 'Moves between storage locations' : 'Moves between storage locations and between projects'} aren't counted in the ${sameWay ? 'Total' : 'total'}, because the stock stays in ${st.proj ? 'the project' : 'your projects'}. Pick a Storage Location to see what left it.</p>` : ''}
          <h2 class="section">Entries (${r.found.length})</h2>
          <ul class="card hist act-list">${days.map(dd => `<li class="act-day">${esc(dayName(dd.d))}</li>${dd.items.map(({ m, p }) => `
            <li data-p="${esc(p.id)}">${histItemHtml(m, ` · ${esc(productName(p))}`, p).replace(/<div class="when">[^<]*<\/div>/, `<div class="when">${m.dateOnly ? '' : `${esc(new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))} · `}${esc(r.pName[m.projectId])}</div>`)}</li>`).join('')}`).join('')}</ul>
          <p class="hint no-print">Tap an entry to open the product.</p>`}
        <button class="btn primary wide no-print" data-a="preview" style="margin-top:14px">Preview report</button>
        <div class="actions no-print">
          <button class="btn" data-a="pdf">Print / save PDF</button>
          <button class="btn" data-a="csv">Share spreadsheet</button>
        </div>`;
      out.querySelectorAll('.act-list li[data-p]').forEach(li => li.onclick = () => go(`#/i/${li.dataset.p}`));
      out.querySelectorAll('[data-period]').forEach(b => b.onclick = () => { st.period = b.dataset.period; redo(); });
      out.querySelector('[data-a=preview]').onclick = () => { setPreview(true); window.scrollTo(0, 0); };
      out.querySelector('[data-a=pdf]').onclick = printNow;
      out.querySelector('[data-a=csv]').onclick = shareCsv;
    };
    const redo = async () => { saveAct(); r = await findActivity(st); f.elements.from.value = r.from; f.elements.to.value = r.to; draw(); };
    const fileBase = () => reportFileName(info.title, info.projLabel, toDateInput());
    const printNow = () => {
      document.title = fileBase();
      try { window.print(); } catch { toast("This phone can't print from here. Try Share spreadsheet."); }
    };
    const shareCsv = () => {
      if (!r.found.length) return toast('Nothing to share: no entries match.');
      const rows = [[info.title, info.projLabel, info.dateLbl, ...info.bits], [], ['By product'],
        ['Part number', 'Description', 'Unit', ...(!st.proj ? ['Projects'] : []), ...info.cols.map(k => k[2]), ...(info.sameWay ? ['Total'] : [])]];
      for (const x of r.rows) rows.push([x.product.partNumber || '', x.product.description || '', unitOf(x.product).one, ...(!st.proj ? [[...x.projects].map(([n, q]) => `${n}: ${q}`).join('; ')] : []),
        ...info.cols.map(k => x.n[k[0]]), ...(info.sameWay ? [DB.q2(info.cols.filter(k => k[0] !== 'count').reduce((b, k) => b + x.n[k[0]] - (x.inner[k[0]] || 0), 0))] : [])]);
      rows.push([], ['Entries'], ['Date', 'Time', 'Project', 'Part number', 'Description', 'Unit', 'Type', 'Quantity', 'Storage Location', 'Product Owner', 'Moved to Storage Location', 'Moved to Product Owner', 'Team Member', 'Note', 'Edited']);
      for (const { m, p } of r.found) {
        const d = new Date(m.at);
        rows.push([toDateInput(d), m.dateOnly ? '' : hhmm(d), r.pName[m.projectId], p.partNumber || '', p.description || '', unitOf(p).one, kindWord(m),
          ...csvMove(m), orName(m.person), m.note || '', m.edits?.length ? 'Yes' : '']);
      }
      const files = [csvFile(`${fileBase()}.csv`, rows)];
      fileReadySheet(files, {
        title: 'Spreadsheet ready',
        desc: `${esc(info.title)}: ${esc(info.projLabel)}, ${esc(info.dateLbl)}. The totals by product, then every entry. It opens in Excel, Google Sheets or Numbers.`,
        onSent: (how) => toast(how === 'saved' ? 'Saved to Downloads' : 'Shared'),
      });
    };
    draw();

    let tq;
    f.elements.q.oninput = () => { clearTimeout(tq); tq = setTimeout(() => { st.q = f.elements.q.value; redo(); }, 250); };
    f.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
      const k = b.dataset.k; st.kinds[k] = !st.kinds[k];
      b.classList.toggle('on', st.kinds[k]); b.setAttribute('aria-pressed', st.kinds[k]);
      redo();
    });
    for (const k of ['loc', 'own', 'who', 'prod']) f.elements[k].onchange = () => { st[k] = f.elements[k].value; redo(); };
    f.elements.proj.onchange = () => { st.proj = f.elements.proj.value; st.prod = ALL; saveAct(); render(); };
    f.elements.period.onchange = () => { st.period = f.elements.period.value; if (st.period === 'custom') [st.from, st.to] = [r.from, r.to]; redo(); };
    for (const k of ['from', 'to']) f.elements[k].onchange = () => {
      if (!f.elements[k].value) return;
      st.from = f.elements.from.value; st.to = f.elements.to.value; st.period = 'custom';
      f.elements.period.value = 'custom'; redo();
    };
    const more = f.querySelector('.more-filters');
    more.ontoggle = () => { st.more = more.open; saveAct(); };
    f.querySelector('[data-a=reset]').onclick = () => { Object.assign(st, actDefaults()); saveAct(); render(); };
    frag.querySelector('[data-a=close-preview]').onclick = () => { setPreview(false); window.scrollTo(0, 0); };
    frag.querySelector('.preview-bar [data-a=pdf]').onclick = printNow;
    return frag;
  }

  /** 1.21: "Stock & reorder - Westgate - 2026-12-02", with characters phones can't use in a file name taken out. */
  function reportFileName(...parts) {
    return parts.map(x => String(x || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean).join(' - ') || 'Inventory report';
  }

  /** 1.17: the spreadsheet has the same sections as the report on screen, in the same order. */
  function reportCsvFiles(r, st, base, projLabel, filterBits, repTitle, dateLbl = `${st.from} to ${st.to}`) {
    const secs = noLowSecs(st.secs), many = !st.proj, showStock = st.who === ALL;
    // 1.33: every product row has a Unit column after Description
    const pn = (p) => p.partNumber || '', ds = (p) => p.description || '', un = (p) => unitOf(p).one;
    const sum = [[repTitle, projLabel, dateLbl, ...filterBits]];
    const anyData = r.total.entries || r.simple.length;
    if (secs.reorder) {
      sum.push([], [r.pastDay ? `Reorder list (low at the end of ${st.to})` : 'Reorder list (low right now)'], ['Part number', 'Description', 'Unit', ...(many ? ['Project'] : []), 'In stock', 'Low at']);
      for (const p of r.reorder) sum.push([pn(p), ds(p), un(p), ...(many ? [r.pName[p.projectId]] : []), p.stock, p.lowStockAt]);
    }
    if (anyData && secs.totals) {
      sum.push([], ['Totals'], ['Added', 'Used', ...(showStock ? ['In stock'] : []), 'Count corrections', 'Moved to other projects', 'Moved from other projects']);
      const xt = !many || r.total.xIn !== r.total.xOut;   // build 38
      sum.push([DB.q2(r.total.added), DB.q2(r.total.used), ...(showStock ? [DB.q2(r.total.end)] : []), DB.q2(r.total.count), xt ? r.total.xOut : 0, xt ? r.total.xIn : 0]);
    }
    if (anyData && secs.stock) {
      const cA = secs.colAdded, cU = secs.colUsed, cE = secs.colEnd && showStock, cL = secs.colLow, cR = secs.colLeft && showStock, cP = many && (cE || cL || cR);
      const cX = cA || cU;   // build 38: count corrections and moves to/from other projects
      sum.push([], ['Stock on hand'], ['Part number', 'Description', 'Unit', ...(cA ? ['Added'] : []), ...(cU ? ['Used'] : []), ...(cX ? ['Count corrections', 'Moved to other projects', 'Moved from other projects'] : []), ...(cE ? ['In stock', 'Low'] : []), ...(cL ? ['Low at'] : []), ...(cR ? ['Left before low'] : []), ...(cP ? ['Projects'] : []), ...(secs.locs ? ['Storage locations'] : [])]);
      for (const o of r.simple) sum.push([pn(o.product), ds(o.product), un(o.product), ...(cA ? [o.added] : []), ...(cU ? [o.used] : []),
        ...(cX ? [o.count, ...(!many || o.xIn !== o.xOut ? [o.xOut, o.xIn] : [0, 0])] : []), ...(cE ? [o.end, o.low ? 'Yes' : ''] : []),
        ...(cL ? [o.lowAt != null ? o.lowAt : o.levels.length ? 'By project' : ''] : []), ...(cR ? [o.left ?? ''] : []),
        ...(cP ? [o.projects.map(([n, q, lo, lv]) => `${n}: ${q}${(cL || cR) && lv != null ? ` (low at ${lv})` : ''}${lo ? ' (low)' : ''}`).join('; ')] : []),
        ...(secs.locs ? [[...o.places].map(([l, q]) => `${orName(l)}: ${q}`).join('; ')] : [])]);
    }
    if (anyData && secs.monthly) {
      sum.push([], ['Used each month'], ['Part number', 'Description', 'Unit', ...r.months, 'Total']);
      for (const u of r.used) sum.push([pn(u.product), ds(u.product), un(u.product), ...r.months.map(ym => u.months.get(ym) || 0), u.total]);
      if (new Set(r.used.map(u => un(u.product))).size === 1) sum.push(['All products', '', '', ...r.months.map(ym => r.used.reduce((a, u) => a + (u.months.get(ym) || 0), 0)), r.used.reduce((a, u) => a + u.total, 0)]);
    }
    const head = ['Name', 'Project', 'Unit', 'Start', 'Added', 'Used', 'Count corrections', 'Moved in', 'Moved out', 'End', 'Entries', 'Last used'];
    const row = (name, proj, a, stock = showStock, unit = '') => [name, proj, unit, stock ? a.start : '', a.added, a.used, a.count, a.movedIn, a.movedOut,
      stock ? a.end : '', a.entries, a.lastUsed ? toDateInput(new Date(a.lastUsed.at)) : ''];
    const group = (on, title, rows) => { if (anyData && on) sum.push([], [title], head, ...rows); };
    group(secs.byProd, 'By product', r.byProd.map(([p, a]) => row([pn(p), ds(p)].filter(Boolean).join(' · ') || 'Untitled', r.pName[p.projectId], a, showStock, un(p))));
    group(secs.byLoc, 'By storage location', r.byLoc.map(([n, a]) => row(orName(n), '', a)));
    group(secs.byOwn, 'By product owner', r.byOwn.map(([n, a]) => row(orName(n), '', a)));
    group(secs.byWho, 'By team member', r.byWho.map(([n, a]) => row(orName(n), '', a, false)));
    group(secs.byNote, 'By note', r.byNote.map(([n, a]) => row(n, '', a, false)));
    const files = [csvFile(`${base}.csv`, sum)];
    if (secs.entries) {
      const ent = [['Date', 'Time', 'Project', 'Part number', 'Description', 'Unit', 'Type', 'Quantity', 'Storage Location', 'Product Owner', 'Moved to Storage Location', 'Moved to Product Owner', 'Team Member', 'Note', 'Edited']];
      for (const m of r.entries.slice().reverse()) {
        const p = r.pById[m.productId], d = new Date(m.at);
        ent.push([toDateInput(d), m.dateOnly ? '' : hhmm(d), r.pName[m.projectId], p.partNumber || '', p.description || '', unitOf(p).one, kindWord(m),
          ...csvMove(m), orName(m.person), m.note || '', m.edits?.length ? 'Yes' : '']);
      }
      files.push(csvFile(`${base} - entries.csv`, ent));
    }
    return files;
  }

  /** Home screen nudge when there's data and no backup for REMIND_DAYS. */
  function backupBannerHtml(hasData) {
    if (!hasData || !backupPrefs.due()) return '';
    const last = backupPrefs.last();
    return `<div class="card banner backup-nudge">
      <div><b>${last ? `Last backup ${esc(ago(last))}` : 'No backup yet'}</b><br>Your inventory is only on this phone. A backup file keeps it safe if the phone is lost or reset.</div>
      <div class="actions"><button class="btn" data-a="later">Later</button><button class="btn primary" data-a="backup">Back up now</button></div>
    </div>`;
  }
  function wireBackupBanner(frag) {
    const b = frag.querySelector('.backup-nudge');
    if (!b) return;
    b.querySelector('[data-a=backup]').onclick = backupNow;
    b.querySelector('[data-a=later]').onclick = () => { ls.set('backupSnooze', new Date(Date.now() + DAY).toISOString()); b.remove(); };
  }

  // ---------- settings, what's new, help ----------
  const verLabel = (r) => `Version ${esc(r.version)} · Build ${esc(r.build)}`;
  const fmtDate = (d) => { const t = new Date(`${d}T12:00:00`); return isNaN(t) ? esc(d) : t.toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }); };
  const releaseHtml = (r, current) => `
    <div class="card release">
      <div class="rel-head">${verLabel(r)}${current ? ' <span class="pill">Current</span>' : ''}</div>
      <div class="rel-sub">${esc(r.title || '')}${r.title && r.date ? ' · ' : ''}${r.date ? fmtDate(r.date) : ''}</div>
      <ul class="changes">${r.changes.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
    </div>`;

  // 1.24: Settings has two swipeable pages, like Lists: App (updates, help, about, share)
  // and Your data (backup and export, storage, delete).
  const SET_TABS = [['app', 'App'], ['data', 'Your data']];
  const SET_KEYS = SET_TABS.map(t => t[0]);
  const lastSet = { get: () => SET_KEYS.includes(ss.get('setTab')) ? ss.get('setTab') : 'app', set: (v) => ss.set('setTab', v) };
  const setHash = (k) => `#/settings/${k}`;

  async function viewSettings(sub) {
    if (!SET_KEYS.includes(sub)) sub = lastSet.get();
    lastSet.set(sub);
    setChrome({ title: 'Settings' });
    const last = backupPrefs.last();
    const [safe, room] = await Promise.all([DB.beforeRestore().catch(() => null), DB.storageInfo()]);
    const mb = (b) => b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(0.1, b / 1e6).toFixed(1)} MB`;
    const tabs = `<nav class="seg" aria-label="Settings">${SET_TABS.map(([k, t]) =>
      `<a href="${setHash(k)}" data-sub="${k}" class="${k === sub ? 'on' : ''}" ${k === sub ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
    // Red when a backup is overdue (or never made); the App-page nudge follows the Backup reminder switch.
    const late = !last || backupPrefs.due();
    const nudge = backupPrefs.due();
    const ver = verLabel(RELEASES[0] || { version: '?', build: '?' });
    const appPage = `
      ${nudge ? `<a class="card row" href="${setHash('data')}" data-sub="data">
        <div class="grow"><div class="t low-txt">${last ? `Last backup ${esc(ago(last))}` : 'Never backed up'}</div><div class="s">Tap to back up on the Your data page</div></div>${ICON.chev}
      </a>` : ''}
      <h2 class="section">Updates</h2>
      <div class="list">
        <a class="card row" href="#/settings/new">
          <div class="grow"><div class="t">What's New</div><div class="s">${ver} and earlier releases</div></div>${ICON.chev}
        </a>
      </div>
      <h2 class="section">Help</h2>
      <div class="list">
        <a class="card row" href="#/settings/help">
          <div class="grow"><div class="t">How to use the app</div><div class="s">Every screen, step by step: adding, scanning, stock, Lists, Reports, backups</div></div>${ICON.chev}
        </a>
      </div>
      <h2 class="section">Appearance</h2>
      <div class="card appear">
        <label class="lbl" for="lookSel">Theme</label>
        <select id="lookSel" class="input" name="look">${LOOKS.map(([k, t]) => `<option value="${k}" ${lookPrefs.get() === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
        <div class="gap"></div>
        <div class="lbl">Color</div>
        <div class="swatches" role="radiogroup" aria-label="Color">${COLOURS.map(([k, t, hex]) => `
          <label class="swatch"><input type="radio" name="colour" value="${k}" ${lookPrefs.colour() === k ? 'checked' : ''}><i style="background:${hex}"></i>${t}</label>`).join('')}
        </div>
        <p class="s">Used for buttons, links and the tab you're on. Green for Add and red for Remove always stay the same.</p>
      </div>
      <h2 class="section">Warnings</h2>
      <div class="list">
        <label class="card row switch-row">
          <div class="grow"><div class="t">Low-stock warnings</div><div class="s">${DB.warnOn() ? 'Show <b>Low</b> on products at or below their warning number' : "Off: no <b>Low</b> tags, counts or Reorder list anywhere. Each product's warning number is kept."}</div></div>
          <input type="checkbox" class="switch" name="lowWarn" ${DB.warnOn() ? 'checked' : ''}>
        </label>
      </div>
      <h2 class="section">About</h2>
      <div class="card about">
        <div class="t">Simple Inventory</div>
        <div class="s">${ver}</div>
        <div class="s">All data is stored only on this phone.</div>
        <a class="btn primary" href="${COMMITS_URL}" target="_blank" rel="noopener">View all changes on GitHub</a>
      </div>
      <h2 class="section">Share this app</h2>
      <div class="card share-card">
        <div class="share-link"><div class="share-url">${esc(APP_URL.replace(/^https:\/\//, '').replace(/\/$/, ''))}</div><button class="btn" data-a="copy-link">Copy</button></div>
        <div class="share-btns">${navigator.share ? '<button class="btn primary" data-a="share-link">Share…</button>' : ''}<button class="btn" data-a="qr">Show QR code</button></div>
        <p class="s">Each person gets their own separate copy. Nothing is shared or synced between phones.</p>
        <p class="s">To install: open the link, then tap <b>Add to Home screen</b> (or <b>Install app</b>) so it opens like an app.</p>
      </div>`;
    const dataPage = `
      <h2 class="section">Backup and export</h2>
      <div class="list">
        <button class="card row" data-a="backup">
          <div class="grow"><div class="t">Back up now</div><div class="s ${late ? 'low-txt' : ''}">${last ? `Last backup: ${esc(ago(last))}` : 'Never backed up'}</div></div>${ICON.chev}
        </button>
        <button class="card row" data-a="restore">
          <div class="grow"><div class="t">Restore from backup</div><div class="s">Replace this phone's data with a backup file</div></div>${ICON.chev}
        </button>
        ${safe ? `<button class="card row" data-a="undo">
          <div class="grow"><div class="t">Undo last ${safeWord(safe)}</div><div class="s">Put back the data from before the ${safeWord(safe)} on ${esc(fmtStamp(safe.savedAt))}</div></div>${ICON.chev}
        </button>` : ''}
        <button class="card row" data-a="csv">
          <div class="grow"><div class="t">Export to spreadsheet (CSV)</div><div class="s">Stock and History for one project or all, with storage locations and product owners</div></div>${ICON.chev}
        </button>
        <label class="card row switch-row">
          <div class="grow"><div class="t">Backup reminder</div><div class="s">Remind me on the Projects screen after ${REMIND_DAYS} days without a backup</div></div>
          <input type="checkbox" class="switch" name="remind" ${backupPrefs.remind() ? 'checked' : ''}>
        </label>
      </div>
      ${room ? `<h2 class="section">Storage on this phone</h2>
      <div class="list">
        <div class="card row">
          <div class="grow"><div class="t">Storage used: ${mb(room.usage)}</div>
            <div class="s">Inventory, photos and History${room.quota ? `. About ${mb(Math.max(0, room.quota - room.usage))} more is free for this app.` : '.'}</div></div>
        </div>
        <div class="card row">
          <div class="grow"><div class="t">Kept safe from clean-up: ${room.persisted ? 'Yes' : 'No'}</div>
            <div class="s">${room.persisted ? "Your phone won't clear this app's data to free up space."
              : "If the phone gets very low on space, it could clear this app's data. Keep backing up."}</div></div>
        </div>
      </div>` : ''}
      <h2 class="section">Delete data</h2>
      <div class="list">
        <a class="card row" href="#/settings/delete-items">
          <div class="grow"><div class="t danger-txt">Delete inventory</div><div class="s">Pick products to delete, with their photos and History. The projects stay.</div></div>${ICON.chev}
        </a>
        <a class="card row" href="#/settings/delete">
          <div class="grow"><div class="t danger-txt">Delete projects</div><div class="s">Pick one or more projects to delete, with their products, photos and History</div></div>${ICON.chev}
        </a>
        <button class="card row" data-a="wipe">
          <div class="grow"><div class="t danger-txt">Delete all data</div><div class="s">Erase every project, product, photo, storage location, product owner and History entry on this phone. Team members, units you added and your settings stay.</div></div>${ICON.chev}
        </button>
      </div>`;
    const frag = h(`<div class="lists settings">${tabs}<div class="sub-body">${sub === 'app' ? appPage : dataPage}</div></div>`);
    frag.querySelectorAll('[data-sub]').forEach(a => a.onclick = (e) => {
      e.preventDefault();
      const to = a.dataset.sub;
      if (to === sub) return;
      slideDir = Math.sign(SET_KEYS.indexOf(to) - SET_KEYS.indexOf(sub));
      go(setHash(to), true);
    });
    const on = (sel, fn) => { const el = frag.querySelector(sel); if (el) el.onclick = fn; };
    on('[data-a=copy-link]', copyAppLink);
    on('[data-a=share-link]', shareAppLink);
    on('[data-a=qr]', qrSheet);
    on('[data-a=backup]', backupNow);
    on('[data-a=restore]', restorePick);
    on('[data-a=csv]', () => exportSheet());
    on('[data-a=undo]', undoRestore);
    on('[data-a=wipe]', deleteAllSheet);
    const rm = frag.querySelector('[name=remind]');
    if (rm) rm.onchange = (e) => {
      ls.set('backupReminder', e.target.checked ? 'on' : 'off');
      toast(e.target.checked ? 'Backup reminder on' : 'Backup reminder off');
    };
    const lk = frag.querySelector('[name=look]');
    if (lk) lk.onchange = (e) => { lookPrefs.set(e.target.value); toast(`Theme: ${LOOKS.find(l => l[0] === e.target.value)[1]}`); };
    frag.querySelectorAll('[name=colour]').forEach(r => r.onchange = (e) => {
      lookPrefs.setColour(e.target.value);
      toast(`Color: ${COLOURS.find(c => c[0] === e.target.value)[1]}`);
    });
    const lw = frag.querySelector('[name=lowWarn]');
    if (lw) lw.onchange = (e) => {
      const on = e.target.checked;
      lowPrefs.set(on);
      e.target.closest('.switch-row').querySelector('.s').innerHTML = on ? 'Show <b>Low</b> on products at or below their warning number'
        : "Off: no <b>Low</b> tags, counts or Reorder list anywhere. Each product's warning number is kept.";
      toast(on ? 'Low-stock warnings on' : 'Low-stock warnings off');
    };
    return frag;
  }

  // ---------- share this app (1.22) ----------
  async function copyAppLink() {
    try { await navigator.clipboard.writeText(APP_URL); toast('Link copied'); }
    catch {
      sheet(`<h3>App link</h3><p class="desc">Press and hold the link to copy it.</p><input class="input" readonly value="${esc(APP_URL)}">
        <div class="actions"><button class="btn primary" data-a="ok">Done</button></div>`, (el, close) => { el.querySelector('input').select(); el.querySelector('[data-a=ok]').onclick = close; });
    }
  }
  async function shareAppLink() {
    try {
      await navigator.share({ title: 'Simple Inventory', text: 'Simple Inventory, a free inventory app for your phone. Open the link, then tap Add to Home screen (or Install app).', url: APP_URL });
    } catch (e) { if (e.name !== 'AbortError') copyAppLink(); }
  }
  /** A QR code of the app link, made on the phone with the bundled ZXing (no internet). */
  async function qrSvg(text) {
    await loadScript('vendor/zxing.min.js');
    const Z = window.ZXing;
    const m = new Z.QRCodeWriter().encode(text, Z.BarcodeFormat.QR_CODE, 0, 0, new Map([[Z.EncodeHintType.MARGIN, 4]]));
    const n = m.getWidth();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m.get(x, y)) d += `M${x} ${y}h1v1h-1z`;
    return `<svg class="qr" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code for the app link"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }
  async function qrSheet() {
    let svg;
    try { svg = await qrSvg(APP_URL); }
    catch { toast("Couldn't make the QR code. Try again with internet the first time."); return; }
    sheet(`<h3>Scan to get the app</h3>
      <p class="desc">Have the other person point their phone's camera at this code, then tap the link that pops up.</p>
      <div class="qr-box">${svg}</div>
      <p class="desc qr-url">${esc(APP_URL.replace(/^https:\/\//, ''))}</p>
      <div class="actions"><button class="btn primary" data-a="ok">Done</button></div>`, (el, close) => { el.querySelector('[data-a=ok]').onclick = close; });
  }

  function viewWhatsNew() {
    setChrome({ title: "What's New", back: '#/settings/app' });
    if (!RELEASES.length) return h(`<div class="empty">No release notes.</div>`);
    const [cur, ...older] = RELEASES;
    return h(`<div>
      <h2 class="section">This update</h2>
      ${releaseHtml(cur, true)}
      ${older.length ? `<h2 class="section">Earlier releases</h2><div class="list">${older.map(r => releaseHtml(r)).join('')}</div>` : ''}
      <a class="btn wide" href="${COMMITS_URL}" target="_blank" rel="noopener">View all changes on GitHub</a>
    </div>`);
  }

  function viewHelp() {
    setChrome({ title: 'Help', back: '#/settings/app' });
    const topics = [
      ['Getting around', [
        `The bar at the bottom has five tabs: <b>Projects</b> (your projects and their products), <b>Inventory</b> (every product from every project), <b>Lists</b> (storage locations, product owners, team members), <b>Reports</b> and <b>Settings</b>.`,
        `Tap a tab to switch, or swipe left or right on a tab's main screen.`,
        `<b>Lists</b> and <b>Settings</b> have pages of their own (tap the names at the top). Swiping goes through those first.`,
        `Settings › <b>App</b>: What's New, Help, Appearance (theme and color), Warnings (low-stock warnings on or off), About, Share this app. Settings › <b>Your data</b>: backup, restore, export, storage and deleting.`,
        `Going back to <b>Projects</b> opens the project or product you had open. Tap <b>Projects</b> again for the list of projects.`,
        `Your phone's <b>Back</b> button closes what is open on top first, like a form, the scanner, a photo or Preview report. Press it again to leave the screen.`,
        `The tabs hide while you fill in a product form. Leaving <b>Edit product and photos</b> with unsaved changes asks first.`]],
      ['Projects', [
        `Each project keeps its own inventory.`,
        `<b>New project:</b> on the <b>Projects</b> tab, tap <b>New project</b>, type a name and tap the product owners who own the material (or type a new one).`,
        `Those owners show first when you add stock in the project. If there is only one, it is filled in for you.`,
        `A project shows a red <b>n low</b> when some of its products are low. Tap it to open the project with only those products showing.`,
        `Inside a project, tap the <b>Filters</b> button in the search box to show one storage location or product owner, or to sort the list.`,
        `Open a project and tap <b>⋮</b> for: <b>Reports</b> (with this project picked), <b>Product owners for this project</b>, <b>Storage locations and product owners</b> (opens the Lists tab), <b>Export to spreadsheet (CSV)</b>, <b>Rename project</b>, <b>Archive project (finished)</b> and <b>Delete project</b>.`]],
      ['Finished projects (archive)', [
        `When a job is done, open the project, tap <b>⋮</b> › <b>Archive project (finished)</b>, then <b>Archive</b>.`,
        `Stock still there? The app tells you how many products still have stock. Move them to your next job first: open each product, tap <b>⇄ Move</b> and pick the <b>Project</b> under Move to.`,
        `When the last unit leaves a project, the app asks if you want to archive it. Tap <b>Not now</b> to keep it.`,
        `An archived project is hidden from Projects, the Inventory tab, the Add inventory and Move project lists, low-stock counts and the Lists tab totals. Nothing is deleted.`,
        `<b>See them:</b> at the bottom of the Projects tab, tap <b>Archived projects</b>. An archived project is look-only. Tap a History entry to see its details.`,
        `<b>Bring one back:</b> open it and tap <b>Unarchive</b> (or <b>⋮</b> › <b>Unarchive project</b>).`,
        `<b>Reports</b> and <b>Find activity</b> list archived projects under <b>Archived</b> at the bottom of the Project list. <b>All projects</b> leaves them out.`,
        `Backups and <b>Export to spreadsheet</b> keep them. Export's <b>All projects (with archived)</b> includes them.`]],
      ['Adding inventory', [
        `Tap <b>Add inventory</b> on the <b>Inventory</b> tab, or inside a project. While you scroll down, the button shrinks to a round <b>+</b>.`,
        `From the Inventory tab, pick the <b>Project</b> first.`,
        `Fill in the product with <b>Scan barcode</b>, <b>Read model number</b> or <b>Type it in</b>, best first (see <b>Barcodes and labels</b>).`,
        `Tap the photo box to take a picture.`,
        `Check the model/part number and description, pick the <b>Unit</b> (see <b>Units</b>), then enter the quantity, team member, storage location, product owner and, if you like, a low-stock warning.`,
        `<b>Date</b> is today. If you're catching up on a delivery from an earlier day, pick that day instead.`,
        `<b>Note</b> is optional, like a PO or delivery number. Tap a <b>Recent note</b> to use it again. Left empty, History says <b>Initial stock</b>.`,
        `Tap <b>Add inventory</b>.`,
        `<b>Already in this project?</b> Tap <b>+ Add stock to it</b> so it isn't listed twice.`,
        `<b>In another project?</b> Tap <b>Use its description and photos</b> to fill them in.`,
        `<b>If the app gets closed:</b> the form saves as you type. Open it again (or tap <b>Open it</b> on the message that pops up) and it is filled back in, photos included. Tap <b>Start over</b> to clear it.`]],
      ['Units (each, box, feet…)', [
        `Every product is counted in one unit. Pick it in the <b>Unit</b> dropdown on <b>Add inventory</b> (A to Z): Bag, Box, Each, Feet, Meters or Spool. New products start as <b>Each</b>.`,
        `<b>Need another unit?</b> Pick <b>+ Add a new unit…</b> and type its name, like Roll or Case. It stays in the dropdown for next time.`,
        `<b>Feet, meters and units you add</b> can have decimals, like 12.5. Each, Box, Bag and Spool are whole numbers.`,
        `<b>Box:</b> fill in <b>How many in one box?</b> if you like. The product shows <b>Box of 100</b> as a reminder. Counts stay in boxes.`,
        `The unit shows next to every number: lists, product pages, Add, Remove and Move, History, Reports and the spreadsheets (in a <b>Unit</b> column).`,
        `A part number has the same unit in every project. A part number already in another project brings its unit with it. Pick a different one and the app asks before it changes the other projects.`,
        `<b>Change it:</b> on the product page tap <b>⋮</b> › <b>Edit product and photos</b>. The numbers stay the same, only what they count changes, in every project (archived ones too). Changing Feet or Meters to Each, Box, Bag or Spool offers to round any decimals, saved as Count corrections.`,
        `Because boxes, feet and rolls don't add up, lists show how many products, not a total of everything. Report totals add every product's numbers and say so when the units are mixed.`]],
      ['Barcodes and labels', [
        `<b>Scan barcode:</b> point the camera at the barcode or QR code. The phone buzzes when it reads it.`,
        `The number under a store barcode isn't the model number, so the app saves the barcode with the product.`,
        `<b>New barcode:</b> the camera goes on to <b>Read model number</b>. Fit the model number in the box, tap the round button, then tap the right number in the list. Or close the camera and type it.`,
        `Check the number matches the label: letters like O and 0 can get mixed up.`,
        `<b>Known barcode:</b> scanning it on Add inventory fills in the model number, description and photos.`,
        `<b>Link a barcode to a product you have:</b> open it, tap <b>+ Add</b>, then <b>Scan its barcode</b>.`,
        `You can also tap <b>Scan</b> in the Model / part number box on Add inventory or Edit product.`,
        `<b>Find a product:</b> tap the barcode button in the search box (Inventory tab or inside a project) and scan. If it isn't there yet, tap <b>Add inventory</b> and the number is filled in.`,
        `It all works with no internet. Read model number downloads its reader (about 6 MB) the first time.`]],
      ['Product photos', [
        `Tap the photo box to open the camera. Tap the round button, then <b>Use photo</b> or <b>Retake</b>.`,
        `Tap ⚡ for the flashlight. If the camera won't start, tap <b>Use phone camera</b>. Tap <b>Choose from library</b> for a saved picture.`,
        `<b>More photos:</b> open the product, tap <b>⋮</b> › <b>Edit product and photos</b>, then <b>+ Add</b>.`,
        `The <b>★ main photo</b> is shown in lists. Tap a photo there to make it the main photo or remove it.`,
        `On a product page, swipe the photos and tap one to see it full size.`,
        `Full size: pinch or double-tap to zoom, swipe for the next photo, tap once to hide the buttons, use your phone's Back button to close.`,
        `In a product list, press and hold a photo to see it full size without opening the product.`]],
      ['Finding products', [
        `The <b>Inventory</b> tab lists every product from every project, including ones with 0 in stock.`,
        `The same part number in different projects shows once, with the combined total.`,
        `Type in the search box to find a part number, description or project. Inside a project, it finds part numbers and descriptions.`,
        `Tap the <b>Filters</b> button (three lines, in the search box, on the Inventory tab or inside a project) to pick a project, storage location or product owner, or sort by part number, description or lowest stock. A number on it shows how many filters are on. Tap <b>Done</b> to hide them.`,
        `Tap the red <b>Low</b> button above a list to see only low products.`,
        `The switch next to the product count picks <b>List</b> (small photos), <b>Big photos</b> or <b>Grid</b> (2 per row, count on the photo). The app remembers it.`]],
      ['Product pages', [
        `The part number is at the top in big letters, the description under it, then the photos, the stock and the low-stock warning.`,
        `<b>Inventory tab product page:</b> shows the total and <b>Where it is</b>, a card for each project with its storage locations, product owners and counts.`,
        `Tap a project card to open the product in that project, with its History.`,
        `Tap a blue storage location or product owner name in the table to open its page on the Lists tab.`,
        `Its <b>⋮</b> (top right) has <b>Edit product and photos</b> (part number, description and photos, in one project or <b>All projects</b>), <b>Move stock</b>, <b>Low-stock warning</b>, <b>Correct stock count</b> and <b>Delete product</b>. Pick the project when asked.`,
        `<b>Recent activity</b> shows the last 5 changes. Tap <b>See all activity</b> for the rest.`,
        `<b>Product page inside a project:</b> shows the stock at each storage location and product owner, and its History.`,
        `Its <b>⋮</b> has <b>Edit product and photos</b>, <b>See in all projects</b>, <b>Low-stock warning</b>, <b>Correct stock count</b> and <b>Delete product</b>.`]],
      ['Adding, removing and moving stock', [
        `Open a product and tap <b>+ Add</b>, <b>− Remove</b> or <b>⇄ Move</b>. From the Inventory tab, pick the project first.`,
        `Pick the date (today is filled in) and the quantity. Add a note if you like, such as "10 for sections 15A". Tap a recent note under the box to reuse it.`,
        `<b>Add</b> asks for the storage location and product owner. Choose <b>+ New storage location…</b> or <b>+ New product owner…</b> to type a new one. Names the project uses show first, under <b>This project</b>.`,
        `<b>Remove</b> asks where the stock comes from, and won't take more than that spot holds.`,
        `<b>All</b> (next to − and + on Remove and Move): after you pick where it comes from, tap <b>All</b> to take everything at that spot. It shows how many are there, like <b>All 24</b>.`,
        `On a past date, stock added that day counts before stock removed that day, whichever you enter first. A past date can't take stock from a spot before the day it got there. If you see that message, pick a later date, or change the date the stock was added (tap that entry in History, then <b>Edit</b>).`,
        `<b>Move</b> takes stock from one storage location or product owner to another (for example Bin A to the truck, or to a new owner). The total stays the same; History shows one "Moved" entry.`,
        `<b>Move to another project</b> (leftover stock going to a new job): in <b>Move</b>, under <b>Move to</b>, pick the <b>Project</b>, then the storage location and product owner there. If the product isn't in that project yet, it's added there with the same description, photos and barcode (the low-stock warning starts off).`,
        `A move between projects shows in both Histories: "Moved 10 to Eastside" in one and "Moved 10 from Westgate" in the other. Tap either one to see both ends. <b>Edit</b>, <b>Delete</b> and <b>Undo</b> change both projects. Reports count it as moved out and moved in, not as added or used: a one-project report shows <b>Moved to other projects</b> and <b>Moved from other projects</b> under each product and in the Totals.`,
        `Each form shows the stock there and the total after the change.`,
        `Used more than one product? See <b>Removing several products at once</b>.`,
        `Add, Remove, Move and Correct stock count ask which <b>Team Member</b> is doing it. Pick a name or choose <b>+ New team member…</b>. Your last pick is filled in next time.`,
        `Made a mistake? Tap <b>Undo</b> at the bottom right after saving.`]],
      ['Removing several products at once', [
        `Use this at the end of a job or a day, when you used more than one product.`,
        `<b>Start:</b> open a project and tap <b>− Remove several products</b> above the list. Or tap it on the <b>Inventory</b> tab and pick the <b>Project</b>. It is also in the <b>⋮</b> menu.`,
        `Tick each product you used and enter how many. <b>All</b> takes everything at that spot. A product stored in more than one spot shows a box for each: fill in the ones you took from.`,
        `Tap the barcode button in the search box to scan a product and tick it.`,
        `Tap <b>Next</b>. Check the list, then pick the date and <b>Team Member</b> and add a note if you like. They are used for every product on the list.`,
        `Tap <b>Remove</b>. Everything is saved together, and each product gets its own entry in its History.`,
        `Made a mistake? Tap <b>Undo</b> right after to put it all back. Later on, open the entry in the product's History to edit or delete it.`,
        `What you ticked is kept if you leave the screen, until the end of the day. Tap <b>Clear all</b> to start over.`]],
      ['Low-stock warning', [
        `Open the product and tap <b>Low-stock warning</b> under the stock (or <b>⋮</b> › <b>Low-stock warning</b>).`,
        `Enter a number. At or below it, the product gets a red <b>Low</b> tag, its project counts it, and the red <b>Low</b> button lists it.`,
        `To turn one product's warning off but keep its number, switch off <b>Warn when it runs low</b> at the top. The row then says <b>Off</b>. Switch it on again to bring the warning back.`,
        `Leave the number empty to have no warning at all.`,
        `On an <b>Inventory</b> tab product page, you can set it for each project at once. The switch there turns it off in every project.`,
        `To turn off every low-stock warning: <b>Settings</b> › <b>App</b> › <b>Low-stock warnings</b>. While it's off there are no <b>Low</b> tags, counts, popups or Reorder list, and the warning boxes are hidden. Every product's number is kept for when you switch it back on.`,
        `You can also set it on Add inventory, when adding stock, or in <b>Edit product and photos</b>.`]],
      ['History and fixing mistakes', [
        `A product's History (its page inside a project) lists every change, newest first: date, added/removed/moved/count, quantity, storage location, product owner, team member, total before → after, and note.`,
        `Tap an entry to see its details.`,
        `<b>Edit</b> changes the date, quantity, storage location, product owner, team member or note. The stock adjusts, and the entry is marked <b>edited</b> with what it was before.`,
        `<b>Delete</b> removes the entry and puts the stock back.`,
        `<b>Shelf count is different?</b> Tap <b>⋮</b> › <b>Correct stock count</b>, pick the storage location and product owner, and enter the real number. The difference is saved as a "count" entry.`,
        `<b>"Not set":</b> old entries from before storage locations, owners and team members existed. Fix them with <b>Edit</b>, or <b>⇄ Move</b> the stock to the right place.`]],
      ['Lists: storage locations, owners and team members', [
        `Stock is counted separately for each storage location (for example Bin A, Truck) and product owner. All projects share one list of each.`,
        `Tap <b>Lists</b>, then <b>Storage Locations</b>, <b>Product Owners</b> or <b>Team Members</b> at the top (or swipe).`,
        `Tap <b>+ Add</b> to add a name. Each name shows how many projects use it.`,
        `Tap a storage location or product owner to see what is stored there (or owned) and which projects use it. Tap <b>⋮</b> to rename or remove it.`,
        `Tap <b>🔎 See what came in and went out</b> to open Find activity for it.`,
        `<b>Location photos:</b> tap <b>+ Add photo</b>, take or choose a photo, and name it (like Door or Shelves). Add as many as you like.`,
        `Tap a photo to see it full size: swipe, pinch or double-tap to zoom, and use <b>Rename</b> or <b>Delete</b> at the bottom.`,
        `Tap a team member to see how much they added, removed and moved, and their latest entries, with each unit on its own. Tap <b>🔎 Search what they added, removed and moved</b> to open Find activity for them. Tap <b>⋮</b> to rename or remove them.`,
        `Renaming updates every project and History. Renaming to a name that is already on the list combines the two: the app asks first, because it can't be undone. Typing <b>bin a</b> when you have <b>Bin A</b> uses <b>Bin A</b>.`,
        `Removing takes a name off the list; History keeps it.`]],
      ['Counting a storage location', [
        `Use this to check everything on one shelf, bin or truck at once.`,
        `<b>Start:</b> tap <b>Lists</b> › <b>Storage Locations</b>, tap the location, then <b>✓ Count everything here</b>. Or on the <b>Inventory</b> tab tap <b>⋮</b> › <b>Count a storage location</b> and pick it.`,
        `You see every product recorded there, from all projects that aren't archived, grouped by project. Each card shows the <b>Recorded</b> number. Stock of archived projects on that spot is listed at the top but isn't counted.`,
        `<b>Right number?</b> Tap <b>✓ Matches</b>. The card turns green.`,
        `<b>Different?</b> Type what is actually there (or use <b>−</b> and <b>+</b>), then tap <b>✓ Use</b>. The card turns orange and shows how many more or fewer.`,
        `Made a mistake? Tap <b>Change</b> on the card.`,
        `If stock is added, removed or moved there after you checked a card, the card goes back to unchecked and says <b>Changed since you checked it</b>. Check it again.`,
        `The bar at the top shows how many you've checked. You can leave and come back later: the button then says <b>✓ Continue counting</b>. To throw the count away, tap <b>⋮</b> › <b>Start over</b>.`,
        `<b>Something here that the app has somewhere else?</b> Tap <b>+ Found something else here</b>, pick the project, product and product owner, and enter how many are here. Products already on the count say <b>on this count</b>: change those on their card. Not in the app at all? Use <b>Add inventory</b>.`,
        `Tap <b>Review and save</b>. You see only the changes (like 24 → 22), pick <b>Who counted?</b>, check the note, and tap <b>Save count</b>. Nothing changes before that.`,
        `Each difference is saved as a Count correction in History, Find activity and Reports. Products you didn't check stay as they were.`,
        `The location page then shows <b>Last counted</b>, who did it and how many were corrected.`]],
      ['Reports', [
        `Tap <b>Reports</b>, or open a project and tap <b>⋮</b> › <b>Reports</b>.`,
        `Tap a big button: <b>Stock &amp; reorder</b> (what to reorder, stock, totals), <b>Monthly use</b> (used each month), <b>Project total</b> (first entry to today) or <b>Detailed report</b> (everything, including who added or took what, and when).`,
        `Pick a project or All projects, and the dates from the <b>Dates</b> list.`,
        `<b>As of a day</b> shows the stock at the end of one day (tap <b>Today</b> for right now). Added and used need a date range, so they are grayed out.`,
        `<b>What's in the report:</b> tick the sections you want: Reorder list, Totals, Stock on hand, Used each month, By product, By storage location, By product owner, By team member, By note and Every entry. The app remembers it.`,
        `Stock on hand: tick <b>Added</b>, <b>Used</b>, <b>In stock</b>, <b>Low-stock level</b> and <b>Left before low</b>. Each one shows on its own labelled line under each product. Also <b>Closest to low first</b> and <b>Show storage locations</b>.`,
        `Tap <b>Filters</b> for one storage location, product owner, team member or product.`,
        `Tap a product in the Reorder list or Stock on hand to open it.`,
        `Tap <b>Preview report</b> to see the PDF page.`,
        `<b>Print / save PDF</b> prints it or saves a PDF to email (on iPhone, tap Share on the print screen). <b>Share spreadsheet</b> sends a CSV with the same sections.`,
        `Files are named like "Stock &amp; reorder - Westgate - 2026-12-14" (As of a day uses the picked day). A report with every entry also sends a spreadsheet ending in "entries".`]],
      ['Find activity', [
        `Tap <b>Reports</b> › <b>Find activity</b> to see what was added, moved or removed.`,
        `Tap the <b>What happened</b> buttons: Added, Removed, Moved out, Moved in, Count fixes (blue = on).`,
        `Pick a <b>Storage Location</b>, <b>Project</b> and <b>Dates</b>, or type a part number, description or note in <b>Search</b>. <b>More filters</b> has Product Owner, Team Member and Product.`,
        `Example: to see what was taken from the office, leave <b>Removed</b> and <b>Moved out</b> on and pick <b>Office</b>.`,
        `Results show the total, a <b>By product</b> table and every entry by day. Tap an entry to open the product.`,
        `With no Storage Location picked, moves between storage locations (and, in All projects, between projects) are listed but not counted as taken, because the stock is still yours.`,
        `Tap <b>Preview report</b>, then <b>Print / save PDF</b> or <b>Share spreadsheet</b> to send it.`,
        `It remembers your last search. Tap <b>Start over</b> to clear it.`,
        `You can also open it from a storage location, product owner or team member on the <b>Lists</b> tab, or a product on the <b>Inventory</b> tab. It then starts on <b>All time</b>.`]],
      ['Backup, restore and export', [
        `Your inventory is only on this phone, so back up now and then.`,
        `<b>Back up:</b> Settings › <b>Your data</b> › <b>Back up now</b>, then <b>Save to phone (Downloads)</b>. With lots of photos this takes a little while, so keep the app open.`,
        `<b>Copy it off your phone:</b> open the <b>Google Drive</b> app, tap <b>+</b> › <b>Upload</b>, open <b>Downloads</b> and tap the file. On an iPhone you can also tap <b>Share or save…</b>.`,
        `The file holds every project, product, photo, storage location, product owner, team member and History entry. It's a .zip, so you can open it on a computer to see the photos. The app checks the file before you save it.`,
        `When a backup is overdue, a red <b>Last backup</b> line shows at the top of Settings › <b>App</b>, and the Projects screen reminds you after 7 days. Turn the reminder off with <b>Backup reminder</b>.`,
        `<b>Restore:</b> tap <b>Restore from backup</b> and pick the file (.zip, or .json from before version 1.38). If it's in Google Drive, download it to your phone first. Check what's in it, then tap <b>Replace</b> to swap everything on this phone for it.`,
        `Restored the wrong file? Tap <b>Undo last restore</b>.`,
        `<b>Export:</b> tap <b>Export to spreadsheet (CSV)</b> (or a project's <b>⋮</b> › <b>Export to spreadsheet (CSV)</b>). Pick a project or All projects, and the <b>Stock list</b> and/or <b>History</b>. Opens in Excel, Google Sheets or Numbers. Files are named like "Stock list - Westgate - 2026-12-23".`]],
      ['Deleting and Undo', [
        `Tap Settings › <b>Your data</b> and scroll to <b>Delete data</b>.`,
        `<b>Delete inventory:</b> tick products (or <b>Select all</b> under a project) and tap <b>Delete</b>. The projects stay.`,
        `<b>Delete projects:</b> tick the projects and tap <b>Delete</b>.`,
        `<b>Delete all data:</b> type <b>DELETE</b> to confirm. Team members, units you added and your settings stay.`,
        `Each one offers <b>Back up first</b>.`,
        `One product: <b>⋮</b> › <b>Delete product</b>. One project: its <b>⋮</b> › <b>Delete project</b>.`,
        `A safety copy is kept. Tap <b>Undo</b> straight away, or <b>Undo last delete</b> in Settings › <b>Your data</b>. Only the last restore or delete can be undone.`]],
      ['Sharing the app', [
        `Tap Settings › <b>App</b> and scroll to <b>Share this app</b>.`,
        `Tap <b>Copy</b> to copy the link, or <b>Share…</b> to send it by text, email or another app.`,
        `Person next to you? Tap <b>Show QR code</b> and have them point their camera at it.`,
        `They open the link, then tap <b>Add to Home screen</b> (or <b>Install app</b>) so it opens like an app.`,
        `Each person gets their own separate copy. Nothing you add shows on their phone, and nothing is synced.`]],
      ['Appearance: theme and color', [
        `Go to <b>Settings</b> › <b>App</b> › <b>Appearance</b>.`,
        `<b>Theme</b>: pick <b>Match phone</b> (light or dark, like your phone), <b>Light</b>, <b>Dark</b> or <b>High contrast</b>.`,
        `<b>High contrast</b> is for bright sun on site: black text on white, thick outlines and bold text.`,
        `<b>Color</b>: tap <b>Blue</b>, <b>Teal</b>, <b>Purple</b>, <b>Orange</b> or <b>Graphite</b>. It colors buttons, links and the tab you're on. Green for Add and red for Remove always stay the same.`,
        `Your choice is kept on this phone, and printed reports are not affected.`]],
      ['Updates and your data', [
        `The app checks for updates when you open it. It refreshes once by itself and shows <b>What's New</b> (also in Settings › <b>App</b>). Your data is not affected.`,
        `The version and build are in Settings › <b>App</b>, under <b>About</b>.`,
        `Everything is stored only on this phone and works with no internet. Nothing is sent anywhere unless you share a backup, report or export file yourself.`,
        `Settings › <b>Your data</b> › <b>Storage on this phone</b> shows the space used and whether it is <b>Kept safe from clean-up</b>.`,
        `Deleting the app or clearing this site's browser data erases everything, so keep a recent backup.`]],
    ];
    return h(`<div class="help">${topics.map(([t, b]) => `
      <details class="card"><summary>${esc(t)}</summary><ul>${b.map(x => `<li>${x}</li>`).join('')}</ul></details>`).join('')}</div>`);
  }

  /** Popup after an update: every release newer than the build last seen on this phone. */
  async function maybeShowWhatsNew() {
    if (!RELEASES.length) return;
    let seen = parseInt(ls.get('seenBuild'), 10);
    if (isNaN(seen)) {
      // No record yet. Phones that used build 1 (before this existed) already have
      // projects, so show them the news; a brand-new install starts quietly.
      const hasData = (await DB.listProjects().catch(() => [])).length > 0;
      seen = hasData ? 1 : APP_BUILD;
    }
    ls.set('seenBuild', String(APP_BUILD));
    const fresh = RELEASES.filter(r => r.build > seen);
    if (!fresh.length || $sheetRoot.children.length) return;
    sheet(`<h3>What's New</h3>
      <p class="desc" style="margin-top:-8px">You're now on ${verLabel(RELEASES[0])}${fresh.length > 1 ? `. Here's everything from the ${fresh.length} updates you missed.` : '.'}</p>
      <div class="whatsnew">${fresh.map((r, i) => releaseHtml(r, i === 0)).join('')}</div>
      <div class="actions"><button class="btn" data-a="all">See all in Settings</button><button class="btn primary" data-a="ok">Got it</button></div>`,
      (el, close) => {
        el.querySelector('[data-a=ok]').onclick = close;
        el.querySelector('[data-a=all]').onclick = () => { close(); go('#/settings/new'); };
      });
  }

  // ---------- archived projects (1.31) ----------
  const archDay = (iso) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  function archivedBannerHtml(project, small = false) {
    return `<div class="card banner arch-banner">
      <div class="grow"><b>Archived ${esc(archDay(project.archivedAt))}</b><br>${small ? 'This project is finished. Look-only.' : 'Look-only.'} Unarchive to add, remove or move stock.</div>
      <button type="button" class="btn primary" data-a="unarchive">Unarchive</button></div>`;
  }
  function wireArchivedBanner(frag, project) {
    const b = frag.querySelector('[data-a=unarchive]');
    if (b) b.onclick = async () => {
      await DB.setArchived(project.id, false);
      toast(`${project.name} is back in Projects`);
      render();
    };
  }
  function archivedBlock(project) {
    setChrome({ title: project.name, back: `#/p/${project.id}` });
    const frag = h(`<div>${archivedBannerHtml(project)}</div>`);
    wireArchivedBanner(frag, project);
    return frag;
  }
  /** Asks, then archives. Warns when stock is still in the project. */
  async function archiveProject(project, { offered = false } = {}) {
    const products = await DB.listProducts(project.id);
    const withStock = products.filter(p => p.stock > 0).length;
    const ok = await new Promise((resolve) => {
      sheet(`<h3>${offered ? `All stock in ${esc(project.name)} is used up` : `Archive ${esc(project.name)}?`}</h3>
        <p class="desc">${offered ? 'Is this project finished? Archiving hides it from Projects, the Inventory tab and the project lists. Its History stays for Reports. You can unarchive it any time.'
          : 'It will be hidden from Projects, the Inventory tab, the Add inventory and Move pickers, and low-stock counts. Its products and History stay, and it still shows in Reports and Find activity. You can unarchive it any time.'}</p>
        ${withStock ? `<div class="card banner arch-warn"><b>${plural(withStock, 'product')} still ${withStock === 1 ? 'has' : 'have'} stock here.</b> To keep using ${withStock === 1 ? 'it' : 'them'}, move ${withStock === 1 ? 'it' : 'them'} to another project first (product page › Move › Project).</div>` : ''}
        <div class="actions"><button class="btn" data-a="no">${offered ? 'Not now' : 'Cancel'}</button><button class="btn primary" data-a="ok">Archive</button></div>`,
        (el, close) => {
          el.querySelector('[data-a=no]').onclick = () => { close(); resolve(false); };
          el.querySelector('[data-a=ok]').onclick = () => { close(); resolve(true); };
        }, { onDismiss: () => resolve(false) });
    });
    if (!ok) return false;
    await DB.setArchived(project.id, true);
    // from the project's own page go to Projects; otherwise stay (the page shows it's archived)
    if (curHash() === `#/p/${project.id}` || !offered) go('#/', true); else render();
    toast(`${project.name} archived`, [{ label: 'Undo', run: async () => { await DB.setArchived(project.id, false); render(); } }]);
    return true;
  }
  /** After stock leaves a project: when nothing is left in it, offer to archive it.
   *  Resolves true when the user archived it. */
  async function offerArchiveIfEmpty(projectId) {
    const project = await DB.getProject(projectId);
    if (!project || project.archivedAt) return false;
    const products = await DB.listProducts(projectId);
    if (!products.length || products.some(p => p.stock > 0)) return false;
    return archiveProject(project, { offered: true });
  }

  /** Project <option>s for Reports, Find activity and Export: active projects first, then
   *  archived ones under an "Archived" group. */
  function projOptionsHtml(projects, cur) {
    const opt = (p) => `<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''}>${esc(p.name)}</option>`;
    const sorted = projects.slice().sort((a, b) => natCmp(a.name, b.name));
    const arch = sorted.filter(p => p.archivedAt);
    return sorted.filter(p => !p.archivedAt).map(opt).join('') +
      (arch.length ? `<optgroup label="Archived">${arch.map(opt).join('')}</optgroup>` : '');
  }

  function viewArchived() {
    return (async () => {
      setChrome({ title: 'Archived projects', back: '#/' });
      const projects = (await DB.listProjects()).filter(p => p.archivedAt);
      return h(`<div>
        <p class="page-desc">Finished projects. Their History stays for Reports and Find activity. Open one to look back or unarchive it.</p>
        ${projects.length ? `<div class="list">${projects.map(p => `
          <a class="card row" href="#/p/${p.id}">
            <div class="proj-icon arch">${esc((p.name.trim()[0] || '?').toUpperCase())}</div>
            <div class="grow"><div class="t wrap2">${esc(p.name)}</div>
              <div class="s">${plural(p.items, 'product')}<br>Archived ${esc(archDay(p.archivedAt))}</div></div>
            ${ICON.chev}
          </a>`).join('')}</div>`
        : `<div class="empty">${ICON.box}<b>No archived projects</b>Archive a finished project from its ⋮ menu.</div>`}
      </div>`);
    })();
  }

  function notFound() {
    setChrome({ title: 'Not found', back: '#/' });
    return h(`<div class="empty"><b>Nothing here</b>This item may have been deleted.</div>`);
  }

  // ---------- router ----------
  // Build 41: the phone's Back button closes what is on top first (a form, the scanner, the
  // camera, a photo, Preview report) and only then leaves the screen. Each thing on top adds one
  // history entry for the same address, a "layer", so Back has something to use up. Every
  // entry's state is { i: its place in this app's history, layer: how many things were on top }.
  // pump() keeps the two in step: it adds a layer when something opens, and goes back over
  // the leftover ones when something was closed with its own button.
  let pos = history.state?.i || 0, shown = location.hash, unwinding = 0;
  const navQ = [];                 // screen changes waiting for the layers to be used up
  let leave = null;                // unsaved changes on Edit product: { back }, Back asks first
  history.replaceState({ i: pos, layer: history.state?.layer || 0 }, '');
  const depthNow = () => history.state?.layer || 0;
  const wantDepth = () => $sheetRoot.children.length + (document.documentElement.classList.contains('previewing') ? 1 : 0) + (leave ? 1 : 0);
  function pump() {
    while (!unwinding) {
      const have = depthNow(), want = navQ.length ? 0 : wantDepth();
      if (have > want) {
        unwinding = setTimeout(() => { unwinding = 0; pump(); }, 800);   // in case the browser ignores it
        history.go(want - have);
      } else if (navQ.length) navQ.shift()();
      else if (have < want) history.pushState({ i: pos, layer: have + 1 }, '');
      else return;
    }
  }
  const setLeave = (x) => { leave = x; pump(); };
  /** Clears what is on top, then runs fn (a screen change). Runs right away when nothing is on top. */
  function settle(fn) { leave = null; dismissAll(); navQ.push(fn); pump(); }
  async function askLeave() {
    const back = leave?.back;
    if (await confirmSheet('Leave without saving?', 'The changes you made to this product will be lost.', 'Discard changes', 'Keep editing')) goBack(back);
  }
  const tryBack = (hash) => { if (leave) askLeave(); else goBack(hash); };

  window.addEventListener('popstate', () => {
    if (location.hash !== shown) return;            // another screen: hashchange does it
    if (unwinding) { clearTimeout(unwinding); unwinding = 0; pump(); return; }
    if (depthNow() < wantDepth()) {                 // Back was pressed with something on top
      const top = $sheetRoot.lastElementChild;
      if (top) top._dismiss?.();
      else if (document.documentElement.classList.contains('previewing')) { setPreview(false); window.scrollTo(0, 0); }
      else if (leave) askLeave();
    }
    pump();
  });

  /** Return to the parent screen: pop history when we came from it, else replace. */
  function goBack(hash) {
    settle(() => {
      if (pos > 0) { history.back(); return; }
      history.replaceState({ i: pos, layer: 0 }, '', hash); shown = location.hash; render();
    });
  }

  function go(hash, replace = false) {
    settle(() => {
      if (replace) { history.replaceState({ i: pos, layer: 0 }, '', hash); shown = location.hash; render(); } else location.hash = hash;
    });
  }

  // 1.25: the floating Add inventory / New project button shrinks to a round + while
  // scrolling down a list, so it doesn't sit over the products, and comes back
  // at the top or when scrolling up.
  let fabY = 0;
  window.addEventListener('scroll', () => {
    const y = window.scrollY, fab = document.querySelector('.fab');
    if (fab) fab.classList.toggle('mini', y > 80 && y > fabY);
    fabY = y;
  }, { passive: true });

  // ---------- tabs (1.8) ----------
  // Five top-level tabs (1.10 build 12: Projects, Inventory, Lists, Reports, Settings). 'inv' is the
  // Projects tab (it was called Inventory in 1.8); 'all' is the all-projects Inventory.
  // Lists has three sub-tabs; swiping moves through them before moving to the next tab.
  // Switching tabs replaces the history entry instead of adding one, so the ‹ back
  // button inside a project still goes to the parent screen. Projects remembers the
  // project or product you had open.
  const TABS = ['inv', 'all', 'lst', 'rep', 'set'];
  const TAB_ROOT = { inv: '#/', all: '#/inventory', rep: '#/reports', lst: '#/lists', set: '#/settings' };
  const curHash = () => location.hash || '#/';
  const tabOf = (hash) => /^#\/inventory/.test(hash) ? 'all' : /^#\/reports/.test(hash) ? 'rep' : /^#\/(lists|count)/.test(hash) ? 'lst' : /^#\/settings/.test(hash) ? 'set' : 'inv';
  const listSubOf = (hash) => { const m = /^#\/lists(?:\/(locations|owners|team))?$/.exec(hash); return m ? (m[1] || lastList.get()) : null; };
  const setSubOf = (hash) => { const m = /^#\/settings(?:\/(app|data))?$/.exec(hash); return m ? (m[1] || lastSet.get()) : null; };
  const isTabRoot = (hash) => /^(#\/?)?$/.test(hash) || hash === '#/inventory' || hash === '#/reports' || !!setSubOf(hash) || !!listSubOf(hash);
  // forms and the delete screens have their own bottom buttons, so no tab bar there
  const noTabs = (hash) => /^#\/(p\/[^/]+\/(new|remove)|i\/[^/]+\/edit|inventory\/(new|remove)|inventory\/[^/]+\/edit|settings\/delete|count\/)/.test(hash);
  let slideDir = 0;

  function updateTabs() {
    const hash = curHash(), tab = tabOf(hash);
    if (tab === 'inv' && !noTabs(hash)) ss.set('invHash', hash);
    const show = !noTabs(hash);
    $tabbar.hidden = !show;
    document.body.classList.toggle('has-tabs', show);
    for (const a of $tabbar.querySelectorAll('a')) {
      const on = a.dataset.tab === tab;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
  }

  async function switchTab(tab) {
    const from = tabOf(curHash());
    let target = TAB_ROOT[tab];
    if (tab === 'lst') target = listHash(lastList.get());
    if (tab === 'inv' && from !== 'inv') {
      // back to the project or product that was open, if it still exists
      const m = (ss.get('invHash') || '').match(/^#\/(p|i)\/([^/]+)$/);
      if (m && await (m[1] === 'p' ? DB.getProject(m[2]) : DB.getProduct(m[2])).catch(() => null)) target = m[0];
    }
    if (tab === 'set') target = setHash(lastSet.get());
    if (target === curHash() || (tab === 'lst' && from === 'lst' && listSubOf(curHash())) || (tab === 'set' && setSubOf(curHash()))) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    slideDir = Math.sign(TABS.indexOf(tab) - TABS.indexOf(from));
    go(target, true);
    reloadIfUpdated();
  }

  $tabbar.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-tab]');
    if (!a) return;
    e.preventDefault();
    switchTab(a.dataset.tab);
  });

  // Swipe left/right on the main screens to change tab (on Lists, sub-tab first). Not inside a
  // project (it would fire while scrolling), not from the screen edges (the
  // phone's own back gesture), and not on text boxes or while a sheet is open.
  let swipe = null;
  document.addEventListener('touchstart', (e) => {
    swipe = null;
    if (e.touches.length !== 1 || !isTabRoot(curHash()) || $sheetRoot.children.length) return;
    if (document.documentElement.classList.contains('previewing')) return;
    const t = e.touches[0];
    if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
    if (e.target.closest('input, textarea, select, .tabbar, .toast, .gallery')) return;
    swipe = { x: t.clientX, y: t.clientY, t: Date.now() };
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!swipe) return;
    const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    const quick = Date.now() - swipe.t < 800;
    swipe = null;
    if (!quick || Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return;
    const sub = listSubOf(curHash());
    if (sub) {
      const j = LIST_KEYS.indexOf(sub) + (dx < 0 ? 1 : -1);
      if (j >= 0 && j < LIST_KEYS.length) { slideDir = dx < 0 ? 1 : -1; go(listHash(LIST_KEYS[j]), true); return; }
    }
    const ssub = setSubOf(curHash());
    if (ssub) {
      const j = SET_KEYS.indexOf(ssub) + (dx < 0 ? 1 : -1);
      if (j >= 0 && j < SET_KEYS.length) { slideDir = dx < 0 ? 1 : -1; go(setHash(SET_KEYS[j]), true); return; }
    }
    const i = TABS.indexOf(tabOf(curHash())) + (dx < 0 ? 1 : -1);
    if (i >= 0 && i < TABS.length) switchTab(TABS[i]);
  }, { passive: true });
  document.addEventListener('touchcancel', () => { swipe = null; }, { passive: true });

  let renderSeq = 0;
  let afterRender = null;          // runs once, after the next screen is drawn
  async function render() {
    const seq = ++renderSeq;
    leave = null;
    setPreview(false);
    const parts = (location.hash.replace(/^#\/?/, '') || '').split('/').filter(Boolean);
    let node;
    try {
      await refreshNames();
      if (parts[0] === 'p' && parts[2] === 'new') node = await viewProductForm(parts[1]);
      else if (parts[0] === 'p' && parts[2] === 'remove') node = await viewRemoveMany(parts[1]);
      else if (parts[0] === 'p' && parts[2] === 'places') node = await viewLists('locations'); // before 1.10
      else if (parts[0] === 'p' && parts[1]) node = await viewProject(parts[1]);
      else if (parts[0] === 'archived') node = await viewArchived();
      else if (parts[0] === 'i' && parts[2] === 'edit') node = await viewProductForm(null, parts[1]);
      else if (parts[0] === 'i' && parts[1]) node = await viewProduct(parts[1]);
      else if (parts[0] === 'settings' && parts[1] === 'new') node = viewWhatsNew();
      else if (parts[0] === 'settings' && parts[1] === 'help') node = viewHelp();
      else if (parts[0] === 'inventory' && parts[1] === 'new') node = await viewProductForm(null, null, true);
      else if (parts[0] === 'inventory' && parts[1] === 'remove') node = await viewRemoveMany();
      else if (parts[0] === 'inventory' && parts[1] && parts[2] === 'edit') node = await viewProductForm(null, null, false, decodeURIComponent(parts[1]));
      else if (parts[0] === 'inventory' && parts[1]) node = await viewInventoryItem(decodeURIComponent(parts[1]));
      else if (parts[0] === 'inventory') node = await viewInventory();
      else if (parts[0] === 'count' && parts[1] && parts[2] === 'review') node = await viewCountReview(decodeURIComponent(parts[1]));
      else if (parts[0] === 'count' && parts[1]) node = await viewCount(decodeURIComponent(parts[1]));
      else if (parts[0] === 'reports' && parts[1] === 'activity') node = await viewActivity();
      else if (parts[0] === 'reports') node = await viewReports();
      else if (parts[0] === 'settings' && parts[1] === 'people') node = await viewLists('team'); // before 1.10
      else if (parts[0] === 'lists' && parts[1] === 'team' && parts[2]) node = await viewPerson(decodeURIComponent(parts[2]));
      else if (parts[0] === 'lists' && LIST_WORD[parts[1]] && parts[2]) node = await viewListItem(parts[1], decodeURIComponent(parts[2]));
      else if (parts[0] === 'lists') node = await viewLists(parts[1]);
      else if (parts[0] === 'settings' && parts[1] === 'delete-items') node = await viewDeleteItems();
      else if (parts[0] === 'settings' && parts[1] === 'delete') node = await viewDeleteProjects();
      else if (parts[0] === 'settings') node = await viewSettings(parts[1]);
      else node = await viewHome();
    } catch (err) {
      console.error(err);
      node = h(`<div class="empty"><b>Something went wrong</b>${esc(err.message || err)}</div>`);
    }
    if (seq !== renderSeq) return;
    justRenamed = null;
    const keepScroll = render.lastHash === location.hash;
    const y = window.scrollY;
    $view.replaceChildren(node);
    render.lastHash = location.hash;
    updateTabs();
    $view.classList.remove('slide-l', 'slide-r');
    if (slideDir) { void $view.offsetWidth; $view.classList.add(slideDir > 0 ? 'slide-l' : 'slide-r'); slideDir = 0; }
    window.scrollTo(0, keepScroll ? y : 0);
    // free photo URLs no longer on screen
    const live = new Set([...$view.querySelectorAll('img[src^="blob:"]')].map(i => i.getAttribute('src')));
    urls = urls.filter(u => live.has(u) || (URL.revokeObjectURL(u), false));
    if (afterRender) { const fn = afterRender; afterRender = null; fn(); }
  }

  window.addEventListener('hashchange', () => {
    leave = null; dismissAll();
    if (history.state?.i == null) { pos++; history.replaceState({ i: pos, layer: 0 }, ''); } else pos = history.state.i;   // new screen, or one we've been on
    shown = location.hash;
    clearTimeout(unwinding); unwinding = 0;
    render(); reloadIfUpdated(); pump();
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted) render(); });

  // ---------- boot ----------
  /** Build 16: an Add inventory form that wasn't saved (for example the phone closed the
   *  browser while it was open) is offered again when the app starts somewhere else. */
  async function offerDraft() {
    const d = await DB.getDraft().catch(() => null);
    if (!d || Date.now() - d.at >= DRAFT_DAYS * 864e5 || !d.route || location.hash === d.route) return;
    if ($sheetRoot.firstElementChild) return;     // What's New is showing
    toast('You have an Add inventory form that wasn\'t saved', [{ label: 'Open it', run: () => go(d.route) }]);
  }
  DB.open().then(render).then(maybeShowWhatsNew).then(offerDraft).catch(err => {
    $view.replaceChildren(h(`<div class="empty"><b>Storage unavailable</b>${esc(err.message || err)}<br>Private browsing can block on-device storage.</div>`));
  });
  DB.persist();

  let canSW = false;
  try { canSW = 'serviceWorker' in navigator && window.isSecureContext && window.top === window; } catch {}
  // ---------- updates ----------
  // A new sw.js installs the new files and takes over right away (skipWaiting +
  // clients.claim), which fires 'controllerchange'. We then reload once so the
  // new app.js runs and shows What's New. The reload waits while the user is
  // busy (a sheet is open, or the add/edit product form is on screen).
  let updateReady = false, reloading = false;
  const busy = () => $sheetRoot.children.length > 0 || /^#\/(p\/[^/]+\/new|i\/[^/]+\/edit|inventory\/new|inventory\/[^/]+\/edit)/.test(location.hash);
  function reloadIfUpdated() {
    if (!updateReady || reloading || busy()) return;
    reloading = true;
    location.reload();
  }
  // Re-check when a sheet closes (sheets are removed from #sheetRoot).
  new MutationObserver(() => { pump(); setTimeout(reloadIfUpdated, 300); }).observe($sheetRoot, { childList: true });

  if (canSW) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return;       // first install, not an update
      updateReady = true;
      reloadIfUpdated();
    });
    // updateViaCache:'none' makes the phone always fetch sw.js fresh, skipping the HTTP cache.
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
        else reloadIfUpdated();       // safe moment: app is in the background
      });
      window.addEventListener('online', check);
    }).catch(() => {});
  }
})();
