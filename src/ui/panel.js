// Left panel: site name and status, then collapsible sections (Site, Radars, Cameras,
// Buildings, Vegetation, Fences, Areas). Each section lists its items; "+" starts the
// matching add or draw tool. The edit form for the selection is docked below (editor.js).

import { store, on, select, setUi, updateSite } from '../state.js';
import { setTool } from '../map/tools.js';
import { fileAction } from './fileActions.js';
import { $, esc, fmt, ICONS } from './dom.js';

const SECTIONS = [
  { id: 'site', label: 'Site' },
  { id: 'radars', label: 'Radars', tool: 'place-radar', addTip: 'Add a radar' },
  { id: 'cameras', label: 'Cameras', tool: 'place-camera', addTip: 'Add a PTZ camera' },
  { id: 'buildings', label: 'Buildings', tool: 'draw-building', addTip: 'Draw a building' },
  { id: 'vegetation', label: 'Vegetation', tool: 'draw-vegetation', addTip: 'Draw trees or bushes' },
  { id: 'fences', label: 'Fences', tool: 'draw-fence', addTip: 'Draw a fence' },
  { id: 'areas', label: 'Areas', tool: 'draw-area', addTip: 'Draw a coverage area' },
];

const SITE_ACTIONS = [
  ['settings', 'settings', 'Site settings'],
  ['new', 'plus', 'New site'],
  ['open', 'folder', 'Open site file'],
  ['save', 'save', 'Save site file'],
  ['import', 'download', 'Import GeoJSON / KML'],
  ['demo', 'refresh', 'Load demo site'],
];

const CARET = '<svg class="caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';

export function startPanel() {
  renderHead();
  const panel = $('#panel');
  const tree = $('#tree');
  tree.addEventListener('click', (e) => {
    const t = e.target.closest('[data-add],[data-sec],[data-select],[data-site]');
    if (!t) return;
    if (t.dataset.add) { e.stopPropagation(); setTool(t.dataset.add); return; }
    if (t.dataset.sec) return toggleSection(t.dataset.sec);
    if (t.dataset.select) {
      const [kind, id] = t.dataset.select.split(':');
      select({ kind, id });
      return;
    }
    if (t.dataset.site === 'settings') select({ kind: 'site', id: 'site' });
    else fileAction(t.dataset.site);
  });
  tree.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.sec) { e.preventDefault(); toggleSection(e.target.dataset.sec); }
  });
  $('#panelHead').addEventListener('click', (e) => {
    if (e.target.closest('.sheet-toggle')) panel.classList.toggle('is-collapsed');
  });
  // On a phone, start with the sheet folded so the map is visible.
  if (window.matchMedia('(max-width: 720px)').matches) panel.classList.add('is-collapsed');

  for (const topic of ['site', 'selection', 'results']) on(topic, renderTree);
  on('ui', (patch) => {
    if (!patch || 'tool' in patch || 'closedSections' in patch) renderTree();
    if (!patch || 'status' in patch) renderStatus();
  });
  on('site', () => {
    const name = $('#siteName');
    if (document.activeElement !== name) name.value = store.site.name;
  });
  renderTree();
}

function renderHead() {
  $('#panelHead').innerHTML = `
    <div class="brand">
      <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="6" fill="#1d1f20"/><path d="M9 22a10 10 0 0 1 14-14" stroke="#f39c32" stroke-width="2.5" fill="none" stroke-linecap="round"/><path d="M13 22a6 6 0 0 1 9-8" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round"/><circle cx="22" cy="22" r="2.5" fill="#fff"/></svg>
      <span class="brand-name">Site Planner</span><span class="brand-tag">POC</span>
    </div>
    <div class="head-row">
      <input id="siteName" class="site-name" aria-label="Site name" spellcheck="false">
      <button class="sheet-toggle" aria-label="Show or hide the site list">${ICONS.chevronDown}</button>
    </div>
    <div id="status" class="status" aria-live="polite"></div>`;
  const name = $('#siteName');
  name.value = store.site.name;
  name.addEventListener('input', () => updateSite((s) => { s.name = name.value || 'Untitled site'; }));
  renderStatus();
}

