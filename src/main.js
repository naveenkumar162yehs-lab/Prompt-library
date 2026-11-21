import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { initAtmosphere, setAtmosphereTheme, setAtmosphereScroll } from './scene.js';
import { clearDraft, deletePrompt as removePrompt, getDraft, getPreferences, readLibrary, removeCategory as deleteCategoryFromDb, saveCategory, saveDraft, savePreferences, savePrompt as persistPrompt, validateCurrentLibrary } from './storage.js';
import './style.css';

gsap.registerPlugin(ScrollTrigger);

// Curated astronomical palette reflecting nebula hues:
// Burnt Orange, Amber, Warm Highlight, Cosmic Violet, Rose Magenta, Cyan Ionization, Emerald Aurora, Deep Burgundy
const PALETTE = ['#B84B25', '#E99A3C', '#F6C77B', '#8E5AD6', '#D946EF', '#38BDF8', '#10B981', '#B91C1C'];
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const state = {
  prompts: [], categories: [], view: { kind: 'all', id: null }, query: '', expanded: null,
  preferences: {}, mode: 'library', form: null, previousView: { kind: 'all', id: null },
  writeBlocked: false, storageMessage: '', animContext: null, toastTimer: null, dialogReturnFocus: null,
  expandedCategories: new Set(),
  categoryMgmt: { parentId: null, showAll: false, catOpen: false, subOpen: false },
  activeContextMenuId: null,
  filterOpen: false,
};

function uid() {
  return globalThis.crypto?.randomUUID?.() || `npl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}

const icons = {
  star: '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" d="m12 3.5 2.62 5.32 5.88.85-4.25 4.14 1 5.85L12 16.9l-5.25 2.76 1-5.85L3.5 9.67l5.88-.85L12 3.5Z"/></svg>',
  filledStar: '<svg class="ui-icon icon-filled-star" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="m12 3.5 2.62 5.32 5.88.85-4.25 4.14 1 5.85L12 16.9l-5.25 2.76 1-5.85L3.5 9.67l5.88-.85L12 3.5Z"/></svg>',
  check: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m5 12.5 4.1 4.1L19 6.8"/></svg>',
  spark: '<svg class="ui-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 3 1.9 6.1L20 11l-6.1 1.9L12 19l-1.9-6.1L4 11l6.1-1.9L12 3Z"/></svg>',
  copy: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="8" y="8" width="11" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2"/></svg>',
  edit: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m14 5 5 5M5 19l4-.8L19 8a2.1 2.1 0 0 0-3-3L6 15l-1 4Z"/></svg>',
  terminal: '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>',
};

function normalize(value) { return value.trim().toLocaleLowerCase(); }

function categoryColor(category) { return PALETTE[((category?.colorIndex ?? 0) % PALETTE.length + PALETTE.length) % PALETTE.length]; }

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function setTheme(theme, persist = true) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', next === 'light' ? '#2b1a16' : '#070709');
  setAtmosphereTheme(next);
  if (persist) {
    state.preferences.theme = next;
    try { savePreferences({ theme: next }); } catch { showToast('Theme could not be saved on this device.', true); }
  }
}

function makeDialog(title, message, actions, { content = '', onOpen = null, allowEscape = true } = {}) {
  const dialog = $('#dialog');
  $('#dialog-title').textContent = title;
  $('#dialog-message').innerHTML = message;
  const actionsNode = $('#dialog-actions');
  actionsNode.replaceChildren();
  if (content) actionsNode.insertAdjacentHTML('beforebegin', content);
  else $('.dialog-extra')?.remove();
  actions.forEach((action) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `button ${action.primary ? 'button-primary' : action.danger ? 'button-danger' : 'button-quiet'}`;
    button.textContent = action.label;
    button.addEventListener('click', async () => {
      if (action.onClick) await action.onClick();
    });
    actionsNode.append(button);
  });
  dialog.oncancel = (event) => { if (!allowEscape) event.preventDefault(); };
  state.dialogReturnFocus = document.activeElement;
  dialog.showModal();
  if (onOpen) onOpen(dialog);
  return dialog;
}

function closeDialog() {
  const dialog = $('#dialog');
  if (dialog.open) dialog.close();
  $('.dialog-extra')?.remove();
  state.dialogReturnFocus?.focus?.();
}

function showToast(text, error = false) {
  const region = $('#toast-region');
  region.replaceChildren();
  const toast = document.createElement('div');
  toast.className = `toast${error ? ' toast-error' : ''}`;
  toast.setAttribute('role', error ? 'alert' : 'status');
  const mark = document.createElement('span');
  mark.className = 'toast-mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.innerHTML = error ? '!' : icons.check;
  const message = document.createElement('span');
  message.textContent = text;
  toast.append(mark, message);
  region.append(toast);
  gsap.fromTo(toast, { y: 12, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.28, ease: 'power2.out' });
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => gsap.to(toast, { y: 6, autoAlpha: 0, duration: 0.2, onComplete: () => toast.remove() }), 3200);
}

function sectionName() {
  if (state.view.kind === 'all') return 'All Prompts';
  if (state.view.kind === 'important') return 'Important';
  if (state.view.kind === 'category') return state.categories.find((category) => category.id === state.view.id)?.name || 'Category';
  return 'Settings';
}

// The filter always mirrors the active view: 'all' | 'important' | categoryId
function currentFilterValue() {
  if (state.view.kind === 'important') return 'important';
  if (state.view.kind === 'category') return state.view.id;
  return 'all';
}

function sortedPrompts() {
  const q = normalize(state.query);
  return state.prompts.filter((prompt) => {
    // Sidebar view and filter are the same selection, so only the view decides the dataset
    const inView = state.view.kind === 'all' || (state.view.kind === 'important' && prompt.important)
      || (state.view.kind === 'category' && prompt.categoryId === state.view.id);
    if (!inView) return false;

    // Search query
    return !q || normalize(prompt.title).includes(q);
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

function updateNavBadges() {
  const allCount = state.prompts.length;
  const importantCount = state.prompts.filter((p) => p.important).length;
  const allBadge = $('#nav-badge-all');
  const impBadge = $('#nav-badge-important');
  if (allBadge) allBadge.textContent = String(allCount);
  if (impBadge) impBadge.textContent = String(importantCount);

  // Update star counter on header
  const starCounterVal = $('#star-counter-val');
  if (starCounterVal) starCounterVal.textContent = String(allCount);
}

function renderSidebar() {
  $$('.nav-item[data-view]').forEach((button) => button.classList.toggle('is-active', button.dataset.view === state.view.kind && state.view.kind !== 'category'));
  
  const categoryNav = $('#category-nav');
  if (!categoryNav) return;
  categoryNav.replaceChildren();

  // Root categories (categories without a parentId)
  const rootCategories = state.categories.filter((c) => !c.parentId);

  for (const category of rootCategories) {
    const subcategories = state.categories.filter((c) => c.parentId === category.id);
    const subIds = new Set(subcategories.map((s) => s.id));
    const ownCount = state.prompts.filter((p) => p.categoryId === category.id).length;
    // Aggregated count: prompts in category itself + prompts in all its subcategories
    const totalCount = ownCount + state.prompts.filter((p) => subIds.has(p.categoryId)).length;

    const node = document.createElement('div');
    node.className = `category-node${subcategories.length ? ' has-children' : ''}${state.expandedCategories.has(category.id) ? ' is-expanded' : ''}`;
    node.dataset.nodeCategory = category.id;

    const row = document.createElement('div');
    row.className = `category-item${state.view.kind === 'category' && state.view.id === category.id ? ' is-active' : ''}`;
    row.dataset.category = category.id;
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.setAttribute('aria-label', `Category ${category.name}, ${totalCount} prompts`);

    // Expand/collapse chevron for categories with subcategories
    if (subcategories.length > 0) {
      const chevron = document.createElement('button');
      chevron.type = 'button';
      chevron.className = 'category-chevron';
      chevron.setAttribute('aria-label', state.expandedCategories.has(category.id) ? 'Collapse subcategories' : 'Expand subcategories');
      chevron.dataset.action = 'toggle-category-expand';
      chevron.dataset.id = category.id;
      chevron.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 4 4 4-4 4"/></svg>`;
      row.append(chevron);
    }

    const folder = document.createElement('span');
    folder.className = 'category-folder-icon';
    folder.setAttribute('aria-hidden', 'true');
    folder.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
    </svg>`;

    const name = document.createElement('span');
    name.className = 'category-name';
    name.textContent = category.name;

    const meta = document.createElement('span');
    meta.className = 'category-meta-actions';

    const countBadge = document.createElement('span');
    countBadge.className = 'category-count';
    countBadge.textContent = String(totalCount);

    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'category-more-btn';
    moreBtn.dataset.action = 'toggle-category-menu';
    moreBtn.dataset.id = category.id;
    moreBtn.setAttribute('aria-label', `Options for ${category.name}`);
    moreBtn.setAttribute('aria-haspopup', 'true');
    moreBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>`;

    const arrow = document.createElement('span');
    arrow.className = 'nav-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 4 4 4-4 4"/></svg>`;

    meta.append(countBadge, moreBtn, arrow);
    row.append(folder, name, meta);
    node.append(row);

    // Render subcategories if expanded and has subcategories
    if (subcategories.length > 0 && state.expandedCategories.has(category.id)) {
      const subList = document.createElement('div');
      subList.className = 'subcategory-list';
      subList.setAttribute('role', 'group');
      subList.setAttribute('aria-label', `${category.name} subcategories`);

      for (const sub of subcategories) {
        const subCount = state.prompts.filter((p) => p.categoryId === sub.id).length;
        const subItem = document.createElement('div');
        subItem.className = `category-item subcategory-item${state.view.kind === 'category' && state.view.id === sub.id ? ' is-active' : ''}`;
        subItem.dataset.category = sub.id;
        subItem.tabIndex = 0;
        subItem.setAttribute('role', 'button');
        subItem.setAttribute('aria-label', `Subcategory ${sub.name}, ${subCount} prompts`);

        const subName = document.createElement('span');
        subName.className = 'category-name';
        subName.textContent = sub.name;

        const subMeta = document.createElement('span');
        subMeta.className = 'category-meta-actions';

        const subCountBadge = document.createElement('span');
        subCountBadge.className = 'category-count';
        subCountBadge.textContent = String(subCount);

        const subMoreBtn = document.createElement('button');
        subMoreBtn.type = 'button';
        subMoreBtn.className = 'category-more-btn';
        subMoreBtn.dataset.action = 'toggle-category-menu';
        subMoreBtn.dataset.id = sub.id;
        subMoreBtn.setAttribute('aria-label', `Options for ${sub.name}`);
        subMoreBtn.setAttribute('aria-haspopup', 'true');
        subMoreBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>`;

        const subArrow = document.createElement('span');
        subArrow.className = 'nav-arrow';
        subArrow.setAttribute('aria-hidden', 'true');
        subArrow.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 4 4 4-4 4"/></svg>`;

        subMeta.append(subCountBadge, subMoreBtn, subArrow);
        subItem.append(subName, subMeta);
        subList.append(subItem);
      }
      node.append(subList);
    }

    // Active Context Menu attached to node
    if (state.activeContextMenuId === category.id || subcategories.some((s) => s.id === state.activeContextMenuId)) {
      const activeCat = state.categories.find((c) => c.id === state.activeContextMenuId);
      if (activeCat) {
        const isSubcategory = Boolean(activeCat.parentId);
        const menu = document.createElement('div');
        menu.className = 'category-context-menu';
        menu.id = 'category-context-menu';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', `${activeCat.name} options`);

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'context-menu-item';
        editBtn.dataset.action = 'rename-category';
        editBtn.dataset.id = activeCat.id;
        editBtn.setAttribute('role', 'menuitem');
        editBtn.innerHTML = `${icons.edit} <span>Edit</span>`;

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'context-menu-item danger-item';
        deleteBtn.dataset.action = 'delete-category';
        deleteBtn.dataset.id = activeCat.id;
        deleteBtn.setAttribute('role', 'menuitem');
        deleteBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg> <span>Delete</span>`;

        menu.append(editBtn);

        // Allow adding subcategories to root categories
        if (!isSubcategory) {
          const addSubBtn = document.createElement('button');
          addSubBtn.type = 'button';
          addSubBtn.className = 'context-menu-item';
          addSubBtn.dataset.action = 'add-subcategory';
          addSubBtn.dataset.id = activeCat.id;
          addSubBtn.setAttribute('role', 'menuitem');
          addSubBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg> <span>Add Subcategory</span>`;
          menu.append(addSubBtn);
        }

        menu.append(deleteBtn);
        node.append(menu);
      }
    }

    categoryNav.append(node);
  }

  updateNavBadges();
}

