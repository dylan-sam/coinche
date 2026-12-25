import { SUITS, TARGET, Table, bidLabel } from './rules.js';
import { Link } from './link.js';

const byId = id => document.getElementById(id);
const slots = new Map();
const suitGlyph = { C: '♣', D: '♦', H: '♥', S: '♠' };
const teamName = ['Équipe A', 'Équipe B'];
let table;
let mode;
let name;
let pending;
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

function resetExchange() {
  byId('exchange').hidden = true;
  byId('outgoing').hidden = true;
  byId('incoming').hidden = false;
  byId('input').value = '';
  byId('output').value = '';
}

function openExchange() {
  resetExchange();
  byId('pairing').hidden = false;
  byId('exchange').hidden = false;
  byId('input-label').textContent = mode === 'host' ? 'Collez la réponse de cette personne' : 'Collez l’invitation reçue de l’hôte';
  byId('output-label').textContent = mode === 'host' ? 'Copiez et envoyez cette invitation' : 'Copiez et renvoyez cette réponse à l’hôte';
}

function renderInvitations() {
  const invites = byId('seats');
  invites.replaceChildren();
  for (const seat of [1, 2, 3, -1]) {
    if (slots.has(seat)) continue;
    const title = seat === -1 ? 'Inviter un spectateur' : table.names[seat] ? 'Reconnecter ' + table.names[seat] : 'Inviter à la place ' + (seat + 1);
    const invite = button(title, () => inviteSeat(seat), 'quiet');
    invite.disabled = Boolean(pending);
    invites.append(invite);
    if (seat !== -1 && table.names[seat] && table.phase === 'lobby') {
      invites.append(button('Libérer cette place', () => {
        table.names[seat] = '';
        table.revision++;
        broadcast();
        renderInvitations();
      }, 'quiet'));
    }
  }
  byId('pairing').hidden = !pending && invites.childElementCount === 0;
}

// Bind the actor to the connection created for that seat. The guest cannot
// choose a seat or send its own game state. Malformed actions have no effect.
async function inviteSeat(seat) {
  if (pending || slots.has(seat)) return;
  const slot = { seat, ready: false, historyLength: 0 };
  try {
    slot.link = new Link({
      onOpen() {
        if (pending === slot) {
          pending = null;
          resetExchange();
        }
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
          if (seat >= 0) {
            table.names[seat] ||= guestName;
            table.connected[seat] = true;
            table.revision++;
          }
          status(seat < 0 ? 'Un spectateur a rejoint la table.' : table.names[seat] + ' a rejoint la table.');
          broadcast();
          return;
        }
        if (message.kind !== 'action' || !slot.ready || seat < 0) return;
        if (validAction(message) && table.act(seat, message)) broadcast();
        else slot.link.send({ kind: 'rejected', revision: table.revision });
      },
      onClose(reason) {
        if (slots.get(seat) !== slot) return;
        slots.delete(seat);
        if (pending === slot) {
          pending = null;
          resetExchange();
        }
        if (slot.ready && seat >= 0) {
          table.connected[seat] = false;
          table.revision++;
          broadcast();
        }
        renderInvitations();
        if (reason) status(reason + ' Vous pouvez créer une nouvelle invitation.', true);
      },
    });
    slots.set(seat, slot);
    pending = slot;
    openExchange();
    renderInvitations();
    status('Préparation de l’invitation…');
    const code = await slot.link.makeOffer();
    if (pending !== slot) return;
    byId('output').value = code;
    byId('outgoing').hidden = false;
    status('Envoyez l’invitation par votre messagerie, puis collez la réponse ici.');
  } catch (error) {
    slot.link?.close();
    failure(error);
  }
}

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
    byId('output').value = answer;
    byId('outgoing').hidden = false;
    byId('incoming').hidden = true;
    status('Renvoyez votre réponse à l’hôte et laissez cet onglet ouvert.');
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
  if (actions.declare) controls.append(button('Nous avons gagné', () => {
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

byId('setup-form').addEventListener('submit', event => {
  event.preventDefault();
  name = cleanName(byId('name').value);
  if (!name) {
    status('Saisissez votre prénom ou votre pseudo.', true);
    return;
  }
  mode = event.submitter?.id === 'guest' ? 'guest' : 'host';
  byId('setup').hidden = true;
  byId('leave').hidden = false;
  if (mode === 'host') {
    table = new Table({ showPoints: byId('points').checked, showLast: byId('last').checked });
    table.names[0] = name;
    table.connected[0] = true;
    renderInvitations();
    broadcast();
    status('Créez une invitation pour chaque personne. Gardez cet onglet ouvert pendant la partie.');
  } else {
    openExchange();
    status('Collez le code que l’hôte vous a envoyé.');
    byId('input').focus();
  }
});

byId('accept').addEventListener('click', async event => {
  const control = event.currentTarget;
  control.disabled = true;
  try {
    const code = byId('input').value;
    if (mode === 'host') {
      if (!pending) return;
      await pending.link.accept(code);
      byId('incoming').hidden = true;
      status('Connexion en cours…');
    } else {
      status('Préparation de votre réponse…');
      await answerInvite(code);
    }
  } catch (error) {
    failure(error);
  } finally {
    control.disabled = false;
  }
});

byId('copy').addEventListener('click', async () => {
  const output = byId('output');
  output.select();
  try {
    await navigator.clipboard.writeText(output.value);
    status('Code copié.');
  } catch {
    status('Le code est sélectionné. Copiez-le avec votre clavier ou le menu du navigateur.');
  }
});

byId('cancel-link').addEventListener('click', () => {
  if (mode === 'host') pending?.link.close();
  else {
    guestLink?.close();
    openExchange();
  }
  status('');
});

byId('leave').addEventListener('click', () => {
  const warning = mode === 'host' ? 'Quitter et fermer la table pour tout le monde ?' : 'Quitter la table ?';
  if (window.confirm(warning)) window.location.reload();
});