function renderStatus() {
  const el = $('#status');
  if (!el) return;
  const s = store.ui.status;
  el.textContent = s || 'Saved in this browser';
  el.classList.toggle('is-busy', /…$/.test(s));
}

function toggleSection(id) {
  const closed = new Set(store.ui.closedSections);
  if (closed.has(id)) closed.delete(id); else closed.add(id);
  setUi({ closedSections: [...closed] });
}

const isSel = (kind, id) => store.selection?.kind === kind && store.selection.id === id;

function row({ kind, id, icon, color, title, meta = '' }) {
  return `<button class="row ${isSel(kind, id) ? 'is-selected' : ''}" data-select="${kind}:${esc(id)}">
    <span class="ic" ${color ? `style="--c:${esc(color)}"` : ''}>${ICONS[icon]}</span><span class="t">${esc(title)}</span><span class="m">${meta}</span></button>`;
}

function itemsFor(id) {
  const { site, results } = store;
  const stats = results?.sensorStats ?? {};
  switch (id) {
    case 'site':
      return SITE_ACTIONS.map(([act, icon, label]) => `<button class="row ${act === 'settings' && store.selection?.kind === 'site' ? 'is-selected' : ''}" data-site="${act}"><span class="ic">${ICONS[icon]}</span><span class="t">${label}</span></button>`);
    case 'radars':
      return site.sensors.filter((s) => s.type === 'radar').map((s) => row({
        kind: 'sensor', id: s.id, icon: 'radar', color: s.color, title: s.name,
        meta: `${s.model}${stats[s.id] ? ` · ${fmt.pct(stats[s.id].coveragePct)}` : ''}`,
      }));
    case 'cameras':
      return site.sensors.filter((s) => s.type === 'camera').map((s) => row({
        kind: 'sensor', id: s.id, icon: 'camera', color: s.color, title: s.name,
        meta: stats[s.id] ? fmt.pct(stats[s.id].coveragePct) : '',
      }));
    case 'buildings':
      return site.buildings.filter((b) => b.kind !== 'vegetation').map((b) => row({ kind: 'building', id: b.id, icon: 'building', color: '#9aa3ad', title: b.name, meta: `${fmt.num(b.heightM, 0)} m` }));
    case 'vegetation':
      return site.buildings.filter((b) => b.kind === 'vegetation').map((b) => row({ kind: 'building', id: b.id, icon: 'vegetation', color: '#7fb069', title: b.name, meta: `${fmt.num(b.heightM, 0)} m` }));
    case 'fences':
      return site.fences.map((f) => row({ kind: 'fence', id: f.id, icon: 'fence', color: '#c8a26a', title: f.name, meta: `${fmt.num(f.heightM, 1)} m` }));
    case 'areas':
      return site.areas.map((a) => {
        const st = results?.areaStats?.[a.id];
        return row({ kind: 'area', id: a.id, icon: 'area', color: '#e3e5e7', title: a.name, meta: st ? fmt.pct(st.combined.coveragePct) : '' });
      });
    default:
      return [];
  }
}

function renderTree() {
  const tree = $('#tree');
  const closed = new Set(store.ui.closedSections);
  const scroll = tree.scrollTop;
  tree.innerHTML = SECTIONS.map((sec) => {
    const items = itemsFor(sec.id);
    const count = sec.id === 'site' ? '' : `<span class="n">(${items.length})</span>`;
    const add = sec.tool
      ? `<button class="sec-add ${store.ui.tool === sec.tool ? 'is-active' : ''}" data-add="${sec.tool}" title="${sec.addTip}" aria-label="${sec.addTip}">${ICONS.plus}</button>`
      : '';
    const body = items.length ? items.join('') : `<div class="row-empty">None yet. Press + to add.</div>`;
    return `<div class="sec ${closed.has(sec.id) ? 'is-closed' : ''}">
      <div class="sec-head" data-sec="${sec.id}" role="button" tabindex="0">${CARET}${sec.label}${count}<span class="spacer"></span>${add}</div>
      <div class="sec-body">${body}</div></div>`;
  }).join('');
  tree.scrollTop = scroll;
}
