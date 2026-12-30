import { loadContent, matchCards, shuffle } from './content.js';
import {
  MAX_ACTION, MAX_SAY, listCards, deleteCard, putCards, readBackup, planImport, exportCards,
} from './mycards.js';

const VERSION = '1.1.1'; // Keep the same as VERSION in sw.js.
const BEAT_MS = 900;
const BEATS = 4; // per side of the box
const SIDE_MS = BEAT_MS * BEATS;
const LOCKED_MS = SIDE_MS * 4 * 2; // two trips around the box
const PHASES = ['Breathe in', 'Hold', 'Breathe out', 'Hold'];

const root = document.getElementById('app');
let content;
let ownCards = [];
let ownCardsError = false;
let search = null; // { key, cards, index }: the shuffled result being shown
let lastShown = null;
let lastOpened = null;

// ---------- Small helpers ----------

// Strings become text nodes, never HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === false || value == null) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat().filter((child) => child != null));
  return node;
}

const button = (label, onclick, className = '', props = {}) =>
  el('button', { type: 'button', class: `btn ${className}`, onclick, ...props }, label);

const heading = (text) => el('h1', { tabindex: '-1' }, text);

const byId = (list, id) => content[list].find((item) => item.id === id);

const isInstalled = () =>
  matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function show(name, main, bar) {
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  root.replaceChildren(
    el('main', { class: `screen ${name}` }, main),
    ...(bar ? [el('nav', { class: 'bar', 'aria-label': 'Steps' }, bar)] : []),
  );
  // With very large text the controls would cover the card, so let them scroll.
  const controls = root.querySelector('.bar');
  controls?.classList.toggle('tall', controls.offsetHeight > innerHeight * 0.4);
  scrollTo(0, 0);
  root.querySelector('h1')?.focus({ preventScroll: true });
}

