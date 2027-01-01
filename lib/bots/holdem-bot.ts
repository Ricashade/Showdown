/**
 * Texas Hold'em bots. Everything here works from a `HoldemObservation`: only what that bot
 * can see (its own hole cards, the board, bets and stacks).
 */
import type { Card, StandardCard } from "@/types/cards";
import type { HoldemAction, Street } from "@/types/holdem";
import type { BotDifficulty } from "@/types/game";
import { createDeck } from "@/lib/cards";
import { handScore } from "@/lib/holdem-hand";
import { getHoldemLegal, type HoldemView } from "@/lib/holdem-game";

export type Position = "early" | "middle" | "late" | "blind";

/** Everything a Hold'em bot is allowed to know. No other player's hole cards. */
export interface HoldemObservation {
  myId: string;
  myHoleCards: Card[];
  communityCards: Card[];
  street: Street;
  /** Everything in the middle, including this street's bets. */
  potSize: number;
  toCall: number;
  myChips: number;
  myBet: number;
  currentBet: number;
  bigBlind: number;
  canCheck: boolean;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
  numActiveOpponents: number;
  position: Position;
  /** Bets and raises made so far on this street. */
  raisesThisStreet: number;
}

/** Build the observation from the bot's own redacted view. */
export function observeHoldem(view: HoldemView, botId: string): HoldemObservation | null {
  const me = view.players.find((p) => p.id === botId);
  const legal = getHoldemLegal(view, botId);
  if (!me?.hand || !legal.isMyTurn) return null;
  const live = view.players.filter((p) => p.inHand && !p.folded);
  return {
    myId: botId,
    myHoleCards: me.hand,
    communityCards: view.board,
    street: view.street,
    potSize: legal.pot,
    toCall: Math.max(0, view.currentBet - me.bet),
    myChips: me.chips,
    myBet: me.bet,
    currentBet: view.currentBet,
    bigBlind: view.bigBlind,
    canCheck: legal.canCheck,
    canRaise: legal.canRaise,
    minRaiseTo: legal.minRaiseTo,
    maxRaiseTo: legal.maxRaiseTo,
    numActiveOpponents: live.length - 1,
    position: positionOf(view, botId),
    raisesThisStreet: Object.values(view.lastActions).filter((a) => a.move === "bet" || a.move === "raise" || (a.move === "all_in" && (a.amount ?? 0) > view.bigBlind)).length,
  };
}

/** Seat relative to the button among players dealt in. */
function positionOf(view: HoldemView, id: string): Position {
  if (id === view.smallBlindId || id === view.bigBlindId) return "blind";
  const seats = view.players.filter((p) => p.inHand);
  const button = seats.findIndex((p) => p.id === view.buttonId);
  const me = seats.findIndex((p) => p.id === id);
  const fromButton = (me - button + seats.length) % seats.length; // 0 = button
  if (fromButton === 0 || fromButton === seats.length - 1) return "late"; // button or cutoff
  const others = seats.length - 3; // seats that aren't button or blinds
  const afterBlinds = fromButton - 2; // 1 = first to act after the big blind
  return afterBlinds <= Math.ceil(others / 2) ? "early" : "middle";
}

// ---------------------------------------------------------------------------
// Hand strength
// ---------------------------------------------------------------------------

/** Chen-style starting-hand score: AA 20, KK 16, AKs 12, 72o −1. */
export function startingHandScore(hole: Card[]): number {
  const [a, b] = hole.filter((c): c is StandardCard => c.kind === "standard").sort((x, y) => y.rank - x.rank);
  if (!a || !b) return 0;
  const points = (r: number) => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r / 2);
  if (a.rank === b.rank) return Math.max(5, points(a.rank) * 2);
  let score = points(a.rank);
  if (a.suit === b.suit) score += 2;
  const gap = a.rank - b.rank - 1;
  score -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && a.rank < 12) score += 1;
  return Math.ceil(score);
}

/**
 * Chance of winning at showdown against `numActiveOpponents` random hands: deal out the
 * rest of the board and their hole cards `iterations` times. Ties count as a share.
 */
export function estimateHoldemEquity(
  myHoleCards: Card[],
  communityCards: Card[],
  numActiveOpponents: number,
  iterations: number,
  rng: () => number = Math.random,
): number {
  const knownIds = new Set([...myHoleCards, ...communityCards].map((c) => c.id));
  const unseen = createDeck(false).filter((c) => !knownIds.has(c.id));
  const boardNeed = 5 - communityCards.length;
  let total = 0;
  for (let n = 0; n < iterations; n++) {
    const deck = unseen.slice();
    let left = deck.length;
    const draw = () => {
      const i = Math.floor(rng() * left);
      const c = deck[i];
      deck[i] = deck[--left];
      return c;
    };
    const board = communityCards.slice();
    for (let k = 0; k < boardNeed; k++) board.push(draw());
    const mine = handScore([...myHoleCards, ...board]);
    let best = true;
    let ties = 1;
    for (let o = 0; o < numActiveOpponents && best; o++) {
      const theirs = handScore([draw(), draw(), ...board]);
      if (theirs > mine) best = false;
      else if (theirs === mine) ties++;
    }
    if (best) total += 1 / ties;
  }
  return total / iterations;
}