function cardMarkup(prompt) {
  const category = state.categories.find((item) => item.id === prompt.categoryId);
  const open = state.expanded === prompt.id;

  return `<article class="prompt-card hud-cell${open ? ' is-expanded' : ''}" data-prompt="${escapeHtml(prompt.id)}" style="--category-color:${category ? categoryColor(category) : 'var(--amber)'}">
    <div class="hud-corner-tl" aria-hidden="true"></div>
    <div class="hud-corner-br" aria-hidden="true"></div>
    <button type="button" class="prompt-card-head" data-action="toggle-card" data-id="${escapeHtml(prompt.id)}" aria-expanded="${open}" aria-controls="content-${escapeHtml(prompt.id)}">
      <div class="card-head-text">
        <span class="prompt-title">${escapeHtml(prompt.title)}</span>
      </div>
    </button>
    <div class="prompt-card-body" id="content-${escapeHtml(prompt.id)}" ${open ? '' : 'hidden'}>
      <div class="prompt-content-wrap">
        <div class="card-category-line" style="--cat-tint:${category ? categoryColor(category) : 'var(--muted)'}">
          <span class="card-category-label">CATEGORY:</span>
          <span class="card-category-name">${category ? escapeHtml(category.name) : 'Uncategorized'}</span>
        </div>
        <pre class="prompt-content" tabindex="0">${escapeHtml(prompt.content)}</pre>
      </div>
      <div class="card-actions hud-controls-bar" aria-label="Prompt actions">
        <button type="button" class="card-action copy-action hud-btn" data-action="copy" data-id="${escapeHtml(prompt.id)}">
          ${icons.copy} <span>Copy Prompt</span>
        </button>
        <button type="button" class="card-action hud-btn${prompt.important ? ' is-important' : ''}" data-action="important" data-id="${escapeHtml(prompt.id)}" aria-pressed="${prompt.important}">
          ${prompt.important ? icons.filledStar : icons.star} <span>${prompt.important ? 'Important' : 'Mark Important'}</span>
        </button>
        <button type="button" class="card-action hud-btn" data-action="edit" data-id="${escapeHtml(prompt.id)}">
          ${icons.edit} <span>Edit</span>
        </button>
        <button type="button" class="card-action card-delete hud-btn hud-btn-danger" data-action="delete" data-id="${escapeHtml(prompt.id)}">
          <span>Delete</span>
        </button>
        <button type="button" class="card-action collapse-action hud-btn" data-action="toggle-card" data-id="${escapeHtml(prompt.id)}" aria-label="Collapse prompt">
          <span aria-hidden="true">▲</span>
        </button>
      </div>
    </div>
  </article>`;
}

