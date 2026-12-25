import { SUITS, TARGET, Table, bidLabel } from './rules.js';
import { Link, decode } from './link.js';
import { packTable, pairingLink, unpackTable } from './invitations.js';

const byId = id => document.getElementById(id);
const slots = new Map();
const responseFields = Array.from(byId('responses').querySelectorAll('input'));
const suitGlyph = { C: '♣', D: '♦', H: '♥', S: '♠' };
const teamName = ['Équipe A', 'Équipe B'];
let table;
let mode;
let name;
let pending;
let entryOffers;
let replyRequest;
let replyTimer;
let pairingChannel;

// A reply page contacts only tabs belonging to this app and browser profile.
try {
  pairingChannel = new BroadcastChannel('coinche-replies:' + location.pathname.replace(/index\.html$/, ''));
} catch {
  // The reply page keeps its manual fallback when tab messaging is unavailable.
}
let guestLink;
let tableView;
let historyLength = 0;

function status(text, error = false) {
  byId('status').textContent = text;
  byId('status').dataset.error = error;
}

function failure(error) {
  // DOMException messages can contain the implementation's SDP details.
  status(error instanceof DOMException ? 'Le navigateur a refusé la connexion. Créez une nouvelle invitation.' : error.message, true);
}

function button(label, handler, style = '') {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.className = style;
  element.addEventListener('click', handler);
  return element;
}

function cleanName(value) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, 24) : '';
}

function validAction(message) {
  return Number.isSafeInteger(message.revision) && typeof message.type === 'string'
    && (message.type !== 'bid' || (typeof message.suit === 'string' && Number.isInteger(message.value)))
    && (message.type !== 'card' || typeof message.card === 'string');
}

function responseError(field, message = '') {
  const hint = byId(field.getAttribute('aria-describedby'));
  hint.textContent = message;
  hint.hidden = !message;
  if (message) field.setAttribute('aria-invalid', 'true');
  else field.removeAttribute('aria-invalid');
}

function resetExchange() {
  byId('exchange').hidden = true;
  byId('outgoing').hidden = true;
  byId('responses').hidden = true;
  byId('responses').reset();
  responseFields.forEach(field => responseError(field));
  byId('incoming').hidden = mode === 'host';
  byId('incoming').open = false;
  byId('input').value = '';
  byId('output').value = '';
}

function openExchange() {
  resetExchange();
  byId('pairing').hidden = false;
  byId('exchange').hidden = false;
  byId('output-label').textContent = mode === 'host' ? 'Lien d’invitation à envoyer' : 'Lien de réponse à renvoyer';
}

function renderInvitations() {
  const controls = byId('seats');
  controls.replaceChildren();
  const available = [1, 2, 3].filter(seat => !slots.has(seat));
  if (available.length && !pending) {
    controls.append(button('Créer un lien de groupe', () => inviteSeats(available)));
  }
  byId('pairing').hidden = !pending && controls.childElementCount === 0;
}

function finishInviteBatch() {
  if (pending && pending.slots.every(slot => slot.ready || slot.link.closed)) {
    pending = null;
    resetExchange();
  }
  renderInvitations();
}

// Bind the actor to the connection created for that seat. Choosing a place
// selects one specific offer. Game messages cannot switch the assigned seat.
function makeSlot(seat) {
  const slot = { seat, ready: false, historyLength: 0 };
  slot.link = new Link({
    onOpen() {
      renderInvitations();
    },
    onMessage(message) {
      if (message.kind === 'hello' && !slot.ready) {
        const guestName = cleanName(message.name);
        if (!guestName) {
          slot.link.close('Nom de joueur invalide.');
          return;
        }
        slot.ready = true;
        table.names[seat] ||= guestName;
        table.connected[seat] = true;
        table.revision++;
        status(table.names[seat] + ' a rejoint la table.');
        broadcast();
        finishInviteBatch();
        return;
      }
      if (message.kind !== 'action' || !slot.ready) return;
      if (validAction(message) && table.act(seat, message)) broadcast();
      else slot.link.send({ kind: 'rejected', revision: table.revision });
    },
    onClose(reason) {
      if (slots.get(seat) !== slot) return;
      slots.delete(seat);
      if (slot.ready) {
        table.connected[seat] = false;
        // In the lobby, another guest may use the seat. During a game,
        // preserve the player's name so the table can resume after reconnecting.
        if (table.phase === 'lobby') table.names[seat] = '';
        table.revision++;
        broadcast();
      }
      finishInviteBatch();
      if (reason) status(reason + ' Vous pouvez créer une nouvelle invitation.', true);
    },
  });
  slots.set(seat, slot);
  return slot;
}

