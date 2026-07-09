(() => {
  'use strict';

  const PANELS = ['left', 'right'];
  const TEXT_EXTENSIONS = new Set(['txt', 'md', 'html', 'htm', 'css', 'js', 'json', 'xml', 'svg', 'csv', 'yml', 'yaml', 'toml', 'ini', 'bat', 'cmd', 'ps1', 'py', 'log']);
  const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif']);
  const UNSAFE_NAME = /[\sáéíóúàèìòùäëïöüâêîôûñç()[\]{}#%&+,;=]/i;
  const MAX_PREVIEW_BYTES = 650 * 1024;
  const MAX_AUDIT_TEXT_BYTES = 1600 * 1024;
  const HASH_CAP_BYTES = 20 * 1024 * 1024;
  const HASH_TOTAL_CAP = 500;
  const RECURSIVE_RESULT_CAP = 400;
  const ZIP_MAX_BYTES = 300 * 1024 * 1024;
  const FAV_DB_NAME = 'fileforge404-favorites';
  const FAV_STORE = 'favorites';

  // ---------------------------------------------------------------------
  // Estado
  // ---------------------------------------------------------------------

  function createTabState(side) {
    return {
      id: `${side}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      side,
      label: 'Nueva pestaña',
      mode: null,
      rootHandle: null,
      currentHandle: null,
      rootNode: null,
      currentNode: null,
      breadcrumb: [],
      entries: [],
      selected: null,
      selectedIsRecursive: false,
      checked: new Set(),
      filterRaw: '',
      recursiveActive: false,
      lastRecursiveList: []
    };
  }

  const app = {
    activeSide: 'left',
    lastReport: null,
    panels: {
      left: { tabs: [createTabState('left')], activeIndex: 0 },
      right: { tabs: [createTabState('right')], activeIndex: 0 }
    }
  };

  function getPanel(side) { return app.panels[side]; }
  function getState(side) { const panel = getPanel(side); return panel.tabs[panel.activeIndex]; }

  const panelEls = { left: null, right: null };
  let zipState = null;
  let renameState = null;
  let previewObjectUrl = null;
  const recursiveTimers = {};

  function safeStorageGet(key, fallback = null) {
    try { return window.localStorage ? localStorage.getItem(key) : fallback; }
    catch { return fallback; }
  }

  function safeStorageSet(key, value) {
    try { if (window.localStorage) localStorage.setItem(key, value); }
    catch { /* almacenamiento no disponible o bloqueado por política */ }
  }

  const els = {
    supportLabel: document.getElementById('supportLabel'),
    supportDetail: document.getElementById('supportDetail'),
    supportDot: document.querySelector('.status-dot'),
    toast: document.getElementById('toast'),
    helpDialog: document.getElementById('helpDialog'),
    zipDialog: document.getElementById('zipDialog'),
    renameDialog: document.getElementById('renameDialog'),
    previewTitle: document.getElementById('previewTitle'),
    previewBox: document.getElementById('previewBox'),
    reportBox: document.getElementById('reportBox'),
    auditSide: document.getElementById('auditSide'),
    issueCount: document.getElementById('issueCount'),
    scoreValue: document.getElementById('scoreValue'),
    leftCount: document.getElementById('leftCount'),
    rightCount: document.getElementById('rightCount')
  };

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    checkSupport();
    initPanels();
    if (window.U404Style) window.U404Style.injectSkinPicker('#skinPicker');
    initUiMode();
    bindGlobalEvents();
    bindClassicFunctionKeys();
    registerServiceWorker();
  }

  // ---------------------------------------------------------------------
  // Modo de interfaz: Premium (Universo 404) / Clásico (comandante retro)
  // ---------------------------------------------------------------------

  const UI_MODE_KEY = 'fileforge404.uiMode';

  function initUiMode() {
    const saved = safeStorageGet(UI_MODE_KEY) === 'classic' ? 'classic' : 'premium';
    applyUiMode(saved);
    const btn = document.getElementById('btnUiMode');
    btn.addEventListener('click', () => {
      const next = document.documentElement.dataset.uiMode === 'classic' ? 'premium' : 'classic';
      applyUiMode(next);
      safeStorageSet(UI_MODE_KEY, next);
      notify(next === 'classic' ? 'Modo clásico activado: usa F3–F8 sobre el panel activo.' : 'Modo premium Universo 404 activado.');
    });
  }

  function applyUiMode(mode) {
    document.documentElement.dataset.uiMode = mode;
    const btn = document.getElementById('btnUiMode');
    if (btn) btn.textContent = mode === 'classic' ? 'Modo premium' : 'Modo clásico';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (mode === 'classic') {
      if (meta) meta.content = '#000080';
    } else if (window.U404Style) {
      window.U404Style.apply();
    }
  }

  function bindClassicFunctionKeys() {
    const map = { F3: 'view', F4: 'edit', F5: 'copy', F6: 'renmov', F7: 'mkdir', F8: 'delete', F9: 'help' };
    document.querySelectorAll('.fkeybar [data-fkey]').forEach(button => {
      button.addEventListener('click', () => runFunctionKeyAction(map[button.dataset.fkey]));
    });
    document.addEventListener('keydown', event => {
      if (document.documentElement.dataset.uiMode !== 'classic') return;
      const action = map[event.key];
      if (!action) return;
      event.preventDefault();
      runFunctionKeyAction(action);
    });
  }

  async function runFunctionKeyAction(action) {
    const side = app.activeSide;
    try {
      if (action === 'view') {
        const state = getState(side);
        if (state.selected && state.selected.kind === 'directory') await openEntryRow(side, encodeKey(state.selected), state.selectedIsRecursive);
        else if (state.selected) await selectEntry(side, encodeKey(state.selected), state.selectedIsRecursive);
        else notify('Selecciona un archivo o carpeta en el panel activo.');
      } else if (action === 'edit') {
        notify('Edición de archivos no disponible en la versión web; usa F3 para la vista previa.');
      } else if (action === 'copy') {
        await copySelected(side);
      } else if (action === 'renmov') {
        await renameSelected(side);
      } else if (action === 'mkdir') {
        await createDirectory(side);
      } else if (action === 'delete') {
        await deleteSelected(side);
      } else if (action === 'help') {
        els.helpDialog.showModal();
      }
    } catch (error) {
      console.error(error);
      notify(error.message || 'Ha ocurrido un error inesperado.');
    }
  }

  // ---------------------------------------------------------------------
  // Paneles, pestañas y eventos
  // ---------------------------------------------------------------------

  function initPanels() {
    const tpl = document.getElementById('panelTemplate');
    PANELS.forEach(side => {
      const slot = document.querySelector(`[data-slot="${side}"]`);
      const frag = tpl.content.cloneNode(true);
      const root = frag.querySelector('.file-panel');
      root.dataset.panel = side;
      slot.appendChild(frag);

      const dom = {
        root,
        tabbar: root.querySelector('[data-tabbar]'),
        label: root.querySelector('[data-panel-label]'),
        title: root.querySelector('[data-title]'),
        favbar: root.querySelector('[data-favbar]'),
        path: root.querySelector('[data-path]'),
        search: root.querySelector('[data-search]'),
        recursive: root.querySelector('[data-recursive]'),
        rows: root.querySelector('[data-rows]'),
        selectAll: root.querySelector('[data-select-all]'),
        selectionCount: root.querySelector('[data-selection-count]'),
        folderInput: root.querySelector('.folder-input')
      };
      dom.label.textContent = side === 'left' ? 'Panel izquierdo' : 'Panel derecho';
      panelEls[side] = dom;

      root.addEventListener('focusin', () => { app.activeSide = side; });

      root.querySelectorAll('[data-action]').forEach(button => {
        button.addEventListener('click', async () => {
          const action = button.dataset.action;
          try {
            if (action === 'open') await openFolder(side);
            if (action === 'refresh') await refreshPanel(side);
            if (action === 'up') await navigateUp(side);
            if (action === 'mkdir') await createDirectory(side);
            if (action === 'copy') await copySelected(side);
            if (action === 'rename') await renameSelected(side);
            if (action === 'delete') await deleteSelected(side);
            if (action === 'favorite') await addFavorite(side);
            if (action === 'viewzip') await openZipViewer(side);
            if (action === 'batchrename') openBatchRename(side);
          } catch (error) {
            console.error(error);
            notify(error.message || 'Ha ocurrido un error inesperado.');
          }
        });
      });

      dom.folderInput.addEventListener('change', () => loadFallbackFolder(side, dom.folderInput.files));

      dom.search.addEventListener('input', () => {
        const state = getState(side);
        state.filterRaw = dom.search.value;
        if (state.recursiveActive) scheduleRecursiveSearch(side);
        else renderPanel(side);
      });

      dom.recursive.addEventListener('change', () => {
        const state = getState(side);
        state.recursiveActive = dom.recursive.checked;
        renderPanel(side);
      });

      dom.selectAll.addEventListener('change', () => {
        const state = getState(side);
        const rows = dom.rows.querySelectorAll('.file-row');
        rows.forEach(row => {
          const cb = row.querySelector('.row-check');
          if (!cb) return;
          cb.checked = dom.selectAll.checked;
          if (dom.selectAll.checked) state.checked.add(row.dataset.key);
          else state.checked.delete(row.dataset.key);
          row.classList.toggle('is-checked', dom.selectAll.checked);
        });
        updateSelectionUI(side);
      });

      renderTabbar(side);
      renderFavbar(side);
      renderPanel(side);
    });
  }

  function bindGlobalEvents() {
    document.getElementById('btnHelp').addEventListener('click', () => els.helpDialog.showModal());
    document.getElementById('btnClearPreview').addEventListener('click', clearPreview);
    document.getElementById('btnRunAudit').addEventListener('click', () => runAudit(els.auditSide.value));
    document.getElementById('btnExportReport').addEventListener('click', exportReport);
    document.getElementById('btnCompare').addEventListener('click', comparePanels);
    document.getElementById('btnInventory').addEventListener('click', exportInventoryCsv);
    document.getElementById('btnReset').addEventListener('click', resetApp);
    document.getElementById('btnZipExtractLeft').addEventListener('click', () => extractZipToSide('left'));
    document.getElementById('btnZipExtractRight').addEventListener('click', () => extractZipToSide('right'));
    document.getElementById('btnRenamePreview').addEventListener('click', previewBatchRename);
    document.getElementById('btnRenameApply').addEventListener('click', applyBatchRename);
  }

  function checkSupport() {
    const full = 'showDirectoryPicker' in window && window.isSecureContext;
    if (full) {
      els.supportLabel.textContent = 'Modo completo disponible';
      els.supportDetail.textContent = 'Puedes abrir carpetas, copiar, renombrar, borrar, crear directorios y extraer ZIPs con permiso explícito.';
      els.supportDot.classList.add('ok');
      return;
    }
    els.supportLabel.textContent = 'Modo lectura / compatibilidad';
    els.supportDetail.textContent = 'Tu navegador, el protocolo actual o una política corporativa no ofrece acceso completo al sistema de archivos. Podrás abrir carpetas, auditar, ver ZIPs y comparar, pero no escribir cambios.';
    els.supportDot.classList.add('warn');
  }

  // ---------------------------------------------------------------------
  // Pestañas
  // ---------------------------------------------------------------------

  function renderTabbar(side) {
    const panel = getPanel(side);
    const dom = panelEls[side];
    const tabsHtml = panel.tabs.map((tab, index) => `
      <span class="tab${index === panel.activeIndex ? ' is-active' : ''}" data-tab-index="${index}">
        <span data-tab-select>${escapeHtml(tab.label)}</span>
        ${panel.tabs.length > 1 ? '<button type="button" class="tab-close" data-tab-close aria-label="Cerrar pestaña">✕</button>' : ''}
      </span>`).join('');
    dom.tabbar.innerHTML = `${tabsHtml}<button type="button" class="tab-add" data-tab-add aria-label="Nueva pestaña">+</button>`;

    dom.tabbar.querySelectorAll('[data-tab-select]').forEach(el => {
      el.addEventListener('click', () => switchTab(side, Number(el.closest('.tab').dataset.tabIndex)));
    });
    dom.tabbar.querySelectorAll('[data-tab-close]').forEach(el => {
      el.addEventListener('click', ev => { ev.stopPropagation(); closeTab(side, Number(el.closest('.tab').dataset.tabIndex)); });
    });
    const addBtn = dom.tabbar.querySelector('[data-tab-add]');
    if (addBtn) addBtn.addEventListener('click', () => addTab(side));
  }

  function addTab(side) {
    const panel = getPanel(side);
    panel.tabs.push(createTabState(side));
    panel.activeIndex = panel.tabs.length - 1;
    renderTabbar(side);
    renderPanel(side);
    clearPreview();
  }

  function switchTab(side, index) {
    const panel = getPanel(side);
    if (index === panel.activeIndex) return;
    panel.activeIndex = index;
    renderTabbar(side);
    renderPanel(side);
    clearPreview();
  }

  function closeTab(side, index) {
    const panel = getPanel(side);
    panel.tabs.splice(index, 1);
    if (!panel.tabs.length) panel.tabs.push(createTabState(side));
    if (panel.activeIndex >= panel.tabs.length) panel.activeIndex = panel.tabs.length - 1;
    else if (index < panel.activeIndex) panel.activeIndex -= 1;
    renderTabbar(side);
    renderPanel(side);
    clearPreview();
  }

  // ---------------------------------------------------------------------
  // Apertura de carpetas
  // ---------------------------------------------------------------------

  async function openFolder(side) {
    app.activeSide = side;
    if ('showDirectoryPicker' in window && window.isSecureContext) {
      const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      const state = getState(side);
      state.mode = 'fs';
      state.rootHandle = handle;
      state.currentHandle = handle;
      state.rootNode = null;
      state.currentNode = null;
      state.breadcrumb = [{ name: handle.name, handle }];
      state.selected = null;
      state.checked.clear();
      state.label = handle.name;
      await refreshPanel(side);
      renderTabbar(side);
      renderFavbar(side);
      notify(`${handle.name} abierto en modo completo.`);
    } else {
      panelEls[side].folderInput.click();
    }
  }

  async function loadFallbackFolder(side, fileList) {
    if (!fileList || !fileList.length) return;
    const files = Array.from(fileList);
    const rootName = getFallbackRootName(files[0]);
    const rootNode = buildTree(files, rootName);
    const state = getState(side);
    state.mode = 'fallback';
    state.rootHandle = null;
    state.currentHandle = null;
    state.rootNode = rootNode;
    state.currentNode = rootNode;
    state.breadcrumb = [{ name: rootName, node: rootNode }];
    state.entries = entriesFromNode(rootNode);
    state.selected = null;
    state.checked.clear();
    state.label = rootName;
    renderPanel(side);
    renderTabbar(side);
    notify(`${rootName} abierto en modo lectura.`);
  }

  function getFallbackRootName(file) {
    const rel = file.webkitRelativePath || file.name;
    return rel.includes('/') ? rel.split('/')[0] : 'Carpeta seleccionada';
  }

  function buildTree(files, rootName) {
    const root = { name: rootName, kind: 'directory', path: '', children: new Map() };
    for (const file of files) {
      const rel = file.webkitRelativePath || file.name;
      const parts = rel.split('/').filter(Boolean);
      if (parts[0] === rootName) parts.shift();
      let node = root;
      parts.forEach((part, index) => {
        const isFile = index === parts.length - 1;
        if (isFile) {
          node.children.set(part, {
            name: part,
            kind: 'file',
            file,
            size: file.size,
            lastModified: file.lastModified,
            path: parts.join('/')
          });
          return;
        }
        if (!node.children.has(part)) {
          const childPath = parts.slice(0, index + 1).join('/');
          node.children.set(part, { name: part, kind: 'directory', path: childPath, children: new Map() });
        }
        node = node.children.get(part);
      });
    }
    return root;
  }

  function entriesFromNode(node) {
    return Array.from(node.children.values())
      .map(entry => ({
        name: entry.name,
        kind: entry.kind,
        node: entry.kind === 'directory' ? entry : null,
        file: entry.kind === 'file' ? entry.file : null,
        size: entry.kind === 'file' ? entry.size : null,
        lastModified: entry.kind === 'file' ? entry.lastModified : null,
        path: entry.path || entry.name
      }))
      .sort(sortEntries);
  }

  async function refreshPanel(side) {
    const state = getState(side);
    state.selected = null;
    state.checked.clear();
    if (state.mode === 'fs') {
      state.entries = await entriesFromHandle(state.currentHandle, currentPathPrefix(state));
    } else if (state.mode === 'fallback') {
      state.entries = entriesFromNode(state.currentNode);
    } else {
      notify('Primero abre una carpeta.');
    }
    renderPanel(side);
  }

  async function entriesFromHandle(directoryHandle, basePath) {
    const entries = [];
    for await (const [name, handle] of directoryHandle.entries()) {
      const item = { name, kind: handle.kind, handle, size: null, lastModified: null, path: joinPath(basePath, name) };
      if (handle.kind === 'file') {
        try {
          const file = await handle.getFile();
          item.size = file.size;
          item.lastModified = file.lastModified;
          item.file = file;
        } catch {
          item.size = null;
        }
      }
      entries.push(item);
    }
    return entries.sort(sortEntries);
  }

  function sortEntries(a, b) {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' });
  }

  // ---------------------------------------------------------------------
  // Búsqueda (local, ext:, tamaño, /regex/) y modo recursivo
  // ---------------------------------------------------------------------

  function buildPredicate(raw) {
    const query = (raw || '').trim();
    if (!query) return () => true;
    if (query.length > 2 && query.startsWith('/') && query.lastIndexOf('/') > 0) {
      const lastSlash = query.lastIndexOf('/');
      const pattern = query.slice(1, lastSlash);
      const flags = query.slice(lastSlash + 1);
      try {
        const re = new RegExp(pattern, flags.includes('i') ? flags : `${flags}i`);
        return entry => re.test(entry.name);
      } catch {
        // patrón inválido: cae al modo de tokens
      }
    }
    const tokens = query.split(/\s+/).filter(Boolean);
    const sizeFilters = [];
    const extFilters = [];
    const textTokens = [];
    for (const token of tokens) {
      const extMatch = token.match(/^ext:(.+)$/i);
      if (extMatch) { extFilters.push(extMatch[1].toLowerCase().replace(/^\./, '')); continue; }
      const sizeMatch = token.match(/^([<>]=?)(\d+(?:\.\d+)?)(kb|mb|gb|b)?$/i);
      if (sizeMatch) {
        const [, op, num, unit] = sizeMatch;
        const mult = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3 }[(unit || 'b').toLowerCase()];
        sizeFilters.push({ op, bytes: parseFloat(num) * mult });
        continue;
      }
      textTokens.push(token.toLowerCase());
    }
    return entry => {
      if (extFilters.length && !extFilters.includes(extensionOf(entry.name))) return false;
      if (sizeFilters.length && entry.kind === 'file') {
        for (const filter of sizeFilters) {
          const size = entry.size || 0;
          if (filter.op === '>' && !(size > filter.bytes)) return false;
          if (filter.op === '>=' && !(size >= filter.bytes)) return false;
          if (filter.op === '<' && !(size < filter.bytes)) return false;
          if (filter.op === '<=' && !(size <= filter.bytes)) return false;
        }
      }
      if (textTokens.length) {
        const haystack = (entry.path || entry.name).toLowerCase();
        if (!textTokens.every(token => haystack.includes(token))) return false;
      }
      return true;
    };
  }

  function scheduleRecursiveSearch(side) {
    clearTimeout(recursiveTimers[side]);
    recursiveTimers[side] = setTimeout(() => runRecursiveSearch(side), 260);
  }

  async function runRecursiveSearch(side) {
    const state = getState(side);
    if (!state.mode) { renderRows(side, [], { recursive: true }); return; }
    let items;
    try {
      items = await collectPanel(side);
    } catch (error) {
      notify(error.message);
      return;
    }
    const predicate = buildPredicate(state.filterRaw);
    const filtered = items.filter(predicate);
    state.lastRecursiveList = filtered.slice(0, RECURSIVE_RESULT_CAP);
    renderRows(side, state.lastRecursiveList, { recursive: true, truncated: filtered.length > RECURSIVE_RESULT_CAP });
  }

  // ---------------------------------------------------------------------
  // Render de filas, selección simple y múltiple
  // ---------------------------------------------------------------------

  function renderPanel(side) {
    const state = getState(side);
    const dom = panelEls[side];
    dom.title.textContent = state.breadcrumb[0]?.name || state.label || 'Sin carpeta';
    dom.path.textContent = state.breadcrumb.length ? state.breadcrumb.map(part => part.name).join(' / ') : '/';
    els[`${side}Count`].textContent = state.entries.length.toString();

    if (state.recursiveActive && state.filterRaw.trim()) {
      runRecursiveSearch(side);
      return;
    }
    const predicate = buildPredicate(state.filterRaw);
    const filtered = state.entries.filter(predicate);
    renderRows(side, filtered, { recursive: false });
  }

  function renderRows(side, list, opts) {
    const state = getState(side);
    const dom = panelEls[side];

    if (!list.length) {
      const message = opts.recursive
        ? 'Sin resultados en la búsqueda recursiva.'
        : (state.entries.length ? 'Sin resultados para este filtro.' : (state.mode ? 'Esta carpeta está vacía.' : 'Abre una carpeta para empezar.'));
      dom.rows.innerHTML = `<tr><td colspan="5" class="empty">${message}</td></tr>`;
      updateSelectionUI(side);
      return;
    }

    dom.rows.innerHTML = list.map(entry => {
      const id = encodeKey(entry);
      const isSelected = state.selected && encodeKey(state.selected) === id;
      const isChecked = state.checked.has(id);
      const type = entry.kind === 'directory' ? 'Carpeta' : (extensionOf(entry.name).toUpperCase() || 'Archivo');
      const icon = entry.kind === 'directory' ? '📁' : iconFor(entry.name);
      const displayName = opts.recursive ? (entry.path || entry.name) : entry.name;
      return `<tr class="file-row${isSelected ? ' is-selected' : ''}${isChecked ? ' is-checked' : ''}" data-kind="${entry.kind}" data-key="${escapeHtml(id)}" tabindex="0">
        <td class="col-check">${opts.recursive ? '' : `<input type="checkbox" class="row-check" ${isChecked ? 'checked' : ''} aria-label="Seleccionar ${escapeHtml(entry.name)}" />`}</td>
        <td><span class="file-name"><span aria-hidden="true">${icon}</span><span>${escapeHtml(displayName)}</span></span></td>
        <td><span class="badge">${escapeHtml(type)}</span></td>
        <td>${entry.kind === 'file' ? formatBytes(entry.size) : '—'}</td>
        <td>${entry.lastModified ? formatDate(entry.lastModified) : '—'}</td>
      </tr>`;
    }).join('');

    dom.rows.querySelectorAll('.file-row').forEach(row => {
      const key = row.dataset.key;
      row.addEventListener('click', ev => {
        if (ev.target.closest('.row-check')) return;
        selectEntry(side, key, opts.recursive);
      });
      row.addEventListener('dblclick', () => openEntryRow(side, key, opts.recursive));
      row.addEventListener('keydown', event => { if (event.key === 'Enter') openEntryRow(side, key, opts.recursive); });
      const checkbox = row.querySelector('.row-check');
      if (checkbox) {
        checkbox.addEventListener('click', ev => ev.stopPropagation());
        checkbox.addEventListener('change', () => {
          if (checkbox.checked) state.checked.add(key); else state.checked.delete(key);
          row.classList.toggle('is-checked', checkbox.checked);
          updateSelectionUI(side);
        });
      }
    });
    updateSelectionUI(side);
  }

  function updateSelectionUI(side) {
    const state = getState(side);
    const dom = panelEls[side];
    const count = state.checked.size;
    dom.selectionCount.hidden = count === 0;
    if (count > 0) dom.selectionCount.textContent = `${count} seleccionados`;
    const rows = Array.from(dom.rows.querySelectorAll('.file-row'));
    const visibleKeys = rows.map(row => row.dataset.key);
    const checkedVisible = visibleKeys.filter(key => state.checked.has(key)).length;
    if (dom.selectAll) {
      dom.selectAll.checked = visibleKeys.length > 0 && checkedVisible === visibleKeys.length;
      dom.selectAll.indeterminate = checkedVisible > 0 && checkedVisible < visibleKeys.length;
    }
  }

  function encodeKey(entry) {
    return `${entry.kind}:${entry.path || entry.name}`;
  }

  function highlightSelection(side) {
    const state = getState(side);
    const dom = panelEls[side];
    dom.rows.querySelectorAll('.file-row').forEach(row => {
      row.classList.toggle('is-selected', !!(state.selected && encodeKey(state.selected) === row.dataset.key));
    });
  }

  async function selectEntry(side, key, isRecursive) {
    app.activeSide = side;
    const state = getState(side);
    const source = isRecursive ? state.lastRecursiveList : state.entries;
    const entry = (source || []).find(item => encodeKey(item) === key) || null;
    state.selected = entry;
    state.selectedIsRecursive = !!isRecursive;
    highlightSelection(side);
    if (entry && entry.kind === 'file') await previewFile(side, entry);
    if (entry && entry.kind === 'directory') {
      els.previewTitle.textContent = entry.name;
      els.previewBox.innerHTML = `<p><strong>Carpeta:</strong> ${escapeHtml(entry.path || entry.name)}</p><p>Doble clic o Enter para entrar.</p>`;
    }
  }

  async function openEntryRow(side, key, isRecursive) {
    const state = getState(side);
    const source = isRecursive ? state.lastRecursiveList : state.entries;
    const entry = (source || []).find(item => encodeKey(item) === key);
    if (!entry) return;
    if (entry.kind !== 'directory') { await selectEntry(side, key, isRecursive); return; }
    if (isRecursive) { await openPathInTab(side, entry.path); return; }
    state.selected = null;
    state.checked.clear();
    if (state.mode === 'fs') {
      state.currentHandle = entry.handle;
      state.breadcrumb.push({ name: entry.name, handle: entry.handle });
      await refreshPanel(side);
    } else if (state.mode === 'fallback') {
      state.currentNode = entry.node;
      state.breadcrumb.push({ name: entry.name, node: entry.node });
      await refreshPanel(side);
    }
  }

  async function openPathInTab(side, path) {
    const state = getState(side);
    const parts = normalizePath(path).split('/').filter(Boolean);
    state.selected = null;
    state.checked.clear();
    try {
      if (state.mode === 'fs') {
        let handle = state.rootHandle;
        const breadcrumb = [{ name: state.rootHandle.name, handle }];
        for (const part of parts) {
          handle = await handle.getDirectoryHandle(part);
          breadcrumb.push({ name: part, handle });
        }
        state.currentHandle = handle;
        state.breadcrumb = breadcrumb;
      } else if (state.mode === 'fallback') {
        let node = state.rootNode;
        const breadcrumb = [{ name: state.rootNode.name, node }];
        for (const part of parts) {
          node = node.children.get(part);
          if (!node) throw new Error('Ruta no encontrada.');
          breadcrumb.push({ name: part, node });
        }
        state.currentNode = node;
        state.breadcrumb = breadcrumb;
      }
    } catch (error) {
      notify(error.message || 'No se pudo navegar a esa carpeta.');
      return;
    }
    state.recursiveActive = false;
    state.filterRaw = '';
    const dom = panelEls[side];
    dom.recursive.checked = false;
    dom.search.value = '';
    await refreshPanel(side);
    renderTabbar(side);
  }

  async function navigateUp(side) {
    const state = getState(side);
    if (!state.breadcrumb.length) return notify('Primero abre una carpeta.');
    if (state.breadcrumb.length === 1) return notify('Ya estás en la raíz de la carpeta seleccionada.');
    state.breadcrumb.pop();
    const current = state.breadcrumb[state.breadcrumb.length - 1];
    state.currentHandle = current.handle || null;
    state.currentNode = current.node || null;
    await refreshPanel(side);
  }

  function getSelectionForAction(side) {
    const state = getState(side);
    if (state.checked.size > 0) return state.entries.filter(entry => state.checked.has(encodeKey(entry)));
    if (state.selected && !state.selectedIsRecursive) return [state.selected];
    return [];
  }

  // ---------------------------------------------------------------------
  // Escritura: crear, copiar, renombrar, borrar
  // ---------------------------------------------------------------------

  async function ensureWritePermission(state) {
    if (state.mode !== 'fs' || !state.rootHandle) throw new Error('Esta acción requiere modo completo con File System Access API.');
    if (!state.rootHandle.queryPermission || !state.rootHandle.requestPermission) return true;
    const current = await state.rootHandle.queryPermission({ mode: 'readwrite' });
    if (current === 'granted') return true;
    const requested = await state.rootHandle.requestPermission({ mode: 'readwrite' });
    if (requested !== 'granted') throw new Error('No hay permiso de escritura para esta carpeta.');
    return true;
  }

  async function createDirectory(side) {
    const state = getState(side);
    await ensureWritePermission(state);
    const name = prompt('Nombre de la nueva carpeta:');
    if (!name) return;
    validateNewName(name);
    await state.currentHandle.getDirectoryHandle(name, { create: true });
    await refreshPanel(side);
    notify(`Carpeta creada: ${name}`);
  }

  async function copySelected(fromSide) {
    const source = getState(fromSide);
    const targetSide = fromSide === 'left' ? 'right' : 'left';
    const target = getState(targetSide);
    const items = getSelectionForAction(fromSide);
    if (!items.length) return notify('Selecciona uno o varios archivos/carpetas primero.');
    if (source.mode !== 'fs') return notify('Copiar desde modo lectura no está disponible en esta versión.');
    await ensureWritePermission(target);
    let ok = 0;
    for (const item of items) {
      try { await copyHandle(item.handle, target.currentHandle, item.name); ok++; }
      catch (error) { console.error(error); }
    }
    await refreshPanel(targetSide);
    notify(`Copiados ${ok}/${items.length} elemento(s) a panel ${targetSide === 'right' ? 'derecho' : 'izquierdo'}.`);
  }

  async function copyHandle(handle, targetDirectory, targetName) {
    if (handle.kind === 'file') {
      const file = await handle.getFile();
      const newHandle = await targetDirectory.getFileHandle(targetName, { create: true });
      const writable = await newHandle.createWritable();
      await writable.write(file);
      await writable.close();
      return;
    }
    const newDir = await targetDirectory.getDirectoryHandle(targetName, { create: true });
    for await (const [name, child] of handle.entries()) {
      await copyHandle(child, newDir, name);
    }
  }

  async function renameSelected(side) {
    const state = getState(side);
    const items = getSelectionForAction(side);
    if (!items.length) return notify('Selecciona un archivo o carpeta primero.');
    if (items.length > 1) { openBatchRename(side); return; }
    await ensureWritePermission(state);
    const current = items[0];
    const newName = prompt('Nuevo nombre:', current.name);
    if (!newName || newName === current.name) return;
    validateNewName(newName);
    if (entryNameExists(state, newName)) return notify('Ya existe un elemento con ese nombre en esta carpeta.');
    await copyHandle(current.handle, state.currentHandle, newName);
    await state.currentHandle.removeEntry(current.name, { recursive: current.kind === 'directory' });
    state.checked.clear();
    await refreshPanel(side);
    notify(`Renombrado a: ${newName}`);
  }

  async function deleteSelected(side) {
    const state = getState(side);
    const items = getSelectionForAction(side);
    if (!items.length) return notify('Selecciona uno o varios archivos/carpetas primero.');
    await ensureWritePermission(state);
    const ok = confirm(`¿Borrar ${items.length} elemento(s)? Esta acción no se puede deshacer.`);
    if (!ok) return;
    let done = 0;
    for (const item of items) {
      try { await state.currentHandle.removeEntry(item.name, { recursive: item.kind === 'directory' }); done++; }
      catch (error) { console.error(error); }
    }
    state.checked.clear();
    await refreshPanel(side);
    clearPreview();
    notify(`Borrados ${done}/${items.length} elemento(s).`);
  }

  function entryNameExists(state, name) {
    return state.entries.some(entry => entry.name === name);
  }

  function validateNewName(name) {
    const clean = String(name || '').trim();
    if (!clean) throw new Error('El nombre no puede estar vacío.');
    if (clean !== name) throw new Error('El nombre no puede empezar ni terminar con espacios.');
    if (clean.includes('/') || clean.includes('\\')) throw new Error('El nombre no puede contener barras.');
    if (clean === '.' || clean === '..') throw new Error('Nombre no válido.');
    if (/[\x00-\x1f<>:"|?*]/.test(clean)) throw new Error('El nombre contiene caracteres no válidos para Windows/GitHub.');
  }

  // ---------------------------------------------------------------------
  // Renombrado por lotes
  // ---------------------------------------------------------------------

  function computeBatchNames(items, opts) {
    const { find, replace, prefix, suffix, numberTemplate, pad } = opts;
    let findRe = null;
    if (find) {
      const regexMatch = find.match(/^\/(.*)\/([a-z]*)$/i);
      if (regexMatch) {
        try { findRe = new RegExp(regexMatch[1], regexMatch[2].includes('g') ? regexMatch[2] : `${regexMatch[2]}g`); }
        catch { throw new Error('La expresión regular del renombrado no es válida.'); }
      }
    }
    return items.map((item, index) => {
      const ext = item.kind === 'file' ? extensionOf(item.name) : '';
      const base = item.kind === 'file' && ext ? item.name.slice(0, -(ext.length + 1)) : item.name;
      let newBase = base;
      if (find) newBase = findRe ? newBase.replace(findRe, replace || '') : newBase.split(find).join(replace || '');
      if (numberTemplate) {
        const num = String(index + 1).padStart(Number(pad) || 1, '0');
        newBase = numberTemplate.replace('{n}', num);
      }
      newBase = `${prefix || ''}${newBase}${suffix || ''}`;
      const newName = item.kind === 'file' && ext ? `${newBase}.${ext}` : newBase;
      return { item, newName };
    });
  }

  function openBatchRename(side) {
    const state = getState(side);
    const items = getSelectionForAction(side);
    if (!items.length) return notify('Selecciona uno o varios archivos primero.');
    if (state.mode !== 'fs') return notify('El renombrado por lotes requiere modo completo (Chrome/Edge).');
    renameState = { side, items };
    document.getElementById('renameCount').textContent = String(items.length);
    document.getElementById('renamePreview').innerHTML = '';
    document.getElementById('renameFind').value = '';
    document.getElementById('renameReplace').value = '';
    document.getElementById('renamePrefix').value = '';
    document.getElementById('renameSuffix').value = '';
    document.getElementById('renameNumber').value = '';
    els.renameDialog.showModal();
  }

  function readRenameForm() {
    return {
      find: document.getElementById('renameFind').value.trim(),
      replace: document.getElementById('renameReplace').value,
      prefix: document.getElementById('renamePrefix').value,
      suffix: document.getElementById('renameSuffix').value,
      numberTemplate: document.getElementById('renameNumber').value.trim(),
      pad: document.getElementById('renamePad').value
    };
  }

  function validateBatchRenamePlan(plan, state) {
    const selectedNames = new Set(plan.map(({ item }) => item.name));
    const existingNames = new Set(state.entries.filter(entry => !selectedNames.has(entry.name)).map(entry => entry.name));
    const usedNames = new Set();
    const problems = [];
    for (const { item, newName } of plan) {
      try { validateNewName(newName); }
      catch (error) { problems.push(`${item.name} → ${newName || '(vacío)'}: ${error.message}`); }
      if (newName !== item.name && existingNames.has(newName)) problems.push(`${item.name} → ${newName}: ya existe en la carpeta.`);
      if (usedNames.has(newName)) problems.push(`${item.name} → ${newName}: nombre duplicado dentro del lote.`);
      usedNames.add(newName);
    }
    return problems;
  }

  function previewBatchRename() {
    if (!renameState) return [];
    const box = document.getElementById('renamePreview');
    let plan;
    try {
      const opts = readRenameForm();
      plan = computeBatchNames(renameState.items, opts);
    } catch (error) {
      box.innerHTML = `<div class="row is-conflict"><span>Error</span><span>${escapeHtml(error.message)}</span></div>`;
      notify(error.message);
      return [];
    }
    const state = getState(renameState.side);
    const problems = validateBatchRenamePlan(plan, state);
    const problemSet = new Set(problems.map(problem => problem.split(':')[0]));
    box.innerHTML = plan.map(({ item, newName }) => {
      const label = `${item.name} → ${newName}`;
      const conflict = problemSet.has(label);
      return `<div class="row${conflict ? ' is-conflict' : ''}"><span>${escapeHtml(item.name)}</span><span>→ ${escapeHtml(newName)}</span></div>`;
    }).join('') + (problems.length ? `<div class="row is-conflict"><span>Bloqueado</span><span>${escapeHtml(problems.slice(0, 4).join(' · '))}${problems.length > 4 ? '…' : ''}</span></div>` : '');
    return plan;
  }

  async function applyBatchRename() {
    if (!renameState) return;
    const plan = previewBatchRename();
    if (!plan.length) return;
    const state = getState(renameState.side);
    const problems = validateBatchRenamePlan(plan, state);
    if (problems.length) {
      notify(`Renombrado bloqueado: ${problems.length} problema(s) en la vista previa.`);
      return;
    }
    await ensureWritePermission(state);
    let done = 0;
    for (const { item, newName } of plan) {
      if (newName === item.name) continue;
      try {
        await copyHandle(item.handle, state.currentHandle, newName);
        await state.currentHandle.removeEntry(item.name, { recursive: item.kind === 'directory' });
        done++;
      } catch (error) { console.error(error); }
    }
    state.checked.clear();
    await refreshPanel(renameState.side);
    notify(`Renombrados ${done} elemento(s).`);
    els.renameDialog.close();
    renameState = null;
  }

  // ---------------------------------------------------------------------
  // Favoritos (IndexedDB, guarda FileSystemDirectoryHandle)
  // ---------------------------------------------------------------------

  function openFavoritesDb() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB no disponible en este navegador.')); return; }
      const req = indexedDB.open(FAV_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FAV_STORE)) db.createObjectStore(FAV_STORE, { keyPath: 'id', autoIncrement: true });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
  }

  async function favTx(mode) {
    const db = await openFavoritesDb();
    return db.transaction(FAV_STORE, mode).objectStore(FAV_STORE);
  }

  async function addFavorite(side) {
    const state = getState(side);
    if (state.mode !== 'fs' || !state.rootHandle) throw new Error('Solo puedes guardar como favorita una carpeta abierta en modo completo.');
    const store = await favTx('readwrite');
    await reqToPromise(store.add({ side, name: state.rootHandle.name, handle: state.rootHandle, createdAt: Date.now() }));
    notify(`Guardada como favorita: ${state.rootHandle.name}`);
    await renderFavbar(side);
  }

  async function listFavorites(side) {
    const store = await favTx('readonly');
    const all = await reqToPromise(store.getAll());
    return all.filter(fav => fav.side === side).sort((a, b) => b.createdAt - a.createdAt);
  }

  async function removeFavorite(id, side) {
    const store = await favTx('readwrite');
    await reqToPromise(store.delete(id));
    await renderFavbar(side);
  }

  async function renderFavbar(side) {
    const bar = panelEls[side].favbar;
    let favs = [];
    try { favs = await listFavorites(side); } catch { bar.hidden = true; return; }
    if (!favs.length) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    bar.innerHTML = favs.map(fav => `<span class="fav-chip" data-fav-id="${fav.id}"><span data-fav-open>★ ${escapeHtml(fav.name)}</span><button type="button" data-fav-remove aria-label="Quitar favorita">✕</button></span>`).join('');
    bar.querySelectorAll('[data-fav-open]').forEach(el => {
      el.addEventListener('click', () => openFavorite(side, Number(el.closest('.fav-chip').dataset.favId)));
    });
    bar.querySelectorAll('[data-fav-remove]').forEach(el => {
      el.addEventListener('click', ev => { ev.stopPropagation(); removeFavorite(Number(el.closest('.fav-chip').dataset.favId), side); });
    });
  }

  async function openFavorite(side, id) {
    try {
      const store = await favTx('readonly');
      const fav = await reqToPromise(store.get(id));
      if (!fav) return notify('Favorita no encontrada.');
      if (fav.handle.queryPermission) {
        const perm = await fav.handle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted') {
          const requested = await fav.handle.requestPermission({ mode: 'readwrite' });
          if (requested !== 'granted') throw new Error('Permiso denegado para esta carpeta favorita.');
        }
      }
      const state = getState(side);
      state.mode = 'fs';
      state.rootHandle = fav.handle;
      state.currentHandle = fav.handle;
      state.rootNode = null;
      state.currentNode = null;
      state.breadcrumb = [{ name: fav.handle.name, handle: fav.handle }];
      state.selected = null;
      state.checked.clear();
      state.label = fav.handle.name;
      await refreshPanel(side);
      renderTabbar(side);
      notify(`${fav.handle.name} abierta desde favoritos.`);
    } catch (error) {
      notify(error.message || 'No se pudo abrir la carpeta favorita.');
    }
  }

  // ---------------------------------------------------------------------
  // Vista previa
  // ---------------------------------------------------------------------

  async function previewFile(side, entry) {
    if (previewObjectUrl) { URL.revokeObjectURL(previewObjectUrl); previewObjectUrl = null; }
    const file = await getFileFromEntry(entry);
    if (!file) return;
    const ext = extensionOf(file.name);
    els.previewTitle.textContent = file.name;

    if (IMAGE_EXTENSIONS.has(ext)) {
      const url = URL.createObjectURL(file);
      previewObjectUrl = url;
      els.previewBox.innerHTML = `<img alt="Vista previa de ${escapeHtml(file.name)}" src="${url}"><p>${formatBytes(file.size)} · ${escapeHtml(file.type || ext)}</p>`;
      return;
    }

    if (TEXT_EXTENSIONS.has(ext) || file.type.startsWith('text/')) {
      if (file.size > MAX_PREVIEW_BYTES) {
        els.previewBox.innerHTML = `<p>Archivo de texto grande (${formatBytes(file.size)}). La vista previa se ha omitido para mantener la app fluida.</p>`;
        return;
      }
      const text = await file.text();
      els.previewBox.innerHTML = `<pre>${escapeHtml(text.slice(0, 80000))}</pre>`;
      return;
    }

    if (ext === 'zip') {
      els.previewBox.innerHTML = `<p><strong>Nombre:</strong> ${escapeHtml(file.name)}</p><p><strong>Tamaño:</strong> ${formatBytes(file.size)}</p><p>Usa el botón <strong>“Ver ZIP”</strong> en el pie del panel para explorar o extraer su contenido.</p>`;
      return;
    }

    els.previewBox.innerHTML = `<p><strong>Nombre:</strong> ${escapeHtml(file.name)}</p><p><strong>Tamaño:</strong> ${formatBytes(file.size)}</p><p><strong>Tipo:</strong> ${escapeHtml(file.type || 'desconocido')}</p><p>Vista previa no disponible para este formato.</p>`;
  }

  async function getFileFromEntry(entry) {
    if (entry.file) return entry.file;
    if (entry.handle && entry.handle.kind === 'file') return entry.handle.getFile();
    return null;
  }

  function clearPreview() {
    if (previewObjectUrl) { URL.revokeObjectURL(previewObjectUrl); previewObjectUrl = null; }
    els.previewTitle.textContent = 'Selecciona un archivo';
    els.previewBox.textContent = 'Aquí aparecerá el contenido de texto, imagen o metadatos del archivo seleccionado.';
  }

  // ---------------------------------------------------------------------
  // Recolección de árbol completo (para audit, compare, csv, búsqueda)
  // ---------------------------------------------------------------------

  async function collectPanel(side) {
    const state = getState(side);
    if (!state.mode) throw new Error(`El panel ${side === 'left' ? 'izquierdo' : 'derecho'} no tiene carpeta abierta.`);
    if (state.mode === 'fs') {
      const items = [];
      await walkHandle(state.rootHandle, '', items);
      return items.sort((a, b) => a.path.localeCompare(b.path, 'es', { numeric: true }));
    }
    const items = [];
    walkNode(state.rootNode, '', items);
    return items.sort((a, b) => a.path.localeCompare(b.path, 'es', { numeric: true }));
  }

  async function walkHandle(directoryHandle, prefix, items) {
    for await (const [name, handle] of directoryHandle.entries()) {
      const path = joinPath(prefix, name);
      if (handle.kind === 'directory') {
        items.push({ path, name, kind: 'directory', size: 0, lastModified: null, handle });
        await walkHandle(handle, path, items);
      } else {
        let file = null;
        try { file = await handle.getFile(); } catch { file = null; }
        items.push({
          path, name, kind: 'file',
          size: file ? file.size : 0,
          lastModified: file ? file.lastModified : null,
          handle, file
        });
      }
    }
  }

  function walkNode(node, prefix, items) {
    for (const entry of node.children.values()) {
      const path = joinPath(prefix, entry.name);
      if (entry.kind === 'directory') {
        items.push({ path, name: entry.name, kind: 'directory', size: 0, lastModified: null, node: entry });
        walkNode(entry, path, items);
      } else {
        items.push({ path, name: entry.name, kind: 'file', size: entry.size, lastModified: entry.lastModified, file: entry.file });
      }
    }
  }

  // ---------------------------------------------------------------------
  // Auditor GitHub Pages
  // ---------------------------------------------------------------------

  async function runAudit(side = app.activeSide) {
    app.activeSide = side;
    try {
      const items = await collectPanel(side);
      const report = await auditItems(side, items);
      app.lastReport = report;
      renderAudit(report);
      notify(`Auditoría completada: ${report.score}/100`);
    } catch (error) {
      notify(error.message);
    }
  }

  async function auditItems(side, items) {
    const issues = [];
    const files = items.filter(item => item.kind === 'file');
    const directories = items.filter(item => item.kind === 'directory');
    const fileSet = new Set(files.map(item => normalizePath(item.path)));
    const dirSet = new Set(directories.map(item => normalizePath(item.path)));
    const rootFiles = new Set(files.filter(file => !file.path.includes('/')).map(file => file.name.toLowerCase()));
    const totalBytes = files.reduce((sum, file) => sum + (file.size || 0), 0);

    if (!rootFiles.has('index.html')) {
      issues.push(makeIssue('critical', 'Falta index.html en la raíz', 'GitHub Pages necesita un index.html en la raíz del repositorio o carpeta publicada.'));
    } else {
      issues.push(makeIssue('ok', 'index.html encontrado', 'La carpeta tiene página de entrada en la raíz.'));
    }

    if (items.length > 100) {
      issues.push(makeIssue('warn', 'Más de 100 elementos', `Hay ${items.length} elementos. La subida web de GitHub suele fallar o volverse incómoda con carpetas grandes; usa Git, GitHub Desktop o sube un ZIP/commit por bloques.`));
    }

    const forbidden = items.filter(item => /(^|\/)(node_modules|\.git|\.env|dist_old|backup|__MACOSX)(\/|$)/i.test(item.path) || /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(item.path));
    if (forbidden.length) {
      issues.push(makeIssue('critical', 'Archivos o carpetas que no deberían publicarse', forbidden.slice(0, 14).map(item => item.path).join('\n')));
    }

    const unsafe = items.filter(item => UNSAFE_NAME.test(item.name));
    if (unsafe.length) {
      issues.push(makeIssue('warn', 'Nombres problemáticos para web/GitHub Pages', unsafe.slice(0, 20).map(item => item.path).join('\n')));
    }

    const uppercase = items.filter(item => /[A-Z]/.test(item.name) && item.kind === 'file');
    if (uppercase.length) {
      issues.push(makeIssue('info', 'Archivos con mayúsculas', 'No siempre es un error, pero en GitHub Pages conviene mantener rutas consistentes en minúsculas.'));
    }

    const largeFiles = files.filter(file => file.size > 2 * 1024 * 1024);
    if (largeFiles.length) {
      issues.push(makeIssue('warn', 'Assets pesados', largeFiles.slice(0, 15).map(file => `${file.path} · ${formatBytes(file.size)}`).join('\n')));
    }
    if (totalBytes > 50 * 1024 * 1024) {
      issues.push(makeIssue('warn', 'Proyecto pesado', `Tamaño total aproximado: ${formatBytes(totalBytes)}. Revisa imágenes, audios, vídeos y librerías.`));
    }

    const manifest = files.find(file => file.path.toLowerCase() === 'manifest.webmanifest' || file.path.toLowerCase() === 'manifest.json');
    if (manifest) {
      await auditManifest(manifest, issues);
    } else {
      issues.push(makeIssue('info', 'Sin manifest PWA', 'No es obligatorio, pero si quieres instalación móvil conviene tener manifest.webmanifest.'));
    }

    const serviceWorker = files.find(file => /(^|\/)service-worker\.js$/i.test(file.path) || /(^|\/)sw\.js$/i.test(file.path));
    if (!serviceWorker) {
      issues.push(makeIssue('info', 'Sin service worker', 'Correcto si no quieres PWA/offline. Para app instalable, añade service-worker.js.'));
    }

    await auditReferences(files, fileSet, dirSet, issues);

    const critical = issues.filter(issue => issue.severity === 'critical').length;
    const warn = issues.filter(issue => issue.severity === 'warn').length;
    const info = issues.filter(issue => issue.severity === 'info').length;
    const score = Math.max(0, Math.min(100, 100 - critical * 18 - warn * 6 - info * 1));

    return {
      type: 'audit', side, generatedAt: new Date().toISOString(),
      totalItems: items.length, totalFiles: files.length, totalDirectories: directories.length,
      totalBytes, score, issues
    };
  }

  async function auditManifest(manifest, issues) {
    try {
      const file = await getFileFromItem(manifest);
      if (!file || file.size > MAX_AUDIT_TEXT_BYTES) return;
      const json = JSON.parse(await file.text());
      const missing = ['name', 'short_name', 'start_url', 'display', 'icons'].filter(key => !json[key]);
      if (missing.length) issues.push(makeIssue('warn', 'Manifest incompleto', `Faltan campos recomendados: ${missing.join(', ')}.`));
      else issues.push(makeIssue('ok', 'Manifest PWA correcto', 'Tiene los campos principales para una instalación básica.'));
    } catch {
      issues.push(makeIssue('warn', 'Manifest no válido', `${manifest.path} no parece JSON válido.`));
    }
  }

  async function auditReferences(files, fileSet, dirSet, issues) {
    const missing = [];
    const absoluteRoot = [];
    const sourceFiles = files.filter(file => /\.(html?|css)$/i.test(file.path) && file.size <= MAX_AUDIT_TEXT_BYTES);

    for (const item of sourceFiles) {
      const file = await getFileFromItem(item);
      if (!file) continue;
      const text = stripIgnoredReferenceZones(await file.text(), item.path);
      const refs = extractReferences(text);
      const baseDir = dirname(item.path);
      for (const rawRef of refs) {
        const cleaned = cleanReference(rawRef);
        if (!cleaned) continue;
        if (cleaned.startsWith('/')) { absoluteRoot.push(`${item.path} → ${rawRef}`); continue; }
        const normalized = normalizeReference(baseDir, cleaned);
        if (!normalized) continue;
        const existsAsFile = fileSet.has(normalized);
        const existsAsDir = dirSet.has(normalized) || fileSet.has(joinPath(normalized, 'index.html'));
        if (!existsAsFile && !existsAsDir) missing.push(`${item.path} → ${rawRef}`);
      }
    }

    if (absoluteRoot.length) {
      issues.push(makeIssue('warn', 'Rutas absolutas desde raíz', `${absoluteRoot.slice(0, 20).join('\n')}\nEn GitHub Pages de proyecto pueden romperse si el repo no está en dominio raíz.`));
    }
    if (missing.length) issues.push(makeIssue('critical', 'Referencias locales rotas', missing.slice(0, 30).join('\n')));
    else if (sourceFiles.length) issues.push(makeIssue('ok', 'Referencias locales revisadas', `Se revisaron ${sourceFiles.length} archivos HTML/CSS sin referencias rotas evidentes.`));
  }


  function stripIgnoredReferenceZones(text, filePath) {
    if (/\.css$/i.test(filePath)) return text.replace(/\/\*[\s\S]*?\*\//g, '');
    return text.replace(/<!--[\s\S]*?-->/g, '');
  }

  function extractReferences(text) {
    const refs = [];
    const attrRegex = /(?:src|href|poster|data-src)\s*=\s*["']([^"']+)["']/gi;
    const cssRegex = /url\(\s*["']?([^"')]+)["']?\s*\)/gi;
    let match;
    while ((match = attrRegex.exec(text))) refs.push(match[1]);
    while ((match = cssRegex.exec(text))) refs.push(match[1]);
    return refs;
  }

  function cleanReference(ref) {
    if (!ref) return null;
    const trimmed = ref.trim();
    if (!trimmed || trimmed.startsWith('#')) return null;
    if (/^(https?:|data:|mailto:|tel:|javascript:|blob:)/i.test(trimmed)) return null;
    return trimmed.split('#')[0].split('?')[0].trim();
  }

  function normalizeReference(baseDir, ref) {
    let value = ref.replace(/^\.\//, '');
    if (!value) return null;
    if (value.endsWith('/')) value += 'index.html';
    const combined = value.startsWith('/') ? value.slice(1) : joinPath(baseDir, value);
    const parts = [];
    for (const part of combined.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') parts.pop();
      else parts.push(part);
    }
    return normalizePath(parts.join('/'));
  }

  function makeIssue(severity, title, detail) { return { severity, title, detail }; }

  function renderAudit(report) {
    const label = report.side === 'left' ? 'izquierdo' : 'derecho';
    const nonOk = report.issues.filter(issue => issue.severity !== 'ok');
    els.issueCount.textContent = nonOk.length.toString();
    els.scoreValue.textContent = report.score.toString();
    els.reportBox.innerHTML = `
      <h3>Panel ${label} · ${report.score}/100</h3>
      <p>${report.totalFiles} archivos, ${report.totalDirectories} carpetas, ${formatBytes(report.totalBytes)}.</p>
      ${report.issues.map(issue => `<div class="issue ${issue.severity}"><strong>${severityLabel(issue.severity)} · ${escapeHtml(issue.title)}</strong><small>${escapeHtml(issue.detail).replace(/\n/g, '<br>')}</small></div>`).join('')}
    `;
  }

  // ---------------------------------------------------------------------
  // Comparación de carpetas (tamaño y, opcionalmente, hash SHA-256)
  // ---------------------------------------------------------------------

  async function sha256Hex(file) {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('');
  }

  async function comparePanels() {
    try {
      const hashToggle = document.getElementById('hashCompareToggle');
      const hashMode = !!(hashToggle && hashToggle.checked);
      const left = await collectPanel('left');
      const right = await collectPanel('right');
      const leftMap = new Map(left.map(item => [normalizePath(item.path), item]));
      const rightMap = new Map(right.map(item => [normalizePath(item.path), item]));
      const onlyLeft = [];
      const onlyRight = [];
      const different = [];
      let hashed = 0;
      let hashSkipped = 0;

      for (const [path, item] of leftMap.entries()) {
        if (!rightMap.has(path)) { onlyLeft.push(path); continue; }
        const other = rightMap.get(path);
        if (item.kind !== other.kind) { different.push(path); continue; }
        if (item.kind !== 'file') continue;
        let mismatched = item.size !== other.size;
        if (!mismatched && hashMode) {
          if (hashed >= HASH_TOTAL_CAP) { hashSkipped++; }
          else {
            const fileA = await getFileFromItem(item);
            const fileB = await getFileFromItem(other);
            if (fileA && fileB && fileA.size <= HASH_CAP_BYTES && fileB.size <= HASH_CAP_BYTES) {
              try {
                const [hashA, hashB] = await Promise.all([sha256Hex(fileA), sha256Hex(fileB)]);
                hashed++;
                if (hashA !== hashB) mismatched = true;
              } catch { hashSkipped++; }
            } else {
              hashSkipped++;
            }
          }
        }
        if (mismatched) different.push(path);
      }
      for (const path of rightMap.keys()) {
        if (!leftMap.has(path)) onlyRight.push(path);
      }

      const report = {
        type: 'compare', generatedAt: new Date().toISOString(), hashMode, hashed, hashSkipped,
        score: Math.max(0, 100 - different.length * 2 - onlyLeft.length - onlyRight.length),
        onlyLeft, onlyRight, different
      };
      app.lastReport = report;
      els.issueCount.textContent = String(onlyLeft.length + onlyRight.length + different.length);
      els.scoreValue.textContent = '—';
      els.reportBox.innerHTML = `
        <h3>Comparación de carpetas</h3>
        <p>${onlyLeft.length} solo en izquierda · ${onlyRight.length} solo en derecha · ${different.length} diferentes.</p>
        ${hashMode ? `<p>Comparación por contenido: ${hashed} archivo(s) verificados por hash${hashSkipped ? `, ${hashSkipped} omitidos por tamaño o límite (comparados solo por tamaño)` : ''}.</p>` : ''}
        ${renderListBlock('Solo izquierda', onlyLeft)}
        ${renderListBlock('Solo derecha', onlyRight)}
        ${renderListBlock('Diferentes', different)}
      `;
      notify('Comparación completada.');
    } catch (error) {
      notify(error.message);
    }
  }

  function renderListBlock(title, items) {
    if (!items.length) return `<div class="issue ok"><strong>${escapeHtml(title)}</strong><small>Sin diferencias.</small></div>`;
    return `<div class="issue"><strong>${escapeHtml(title)}</strong><small>${items.slice(0, 45).map(escapeHtml).join('<br>')}${items.length > 45 ? '<br>…' : ''}</small></div>`;
  }

  async function exportReport() {
    if (!app.lastReport) {
      await runAudit(els.auditSide.value);
      if (!app.lastReport) return;
    }
    const name = app.lastReport.type === 'compare' ? 'fileforge-404-comparacion.md' : 'fileforge-404-auditoria.md';
    downloadText(name, reportToMarkdown(app.lastReport), 'text/markdown;charset=utf-8');
    notify('Informe exportado.');
  }

  function reportToMarkdown(report) {
    if (report.type === 'compare') {
      return `# FileForge 404 — Comparación de carpetas\n\nGenerado: ${new Date(report.generatedAt).toLocaleString()}\n\n## Resumen\n\n- Solo izquierda: ${report.onlyLeft.length}\n- Solo derecha: ${report.onlyRight.length}\n- Diferentes: ${report.different.length}\n${report.hashMode ? `- Comparación por hash: ${report.hashed} archivo(s) verificados, ${report.hashSkipped} omitidos\n` : ''}\n## Solo izquierda\n\n${markdownList(report.onlyLeft)}\n\n## Solo derecha\n\n${markdownList(report.onlyRight)}\n\n## Diferentes\n\n${markdownList(report.different)}\n`;
    }
    return `# FileForge 404 — Auditoría GitHub Pages\n\nGenerado: ${new Date(report.generatedAt).toLocaleString()}\nPanel: ${report.side}\nPuntuación: ${report.score}/100\n\n## Resumen\n\n- Archivos: ${report.totalFiles}\n- Carpetas: ${report.totalDirectories}\n- Tamaño total: ${formatBytes(report.totalBytes)}\n\n## Incidencias\n\n${report.issues.map(issue => `### ${severityLabel(issue.severity)} — ${issue.title}\n\n${issue.detail}\n`).join('\n')}\n`;
  }

  function markdownList(items) { return items.length ? items.map(item => `- ${item}`).join('\n') : '- Sin diferencias.'; }

  async function exportInventoryCsv() {
    const rows = [['panel', 'path', 'kind', 'size_bytes', 'modified_iso']];
    for (const side of PANELS) {
      const state = getState(side);
      if (!state.mode) continue;
      const items = await collectPanel(side);
      for (const item of items) rows.push([side, item.path, item.kind, item.size || 0, item.lastModified ? new Date(item.lastModified).toISOString() : '']);
    }
    if (rows.length === 1) return notify('Abre al menos una carpeta para generar inventario.');
    const csv = rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadText('fileforge-404-inventario.csv', csv, 'text/csv;charset=utf-8');
    notify('Inventario CSV exportado.');
  }

  function resetApp() {
    const ok = confirm('¿Reiniciar la interfaz? No borra archivos ni favoritos: solo limpia pestañas, selección e informes abiertos en la app.');
    if (!ok) return;
    PANELS.forEach(side => {
      app.panels[side] = { tabs: [createTabState(side)], activeIndex: 0 };
      panelEls[side].search.value = '';
      panelEls[side].recursive.checked = false;
      renderTabbar(side);
      renderPanel(side);
    });
    app.lastReport = null;
    clearPreview();
    els.reportBox.innerHTML = '<p>Ejecuta una auditoría para detectar problemas críticos antes de publicar.</p>';
    els.issueCount.textContent = '0';
    els.scoreValue.textContent = '—';
    notify('Interfaz reiniciada.');
  }

  async function getFileFromItem(item) {
    if (item.file) return item.file;
    if (item.handle && item.handle.kind === 'file') return item.handle.getFile();
    return null;
  }

  // ---------------------------------------------------------------------
  // Explorador y extractor ZIP (sin librerías externas)
  // ---------------------------------------------------------------------

  function readU16(view, offset) { return view.getUint16(offset, true); }
  function readU32(view, offset) { return view.getUint32(offset, true); }

  function findEndOfCentralDirectory(view) {
    const maxCommentLen = 65535;
    const minEOCD = 22;
    const searchStart = Math.max(0, view.byteLength - minEOCD - maxCommentLen);
    for (let i = view.byteLength - minEOCD; i >= searchStart; i--) {
      if (readU32(view, i) === 0x06054b50) return i;
    }
    return -1;
  }

  async function parseZipFile(file) {
    const buffer = await file.arrayBuffer();
    const view = new DataView(buffer);
    const eocdOffset = findEndOfCentralDirectory(view);
    if (eocdOffset === -1) throw new Error('No parece un ZIP válido (no se encontró el final de directorio central).');
    const entryCount = readU16(view, eocdOffset + 10);
    const cdOffset = readU32(view, eocdOffset + 16);
    if (entryCount === 0xffff || cdOffset === 0xffffffff) {
      throw new Error('ZIP64 no soportado en esta versión (archivo muy grande o con muchos elementos).');
    }
    const entries = [];
    let offset = cdOffset;
    for (let i = 0; i < entryCount; i++) {
      if (readU32(view, offset) !== 0x02014b50) break;
      const method = readU16(view, offset + 10);
      const compressedSize = readU32(view, offset + 20);
      const size = readU32(view, offset + 24);
      const nameLen = readU16(view, offset + 28);
      const extraLen = readU16(view, offset + 30);
      const commentLen = readU16(view, offset + 32);
      const localHeaderOffset = readU32(view, offset + 42);
      const nameBytes = new Uint8Array(buffer, offset + 46, nameLen);
      const name = new TextDecoder('utf-8').decode(nameBytes);
      entries.push({ name, method, size, compressedSize, localHeaderOffset, isDir: name.endsWith('/') });
      offset += 46 + nameLen + extraLen + commentLen;
    }
    return { buffer, view, entries };
  }

  async function extractZipEntry(buffer, view, entry) {
    const localOffset = entry.localHeaderOffset;
    if (readU32(view, localOffset) !== 0x04034b50) throw new Error(`Cabecera local inválida para ${entry.name}`);
    const nameLen = readU16(view, localOffset + 26);
    const extraLen = readU16(view, localOffset + 28);
    const dataStart = localOffset + 30 + nameLen + extraLen;
    const compressedData = new Uint8Array(buffer, dataStart, entry.compressedSize);
    if (entry.method === 0) return compressedData.slice();
    if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('Este navegador no soporta DecompressionStream (deflate).');
      const stream = new Blob([compressedData]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const arrayBuffer = await new Response(stream).arrayBuffer();
      return new Uint8Array(arrayBuffer);
    }
    throw new Error(`Método de compresión no soportado (${entry.method}) para ${entry.name}`);
  }

  function sanitizeZipPath(path) {
    const normalized = normalizePath(String(path || ''));
    const parts = normalized.split('/').filter(Boolean);
    if (!parts.length) throw new Error('Entrada ZIP sin nombre válido.');
    if (parts.some(part => part === '.' || part === '..')) throw new Error(`Entrada ZIP bloqueada por ruta insegura: ${path}`);
    if (/^[a-z]:/i.test(normalized) || normalized.startsWith('/')) throw new Error(`Entrada ZIP bloqueada por ruta absoluta: ${path}`);
    parts.forEach(validateNewName);
    return parts.join('/');
  }

  async function writeBytesToDirectory(rootHandle, path, bytes) {
    const parts = sanitizeZipPath(path).split('/').filter(Boolean);
    const fileName = parts.pop();
    let dir = rootHandle;
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
    const fileHandle = await dir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(bytes);
    await writable.close();
  }

  async function openZipViewer(side) {
    const state = getState(side);
    const entry = state.selected;
    if (!entry || entry.kind !== 'file' || extensionOf(entry.name) !== 'zip') {
      return notify('Selecciona primero un archivo .zip en este panel.');
    }
    const file = await getFileFromEntry(entry);
    if (!file) return notify('No se pudo leer el archivo ZIP.');
    if (file.size > ZIP_MAX_BYTES) return notify('El ZIP supera 300 MB; ábrelo con otra herramienta para evitar bloquear el navegador.');
    notify('Leyendo ZIP…');
    let parsed;
    try { parsed = await parseZipFile(file); }
    catch (error) { return notify(error.message || 'No se pudo leer el ZIP.'); }
    zipState = { ...parsed, sourceName: entry.name };
    document.getElementById('zipDialogTitle').textContent = entry.name;
    const totalSize = parsed.entries.reduce((sum, e) => sum + (e.isDir ? 0 : e.size), 0);
    const totalCompressed = parsed.entries.reduce((sum, e) => sum + (e.isDir ? 0 : e.compressedSize), 0);
    const unsupported = parsed.entries.filter(e => !e.isDir && e.method !== 0 && e.method !== 8).length;
    document.getElementById('zipSummary').innerHTML = `<p>${parsed.entries.length} elementos · ${formatBytes(totalSize)} sin comprimir · ${formatBytes(totalCompressed)} comprimido.${unsupported ? ` ${unsupported} archivo(s) con método de compresión no soportado para extracción.` : ''}</p>`;
    document.getElementById('zipRows').innerHTML = parsed.entries.map(e => `<tr>
      <td>${escapeHtml(e.name)}</td>
      <td>${e.isDir ? 'Carpeta' : (e.method === 0 ? 'Sin comprimir' : e.method === 8 ? 'Deflate' : `Método ${e.method}`)}</td>
      <td>${e.isDir ? '—' : formatBytes(e.size)}</td>
      <td>${e.isDir ? '—' : formatBytes(e.compressedSize)}</td>
    </tr>`).join('');
    els.zipDialog.showModal();
  }

  async function extractZipToSide(side) {
    if (!zipState) return notify('Abre primero un ZIP con "Ver ZIP".');
    const state = getState(side);
    if (state.mode !== 'fs' || !state.currentHandle) return notify('La extracción requiere una carpeta abierta en modo completo en ese panel.');
    await ensureWritePermission(state);
    let ok = 0;
    let failed = 0;
    for (const entry of zipState.entries) {
      if (entry.isDir) continue;
      try {
        const bytes = await extractZipEntry(zipState.buffer, zipState.view, entry);
        await writeBytesToDirectory(state.currentHandle, entry.name, bytes);
        ok++;
      } catch (error) {
        console.error(error);
        failed++;
      }
    }
    await refreshPanel(side);
    notify(`ZIP extraído: ${ok} archivo(s) correctos${failed ? `, ${failed} con error` : ''}.`);
    els.zipDialog.close();
  }

  // ---------------------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------------------

  function currentPathPrefix(state) {
    if (!state.breadcrumb.length) return '';
    return state.breadcrumb.slice(1).map(part => part.name).join('/');
  }

  function joinPath(...parts) { return parts.filter(Boolean).join('/').replace(/\/+/g, '/'); }
  function normalizePath(path) { return path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/'); }
  function dirname(path) {
    const normalized = normalizePath(path);
    const index = normalized.lastIndexOf('/');
    return index >= 0 ? normalized.slice(0, index) : '';
  }
  function extensionOf(name) {
    const base = name.split('/').pop() || name;
    const index = base.lastIndexOf('.');
    return index >= 0 ? base.slice(index + 1).toLowerCase() : '';
  }
  function iconFor(name) {
    const ext = extensionOf(name);
    if (IMAGE_EXTENSIONS.has(ext)) return '🖼️';
    if (['html', 'htm'].includes(ext)) return '🌐';
    if (['css'].includes(ext)) return '🎨';
    if (['js'].includes(ext)) return '⚙️';
    if (['json', 'webmanifest'].includes(ext)) return '🧩';
    if (['md', 'txt'].includes(ext)) return '📄';
    if (['zip', 'rar', '7z'].includes(ext)) return '🗜️';
    return '📦';
  }
  function formatBytes(bytes) {
    if (bytes === null || bytes === undefined) return '—';
    if (bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / Math.pow(1024, exponent)).toFixed(exponent ? 1 : 0)} ${units[exponent]}`;
  }
  function formatDate(value) { return new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)); }
  function severityLabel(severity) { return ({ critical: 'Crítico', warn: 'Aviso', info: 'Info', ok: 'OK' })[severity] || severity; }
  function escapeHtml(value) { return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]); }

  function downloadText(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 800);
  }

  function notify(message) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    window.clearTimeout(notify.timer);
    notify.timer = window.setTimeout(() => els.toast.classList.remove('show'), 3600);
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./service-worker.js').catch(() => {
        // La app funciona igualmente sin service worker.
      });
    }
  }
})();