/** What an opponent's betting says about their cards. */
interface RangeRead {
  /** Starting hands below this score are unlikely (they'd have folded before the flop). */
  minScore: number;
  /** They've put money in on this board: how often that's still a bluff (1 = no read). */
  bluffs: number;
}

/** Like `estimateHoldemEquity`, but the others hold the kind of cards their bets suggest. */
function equityAgainst(o: HoldemObservation, read: RangeRead, iterations: number, rng: () => number): number {
  const knownIds = new Set([...o.myHoleCards, ...o.communityCards].map((c) => c.id));
  const unseen = createDeck(false).filter((c) => !knownIds.has(c.id));
  const board = o.communityCards;
  const boardHas = madeCategory(board);
  let total = 0;
  for (let n = 0; n < iterations; n++) {
    const deck = unseen.slice();
    let left = deck.length;
    const draw = () => {
      const i = Math.floor(rng() * left);
      const c = deck[i];
      deck[i] = deck[--left];
      return c;
    };
    const theirs: Card[][] = [];
    for (let p = 0; p < o.numActiveOpponents; p++) {
      let hand = [draw(), draw()];
      // Deal again (a few times at most) until the cards fit the way they've played.
      for (let tries = 0; tries < 6; tries++) {
        const loose = startingHandScore(hand) < read.minScore && rng() > 0.15;
        // Only the bettor has shown strength; with several still in, that's the first seat here.
        const weak = p === 0 && read.bluffs < 1 && board.length >= 3 && madeCategory([...hand, ...board]) <= boardHas && !hasDraw(hand, board) && rng() > read.bluffs;
        if (!loose && !weak) break;
        deck[left++] = hand[0];
        deck[left++] = hand[1];
        hand = [draw(), draw()];
      }
      theirs.push(hand);
    }
    const full = board.slice();
    while (full.length < 5) full.push(draw());
    const mine = handScore([...o.myHoleCards, ...full]);
    let best = true;
    let ties = 1;
    for (const hand of theirs) {
      const score = handScore([...hand, ...full]);
      if (score > mine) best = false;
      else if (score === mine) ties++;
    }
    if (best) total += 1 / ties;
  }
  return total / iterations;
}

const hasDraw = (hole: Card[], board: Card[]) => {
  const d = drawsFor(hole, board);
  return board.length < 5 && (d.flush || d.straight);
};

/** Made-hand category with these cards: 0 = high card … 8 = straight flush. */
const madeCategory = (cards: Card[]) => Math.floor(handScore(cards) / 15 ** 5);

interface Draws {
  flush: boolean;
  straight: boolean;
}

/** Four to a flush or an open-ended straight draw that uses at least one hole card. */
function drawsFor(hole: Card[], board: Card[]): Draws {
  const all = [...hole, ...board].filter((c): c is StandardCard => c.kind === "standard");
  const holeIds = new Set(hole.map((c) => c.id));
  const flush = (["S", "H", "D", "C"] as const).some((s) => {
    const suited = all.filter((c) => c.suit === s);
    return suited.length === 4 && suited.some((c) => holeIds.has(c.id));
  });
  const ranks = new Set<number>(all.map((c) => c.rank));
  if (ranks.has(14)) ranks.add(1);
  let straight = false;
  for (let low = 1; low <= 10 && !straight; low++) {
    const run = [0, 1, 2, 3].every((k) => ranks.has(low + k));
    const open = run && low > 1 && low + 3 < 14;
    if (open && hole.some((c) => c.kind === "standard" && c.rank >= low && c.rank <= low + 3)) straight = true;
  }
  return { flush, straight };
}

// ---------------------------------------------------------------------------
// Turning intentions into legal moves
// ---------------------------------------------------------------------------

function fold(o: HoldemObservation): HoldemAction {
  return o.canCheck ? { type: "CHECK", playerId: o.myId } : { type: "FOLD", playerId: o.myId };
}
function checkOrCall(o: HoldemObservation): HoldemAction {
  return o.canCheck ? { type: "CHECK", playerId: o.myId } : { type: "CALL", playerId: o.myId };
}
/** Bet or raise so our street total is about `to`; falls back to calling if raising isn't allowed. */
function raiseTo(o: HoldemObservation, to: number): HoldemAction {
  if (!o.canRaise) return checkOrCall(o);
  const amount = Math.max(o.minRaiseTo, Math.min(o.maxRaiseTo, Math.round(to)));
  // Within a few big blinds of everything: just move in.
  if (amount >= o.maxRaiseTo || o.maxRaiseTo - amount < o.bigBlind * 2) return { type: "ALL_IN", playerId: o.myId };
  return { type: "RAISE", playerId: o.myId, to: amount };
}
/** A bet of `fraction` of the pot (on top of matching the current bet). */
const potBet = (o: HoldemObservation, fraction: number) => raiseTo(o, o.currentBet + (o.potSize + o.toCall) * fraction);

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