async function inviteSeats(seats) {
  if (pending || seats.some(seat => slots.has(seat))) return;
  const batch = { slots: [] };
  pending = batch;
  openExchange();
  status('Préparation de l’invitation…');
  try {
    for (const seat of seats) batch.slots.push(makeSlot(seat));
    renderInvitations();
    const offers = await Promise.all(batch.slots.map(async slot => ({ seat: slot.seat, code: await slot.link.makeOffer() })));
    const url = pairingLink(location.href, 'table', await packTable(offers));
    if (pending !== batch) return;
    byId('output').value = url;
    byId('outgoing').hidden = false;
    byId('responses').hidden = false;
    status('Envoyez le lien au groupe, puis collez les réponses reçues.');
  } catch (error) {
    if (pending !== batch) return;
    batch.slots.forEach(slot => slot.link.close());
    finishInviteBatch();
    failure(error);
  }
}

async function acceptReply(code) {
  const reply = decode(code, 'answer');
  const slot = [...slots.values()].find(candidate => candidate.link.id === reply.id);
  if (!slot) throw new Error('Cette réponse ne correspond à aucune invitation ouverte.');
  if (slot.accepting) {
    if (slot.answerSdp !== reply.sdp) throw new Error('Deux invités ont choisi la même place.');
    return slot.accepting;
  }
  slot.answerSdp = reply.sdp;
  // A second click can arrive through the same tab and BroadcastChannel.
  // Reuse the original operation so only one answer can bind to this seat.
  slot.accepting = slot.link.accept(code);
  try {
    await slot.accepting;
    if (!slot.ready) status('Connexion en cours…');
  } catch (error) {
    slot.accepting = null;
    throw error;
  }
}

function sendReplyToHost() {
  const code = byId('reply-code').value;
  clearTimeout(replyTimer);
  byId('reply-fallback').hidden = Boolean(pairingChannel);
  if (!pairingChannel) {
    byId('reply-status').textContent = 'Copiez la réponse dans l’onglet qui héberge la table.';
    return;
  }
  replyRequest = crypto.randomUUID();
  byId('reply-status').textContent = 'Recherche de l’onglet qui héberge la table…';
  pairingChannel.postMessage({ kind: 'reply', request: replyRequest, code });
  replyTimer = setTimeout(() => {
    byId('reply-status').textContent = 'Table introuvable. Ouvrez ce lien dans le navigateur qui héberge la table, ou collez la réponse dans l’onglet de jeu.';
    byId('reply-fallback').hidden = false;
  }, 2500);
}

async function showGroupSeats(token) {
  entryOffers = await unpackTable(token);
  const placeholder = new Option('Choisir une place', '', true, true);
  placeholder.disabled = true;
  byId('seat').required = true;
  byId('seat').replaceChildren(placeholder, ...entryOffers.map(({ seat }) => new Option('Place ' + (seat + 1) + ' · ' + teamName[seat % 2], seat)));
  byId('seat-choice').hidden = false;
  byId('host').hidden = true;
  byId('host-settings').hidden = true;
  byId('guest').textContent = 'Créer ma réponse';
  byId('setup').hidden = false;
  resetExchange();
  byId('pairing').hidden = true;
  status('Choisissez votre place à la table.');
  byId('seat').focus();
}

