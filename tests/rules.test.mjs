import test from 'node:test';
import assert from 'node:assert/strict';
import { DECK, Table, canClaim, cardPoints, legalCards, scoreDeal, trickWinner } from '../web/rules.js';
import { decode, encode } from '../web/link.js';
import { packTable, pairingLink, unpackTable } from '../web/invitations.js';

const play = (seat, card) => ({ seat, card });
const contract = (value, multiplier = 1, seat = 0) => ({ value, multiplier, seat, suit: 'H' });
const act = (table, seat, type, data) => table.act(seat, { revision: table.revision, type, ...data });
const tableWithPlayers = () => {
  const table = new Table({ random: () => 0 });
  table.names = ['Élodie', 'Rémi', 'Chloé', 'Noé'];
  table.connected.fill(true);
  assert.ok(act(table, 0, 'start'));
  return table;
};

test('36 cards, a 157-point deck with the last-trick bonus, and Jass ranks', () => {
  assert.equal(new Set(DECK).size, 36);
  assert.equal(DECK.reduce((sum, card) => sum + cardPoints(card, 'H'), 5), 157);
  assert.equal(trickWinner([play(3, 'AH'), play(0, '9H'), play(1, 'JH'), play(2, 'KH')], 'H'), 1);
  assert.equal(trickWinner([play(0, '10S'), play(1, 'JS'), play(2, 'AD'), play(3, '9S')], 'H'), 1);
});

test('follow suit, optional overtrump, no undertrump except with only trumps, and trump jack exception', () => {
  const lead = [play(0, 'KS'), play(1, '9H')];
  assert.deepEqual(legalCards(['6H', 'JH', '9S', 'AD'], lead, 'H'), ['JH', '9S']);
  assert.deepEqual(legalCards(['6H', 'JH', 'AD'], lead, 'H'), ['JH', 'AD']);
  assert.deepEqual(legalCards(['6H', 'JH'], lead, 'H'), ['6H', 'JH']);
  assert.deepEqual(legalCards(['JH', 'AS'], [play(0, '9H')], 'H'), ['JH', 'AS']);
  assert.deepEqual(legalCards(['JH', 'AH', 'AS'], [play(0, '9H')], 'H'), ['JH', 'AH']);
});

test('scores: independent rounding, chute, double, redouble, match and bidder-specific générale', () => {
  assert.deepEqual(scoreDeal(contract(80), [85, 72], [1, 4, 3, 1]), [170, 70]);
  assert.deepEqual(scoreDeal(contract(80), [76, 81], [1, 4, 3, 1]), [0, 240]);
  assert.deepEqual(scoreDeal(contract(80, 2), [85, 72], [1, 4, 3, 1]), [320, 0]);
  assert.deepEqual(scoreDeal(contract(80, 4), [76, 81], [1, 4, 3, 1]), [0, 480]);
  assert.deepEqual(scoreDeal(contract(250), [157, 0], [4, 0, 5, 0]), [500, 0]);
  assert.deepEqual(scoreDeal(contract(250), [157, 0], [0, 0, 9, 0]), [750, 0]);
  assert.deepEqual(scoreDeal(contract(500), [157, 0], [0, 0, 9, 0]), [0, 660]);
  assert.deepEqual(scoreDeal(contract(500), [157, 0], [9, 0, 0, 0]), [1000, 0]);
  assert.deepEqual(scoreDeal(contract(80), [55, 31], [1, 2, 2, 0], false), [0, 30]);
  assert.deepEqual(scoreDeal(contract(80, 2), [55, 31], [1, 2, 2, 0], false), [0, 0]);
});

test('auction closes after four passes or after three passes following a bid', () => {
  const table = tableWithPlayers();
  assert.equal(table.turn, 1);
  assert.equal(act(table, 0, 'bid', { value: 60, suit: 'H' }), false);
  assert.equal(act(table, 1, 'bid', { value: 160, suit: 'H' }), false);
  for (const seat of [1, 2, 3, 0]) assert.ok(act(table, seat, 'pass'));
  assert.deepEqual(table.scores, [0, 0]);
  assert.equal(table.phase, 'between');
  assert.ok(act(table, 0, 'next'));
  assert.equal(table.dealer, 1);
  assert.equal(table.turn, 2);
  assert.ok(act(table, 2, 'bid', { value: 60, suit: 'H' }));
  assert.equal(act(table, 3, 'bid', { value: 60, suit: 'S' }), false);
  for (const seat of [3, 0, 1]) assert.ok(act(table, seat, 'pass'));
  assert.equal(table.phase, 'play');
  assert.equal(table.turn, 2);
  assert.ok(act(table, 3, 'double'));
  assert.ok(act(table, 0, 'redouble'));
  assert.equal(table.contract.multiplier, 4);
  assert.equal(act(table, 3, 'double'), false);
});

