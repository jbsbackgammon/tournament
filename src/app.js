import { createTournament, validateTournament, SIZES, TITLE_COLORS, TOURNAMENT_MASTERS, roundLabel, editEntry, renameEntry, advance, seededRounds, displayEntrants, sameName } from './model.js';
import { importTournament } from './parser.js';
import { renderBracket, dimensions, escapeXml as esc } from './render.js';
import { exportPng, downloadBlob } from './export.js';

const $ = id => document.getElementById(id);
// Shared focus rings are shown only for keyboard navigation.
document.addEventListener('keydown', event => {
  if (event.key === 'Tab') document.documentElement.setAttribute('data-jbsui-keyboard-focus', '');
}, true);
document.addEventListener('pointerdown', () => document.documentElement.removeAttribute('data-jbsui-keyboard-focus'), true);
let state = createTournament(16);
let view = { displaySize: 16, format: 'hd', orientation: 'landscape' };
let editRound = 0, dirty = false;
let tournamentMasters = TOURNAMENT_MASTERS.map(entry => ({ ...entry, edition: '', subColor: null, source: 'local' }));
const masterByTitle = title => tournamentMasters.find(entry => entry.title === title) || null;
const ensureJbsEdition = () => {
  if (!masterByTitle(state.title)) return;
  const edition = state.edition.match(/第\s*\d+\s*[回期]/)?.[0].replace(/\s+/g, '');
  if (edition) state.edition = `JBS ${edition}`;
};
const applyMaster = master => {
  if (!master) return;
  state.title = master.title;
  state.accent = master.accent;
  if (master.edition) state.edition = master.edition;
  else ensureJbsEdition();
};
async function loadCommonTournamentMasters() {
  const brand = globalThis.JBSBrand;
  if (!brand?.load || !brand?.getTournaments) return false;
  try {
    await brand.load();
    const masters = brand.getTournaments().map(entry => ({
      id: entry.id,
      title: entry.name,
      nameEn: entry.nameEn,
      category: entry.category,
      accent: entry.color,
      subColor: entry.subColor,
      edition: entry.edition || brand.getEdition?.(entry.id) || '',
      source: 'common'
    })).filter(entry => entry.title && /^#[0-9a-f]{6}$/i.test(entry.accent));
    if (!masters.length) return false;
    tournamentMasters = masters;
    return true;
  } catch (error) {
    console.warn('JBS common 設定を読み込めませんでした。ローカル設定を使用します。', error);
    return false;
  }
}
const orientationFor = format => format === 'a4' ? 'portrait' : 'landscape';
const initialDisplaySize = size => Number(size) === 8 ? 8 : 16;
const autoFormatForSize = size => {
  if (Number(size) === 64) { view.format = 'a4'; view.orientation = 'portrait'; }
  else { view.format = 'hd'; view.orientation = 'landscape'; }
};
const syncOutputOptions = limit => {
  for (const option of $('output-size').options) option.hidden = Number(option.value) > Number(limit);
};
const syncFormatOptions = limit => {
  const hd = $('format').querySelector('option[value="hd"]');
  const a5 = $('format').querySelector('option[value="a5"]');
  const a4 = $('format').querySelector('option[value="a4"]');
  const is64 = Number(limit) === 64;
  hd.hidden = is64;
  a5.hidden = is64;
  a4.hidden = Number(limit) < 32;
  if (is64) {
    view.format = 'a4';
    view.orientation = 'portrait';
  }
  if (a4.hidden && view.format === 'a4') autoFormatForSize(limit);
};
let noticeTimer;
const note = (message, error = false) => {
  clearTimeout(noticeTimer);
  $('notice').textContent = message;
  $('notice').classList.toggle('error', error);
  if (!error) noticeTimer = setTimeout(() => { $('notice').textContent = ''; }, 4000);
};
const safeFilename = name => (name || 'tournament').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 100);
const pad2 = value => String(value).padStart(2, '0');
const formatHistoryTimestamp = date => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
const formatFileTimestamp = date => `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
const tournamentLabel = snapshot => [snapshot.edition, snapshot.title].filter(Boolean).join(' ') || '大会';
const historyKey = 'tournament-history-v1';
function readHistory() { try { const value = JSON.parse(localStorage.getItem(historyKey) || '[]'); return Array.isArray(value) ? value : []; } catch { return []; } }
function writeHistory(entry) { const items = [entry, ...readHistory().filter(item => item.id !== entry.id)].slice(0, 100); localStorage.setItem(historyKey, JSON.stringify(items)); }
function saveSettings(snapshot, settings, savedRound = 0, savedAt = new Date()) {
  writeHistory({ id: `${savedAt.getTime()}-${Math.random()}`, label: `${formatHistoryTimestamp(savedAt)}｜${tournamentLabel(snapshot)}`, state: snapshot, view: settings, editRound: savedRound });
}
function renderHistory() { const select = $('history-select'); const items = readHistory(); select.innerHTML = items.length ? items.map((item, i) => `<option value="${i}">${esc(item.label)}</option>`).join('') : '<option value="">保存された設定はありません</option>'; }

function preview() {
  $('preview').innerHTML = renderBracket(state, view);
  const { width, height, dpi } = dimensions(view.format, view.orientation);
  $('dimensions').textContent = `${width.toLocaleString()} × ${height.toLocaleString()} px${view.format === 'hd' ? '' : `・${dpi}dpi`}`;
  view.orientation = orientationFor(view.format);
  $('show-notes').disabled = view.displaySize === 64;
}

function syncControls() {
  state.subtitle = 'バックギャモン';
  state.footer = '';
  ensureJbsEdition();
  $('source-size').value = state.size;
  syncOutputOptions(state.size);
  syncFormatOptions(view.displaySize);
  for (const field of ['edition', 'title', 'champion-label', 'accent']) $(field).value = field === 'champion-label' ? state.championLabel : state[field];
  $('accent-swatch').style.backgroundColor = state.accent;
  $('tournament-master').value = tournamentMasters.some(entry => entry.title === state.title && entry.accent.toLowerCase() === state.accent.toLowerCase()) ? state.title : '';
  $('show-notes').checked = state.showNotes;
  $('show-result-notes').checked = state.showResultNotes;
  $('show-match-notes').checked = state.showMatchNotes;
  $('show-titles').checked = state.showTitles;
  $('show-bottom-margin').checked = state.showBottomMargin;
  $('show-logo').checked = state.showLogo;
  $('show-decoration').checked = state.showDecoration;
  $('show-titles').disabled = state.showBottomMargin;
  $('show-bottom-margin').disabled = state.showTitles;
  $('show-losers-gray').checked = state.showLosersGray;
  $('titles-editor').hidden = !state.showTitles;
  if (!SIZES.includes(view.displaySize) || view.displaySize > state.size) view.displaySize = state.size;
  $('output-size').value = view.displaySize;
  $('format').value = view.format;
  $('edit-round').innerHTML = state.rounds.map((round, r) => `<option value="${r}">${roundLabel(round.length)}</option>`).join('');
  $('edit-round').value = editRound;
  renderTitles(); renderPlayers(); preview();
}

function renderTitles() {
  $('titles-editor').innerHTML = state.titles.map((entry, i) => `<div class="title-item" style="border-color:${TITLE_COLORS[i]}"><div class="row"><label class="edition jbsui-field"><span>回次等</span><input data-ti="${i}" data-tf="edition" value="${esc(entry.edition)}" maxlength="40" aria-label="${i + 1}つ目のタイトルの回次等"></label><label class="jbsui-field"><span>タイトル</span><input data-ti="${i}" data-tf="title" value="${esc(entry.title)}" maxlength="80" aria-label="${i + 1}つ目のタイトル名"></label></div><label class="jbsui-field"><span>優勝者</span><input data-ti="${i}" data-tf="winner" value="${esc(entry.winner)}" maxlength="100" aria-label="${i + 1}つ目のタイトル優勝者"></label></div>`).join('');
}

function renderPlayers() {
  const rounds = seededRounds(state), names = displayEntrants(rounds[editRound]);
  const showNotes = state.showNotes && view.displaySize !== 64;
  const cards = [];
  for (let i = 0; i < names.length; i += 2) {
    const pair = [i, i + 1].map(index => {
      const name = names[index];
      const winner = editRound === rounds.length - 1 ? state.champion : rounds[editRound + 1][Math.floor(index / 2)];
      const opponent = names[index % 2 ? index - 1 : index + 1];
      const selected = sameName(name, winner);
      const lost = !selected && sameName(opponent, winner);
      return `<div class="player-row"><div class="player-fields jbsui-field"><input data-player="${index}" value="${esc(name)}" maxlength="100" aria-label="選手${index + 1}">${state.showResultNotes ? `<input class="result-note" data-result-note="${index}" value="${esc(state.resultNotes?.[editRound]?.[index] || '')}" maxlength="200" placeholder="結果補足" aria-label="選手${index + 1}の結果補足">` : ''}${showNotes ? `<input class="note" data-note="${index}" value="${esc(state.notes[name] || '')}" maxlength="100" placeholder="選手補足" aria-label="選手${index + 1}の選手補足">` : ''}</div><button data-win="${index}" class="jbsui-button ${selected ? 'is-winner' : lost ? 'is-loser' : ''}" ${!name || name === 'BYE' ? 'disabled' : ''} aria-label="${esc(name || `選手${index + 1}`)}を勝者にする">${lost ? '負' : '勝'}</button></div>`;
    }).join('');
    const matchIndex = i / 2;
    const extra = state.showMatchNotes ? `<div class="match-note-field jbsui-field"><input class="match-note" data-match-note="${matchIndex}" value="${esc(state.matchNotes?.[editRound]?.[matchIndex] || '')}" placeholder="試合補足" aria-label="試合補足"></div>` : '';
    cards.push(`<div class="match-card"><div class="match-label">${names.length === 2 ? '決勝' : `${i < names.length / 2 ? '左' : '右'}ブロック　対戦${i / 2 + 1}`}</div>${pair}${extra}</div>`);
  }
  $('players-editor').innerHTML = cards.join('');
}

async function mayReplace() {
  if (!dirty) return true;
  const dialog = $('replace-dialog');
  dialog.returnValue = 'cancel'; dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'replace'), { once: true }));
}

async function importText(text, sample = false) {
  try {
    const result = importTournament(text, Number($('source-size').value), tournamentMasters);
    if (!await mayReplace()) return;
    state = result.state;
    autoFormatForSize(state.size);
    view.displaySize = initialDisplaySize(state.size);
    editRound = Math.log2(state.size / view.displaySize); dirty = !sample;
    syncControls(); note(`${state.size}枠を取り込みました。`);
  } catch (error) { note(error.message, true); }
}

$('import-source').addEventListener('click', () => importText($('source-text').value));
$('source-size').addEventListener('change', event => {
  const size = Number(event.target.value);
  syncOutputOptions(size);
  syncFormatOptions(size);
  view.displaySize = initialDisplaySize(size);
  $('output-size').value = view.displaySize;
  autoFormatForSize(size);
  $('format').value = view.format;
  preview();
});
$('new-tournament').addEventListener('click', async () => {
  if (!await mayReplace()) return;
  state = createTournament(Number($('source-size').value));
  view.displaySize = initialDisplaySize(state.size); editRound = Math.log2(state.size / view.displaySize); dirty = true;
  syncControls(); note(`${state.size}枠を作成しました。`);
});
await loadCommonTournamentMasters();
const masterSelect = $('tournament-master');
masterSelect.innerHTML = tournamentMasters.map(entry => `<option value="${esc(entry.title)}">${esc(entry.title)}</option>`).join('');
const masterToggle = $('master-toggle');
masterToggle.addEventListener('click', () => {
  masterSelect.hidden = false;
  masterSelect.focus();
});
document.addEventListener('click', event => {
  if (!event.target.closest('.title-picker')) masterSelect.hidden = true;
});
masterSelect.addEventListener('change', event => {
  const master = masterByTitle(event.target.value);
  if (!master) return;
  applyMaster(master); dirty = true;
  $('edition').value = state.edition;
  $('title').value = state.title; $('accent').value = state.accent; $('accent-swatch').style.backgroundColor = state.accent;
  masterSelect.hidden = true;
  preview();
});
for (const field of ['edition', 'title', 'champion-label', 'accent']) $(field).addEventListener('input', event => {
  if (field === 'champion-label') state.championLabel = event.target.value;
  else state[field] = event.target.value;
  if (field === 'title') {
    const master = tournamentMasters.find(entry => state.title.includes(entry.title));
    if (master) { applyMaster(master); $('title').value = state.title; $('edition').value = state.edition; $('accent').value = state.accent; $('accent-swatch').style.backgroundColor = state.accent; }
    else masterSelect.value = '';
  }
  if (field === 'edition') { ensureJbsEdition(); event.target.value = state.edition; }
  if (field === 'accent') $('accent-swatch').style.backgroundColor = event.target.value;
  dirty = true; preview();
});
$('format').addEventListener('change', event => { view.format = event.target.value; view.orientation = orientationFor(view.format); preview(); });
$('output-size').addEventListener('change', event => {
  view.displaySize = Number(event.target.value);
  editRound = Math.log2(state.size / view.displaySize);
  syncFormatOptions(view.displaySize);
  syncControls();
});
$('show-notes').addEventListener('change', event => { state.showNotes = event.target.checked; dirty = true; renderPlayers(); preview(); });
$('show-result-notes').addEventListener('change', event => { state.showResultNotes = event.target.checked; dirty = true; renderPlayers(); preview(); });
$('show-match-notes').addEventListener('change', event => { state.showMatchNotes = event.target.checked; dirty = true; renderPlayers(); preview(); });
$('show-losers-gray').addEventListener('change', event => { state.showLosersGray = event.target.checked; dirty = true; preview(); });
$('show-titles').addEventListener('change', event => { state.showTitles = event.target.checked; if (state.showTitles) state.showBottomMargin = false; dirty = true; $('titles-editor').hidden = !state.showTitles; syncControls(); });
$('show-bottom-margin').addEventListener('change', event => { state.showBottomMargin = event.target.checked; if (state.showBottomMargin) state.showTitles = false; dirty = true; $('titles-editor').hidden = true; syncControls(); });
$('show-logo').addEventListener('change', event => { state.showLogo = event.target.checked; dirty = true; preview(); });
$('show-decoration').addEventListener('change', event => { state.showDecoration = event.target.checked; dirty = true; preview(); });
$('titles-editor').addEventListener('input', event => {
  const { ti, tf } = event.target.dataset;
  if (ti === undefined) return;
  state.titles[Number(ti)][tf] = event.target.value; dirty = true; preview();
});
$('edit-round').addEventListener('change', event => { editRound = Number(event.target.value); renderPlayers(); });
$('players-editor').addEventListener('input', event => {
  const { player, note: noteIndex } = event.target.dataset;
  if (player !== undefined) {
    // Materialize inferred seeds before editing so later result invalidation works.
    state.rounds = seededRounds(state);
    renameEntry(state, editRound, Number(player), event.target.value);
    const row = event.target.closest('.player-row');
    const button = row.querySelector('[data-win]');
    const name = state.rounds[editRound][Number(player)];
    button.disabled = !name || name === 'BYE';
    button.setAttribute('aria-label', `${name || `選手${Number(player) + 1}`}を勝者にする`);
    const winner = editRound === state.rounds.length - 1 ? state.champion : state.rounds[editRound + 1][Math.floor(Number(player) / 2)];
    const selected = sameName(name, winner);
    button.classList.toggle('is-winner', selected);
    dirty = true; preview();
  } else if (noteIndex !== undefined) {
    const name = seededRounds(state)[editRound][Number(noteIndex)];
    if (!name || name === 'BYE') { note('補足を入れる前に選手名を入力してください。', true); return; }
    state.notes[name] = event.target.value; dirty = true; preview();
  } else if (event.target.dataset.matchNote !== undefined) {
    state.matchNotes[editRound][Number(event.target.dataset.matchNote)] = event.target.value; dirty = true; preview();
  } else if (event.target.dataset.resultNote !== undefined) {
    state.resultNotes[editRound][Number(event.target.dataset.resultNote)] = event.target.value; dirty = true; preview();
  }
});
$('players-editor').addEventListener('click', event => {
  const button = event.target.closest('[data-win]');
  if (!button) return;
  try {
    state.rounds = seededRounds(state);
    const index = Number(button.dataset.win);
    const name = state.rounds[editRound][index];
    const selected = editRound === state.rounds.length - 1
      ? sameName(state.champion, name)
      : sameName(state.rounds[editRound + 1][Math.floor(index / 2)], name);
    if (selected) {
      if (editRound === state.rounds.length - 1) state.champion = '';
      else editEntry(state, editRound + 1, Math.floor(index / 2), '');
    } else advance(state, editRound, index);
    dirty = true; renderPlayers(); preview();
    note(editRound === state.rounds.length - 1 ? '優勝者を反映しました。' : '次のラウンドに勝者を反映しました。');
  } catch (error) { note(error.message, true); }
});
$('save-json').addEventListener('click', () => {
  const exportedAt = new Date();
  const label = tournamentLabel(state);
  downloadBlob(new Blob([JSON.stringify({ ...state, view }, null, 2)], { type: 'application/json' }), `tournament_${safeFilename(`${label}_${formatFileTimestamp(exportedAt)}`)}.json`);
  dirty = false; note('大会データを保存しました。');
});
$('save-settings').addEventListener('click', () => {
  try {
    saveSettings(structuredClone(state), { ...view }, editRound);
    dirty = false;
    note('設定を保存しました。');
  } catch (error) { note(`設定を保存できませんでした。${error.message}`, true); }
});
$('history-load').addEventListener('click', () => { renderHistory(); $('history-dialog').showModal(); });
$('history-dialog').addEventListener('close', async () => {
  if ($('history-dialog').returnValue !== 'load') return;
  const selected = $('history-select').value;
  if (selected === '') return;
  const item = readHistory()[Number(selected)];
  if (!item || !await mayReplace()) return;
  try {
    const next = validateTournament(item.state);
    const displaySize = SIZES.includes(item.view?.displaySize) && item.view.displaySize <= next.size ? item.view.displaySize : initialDisplaySize(next.size);
    const format = displaySize === 64 ? 'a4' : item.view?.format === 'a4' && displaySize >= 32 ? 'a4' : item.view?.format === 'a5' ? 'a5' : 'hd';
    state = next;
    view = { displaySize, format, orientation: orientationFor(format) };
    editRound = Number.isInteger(item.editRound) && item.editRound >= 0 && item.editRound < state.rounds.length ? item.editRound : Math.log2(state.size / displaySize);
    dirty = false;
    syncControls();
    note('設定を呼び出しました。');
  } catch (error) { note(`設定を呼び出せませんでした。${error.message}`, true); }
});
$('open-json').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 2_000_000) throw new Error('ファイルは2MB以内にしてください。');
    const raw = JSON.parse(await file.text()), next = validateTournament(raw);
    if (!await mayReplace()) return;
    state = next;
    view = { displaySize: SIZES.includes(raw.view?.displaySize) && raw.view.displaySize <= state.size ? raw.view.displaySize : state.size, format: ['a4', 'a5', 'hd'].includes(raw.view?.format) ? raw.view.format : 'hd', orientation: raw.view?.orientation === 'portrait' ? 'portrait' : 'landscape' };
    autoFormatForSize(state.size);
    editRound = Math.log2(state.size / view.displaySize); dirty = false;
    syncControls(); note('大会データを読み込みました。');
  } catch (error) { note(`読み込めませんでした。${error.message}`, true); }
  finally { event.target.value = ''; }
});
$('export-png').addEventListener('click', async () => {
  $('export-png').disabled = true;
  try {
    // Capture an immutable snapshot so settings cannot change the filename mid-export.
    const snapshot = structuredClone(state), settings = { ...view }, savedRound = editRound;
    const blob = await exportPng(snapshot, settings);
    const exportedAt = new Date();
    const label = tournamentLabel(snapshot);
    downloadBlob(blob, `tournament_${safeFilename(`${label}_${formatFileTimestamp(exportedAt)}`)}.png`);
    saveSettings(snapshot, settings, savedRound, exportedAt);
    note('PNGを書き出しました。');
  } catch (error) { note(`PNGを書き出せませんでした。${error.message}`, true); }
  finally { $('export-png').disabled = false; }
});
window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });

autoFormatForSize(state.size);
syncControls();