async function readEntryLink() {
  const parameters = new URLSearchParams(location.hash.slice(1));
  if (!['reply', 'table', 'invite'].some(key => parameters.has(key))) return;
  // Fragments stay out of HTTP requests. Remove the used token from this
  // tab's address bar as well, so it won't be copied into another chat.
  history.replaceState(null, '', location.pathname + location.search);
  try {
    if (parameters.has('reply')) {
      const code = parameters.get('reply');
      decode(code, 'answer');
      if (mode === 'host') {
        await acceptReply(code);
      } else if (!mode || mode === 'reply') {
        mode = 'reply';
        byId('setup').hidden = true;
        byId('reply-page').hidden = false;
        byId('reply-code').value = code;
        sendReplyToHost();
      }
      return;
    }
    if (mode) return;
    if (parameters.has('table')) {
      await showGroupSeats(parameters.get('table'));
      return;
    }
    const code = parameters.get('invite');
    decode(code, 'offer');
    entryOffers = [{ code }];
    byId('host').hidden = true;
    byId('host-settings').hidden = true;
    byId('guest').textContent = 'Créer ma réponse';
    status('Saisissez votre nom pour rejoindre cette table.');
    byId('name').focus();
  } catch (error) {
    failure(error);
  }
}

pairingChannel?.addEventListener('message', async ({ data }) => {
  if (mode === 'host' && data?.kind === 'reply' && typeof data.request === 'string') {
    // Only the tab holding the matching live offer can acknowledge a reply.
    try {
      const reply = decode(data.code, 'answer');
      if (![...slots.values()].some(slot => slot.link.id === reply.id)) return;
      await acceptReply(data.code);
      pairingChannel.postMessage({ kind: 'accepted', request: data.request });
    } catch (error) {
      failure(error);
      pairingChannel.postMessage({ kind: 'refused', request: data.request });
    }
  } else if (mode === 'reply' && data?.kind === 'refused' && data.request === replyRequest) {
    clearTimeout(replyTimer);
    byId('reply-status').textContent = 'Réponse refusée. Vérifiez que votre invité a choisi une place libre ou créez une nouvelle invitation.';
    byId('reply-fallback').hidden = false;
  } else if (mode === 'reply' && data?.kind === 'accepted' && data.request === replyRequest) {
    clearTimeout(replyTimer);
    byId('reply-status').textContent = 'Réponse transmise. Revenez à l’onglet de la table.';
    byId('reply-fallback').hidden = true;
  }
});

async function answerInvite(code) {
  const link = new Link({
    onOpen() {
      if (guestLink !== link) return;
      link.send({ kind: 'hello', name });
      resetExchange();
      byId('pairing').hidden = true;
      status('Connecté à la table.');
    },
    onMessage(message) {
      if (guestLink !== link) return;
      if (message.kind === 'view' && message.view?.revision >= (tableView?.revision ?? -1)) {
        render(message.view);
      } else if (message.kind === 'rejected') {
        status('Action refusée. Vérifiez la donne et le joueur à la main.', true);
        if (tableView) render(tableView);
      }
    },
    onClose(reason) {
      if (guestLink !== link) return;
      guestLink = null;
      byId('game').hidden = true;
      document.body.classList.remove('in-session', 'move-invitations');
      tableView = null;
      historyLength = 0;
      byId('history-rows').replaceChildren();
      openExchange();
      if (reason) status(reason + ' Demandez une nouvelle invitation à l’hôte.', true);
    },
  });
  guestLink = link;
  try {
    const answer = await link.makeAnswer(code);
    if (guestLink !== link) return;
    byId('output').value = pairingLink(location.href, 'reply', answer);
    byId('outgoing').hidden = false;
    byId('incoming').hidden = true;
    status('Envoyez le lien de réponse à l’hôte et laissez cet onglet ouvert.');
  } catch (error) {
    link.close();
    throw error;
  }
}