test('do not double a générale, impersonate another player, replay a packet, or see foreign cards', () => {
  const table = tableWithPlayers();
  assert.ok(act(table, 1, 'bid', { value: 500, suit: 'H' }));
  assert.equal(act(table, 0, 'double'), false);
  assert.equal(table.phase, 'play');
  const guest = table.view(1);
  assert.equal(guest.hand.length, 9);
  assert.deepEqual(table.view(-1).hand, []);
  const foreign = table.hands[0][0];
  assert.ok(!JSON.stringify(guest).includes('"' + foreign + '"'));
  assert.equal(act(table, 1, 'card', { card: foreign }), false);
  assert.equal(act(table, 2, 'card', { card: guest.hand[0], seat: 1 }), false);
  assert.equal(act(table, -1, 'card', { card: guest.hand[0], seat: 1 }), false);
  const packet = { type: 'card', revision: table.revision, card: guest.hand[0] };
  assert.ok(table.act(1, packet));
  assert.equal(table.act(1, packet), false);
  table.connected[2] = false;
  assert.equal(act(table, table.turn, 'card', { card: table.hands[table.turn][0] }), false);
  table.connected[2] = true;
  assert.ok(act(table, table.turn, 'card', { card: table.options(table.turn).cards[0] }));
});

test('play a full deal with legal cards; final score is written once', () => {
  const table = tableWithPlayers();
  assert.ok(act(table, 1, 'bid', { value: 60, suit: 'C' }));
  for (const seat of [2, 3, 0]) assert.ok(act(table, seat, 'pass'));
  const played = new Set();
  for (let index = 0; index < 36; index++) {
    const card = table.options(table.turn).cards[0];
    assert.ok(card);
    assert.ok(!played.has(card));
    played.add(card);
    assert.ok(act(table, table.turn, 'card', { card }));
  }
  assert.deepEqual(table.hands.map(hand => hand.length), [0, 0, 0, 0]);
  assert.equal(table.points[0] + table.points[1], 157);
  assert.equal(table.history.length, 1);
  assert.deepEqual(table.history[0].award, scoreDeal(table.contract, table.points, table.tricks));
  assert.equal(table.phase, 'between');
});

test('2000-point tie goes to the bidder and premature announcement loses', () => {
  const table = tableWithPlayers();
  assert.ok(act(table, 1, 'bid', { value: 60, suit: 'C' }));
  for (const seat of [2, 3, 0]) assert.ok(act(table, seat, 'pass'));
  assert.ok(act(table, 1, 'declare'));
  assert.equal(table.winner, 0);
  assert.equal(table.phase, 'finished');
  const tie = tableWithPlayers();
  assert.ok(act(tie, 1, 'bid', { value: 60, suit: 'C' }));
  tie.scores = [1950, 1910];
  tie.finish([80, 120], 'Donne terminée');
  assert.equal(tie.winner, 1);
});

test('malformed and mismatched manual invites are rejected before applying SDP', () => {
  assert.throws(() => decode('https://example.com/', 'offer'), /incomplet ou invalide/);
  const token = btoa(JSON.stringify({ version: 1, id: '7a3ab8b3-b8c4-453e-a813-b1c4e26c3c34', type: 'offer', sdp: 'v=0\r\n' }))
    .replace(/=+$/, '');
  assert.equal(decode(token, 'offer').type, 'offer');
  assert.throws(() => decode(token, 'answer'), /réponse/);
});

test('claiming all remaining tricks checks opposing trumps and established plain suits', () => {
  assert.equal(canClaim([['AS', '6S'], ['KS', 'AD'], ['QD', 'KD'], ['AC', '6C']], 0, 'H'), true);
  assert.equal(canClaim([['AS', '6S'], ['KS', '7S'], ['QD', 'KD'], ['AC', '6C']], 0, 'H'), false);
  assert.equal(canClaim([['AS', '6S'], ['KS', 'AD'], ['QH', 'KD'], ['AC', '6C']], 0, 'H'), false);
  const table = tableWithPlayers();
  assert.ok(act(table, 1, 'bid', { value: 500, suit: 'H' }));
  assert.ok(act(table, 1, 'claim'));
  assert.equal(table.phase, 'between');
  assert.equal(table.points[0] + table.points[1], 157);
  assert.deepEqual(table.hands.flat(), []);
});

test('a shared group link preserves the offer belonging to each distinct seat', async () => {
  const origin = 'https://example.com/coinche/';
  const invites = [1, 2, 3].map(seat => ({
    seat,
    code: encode('7a3ab8b3-b8c4-453e-a813-b1c4e26c3c3' + seat, { type: 'offer', sdp: 'v=0\r\na=candidate:' + seat }),
  }));
  const link = new URL(pairingLink(origin, 'table', await packTable(invites)));
  assert.equal(link.search, '');
  const token = new URLSearchParams(link.hash.slice(1)).get('table');
  assert.deepEqual(await unpackTable(token), invites);
  assert.deepEqual(await unpackTable(await packTable([invites[1]])), [invites[1]]);
  const repeatedSeat = await packTable([invites[0], { ...invites[1], seat: 1 }]);
  await assert.rejects(unpackTable(repeatedSeat), /Place invalide/);
  await assert.rejects(unpackTable('z'), /Lien de table invalide/);
});

test('a clickable reply works as a paste fallback and cannot be used as an offer', () => {
  const code = encode('7a3ab8b3-b8c4-453e-a813-b1c4e26c3c34', { type: 'answer', sdp: 'v=0\r\n' });
  const url = pairingLink('https://example.com/coinche/#invite=old', 'reply', code);
  assert.deepEqual(decode(url, 'answer'), decode(code, 'answer'));
  assert.throws(() => decode(url, 'offer'), /Code incomplet ou invalide/);
});