function renderEmptyState(isAll) {
  if (isAll) {
    return `<div class="empty-collection-panel" aria-label="Begin your collection">
      <div class="empty-orbital-art" aria-hidden="true">
        <svg class="comet-svg" viewBox="0 0 320 150" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <linearGradient id="cometOuter" gradientUnits="userSpaceOnUse" x1="250" y1="40" x2="40" y2="130">
              <stop offset="0" stop-color="#A93216" stop-opacity="0.55" />
              <stop offset="1" stop-color="#A93216" stop-opacity="0" />
            </linearGradient>
            <linearGradient id="cometMain" gradientUnits="userSpaceOnUse" x1="250" y1="40" x2="40" y2="130">
              <stop offset="0" stop-color="#FF681F" stop-opacity="0.9" />
              <stop offset="1" stop-color="#FF681F" stop-opacity="0" />
            </linearGradient>
            <linearGradient id="cometInner" gradientUnits="userSpaceOnUse" x1="250" y1="40" x2="40" y2="130">
              <stop offset="0" stop-color="#FFB45C" stop-opacity="1" />
              <stop offset="1" stop-color="#FFB45C" stop-opacity="0" />
            </linearGradient>
            <radialGradient id="cometHead" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#FFF1D6" stop-opacity="0.9" />
              <stop offset="45%" stop-color="#FFB45C" stop-opacity="0.22" />
              <stop offset="100%" stop-color="#FFB45C" stop-opacity="0" />
            </radialGradient>
          </defs>
          <path d="M250 40 Q150 72 40 130" stroke="url(#cometOuter)" stroke-width="6" stroke-linecap="round" />
          <path d="M250 40 Q150 72 40 130" stroke="url(#cometMain)" stroke-width="2.6" stroke-linecap="round" />
          <path d="M250 40 Q150 72 40 130" stroke="url(#cometInner)" stroke-width="1.1" stroke-linecap="round" />
          <circle cx="250" cy="40" r="11" fill="url(#cometHead)" />
          <circle cx="250" cy="40" r="2.8" fill="#FFF1D6" />
        </svg>
      </div>
      <h2 class="empty-collection-title">Begin your collection.</h2>
      <div class="empty-actions-row">
        <button class="empty-action-box empty-action-primary" data-action="new-prompt" type="button">
          <span class="empty-action-left">
            <span class="empty-action-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="9"/>
                <line x1="12" y1="8" x2="12" y2="16"/>
                <line x1="8" y1="12" x2="16" y2="12"/>
              </svg>
            </span>
            <span class="empty-action-label">Create First Prompt</span>
          </span>
          <span class="empty-action-arrow" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
          </span>
        </button>
      </div>
    </div>`;
  }
  return `<div class="hud-search-empty" role="status">
    <div class="hud-reticle-small" aria-hidden="true">
      <span class="reticle-bracket">[</span>
      <span class="reticle-symbol">∅</span>
      <span class="reticle-bracket">]</span>
    </div>
    <p>No prompts match the current search or filter criteria.</p>
  </div>`;
}

function updateToolbarState() {
  const isDashboardView = state.mode !== 'form' && !['settings', 'categories'].includes(state.view.kind);
  
  // Show / hide dashboard topbar
  const topbar = $('.dashboard-topbar');
  if (topbar) {
    topbar.hidden = !isDashboardView;
  }

  // Update star counter
  const starCounterVal = $('#star-counter-val');
  if (starCounterVal) starCounterVal.textContent = String(state.prompts.length);

  // Update filter dot and menu selections (derived from the view)
  const filterValue = currentFilterValue();
  const filterBtn = $('#filter-btn');
  if (filterBtn) {
    filterBtn.classList.toggle('is-active', filterValue !== 'all');
    filterBtn.setAttribute('aria-expanded', String(state.filterOpen));
  }
  $$('#filter-menu [data-filter]').forEach((item) => {
    const on = item.dataset.filter === filterValue;
    item.classList.toggle('is-selected', on);
    item.setAttribute('aria-checked', String(on));
  });

  // Render categories in filter menu if open or present
  renderFilterMenuCategories();
}

function renderFilterMenuCategories() {
  const list = $('#filter-category-listbox');
  const value = $('#filter-category-value');
  if (!list || !value) return;
  const current = currentFilterValue();
  const selectedCategory = state.categories.find((category) => category.id === current) || null;
  value.textContent = selectedCategory ? categoryLabel(selectedCategory) : value.dataset.placeholder;
  value.classList.toggle('is-placeholder', !selectedCategory);
  if (!state.categories.length) {
    list.innerHTML = '<div class="custom-select-empty">No categories yet.</div>';
    return;
  }
  list.innerHTML = state.categories.map((category) => {
    const selected = current === category.id;
    const count = state.prompts.filter((prompt) => prompt.categoryId === category.id).length;
    return `<div class="custom-select-option${selected ? ' is-selected' : ''}" role="option" tabindex="-1" data-value="${escapeHtml(category.id)}" aria-selected="${selected}">
      <span class="custom-select-option-label">${escapeHtml(categoryLabel(category))}</span>
      <span class="filter-cat-badge">${count}</span>
    </div>`;
  }).join('');
}

function renderLibrary() {
  const root = $('#view-root');
  const isEmpty = state.prompts.length === 0;

  updateToolbarState();

  const promptsToDisplay = sortedPrompts();
  const titleText = sectionName();
  const isAllPromptsDashboard = state.view.kind === 'all' && !state.query;

  root.innerHTML = `${state.storageMessage ? `<div class="storage-alert hud-alert-panel hud-alert-danger" role="alert"><span class="alert-symbol" aria-hidden="true">!</span><div><strong>Storage Telemetry Warning</strong><p>${escapeHtml(state.storageMessage)}</p><button type="button" class="text-action" data-action="open-settings">Open Settings</button></div></div>` : ''}
    <section class="library-view" aria-labelledby="page-heading">
      <header class="hud-view-header${isAllPromptsDashboard ? ' dashboard-header-hidden' : ''}">
        <div class="header-main">
          <h2 id="view-title">${escapeHtml(titleText)}</h2>
        </div>
      </header>

      ${(state.query || currentFilterValue() !== 'all') && promptsToDisplay.length === 0 && !isEmpty ? renderEmptyState(false) : ''}
      ${isEmpty ? renderEmptyState(true) : ''}

      <div class="prompt-grid hud-grid-surface" aria-live="polite">
        ${promptsToDisplay.map(cardMarkup).join('')}
      </div>
    </section>`;

  renderSidebar();
  animateView();
}

function renderForm() {
  const root = $('#view-root');
  const form = state.form;
  updateToolbarState();

  const categoryOptions = state.categories.map((category) => {
    const prefix = category.parentId ? '— ' : '';
    return `<option value="${escapeHtml(category.id)}" ${form.categoryId === category.id ? 'selected' : ''}>${prefix}${escapeHtml(category.name)}</option>`;
  }).join('');
  const selectedCategory = state.categories.find((category) => category.id === form.categoryId) || null;
  const customCategoryOptions = state.categories.map((category) => {
    const selected = selectedCategory?.id === category.id;
    return `<div class="custom-select-option${selected ? ' is-selected' : ''}" role="option" tabindex="-1" data-value="${escapeHtml(category.id)}" aria-selected="${selected}">
      <span class="custom-select-option-label">${escapeHtml(categoryLabel(category))}</span>
      <svg class="custom-select-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 8.5 3.2 3.2L13 4.8"/></svg>
    </div>`;
  }).join('');

  root.innerHTML = `<section class="prompt-editor hud-editor-surface" aria-labelledby="editor-title">
    <div class="editor-back-row">
      <button type="button" class="back-action" data-action="cancel-form">
        <span aria-hidden="true">←</span> <span>Back to Library</span>
      </button>
    </div>
    <header class="editor-heading">
      <div>
        ${form.mode === 'edit' ? '<span class="hud-section-badge">TELEMETRY UPDATE</span>' : ''}
        <h1 id="editor-title">${form.mode === 'edit' ? 'Edit Prompt' : 'New Prompt'}</h1>
      </div>
    </header>
    <form class="prompt-form unified-editor-card" id="prompt-form" novalidate>
      <div class="form-main">
        <label class="field-group" for="prompt-title-field">
          <span class="field-label">TITLE <span class="required-star" aria-hidden="true">*</span></span>
          <input id="prompt-title-field" name="title" type="text" maxlength="160" required value="${escapeHtml(form.title)}" autocomplete="off" placeholder="What is the title?" aria-describedby="title-error" />
          <span class="field-error" id="title-error"></span>
        </label>
        <label class="field-group content-field" for="prompt-content-field">
          <span class="field-label">PROMPT CONTENT <span class="required-star" aria-hidden="true">*</span></span>
          <textarea id="prompt-content-field" name="content" required spellcheck="false" placeholder="Draft or paste your prompt.">${escapeHtml(form.content)}</textarea>
          <span class="field-error" id="content-error"></span>
        </label>
      </div>
      <aside class="form-options" aria-label="Prompt options">
        <div class="options-heading">PROPERTIES</div>
        <div class="field-group category-field">
          <span class="field-label" id="category-field-label">Category</span>
          <div class="custom-select" id="category-select" data-select="prompt-category">
            <button type="button" class="custom-select-trigger" id="category-trigger" aria-haspopup="listbox" aria-expanded="false" aria-controls="category-listbox" aria-labelledby="category-field-label category-trigger-value">
              <span class="custom-select-value${selectedCategory ? '' : ' is-placeholder'}" id="category-trigger-value" data-placeholder="Select your category">${selectedCategory ? escapeHtml(categoryLabel(selectedCategory)) : 'Select your category'}</span>
              <svg class="custom-select-chevron" viewBox="0 0 12 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 1l5 5 5-5"/></svg>
            </button>
            <div class="custom-select-list" id="category-listbox" role="listbox" aria-labelledby="category-field-label" hidden>
              ${state.categories.length ? customCategoryOptions : '<div class="custom-select-empty">No categories yet. Create one below.</div>'}
            </div>
          </div>
          <select id="prompt-category" name="category" class="sr-only" tabindex="-1" aria-hidden="true">
            <option value="" disabled hidden ${form.categoryId ? '' : 'selected'}>Select your category</option>
            ${categoryOptions}
          </select>
        </div>
        <div class="category-or-divider" role="presentation" aria-hidden="true"><span>OR</span></div>
        <button class="create-category-action" type="button" data-action="new-category">+ Create New Category</button>
        <div class="form-option-rule"></div>
        <label class="toggle-row">
          <span class="field-label">Mark as Important</span>
          <input type="checkbox" name="important" ${form.important ? 'checked' : ''} />
          <span class="toggle-ui" aria-hidden="true"></span>
        </label>
        <div class="editor-footer">
          <span class="form-error" id="form-error" role="alert"></span>
          <button class="button button-quiet" type="button" data-action="cancel-form">Cancel</button>
          <button class="button button-primary save-prompt-button" type="submit">
            <span>${form.mode === 'edit' ? 'Save Changes' : 'Save Prompt'}</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </aside>
    </form>
  </section>`;

  $('#prompt-title-field').focus({ preventScroll: true });
  animateView();
}

