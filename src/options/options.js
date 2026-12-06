// Options page. Keys are write-only here: the form never shows a stored key, only
// a masked hint, and nothing in this file logs or renders a full key.

import { DEFAULT_OLLAMA_URL, loadSettings, maskKey, resolveProviderOptions, saveSettings } from '../settings.js';
import { listProviders, testConnection } from '../providers/index.js';
import { toDistillError } from '../errors.js';

const container = document.getElementById('providers');
const saveButton = document.getElementById('save');
const saveStatus = document.getElementById('save-status');

let settings;
const clearedKeys = new Set();
/** providerId -> its form controls */
const fields = new Map();

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function field(label, input, hint) {
  const wrap = el('div', { className: 'field' }, el('span', { textContent: label }), input);
  if (hint) wrap.append(hint);
  return wrap;
}

function keyPlaceholder(provider) {
  const stored = settings.keys[provider.id];
  return stored && !clearedKeys.has(provider.id) ? `Saved (${maskKey(stored)}). Paste a new key to replace it.` : 'Paste your API key';
}

function buildCard(provider) {
  const radio = el('input', { type: 'radio', name: 'provider', value: provider.id, checked: settings.provider === provider.id });
  const card = el('section', { className: 'card' }, el('div', { className: 'card-head' }, el('label', {}, radio, `Use ${provider.label}`)));

  const model = el('input', { type: 'text', placeholder: provider.defaultModel, value: settings.models[provider.id] ?? '', spellcheck: false });
  card.append(
    field('Model name', model, el('p', { className: 'hint', textContent: `Leave blank for the default (${provider.defaultModel}). Model names change over time.` })),
  );

  const controls = { radio, card, model };

  if (provider.needsKey) {
    const key = el('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: keyPlaceholder(provider) });
    const help = el('p', { className: 'hint' }, 'Free key: ', el('a', { href: provider.keyHelpUrl, target: '_blank', rel: 'noreferrer', textContent: provider.keyHelpUrl }));
    const clear = el('button', { type: 'button', textContent: 'Remove saved key', hidden: !settings.keys[provider.id] });
    clear.addEventListener('click', () => {
      clearedKeys.add(provider.id);
      clear.hidden = true;
      key.placeholder = keyPlaceholder(provider);
      markUnsaved();
    });
    card.append(field('API key', key, help), el('div', { className: 'field' }, clear));
    Object.assign(controls, { key });
  }

  if (provider.usesBaseUrl) {
    const url = el('input', { type: 'url', placeholder: DEFAULT_OLLAMA_URL, value: settings.ollamaUrl, spellcheck: false });
    card.append(
      field(
        'Ollama URL',
        url,
        el('p', { className: 'hint' }, 'Must be localhost or 127.0.0.1. If requests are rejected, start Ollama with ', el('code', { textContent: 'OLLAMA_ORIGINS=chrome-extension://*' }), ' (see the README).'),
      ),
    );
    Object.assign(controls, { url });
  }

  const result = el('span', { className: 'test-result' });
  const test = el('button', { type: 'button', textContent: 'Test connection' });
  test.addEventListener('click', () => runTest(provider, controls, test, result));
  card.append(el('div', { className: 'row' }, test, result));

  fields.set(provider.id, controls);
  for (const input of card.querySelectorAll('input')) input.addEventListener('input', markUnsaved);
  radio.addEventListener('change', refreshActive);
  return card;
}

/** Build provider options from the *current form values*, falling back to saved ones. */
function optionsFromForm(provider, controls) {
  const draft = {
    ...settings,
    models: { ...settings.models, [provider.id]: controls.model.value },
    keys: { ...settings.keys },
    ollamaUrl: controls.url?.value || settings.ollamaUrl,
  };
  const typedKey = controls.key?.value.trim();
  if (typedKey) draft.keys[provider.id] = typedKey;
  else if (clearedKeys.has(provider.id)) delete draft.keys[provider.id];
  return resolveProviderOptions(draft, provider);
}

async function runTest(provider, controls, button, result) {
  button.disabled = true;
  result.className = 'test-result';
  result.textContent = 'Testing…';
  const options = optionsFromForm(provider, controls);
  try {
    await testConnection(provider, options);
    result.className = 'test-result ok';
    result.textContent = `Connected. ${options.model} responded.`;
  } catch (err) {
    result.className = 'test-result fail';
    result.textContent = toDistillError(err).message;
  } finally {
    button.disabled = false;
  }
}

function refreshActive() {
  for (const { radio, card } of fields.values()) card.classList.toggle('active', radio.checked);
}

function markUnsaved() {
  saveStatus.className = '';
  saveStatus.textContent = '';
}

async function save() {
  const next = { ...settings, models: {}, keys: { ...settings.keys } };
  for (const provider of listProviders()) {
    const controls = fields.get(provider.id);
    const model = controls.model.value.trim();
    if (model) next.models[provider.id] = model;
    if (controls.radio.checked) next.provider = provider.id;
    if (controls.url) next.ollamaUrl = controls.url.value.trim() || DEFAULT_OLLAMA_URL;
    const typedKey = controls.key?.value.trim();
    if (typedKey) next.keys[provider.id] = typedKey;
    else if (clearedKeys.has(provider.id)) delete next.keys[provider.id];
  }
  await saveSettings(next);
  clearedKeys.clear();
  render(next);
  saveStatus.className = '';
  saveStatus.textContent = 'Saved.';
}

function render(current) {
  settings = current;
  fields.clear();
  container.replaceChildren(...listProviders().map(buildCard));
  refreshActive();
}

saveButton.addEventListener('click', () => save().catch((err) => {
  saveStatus.className = 'fail';
  saveStatus.textContent = `Could not save: ${err.message}`;
}));

loadSettings().then(render);