function broadcast() {
  render(table.view(0, historyLength));
  for (const slot of [...slots.values()]) {
    if (!slot.ready) continue;
    const view = table.view(slot.seat, slot.historyLength);
    if (slot.link.send({ kind: 'view', view })) slot.historyLength = table.history.length;
  }
}

function submit(type, params = {}) {
  const action = { kind: 'action', type, revision: tableView.revision, ...params };
  if (mode === 'host') {
    if (table.act(0, action)) {
      status('');
      broadcast();
    }
    return;
  }
  if (!guestLink?.send(action)) status('La connexion à l’hôte est interrompue.', true);
}

function contractLabel(contract, names) {
  if (!contract) return 'Sans contrat';
  const multiplier = contract.multiplier === 2 ? ' · coinché' : contract.multiplier === 4 ? ' · surcoinché' : '';
  return names[contract.seat] + ' · ' + bidLabel(contract.value) + ' ' + suitGlyph[contract.suit] + multiplier;
}

function cardImage(card) {
  const image = document.createElement('img');
  image.className = 'card';
  // The published tree includes the original Godot card artwork at this path.
  image.src = './assets/cards/' + card + '.png';
  const rank = card.slice(0, -1);
  const ranks = { A: 'As', K: 'Roi', Q: 'Dame', J: 'Valet' };
  image.alt = (ranks[rank] ?? rank) + ' · ' + SUITS[card.at(-1)];
  image.draggable = false;
  return image;
}

function drawTrick(container, trick, names) {
  container.replaceChildren(...trick.map(({ seat, card }) => {
    const figure = document.createElement('figure');
    figure.className = 'played';
    const caption = document.createElement('figcaption');
    caption.textContent = names[seat];
    figure.append(cardImage(card), caption);
    return figure;
  }));
}

function selection(items, label) {
  const select = document.createElement('select');
  select.setAttribute('aria-label', label);
  for (const [value, text] of items) select.add(new Option(text, value));
  return select;
}

function drawActions(view) {
  const controls = byId('controls');
  controls.replaceChildren();
  const actions = view.actions;
  if (actions.start) controls.append(button('Commencer la partie', () => submit('start')));
  if (actions.next) controls.append(button('Donne suivante', () => submit('next')));
  if (actions.bids?.length) {
    const value = selection(actions.bids.map(amount => [amount, bidLabel(amount)]), 'Montant de l’enchère');
    const suit = selection(Object.entries(SUITS), 'Couleur d’atout');
    controls.append(value, suit, button('Annoncer', () => submit('bid', { value: Number(value.value), suit: suit.value })));
  }
  if (actions.pass) controls.append(button('Je passe', () => submit('pass'), 'quiet'));
  if (actions.double) controls.append(button('Je coinche', () => submit('double'), 'quiet'));
  if (actions.redouble) controls.append(button('Je surcoinche', () => submit('redouble'), 'quiet'));
  if (actions.claim) controls.append(button('Réclamer les plis restants', () => {
    if (window.confirm('Poser votre jeu ? Si un autre joueur peut battre votre main, l’autre équipe reçoit les plis restants.')) submit('claim');
  }, 'quiet'));
  if (actions.declare) controls.append(button('Nous avons atteint 2000', () => {
    if (window.confirm('Confirmer l’annonce de victoire ? Une annonce prématurée fait perdre la partie.')) submit('declare');
  }, 'quiet'));
  controls.hidden = !controls.childElementCount;
}

function drawHand(view) {
  const hand = byId('hand');
  hand.replaceChildren(...view.hand.map(card => {
    const control = button('', () => submit('card', { card }));
    const image = cardImage(card);
    control.append(image);
    control.setAttribute('aria-label', image.alt);
    control.disabled = !view.actions.cards?.includes(card);
    return control;
  }));
  byId('hand-panel').hidden = !view.hand.length || (view.phase !== 'auction' && view.phase !== 'play');
}