function categoryLabel(category) {
  return `${category.parentId ? '— ' : ''}${category.name}`;
}

// Generic custom dropdown: any element with class .custom-select and data-select="<name>".
// Its value is announced with a 'customselect:change' event so the owner can react.
const CUSTOM_SELECT = '.custom-select';

function openCustomSelect(wrap) {
  closeAllCustomSelects(wrap);
  const list = wrap.querySelector('.custom-select-list');
  const trigger = wrap.querySelector('.custom-select-trigger');
  list.hidden = false;
  trigger.setAttribute('aria-expanded', 'true');
  (list.querySelector('[aria-selected="true"]') || list.querySelector('[role="option"]'))?.focus();
}

function closeCustomSelect(wrap, { focusTrigger = false } = {}) {
  const list = wrap.querySelector('.custom-select-list');
  const trigger = wrap.querySelector('.custom-select-trigger');
  if (list && !list.hidden) {
    list.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }
  if (focusTrigger) trigger.focus();
}

function closeAllCustomSelects(except = null) {
  $$(CUSTOM_SELECT).forEach((wrap) => { if (wrap !== except) closeCustomSelect(wrap); });
}

function chooseCustomOption(option) {
  const wrap = option.closest(CUSTOM_SELECT);
  const value = option.dataset.value;
  wrap.querySelectorAll('[role="option"]').forEach((item) => {
    const on = item === option;
    item.setAttribute('aria-selected', String(on));
    item.classList.toggle('is-selected', on);
  });
  const label = wrap.querySelector('.custom-select-value');
  label.textContent = option.querySelector('.custom-select-option-label')?.textContent.trim() || '';
  label.classList.remove('is-placeholder');
  closeCustomSelect(wrap, { focusTrigger: true });
  wrap.dispatchEvent(new CustomEvent('customselect:change', { bubbles: true, detail: { select: wrap.dataset.select, value } }));
}

function renderSettings() {
  const root = $('#view-root');
  const total = state.prompts.length;
  const important = state.prompts.filter((prompt) => prompt.important).length;
  updateToolbarState();

  root.innerHTML = `${state.storageMessage ? `<div class="storage-alert hud-alert-panel hud-alert-danger" role="alert"><span class="alert-symbol" aria-hidden="true">!</span><div><strong>Storage Fault</strong><p>${escapeHtml(state.storageMessage)}</p></div></div>` : ''}
    <section class="settings-view hud-settings-surface settings-main" aria-labelledby="view-title">
      <header class="settings-heading">
        <h1 id="view-title">Settings</h1>
      </header>

      <section class="settings-row hud-row-card" aria-labelledby="statistics-title">
        <div class="settings-copy">
          <h2 id="statistics-title">Library Overview</h2>
          <p>A summary of the prompts and categories stored in your library.</p>
        </div>
        <div class="settings-panel stats-panel">
          <div class="hud-stat-grid">
            <div class="hud-stat-box">
              <span class="stat-num">${total}</span>
              <span class="stat-lbl">Total Prompts</span>
            </div>
            <div class="hud-stat-box">
              <span class="stat-num">${state.categories.length}</span>
              <span class="stat-lbl">Categories</span>
            </div>
            <div class="hud-stat-box">
              <span class="stat-num">${important}</span>
              <span class="stat-lbl">Important</span>
            </div>
          </div>
        </div>
      </section>

      <section class="settings-row hud-row-card" aria-labelledby="preferences-title">
        <div class="settings-copy">
          <h2 id="preferences-title">Library Preferences</h2>
          <p>Configure your library preferences.</p>
        </div>
        <div class="settings-panel preferences-panel">
          <div class="preference-footer">
            <button type="button" class="text-action hud-link-action" data-action="reset-preferences">Reset Preferences to Default</button>
          </div>
        </div>
      </section>

    </section>`;

  renderSidebar();
  animateView();
}

const PENCIL_ICON = '<svg class="cm-pencil" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>';