/** Loose and passive: calls a lot, rarely raises, never does the maths. */
function easyBot(o: HoldemObservation, rng: () => number): HoldemAction {
  if (o.street === "preflop") {
    const score = startingHandScore(o.myHoleCards);
    const massive = o.toCall > Math.max(o.myChips * 0.4, o.bigBlind * 10);
    if (massive && score < 9) return fold(o);
    if (score >= 12 && rng() < 0.15) return raiseTo(o, o.currentBet + o.bigBlind * 2);
    return checkOrCall(o);
  }
  const made = madeCategory([...o.myHoleCards, ...o.communityCards]);
  const draws = drawsFor(o.myHoleCards, o.communityCards);
  if (made >= 2) {
    if (o.canCheck) return potBet(o, 0.33);
    return rng() < 0.1 ? potBet(o, 0.5) : checkOrCall(o);
  }
  if (made >= 1 || draws.flush || draws.straight) {
    return o.toCall <= o.myChips * 0.5 ? checkOrCall(o) : fold(o);
  }
  if (o.canCheck) return checkOrCall(o);
  return o.toCall <= o.potSize * 0.25 && rng() < 0.5 ? checkOrCall(o) : fold(o);
}

/** Tight and aggressive: good starting hands, then plays the odds. */
function mediumBot(o: HoldemObservation, rng: () => number): HoldemAction {
  if (o.street === "preflop") {
    const score = startingHandScore(o.myHoleCards);
    const raised = o.currentBet > o.bigBlind;
    // One on one, waiting for good cards just gives the blinds away.
    const ease = o.numActiveOpponents === 1 ? 3 : 0;
    if (!raised) {
      if (score >= 10 - ease) return raiseTo(o, o.bigBlind * 3);
      if (score >= 7 - ease) return checkOrCall(o);
      return fold(o);
    }
    if (score >= 12) return raiseTo(o, o.currentBet * 3);
    if (score >= 9 - ease && o.toCall <= (o.myChips + o.myBet) * 0.15) return checkOrCall(o);
    return fold(o);
  }
  const equity = estimateHoldemEquity(o.myHoleCards, o.communityCards, o.numActiveOpponents, 150, rng);
  if (o.toCall === 0) {
    if (equity > 0.65) return potBet(o, 0.66);
    if (rng() < 0.15) return potBet(o, 0.5); // Continuation-bet bluff.
    return checkOrCall(o);
  }
  const potOdds = o.toCall / (o.potSize + o.toCall);
  if (equity > 0.65) return potBet(o, 0.75);
  if (equity > potOdds) return checkOrCall(o);
  return fold(o);
}

/**
 * Hard: loose, aggressive and hard to read. Opens and steals wide, re-raises light, keeps betting
 * when it's told a story, and weighs every call against the hands the betting suggests.
 */
function hardPreflop(o: HoldemObservation, rng: () => number): HoldemAction {
  const score = startingHandScore(o.myHoleCards);
  const stack = o.myChips + o.myBet;
  const headsUp = o.numActiveOpponents === 1;
  const raised = o.currentBet > o.bigBlind;

  // Short stack: push or fold, and push plenty.
  if (stack <= o.bigBlind * 10) {
    const pushAt = raised ? 9 : headsUp ? 4 : o.position === "late" ? 6 : 7;
    return score >= pushAt ? raiseTo(o, o.maxRaiseTo) : fold(o);
  }
  if (!raised) {
    const openAt: Record<Position, number> = { early: 9, middle: 7, late: 5, blind: headsUp ? 2 : 6 };
    // A little extra for everyone who has limped in.
    const limpers = Math.max(0, o.potSize / o.bigBlind - 1.5);
    const size = o.bigBlind * (2.5 + Math.min(3, limpers));
    if (score >= openAt[o.position]) return raiseTo(o, size);
    if (o.canCheck) return rng() < 0.15 ? raiseTo(o, size) : checkOrCall(o);
    // Cheap to come along with cards that flop well.
    return score >= openAt[o.position] - 2 && o.toCall <= o.bigBlind && limpers >= 1 ? checkOrCall(o) : fold(o);
  }
  const price = o.toCall / stack;
  if (o.raisesThisStreet >= 2 || price > 0.25) {
    // It's getting serious: real hands only, and the best of them go all the way.
    if (score >= 15) return raiseTo(o, price > 0.25 ? o.maxRaiseTo : o.currentBet * 2.4);
    const equity = equityAgainst(o, { minScore: 9, bluffs: 1 }, 200, rng);
    return equity > o.toCall / (o.potSize + o.toCall) + 0.03 && score >= 9 ? checkOrCall(o) : fold(o);
  }
  if (score >= 12) return rng() < 0.85 ? raiseTo(o, o.currentBet * 3) : checkOrCall(o); // Now and then, a trap.
  // Re-raise light with hands a little too weak to call, more from position.
  if (score >= 5 && rng() < HOLDEM_HARD.light[headsUp || o.position === "late" ? 0 : 1]) return raiseTo(o, o.currentBet * 3);
  const callAt = headsUp ? 5 : o.position === "late" ? 7 : o.position === "blind" ? 7 : 9;
  return score >= callAt && price <= 0.12 ? checkOrCall(o) : fold(o);
}

