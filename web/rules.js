/**
 * Swiss Coinche (Jass) rules and the host's table state. The network layer
 * supplies the actor's seat. Guests can propose actions and receive a view,
 * but they never set a score, choose a deck, or submit another player's seat.
 */
export const SUITS = Object.freeze({ C: 'Trèfle', D: 'Carreau', H: 'Cœur', S: 'Pique' });
export const BIDS = Object.freeze([60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 250, 500]);
export const TARGET = 2000;

const PLAIN_RANKS = ['6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const TRUMP_RANKS = ['6', '7', '8', '10', 'Q', 'K', 'A', '9', 'J'];
const POINTS = { A: 11, K: 4, Q: 3, J: 2, 10: 10 };
export const DECK = Object.freeze(Object.keys(SUITS).flatMap(suit => PLAIN_RANKS.map(rank => rank + suit)));
const suitOf = card => card.at(-1);
const rankOf = card => card.slice(0, -1);
const teamOf = seat => seat % 2;
const roundTen = points => Math.floor((points + 5) / 10) * 10;

export function bidLabel(value) {
  return value === 250 ? 'Match' : value === 500 ? 'Générale' : String(value);
}

// Rejection sampling avoids favoring some cards when the range does not divide 2^32.
function randomIndex(length) {
  const cutoff = 2 ** 32 - (2 ** 32 % length);
  const word = new Uint32Array(1);
  do {
    globalThis.crypto.getRandomValues(word);
  } while (word[0] >= cutoff);
  return word[0] % length;
}

export function trickWinner(trick, trump) {
  const led = suitOf(trick[0].card);
  const strength = card => {
    if (suitOf(card) === trump) return 10 + TRUMP_RANKS.indexOf(rankOf(card));
    return suitOf(card) === led ? PLAIN_RANKS.indexOf(rankOf(card)) : -1;
  };
  return trick.reduce((best, play) => strength(play.card) > strength(best.card) ? play : best).seat;
}

export function cardPoints(card, trump) {
  const rank = rankOf(card);
  if (suitOf(card) === trump && rank === 'J') return 20;
  if (suitOf(card) === trump && rank === '9') return 14;
  return POINTS[rank] ?? 0;
}

export function legalCards(hand, trick, trump) {
  if (!trick.length) return [...hand];
  const led = suitOf(trick[0].card);
  const following = hand.filter(card => suitOf(card) === led);
  if (led === trump) {
    // The player may keep the trump jack if it is their only trump.
    return following.some(card => rankOf(card) !== 'J') ? following : [...hand];
  }
  const topTrump = Math.max(-1, ...trick.filter(play => suitOf(play.card) === trump)
    .map(play => TRUMP_RANKS.indexOf(rankOf(play.card))));
  const onlyTrumps = hand.every(card => suitOf(card) === trump);
  return hand.filter(card => {
    if (suitOf(card) === trump) return onlyTrumps || TRUMP_RANKS.indexOf(rankOf(card)) > topTrump;
    return suitOf(card) === led || following.length === 0;
  });
}

// At a completed deal all 9 tricks are known. In a mid-deal declaration,
// a doubled result can be awarded only when the remaining tricks cannot change it.
export function contractStatus(contract, points, tricks, completed, awarded = [0, 0]) {
  const { seat, value } = contract;
  const team = teamOf(seat);
  if (value === 500) {
    if (tricks[seat] === 9) return true;
    return tricks.some((count, other) => seat !== other && count > 0) || awarded.some(Boolean) || completed ? false : null;
  }
  if (value === 250) {
    if (tricks[team] + tricks[team + 2] + awarded[team] === 9) return true;
    return tricks[1 - team] + tricks[3 - team] + awarded[1 - team] > 0 || completed ? false : null;
  }
  if (points[team] >= value) return true;
  return completed || 157 - points[1 - team] < value ? false : null;
}

export function scoreDeal(contract, points, tricks, completed = true, awarded = [0, 0]) {
  const team = teamOf(contract.seat);
  const opponent = 1 - team;
  const result = [0, 0];
  const success = contractStatus(contract, points, tricks, completed, awarded);
  if (contract.multiplier > 1 || (completed && !success)) {
    if (success !== null) result[success ? team : opponent] = contract.value * contract.multiplier + 160;
    return result;
  }

  // At the end of a sweep, use the special trick value in place of 157.
  const trickValue = side => {
    if (tricks[side] === 9 || tricks[side + 2] === 9) return 500;
    if (tricks[side] + tricks[side + 2] + awarded[side] === 9) return 250;
    return points[side];
  };
  result[opponent] = roundTen(trickValue(opponent));
  if (success) result[team] = roundTen(contract.value + trickValue(team));
  return result;
}

// A player who puts down their hand must be able to take the rest alone.
// Any foreign trump invalidates the claim. In each remaining plain suit,
// compare the claimant's descending leads against each opponent's least
// costly follows. This allows a long suit to become established while
// accounting for the strongest cards a defender could keep to challenge it.
export function canClaim(hands, seat, trump) {
  const otherHands = hands.filter((_, index) => index !== seat);
  if (otherHands.some(hand => hand.some(card => suitOf(card) === trump))) return false;
  return Object.keys(SUITS).every(suit => {
    if (suit === trump) return true;
    const ranks = hand => hand.filter(card => suitOf(card) === suit).map(card => PLAIN_RANKS.indexOf(rankOf(card)));
    const leads = ranks(hands[seat]).sort((a, b) => b - a);
    return otherHands.every(hand => ranks(hand).sort((a, b) => a - b)
      .slice(0, leads.length).every((rank, index) => leads[index] > rank));
  });
}

export class Table {
  constructor({ showPoints = false, showLast = true, random = randomIndex } = {}) {
    this.random = random;
    this.showPoints = showPoints;
    this.showLast = showLast;
    this.phase = 'lobby';
    this.names = ['', '', '', ''];
    this.connected = [false, false, false, false];
    this.scores = [0, 0];
    this.dealer = this.random(4);
    this.handNumber = 0;
    this.revision = 0;
    this.history = [];
    this.hands = [[], [], [], []];
    this.trick = [];
    this.lastTrick = [];
    this.lastTrickNumber = 0;
    this.tricks = [0, 0, 0, 0];
    this.awarded = [0, 0];
    this.points = [0, 0];
    this.auction = [];
    this.contract = null;
    this.winner = null;
    this.turn = null;
  }

  get first() {
    // Seats increase counter-clockwise, starting with the dealer's right.
    return (this.dealer + 1) % 4;
  }

  deal() {
    const deck = [...DECK];
    for (let index = deck.length - 1; index > 0; index--) {
      const other = this.random(index + 1);
      [deck[index], deck[other]] = [deck[other], deck[index]];
    }
    this.hands = [[], [], [], []];
    for (let packet = 0; packet < 12; packet++) {
      this.hands[(this.first + packet) % 4].push(...deck.slice(packet * 3, packet * 3 + 3));
    }
    this.hands.forEach(hand => hand.sort((a, b) => suitOf(a).localeCompare(suitOf(b))
      || PLAIN_RANKS.indexOf(rankOf(a)) - PLAIN_RANKS.indexOf(rankOf(b))));
    this.trick = [];
    this.lastTrick = [];
    this.lastTrickNumber = 0;
    this.tricks = [0, 0, 0, 0];
    this.awarded = [0, 0];
    this.points = [0, 0];
    this.auction = [];
    this.contract = null;
    this.passes = 0;
    this.turn = this.first;
    this.phase = 'auction';
    this.handNumber++;
  }

  finish(award, reason, declaredWinner = null) {
    this.scores = this.scores.map((score, team) => score + award[team]);
    if (declaredWinner !== null) this.winner = declaredWinner;
    else if (this.scores.every(score => score >= TARGET)) this.winner = teamOf(this.contract.seat);
    else if (this.scores[0] >= TARGET) this.winner = 0;
    else if (this.scores[1] >= TARGET) this.winner = 1;
    this.history.push({ number: this.handNumber, contract: this.contract, award, total: [...this.scores], reason });
    this.phase = this.winner === null ? 'between' : 'finished';
    this.turn = null;
  }

  options(seat) {
    if (seat < 0 || !this.connected[seat] || this.connected.some((ready, i) => this.names[i] && !ready)) return {};
    if (this.phase === 'lobby') return { start: seat === 0 && this.connected.every(Boolean) };
    if (this.phase === 'between') return { next: seat === 0 };
    const bidding = this.phase === 'auction' && this.turn === seat;
    const firstCard = this.phase === 'play' && this.lastTrick.length === 0 && this.trick.length === 0;
    const openDouble = this.contract && this.contract.value !== 500 && (this.phase === 'auction' || firstCard);
    const declaringTeam = this.contract && teamOf(this.contract.seat) === teamOf(seat);
    return {
      pass: bidding,
      bids: bidding ? BIDS.filter(value => value > (this.contract?.value ?? 0)) : [],
      double: Boolean(openDouble && !declaringTeam && this.contract.multiplier === 1),
      redouble: Boolean(openDouble && declaringTeam && this.contract.multiplier === 2),
      cards: this.phase === 'play' && this.turn === seat ? legalCards(this.hands[seat], this.trick, this.contract.suit) : [],
      claim: this.phase === 'play' && this.turn === seat && this.trick.length === 0,
      declare: this.phase === 'play',
    };
  }

  // Only successful actions advance the revision. The same card, bid or stale
  // packet cannot be applied twice, including when transmitted on a new connection.
  act(seat, action) {
    if (!Number.isInteger(seat) || seat < 0 || seat > 3 || action?.revision !== this.revision) return false;
    const allowed = this.options(seat);
    switch (action.type) {
      case 'start':
        if (!allowed.start) return false;
        this.deal();
        break;
      case 'next':
        if (!allowed.next) return false;
        this.dealer = this.first;
        this.deal();
        break;
      case 'bid':
        if (!allowed.bids?.includes(action.value) || !Object.hasOwn(SUITS, action.suit)) return false;
        this.contract = { seat, value: action.value, suit: action.suit, multiplier: 1 };
        this.auction.push({ seat, type: 'bid', value: action.value, suit: action.suit });
        this.passes = 0;
        if (action.value === 500) {
          this.phase = 'play';
          this.turn = this.first;
        } else this.turn = (seat + 1) % 4;
        break;
      case 'pass':
        if (!allowed.pass) return false;
        this.auction.push({ seat, type: 'pass' });
        this.passes++;
        if (!this.contract && this.passes === 4) this.finish([0, 0], 'Quatre passes');
        else if (this.contract && this.passes === 3) {
          this.phase = 'play';
          this.turn = this.first;
        } else this.turn = (seat + 1) % 4;
        break;
      case 'double':
      case 'redouble':
        if (!allowed[action.type]) return false;
        this.contract = { ...this.contract, multiplier: action.type === 'double' ? 2 : 4 };
        this.auction.push({ seat, type: action.type });
        this.phase = 'play';
        this.turn = this.first;
        break;
      case 'card':
        if (!allowed.cards?.includes(action.card)) return false;
        this.play(seat, action.card);
        break;
      case 'claim':
        if (!allowed.claim) return false;
        this.claim(seat);
        break;
      case 'declare': {
        if (!allowed.declare) return false;
        const team = teamOf(seat);
        const award = scoreDeal(this.contract, this.points, this.tricks, false);
        const valid = this.scores[team] + award[team] >= TARGET;
        if (!valid) award[team] = 0;
        this.finish(award, valid ? 'Victoire annoncée' : 'Annonce de victoire échouée', valid ? team : 1 - team);
        break;
      }
      default:
        return false;
    }
    this.revision++;
    return true;
  }

  claim(seat) {
    const { suit } = this.contract;
    const succeeds = canClaim(this.hands, seat, suit);
    const team = succeeds ? teamOf(seat) : 1 - teamOf(seat);
    const remaining = this.hands[seat].length;
    const rest = this.hands.flat().reduce((sum, card) => sum + cardPoints(card, suit), 5);
    this.points[team] += rest;
    if (succeeds) this.tricks[seat] += remaining;
    else this.awarded[team] += remaining;
    // All remaining cards are now consumed. Only an individually won
    // trick can contribute to a générale, even when a team is awarded one.
    this.hands = [[], [], [], []];
    const reason = succeeds ? 'Plis restants revendiqués' : 'Revendication échouée : plis à l’autre équipe';
    this.finish(scoreDeal(this.contract, this.points, this.tricks, true, this.awarded), reason);
  }

  play(seat, card) {
    this.hands[seat] = this.hands[seat].filter(held => held !== card);
    this.trick.push({ seat, card });
    if (this.trick.length < 4) {
      this.turn = (seat + 1) % 4;
      return;
    }
    const winner = trickWinner(this.trick, this.contract.suit);
    this.tricks[winner]++;
    const finalTrick = this.tricks.reduce((sum, count) => sum + count, 0) === 9;
    this.points[teamOf(winner)] += this.trick.reduce((sum, play) => sum + cardPoints(play.card, this.contract.suit), 0)
      + (finalTrick ? 5 : 0);
    this.lastTrick = this.trick;
    this.lastTrickNumber++;
    this.lastWinner = winner;
    this.trick = [];
    this.turn = winner;
    if (finalTrick) this.finish(scoreDeal(this.contract, this.points, this.tricks), 'Donne terminée');
  }

  // Explicitly list what can cross the wire. Even spectators can see public
  // cards and scores, but no channel receives another player's unplayed cards.
  view(seat, historyFrom = 0) {
    return {
      seat, revision: this.revision, phase: this.phase, names: this.names, connected: this.connected,
      scores: this.scores, dealer: this.dealer, number: this.handNumber, turn: this.turn, winner: this.winner,
      contract: this.contract, trick: this.trick.length ? this.trick : this.lastTrick,
      lastTrick: this.showLast && this.trick.length ? this.lastTrick : [],
      lastWinner: this.lastTrick.length ? this.lastWinner : null, trickCount: this.lastTrickNumber,
      outcome: this.phase === 'between' || this.phase === 'finished' ? this.history.at(-1)?.reason : null,
      points: this.showPoints ? this.points : null, sizes: this.hands.map(hand => hand.length),
      hand: this.hands[seat] ?? [], actions: this.options(seat),
      auction: this.lastTrick.length || this.trick.some(play => play.seat === seat) ? [] : this.auction,
      historyFrom, history: this.history.slice(historyFrom),
    };
  }
}