function renderCategoryManagement({ animate = true } = {}) {
  const root = $('#view-root');
  const sortByName = (a, b) => a.name.localeCompare(b.name);
  const roots = state.categories.filter((c) => !c.parentId).sort(sortByName);
  const cm = state.categoryMgmt;
  const parent = cm.parentId ? roots.find((c) => c.id === cm.parentId) || null : null;
  const subs = parent ? state.categories.filter((c) => c.parentId === parent.id).sort(sortByName) : [];
  const visibleSubs = cm.showAll ? subs : subs.slice(0, 5);
  const parentOptions = roots.map((category) => `<div class="custom-select-option${parent?.id === category.id ? ' is-selected' : ''}" role="option" tabindex="-1" data-value="${escapeHtml(category.id)}" aria-selected="${parent?.id === category.id}">
        <span class="custom-select-option-label">${escapeHtml(category.name)}</span>
      </div>`).join('');

  const subRows = visibleSubs.map((sub) => `<div class="category-setting hud-cat-item">
        <span class="category-setting-name">${escapeHtml(sub.name)}</span>
        <div class="category-setting-actions">
          <button class="text-action hud-link-action" type="button" data-action="rename-category" data-id="${escapeHtml(sub.id)}">Rename</button>
          <button class="text-action hud-link-action danger-link" type="button" data-action="delete-category" data-id="${escapeHtml(sub.id)}">Delete</button>
        </div>
      </div>`).join('');

  let subBody = '';
  if (!roots.length) {
    subBody = '<div class="no-categories">Create a category first to add subcategories.</div>';
  } else if (parent) {
    subBody = `<div class="hud-category-list">${subRows || '<div class="no-categories">No subcategories yet.</div>'}</div>
        ${subs.length > 5 ? `<button type="button" class="text-action show-more-subs" data-action="toggle-show-more-subs" aria-expanded="${cm.showAll}">${cm.showAll ? 'Show Less' : '⋯ Show More'}</button>` : ''}`;
  }

  const categoriesBlock = cm.catOpen
    ? `<section class="cm-panel" id="edit-categories-section" aria-labelledby="edit-categories-title">
        <header class="cm-panel-head">
          <h2 id="edit-categories-title">${PENCIL_ICON}<span>Edit Categories</span></h2>
          <button type="button" class="cm-collapse" data-action="toggle-cm-section" data-section="categories" aria-expanded="true">Collapse ▲</button>
        </header>
        <div class="hud-category-list">
          ${roots.length ? roots.map((category) => `<div class="category-setting hud-cat-item">
            <span class="category-setting-name">${escapeHtml(category.name)}</span>
            <div class="category-setting-actions">
              <button class="text-action hud-link-action" type="button" data-action="rename-category" data-id="${escapeHtml(category.id)}">Rename</button>
              <button class="text-action hud-link-action" type="button" data-action="add-subcategory" data-id="${escapeHtml(category.id)}">+ Subcategory</button>
              <button class="text-action hud-link-action danger-link" type="button" data-action="delete-category" data-id="${escapeHtml(category.id)}">Delete</button>
            </div>
          </div>`).join('') : '<div class="no-categories">No categories created yet.</div>'}
        </div>
        <button type="button" class="text-action settings-create-category hud-link-action" data-action="new-category">+ Create Category</button>
      </section>`
    : `<button type="button" class="cm-toggle-box" data-action="toggle-cm-section" data-section="categories" aria-expanded="false">
        ${PENCIL_ICON}<span>Edit Categories</span>
      </button>`;

  const subcategoriesBlock = cm.subOpen
    ? `<section class="cm-panel" id="edit-subcategories-section" aria-labelledby="edit-subcategories-title">
        <header class="cm-panel-head">
          <h2 id="edit-subcategories-title">${PENCIL_ICON}<span>Edit Subcategories</span></h2>
          <button type="button" class="cm-collapse" data-action="toggle-cm-section" data-section="subcategories" aria-expanded="true">Collapse ▲</button>
        </header>
        <span class="field-label subcategory-question" id="subcategory-parent-question">Which category do you want to edit?</span>
        <div class="custom-select subcategory-parent-select" id="subcategory-parent-select" data-select="subcategory-parent">
          <button type="button" class="custom-select-trigger" id="subcategory-parent-trigger" aria-haspopup="listbox" aria-expanded="false" aria-controls="subcategory-parent-listbox" aria-labelledby="subcategory-parent-question subcategory-parent-value">
            <span class="custom-select-value${parent ? '' : ' is-placeholder'}" id="subcategory-parent-value" data-placeholder="Select a category">${parent ? escapeHtml(parent.name) : 'Select a category'}</span>
            <svg class="custom-select-chevron" viewBox="0 0 12 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 1l5 5 5-5"/></svg>
          </button>
          <div class="custom-select-list" id="subcategory-parent-listbox" role="listbox" aria-labelledby="subcategory-parent-question" hidden>
            ${parentOptions || '<div class="custom-select-empty">No categories yet.</div>'}
          </div>
        </div>
        ${parent ? `<div class="subcategory-list-heading">Subcategories of ${escapeHtml(parent.name)}</div>` : ''}
        ${subBody}
      </section>`
    : `<button type="button" class="cm-toggle-box" data-action="toggle-cm-section" data-section="subcategories" aria-expanded="false">
        ${PENCIL_ICON}<span>Edit Subcategories</span>
      </button>`;

  root.innerHTML = `${state.storageMessage ? `<div class="storage-alert hud-alert-panel hud-alert-danger" role="alert"><span class="alert-symbol" aria-hidden="true">!</span><div><strong>Storage Fault</strong><p>${escapeHtml(state.storageMessage)}</p></div></div>` : ''}
    <section class="settings-view hud-settings-surface category-management-view" aria-labelledby="view-title">
      <header class="settings-heading">
        <h1 id="view-title">Category Management</h1>
      </header>
      <div class="cm-stack">
        ${categoriesBlock}
        ${subcategoriesBlock}
      </div>
    </section>`;

  renderSidebar();
  if (animate) animateView();
}

function render() {
  $('.mobile-add').hidden = state.mode === 'form' || ['settings', 'categories'].includes(state.view.kind);
  if (state.mode === 'form') renderForm();
  else if (state.view.kind === 'settings') renderSettings();
  else if (state.view.kind === 'categories') renderCategoryManagement();
  else renderLibrary();
  renderSidebar();
}

function animateView() {
  state.animContext?.revert();
  state.animContext = gsap.context(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const heading = $('#view-title');
    const surface = state.mode === 'form' ? $('.prompt-editor') : $('.library-view, .settings-view');
    if (heading) gsap.from(heading, { y: 6, autoAlpha: 0, duration: 0.35, ease: 'power2.out' });
    if (surface) gsap.from(surface, { autoAlpha: 0, duration: 0.3, ease: 'power2.out' });
    const cards = $$('.prompt-card');
    if (cards.length) gsap.from(cards, { y: 8, autoAlpha: 0, duration: 0.3, stagger: 0.04, ease: 'power2.out', clearProps: 'all' });
    if (state.mode === 'form') gsap.from('.prompt-form > *', { y: 8, autoAlpha: 0, duration: 0.3, stagger: 0.05, ease: 'power2.out', clearProps: 'all' });
  }, $('#view-root'));

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  ScrollTrigger.getById('library-parallax')?.kill();
  ScrollTrigger.create({
    id: 'library-parallax',
    trigger: '#main-sheet',
    start: 'top top',
    end: 'bottom bottom',
    scrub: 0.8,
    onUpdate: (self) => setAtmosphereScroll(self.progress)
  });
}

function setView(view, { history = true } = {}) {
  state.view = view;
  state.query = '';
  state.expanded = null;
  state.mode = 'library';
  state.form = null;
  $('#search-input').value = '';
  if (history) historyState(view);
  closeMobileSidebar();
  render();
  $('#view-root').focus({ preventScroll: true });
}

function historyState(view) {
  const hash = view.kind === 'category' ? `#category/${encodeURIComponent(view.id)}` : `#${view.kind}`;
  if (location.hash !== hash) window.history.pushState({ npl: true, view }, '', hash);
}

// Switch the library view from the filter. Search text is kept; the sidebar and the filter update together.
function applyLibraryView(view) {
  const query = state.query;
  setView(view);
  state.query = query;
  const input = $('#search-input');
  if (input) input.value = query;
  state.filterOpen = false;
  const filterMenu = $('#filter-menu');
  if (filterMenu) filterMenu.hidden = true;
  const filterBtn = $('#filter-btn');
  if (filterBtn) filterBtn.setAttribute('aria-expanded', 'false');
  render();
}

function navigateWithCheck(view) {
  if (state.mode !== 'form') { setView(view); return; }
  if (!isFormDirty()) { discardForm(view); return; }
  makeDialog('Unsaved Changes', 'Your current prompt modifications will be held in private recovery draft storage. Select an action:', [
    { label: 'Stay', onClick: closeDialog },
    { label: 'Discard', onClick: () => { closeDialog(); clearDraft(); state.form = null; state.mode = 'library'; setView(view); } },
    { label: 'Save', primary: true, onClick: async () => { closeDialog(); await saveCurrentForm(view); } },
  ], { allowEscape: true });
}

function isFormDirty() {
  if (!state.form) return false;
  const form = $('#prompt-form');
  if (!form) return false;
  const live = readFormValues();
  const initial = state.form.initial;
  return !initial || live.title !== initial.title || live.content !== initial.content || live.categoryId !== initial.categoryId || live.important !== initial.important;
}

function discardForm(view = state.previousView) {
  clearDraft(); state.form = null; state.mode = 'library'; setView(view);
}

