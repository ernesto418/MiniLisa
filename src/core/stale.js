// Remembered folders that stopped answering: they are forgotten, and the person is told and asked to choose them again.
import { kvDel } from '../storage/kv.js';
import { $ } from '../ui/dom.js';
import { S } from './state.js';

const LABEL = { notes: 'Notes folder', models: 'Models folder', other: 'Remembered notes folder' };
const shown = []; // [{ kind, name }] listed in the open dialog

async function forgetNotesFolder(handle) {
  await kvDel('notesDir').catch(() => {});
  $('#btnResume').hidden = true;
  reportForgotten('notes', [handle?.name]);
}

async function forgetModelsFolder(handle) {
  await kvDel('modelsDir').catch(() => {});
  if (S.modelsDir === handle) { S.modelsDir = null; S.models = null; }
  reportForgotten('models', [handle?.name]);
}

// kind: notes | models | other (a notes folder whose index location was remembered)
function reportForgotten(kind, names) {
  for (const name of names) if (!shown.some((x) => x.kind === kind && x.name === name)) shown.push({ kind, name });
  render();
  open();
}

// never on top of another dialog: wait until it closes
function open() {
  const dlg = $('#dlgStale');
  if (dlg.open || !shown.length) return;
  const other = document.querySelector('dialog[open]');
  if (other) { other.addEventListener('close', open, { once: true }); return; }
  dlg.showModal();
}

function render() {
  const list = $('#dlgStaleList');
  list.replaceChildren(...shown.map(({ kind, name }) => {
    const li = document.createElement('li');
    const b = document.createElement('b'); b.textContent = `"${name || '?'}"`;
    li.append(`${LABEL[kind]}: `, b);
    return li;
  }));
  $('#dlgStaleNotes').hidden = !shown.some((x) => x.kind === 'notes') || !!S.dir;
  $('#dlgStaleModels').hidden = !shown.some((x) => x.kind === 'models');
}

// the choose* functions are passed in to keep this module free of an import cycle with folders.js
function bindStaleDialog({ chooseNotesFolder, chooseModelsFolder }) {
  const dlg = $('#dlgStale');
  dlg.addEventListener('close', () => { shown.length = 0; });
  $('#dlgStaleClose').onclick = () => dlg.close();
  $('#dlgStaleNotes').onclick = () => { dlg.close(); chooseNotesFolder(); };
  $('#dlgStaleModels').onclick = () => { dlg.close(); chooseModelsFolder(); };
}

export { forgetNotesFolder, forgetModelsFolder, reportForgotten, bindStaleDialog };