function ask(message, okLabel) {
  return new Promise((resolve) => {
    const dialog = el('dialog', { 'aria-labelledby': 'ask-text' },
      el('p', { id: 'ask-text' }, message),
      el('div', { class: 'row' },
        button('Cancel', () => dialog.close(), 'plain'),
        button(okLabel, () => dialog.close('ok'), 'primary')));
    dialog.addEventListener('close', () => { dialog.remove(); resolve(dialog.returnValue === 'ok'); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

// ---------- Moving between screens ----------
// Each history entry stores how many steps it is past the behavior screen, so
// Start over can go back to it and the device's back gesture matches Back.

const depth = () => history.state?.depth ?? 0;
const route = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);

function go(...parts) {
  history.pushState({ depth: depth() + 1 }, '', `#/${parts.join('/')}`);
  render();
}

function replaceWith(...parts) {
  history.replaceState({ depth: 0 }, '', `#/${parts.join('/')}`);
  render();
}

function back() {
  if (depth() > 0) history.back();
  else replaceWith(...route().slice(0, -1));
}

function startOver() {
  if (depth() > 0) history.go(-depth());
  else replaceWith();
}

const stepButtons = () => el('div', { class: 'row' },
  button('Back', back, 'plain'), button('Start over', startOver, 'plain'));

function render() {
  const [first, second, third, ...rest] = route();
  if (first === undefined) return behaviorScreen();
  if (first === 'about' && !second) return aboutScreen();
  if (first === 'my-cards') {
    if (!second) return myCardsScreen();
    if (isInstalled() && second === 'new' && !third) return formScreen();
    const card = second === 'edit' && ownCards.find((own) => own.id === third);
    if (isInstalled() && card) return formScreen(card);
    return replaceWith('my-cards');
  }
  const behavior = byId('behaviors', first);
  if (!behavior || rest.length) return replaceWith();
  if (!second) return ageScreen(behavior);
  const age = byId('ages', second);
  if (!age) return replaceWith();
  if (!third) return traitScreen(behavior, age);
  if (!behavior.traits.includes(third)) return replaceWith();
  return resultScreen(behavior, age, third);
}

// ---------- Breathe ----------

// Corners in the order they are reached: up the left side to breathe in, across
// the top to hold, down the right side to breathe out, back along the bottom.
const CORNERS = [[30, 270], [30, 30], [270, 30], [270, 270]];

function svg(tag, props, ...children) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(props)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

function breathingBox() {
  const along = (side, part) => {
    const [x1, y1] = CORNERS[side];
    const [x2, y2] = CORNERS[(side + 1) % 4];
    return [x1 + (x2 - x1) * part, y1 + (y2 - y1) * part];
  };
  const sides = CORNERS.map(([x, y]) => svg('line', { class: 'trail', x1: x, y1: y, x2: x, y2: y }));
  const beats = CORNERS.map((_, side) => Array.from({ length: BEATS }, (__, beat) => {
    const [cx, cy] = along(side, (beat + 0.5) / BEATS);
    return svg('circle', { class: 'beat', cx, cy, r: 6 });
  }));
  const dot = svg('circle', { class: 'dot', r: 14 });
  const node = svg('svg', { class: 'box', viewBox: '0 0 300 300', 'aria-hidden': 'true' },
    svg('rect', { class: 'track', x: 30, y: 30, width: 240, height: 240 }), ...sides, ...beats.flat(), dot);

  // `side` is 0 to 3 and `part` is how far along it, from 0 to 1.
  function draw(side, part, reduced) {
    sides.forEach((line, i) => {
      const drawn = i < side ? 1 : i > side ? 0 : part;
      const [x, y] = along(i, reduced ? 1 : drawn);
      line.setAttribute('x2', x);
      line.setAttribute('y2', y);
      // With reduced motion each side fades in and nothing travels.
      line.style.opacity = reduced ? drawn : Number(drawn > 0);
    });
    beats.forEach((marks, i) => marks.forEach((mark, beat) =>
      mark.classList.toggle('on', i < side || (i === side && part * BEATS >= beat + (reduced ? 0 : 0.5)))));
    const [x, y] = along(side, part);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
    dot.style.display = reduced ? 'none' : '';
  }
  return { node, draw };
}

function breathe() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const box = breathingBox();
  const step = el('p', { class: 'step', 'aria-live': 'polite' }, PHASES[0]);
  const ready = el('button', { type: 'button', class: 'ready' }, 'Tap when you’re ready');
  const started = performance.now();
  let frame;
  let done = false;

  show('breathe', [heading('Breathe…'), el('div', { class: 'stage' }, box.node, step), ready]);
  ready.disabled = true;

  function tick(now) {
    const elapsed = Math.max(0, now - started);
    const side = Math.floor(elapsed / SIDE_MS) % 4;
    box.draw(side, (elapsed % SIDE_MS) / SIDE_MS, reduced.matches);
    if (step.textContent !== PHASES[side]) step.textContent = PHASES[side];
    if (ready.disabled && elapsed >= LOCKED_MS) {
      ready.disabled = false;
      ready.classList.add('shown');
    }
    frame = requestAnimationFrame(tick);
  }
  tick(started);

  document.addEventListener('click', async function finish() {
    if (done || performance.now() - started < LOCKED_MS) return;
    done = true;
    document.removeEventListener('click', finish);
    await openApp();
    cancelAnimationFrame(frame);
  });
}

async function openApp() {
  try {
    [content] = await Promise.all([loading, loadingOwn]);
  } catch {
    loading = loadContent();
    loading.catch(() => {});
    show('message', [heading('The advice didn’t load'),
      el('p', {}, 'Check your internet connection, then try again.'),
      button('Try again', openApp, 'primary')]);
    return;
  }
  replaceWith();
  addEventListener('popstate', () => {
    if (!history.state) history.replaceState({ depth: 0 }, '');
    render();
  });
}

// ---------- Finding advice ----------

function behaviorScreen() {
  const link = (label, path) => el('a', {
    href: `#/${path}`, onclick: (event) => { event.preventDefault(); go(path); },
  }, label);
  show('behavior', [
    heading('What’s happening?'),
    el('div', { class: 'grid' }, content.behaviors.map((behavior) =>
      button(behavior.label, () => go(behavior.id), 'choice', { 'data-behavior': behavior.id }))),
    el('p', { class: 'links' }, link('My cards', 'my-cards'), link('About', 'about')),
  ]);
}

function openResult(behavior, age, trait) {
  search = null; // A tap starts a new search, so it gets a new shuffle.
  go(behavior.id, age.id, trait);
}

function ageScreen(behavior) {
  const choose = (age) => (behavior.traits.length === 1
    ? openResult(behavior, age, behavior.traits[0])
    : go(behavior.id, age.id));
  show('age', [
    el('p', { class: 'chosen' }, behavior.label),
    heading('How old?'),
    el('div', { class: 'stack' }, content.ages.map((age) =>
      button(age.label, () => choose(age), 'choice mint', { 'aria-label': `Ages ${age.label}` }))),
  ], stepButtons());
}

function traitScreen(behavior, age) {
  show('trait', [
    heading('What fits right now?'),
    // Listing from content.traits keeps "Neurotypical or not sure" first.
    el('div', { class: 'stack' }, content.traits
      .filter((trait) => behavior.traits.includes(trait.id))
      .map((trait) => button(trait.label, () => openResult(behavior, age, trait.id), 'choice mint'))),
  ], stepButtons());
}

// ---------- Result ----------

function resultScreen(behavior, age, trait) {
  const key = [behavior.id, age.id, trait].join('/');
  if (search?.key !== key) {
    const matches = matchCards([...content.cards, ...ownCards], behavior.id, age.id, trait);
    search = { key, cards: shuffle(matches, [lastShown, lastOpened]), index: 0 };
    lastOpened = search.cards[0]?.id;
  }
  const holder = el('div', { class: 'holder', 'aria-live': 'polite' });

  function showCard() {
    const card = search.cards[search.index];
    lastShown = card.id;
    holder.replaceChildren(cardView(card));
  }
  function showAnother() {
    search.index += 1;
    // Once every card has been shown, carry on with a fresh shuffle.
    if (search.index === search.cards.length) {
      search.cards = shuffle(search.cards, [lastShown]);
      search.index = 0;
    }
    showCard();
    scrollTo(0, 0);
  }

  showCard();
  show('result', [holder], [
    button('Show another', showAnother, 'primary'),
    stepButtons(),
  ]);
  onSwipe(root.querySelector('main'), showAnother);
}

function cardView(card) {
  const source = card.sourceId && byId('sources', card.sourceId);
  return el('article', { class: 'card' },
    source ? null : el('p', { class: 'mine' }, 'Mine'),
    heading(card.action),
    ...(card.say ? [el('p', { class: 'say-label' }, 'Say'), el('p', { class: 'say' }, `“${card.say}”`)] : []),
    source ? el('p', { class: 'source' }, 'From: ', outside(source.url, source.author)) : null);
}

const outside = (url, label) =>
  el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, label);

function onSwipe(area, action) {
  let start = null;
  area.addEventListener('touchstart', (event) => {
    const { clientX: x, clientY: y } = event.touches[0];
    // The screen edges belong to the device's own back gesture.
    const usable = event.touches.length === 1 && x > 30 && x < innerWidth - 30;
    start = usable ? { x, y } : null;
  }, { passive: true });
  area.addEventListener('touchend', (event) => {
    if (!start) return;
    const { clientX, clientY } = event.changedTouches[0];
    const dx = clientX - start.x;
    const dy = clientY - start.y;
    start = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) action();
  }, { passive: true });
  area.addEventListener('touchcancel', () => { start = null; });
}

// ---------- My cards ----------

async function reloadOwnCards() {
  try {
    ownCards = await listCards();
    ownCards.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    ownCardsError = false;
  } catch {
    ownCardsError = true;
  }
}

async function storeCards(cards) {
  const isFirst = ownCards.length === 0;
  await putCards(cards);
  if (isFirst) navigator.storage?.persist?.().catch(() => {});
  await reloadOwnCards();
}

function myCardsScreen(note = '') {
  const bar = button('Back', back, 'plain');
  if (!isInstalled()) {
    show('my-cards', [
      heading('My cards'),
      el('p', {}, 'You can write your own cards once Unruffle is on your Home Screen. On an iPhone or iPad:'),
      el('ol', {},
        el('li', {}, 'Open this page in Safari.'),
        el('li', {}, 'Tap the Share button. If you don’t see it, tap the More (•••) button first.'),
        el('li', {}, 'Tap Add to Home Screen, then Add. If you see Open as Web App, leave it on.'),
        el('li', {}, 'While you’re online, open Unruffle from the Home Screen.')),
    ], bar);
    return;
  }

  const status = el('p', { class: 'status', role: 'status' }, note);
  const picker = el('input', {
    type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': 'Backup file',
    onchange: async () => {
      const [file] = picker.files;
      picker.value = '';
      if (file) await importFile(file, status);
    },
  });
  const tags = (card) => ['behaviors', 'ages', 'traits'].map((list) => card[list]
    .map((id) => byId(list, id)?.label).filter(Boolean).join(', ')).join(' · ');

  show('my-cards', [
    heading('My cards'),
    ownCardsError ? el('p', { class: 'error', role: 'alert' }, 'Your cards could not be opened. Close and reopen the app to try again.') : null,
    el('div', { class: 'stack' },
      button('Add a card', () => go('my-cards', 'new'), 'primary'),
      button('Export backup', () => {
        if (!ownCards.length) { status.textContent = 'There are no cards to export yet.'; return; }
        exportCards(ownCards);
      }, 'mint'),
      button('Import backup', () => picker.click(), 'mint'),
      picker),
    status,
    el('p', { class: 'small' }, 'Your cards are saved only on this device. Removing the app can delete them, so export a backup.'),
    el('ul', { class: 'own-list' }, ownCards.map((card) => el('li', { class: 'card' },
      el('h2', {}, card.action),
      card.say ? el('p', {}, `“${card.say}”`) : null,
      el('p', { class: 'small' }, tags(card)),
      el('div', { class: 'row' },
        button('Edit', () => go('my-cards', 'edit', card.id), 'plain', { 'aria-label': `Edit ${card.action}` }),
        button('Delete', () => removeCard(card), 'plain', { 'aria-label': `Delete ${card.action}` }))))),
  ], bar);
}

async function removeCard(card) {
  if (!await ask(`Delete “${card.action}”? This can’t be undone.`, 'Delete')) return;
  try {
    await deleteCard(card.id);
  } catch {
    myCardsScreen('The card could not be deleted. Try again.');
    return;
  }
  await reloadOwnCards();
  myCardsScreen('Card deleted.');
}

async function importFile(file, status) {
  status.textContent = '';
  let plan;
  try {
    plan = planImport(readBackup(await file.text(), content), ownCards);
  } catch (error) {
    status.textContent = `${error.message} Nothing was changed.`;
    return;
  }
  if (!plan.cards.length) {
    status.textContent = 'There is nothing new in this backup.';
    return;
  }
  if (!await ask(`This backup has ${plan.added} new and ${plan.changed} changed. Import them?`, 'Import')) return;
  try {
    await storeCards(plan.cards);
  } catch {
    status.textContent = 'The cards could not be saved. Nothing was changed.';
    return;
  }
  myCardsScreen(`Imported ${plan.added} new and ${plan.changed} changed.`);
}

function formScreen(card) {
  const picked = {};
  const action = el('input', { id: 'action', type: 'text', maxlength: MAX_ACTION, autocomplete: 'off', 'aria-describedby': 'action-hint' });
  const say = el('textarea', { id: 'say', rows: 3, maxlength: MAX_SAY, 'aria-describedby': 'say-hint' });
  action.value = card?.action ?? '';
  say.value = card?.say ?? '';
  const error = el('p', { class: 'error', role: 'alert' });

  const group = (list, legend) => {
    picked[list] = new Set(card?.[list]);
    return el('fieldset', {}, el('legend', {}, legend), el('div', { class: 'tags' }, content[list].map((tag) => {
      const toggle = button(tag.label, () => {
        const on = !picked[list].has(tag.id);
        if (on) picked[list].add(tag.id); else picked[list].delete(tag.id);
        toggle.setAttribute('aria-pressed', on);
      }, 'tag', { 'aria-pressed': String(picked[list].has(tag.id)) });
      return toggle;
    })));
  };

  let saving = false;
  async function save() {
    if (saving) return;
    const missing = [
      !action.value.trim() && 'an action',
      !picked.behaviors.size && 'at least one behavior',
      !picked.ages.size && 'at least one age',
      !picked.traits.size && 'at least one characteristic',
    ].filter(Boolean);
    error.textContent = missing.length ? `Please add ${missing.join(', ')}.` : '';
    if (missing.length) {
      if (!action.value.trim()) action.focus();
      return;
    }
    saving = true;
    const now = new Date().toISOString();
    try {
      await storeCards([{
        id: card?.id ?? crypto.randomUUID(),
        action: action.value.trim(),
        say: say.value.trim(),
        behaviors: [...picked.behaviors],
        ages: [...picked.ages],
        traits: [...picked.traits],
        createdAt: card?.createdAt ?? now,
        updatedAt: now,
      }]);
    } catch {
      saving = false;
      error.textContent = 'The card could not be saved. Try again.';
      return;
    }
    back();
  }

  show('form', [
    heading(card ? 'Edit card' : 'Add a card'),
    el('label', { for: 'action' }, 'Action'), action,
    el('p', { class: 'small', id: 'action-hint' }, `Up to ${MAX_ACTION} characters`),
    el('label', { for: 'say' }, 'Words to say (optional)'), say,
    el('p', { class: 'small', id: 'say-hint' }, `Up to ${MAX_SAY} characters`),
    group('behaviors', 'Behaviors'), group('ages', 'Ages'), group('traits', 'Characteristics'),
    error,
  ], el('div', { class: 'row' }, button('Back', back, 'plain'), button('Save', save, 'primary')));
}

// ---------- About ----------

function aboutScreen() {
  show('about', [
    heading('About'),
    el('p', {}, 'The advice in Unruffle is paraphrased from the sources below. Their authors have not endorsed this app. It is not professional advice.'),
    el('h2', {}, 'Sources'),
    el('ul', { class: 'sources' }, content.sources.map((source) =>
      el('li', {}, outside(source.url, source.title), el('span', { class: 'small' }, source.author)))),
    el('p', { class: 'small' }, `Version ${VERSION}`),
  ], button('Back', back, 'plain'));
}

// ---------- Start ----------

let loading = loadContent();
loading.catch(() => {}); // openApp reports a failure after Breathe.
const loadingOwn = reloadOwnCards();
history.replaceState({ depth: 0 }, '', '#/');
breathe();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