function startForm(prompt = null) {
  state.previousView = { ...state.view };
  state.form = prompt ? {
    mode: 'edit', targetId: prompt.id, title: prompt.title, content: prompt.content,
    categoryId: prompt.categoryId, important: prompt.important,
    initial: { title: prompt.title, content: prompt.content, categoryId: prompt.categoryId, important: prompt.important },
  } : { mode: 'create', targetId: null, title: '', content: '', categoryId: null, important: false, initial: { title: '', content: '', categoryId: null, important: false } };
  state.mode = 'form';
  state.expanded = null;
  historyState({ kind: 'form' });
  render();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function readFormValues() {
  const form = $('#prompt-form');
  return {
    title: form.elements.title.value,
    content: form.elements.content.value,
    categoryId: form.elements.category.value || null,
    important: form.elements.important.checked
  };
}

function draftCurrentForm() {
  if (!$('#prompt-form')) return;
  const values = readFormValues();
  Object.assign(state.form, values);
  try {
    saveDraft({ mode: state.form.mode, targetId: state.form.targetId, ...values, savedAt: new Date().toISOString() });
  } catch {
    $('#form-error').textContent = 'Recovery draft could not be saved to local storage.';
  }
}

function validateForm(values) {
  let error = '';
  const title = values.title.trim();
  if (!title) {
    $('#title-error').textContent = 'Enter a prompt title.';
    $('#prompt-title-field').setAttribute('aria-invalid', 'true');
    error = 'title';
  } else {
    const conflict = state.prompts.some((prompt) => prompt.id !== state.form.targetId && normalize(prompt.title) === normalize(title));
    if (conflict) {
      $('#title-error').textContent = 'A prompt with this exact title already exists.';
      $('#prompt-title-field').setAttribute('aria-invalid', 'true');
      error = 'title';
    } else {
      $('#title-error').textContent = '';
      $('#prompt-title-field').removeAttribute('aria-invalid');
    }
  }
  if (!values.content.trim()) {
    $('#content-error').textContent = 'Prompt instructions cannot be empty.';
    $('#prompt-content-field').setAttribute('aria-invalid', 'true');
    error = error || 'content';
  } else {
    $('#content-error').textContent = '';
    $('#prompt-content-field').removeAttribute('aria-invalid');
  }
  if (error) $(error === 'title' ? '#prompt-title-field' : '#prompt-content-field').focus();
  return !error;
}

async function saveCurrentForm(destination = null) {
  if (state.writeBlocked) {
    $('#form-error').textContent = state.storageMessage || 'Database writes disabled until storage error is cleared.';
    return false;
  }
  const values = readFormValues();
  if (!validateForm(values)) return false;
  const previous = state.prompts.find((prompt) => prompt.id === state.form.targetId);
  const now = new Date().toISOString();
  const prompt = {
    id: previous?.id || uid(),
    title: values.title.trim(),
    content: values.content,
    categoryId: values.categoryId,
    important: values.important,
    createdAt: previous?.createdAt || now,
    updatedAt: now
  };
  draftCurrentForm();
  const button = $('.save-prompt-button');
  button.disabled = true;
  button.textContent = 'Saving…';
  let saved = false;
  let error;
  for (let attempt = 0; attempt < 3 && !saved; attempt++) {
    try { await persistPrompt(prompt); saved = true; }
    catch (err) { error = err; if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1))); }
  }
  if (!saved) {
    button.disabled = false;
    button.innerHTML = `${state.form.mode === 'edit' ? 'Save Changes' : 'Save Prompt'} <span aria-hidden="true">→</span>`;
    $('#form-error').textContent = 'Save failed. Draft preserved. Try again.';
    if (error?.name === 'StorageFault') { state.writeBlocked = true; state.storageMessage = error.message; }
    return false;
  }
  state.prompts = [prompt, ...state.prompts.filter((item) => item.id !== prompt.id)];
  clearDraft();
  state.form = null;
  state.mode = 'library';
  const destinationView = destination || (state.previousView.kind === 'category' && state.previousView.id === prompt.categoryId ? state.previousView : { kind: 'all', id: null });
  state.view = destinationView;
  state.query = '';
  state.expanded = prompt.id;
  historyState(destinationView);
  render();
  showToast(previous ? 'Prompt updated.' : 'New prompt captured.');
  return true;
}

function createCategoryDialog(renameId = null, parentId = null) {
  const current = state.categories.find((item) => item.id === renameId);
  const parent = parentId ? state.categories.find((item) => item.id === parentId) : null;
  const isSub = Boolean(parent);
  const title = current ? (current.parentId ? 'Rename Subcategory' : 'Rename Category') : (isSub ? 'New Subcategory' : 'New Category');
  const message = current ? '' : (isSub ? '' : 'Define a category classification.');
  makeDialog(title, message, [
    { label: 'Cancel', onClick: closeDialog },
    { label: current ? 'Save Name' : (isSub ? 'Create Subcategory' : 'Create Category'), primary: true, onClick: async () => {
      const input = $('#category-name-field');
      const value = input.value.trim();
      if (!value) {
        input.setAttribute('aria-invalid', 'true');
        $('#category-name-error').textContent = 'Enter category name.';
        input.focus();
        return;
      }
      const duplicate = state.categories.find((category) => category.id !== renameId && normalize(category.name) === normalize(value));
      if (duplicate) {
        input.setAttribute('aria-invalid', 'true');
        $('#category-name-error').textContent = 'Category name already exists.';
        input.focus();
        return;
      }
      const category = current ? { ...current, name: value } : {
        id: uid(),
        name: value,
        parentId: parentId || null,
        colorIndex: state.categories.length % PALETTE.length,
        createdAt: new Date().toISOString()
      };
      try {
        if (state.writeBlocked) throw new Error(state.storageMessage || 'Database blocked.');
        await saveCategory(category);
        state.categories = current ? state.categories.map((item) => item.id === renameId ? category : item) : [...state.categories, category];
        if (parentId) {
          state.expandedCategories.add(parentId);
        }
        if (!current && state.mode === 'form') { state.form.categoryId = category.id; draftCurrentForm(); }
        closeDialog();
        render();
        showToast(current ? 'Category updated.' : (isSub ? 'Subcategory created.' : 'Category established.'));
      } catch (error) {
        if (error?.name === 'StorageFault') { state.writeBlocked = true; state.storageMessage = error.message; render(); }
        $('#category-name-error').textContent = 'Could not save category.';
        showToast(error.message, true);
      }
    } },
  ], {
    content: `<div class="dialog-extra"><label class="field-group" for="category-name-field"><span class="field-label">${isSub ? 'SUBCATEGORY NAME' : 'CATEGORY NAME'}</span><input id="category-name-field" type="text" maxlength="48" value="${escapeHtml(current?.name || '')}" autocomplete="off"/><span class="field-error" id="category-name-error"></span></label></div>`,
    onOpen: () => $('#category-name-field').focus()
  });
}

async function deleteCategory(id) {
  const category = state.categories.find((item) => item.id === id);
  if (!category) return;
  const idsToRemove = new Set([id]);
  let pending = [id];
  while (pending.length) {
    const children = state.categories.filter((item) => item.parentId === pending[0] && !idsToRemove.has(item.id));
    pending = pending.slice(1);
    for (const child of children) {
      idsToRemove.add(child.id);
      pending.push(child.id);
    }
  }
  const subcategoryCount = idsToRemove.size - 1;
  const promptIdsToRemove = state.prompts.filter((prompt) => idsToRemove.has(prompt.categoryId)).map((prompt) => prompt.id);
  const isSub = Boolean(category.parentId);
  const warnMessage = 'Are you sure you want to delete this category? This action cannot be undone.';

  makeDialog(`Delete ${isSub ? 'Subcategory' : 'Category'}`, warnMessage, [
    { label: 'Cancel', onClick: closeDialog },
    { label: 'Delete Category', danger: true, primary: true, onClick: async () => {
      if (state.writeBlocked) { closeDialog(); showToast(state.storageMessage, true); return; }
      try {
        const otherCategoryIds = [...idsToRemove].slice(1);
        for (const catId of otherCategoryIds) {
          await deleteCategoryFromDb(catId);
        }
        await deleteCategoryFromDb(id, promptIdsToRemove);
        state.categories = state.categories.filter((c) => !idsToRemove.has(c.id));
        state.prompts = state.prompts.filter((prompt) => !idsToRemove.has(prompt.categoryId));
        if (state.view.kind === 'category' && idsToRemove.has(state.view.id)) {
          state.view = { kind: 'all', id: null };
          historyState(state.view);
        }
        closeDialog();
        render();
        showToast(`${isSub ? 'Subcategory' : 'Category'}${subcategoryCount ? ' and its subcategories' : ''} deleted.`);
      } catch (error) {
        closeDialog();
        showToast(error.message, true);
      }
    } },
  ]);
}

