(() => {
  'use strict';

  const query = new URLSearchParams(location.search);
  const requestedWindow = query.get('window');
  const mode = requestedWindow === 'calendar' ? 'calendar' : 'panel';
  document.body.dataset.window = mode;

  const pageContent = document.getElementById('page-content');
  const modalRoot = document.getElementById('modal-root');
  const toastRegion = document.getElementById('toast-region');
  const settingsOverlay = document.getElementById('settings-overlay');
  const bridge = window.chrome && window.chrome.webview;
  let snapshot = null;
  let settingsDraft = null;
  let currentPage = mode === 'calendar' ? 'calendar' : 'dashboard';
  let taskFilter = 'Semua';
  let searchText = '';
  let taskPageSearchText = '';
  let routinePageSearchText = '';
  let month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let selectedDay = new Date();
  let calendarFilterByDay = false;
  let calendarSearchText = '';
  let barCalendarCollapsed = false;
  let selectedRoutineId = null;
  let routineMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let routineSelectedDay = new Date();
  const routineNoteDrafts = new Map();
  let shareTheme = 'Soft Sakura';
  let shareQuote = 'Sedikit demi sedikit, setiap hari.';
  let taskReminderTimer = null;
  const sentTaskReminders = new Set();
  let searchTimer = 0;
  const panelSurfaceOpacity = value => {
    const surface = value?.PanelSurfaceOpacity;
    const legacy = value?.PanelOpacity;
    const parsed = surface != null ? Number(surface) : 1 - Number(legacy ?? 0.05);
    return Math.min(1, Math.max(0, Number.isFinite(parsed) ? parsed : 0.95));
  };
  const themePalette = {
    'Soft Sakura Pink': { accent: '#c85884', strong: '#a63e69', ink: '#ffffff', green: '#2e8767', background: '#f9edf2', card: '#fff7fa', cardHi: '#f3dfe8', line: '#e0bccb', border: '#e5a7c0', opacity: 0.96 },
    'Cyberpunk Neon': { accent: '#a87ce0', strong: '#d6bdf5', ink: '#ffffff', green: '#67c7b5', background: '#2d243b', card: '#392e4a', cardHi: '#46395c', line: '#685685', border: '#9c7cc9', opacity: 0.96 },
    'Clean Milk White': { accent: '#2e879b', strong: '#1e697a', ink: '#ffffff', green: '#2e8767', background: '#f1f5f8', card: '#ffffff', cardHi: '#e6eef2', line: '#c5d3dc', border: '#96c4d1', opacity: 0.96 },
    'Minimal Obsidian': { accent: '#7ab2c4', strong: '#b5dae6', ink: '#142026', green: '#6ec2a3', background: '#242d35', card: '#2e3943', cardHi: '#394652', line: '#526270', border: '#7b93a3', opacity: 0.96 },
    'Emerald Forest': { accent: '#5db896', strong: '#a7e2cb', ink: '#10241d', green: '#5db896', background: '#1c362e', card: '#25453b', cardHi: '#2f5448', line: '#4c7567', border: '#6aa892', opacity: 0.96 }
  };

  function mixHex(base, tint, amount) {
    const a = base.replace('#', ''); const b = tint.replace('#', '');
    const channels = [0, 2, 4].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - amount) + parseInt(b.slice(i, i + 2), 16) * amount));
    return '#' + channels.map(v => v.toString(16).padStart(2, '0')).join('');
  }

  function hexRgb(hex) {
    const value = String(hex || '').replace('#', '');
    if (!/^[0-9a-f]{6}$/i.test(value)) return [12, 17, 22];
    return [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16));
  }

  function luminance(hex) {
    const channels = hexRgb(hex).map(value => value / 255).map(value =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }

  function rgbChannels(hex) { return hexRgb(hex).join(', '); }

  function applyThemePalette(themeName, background, border, opacity) {
    const palette = themePalette[themeName] || themePalette['Soft Sakura Pink'];
    const root = document.documentElement;
    const normalize = (value, fallback) => /^#?[0-9a-f]{6}$/i.test(String(value || ''))
      ? `#${String(value).replace('#', '').toLowerCase()}` : fallback;
    const panelBackground = normalize(background, palette.background);
    const frameBorder = normalize(border, palette.border);
    const isPresetBackground = panelBackground.toLowerCase() === palette.background.toLowerCase();
    const isLight = luminance(panelBackground) > 0.56;
    const card = isPresetBackground ? palette.card : mixHex(panelBackground, isLight ? '#000000' : '#ffffff', isLight ? 0.055 : 0.16);
    const cardHi = isPresetBackground ? palette.cardHi : mixHex(panelBackground, isLight ? '#ffffff' : '#ffffff', isLight ? 0.24 : 0.29);
    const line = isPresetBackground ? palette.line : mixHex(panelBackground, frameBorder, 0.46);
    const badge = mixHex(card, palette.accent, isLight ? 0.22 : 0.34);
    const alpha = Math.min(1, Math.max(0, Number.isFinite(Number(opacity)) ? Number(opacity) : 0.95));
    root.style.setProperty('--bg', panelBackground);
    root.style.setProperty('--panel', card);
    root.style.setProperty('--card', card);
    root.style.setProperty('--card-hi', cardHi);
    root.style.setProperty('--line', line);
    root.style.setProperty('--panel-opacity', String(alpha));
    root.style.setProperty('--theme-bg-rgb', rgbChannels(panelBackground));
    root.style.setProperty('--theme-card-rgb', rgbChannels(card));
    root.style.setProperty('--theme-card-hi-rgb', rgbChannels(cardHi));
    root.style.setProperty('--theme-line-rgb', rgbChannels(line));
    root.style.setProperty('--theme-badge-rgb', rgbChannels(badge));
    root.style.setProperty('--theme-badge-text', luminance(badge) > 0.48 ? '#202b33' : '#f2f4f6');
    root.style.setProperty('--theme-border-rgb', rgbChannels(frameBorder));
    root.style.setProperty('--panel-shadow-alpha', String((alpha * 0.26).toFixed(3)));
    root.style.setProperty('--panel-line-alpha', String(Math.max(0.28, alpha).toFixed(3)));
    root.style.setProperty('--frame-border', frameBorder);
    root.style.setProperty('--accent', palette.accent);
    root.style.setProperty('--accent-strong', palette.strong);
    root.style.setProperty('--accent-ink', palette.ink);
    root.style.setProperty('--green', palette.green);
    root.style.setProperty('--text', isLight ? '#202b33' : '#f2f4f6');
    root.style.setProperty('--muted', isLight ? '#596a75' : '#a4b0b8');
    root.style.setProperty('--soft', isLight ? '#73828b' : '#71818b');
    root.style.setProperty('--yellow', isLight ? '#9a6500' : '#f3c875');
    root.style.setProperty('--red', isLight ? '#c0394b' : '#f0838e');
    root.dataset.themeTone = isLight ? 'light' : 'dark';
    root.style.setProperty('--cfg-bg', panelBackground);
    root.style.setProperty('--cfg-card', isLight ? mixHex(panelBackground, '#ffffff', 0.68) : card);
    root.style.setProperty('--cfg-recess', isLight ? mixHex(panelBackground, '#ffffff', 0.34) : mixHex(panelBackground, '#000000', 0.20));
    root.style.setProperty('--cfg-border', isLight ? mixHex(panelBackground, line, 0.72) : mixHex(panelBackground, line, 0.52));
    root.style.setProperty('--cfg-text', isLight ? '#241920' : '#f4f7fa');
    root.style.setProperty('--cfg-muted', isLight ? '#5a4a55' : '#b8c7d1');
    root.style.setProperty('--cfg-backdrop', isLight ? 'rgba(38, 28, 36, 0.32)' : 'rgba(10, 14, 18, 0.52)');
    root.style.setProperty('--cfg-sheen', isLight ? 'rgba(255, 255, 255, 0.82)' : 'rgba(255, 255, 255, 0.14)');
    root.style.setProperty('--cfg-shadow', isLight ? 'rgba(72, 42, 60, 0.12)' : 'rgba(0, 0, 0, 0.26)');
    root.style.colorScheme = isLight ? 'light' : 'dark';
  }

  function restoreSavedTheme() {
    const saved = settings();
    applyThemePalette(saved.Theme, saved.PanelBackground, saved.PanelBorder, panelSurfaceOpacity(saved));
  }

  function previewThemeFromControls() {
    const theme = document.getElementById('setting-theme')?.value || settings().Theme;
    const bg = document.getElementById('setting-background')?.value;
    const border = document.getElementById('setting-border')?.value;
    const opacity = Number(document.getElementById('setting-opacity')?.value ?? Math.round(panelSurfaceOpacity(settings()) * 100)) / 100;
    applyThemePalette(theme, bg && /^#?[0-9a-f]{6}$/i.test(bg) ? `#${bg.replace('#','')}` : undefined,
      border && /^#?[0-9a-f]{6}$/i.test(border) ? `#${border.replace('#','')}` : undefined, opacity);
  }

  function setPanelColor(id, hex) {
    if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return;
    const input = document.getElementById(id);
    const picker = document.getElementById(`${id}-picker`);
    if (input) input.value = hex.slice(1);
    if (picker) picker.value = hex;
    const mark = document.querySelector(`[data-color-mark="${id}"]`);
    if (mark) mark.style.setProperty('--mark-color', hex);
    document.querySelectorAll(`.swatch-btn[data-target="${id}"]`).forEach(button =>
      button.classList.toggle('active', button.dataset.hex.toLowerCase() === hex.toLowerCase()));
    previewThemeFromControls();
  }

  const post = (type, payload = {}) => {
    if (bridge) bridge.postMessage({ type, ...payload });
  };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  const fmtDate = value => value ? new Date(value).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Tanpa tenggat';
  const fmtTime = value => value ? new Date(value).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '';
  const isoDay = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const title = s => s?.ProjectName || 'REMM(!)E';
  const data = () => snapshot || { Tasks: [], Routines: [], Schedules: [], Settings: {}, ProjectName: 'REMM(!)E', DisplayName: '' };
  const settings = () => data().Settings || {};
  const isBarMode = () => String(settings().MascotMode || 'Image').toLowerCase() === 'bar';
  const normalizedPriority = value => ({ 'Tinggi': 'high', 'Sedang': 'medium', 'Rendah': 'low' }[value] || 'medium');
  const allTasks = () => data().Tasks || [];
  const allSchedules = () => data().Schedules || [];
  const allRoutines = () => data().Routines || [];
  const completedEntries = routine => (routine?.Entries || []).filter(entry => entry.Completed === true);
  const totalRoutineRuns = () => allRoutines().reduce((total, routine) => total + completedEntries(routine).length, 0);
  const routineRunCount = routine => completedEntries(routine).length;
  const routineEntryForDay = (routine, date) => (routine?.Entries || []).find(entry => isoDay(new Date(entry.Date)) === isoDay(date));

  function notify(message, kind = '') {
    const item = document.createElement('div');
    item.className = `toast ${kind}`;
    item.textContent = message;
    toastRegion.append(item);
    setTimeout(() => item.remove(), 3600);
  }

  function sendSearch(queryText) {
    searchText = (queryText || '').trim().toLocaleLowerCase('id-ID');
    if (mode === 'panel') {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => post('search.update', {
        query: searchText,
        priority: taskFilter
      }), 100);
    }
  }

  function tasksFiltered() {
    return data().FilteredTasks || allTasks().filter(task => {
      const matchesPriority = taskFilter === 'Semua' || task.Priority === taskFilter;
      const haystack = `${task.Title} ${task.Notes || ''}`.toLocaleLowerCase('id-ID');
      return matchesPriority && (!searchText || haystack.includes(searchText));
    });
  }

  function routinesFiltered() {
    if (Array.isArray(data().FilteredRoutines)) return data().FilteredRoutines;
    return allRoutines().filter(item => !searchText || `${item.Title} ${item.Notes || ''}`.toLocaleLowerCase('id-ID').includes(searchText));
  }

  function schedulesFiltered() {
    if (Array.isArray(data().FilteredSchedules)) return data().FilteredSchedules;
    return allSchedules().filter(item => !searchText || item.Title.toLocaleLowerCase('id-ID').includes(searchText));
  }

  function listEmpty(text) { return `<div class="empty-inline">${esc(text)}</div>`; }

  function taskRow(task, compact = false) {
    const due = task.Deadline ? `<span class="date-tag">${esc(fmtDate(task.Deadline))}</span>` : '';
    return `<article class="list-row ${task.Completed ? 'task-done' : ''}">
      <input class="task-check" type="checkbox" data-action="task.toggle" data-id="${esc(task.Id)}" ${task.Completed ? 'checked' : ''} aria-label="Tandai tugas selesai">
      <div class="row-main" data-action="task.edit" data-id="${esc(task.Id)}" role="button" tabindex="0"><div class="row-title">${esc(task.Title)}</div><div class="row-subtitle">${esc(task.Notes || (task.Completed ? 'Selesai' : 'Belum selesai'))}</div></div>
      <span class="priority-tag ${normalizedPriority(task.Priority)}">${esc(task.Priority || 'Sedang')}</span>${due}
      ${compact ? '' : `<div class="row-buttons"><button class="icon-action" data-action="task.edit" data-id="${esc(task.Id)}" aria-label="Edit tugas">✎</button><button class="icon-action delete" data-action="task.delete" data-id="${esc(task.Id)}" aria-label="Hapus tugas">×</button></div>`}
    </article>`;
  }

  function scheduleRow(item, compact = false) {
    const date = new Date(item.DateTime);
    const endTime = item.EndDateTime ? ` – ${esc(fmtTime(item.EndDateTime))}` : '';
    return `<article class="${compact ? 'list-row' : 'schedule-card'}">
      <div class="schedule-time">${esc(fmtTime(item.DateTime))}${endTime}<div class="schedule-date">${esc(fmtDate(item.DateTime))}</div></div>
      <div class="row-main"><div class="row-title">${esc(item.Title)}</div><div class="row-subtitle">${esc(item.Notes || date.toLocaleDateString('id-ID', { weekday: 'long' }))}</div></div>
      ${compact ? '' : `<div class="row-buttons"><button class="icon-action" data-action="schedule.edit" data-id="${esc(item.Id)}" aria-label="Edit jadwal">✎</button><button class="icon-action delete" data-action="schedule.delete" data-id="${esc(item.Id)}" aria-label="Hapus jadwal">×</button></div>`}
    </article>`;
  }

  function routineRow(item, compact = false) {
    const status = item.IsActive === false ? 'Jeda' : 'Aktif';
    const count = routineRunCount(item);
    if (compact) {
      return '<article class="list-row compact-routine-row">' +
        '<button class="routine-summary-main" data-action="routine.detail" data-id="' + esc(item.Id) + '">' +
        '<span class="routine-symbol" aria-hidden="true">▦</span>' +
        '<span class="row-main"><span class="row-title">' + esc(item.Title) + '</span><span class="row-subtitle">' + esc(item.Schedule || status) + ' · ' + count + ' kali dijalankan</span></span></button>' +
        '<button class="icon-action routine-open" data-action="routine.detail" data-id="' + esc(item.Id) + '" aria-label="Buka detail rutinitas" title="Buka detail rutinitas">›</button></article>';
    }
    return '<article class="list-row"><span class="routine-symbol" aria-hidden="true">↻</span><button class="routine-row-main" data-action="routine.detail" data-id="' + esc(item.Id) + '"><span class="row-title">' + esc(item.Title) + '</span><span class="row-subtitle">' + esc(item.Schedule || 'Jadwal belum diatur') + ' · ' + count + ' kali dijalankan</span></button><span class="routine-status ' + (item.IsActive === false ? 'paused' : '') + '">' + status + '</span><div class="row-buttons"><button class="icon-action" data-action="routine.edit" data-id="' + esc(item.Id) + '" aria-label="Edit rutinitas">✎</button><button class="icon-action delete" data-action="routine.delete" data-id="' + esc(item.Id) + '" aria-label="Hapus rutinitas">×</button></div></article>';
  }
  function pageHeader(kicker, heading, subtitle, action = '') {
    const closeButton = '<button class="window-button page-close-button" data-page="dashboard" aria-label="Tutup halaman" title="Tutup">×</button>';
    const actions = `<div class="page-heading-actions">${action}${closeButton}</div>`;
    return `<div class="page-heading"><div><div class="eyebrow">${esc(kicker)}</div><h1>${esc(heading)}</h1><p>${esc(subtitle)}</p></div>${actions}</div>`;
  }

  function renderDashboard() {
    const upcoming = schedulesFiltered()
      .filter(item => searchText || new Date(item.DateTime) >= new Date())
      .sort((a, b) => new Date(a.DateTime) - new Date(b.DateTime))
      .slice(0, 2);
    const dashboardYear = month.getFullYear();
    const dashboardMonthIndex = month.getMonth();
    const dashboardFirstDay = new Date(dashboardYear, dashboardMonthIndex, 1).getDay();
    const dashboardDaysInMonth = new Date(dashboardYear, dashboardMonthIndex + 1, 0).getDate();
    const dashboardCellCount = Math.ceil((dashboardFirstDay + dashboardDaysInMonth) / 7) * 7;
    const dashboardMonthDays = Array.from({ length: dashboardCellCount }, (_, index) =>
      new Date(dashboardYear, dashboardMonthIndex, index - dashboardFirstDay + 1));
    const dashboardEventMap = new Map();
    for (const item of allSchedules()) {
      const key = isoDay(new Date(item.DateTime));
      dashboardEventMap.set(key, [...(dashboardEventMap.get(key) || []), item]);
    }
    const dashboardWeekdays = ['Mg', 'Sn', 'Sl', 'Rb', 'Km', 'Jm', 'Sb'];
    const dashboardMonthGrid = `<section class="dashboard-mini-calendar" aria-label="Kalender acara bulanan">
      <div class="dashboard-mini-month"><button class="dashboard-month-nav" data-action="calendar.prev" aria-label="Bulan sebelumnya">‹</button><strong>${esc(month.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }))}</strong><button class="dashboard-month-nav" data-action="calendar.next" aria-label="Bulan berikutnya">›</button></div>
      <div class="dashboard-mini-grid">${dashboardWeekdays.map((day, index) => `<span class="dashboard-mini-weekday ${index === 0 ? 'sunday' : ''}">${day}</span>`).join('')}${dashboardMonthDays.map(date => {
        const key = isoDay(date);
        const dayEvents = dashboardEventMap.get(key) || [];
        const isToday = key === isoDay(new Date());
        const classes = [date.getMonth() !== dashboardMonthIndex ? 'muted' : '', isToday ? 'today' : '', key === isoDay(selectedDay) ? 'selected' : '', dayEvents.length ? 'has-event' : ''].filter(Boolean).join(' ');
        const eventDescription = dayEvents.length ? `, ${dayEvents.length} acara: ${dayEvents.map(item => item.Title).join(', ')}` : '';
        return `<button class="dashboard-calendar-day ${classes}" data-action="dashboard.calendar.select" data-date="${key}" aria-label="${esc(date.toLocaleDateString('id-ID'))}${esc(eventDescription)}" title="${esc(dayEvents.map(item => item.Title).join(', '))}" ${isToday ? 'aria-current="date"' : ''}><span>${date.getDate()}</span>${dayEvents.length ? '<i aria-hidden="true"></i>' : ''}</button>`;
      }).join('')}</div>
    </section>`;
    const routines = routinesFiltered();
    const tasks = tasksFiltered();
    const filters = ['Semua', 'Tinggi', 'Sedang', 'Rendah'];

    const filterDots = { 'Tinggi': 'tinggi', 'Sedang': 'sedang', 'Rendah': 'rendah' };
    const filterButtons = filters.map(value => {
      const dot = filterDots[value] ? `<span class="filter-dot filter-dot-${filterDots[value].toLowerCase()}" aria-hidden="true"></span>` : '';
      return '<button class="filter-button ' + (taskFilter === value ? 'active' : '') + '" data-action="task.filter" data-value="' + value + '">' + dot + value + '</button>';
    }).join('');

    return '<div class="dashboard-stack">' +
      '<section class="dashboard-card">' +
        '<div class="compact-section-heading">' +
          '<button class="section-title" data-page="calendar"><span class="section-icon">📅</span>Kalender</button>' +
          '<div class="section-actions"><button class="section-link" data-page="calendar">Detail <span aria-hidden="true">›</span></button>' +
          '<button class="add-button" data-action="schedule.new" aria-label="Tambah acara">＋</button></div>' +
        '</div>' +
        dashboardMonthGrid +
        '<div class="list-stack summary-list">' + (upcoming.length ? upcoming.map(item => scheduleRow(item, true)).join('') : listEmpty(searchText ? 'Tidak ada acara yang cocok.' : 'Belum ada acara. Tambahkan jadwal untuk memulai.')) + '</div>' +
      '</section>' +
      '<section class="dashboard-card">' +
        '<div class="compact-section-heading">' +
          '<button class="section-title" data-page="routines"><span class="section-icon">🔄</span>Rutinitas <span class="section-count">' + totalRoutineRuns() + '</span></button>' +
          '<div class="section-actions"><button class="section-link" data-page="routines">Semua <span aria-hidden="true">›</span></button>' +
          '<button class="add-button" data-action="routine.new" aria-label="Tambah rutinitas">＋</button></div>' +
        '</div>' +
        '<div class="list-stack summary-list routine-dashboard-list" aria-label="Daftar rutinitas panel utama">' + (routines.length ? routines.map(item => routineRow(item, true)).join('') : listEmpty(searchText ? 'Tidak ada rutinitas yang cocok.' : 'Belum ada rutinitas tersimpan.')) + '</div>' +
      '</section>' +
      '<section class="dashboard-card task-dashboard-card">' +
        '<div class="compact-section-heading">' +
          '<button class="section-title" data-page="tasks"><span class="section-icon">✅</span>Tugas <span class="section-count">' + allTasks().filter(item => !item.Completed).length + '</span></button>' +
          '<button class="add-button" data-action="task.new" aria-label="Tambah tugas">＋</button>' +
        '</div>' +
        '<div class="toolbar dashboard-filters">' + filterButtons + '</div>' +
        '<div class="list-stack summary-list task-dashboard-list" aria-label="Daftar tugas panel utama">' + (tasks.length ? tasks.map(item => taskRow(item, true)).join('') : listEmpty(searchText ? 'Tidak ada tugas yang cocok.' : 'Tidak ada tugas terdaftar.')) + '</div>' +
      '</section>' +
    '</div>';
  }
  function renderTasks() {
    const filters = ['Semua', 'Tinggi', 'Sedang', 'Rendah'];
    const queryText = taskPageSearchText.toLocaleLowerCase('id-ID').trim();
    const rows = allTasks().filter(task => {
      const matchesPriority = taskFilter === 'Semua' || task.Priority === taskFilter;
      const haystack = `${task.Title} ${task.Notes || ''}`.toLocaleLowerCase('id-ID');
      return matchesPriority && (!queryText || haystack.includes(queryText));
    });
    return `<div class="task-index-shell">
      <div class="panel-drag-handle task-index-drag-handle" data-drag-handle aria-label="Pindah panel"><span class="drag-dots" aria-hidden="true">⠿</span><span class="drag-label">Pindah Panel</span></div>
      <header class="task-index-header"><span class="task-index-logo" aria-hidden="true">✓</span><div class="task-index-heading"><span>DAFTAR KERJA</span><h1>Tugas</h1></div><button class="primary-button task-index-add" data-action="task.new">＋ Tugas baru</button><button class="window-button task-index-close" data-page="dashboard" aria-label="Kembali ke panel utama" title="Kembali ke panel utama">×</button></header>
      <label class="task-index-search"><span aria-hidden="true">⌕</span><input id="task-index-search" type="search" value="${esc(taskPageSearchText)}" placeholder="Cari tugas..." autocomplete="off" aria-label="Cari tugas"></label>
      <div class="task-index-toolbar"><div class="task-index-filters">${filters.map(value => `<button class="filter-button ${taskFilter === value ? 'active' : ''}" data-action="task.filter" data-value="${value}">${value}</button>`).join('')}</div><span>${rows.length} tugas</span></div>
      <section class="task-index-list" aria-label="Semua tugas">${rows.length ? rows.map(item => taskRow(item)).join('') : listEmpty(queryText ? 'Tugas tidak ditemukan.' : 'Belum ada tugas. Tambahkan tugas pertama.')}</section>
    </div>`;
  }

  function renderRoutines() {
    const queryText = routinePageSearchText.toLocaleLowerCase('id-ID').trim();
    const rows = allRoutines().filter(item => !queryText || `${item.Title} ${item.Schedule || ''} ${item.Notes || ''}`.toLocaleLowerCase('id-ID').includes(queryText));
    return `<div class="routine-index-shell">
      <div class="panel-drag-handle routine-index-drag-handle" data-drag-handle aria-label="Pindah panel"><span class="drag-dots" aria-hidden="true">⠿</span><span class="drag-label">Pindah Panel</span></div>
      <header class="routine-index-header"><span class="routine-index-logo" aria-hidden="true">↻</span><div class="routine-index-heading"><span>KEBIASAAN</span><h1>Rutinitas</h1></div><button class="primary-button routine-index-add" data-action="routine.new">＋ Rutinitas baru</button><button class="window-button routine-index-close" data-page="dashboard" aria-label="Keluar dari halaman rutinitas" title="Kembali ke panel utama">×</button></header>
      <label class="routine-index-search"><span aria-hidden="true">⌕</span><input id="routine-index-search" type="search" value="${esc(routinePageSearchText)}" placeholder="Cari rutinitas..." autocomplete="off" aria-label="Cari rutinitas"></label>
      <div class="routine-index-list-heading"><strong>Rutinitas yang dibuat</strong><span>${rows.length} rutinitas</span></div>
      <section class="routine-index-list" aria-label="Semua rutinitas">${rows.length ? rows.map(item => routineRow(item)).join('') : listEmpty(queryText ? 'Rutinitas tidak ditemukan.' : 'Belum ada rutinitas. Tambahkan rutinitas pertama.')}</section>
    </div>`;
  }

  function renderRoutineDetail() {
    const routine = allRoutines().find(item => item.Id === selectedRoutineId);
    if (!routine) {
      currentPage = 'routines';
      return renderRoutines();
    }
    const entries = routine.Entries || [];
    const entry = routineEntryForDay(routine, routineSelectedDay);
    const key = isoDay(routineSelectedDay);
    const draftKey = `${routine.Id}:${key}`;
    const draft = routineNoteDrafts.has(draftKey) ? routineNoteDrafts.get(draftKey) : (entry?.Notes || '');
    const completed = entry?.Completed === true;
    const year = routineMonth.getFullYear();
    const monthIndex = routineMonth.getMonth();
    const first = new Date(year, monthIndex, 1);
    // Rutinitas mengikuti kalender referensi: pekan dimulai hari Minggu.
    const offset = first.getDay();
    const monthName = routineMonth.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const cellCount = Math.ceil((offset + daysInMonth) / 7) * 7;
    const monthDays = Array.from({ length: cellCount }, (_, index) => new Date(year, monthIndex, index - offset + 1));
    const weekdays = ['Mg', 'Sn', 'Sl', 'Rb', 'Km', 'Jm', 'Sb'];
    const dayButtons = monthDays.map(date => {
      const dayEntry = routineEntryForDay(routine, date);
      const isToday = isoDay(date) === isoDay(new Date());
      const classes = [date.getMonth() !== monthIndex ? 'muted' : '', isToday ? 'today' : '', isoDay(date) === key ? 'selected' : '', dayEntry?.Completed ? 'completed' : '', dayEntry?.Notes ? 'has-note' : ''].filter(Boolean).join(' ');
      return `<button class="routine-day ${classes}" data-action="routine.day.select" data-date="${isoDay(date)}" aria-label="${esc(date.toLocaleDateString('id-ID'))}${dayEntry?.Notes ? ', ada catatan' : ''}${dayEntry?.Completed ? ', rutinitas dijalankan' : ''}" ${isToday ? 'aria-current="date"' : ''}><span>${date.getDate()}</span></button>`;
    }).join('');
    const completedCount = entries.filter(item => item.Completed && new Date(item.Date).getFullYear() === year && new Date(item.Date).getMonth() === monthIndex).length;
    const selectedLabel = isoDay(routineSelectedDay);
    return `<div class="routine-detail-shell">
      <header class="routine-detail-top"><button class="routine-detail-back" data-page="routines" aria-label="Kembali ke halaman rutinitas" title="Kembali ke rutinitas">‹</button><span class="routine-detail-indicator" aria-hidden="true"></span><span class="routine-detail-kicker">DETAIL RUTINITAS</span><button class="window-button routine-detail-close" data-page="dashboard" aria-label="Kembali ke panel utama" title="Kembali ke panel utama">×</button></header>
      <section class="content-card routine-name-card"><span>NAMA RUTINITAS</span><h1>${esc(routine.Title)}</h1>${routine.Schedule ? `<small>${esc(routine.Schedule)}</small>` : ''}</section>
      <button class="routine-export-button" data-action="routine.share" data-id="${esc(routine.Id)}"><span aria-hidden="true">✨</span> Ekspor Kartu Pencapaian (Medsos) <span class="routine-export-trophy" aria-hidden="true">🏆</span></button>
      <section class="content-card routine-calendar-card"><div class="card-heading"><div class="month-toolbar"><button class="icon-action" data-action="routine.month.prev" aria-label="Bulan sebelumnya">‹</button><strong>${esc(monthName)}</strong><button class="icon-action" data-action="routine.month.next" aria-label="Bulan berikutnya">›</button></div></div>
      <div class="routine-calendar-grid">${weekdays.map(day => `<div class="weekday">${day}</div>`).join('')}${dayButtons}</div>
      <div class="routine-legend"><span><i class="note-dot"></i>Titik Merah (Ada Catatan)</span><span><i class="today-dot"></i>Hari Ini</span><span class="routine-month-count">${completedCount} selesai bulan ini</span></div></section>
      <section class="content-card routine-day-card"><div class="routine-day-heading"><label for="routine-day-note">CATATAN TANGGAL:</label><time datetime="${selectedLabel}">${selectedLabel}</time></div>
        <textarea id="routine-day-note" class="routine-day-note" maxlength="1000" placeholder="Tulis keterangan atau progres rutinitas pada tanggal ${selectedLabel}...">${esc(draft)}</textarea>
        <div class="routine-day-actions"><button class="routine-run-toggle ${completed ? 'is-complete' : ''}" data-action="routine.day.toggle" data-id="${esc(routine.Id)}" data-completed="${completed ? 'false' : 'true'}">${completed ? '✓ Rutinitas Selesai' : 'Tandai Selesai'}</button><button class="primary-button" data-action="routine.day.save" data-id="${esc(routine.Id)}">💾 Simpan Catatan Tanggal</button></div>
      </section>
      <button class="danger-button routine-delete-button" data-action="routine.delete" data-id="${esc(routine.Id)}">🗑 Hapus Rutinitas Ini</button>
    </div>`;
  }

  const achievementPalettes = {
    'Soft Sakura': { bg: '#241820', panel: '#38222d', accent: '#ff9fc2', second: '#ffd4e2', text: '#fff3f7', muted: '#d5afbd' },
    'Cyberpunk Neon': { bg: '#101126', panel: '#1b1b3d', accent: '#e879f9', second: '#54e7f3', text: '#f5f3ff', muted: '#aaaacb' },
    'Emerald Gold': { bg: '#10231e', panel: '#18382d', accent: '#7ce0b5', second: '#f2d27a', text: '#f3fff9', muted: '#aac9bb' },
    'Sunset Glow': { bg: '#2c1720', panel: '#49242a', accent: '#ff9a72', second: '#ffd279', text: '#fff4ed', muted: '#d8b4a7' },
    'Minimal Dark': { bg: '#14191e', panel: '#222a31', accent: '#d3e0e7', second: '#84d9df', text: '#f4f7f8', muted: '#a7b3ba' }
  };

  function routineStreak(routine) {
    const dates = new Set(completedEntries(routine).map(entry => isoDay(new Date(entry.Date))));
    let cursor = new Date();
    if (!dates.has(isoDay(cursor))) cursor.setDate(cursor.getDate() - 1);
    let streak = 0;
    while (dates.has(isoDay(cursor))) { streak += 1; cursor.setDate(cursor.getDate() - 1); }
    return streak;
  }

  function drawAchievementCard(routine) {
    const canvas = document.getElementById('share-preview');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const width = canvas.width = 1080;
    const height = canvas.height = 1350;
    const palette = achievementPalettes[shareTheme] || achievementPalettes['Soft Sakura'];
    const year = routineMonth.getFullYear();
    const monthIndex = routineMonth.getMonth();
    const monthTitle = routineMonth.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    const entries = completedEntries(routine);
    const dates = new Set(entries.map(entry => isoDay(new Date(entry.Date))));
    const monthRuns = entries.filter(entry => new Date(entry.Date).getFullYear() === year && new Date(entry.Date).getMonth() === monthIndex).length;
    const monthDays = new Date(year, monthIndex + 1, 0).getDate();
    const firstOffset = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, palette.bg); gradient.addColorStop(1, '#101216');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = palette.panel; ctx.beginPath(); ctx.roundRect(36, 36, width - 72, height - 72, 38); ctx.fill();
    ctx.strokeStyle = palette.accent + '88'; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(36, 36, width - 72, height - 72, 38); ctx.stroke();
    ctx.fillStyle = palette.accent; ctx.font = '700 25px Segoe UI, sans-serif'; ctx.fillText('REMM(!)E  •  ROUTINE REWARD', 82, 112);
    ctx.fillStyle = palette.text; ctx.font = '700 60px Segoe UI, sans-serif';
    const titleText = routine.Title.length > 25 ? routine.Title.slice(0, 23) + '…' : routine.Title;
    ctx.fillText(titleText, 82, 220);
    ctx.fillStyle = palette.muted; ctx.font = '30px Segoe UI, sans-serif'; ctx.fillText(monthTitle, 82, 275);
    const statBoxes = [
      { label: 'TOTAL DIJALANKAN', value: String(entries.length), color: palette.accent },
      { label: 'BULAN TERPILIH', value: String(monthRuns), color: palette.second },
      { label: 'STREAK SAAT INI', value: `${routineStreak(routine)} hari`, color: palette.accent }
    ];
    statBoxes.forEach((stat, index) => {
      const x = 82 + index * 306;
      ctx.fillStyle = '#ffffff0c'; ctx.beginPath(); ctx.roundRect(x, 325, 278, 160, 22); ctx.fill();
      ctx.fillStyle = palette.muted; ctx.font = '700 19px Segoe UI, sans-serif'; ctx.fillText(stat.label, x + 20, 368);
      ctx.fillStyle = stat.color; ctx.font = '700 48px Segoe UI, sans-serif'; ctx.fillText(stat.value, x + 20, 435);
    });
    ctx.fillStyle = palette.text; ctx.font = '700 27px Segoe UI, sans-serif'; ctx.fillText('KALENDER PROGRES', 82, 560);
    const gridX = 82, gridY = 600, cellW = 132, cellH = 88;
    ['S', 'S', 'R', 'K', 'J', 'S', 'M'].forEach((day, index) => {
      ctx.fillStyle = palette.muted; ctx.font = '700 20px Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(day, gridX + index * cellW + cellW / 2, gridY + 24);
    });
    for (let day = 1; day <= monthDays; day += 1) {
      const cell = firstOffset + day - 1, row = Math.floor(cell / 7), col = cell % 7;
      const x = gridX + col * cellW, y = gridY + 42 + row * cellH;
      const done = dates.has(`${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
      ctx.fillStyle = done ? palette.accent : '#ffffff0c'; ctx.beginPath(); ctx.roundRect(x + 7, y + 6, cellW - 14, cellH - 12, 15); ctx.fill();
      ctx.fillStyle = done ? palette.bg : palette.text; ctx.font = '700 24px Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(String(day), x + cellW / 2, y + 43);
      if (done) { ctx.font = '700 16px Segoe UI, sans-serif'; ctx.fillText('✓', x + cellW / 2, y + 66); }
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.second; ctx.font = 'italic 27px Segoe UI, sans-serif';
    const quote = (shareQuote || 'Aku terus melangkah.').trim();
    const words = quote.split(/\s+/); let line = '', lineY = 1190;
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > 900 && line) { ctx.fillText(line, 82, lineY); line = word; lineY += 38; }
      else line = next;
    }
    if (lineY < 1270) ctx.fillText(line, 82, lineY);
    ctx.fillStyle = palette.muted; ctx.font = '19px Segoe UI, sans-serif'; ctx.fillText('Langkah kecil yang kamu jaga, layak dirayakan.', 82, 1297);
  }

  function showRoutineShare(routine) {
    shareTheme = 'Soft Sakura';
    shareQuote = 'Sedikit demi sedikit, setiap hari.';
    openModal(`<div class="modal-heading"><div><h2>Bagikan pencapaian</h2><p>Kartu progres rutinitas yang bisa diunduh atau dibagikan.</p></div><button class="window-button" data-action="modal.close" aria-label="Tutup">×</button></div>
      <div class="share-controls"><label class="field"><span>Tema kartu</span><select id="share-theme">${Object.keys(achievementPalettes).map(theme => `<option>${theme}</option>`).join('')}</select></label><label class="field"><span>Kutipan penyemangat</span><input id="share-quote" maxlength="100" value="${esc(shareQuote)}"></label></div>
      <canvas id="share-preview" class="share-preview" width="1080" height="1350" aria-label="Pratinjau kartu pencapaian"></canvas>
      <div class="share-actions"><button class="primary-button" data-action="routine.share.download">⇩ Unduh PNG</button><button class="secondary-button" data-action="routine.share.send">↗ Bagikan gambar</button><button class="secondary-button" data-action="routine.share.caption">Salin caption</button></div>`);
    drawAchievementCard(routine);
  }

  function routineCaption(routine) {
    const monthTitle = routineMonth.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    return `✨ Pencapaian rutinitasku: ${routine.Title}\nSudah dijalankan ${routineRunCount(routine)} kali, termasuk ${completedEntries(routine).filter(entry => new Date(entry.Date).getFullYear() === routineMonth.getFullYear() && new Date(entry.Date).getMonth() === routineMonth.getMonth()).length} kali pada ${monthTitle}.\n${shareQuote}\n#REMMiE #Rutinitas`;
  }

  function downloadAchievement(announce = true) {
    const canvas = document.getElementById('share-preview');
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = 'remmie-pencapaian-rutinitas.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    if (announce) notify('Kartu pencapaian PNG diunduh.', 'success');
  }

  async function copyCaption(routine, announce = true) {
    const caption = routineCaption(routine);
    let copied = false;
    try {
      await navigator.clipboard.writeText(caption);
      copied = true;
    } catch {
      const helper = document.createElement('textarea'); helper.value = caption; helper.className = 'clipboard-helper'; document.body.append(helper); helper.select();
      copied = document.execCommand('copy'); helper.remove();
    }
    if (announce) notify(copied ? 'Caption pencapaian disalin.' : 'Izin clipboard tidak tersedia.', copied ? 'success' : 'error');
    return copied;
  }

  async function shareAchievement(routine) {
    const canvas = document.getElementById('share-preview');
    if (!canvas) return;
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) { notify('Kartu PNG gagal dibuat.', 'error'); return; }
    const file = new File([blob], 'remmie-pencapaian-rutinitas.png', { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] }) && navigator.share) {
        await navigator.share({ files: [file], title: `Pencapaian ${routine.Title}`, text: routineCaption(routine) });
        return;
      }
    } catch (error) {
      if (error?.name === 'AbortError') return;
    }
    downloadAchievement(false);
    const captionCopied = await copyCaption(routine, false);
    notify(captionCopied ? 'PNG diunduh dan caption disalin. Lampirkan PNG saat membagikan.' : 'PNG diunduh; izin clipboard tidak tersedia untuk caption.', captionCopied ? 'success' : 'error');
  }

  function renderSchedules() {
    const rows = schedulesFiltered().sort((a, b) => new Date(a.DateTime) - new Date(b.DateTime));
    return `${pageHeader('AGENDA', 'Jadwal', 'Lihat acara yang sudah kamu catat dan tambahkan agenda baru.', '<button class="primary-button" data-action="schedule.new">＋ Jadwal baru</button>')}
      <section class="content-card"><div class="list-stack">${rows.length ? rows.map(item => scheduleRow(item)).join('') : listEmpty(searchText ? 'Tidak ada jadwal yang cocok.' : 'Belum ada jadwal.')}</div></section>`;
  }

  function renderCalendar() {
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const firstDay = new Date(year, monthIndex, 1).getDay();
    const count = new Date(year, monthIndex + 1, 0).getDate();
    const dayCount = Math.ceil((firstDay + count) / 7) * 7;
    const days = Array.from({ length: dayCount }, (_, i) => new Date(year, monthIndex, i - firstDay + 1));
    const currentKey = isoDay(selectedDay);
    const monthName = month.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    const weekdays = ['Mg', 'Sn', 'Sl', 'Rb', 'Km', 'Jm', 'Sb'];
    const events = [...allSchedules()].sort((a, b) => new Date(a.DateTime) - new Date(b.DateTime));
    const calendarQuery = calendarSearchText.toLocaleLowerCase('id-ID').trim();
    const filteredEvents = events.filter(item => {
      const matchesQuery = !calendarQuery || `${item.Title} ${item.Notes || ''}`.toLocaleLowerCase('id-ID').includes(calendarQuery);
      const matchesDay = !calendarFilterByDay || isoDay(new Date(item.DateTime)) === currentKey;
      return matchesQuery && matchesDay;
    });
    const selectedDayLabel = selectedDay.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    const toolbarFilterChip = calendarFilterByDay
      ? `<button type="button" class="calendar-filter-chip" data-action="calendar.filter.all" title="Tampilkan semua acara">${esc(selectedDayLabel)} ×</button>`
      : '';
    const emptyCalendarText = calendarSearchText
      ? 'Tidak ada acara yang cocok dengan pencarian.'
      : calendarFilterByDay
        ? `Tidak ada acara pada ${selectedDayLabel}.`
        : 'Belum ada acara.';
    const eventDates = new Set(events.map(item => isoDay(new Date(item.DateTime))));
    const agendaRows = filteredEvents.map(item => {
      const date = new Date(item.DateTime);
      const dateLabel = date.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
      const timeLabel = fmtTime(item.DateTime);
      return `<article class="calendar-agenda-row ${item.Completed ? 'is-complete' : ''}">
        <input class="calendar-event-check" type="checkbox" data-action="schedule.toggle" data-id="${esc(item.Id)}" ${item.Completed ? 'checked' : ''} aria-label="Tandai ${esc(item.Title)} selesai">
        <span class="calendar-agenda-icon" aria-hidden="true">🗓</span>
        <div class="calendar-agenda-copy" data-action="schedule.edit" data-id="${esc(item.Id)}" role="button" tabindex="0"><strong>${esc(item.Title)}</strong><span title="${esc(item.Notes || '')}">${esc(dateLabel)} <i>·</i> ${esc(timeLabel)}</span></div>
        <div class="calendar-agenda-actions">
          <button class="icon-action" data-action="schedule.edit" data-id="${esc(item.Id)}" aria-label="Edit acara ${esc(item.Title)}" title="Edit acara">✎</button>
          <button class="icon-action delete" data-action="schedule.delete" data-id="${esc(item.Id)}" aria-label="Hapus acara ${esc(item.Title)}" title="Hapus acara">🗑</button>
        </div>
      </article>`;
    }).join('');
    return `<div class="calendar-page-shell">
      <header class="calendar-page-header"><span class="calendar-title-dot"></span><h1>KALENDER - ACARA &amp; TANGGAL</h1><button class="window-button" data-page="dashboard" aria-label="Tutup halaman kalender" title="Kembali ke panel">×</button></header>
      <div class="calendar-page-toolbar"><div class="calendar-toolbar-title"><strong>Tabel Acara (${filteredEvents.length}/${events.length})</strong>${toolbarFilterChip}</div><button class="primary-button" data-action="schedule.new">＋ Tambah Acara</button></div>
      <section class="content-card calendar-month-card"><div class="card-heading"><div class="month-toolbar"><button class="icon-action" data-action="calendar.prev" aria-label="Bulan sebelumnya">‹</button><strong><span aria-hidden="true">▢</span> ${esc(monthName)}</strong><button class="icon-action" data-action="calendar.next" aria-label="Bulan berikutnya">›</button></div></div>
        <div class="calendar-grid">${weekdays.map(day => `<div class="weekday">${day}</div>`).join('')}${days.map(date => {
          const key = isoDay(date);
          const hasEvent = eventDates.has(key);
          const isToday = key === isoDay(new Date());
          const className = [date.getMonth() !== monthIndex ? 'muted' : '', isToday ? 'today' : '', key === currentKey ? 'selected' : ''].filter(Boolean).join(' ');
          return `<button class="calendar-day ${className}" data-action="calendar.select" data-date="${key}" aria-label="${esc(date.toLocaleDateString('id-ID'))}${hasEvent ? ', ada acara' : ''}" ${isToday ? 'aria-current="date"' : ''}><span>${date.getDate()}</span>${hasEvent ? '<span class="event-markers"><i></i></span>' : ''}</button>`;
        }).join('')}</div>
        <div class="calendar-legend"><span><i class="event-dot"></i>Ada Acara</span><span><i class="today-ring"></i>Hari Ini</span></div>
      </section>
      <label class="calendar-search"><span aria-hidden="true">⌕</span><input id="calendar-search-input" type="search" value="${esc(calendarSearchText)}" placeholder="Cari kata kunci acara..." autocomplete="off" aria-label="Cari acara"></label>
      <section class="calendar-agenda-list" aria-label="Daftar acara">${filteredEvents.length ? agendaRows : listEmpty(emptyCalendarText)}</section>
    </div>`;
  }

  let settingsTab = 'appearance';
  let settingsSubTab = 'theme';

  function createSettingsDraft() {
    const saved = settings();
    return {
      ...saved,
      ProjectName: data().ProjectName || 'REMM(!)E',
      DisplayName: data().DisplayName || 'Maskot Denia',
      WidgetMode: String(saved.MascotMode || 'Image').toLowerCase() === 'image' ? 'mascot' : 'bar',
      PanelSurfaceOpacity: panelSurfaceOpacity(saved)
    };
  }

  function captureVisibleSettingsIntoDraft() {
    if (!settingsDraft) return;
    const projectEl = document.getElementById('setting-project');
    const displayEl = document.getElementById('setting-display');
    const themeEl = document.getElementById('setting-theme');
    const bgEl = document.getElementById('setting-background');
    const brdEl = document.getElementById('setting-border');
    const opacityEl = document.getElementById('setting-opacity');
    const widgetModeEl = document.querySelector('[name="widget-mode"]:checked');
    const dragEl = document.getElementById('setting-drag');
    const snapEl = document.getElementById('setting-snap');
    const topmostEl = document.getElementById('setting-topmost');
    const rememberPanelEl = document.getElementById('setting-remember-panel');
    const rememberMascotEl = document.getElementById('setting-remember-mascot');
    const peekEl = document.getElementById('setting-peek-delay');
    const bubbleEl = document.getElementById('setting-bubble');
    const popSoundEl = document.getElementById('setting-pop-sound');
    const notifEl = document.getElementById('setting-notifications');
    const leadHoursEl = document.getElementById('setting-lead-hours');
    const leadEl = document.getElementById('setting-lead');
    const hoverOpenEl = document.getElementById('setting-hover-open');
    const closeTransEl = document.getElementById('setting-close-transition');
    const muteEl = document.getElementById('setting-mute');
    const volumeEl = document.getElementById('setting-volume');
    const audioTypeEl = document.querySelector('[name="setting-audio-type"]:checked');
    const intEnabledEl = document.getElementById('integration-enabled');
    const edlinkUrlEl = document.getElementById('edlink-url');
    const edlinkTokenEl = document.getElementById('edlink-token');
    const gcalEnabledEl = document.getElementById('gcal-enabled');
    const gcalKeyEl = document.getElementById('gcal-key');
    const gcalIdEl = document.getElementById('gcal-id');

    if (projectEl) settingsDraft.ProjectName = projectEl.value;
    if (displayEl) settingsDraft.DisplayName = displayEl.value;
    if (themeEl) settingsDraft.Theme = themeEl.value;
    if (widgetModeEl) {
      settingsDraft.WidgetMode = widgetModeEl.value;
      settingsDraft.MascotMode = widgetModeEl.value === 'mascot' ? 'Image' : 'Bar';
    }
    if (bgEl) {
      const rawBg = bgEl.value.replace('#', '');
      if (/^[0-9a-f]{6}$/i.test(rawBg)) settingsDraft.PanelBackground = '#' + rawBg;
    }
    if (brdEl) {
      const rawBrd = brdEl.value.replace('#', '');
      if (/^[0-9a-f]{6}$/i.test(rawBrd)) settingsDraft.PanelBorder = '#' + rawBrd;
    }
    if (opacityEl) {
      const surface = Math.min(1, Math.max(0, Number(opacityEl.value) / 100));
      settingsDraft.PanelSurfaceOpacity = surface;
      settingsDraft.PanelOpacity = 1 - surface;
    }
    if (dragEl) settingsDraft.DragEnabled = dragEl.checked;
    if (snapEl) settingsDraft.AutoSnap = snapEl.checked;
    if (topmostEl) settingsDraft.AlwaysOnTop = topmostEl.checked;
    if (rememberPanelEl) settingsDraft.RememberPanelPosition = rememberPanelEl.checked;
    if (rememberMascotEl) settingsDraft.RememberMascotPosition = rememberMascotEl.checked;
    if (peekEl) settingsDraft.AutoPeekDelaySeconds = Number(peekEl.value);
    if (bubbleEl) settingsDraft.InteractionBubbleEnabled = bubbleEl.checked;
    if (popSoundEl) settingsDraft.InteractionSoundEnabled = popSoundEl.checked;
    if (notifEl) settingsDraft.NotificationsEnabled = notifEl.checked;
    if (leadHoursEl) settingsDraft.NotificationLeadMinutes = Math.min(72, Math.max(0, Number(leadHoursEl.value) || 0)) * 60;
    else if (leadEl) settingsDraft.NotificationLeadMinutes = Math.min(72, Math.max(0, Number(leadEl.value) || 0)) * 60;
    if (hoverOpenEl) settingsDraft.HoverOpenDelayMs = Math.min(2000, Math.max(0, Number(hoverOpenEl.value) || 0));
    if (closeTransEl) settingsDraft.CloseTransitionMs = Math.min(2000, Math.max(0, Number(closeTransEl.value) || 0));
    if (muteEl) {
      settingsDraft.NotificationMuted = muteEl.checked;
      settingsDraft.NotificationSoundEnabled = !muteEl.checked;
    }
    if (volumeEl) settingsDraft.NotificationVolume = Number(volumeEl.value);
    if (audioTypeEl) settingsDraft.NotificationSoundType = audioTypeEl.value;
    if (intEnabledEl) settingsDraft.IntegrationEnabled = intEnabledEl.checked;
    if (edlinkUrlEl) settingsDraft.IntegrationUrl = edlinkUrlEl.value.trim();
    if (edlinkTokenEl) settingsDraft.IntegrationToken = edlinkTokenEl.value;
    if (gcalEnabledEl) settingsDraft.GoogleCalendarEnabled = gcalEnabledEl.checked;
    if (gcalKeyEl) settingsDraft.GoogleApiKey = gcalKeyEl.value;
    if (gcalIdEl) settingsDraft.GoogleCalendarId = gcalIdEl.value.trim();
  }

  function renderSettings() {
    const s = settingsDraft || createSettingsDraft();
    const selectedWidgetMode = s.WidgetMode || (String(s.MascotMode || 'Image').toLowerCase() === 'image' ? 'mascot' : 'bar');
    const cv = v => /^#[0-9a-f]{6}$/i.test(v || '') ? v : '#1a1a1e';
    const poseNames = [['peek','Gerakan 1: Mengintip/Peek'],['idle','Gerakan 2: Siap/Hover'],['pointing','Gerakan 3: Menunjuk/Pointing'],['alert','Gerakan 4: Peringatan/Alert']];
    const themes = ['Cyberpunk Neon','Soft Sakura Pink','Clean Milk White','Minimal Obsidian','Emerald Forest'];
    const bgSwatches  = [{label:'Obsidian',hex:'#3f4650'},{label:'Navy',hex:'#174c80'},{label:'Emerald',hex:'#176b4b'},{label:'Purple',hex:'#643697'},{label:'Crimson',hex:'#873047'},{label:'Cyan Dark',hex:'#176b78'}, ...themes.map(theme=>({label:theme,hex:themePalette[theme].background}))];
    const brdSwatches = [{label:'Slate',hex:'#8a929c'},{label:'Cyan',hex:'#13c5d7'},{label:'Emerald',hex:'#36c982'},{label:'Purple',hex:'#a77bff'},{label:'Rose',hex:'#ff6685'},{label:'Gold',hex:'#e8b94f'}, ...themes.map(theme=>({label:theme,hex:themePalette[theme].border}))];

    const tabBtn = (id, icon, label) =>
      `<button class="cfg-tab-btn${settingsTab===id?' active':''}" data-action="settings.tab" data-tab="${id}">${icon}<span>${label}</span></button>`;
    const subTabBtn = (id, label) =>
      `<button class="cfg-subtab-btn${settingsSubTab===id?' active':''}" data-action="settings.subtab" data-subtab="${id}">${label}</button>`;
    const swatchRow = (id, swatches, currentHex) =>
      `<div class="swatch-row">${swatches.map(sw=>`<button class="swatch-btn${currentHex===sw.hex?' active':''}" style="--sw:${sw.hex}" data-action="settings.swatch" data-target="${id}" data-hex="${sw.hex}" title="${sw.label}" aria-label="${sw.label}"></button>`).join('')}</div>
       <div class="hex-input-row"><span>#</span><input id="${id}" class="hex-input" type="text" maxlength="6" value="${(currentHex||'').replace('#','')}" placeholder="1a1a1e" autocomplete="off" spellcheck="false"><input id="${id}-picker" class="custom-color-picker" type="color" value="${currentHex}" aria-label="Pilih warna kustom"></div>`;

    // ── Sub-tab: Warna & Tema ────────────────────────────────────────────
    const subTheme = () => `
      <section class="setting-card">
        <h2>Mode Tampilan Floating Widget</h2>
        <div class="widget-mode-grid">
          <label class="widget-mode-option${selectedWidgetMode==='bar'?' active':''}">
            <input type="radio" name="widget-mode" value="bar" ${selectedWidgetMode==='bar'?'checked':''}>
            <span class="wm-icon">▐</span>
            <span class="wm-label">Mode Bar<br><small>Bilah sisi minimalis</small></span>
          </label>
          <label class="widget-mode-option${selectedWidgetMode==='mascot'?' active':''} ">
            <input type="radio" name="widget-mode" value="mascot" ${selectedWidgetMode==='mascot'?'checked':''}>
            <span class="wm-icon">🐾</span>
            <span class="wm-label">Mode Maskot<br><small>Gambar maskot mengambang</small></span>
          </label>
        </div>
      </section>
      <section class="setting-card">
        <h2>Identitas Header Floating Panel</h2>
        <div class="field-grid">
          <div class="field"><label for="setting-project">Nama Project / Judul Panel</label><input id="setting-project" value="${esc(s.ProjectName || data().ProjectName || 'REMM(!)E')}" maxlength="48" placeholder="REMM(!)E"></div>
          <div class="field"><label for="setting-display">Nama Pengguna / Sub-Judul</label><input id="setting-display" value="${esc(s.DisplayName ?? data().DisplayName ?? 'Maskot Denia')}" maxlength="48" placeholder="Maskot Denia"></div>
        </div>
      </section>
      <section class="setting-card">
        <h2>Preset Tema 1-Klik</h2>
        <div class="theme-preset-grid">${themes.map(t=>{const p=themePalette[t];const pText=luminance(p.background)>0.56?'#2e242c':'#f1f5f8';return `<button class="theme-preset-btn${(s.Theme||'Soft Sakura Pink')===t?' active':''}" style="--preset-bg:${p.background};--preset-accent:${p.accent};--preset-border:${p.border};--preset-text:${pText}" data-action="settings.theme.pick" data-theme="${esc(t)}"><span class="theme-preset-dot" aria-hidden="true"></span><span class="theme-preset-label">${esc(t)}</span></button>`}).join('')}</div>
        <input type="hidden" id="setting-theme" value="${esc(s.Theme||'Soft Sakura Pink')}">
      </section>
      <section class="setting-card setting-customization-card">
        <h2>Transparansi &amp; Warna Kustom</h2>
        <div class="custom-setting-group">
        <h3>Opasitas Panel <span id="opacity-label" class="opacity-val">${Math.round(panelSurfaceOpacity(s)*100)}%</span></h3>
        <small class="opacity-help">0% latar transparan · 100% solid · teks dan tombol tetap terlihat serta bisa diklik</small>
        <div class="opacity-row">
          <input id="setting-opacity" type="range" min="0" max="100" value="${Math.round(panelSurfaceOpacity(s)*100)}" style="flex:1" aria-label="Opasitas latar panel">
        </div>
        </div>
        <div class="custom-setting-group">
        <h3><span class="color-section-mark" data-color-mark="setting-background" style="--mark-color:${cv(s.PanelBackground)}"></span><span>Warna Latar Panel</span></h3>
        ${swatchRow('setting-background', bgSwatches, cv(s.PanelBackground))}
        </div>
        <div class="custom-setting-group">
        <h3><span class="color-section-mark" data-color-mark="setting-border" style="--mark-color:${cv(s.PanelBorder)}"></span><span>Warna Bingkai / Border Panel</span></h3>
        ${swatchRow('setting-border', brdSwatches, cv(s.PanelBorder))}
        </div>
      </section>`;

    // ── Sub-tab: Interaksi ───────────────────────────────────────────────
    const subInteraction = () => `
      <section class="setting-card interaction-card">
        <h2>✨ Perilaku &amp; Interaksi Maskot Denia</h2>
        <div class="interaction-block">
          <div class="interaction-block-title"><strong>🪟 Perilaku Jendela &amp; Posisi</strong></div>
          <label class="interaction-inline-toggle"><input id="setting-drag" type="checkbox" ${s.DragEnabled!==false?'checked':''}> Aktifkan geser (drag) maskot</label>
          <label class="interaction-inline-toggle"><input id="setting-snap" type="checkbox" ${s.AutoSnap!==false?'checked':''}> Tempel otomatis ke tepi layar (Auto-Snap)</label>
          <label class="interaction-inline-toggle"><input id="setting-topmost" type="checkbox" ${s.AlwaysOnTop!==false?'checked':''}> Selalu tampil di atas (Always on Top)</label>
          <label class="interaction-inline-toggle"><input id="setting-remember-mascot" type="checkbox" ${s.RememberMascotPosition!==false?'checked':''}> Ingat posisi terakhir maskot</label>
          <label class="interaction-inline-toggle"><input id="setting-remember-panel" type="checkbox" ${s.RememberPanelPosition!==false?'checked':''}> Ingat posisi terakhir panel</label>
        </div>
        <div class="interaction-block">
          <div class="interaction-block-title"><strong>👀 Mode Mengintip Otomatis (Peek Mode)</strong><span id="peek-delay-label" class="opacity-val">${Number(s.AutoPeekDelaySeconds??0)===0?'Selalu Tampil (Nonaktif)':`Jeda ${Number(s.AutoPeekDelaySeconds)} dtk`}</span></div>
          <small>Saat 0 = selalu tampil utuh. Nilai 1–60 dtk = jeda setelah mouse menjauh sebelum maskot mengintip ke tepi layar (disarankan 1–3 dtk). Saat panel ditutup, maskot langsung kembali mengintip.</small>
          <input id="setting-peek-delay" class="interaction-range" type="range" min="0" max="60" step="1" value="${Number(s.AutoPeekDelaySeconds??0)}" aria-label="Jeda mode mengintip otomatis">
        </div>
        <div class="interaction-block">
          <div class="interaction-block-title"><strong>💬 Gelembung Teks &amp; Efek Suara Pop</strong><label class="interaction-switch" title="Aktifkan gelembung teks"><input id="setting-bubble" type="checkbox" ${s.InteractionBubbleEnabled!==false?'checked':''}><span></span></label></div>
          <small>Tampilkan balon percakapan &amp; suara gelembung saat interaksi dengan mascot.</small>
          <div class="interaction-actions"><button class="cfg-action-btn" data-action="settings.test.bubble">💬 Uji Gelembung</button><button class="cfg-action-btn" data-action="settings.test.sound">♫ Uji Suara Gelembung</button></div>
          <label class="interaction-inline-toggle"><input id="setting-pop-sound" type="checkbox" ${s.InteractionSoundEnabled!==false?'checked':''}> Aktifkan suara saat maskot diklik</label>
        </div>
        <div class="interaction-block interaction-notification-block">
          <div class="interaction-block-title"><strong>🔔 Notifikasi &amp; Pengingat Maskot</strong><label class="interaction-switch" title="Aktifkan notifikasi"><input id="setting-notifications" type="checkbox" ${s.NotificationsEnabled!==false?'checked':''}><span></span></label></div>
          <small>Pengingat tenggat tugas &amp; jadwal berjalan otomatis di latar belakang lewat maskot, walau panel ditutup.</small>
          <div class="interaction-actions interaction-notification-actions"><span id="notif-permission-status" class="interaction-status">Status: <b>● Perlu izin browser</b></span><div><label for="setting-lead-hours">H-</label><input id="setting-lead-hours" type="number" min="0" max="72" value="${Math.min(72,Math.max(0,Math.round(Number(s.NotificationLeadMinutes??60)/60)))}" aria-label="Jam sebelum tenggat"></div><span>Jam</span><button class="cfg-action-btn" data-action="settings.notifications.request">Minta Izin &amp; Uji</button></div>
        </div>
        <div class="interaction-block">
          <div class="interaction-block-title"><strong>◷ Timing Transisi Respon (ms)</strong></div>
          <div class="field-grid interaction-timing-grid">
            <div class="field"><label for="setting-hover-open">Hover Open (ms)</label><input id="setting-hover-open" type="number" min="0" max="2000" step="50" value="${Number(s.HoverOpenDelayMs??0)}"></div>
            <div class="field"><label for="setting-close-transition">Close Transition (ms)</label><input id="setting-close-transition" type="number" min="0" max="2000" step="50" value="${Number(s.CloseTransitionMs??0)}"></div>
          </div>
        </div>
      </section>`;

    // ── Sub-tab: Gambar Pose ─────────────────────────────────────────────
    const subPose = () => {
      const poseUrls = data().PoseUrls || {};
      const renderPoseRow = (key, label) => {
        const customUrl = poseUrls[key] || '';
        const src = customUrl || 'assets/mascot.png';
        const isCustom = Boolean(customUrl);
        return `<div class="pose-preview-row">
          <img class="pose-thumb" src="${esc(src)}" alt="">
          <label class="pose-upload"><span class="pose-upload-title">${esc(label)} <em class="pose-badge${isCustom ? ' is-custom' : ''}">${isCustom ? 'Kustom' : 'Default'}</em></span><input type="file" accept="image/png,image/jpeg,image/gif" data-action="pose.upload" data-mode="${key}" aria-label="Unggah ${esc(label)}"></label>
        </div>`;
      };
      return `
      <section class="setting-card">
        <h2>Avatar Header Panel</h2>
        ${renderPoseRow('avatar', 'Foto Avatar Header')}
      </section>
      <section class="setting-card">
        <h2>Gambar Pose Maskot</h2>
        <p>PNG, JPEG, atau GIF (animasi didukung). Maks 5 MB per file.</p>
        <div class="pose-grid">${poseNames.map(([key,label])=>renderPoseRow(key, label)).join('')}</div>
        <button class="cfg-action-btn" data-action="settings.pose.reset" style="margin-top:8px">↺ Reset semua ke default</button>
      </section>`;
    };

    // ── Tab 1: Maskot & Tampilan ─────────────────────────────────────────
    const tabAppearance = () => `
      <div class="cfg-subtab-bar">
        ${subTabBtn('theme','🎨 Warna & Tema')}
        ${subTabBtn('interaction','🖱 Interaksi')}
        ${subTabBtn('pose','🖼 Gambar Pose')}
      </div>
      <div class="setting-grid">${settingsSubTab==='interaction'?subInteraction():settingsSubTab==='pose'?subPose():subTheme()}</div>`;

    // ── Tab 2: Notifikasi & Suara ─────────────────────────────────────────
    const tabNotif = () => `
      <div class="setting-grid notification-grid">
        <section class="setting-card notification-card">
          <h2><span>🔊 Speaker Mute / Toggle Suara</span><label class="interaction-switch" title="Mute semua suara aplikasi"><input id="setting-mute" type="checkbox" ${s.NotificationMuted?'checked':''}><span></span></label></h2>
          <small class="notification-description">Aktifkan atau matikan seluruh efek suara aplikasi.</small>
          <div class="notification-volume-heading"><strong>Master Volume</strong><span id="volume-label">${Number(s.NotificationVolume??75)}%</span></div>
          <input id="setting-volume" class="notification-volume" type="range" min="0" max="100" value="${Number(s.NotificationVolume??75)}" aria-label="Master volume">
        </section>
        <section class="setting-card notification-card notification-deadline-card">
          <h2>⏰ Parameter Notifikasi Deadline H-Jam</h2>
          <small class="notification-description">Atur berapa jam sebelum deadline untuk memicu suara peringatan (alert) ke rutinitas perkuliahan.</small>
          <div class="notification-hours-row"><input id="setting-lead" type="number" min="0" max="72" value="${Math.min(72,Math.max(0,Math.round(Number(s.NotificationLeadMinutes??60)/60)))}" aria-label="Jam sebelum deadline"><strong>Jam Sebelum Batas Waktu</strong></div>
        </section>
        <section class="setting-card notification-card notification-audio-card">
          <h2>Tipe Audio Notifikasi</h2>
          <div class="notification-audio-options">
            <label class="notification-audio-option ${s.NotificationSoundType!=='custom'?'active':''}"><input type="radio" name="setting-audio-type" value="synth" ${s.NotificationSoundType!=='custom'?'checked':''}><strong>♫ Synth Chimes (Web Audio)</strong><small>Efek nada bawaan tanpa perlu upload file</small></label>
            <label class="notification-audio-option ${s.NotificationSoundType==='custom'?'active':''}"><input type="radio" name="setting-audio-type" value="custom" ${s.NotificationSoundType==='custom'?'checked':''}><strong>🎵 Custom Audio File</strong><small>Upload file .mp3 / .wav milikmu</small></label>
          </div>
          <div id="custom-audio-field" class="custom-audio-upload" ${s.NotificationSoundType==='custom'?'':'hidden'}><label for="setting-audio-file">Pilih audio (.mp3 / .wav)</label><input id="setting-audio-file" type="file" data-action="notification.audio.upload" accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,.mp3,.wav"><small id="custom-audio-name">${esc(s.NotificationCustomAudioFile||'Belum ada file audio kustom')}</small></div>
          <div class="notification-audio-footer"><button class="cfg-action-btn" data-action="settings.test.sound">♫ Uji Suara Notifikasi</button></div>
        </section>
      </div>`;

    // ── Tab 3: Integrasi & Data ───────────────────────────────────────────
    const tabIntegration = () => `
      <div class="setting-grid integration-grid">
        <section class="setting-card integration-card">
          <h2><span>⚒ INTEGRASI EDLink KAMPUS</span><label class="interaction-switch" title="Aktifkan integrasi EDLink"><input id="integration-enabled" type="checkbox" ${s.IntegrationEnabled?'checked':''}><span></span></label></h2>
          <p>Otomatis tarik jadwal perkuliahan, kuis, dan deadline tugas kuliah langsung dari sistem akademik EDLink.</p>
          <div class="field-grid integration-fields">
            <div class="field"><label for="edlink-url">URL Portal Akademik / SIAKAD</label><input id="edlink-url" type="url" value="${esc(s.IntegrationUrl||'')}" placeholder="https://siakad.univ.ac.id" maxlength="300"></div>
            <div class="field"><label for="edlink-token">User Token / Access Key EDLink</label><input id="edlink-token" type="password" value="${esc(s.IntegrationToken||'')}" placeholder="edlink_tk_..." maxlength="300" autocomplete="off"></div>
          </div>
          <div class="integration-actions"><span id="edlink-status" class="integration-status"></span><button class="cfg-action-btn" data-action="settings.edlink.test">⟳ Uji Sinkronisasi EDLink</button></div>
        </section>
        <section class="setting-card integration-card">
          <h2><span>▦ GOOGLE CALENDAR API</span><label class="interaction-switch" title="Aktifkan Google Calendar"><input id="gcal-enabled" type="checkbox" ${s.GoogleCalendarEnabled?'checked':''}><span></span></label></h2>
          <div class="field-grid integration-fields">
            <div class="field"><label for="gcal-key">API Key Google</label><input id="gcal-key" type="password" value="${esc(s.GoogleApiKey||'')}" placeholder="AIzaSy..." maxlength="200" autocomplete="off"></div>
            <div class="field"><label for="gcal-id">Calendar ID</label><input id="gcal-id" type="text" value="${esc(s.GoogleCalendarId||'primary')}" placeholder="primary" maxlength="200"></div>
          </div>
          <div class="integration-actions"><span id="gcal-status" class="integration-status"></span><button class="cfg-action-btn" data-action="settings.gcal.test">⟳ Uji Sinkronisasi Kalender</button></div>
        </section>
        <section class="setting-card integration-card backup-card">
          <h2><span>▤ Cadangan &amp; Pemulihan Data (Backup JSON)</span></h2>
          <p>Ekspor seluruh data tugas, rutinitas, jadwal kalender, dan preferensi ke file JSON, atau pulihkan data dari file cadangan.</p>
          <div class="backup-actions"><button class="secondary-button" data-action="backup.export">⇩ Ekspor Data (Backup)</button><button class="secondary-button" data-action="backup.import">⇧ Impor Data (Restore)</button></div>
        </section>
        <section class="setting-card integration-card sqlite-card">
          <h2><span>▤ Inspektor Data Lokal (Read-Only)</span></h2>
          <p>Jalankan query SELECT sederhana terhadap koleksi JSON lokal (<code>tasks</code>, <code>routines</code>, <code>schedules</code>).</p>
          <div class="sqlite-query-row"><input id="sqlite-query" type="text" value="SELECT * FROM tasks" aria-label="Query data lokal" spellcheck="false"><button class="cfg-action-btn" data-action="settings.sqlite.run">Jalankan</button></div>
          <pre id="sqlite-result" class="sqlite-result" hidden></pre>
        </section>
      </div>`;

    const tabContent = settingsTab==='notif' ? tabNotif() : settingsTab==='integration' ? tabIntegration() : tabAppearance();

    return `<div class="cfg-page">
      <div class="cfg-header">
        <div class="cfg-header-left">
          <span class="cfg-eyebrow">PREFERENSI</span>
          <h1 class="cfg-title">Pengaturan Terpusat</h1>
        </div>
        <button class="window-button" data-page="dashboard" aria-label="Tutup pengaturan" title="Tutup">×</button>
      </div>
      <div class="cfg-tab-content">
        <div class="cfg-tab-bar">
          ${tabBtn('appearance','🎭','Maskot & Tampilan')}
          ${tabBtn('notif','🔔','Notifikasi & Suara')}
          ${tabBtn('integration','🔗','Integrasi & Data')}
        </div>
        ${tabContent}
      </div>
      <div class="cfg-footer">
        <button class="secondary-button" data-page="dashboard">Batal</button>
        <button class="primary-button cfg-save-btn" data-action="settings.save">💾 Simpan Konfigurasi</button>
      </div>
    </div>`;
  }

  function openSettingsOverlay() {
    if (!settingsDraft) settingsDraft = createSettingsDraft();
    settingsOverlay.innerHTML = renderSettings();
    settingsOverlay.hidden = false;
    updateNotificationPermissionStatus();
    settingsOverlay.querySelector('input,select,button')?.focus();
  }

  function updateNotificationPermissionStatus() {
    const status = document.getElementById('notif-permission-status');
    if (!status) return;
    if (!('Notification' in window)) status.innerHTML = 'Status: <b>● Notifikasi tidak didukung</b>';
    else if (Notification.permission === 'granted') status.innerHTML = 'Status: <b>● Izin diberikan</b>';
    else if (Notification.permission === 'denied') status.innerHTML = 'Status: <b>● Izin diblokir browser</b>';
    else status.innerHTML = 'Status: <b>● Perlu izin browser</b>';
  }

  function checkTaskDeadlineReminders() {
    const s = settings();
    if (!s.NotificationsEnabled || !('Notification' in window) || Notification.permission !== 'granted') return;
    const leadMs = Math.max(0, Number(s.NotificationLeadMinutes ?? 60)) * 60_000;
    const now = Date.now();
    for (const task of allTasks()) {
      if (task.Completed || !task.Deadline) continue;
      const deadline = new Date(task.Deadline).getTime();
      const remaining = deadline - now;
      if (!Number.isFinite(deadline) || remaining < -60_000 || remaining > leadMs) continue;
      const reminderKey = `${task.Id}:${deadline}`;
      if (sentTaskReminders.has(reminderKey)) continue;
      sentTaskReminders.add(reminderKey);
      try { new Notification('Tenggat tugas mendekat', { body: `${task.Title} — tenggat ${new Date(deadline).toLocaleString('id-ID')}` }); }
      catch { /* Notification permission can change while the application is open. */ }
    }
  }

  function playNotificationSound() {
    if (!settingsOverlay.hidden) captureVisibleSettingsIntoDraft();
    const s = (!settingsOverlay.hidden && settingsDraft) ? settingsDraft : settings();
    const customAudioFile = s.NotificationCustomAudioFile || settings().NotificationCustomAudioFile;
    const volume = Math.min(1, Math.max(0, Number(s.NotificationVolume ?? 75) / 100));
    if (s.NotificationMuted || s.NotificationSoundEnabled === false || volume <= 0) return;
    if (s.NotificationSoundType === 'custom' && customAudioFile) {
      const audio = new Audio(`https://audio.local/${encodeURIComponent(customAudioFile)}`);
      audio.volume = volume;
      audio.play().catch(() => notify('Audio kustom tidak dapat diputar. Periksa kembali file audio.', 'error'));
      return;
    }
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const gain = ctx.createGain();
      const oscillator = ctx.createOscillator();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(740, ctx.currentTime);
      oscillator.frequency.setValueAtTime(988, ctx.currentTime + .12);
      gain.gain.setValueAtTime(Math.max(.005, volume * .16), ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + .42);
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + .42);
      oscillator.onended = () => ctx.close();
    } catch { notify('Web Audio tidak tersedia.', 'error'); }
  }

  function closeSettingsOverlay(restorePreview = true) {
    if (restorePreview) restoreSavedTheme();
    settingsDraft = null;
    settingsOverlay.hidden = true;
    settingsOverlay.innerHTML = '';
  }

  function renderBarNotificationDashboard() {
    const today = new Date();
    const todayKey = isoDay(today);
    const activeTasks = allTasks().filter(item => !item.Completed).length;
    const todayEvents = allSchedules().filter(item => isoDay(new Date(item.DateTime)) === todayKey).length;
    const upcoming = schedulesFiltered()
      .filter(item => searchText || new Date(item.DateTime) >= new Date(today.getFullYear(), today.getMonth(), today.getDate()))
      .sort((a, b) => new Date(a.DateTime) - new Date(b.DateTime))
      .slice(0, 4);
    const routines = routinesFiltered();
    const tasks = tasksFiltered();
    const filters = ['Semua', 'Tinggi', 'Sedang', 'Rendah'];

    const calYear = month.getFullYear();
    const calMonthIndex = month.getMonth();
    const calFirstDay = new Date(calYear, calMonthIndex, 1).getDay();
    const calDaysInMonth = new Date(calYear, calMonthIndex + 1, 0).getDate();
    const calCellCount = Math.ceil((calFirstDay + calDaysInMonth) / 7) * 7;
    const calDays = Array.from({ length: calCellCount }, (_, index) =>
      new Date(calYear, calMonthIndex, index - calFirstDay + 1));
    const eventMap = new Map();
    for (const item of allSchedules()) {
      const key = isoDay(new Date(item.DateTime));
      eventMap.set(key, [...(eventMap.get(key) || []), item]);
    }
    const weekdays = ['Mg', 'Sn', 'Sl', 'Rb', 'Km', 'Jm', 'Sb'];
    const headerDateText = today.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
    const monthTitle = month.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    const avatarSrc = snapshot?.AvatarUrl || 'assets/mascot.png';

    const taskCards = tasks.length
      ? tasks.map(task => {
          const due = task.Deadline ? `${fmtDate(task.Deadline)} · ${fmtTime(task.Deadline)}` : (task.Completed ? 'Selesai' : 'Tanpa tenggat');
          return `<article class="win-item${task.Completed ? ' is-done' : ''}">
            <input class="task-check" type="checkbox" data-action="task.toggle" data-id="${esc(task.Id)}" ${task.Completed ? 'checked' : ''} aria-label="Tandai tugas selesai">
            <div class="win-item-body" data-action="task.edit" data-id="${esc(task.Id)}" role="button" tabindex="0">
              <div class="win-item-top"><strong>${esc(task.Title)}</strong><span class="priority-tag ${normalizedPriority(task.Priority)}">${esc(task.Priority || 'Sedang')}</span></div>
              <p>${esc(task.Notes || due)}</p>
            </div>
          </article>`;
        }).join('')
      : `<div class="win-empty">${esc(searchText ? 'Tidak ada tugas yang cocok.' : 'Semua tugas beres!')}</div>`;

    const routineCards = routines.length
      ? routines.map(item => `<article class="win-item win-item-clickable" data-action="routine.detail" data-id="${esc(item.Id)}" role="button" tabindex="0">
          <span class="win-item-icon" aria-hidden="true">↻</span>
          <div class="win-item-body">
            <div class="win-item-top"><strong>${esc(item.Title)}</strong><span class="win-item-meta">${routineRunCount(item)}×</span></div>
            <p>${esc(item.Schedule || (item.IsActive === false ? 'Dijeda' : 'Aktif'))}</p>
          </div>
          <span class="win-item-chevron" aria-hidden="true">›</span>
        </article>`).join('')
      : `<div class="win-empty">${esc(searchText ? 'Tidak ada rutinitas yang cocok.' : 'Belum ada rutinitas.')}</div>`;

    const scheduleCards = upcoming.length
      ? upcoming.map(item => `<article class="win-item win-item-clickable" data-action="schedule.edit" data-id="${esc(item.Id)}" role="button" tabindex="0">
          <span class="win-item-icon" aria-hidden="true">📅</span>
          <div class="win-item-body">
            <div class="win-item-top"><strong>${esc(item.Title)}</strong><span class="win-item-meta">${esc(fmtTime(item.DateTime))}</span></div>
            <p>${esc(fmtDate(item.DateTime))}${item.Notes ? ` · ${esc(item.Notes)}` : ''}</p>
          </div>
        </article>`).join('')
      : `<div class="win-empty">${esc(searchText ? 'Tidak ada agenda yang cocok.' : 'Belum ada agenda mendatang.')}</div>`;

    return `<div class="bar-flyout-stack">
      <section class="win-notif-card" aria-label="Pusat aktivitas REMM(!)E">
        <header class="win-notif-header" data-drag-handle>
          <div class="win-notif-brand">
            <img src="${esc(avatarSrc)}" alt="" class="win-notif-avatar">
            <div class="win-notif-titles">
              <strong>${esc(title(snapshot))}</strong>
              <span>${esc(snapshot?.DisplayName || 'Pusat Aktivitas')}</span>
            </div>
          </div>
          <div class="win-notif-actions">
            <button type="button" class="win-icon-btn" data-page="settings" aria-label="Pengaturan" title="Pengaturan">⚙</button>
            <button type="button" class="win-icon-btn win-exit-btn" data-action="app.exit" aria-label="Keluar dari REMM(!)E" title="Keluar aplikasi">⏻</button>
            <button type="button" class="win-icon-btn" data-action="panel.close" aria-label="Tutup panel" title="Tutup">×</button>
          </div>
        </header>

        <label class="win-notif-search">
          <span aria-hidden="true">⌕</span>
          <input id="bar-search" type="search" value="${esc(searchText)}" placeholder="Cari tugas, rutinitas, atau agenda..." autocomplete="off" aria-label="Cari aktivitas">
        </label>

        <div class="win-notif-feed">
          <section class="win-group">
            <div class="win-group-header">
              <button type="button" class="win-group-title" data-page="tasks">✅ Tugas <span class="win-count">${activeTasks}</span></button>
              <button type="button" class="win-pill-btn" data-action="task.new" aria-label="Tambah tugas">＋ Tambah</button>
            </div>
            <div class="win-filter-row">${filters.map(value => `<button type="button" class="win-filter-chip${taskFilter === value ? ' active' : ''}" data-action="task.filter" data-value="${value}">${value}</button>`).join('')}</div>
            <div class="win-group-items">${taskCards}</div>
          </section>

          <section class="win-group">
            <div class="win-group-header">
              <button type="button" class="win-group-title" data-page="routines">🔄 Rutinitas <span class="win-count">${totalRoutineRuns()}</span></button>
              <div class="win-group-actions">
                <button type="button" class="win-link-btn" data-page="routines">Semua ›</button>
                <button type="button" class="win-pill-btn" data-action="routine.new" aria-label="Tambah rutinitas">＋</button>
              </div>
            </div>
            <div class="win-group-items">${routineCards}</div>
          </section>

          <section class="win-group">
            <div class="win-group-header">
              <button type="button" class="win-group-title" data-page="calendar">🗓 Agenda <span class="win-count">${upcoming.length}</span></button>
              <div class="win-group-actions">
                <button type="button" class="win-link-btn" data-page="calendar">Detail ›</button>
                <button type="button" class="win-pill-btn" data-action="schedule.new" aria-label="Tambah acara">＋</button>
              </div>
            </div>
            <div class="win-group-items">${scheduleCards}</div>
          </section>
        </div>
      </section>

      <section class="win-cal-card" aria-label="Kalender">
        <div class="win-cal-topbar">
          <button type="button" class="win-cal-date-btn" data-page="calendar">${esc(headerDateText)}</button>
          <button type="button" class="win-cal-toggle" data-action="bar.calendar.toggle" aria-expanded="${!barCalendarCollapsed}" aria-label="${barCalendarCollapsed ? 'Tampilkan kalender' : 'Sembunyikan kalender'}" title="${barCalendarCollapsed ? 'Tampilkan kalender' : 'Sembunyikan kalender'}">${barCalendarCollapsed ? '⌃' : '⌄'}</button>
        </div>
        ${barCalendarCollapsed ? '' : `<div class="win-cal-body">
          <div class="win-cal-monthbar">
            <strong>${esc(monthTitle)}</strong>
            <div class="win-cal-nav">
              <button type="button" class="win-cal-nav-btn" data-action="calendar.prev" aria-label="Bulan sebelumnya" title="Bulan sebelumnya">▲</button>
              <button type="button" class="win-cal-nav-btn" data-action="calendar.next" aria-label="Bulan berikutnya" title="Bulan berikutnya">▼</button>
            </div>
          </div>
          <div class="win-cal-grid">
            ${weekdays.map((day, idx) => `<span class="win-cal-weekday${idx === 0 ? ' is-sun' : ''}">${day}</span>`).join('')}
            ${calDays.map(date => {
              const key = isoDay(date);
              const dayEvents = eventMap.get(key) || [];
              const isToday = key === todayKey;
              const classes = [
                date.getMonth() !== calMonthIndex ? 'is-muted' : '',
                isToday ? 'is-today' : '',
                key === isoDay(selectedDay) ? 'is-selected' : '',
                dayEvents.length ? 'has-event' : ''
              ].filter(Boolean).join(' ');
              return `<button type="button" class="win-cal-day ${classes}" data-action="dashboard.calendar.select" data-date="${key}" aria-label="${esc(date.toLocaleDateString('id-ID'))}" title="${esc(dayEvents.map(item => item.Title).join(', '))}"><span>${date.getDate()}</span>${dayEvents.length ? '<i aria-hidden="true"></i>' : ''}</button>`;
            }).join('')}
          </div>
        </div>`}
        <footer class="win-cal-footer">
          <span class="win-cal-summary">${activeTasks} tugas · ${todayEvents} acara hari ini</span>
          <div class="win-cal-quick">
            <button type="button" class="win-pill-btn" data-action="schedule.new">＋ Acara</button>
            <button type="button" class="win-pill-btn is-accent" data-action="task.new">＋ Tugas</button>
          </div>
        </footer>
      </section>
    </div>`;
  }

  function renderPage() {
    if ((mode !== 'panel' && mode !== 'calendar') || !snapshot) return;
    const isRoutineFullscreen = currentPage === 'routineDetail';
    const barFlyout = isBarMode() && currentPage === 'dashboard';
    const activeSearchEl = document.activeElement;
    const preserveBarSearch = activeSearchEl?.id === 'bar-search';
    const barSearchCaret = preserveBarSearch ? activeSearchEl.selectionStart : null;
    const panelView = document.getElementById('panel-view');
    if (panelView) {
      panelView.classList.toggle('routine-fullscreen', isRoutineFullscreen);
      panelView.classList.toggle('routine-index-fullscreen', currentPage === 'routines');
      panelView.classList.toggle('task-index-fullscreen', currentPage === 'tasks');
      panelView.classList.toggle('calendar-fullscreen', currentPage === 'calendar');
      panelView.classList.toggle('bar-flyout', barFlyout);
      panelView.classList.toggle('bar-mode-active', isBarMode());
      panelView.style.setProperty('--close-transition-ms', `${Math.max(0, Number(settings().CloseTransitionMs ?? 0))}ms`);
    }
    document.querySelectorAll('[data-page]').forEach(button => button.classList.toggle('active', button.dataset.page === currentPage));
    const brandAvatar = document.getElementById('brand-avatar');
    if (brandAvatar) brandAvatar.src = snapshot.AvatarUrl || 'assets/mascot.png';
    document.getElementById('project-name').textContent = title(snapshot);
    document.getElementById('display-name').textContent = snapshot.DisplayName || 'Ruang produktivitasmu';
    document.getElementById('today-label').textContent = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    const pages = { dashboard: barFlyout ? renderBarNotificationDashboard : renderDashboard, tasks: renderTasks, routines: renderRoutines, routineDetail: renderRoutineDetail, schedules: renderSchedules, calendar: renderCalendar };
    pageContent.innerHTML = (pages[currentPage] || renderDashboard)();
    const bg = settings().PanelBackground;
    const border = settings().PanelBorder;
    if (settingsOverlay.hidden) {
      applyThemePalette(settings().Theme, bg, border, panelSurfaceOpacity(settings()));
    }
    document.getElementById('connection-label').textContent = 'Data tersimpan di perangkat ini';
    if (preserveBarSearch) {
      const nextSearch = document.getElementById('bar-search');
      if (nextSearch) {
        nextSearch.focus();
        if (barSearchCaret !== null) nextSearch.setSelectionRange(barSearchCaret, barSearchCaret);
      }
    }
  }

  function openModal(content) {
    modalRoot.innerHTML = `<div class="modal-backdrop" data-action="modal.backdrop"><section class="modal-card" role="dialog" aria-modal="true">${content}</section></div>`;
    const focusable = modalRoot.querySelector('input:not([type=hidden]),textarea,select');
    focusable?.focus();
  }

  function closeModal() { modalRoot.innerHTML = ''; }

  function formField(label, name, value = '', type = 'text', options = '') {
    const required = !['deadline', 'endDateTime', 'schedule'].includes(name);
    const requiredAttribute = required ? 'required' : '';
    const attr = type === 'textarea' ? `<textarea name="${name}" maxlength="1000">${esc(value)}</textarea>` : type === 'select' ? `<select name="${name}">${options}</select>` : `<input name="${name}" type="${type}" value="${esc(value)}" ${type === 'datetime-local' ? '' : 'maxlength="180"'} ${requiredAttribute}>`;
    return `<div class="field"><label>${esc(label)}</label>${attr}</div>`;
  }

  function showTaskForm(task = null) {
    const priority = task?.Priority || 'Sedang';
    const priorities = ['Tinggi', 'Sedang', 'Rendah'].map(value => `<option ${priority === value ? 'selected' : ''}>${value}</option>`).join('');
    const due = task?.Deadline ? new Date(task.Deadline) : null;
    const dueValue = due && !Number.isNaN(due.getTime()) ? `${isoDay(due)}T${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}` : '';
    openModal(`<div class="modal-heading"><div><h2>${task ? 'Edit tugas' : 'Tugas baru'}</h2><p>Isi detail yang kamu perlukan.</p></div><button class="window-button" data-action="modal.close" aria-label="Tutup">×</button></div>
      <form class="modal-form" data-form="task" data-id="${esc(task?.Id || '')}">${formField('Nama tugas', 'title', task?.Title || '')}${formField('Deskripsi', 'notes', task?.Notes || '', 'textarea')}<div class="field-grid">${formField('Prioritas', 'priority', '', 'select', priorities)}${formField('Tenggat (opsional)', 'deadline', dueValue, 'datetime-local')}</div><div class="modal-buttons"><button type="button" class="secondary-button" data-action="modal.close">Batal</button><button class="primary-button" type="submit">Simpan tugas</button></div></form>`);
  }

  function showRoutineForm(item = null) {
    openModal(`<div class="modal-heading"><div><h2>${item ? 'Edit rutinitas' : 'Rutinitas baru'}</h2><p>Catat kebiasaan yang ingin kamu jaga.</p></div><button class="window-button" data-action="modal.close" aria-label="Tutup">×</button></div>
      <form class="modal-form" data-form="routine" data-id="${esc(item?.Id || '')}">${formField('Nama rutinitas', 'title', item?.Title || '')}${formField('Jadwal atau frekuensi', 'schedule', item?.Schedule || '')}${formField('Catatan', 'notes', item?.Notes || '', 'textarea')}<label class="form-check"><input name="isActive" type="checkbox" ${item?.IsActive === false ? '' : 'checked'}> Rutinitas aktif</label><div class="modal-buttons"><button type="button" class="secondary-button" data-action="modal.close">Batal</button><button class="primary-button" type="submit">Simpan rutinitas</button></div></form>`);
  }

  function showScheduleForm(item = null) {
    const endDate = item?.EndDateTime ? new Date(item.EndDateTime) : null;
    const endValue = endDate && !Number.isNaN(endDate.getTime()) ? `${isoDay(endDate)}T${String(endDate.getHours()).padStart(2, '0')}:${String(endDate.getMinutes()).padStart(2, '0')}` : '';
    const now = new Date();
    let date = item?.DateTime ? new Date(item.DateTime) : new Date(now);
    if (!item && currentPage === 'calendar' && selectedDay instanceof Date && !Number.isNaN(selectedDay.getTime())) {
      date = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), selectedDay.getDate(), now.getHours(), now.getMinutes());
    }
    const dateValue = `${isoDay(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    openModal(`<div class="modal-heading"><div><h2>${item ? 'Edit jadwal' : 'Jadwal baru'}</h2><p>Simpan tanggal dan waktu agenda.</p></div><button class="window-button" data-action="modal.close" aria-label="Tutup">×</button></div>
      <form class="modal-form" data-form="schedule" data-id="${esc(item?.Id || '')}">${formField('Nama agenda', 'title', item?.Title || '')}<div class="field-grid">${formField('Mulai', 'dateTime', dateValue, 'datetime-local')}${formField('Selesai (opsional)', 'endDateTime', endValue, 'datetime-local')}</div>${formField('Deskripsi', 'notes', item?.Notes || '', 'textarea')}<div class="modal-buttons"><button type="button" class="secondary-button" data-action="modal.close">Batal</button><button class="primary-button" type="submit">Simpan jadwal</button></div></form>`);
  }

  function doDelete(type, id, label) {
    if (!window.confirm(`Hapus ${label}? Tindakan ini tidak dapat dibatalkan.`)) return;
    post(`${type}.delete`, { id });
  }

  function readForm(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  function saveSettings() {
    captureVisibleSettingsIntoDraft();
    const current = settingsDraft || createSettingsDraft();
    const selectedTheme = current.Theme || 'Soft Sakura Pink';
    const rawBg  = String(current.PanelBackground || '').replace('#', '');
    const rawBrd = String(current.PanelBorder || '').replace('#', '');
    const selectedPalette = themePalette[selectedTheme] || themePalette['Soft Sakura Pink'];
    const bgHex  = /^[0-9a-f]{6}$/i.test(rawBg)  ? '#' + rawBg  : (settings().PanelBackground || selectedPalette.background);
    const brdHex = /^[0-9a-f]{6}$/i.test(rawBrd) ? '#' + rawBrd : (settings().PanelBorder || selectedPalette.border);
    const surfaceOpacity = Math.min(1, Math.max(0, Number(current.PanelSurfaceOpacity ?? panelSurfaceOpacity(settings()))));
    const s = {
      Theme: selectedTheme,
      WidgetMode: current.WidgetMode || (String(current.MascotMode || 'Image').toLowerCase() === 'image' ? 'mascot' : 'bar'),
      PanelBackground: bgHex,
      PanelBorder: brdHex,
      PanelSurfaceOpacity: surfaceOpacity,
      PanelOpacity: 1 - surfaceOpacity,
      DragEnabled: current.DragEnabled !== false,
      AutoSnap: current.AutoSnap !== false,
      AlwaysOnTop: current.AlwaysOnTop !== false,
      RememberPanelPosition: current.RememberPanelPosition !== false,
      RememberMascotPosition: current.RememberMascotPosition !== false,
      NotificationsEnabled: current.NotificationsEnabled !== false,
      NotificationMuted: Boolean(current.NotificationMuted),
      NotificationSoundEnabled: !current.NotificationMuted,
      NotificationSoundType: current.NotificationSoundType === 'custom' ? 'custom' : 'synth',
      NotificationLeadMinutes: Math.min(4320, Math.max(0, Number(current.NotificationLeadMinutes ?? 60))),
      NotificationVolume: Math.min(100, Math.max(0, Number(current.NotificationVolume ?? 75))),
      AutoPeekDelaySeconds: Math.min(60, Math.max(0, Number(current.AutoPeekDelaySeconds ?? 0))),
      InteractionBubbleEnabled: current.InteractionBubbleEnabled !== false,
      InteractionSoundEnabled: current.InteractionSoundEnabled !== false,
      HoverOpenDelayMs: Math.min(2000, Math.max(0, Number(current.HoverOpenDelayMs ?? 0))),
      CloseTransitionMs: Math.min(2000, Math.max(0, Number(current.CloseTransitionMs ?? 0))),
      IntegrationEnabled: Boolean(current.IntegrationEnabled),
      IntegrationUrl: String(current.IntegrationUrl || '').trim(),
      IntegrationToken: String(current.IntegrationToken || ''),
      GoogleCalendarEnabled: Boolean(current.GoogleCalendarEnabled),
      GoogleApiKey: String(current.GoogleApiKey || ''),
      GoogleCalendarId: String(current.GoogleCalendarId || 'primary').trim()
    };
    post('settings.save', { projectName: current.ProjectName || '', displayName: current.DisplayName || '', settings: s });
    closeSettingsOverlay(false);
  }

  function handleClick(event) {
    const target = event.target.closest('[data-action],[data-page]');
    if (!target) return;
    if (target.dataset.page) {
      const page = target.dataset.page;
      if (page === 'calendar') {
        currentPage = 'calendar';
        renderPage();
        return;
      }
      if (page === 'settings') {
        openSettingsOverlay();
        return;
      }
      if (page === 'dashboard') {
        closeModal();
        closeSettingsOverlay();
        currentPage = 'dashboard';
        renderPage();
        return;
      }
      currentPage = page;
      if (currentPage === 'tasks') {
        post('search.update', { query: searchText, priority: taskFilter });
      }
      renderPage();
      return;
    }
    const { action, id, value } = target.dataset;
    switch (action) {
      case 'panel.close': {
        const delay = Math.min(2000, Math.max(0, Number(settings().CloseTransitionMs) || 0));
        if (delay > 0) {
          document.getElementById('panel-view')?.classList.add('panel-closing');
          setTimeout(() => post('panel.close'), delay);
        } else post('panel.close');
        break;
      }
      case 'app.exit': post('app.exit'); break;
      case 'bar.calendar.toggle': barCalendarCollapsed = !barCalendarCollapsed; renderPage(); break;
      case 'task.new': showTaskForm(); break;
      case 'task.edit': { const item = allTasks().find(row => row.Id === id); if (item) showTaskForm(item); break; }
      case 'task.delete': doDelete('task', id, 'tugas ini'); break;
      case 'task.toggle': break;
      case 'task.filter':
        taskFilter = value;
        if (currentPage === 'tasks') renderPage();
        else post('search.update', { query: searchText, priority: taskFilter });
        break;
      case 'routine.new': showRoutineForm(); break;
      case 'routine.edit': { const item = allRoutines().find(row => row.Id === id); if (item) showRoutineForm(item); break; }
      case 'routine.detail': {
        const item = allRoutines().find(row => row.Id === id);
        if (item) {
          selectedRoutineId = id;
          routineSelectedDay = new Date();
          routineMonth = new Date(routineSelectedDay.getFullYear(), routineSelectedDay.getMonth(), 1);
          currentPage = 'routineDetail';
          renderPage();
        }
        break;
      }
      case 'routine.delete': doDelete('routine', id, 'rutinitas ini'); break;
      case 'routine.month.prev': {
        routineMonth = new Date(routineMonth.getFullYear(), routineMonth.getMonth() - 1, 1);
        routineSelectedDay = new Date(routineMonth.getFullYear(), routineMonth.getMonth(), Math.min(routineSelectedDay.getDate(), new Date(routineMonth.getFullYear(), routineMonth.getMonth() + 1, 0).getDate()));
        renderPage(); break;
      }
      case 'routine.month.next': {
        routineMonth = new Date(routineMonth.getFullYear(), routineMonth.getMonth() + 1, 1);
        routineSelectedDay = new Date(routineMonth.getFullYear(), routineMonth.getMonth(), Math.min(routineSelectedDay.getDate(), new Date(routineMonth.getFullYear(), routineMonth.getMonth() + 1, 0).getDate()));
        renderPage(); break;
      }
      case 'routine.day.select': routineSelectedDay = new Date(`${target.dataset.date}T00:00:00`); routineMonth = new Date(routineSelectedDay.getFullYear(), routineSelectedDay.getMonth(), 1); renderPage(); break;
      case 'routine.day.toggle': {
        const routine = allRoutines().find(item => item.Id === id);
        if (!routine) break;
        const note = document.getElementById('routine-day-note')?.value ?? routineNoteDrafts.get(`${id}:${isoDay(routineSelectedDay)}`) ?? '';
        post('routine.day.save', { id, date: isoDay(routineSelectedDay), completed: target.dataset.completed === 'true', notes: note });
        routineNoteDrafts.delete(`${id}:${isoDay(routineSelectedDay)}`);
        break;
      }
      case 'routine.day.save': {
        const routine = allRoutines().find(item => item.Id === id);
        if (!routine) break;
        const entry = routineEntryForDay(routine, routineSelectedDay);
        const note = document.getElementById('routine-day-note')?.value ?? '';
        post('routine.day.save', { id, date: isoDay(routineSelectedDay), completed: entry?.Completed === true, notes: note });
        routineNoteDrafts.delete(`${id}:${isoDay(routineSelectedDay)}`);
        break;
      }
      case 'routine.share': { const item = allRoutines().find(row => row.Id === id); if (item) showRoutineShare(item); break; }
      case 'routine.share.download': downloadAchievement(); break;
      case 'routine.share.send': { const item = allRoutines().find(row => row.Id === selectedRoutineId); if (item) shareAchievement(item); break; }
      case 'routine.share.caption': { const item = allRoutines().find(row => row.Id === selectedRoutineId); if (item) copyCaption(item); break; }
      case 'schedule.new': showScheduleForm(); break;
      case 'schedule.edit': { const item = allSchedules().find(row => row.Id === id); if (item) showScheduleForm(item); break; }
      case 'schedule.delete': doDelete('schedule', id, 'jadwal ini'); break;
      case 'calendar.prev': month = new Date(month.getFullYear(), month.getMonth() - 1, 1); renderPage(); break;
      case 'calendar.next': month = new Date(month.getFullYear(), month.getMonth() + 1, 1); renderPage(); break;
      case 'calendar.today': month = new Date(new Date().getFullYear(), new Date().getMonth(), 1); selectedDay = new Date(); calendarFilterByDay = false; renderPage(); break;
      case 'calendar.filter.all': calendarFilterByDay = false; renderPage(); break;
      case 'calendar.select': {
        const clickedDate = target.dataset.date;
        if (calendarFilterByDay && isoDay(selectedDay) === clickedDate) {
          calendarFilterByDay = false;
        } else {
          selectedDay = new Date(`${clickedDate}T00:00:00`);
          month = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), 1);
          calendarFilterByDay = true;
        }
        renderPage();
        break;
      }
      case 'dashboard.calendar.select':
        selectedDay = new Date(`${target.dataset.date}T00:00:00`);
        month = new Date(selectedDay.getFullYear(), selectedDay.getMonth(), 1);
        calendarFilterByDay = true;
        currentPage = 'calendar';
        renderPage();
        break;
      case 'settings.tab': captureVisibleSettingsIntoDraft(); settingsTab = event.target.closest('[data-tab]').dataset.tab; if (settingsTab === 'appearance') settingsSubTab = 'theme'; openSettingsOverlay(); break;
      case 'settings.subtab': captureVisibleSettingsIntoDraft(); settingsSubTab = event.target.closest('[data-subtab]').dataset.subtab; openSettingsOverlay(); break;
      case 'settings.theme.pick': {
        const picked = event.target.closest('[data-theme]').dataset.theme;
        const hiddenInput = document.getElementById('setting-theme');
        if (hiddenInput) hiddenInput.value = picked;
        document.querySelectorAll('.theme-preset-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.theme === picked));
        const palette = themePalette[picked];
        if (palette) {
          const bgInput = document.getElementById('setting-background');
          const borderInput = document.getElementById('setting-border');
          if (bgInput) bgInput.value = palette.background.slice(1);
          if (borderInput) borderInput.value = palette.border.slice(1);
          const bgPicker = document.getElementById('setting-background-picker');
          const borderPicker = document.getElementById('setting-border-picker');
          if (bgPicker) bgPicker.value = palette.background;
          if (borderPicker) borderPicker.value = palette.border;
          const bgMark = document.querySelector('[data-color-mark="setting-background"]');
          const borderMark = document.querySelector('[data-color-mark="setting-border"]');
          if (bgMark) bgMark.style.setProperty('--mark-color', palette.background);
          if (borderMark) borderMark.style.setProperty('--mark-color', palette.border);
          const opacityInput = document.getElementById('setting-opacity');
          const opacityLabel = document.getElementById('opacity-label');
          const opacityPercent = Math.round(palette.opacity * 100);
          if (opacityInput) opacityInput.value = opacityPercent;
          if (opacityLabel) opacityLabel.textContent = `${opacityPercent}%`;
          document.querySelectorAll('.swatch-btn[data-target="setting-background"]').forEach(btn => btn.classList.toggle('active', btn.dataset.hex.toLowerCase() === palette.background.toLowerCase()));
          document.querySelectorAll('.swatch-btn[data-target="setting-border"]').forEach(btn => btn.classList.toggle('active', btn.dataset.hex.toLowerCase() === palette.border.toLowerCase()));
          applyThemePalette(picked, palette.background, palette.border, palette.opacity);
        }
        break;
      }
      case 'settings.test.sound': {
        playNotificationSound();
        break;
      }
      case 'settings.test.bubble': post('mascot.bubble.test'); break;
      case 'settings.notifications.request': {
        const status = document.getElementById('notif-permission-status');
        if (!('Notification' in window)) {
          if (status) status.innerHTML = 'Status: <b>● Notifikasi tidak didukung</b>';
          break;
        }
        const showTest = permission => {
          if (status) status.innerHTML = permission === 'granted'
            ? 'Status: <b>● Izin diberikan</b>'
            : permission === 'denied' ? 'Status: <b>● Izin diblokir browser</b>' : 'Status: <b>● Izin belum diberikan</b>';
          if (permission === 'granted') new Notification('REMM(!)E', { body: 'Notifikasi desktop berhasil diuji.' });
        };
        if (Notification.permission === 'default') Notification.requestPermission().then(showTest);
        else showTest(Notification.permission);
        break;
      }
      case 'settings.pose.reset': post('mascot.pose.upload', { mode: 'reset_all', dataUrl: '' }); break;
      case 'settings.edlink.test': {
        const el = document.getElementById('edlink-status');
        const url = document.getElementById('edlink-url')?.value.trim() || '';
        const token = document.getElementById('edlink-token')?.value.trim() || '';
        if (!document.getElementById('integration-enabled')?.checked) { if (el) el.textContent = 'Aktifkan integrasi EDLink terlebih dahulu.'; break; }
        try { if (!url || new URL(url).protocol !== 'https:') throw new Error(); }
        catch { if (el) el.textContent = 'Masukkan URL SIAKAD yang valid (HTTPS).'; break; }
        if (!token) { if (el) el.textContent = 'Masukkan User Token / Access Key EDLink.'; break; }
        if (el) el.textContent = 'Konfigurasi lengkap. Konektor API belum tersedia; tidak ada data yang dikirim.';
        break;
      }
      case 'settings.gcal.test': {
        const el = document.getElementById('gcal-status');
        const apiKey = document.getElementById('gcal-key')?.value.trim() || '';
        const calendarId = document.getElementById('gcal-id')?.value.trim() || '';
        if (!document.getElementById('gcal-enabled')?.checked) { if (el) el.textContent = 'Aktifkan Google Calendar terlebih dahulu.'; break; }
        if (!apiKey || !calendarId) { if (el) el.textContent = 'API Key dan Calendar ID wajib diisi.'; break; }
        if (el) el.textContent = 'Konfigurasi lengkap. Konektor Google API belum tersedia; tidak ada data yang dikirim.';
        break;
      }
      case 'settings.sqlite.run': {
        const query = document.getElementById('sqlite-query')?.value?.trim() || '';
        const result = document.getElementById('sqlite-result');
        if (!result) break;
        const match = query.replace(/;\s*$/, '').match(/^select\s+(\*|[a-z_][\w]*(?:\s*,\s*[a-z_][\w]*)*)\s+from\s+(tasks|routines|schedules)(?:\s+limit\s+(\d+))?$/i);
        if (!match) {
          result.hidden = false;
          result.classList.add('is-error');
          result.textContent = 'Query hanya mendukung SELECT kolom FROM tasks|routines|schedules [LIMIT angka]. Query selalu read-only.';
          break;
        }
        const table = match[2].toLowerCase();
        const sourceRows = table === 'tasks' ? allTasks() : table === 'routines' ? allRoutines() : allSchedules();
        const limit = Math.min(500, Math.max(0, Number(match[3] || 100)));
        const rows = sourceRows.slice(0, limit);
        const columns = match[1] === '*' ? null : match[1].split(',').map(column => column.trim());
        const knownColumns = {
          tasks: ['Id','Title','Priority','Completed','Deadline','Notes','CreatedAt','UpdatedAt'],
          routines: ['Id','Title','CreatedDate','Notes','Schedule','IsActive','Entries'],
          schedules: ['Id','Title','DateTime','EndDateTime','Notes','Completed']
        }[table];
        const unknownColumn = columns?.find(column => !knownColumns.some(key => key.toLowerCase() === column.toLowerCase()));
        if (unknownColumn) {
          result.hidden = false;
          result.classList.add('is-error');
          result.textContent = `Kolom "${unknownColumn}" tidak tersedia pada tabel ${table}.`;
          break;
        }
        const projected = rows.map(row => {
          if (!columns) return row;
          const resultRow = {};
          for (const column of columns) {
            const property = Object.keys(row).find(key => key.toLowerCase() === column.toLowerCase());
            if (!property) throw new Error(`Kolom "${column}" tidak tersedia pada tabel ${table}.`);
            resultRow[property] = row[property];
          }
          return resultRow;
        });
        result.hidden = false;
        result.classList.remove('is-error');
        result.textContent = `-- ${projected.length} baris dari ${table}\n${JSON.stringify(projected, null, 2)}`;
        break;
      }
      case 'settings.swatch': {
        const { target: swatchTarget, hex } = event.target.closest('[data-target]').dataset;
        setPanelColor(swatchTarget, hex);
        break;
      }
      case 'settings.save': saveSettings(); break;
      case 'backup.export': post('backup.export'); break;
      case 'backup.import': post('backup.import'); break;
      case 'modal.close': closeModal(); break;
      case 'modal.backdrop': if (event.target === target) closeModal(); break;
      default: break;
    }
  }

  function handleSubmit(event) {
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();
    const values = readForm(form);
    const id = form.dataset.id;
    const type = form.dataset.form;
    if (type === 'routine') values.isActive = form.querySelector('[name="isActive"]')?.checked === true;
    if (type === 'task') post(id ? 'task.update' : 'task.create', { id, ...values });
    else if (type === 'routine') post(id ? 'routine.update' : 'routine.create', { id, ...values });
    else if (type === 'schedule') post(id ? 'schedule.update' : 'schedule.create', { id, ...values });
    closeModal();
  }

  function handleChange(event) {
    const input = event.target;
    if (input.name === 'widget-mode') {
      document.querySelectorAll('.widget-mode-option').forEach(option => {
        const radio = option.querySelector('input[name="widget-mode"]');
        option.classList.toggle('active', Boolean(radio?.checked));
      });
      return;
    }
    if (input.id === 'share-theme') { shareTheme = input.value; const routine = allRoutines().find(row => row.Id === selectedRoutineId); if (routine) drawAchievementCard(routine); return; }
    if (input.id === 'setting-volume') { const el = document.getElementById('volume-label'); if (el) el.textContent = `${input.value}%`; return; }
    if (input.name === 'setting-audio-type') {
      document.querySelectorAll('.notification-audio-option').forEach(option => option.classList.toggle('active', option.contains(input)));
      const upload = document.getElementById('custom-audio-field');
      if (upload) upload.hidden = input.value !== 'custom';
      return;
    }
    if (input.id === 'setting-peek-delay') { const el = document.getElementById('peek-delay-label'); if (el) el.textContent = Number(input.value) === 0 ? 'Selalu Tampil (Nonaktif)' : `Jeda ${input.value} dtk`; return; }
    if (input.matches('[data-action="notification.audio.upload"]')) {
      const file = input.files?.[0];
      if (!file) return;
      const name = document.getElementById('custom-audio-name');
      if (name) name.textContent = file.name;
      const validType = ['audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/wave'].includes(file.type) || /\.(mp3|wav)$/i.test(file.name);
      if (!validType || file.size === 0 || file.size > 5 * 1024 * 1024) {
        notify('Pilih file MP3 atau WAV yang valid, maksimal 5 MB.', 'error');
        input.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => post('notification.audio.upload', { filename: file.name, dataUrl: reader.result });
      reader.onerror = () => notify('File audio tidak dapat dibaca.', 'error');
      reader.readAsDataURL(file);
      return;
    }
    if (input.id === 'setting-notifications') { updateNotificationPermissionStatus(); return; }
    if (input.matches('[data-action="pose.upload"]')) {
      const file = input.files?.[0];
      if (!file) return;
      if (!['image/png', 'image/jpeg', 'image/gif'].includes(file.type) || file.size > 5 * 1024 * 1024) {
        notify('Pilih PNG, JPEG, atau GIF berukuran maksimal 5 MB.', 'error'); input.value = ''; return;
      }
      const reader = new FileReader();
      reader.onload = () => post('mascot.pose.upload', { mode: input.dataset.mode, dataUrl: reader.result });
      reader.onerror = () => notify('File gambar tidak dapat dibaca.', 'error');
      reader.readAsDataURL(file);
      return;
    }
    if (input.matches('[data-action="task.toggle"]')) post('task.toggle', { id: input.dataset.id, completed: input.checked });
      if (input.matches('[data-action="schedule.toggle"]')) post('schedule.toggle', { id: input.dataset.id, completed: input.checked });
  }

  function handleMessage(event) {
    const message = event.data;
    if (!message || typeof message !== 'object') return;
    if (message.type === 'settings.open') {
      openSettingsOverlay();
      return;
    }
    if (message.type === 'snapshot') {
      const previousMascotMode = snapshot?.Settings?.MascotMode;
      snapshot = {
        ...message.data,
        AvatarUrl: message.avatarUrl || '',
        PoseUrls: message.poseUrls || {},
        FilteredTasks: message.filteredTasks || message.data?.Tasks || [],
        FilteredRoutines: message.filteredRoutines || message.data?.Routines || [],
        FilteredSchedules: message.filteredSchedules || message.data?.Schedules || []
      };
      if (!bridge) checkTaskDeadlineReminders();
      if (!settingsOverlay.hidden && settingsDraft) {
        const nextAudio = snapshot.Settings?.NotificationCustomAudioFile || '';
        settingsDraft.NotificationCustomAudioFile = nextAudio;
        const audioNameEl = document.getElementById('custom-audio-name');
        if (audioNameEl) audioNameEl.textContent = nextAudio || 'Belum ada file audio kustom';

        const nextMascotMode = snapshot.Settings?.MascotMode;
        if (nextMascotMode && previousMascotMode && nextMascotMode !== previousMascotMode) {
          const nextWidgetMode = String(nextMascotMode).toLowerCase() === 'image' ? 'mascot' : 'bar';
          settingsDraft.MascotMode = nextMascotMode;
          settingsDraft.WidgetMode = nextWidgetMode;
          document.querySelectorAll('.widget-mode-option').forEach(option => {
            const radio = option.querySelector('input[name="widget-mode"]');
            const active = radio?.value === nextWidgetMode;
            if (radio) radio.checked = active;
            option.classList.toggle('active', active);
          });
        }

        if (settingsTab === 'appearance' && settingsSubTab === 'pose') {
          captureVisibleSettingsIntoDraft();
          settingsOverlay.innerHTML = renderSettings();
        }
      }
      for (const [key, draft] of routineNoteDrafts) {
        const separator = key.lastIndexOf(':');
        const routineId = key.slice(0, separator);
        const dateKey = key.slice(separator + 1);
        const routine = allRoutines().find(item => item.Id === routineId);
        const savedNote = routineEntryForDay(routine, new Date(`${dateKey}T00:00:00`))?.Notes || '';
        if (savedNote === draft) routineNoteDrafts.delete(key);
      }
      if (mode === 'panel' || mode === 'calendar') renderPage();
      return;
    }
    if (message.type === 'toast') notify(message.message || 'Selesai.', message.kind || 'success');
  }

  function initPanel() {
    document.addEventListener('click', handleClick);
    document.addEventListener('change', handleChange);
    document.addEventListener('submit', handleSubmit);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        if (modalRoot.innerHTML.trim()) {
          event.preventDefault();
          closeModal();
        } else if (!settingsOverlay.hidden) {
          event.preventDefault();
          closeSettingsOverlay(true);
        }
        return;
      }
      if ((event.key === 'Enter' || event.key === ' ') && event.target?.matches?.('[role="button"][data-action]')) {
        event.preventDefault();
        event.target.click();
      }
    });
    document.getElementById('global-search')?.addEventListener('input', event => sendSearch(event.target.value));
    if (!bridge && taskReminderTimer === null) taskReminderTimer = window.setInterval(checkTaskDeadlineReminders, 60_000);

    document.addEventListener('pointerdown', event => {
      const handle = event.target.closest('[data-drag-handle], .routine-detail-top, .routine-index-header, .task-index-header, .calendar-page-header, .cfg-header, .modal-heading');
      if (!handle || event.target.closest('button,input,label,textarea,select,a')) return;
      post('panel.drag.start');
    });

    document.addEventListener('input', event => {
      if (event.target.id === 'setting-volume') {
        const label = document.getElementById('volume-label');
        if (label) label.textContent = `${event.target.value}%`;
      }
      if (event.target.id === 'setting-peek-delay') {
        const label = document.getElementById('peek-delay-label');
        if (label) label.textContent = Number(event.target.value) === 0 ? 'Selalu Tampil (Nonaktif)' : `Jeda ${event.target.value} dtk`;
      }
      if (event.target.id === 'setting-opacity') {
        const label = document.getElementById('opacity-label');
        if (label) label.textContent = `${event.target.value}%`;
        previewThemeFromControls();
      }
      if (event.target.id === 'setting-background-picker') setPanelColor('setting-background', event.target.value);
      if (event.target.id === 'setting-border-picker') setPanelColor('setting-border', event.target.value);
      if (event.target.matches('.hex-input')) {
        const hex = event.target.value.replace('#','');
        if (/^[0-9a-f]{6}$/i.test(hex)) {
          const color = `#${hex}`;
          const picker = document.getElementById(`${event.target.id}-picker`);
          if (picker) picker.value = color;
          const mark = document.querySelector(`[data-color-mark="${event.target.id}"]`);
          if (mark) mark.style.setProperty('--mark-color', color);
          document.querySelectorAll(`.swatch-btn[data-target="${event.target.id}"]`).forEach(button => button.classList.toggle('active', button.dataset.hex.toLowerCase() === color.toLowerCase()));
          previewThemeFromControls();
        }
      }
      if (event.target.id === 'routine-day-note' && selectedRoutineId) routineNoteDrafts.set(`${selectedRoutineId}:${isoDay(routineSelectedDay)}`, event.target.value);
      if (event.target.id === 'task-index-search') {
        const cursor = event.target.selectionStart;
        const listScroll = document.querySelector('.task-index-list')?.scrollTop || 0;
        taskPageSearchText = event.target.value;
        renderPage();
        const input = document.getElementById('task-index-search');
        input?.focus();
        input?.setSelectionRange(cursor, cursor);
        const list = document.querySelector('.task-index-list');
        if (list) list.scrollTop = listScroll;
      }
      if (event.target.id === 'routine-index-search') {
        const cursor = event.target.selectionStart;
        const listScroll = document.querySelector('.routine-index-list')?.scrollTop || 0;
        routinePageSearchText = event.target.value;
        renderPage();
        const input = document.getElementById('routine-index-search');
        input?.focus();
        input?.setSelectionRange(cursor, cursor);
        const list = document.querySelector('.routine-index-list');
        if (list) list.scrollTop = listScroll;
      }
      if (event.target.id === 'calendar-search-input') {
        const cursor = event.target.selectionStart;
        calendarSearchText = event.target.value;
        renderPage();
        const searchInput = document.getElementById('calendar-search-input');
        searchInput?.focus();
        searchInput?.setSelectionRange(cursor, cursor);
      }
      if (event.target.id === 'bar-search') {
        sendSearch(event.target.value);
        return;
      }
      if (event.target.id === 'share-quote') { shareQuote = event.target.value; const routine = allRoutines().find(row => row.Id === selectedRoutineId); if (routine) drawAchievementCard(routine); }
    });
    post('panel.ready');
  }

  if (bridge) bridge.addEventListener('message', handleMessage);
  initPanel();
})();