export const HOLDEM_HARD = {
  /** Value bets and raises. */
  betAt: 0.52,
  raiseAt: 0.7,
  /** How often a bet into it is taken to be a bluff. */
  theirBluffs: 0.35,
  /** Bluffs when checked to, one on one, by street; each extra opponent cuts them hard. */
  bluff: { flop: 0.33, turn: 0.22, river: 0.18 } as Record<Street, number>,
  bluffRaise: 0.06,
  /** Re-raises before the flop with hands a little too weak to call: in position, and not. */
  light: [0.12, 0.06],
  /** How much bigger bets get as the hand gets stronger. */
  press: 1,
};

function hardBot(o: HoldemObservation, rng: () => number): HoldemAction {
  if (o.street === "preflop") return hardPreflop(o, rng);
  const h = HOLDEM_HARD;
  const facingBet = o.toCall > 0;
  const potOdds = o.toCall / (o.potSize + o.toCall);
  // Big pots were built by good hands; a big bet, or a second one, means fewer bluffs.
  const bigPot = o.potSize / o.bigBlind / (o.numActiveOpponents + 1);
  const size = facingBet ? o.toCall / Math.max(1, o.potSize - o.toCall) : 0;
  const bluffs = facingBet ? Math.max(0.1, h.theirBluffs - 0.12 * Math.max(0, size - 0.6) - 0.15 * (o.raisesThisStreet - 1)) : 1;
  const equity = equityAgainst(o, { minScore: bigPot > 8 ? 8 : bigPot > 2 ? 6 : 3, bluffs }, 300, rng);
  const draw = hasDraw(o.myHoleCards, o.communityCards);
  const few = Math.pow(0.45, o.numActiveOpponents - 1);
  // Sizes overlap, so a big bet might be a monster or nothing at all.
  const sizing = () => 0.45 + rng() * 0.45 + (rng() < 0.6 ? h.press * Math.max(0, equity - 0.6) : 0);

  if (!facingBet) {
    if (equity > h.betAt) return rng() < 0.12 && o.street !== "river" ? checkOrCall(o) : potBet(o, equity > 0.85 && rng() < 0.3 ? 1.2 : sizing());
    if (draw && rng() < 0.6) return potBet(o, sizing());
    // Hands with no hope at showdown make the best bluffs; middling ones would rather see it.
    if (equity < 0.42 && rng() < h.bluff[o.street] * few) return potBet(o, sizing());
    return checkOrCall(o);
  }
  if (equity > h.raiseAt) return rng() < 0.15 && o.street !== "river" ? checkOrCall(o) : potBet(o, 0.6 + rng() * 0.4);
  if (o.raisesThisStreet < 2) {
    if (draw && rng() < 0.25) return potBet(o, 0.8); // Semi-bluff raise.
    if (equity < potOdds && rng() < h.bluffRaise * few) return potBet(o, 0.9);
  }
  // Draws are worth more than their raw chances when they hit and get paid.
  return equity + (draw ? 0.06 : 0) > potOdds ? checkOrCall(o) : fold(o);
}

/** Last check that the move is allowed: never fold for free, never raise when you can't. */
function legalize(o: HoldemObservation, a: HoldemAction): HoldemAction {
  if (a.type === "FOLD" && o.canCheck) return { type: "CHECK", playerId: o.myId };
  if ((a.type === "RAISE" || a.type === "ALL_IN") && !o.canRaise) {
    // Going all in to call is still fine when the call costs everything.
    if (a.type === "ALL_IN" && o.toCall > 0) return a;
    return checkOrCall(o);
  }
  return a;
}

export function getHoldemBotAction(o: HoldemObservation, difficulty: BotDifficulty, rng: () => number = Math.random): HoldemAction {
  const style = difficulty === "easy" ? easyBot : difficulty === "medium" ? mediumBot : hardBot;
  return legalize(o, style(o, rng));
}