async function deletePrompt(id) {
  const prompt = state.prompts.find((item) => item.id === id);
  if (!prompt) return;
  makeDialog('Delete Prompt', `Permanently purge <strong>${escapeHtml(prompt.title)}</strong>? This cannot be reversed.`, [
    { label: 'Cancel', onClick: closeDialog },
    { label: 'Purge Prompt', danger: true, primary: true, onClick: async () => {
      if (state.writeBlocked) { closeDialog(); showToast(state.storageMessage, true); return; }
      try {
        await removePrompt(id);
        state.prompts = state.prompts.filter((item) => item.id !== id);
        state.expanded = null;
        closeDialog();
        render();
        showToast('Prompt purged.');
      } catch (error) {
        closeDialog();
        showToast(error.message, true);
      }
    } },
  ]);
}

async function copyPrompt(id, button) {
  const prompt = state.prompts.find((item) => item.id === id);
  if (!prompt) return;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(prompt.content);
    else {
      const temp = document.createElement('textarea');
      temp.value = prompt.content;
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.append(temp);
      temp.select();
      const copied = document.execCommand('copy');
      temp.remove();
      if (!copied) throw new Error('Clipboard unavailable');
    }
    button.classList.add('copied');
    button.innerHTML = `${icons.check} <span>Copied!</span>`;
    button.setAttribute('aria-label', 'Copied prompt to clipboard');
    setTimeout(() => {
      if (button.isConnected) {
        button.classList.remove('copied');
        button.removeAttribute('aria-label');
        button.innerHTML = `${icons.copy} <span>Copy Prompt</span>`;
      }
    }, 1800);
  } catch {
    showToast('Clipboard operation failed. Select and copy manually.', true);
  }
}

function resetPreferences() {
  makeDialog('Reset Preferences', 'Restore standard appearance. Stored prompts and categories are completely unaffected.', [
    { label: 'Cancel', onClick: closeDialog },
    { label: 'Reset to Defaults', primary: true, onClick: () => {
      state.preferences = { ...state.preferences, theme: 'dark' };
      savePreferences({ theme: 'dark' });
      setTheme('dark', false);
      closeDialog();
      render();
      showToast('System defaults restored.');
    } },
  ]);
}

function closeMobileSidebar() {
  document.body.classList.remove('sidebar-open');
  $('.menu-trigger').setAttribute('aria-expanded', 'false');
  $('#sidebar-scrim').hidden = true;
}

function setSearch(value) {
  state.query = value;
  $('#clear-search').hidden = !value;
  renderLibrary();
}

document.addEventListener('click', async (event) => {

  // Close context menu if clicked outside
  if (state.activeContextMenuId && !event.target.closest('#category-context-menu') && !event.target.closest('[data-action="toggle-category-menu"]')) {
    state.activeContextMenuId = null;
    renderSidebar();
  }

  // Close filter dropdown if clicked outside
  if (state.filterOpen && !event.target.closest('#filter-dropdown-wrap')) {
    state.filterOpen = false;
    const filterMenu = $('#filter-menu');
    if (filterMenu) filterMenu.hidden = true;
    const filterBtn = $('#filter-btn');
    if (filterBtn) filterBtn.setAttribute('aria-expanded', 'false');
  }

  // Filter button toggle
  const filterBtnTrigger = event.target.closest('#filter-btn');
  if (filterBtnTrigger) {
    state.filterOpen = !state.filterOpen;
    const filterMenu = $('#filter-menu');
    if (filterMenu) {
      filterMenu.hidden = !state.filterOpen;
      renderFilterMenuCategories();
    }
    filterBtnTrigger.setAttribute('aria-expanded', String(state.filterOpen));
    return;
  }

  // Filter menu item selection
  const filterMenuItem = event.target.closest('[data-filter]');
  if (filterMenuItem) {
    const filterVal = filterMenuItem.dataset.filter;
    applyLibraryView(filterVal === 'important' ? { kind: 'important', id: null } : { kind: 'all', id: null });
    return;
  }

  const action = event.target.closest('[data-action]');
  if (action) {
    const act = action.dataset.action;
    const id = action.dataset.id;
    if (act === 'toggle-category-expand') {
      event.stopPropagation();
      if (state.expandedCategories.has(id)) {
        state.expandedCategories.delete(id);
      } else {
        state.expandedCategories.add(id);
      }
      renderSidebar();
      return;
    }
    if (act === 'toggle-category-menu') {
      event.stopPropagation();
      state.activeContextMenuId = state.activeContextMenuId === id ? null : id;
      renderSidebar();
      return;
    }
    if (act === 'toggle-cm-section') {
      event.stopPropagation();
      const section = action.dataset.section;
      const key = section === 'categories' ? 'catOpen' : 'subOpen';
      state.categoryMgmt[key] = !state.categoryMgmt[key];
      renderCategoryManagement({ animate: false });
      const panel = $(section === 'categories' ? '#edit-categories-section' : '#edit-subcategories-section');
      if (panel && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        gsap.from(panel, { autoAlpha: 0, y: -6, duration: 0.25, ease: 'power2.out', clearProps: 'all' });
      }
      $(`[data-action="toggle-cm-section"][data-section="${section}"]`)?.focus();
      return;
    }
    if (act === 'toggle-show-more-subs') {
      event.stopPropagation();
      state.categoryMgmt.showAll = !state.categoryMgmt.showAll;
      renderCategoryManagement({ animate: false });
      return;
    }
    if (act === 'add-subcategory') {
      event.stopPropagation();
      state.activeContextMenuId = null;
      createCategoryDialog(null, id);
      return;
    }
    if (act === 'delete-category') {
      event.stopPropagation();
      state.activeContextMenuId = null;
      deleteCategory(id);
      return;
    }
    if (act === 'rename-category') {
      event.stopPropagation();
      state.activeContextMenuId = null;
      createCategoryDialog(id);
      return;
    }
  }

  const viewButton = event.target.closest('[data-view]');
  if (viewButton) { const kind = viewButton.dataset.view; navigateWithCheck({ kind, id: null }); return; }
  const categoryButton = event.target.closest('[data-category]');
  if (categoryButton) { navigateWithCheck({ kind: 'category', id: categoryButton.dataset.category }); return; }
  if (!action) return;
  const id = action.dataset.id;
  switch (action.dataset.action) {
    case 'new-prompt':
      if (state.mode === 'form') navigateWithCheck({ kind: 'all', id: null });
      else startForm();
      break;
    case 'toggle-card': {
      const card = action.closest('.prompt-card');
      const head = $('.prompt-card-head', card);
      const body = $('.prompt-card-body', card);
      const open = head.getAttribute('aria-expanded') === 'true';
      if (state.expanded && state.expanded !== id) {
        const old = $(`.prompt-card[data-prompt="${CSS.escape(state.expanded)}"]`);
        const oldBody = old && $('.prompt-card-body', old);
        if (oldBody) {
          gsap.to(oldBody, { height: 0, autoAlpha: 0, duration: 0.2, ease: 'power2.in', onComplete: () => {
            oldBody.hidden = true;
            oldBody.style.height = '';
            oldBody.style.opacity = '';
            oldBody.style.visibility = '';
          } });
        }
      }
      state.expanded = open ? null : id;
      head.setAttribute('aria-expanded', String(!open));
      card.classList.toggle('is-expanded', !open);
      if (!open) {
        body.hidden = false;
        gsap.fromTo(body, { height: 0, autoAlpha: 0 }, { height: 'auto', autoAlpha: 1, duration: 0.28, ease: 'power2.out', clearProps: 'height,opacity,visibility' });
      } else {
        gsap.to(body, { height: 0, autoAlpha: 0, duration: 0.2, ease: 'power2.in', onComplete: () => {
          body.hidden = true;
          body.style.height = '';
          body.style.opacity = '';
          body.style.visibility = '';
        } });
      }
      const peers = $$('.prompt-card');
      peers.forEach((peer) => peer.classList.toggle('is-expanded', peer.dataset.prompt === state.expanded));
      $$('.prompt-card-head').forEach((head) => head.setAttribute('aria-expanded', String(head.dataset.id === state.expanded)));
      break;
    }
    case 'copy': await copyPrompt(id, action); break;
    case 'important': {
      if (state.writeBlocked) { showToast(state.storageMessage, true); break; }
      const prompt = state.prompts.find((item) => item.id === id);
      if (!prompt) break;
      const updated = { ...prompt, important: !prompt.important, updatedAt: new Date().toISOString() };
      try {
        await persistPrompt(updated);
        state.prompts = state.prompts.map((item) => item.id === id ? updated : item);
        render();
      } catch (error) {
        showToast(error.message, true);
      }
      break;
    }
    case 'edit': {
      const prompt = state.prompts.find((item) => item.id === id);
      if (prompt) startForm(prompt);
      break;
    }
    case 'delete': deletePrompt(id); break;
    case 'new-category': createCategoryDialog(); break;
    case 'rename-category': createCategoryDialog(id); break;
    case 'cancel-form': navigateWithCheck(state.previousView); break;
    case 'reset-preferences': resetPreferences(); break;
    case 'open-settings': navigateWithCheck({ kind: 'settings', id: null }); break;
  }
});