function appendHistory(view) {
  const body = byId('history-rows');
  for (const entry of view.history) {
    const row = body.insertRow(0);
    row.insertCell().textContent = entry.number;
    const label = entry.contract ? contractLabel(entry.contract, view.names) : entry.reason;
    row.insertCell().textContent = label;
    row.title = entry.reason;
    for (let team = 0; team < 2; team++) row.insertCell().textContent = entry.total[team] + ' (+' + entry.award[team] + ')';
  }
  historyLength = view.historyFrom + view.history.length;
  byId('history').hidden = !historyLength;
}

function render(view) {
  if (view.historyFrom === historyLength) appendHistory(view);
  const changed = tableView?.revision !== view.revision;
  if (tableView?.phase === 'lobby' && view.phase === 'auction' && byId('status').dataset.error !== 'true') status('');
  tableView = view;
  byId('game').hidden = false;
  const phases = { lobby: 'Table ouverte', auction: 'Enchères', play: 'Jeu de la carte', between: 'Fin de la donne', finished: 'Fin de la partie' };
  byId('phase').textContent = view.number ? phases[view.phase] + ' · Donne ' + view.number : phases[view.phase];
  byId('contract').textContent = view.number ? contractLabel(view.contract, view.names) : 'Les places opposées forment une équipe.';
  const paused = view.phase !== 'lobby' && view.phase !== 'finished' && view.connected.includes(false);
  document.body.classList.toggle('in-session', view.phase !== 'lobby');
  document.body.classList.toggle('move-invitations', view.phase !== 'lobby' && !paused);
  byId('turn').textContent = paused ? 'Partie en pause · joueur déconnecté' : view.winner !== null ? 'Victoire · ' + teamName[view.winner]
    : view.turn !== null ? (view.turn === view.seat ? 'À vous de jouer' : 'À ' + view.names[view.turn] + ' de jouer')
    : view.phase === 'lobby' ? 'En attente de quatre joueurs' : '';
  byId('players').replaceChildren(...view.names.map((player, seat) => {
    const item = document.createElement('li');
    item.classList.toggle('current', seat === view.turn);
    item.textContent = (player || 'Place ' + (seat + 1)) + ' · ' + teamName[seat % 2]
      + (seat === view.seat ? ' · Vous' : '') + (seat === view.dealer && view.number ? ' · Donneur' : '')
      + (player && !view.connected[seat] ? ' · Déconnecté' : '');
    return item;
  }));
  byId('scoreboard').replaceChildren(...view.scores.map((score, team) => {
    const tile = document.createElement('div');
    const number = document.createElement('strong');
    number.textContent = score + ' / ' + TARGET;
    tile.append(teamName[team], number);
    if (view.points && (view.phase === 'auction' || view.phase === 'play')) tile.append(view.points[team] + ' points dans les plis');
    return tile;
  }));
  if (changed || view.trick.length) drawTrick(byId('trick'), view.trick, view.names);
  byId('trick-result').textContent = view.outcome ?? (view.lastWinner === null ? '' : 'Pli ' + view.trickCount + ' remporté par ' + view.names[view.lastWinner]);
  byId('last-trick').hidden = !view.lastTrick.length;
  drawTrick(byId('last-cards'), view.lastTrick, view.names);
  byId('auction').hidden = !view.auction.length;
  if (!view.auction.length) byId('auction').open = false;
  byId('bids-log').replaceChildren(...view.auction.map(entry => {
    const item = document.createElement('li');
    const labels = { pass: 'passe', double: 'coinche', redouble: 'surcoinche' };
    item.textContent = view.names[entry.seat] + ' · ' + (entry.type === 'bid' ? bidLabel(entry.value) + ' ' + SUITS[entry.suit] : labels[entry.type]);
    return item;
  }));
  drawHand(view);
  drawActions(view);
}

async function respond(code) {
  if (guestLink) return;
  status('Préparation de votre lien de réponse…');
  try {
    await answerInvite(code);
  } catch (error) {
    byId('incoming').open = true;
    failure(error);
  }
}