$('#view-root').addEventListener('input', (event) => {
  if (event.target.id === 'search-input') return;
  if (state.mode === 'form' && event.target.closest('#prompt-form')) {
    $('#title-error').textContent = '';
    $('#content-error').textContent = '';
    $('#form-error').textContent = '';
    draftCurrentForm();
  }
});

document.addEventListener('click', (event) => {
  const trigger = event.target.closest('.custom-select-trigger');
  if (trigger) {
    const wrap = trigger.closest(CUSTOM_SELECT);
    if (wrap.querySelector('.custom-select-list').hidden) openCustomSelect(wrap); else closeCustomSelect(wrap);
    event.stopPropagation();
    event.preventDefault();
    return;
  }
  const option = event.target.closest(`${CUSTOM_SELECT} [role="option"]`);
  if (option) {
    event.stopPropagation();
    event.preventDefault();
    chooseCustomOption(option);
    return;
  }
  if (!event.target.closest(CUSTOM_SELECT)) closeAllCustomSelects();
}, true);

document.addEventListener('keydown', (event) => {
  const wrap = event.target.closest?.(CUSTOM_SELECT);
  if (!wrap) return;
  const list = wrap.querySelector('.custom-select-list');
  const trigger = wrap.querySelector('.custom-select-trigger');
  const options = [...list.querySelectorAll('[role="option"]')];
  if (event.key === 'Escape' && !list.hidden) {
    event.preventDefault();
    event.stopPropagation();
    closeCustomSelect(wrap, { focusTrigger: true });
    return;
  }
  if (event.target === trigger) {
    if (list.hidden && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault();
      openCustomSelect(wrap);
    }
    return;
  }
  if (event.target.getAttribute('role') === 'option') {
    const index = options.indexOf(event.target);
    if (event.key === 'ArrowDown') { event.preventDefault(); options[Math.min(index + 1, options.length - 1)]?.focus(); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); if (index <= 0) closeCustomSelect(wrap, { focusTrigger: true }); else options[index - 1].focus(); }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); chooseCustomOption(event.target); }
    else if (event.key === 'Tab') closeCustomSelect(wrap);
  }
}, true);

// Each dropdown reports its choice here
document.addEventListener('customselect:change', (event) => {
  const { select, value } = event.detail;
  if (select === 'prompt-category') {
    const native = $('#prompt-category');
    if (!native) return;
    native.value = value;
    native.dispatchEvent(new Event('change', { bubbles: true }));
  }
  if (select === 'subcategory-parent') {
    state.categoryMgmt = { ...state.categoryMgmt, parentId: value, showAll: false };
    renderCategoryManagement({ animate: false });
  }
  if (select === 'filter-category' && state.categories.some((category) => category.id === value)) {
    applyLibraryView({ kind: 'category', id: value });
  }
});

$('#view-root').addEventListener('change', (event) => {
  if (event.target.id === 'prompt-category' || event.target.name === 'important') draftCurrentForm();
});

$('#view-root').addEventListener('submit', async (event) => {
  if (event.target.id !== 'prompt-form') return;
  event.preventDefault();
  await saveCurrentForm();
});

$('#search-input').addEventListener('input', (event) => setSearch(event.target.value));
$('#clear-search').addEventListener('click', () => {
  $('#search-input').value = '';
  setSearch('');
  $('#search-input').focus();
});
$('.menu-trigger').addEventListener('click', () => {
  const open = !document.body.classList.contains('sidebar-open');
  document.body.classList.toggle('sidebar-open', open);
  $('.menu-trigger').setAttribute('aria-expanded', String(open));
  $('#sidebar-scrim').hidden = !open;
});
$('#sidebar-scrim').addEventListener('click', closeMobileSidebar);
$('#dialog').addEventListener('click', (event) => { if (event.target === $('#dialog')) closeDialog(); });

// Keyboard accessibility for category items and Escape key
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (state.filterOpen) {
      state.filterOpen = false;
      const filterMenu = $('#filter-menu');
      if (filterMenu) filterMenu.hidden = true;
      const filterBtn = $('#filter-btn');
      if (filterBtn) {
        filterBtn.setAttribute('aria-expanded', 'false');
        filterBtn.focus();
      }
      return;
    }
    if (state.activeContextMenuId) {
      state.activeContextMenuId = null;
      renderSidebar();
      return;
    }
  }
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('.category-item[role="button"]')) {
    if (event.target.dataset.category) {
      event.preventDefault();
      navigateWithCheck({ kind: 'category', id: event.target.dataset.category });
    }
  }
});

window.addEventListener('popstate', (event) => {
  if (state.mode === 'form' && isFormDirty()) {
    history.pushState({ npl: true, view: { kind: 'form' } }, '', '#form');
    navigateWithCheck(state.previousView);
    return;
  }
  const hash = location.hash.slice(1);
  const match = hash.match(/^category\/(.+)$/);
  setView(match ? { kind: 'category', id: decodeURIComponent(match[1]) } : { kind: ['important', 'settings', 'categories'].includes(hash) ? hash : 'all', id: null }, { history: false });
});

async function boot() {
  try { state.preferences = getPreferences(); } catch { state.preferences = {}; }
  if (navigator.storage?.persist) {
    try { await navigator.storage.persist(); } catch { /* Persistence is browser-controlled and optional. */ }
  }
  setTheme(state.preferences.theme || 'dark', false);
  initAtmosphere();
  try {
    const library = validateCurrentLibrary(await readLibrary());
    state.prompts = library.prompts;
    state.categories = library.categories;
  } catch (error) {
    state.writeBlocked = true;
    state.storageMessage = error.message || 'The local library could not be opened. Writes are disabled and no automatic reset was attempted.';
  }
  const hash = location.hash.slice(1);
  const match = hash.match(/^category\/(.+)$/);
  state.view = match ? { kind: 'category', id: decodeURIComponent(match[1]) } : { kind: ['settings', 'important', 'categories'].includes(hash) ? hash : 'all', id: null };
  render();
  const draft = getDraft();
  if (draft && !state.writeBlocked) {
    makeDialog('Unfinished Draft', 'An uncommitted prompt draft was recovered on this machine.', [
      { label: 'Discard Draft', onClick: () => { clearDraft(); closeDialog(); showToast('Draft discarded.'); } },
      { label: 'Restore Draft', primary: true, onClick: () => {
        closeDialog();
        const existing = draft.targetId ? state.prompts.find((item) => item.id === draft.targetId) : null;
        const validCategory = draft.categoryId && state.categories.some((item) => item.id === draft.categoryId) ? draft.categoryId : null;
        state.previousView = { ...state.view };
        state.form = {
          mode: existing ? 'edit' : 'create',
          targetId: existing?.id || null,
          title: typeof draft.title === 'string' ? draft.title : existing?.title || '',
          content: typeof draft.content === 'string' ? draft.content : existing?.content || '',
          categoryId: validCategory,
          important: !!draft.important,
          initial: existing ? { title: existing.title, content: existing.content, categoryId: existing.categoryId, important: existing.important } : { title: '', content: '', categoryId: null, important: false }
        };
        state.mode = 'form';
        render();
      } },
    ]);
  }
}

boot();