byId('setup-form').addEventListener('submit', event => {
  event.preventDefault();
  name = cleanName(byId('name').value);
  if (!name) {
    status('Saisissez votre prénom ou votre pseudo.', true);
    return;
  }
  const chosenOffer = entryOffers?.find(({ seat }) => !seat || seat === Number(byId('seat').value));
  if (entryOffers && !chosenOffer) {
    status('Choisissez votre place à la table.', true);
    return;
  }
  mode = chosenOffer || event.submitter?.id === 'guest' ? 'guest' : 'host';
  byId('setup').hidden = true;
  byId('leave').hidden = false;
  if (mode === 'host') {
    table = new Table({ showPoints: byId('points').checked, showLast: byId('last').checked });
    table.names[0] = name;
    table.connected[0] = true;
    renderInvitations();
    broadcast();
    status('Partagez un lien de groupe et gardez cet onglet ouvert pendant la partie.');
  } else {
    openExchange();
    if (chosenOffer) {
      void respond(chosenOffer.code);
    } else {
      byId('incoming').open = true;
      status('Collez le code ou le lien d’invitation de l’hôte.');
      byId('input').focus();
    }
  }
});

byId('accept').addEventListener('click', async event => {
  const control = event.currentTarget;
  control.disabled = true;
  try {
    const code = byId('input').value.trim();
    const tableToken = /^https?:\/\//i.test(code)
      ? new URLSearchParams(new URL(code).hash.slice(1)).get('table')
      : null;
    if (tableToken) await showGroupSeats(tableToken);
    else await respond(code);
  } catch (error) {
    failure(error);
  } finally {
    control.disabled = false;
  }
});

byId('responses').addEventListener('submit', async event => {
  event.preventDefault();
  const batch = pending;
  const entries = responseFields.map(field => ({ field, code: field.value.trim() })).filter(({ code }) => code);
  if (!batch || !entries.length) {
    status('Collez au moins un lien de réponse.');
    return;
  }
  const submitButton = byId('submit-responses');
  submitButton.disabled = true;
  entries.forEach(({ field }) => responseError(field));
  try {
    // Each response carries its offer ID. Validate fields independently so
    // a mistyped link cannot prevent the other invited players from joining.
    const results = await Promise.allSettled(entries.map(({ code }) => acceptReply(code)));
    if (pending !== batch) return;
    let rejected = false;
    for (const [index, result] of results.entries()) {
      const { field, code } = entries[index];
      if (field.value.trim() !== code) continue;
      if (result.status === 'fulfilled') {
        field.value = '';
      } else {
        rejected = true;
        const message = result.reason instanceof DOMException
          ? 'Le navigateur a refusé la connexion. Créez une nouvelle invitation.'
          : result.reason.message;
        responseError(field, message);
      }
    }
    if (rejected) status('Vérifiez les liens signalés. Les autres réponses ont été traitées.', true);
  } finally {
    submitButton.disabled = false;
  }
});

responseFields.forEach(field => field.addEventListener('input', () => responseError(field)));

async function copyValue(field, report) {
  field.select();
  try {
    await navigator.clipboard.writeText(field.value);
    report('Copié.');
  } catch {
    report('Texte sélectionné. Copiez-le avec votre clavier ou le menu du navigateur.');
  }
}

byId('copy').addEventListener('click', () => copyValue(byId('output'), status));
byId('copy-reply').addEventListener('click', () => copyValue(byId('reply-code'), text => {
  byId('reply-status').textContent = text;
}));
byId('retry-reply').addEventListener('click', sendReplyToHost);

byId('cancel-link').addEventListener('click', () => {
  if (mode === 'host') {
    for (const slot of pending?.slots ?? []) if (!slot.ready) slot.link.close();
  } else {
    guestLink?.close();
    openExchange();
    byId('incoming').open = true;
  }
  status('');
});

window.addEventListener('hashchange', readEntryLink);
void readEntryLink();

byId('leave').addEventListener('click', () => {
  const warning = mode === 'host' ? 'Quitter et fermer la table pour tout le monde ?' : 'Quitter la table ?';
  if (window.confirm(warning)) window.location.reload();
});
