/**
 * Rummy bots. Everything here works from a `RummyObservation`: the bot's own hand, the table
 * melds, the discard pile, and what others have picked up. Never anyone else's hand.
 */
import type { Card, StandardCard } from "@/types/cards";
import type { BotDifficulty } from "@/types/game";
import type { Meld, RummyAction, RummySettings } from "@/types/rummy";
import { createDeck } from "@/lib/cards";
import { getRummyLegal, type RummyLegal, type RummyView } from "@/lib/rummy-engine";
import { cardPoints, findMelds, handPoints, isPlayable, layOffShape, validateMeld } from "@/lib/rummy-melds";

export interface RummyObservation {
  myId: string;
  hand: Card[];
  melds: Meld[];
  discard: Card[];
  settings: RummySettings;
  legal: RummyLegal;
  /** The card the next player last took off the discard pile, if any. */
  nextPlayerPickup: Card | null;
}

export function observeRummy(view: RummyView, botId: string): RummyObservation | null {
  const me = view.players.find((p) => p.id === botId);
  const legal = getRummyLegal(view, botId);
  if (!me?.hand || !legal.isMyTurn) return null;
  const i = view.players.findIndex((p) => p.id === botId);
  const next = view.players[(i + 1) % view.players.length];
  return { myId: botId, hand: me.hand, melds: view.melds, discard: view.discard, settings: view.settings, legal, nextPlayerPickup: view.lastPickup[next.id] ?? null };
}

/** How Hard weighs a hand. Tuned by playing thousands of rounds (see tests/bot-calibration.test.ts). */
export const RUMMY_HARD = {
  /** Worth of each card still out there that would finish a meld, against a point left in hand. */
  out: 4,
  /** Counting against a discard the table, or the next player, could use. */
  feedsTable: 1,
  feedsNext: 3,
  /** How much better a hand has to get to take a card that doesn't finish anything yet. */
  reach: 10,
};

const keyOf = (c: StandardCard) => `${c.rank}${c.suit}`;

/** Cards the bot hasn't seen anywhere: still in the stock or someone's hand. */
function unseenCards(obs: RummyObservation): Card[] {
  const seen = new Set([...obs.hand, ...obs.discard, ...obs.melds.flatMap((m) => m.cards)].flatMap((c) => (c.kind === "standard" ? [keyOf(c)] : [])));
  return createDeck(false).filter((c) => c.kind === "standard" && !seen.has(keyOf(c)));
}

/** What a hand is worth between turns: cards that would finish a meld, less the points stuck in it. */
function promise(hand: Card[], unseen: Card[], obs: RummyObservation): number {
  const loose = hand.filter((c) => c.kind === "standard");
  const outs = unseen.filter((c) => isPlayable(c, loose, [], obs.settings.aceRule)).length;
  return outs * RUMMY_HARD.out - handPoints(hand, obs.settings.variant);
}

/** The best this hand can look after throwing one card away, and which card that is. */
function bestDiscard(hand: Card[], unseen: Card[], obs: RummyObservation): { card: Card; worth: number } {
  const { settings, melds, nextPlayerPickup: want } = obs;
  const choices = hand.filter((c) => c.kind !== "joker" || hand.every((x) => x.kind === "joker"));
  const scored = choices.map((card) => {
    let worth = promise(hand.filter((c) => c !== card), unseen, obs);
    if (melds.some((m) => layOffShape(m, [card], settings.aceRule))) worth -= RUMMY_HARD.feedsTable;
    if (want?.kind === "standard" && card.kind === "standard" && (card.rank === want.rank || (card.suit === want.suit && Math.abs(card.rank - want.rank) <= 2))) worth -= RUMMY_HARD.feedsNext;
    return { card, worth };
  });
  return scored.reduce((a, b) => (b.worth > a.worth ? b : a));
}

const meldedPoints = (hand: Card[], s: RummySettings) => findMelds(hand, s.aceRule).flat().reduce((n, c) => n + cardPoints(c, s.variant), 0);

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function chooseDraw(obs: RummyObservation, difficulty: BotDifficulty, rng: () => number): RummyAction {
  const { hand, discard, settings, legal, myId: playerId } = obs;
  const top = discard.length - 1;
  const stock: RummyAction = { type: "DRAW_STOCK", playerId };
  const takeTop = legal.takeable.includes(top);

  if (difficulty === "easy" && rng() > EASY_CARE) return takeTop && rng() < 0.3 ? { type: "DRAW_DISCARD", playerId, index: top } : stock;

  if (difficulty !== "hard") {
    // Only for a card that makes a meld with what's in hand. Medium will dig down the pile for one.
    const index = (difficulty === "medium" ? legal.takeable : legal.takeable.filter((i) => i === top)).findLast((i) => isPlayable(discard[i], hand, [], settings.aceRule));
    return index === undefined ? stock : { type: "DRAW_DISCARD", playerId, index };
  }

  // Hard: weigh every card it may take by the points it turns into melds, minus the junk
  // that comes with it.
  let best: { index: number; gain: number } | null = null;
  const before = meldedPoints(hand, settings);
  for (const index of legal.takeable) {
    const taken = discard.slice(index);
    const after = [...hand, ...taken];
    const playable = isPlayable(taken[0], hand.concat(taken), obs.melds, settings.aceRule);
    if (!playable) continue;
    const melded = meldedPoints(after, settings) - before;
    const layOffs = taken.filter((c) => obs.melds.some((m) => layOffShape(m, [c], settings.aceRule))).reduce((n, c) => n + cardPoints(c, settings.variant), 0);
    const junk = taken.length > 1 ? handPoints(taken.slice(1), settings.variant) / 2 : 0;
    const gain = melded + layOffs - junk;
    if (gain > 0 && (!best || gain > best.gain)) best = { index, gain };
  }
  if (best) return { type: "DRAW_DISCARD", playerId, index: best.index };
  // Nothing to put down yet, but the top card may still set up more than a blind draw would.
  if (takeTop && settings.variant === "classic" && hand.length > 1) {
    const unseen = unseenCards(obs);
    const taken = bestDiscard([...hand, discard[top]], unseen, obs);
    if (taken.card.id !== discard[top].id && taken.worth > promise(hand, unseen, obs) + RUMMY_HARD.reach) return { type: "DRAW_DISCARD", playerId, index: top };
  }
  return stock;
}

// ---------------------------------------------------------------------------
// Melding, laying off, discarding
// ---------------------------------------------------------------------------

/** A meld or lay-off that uses the card the bot dug for. */
function playDugCard(obs: RummyObservation, id: string): RummyAction | null {
  const { hand, settings, melds, myId: playerId } = obs;
  const card = hand.find((c) => c.id === id);
  if (!card) return null;
  const meld = findMelds(hand, settings.aceRule).find((m) => m.some((c) => c.id === id));
  if (meld) return { type: "MELD", playerId, cardIds: meld.map((c) => c.id) };
  const target = melds.find((m) => layOffShape(m, [card], settings.aceRule));
  if (target) return { type: "LAY_OFF", playerId, cardIds: [id], meldId: target.id };
  const others = hand.filter((c) => c.id !== id);
  for (let i = 0; i < others.length; i++) {
    for (let j = i + 1; j < others.length; j++) {
      if (validateMeld([card, others[i], others[j]], settings.aceRule)) return { type: "MELD", playerId, cardIds: [id, others[i].id, others[j].id] };
    }
  }
  return null;
}

/** Cards that work with another card in hand: pairs, and same-suit cards one or two apart. */
function connected(card: Card, hand: Card[]): boolean {
  if (card.kind === "joker") return true;
  return hand.some((o) => o.id !== card.id && o.kind === "standard" && (o.rank === card.rank || (o.suit === card.suit && Math.abs(o.rank - card.rank) <= 2)));
}

function chooseDiscard(obs: RummyObservation, difficulty: BotDifficulty, rng: () => number): Card {
  const { hand, settings } = obs;
  if (difficulty === "hard") return bestDiscard(hand, unseenCards(obs), obs).card;
  const candidates = hand.filter((c) => c.kind !== "joker" || hand.every((x) => x.kind === "joker"));
  const loose = candidates.filter((c) => !connected(c, hand));
  // Easy knows to keep pairs together, most of the time.
  if (difficulty === "easy") {
    const from = loose.length && rng() < EASY_CARE ? loose : candidates;
    return from[Math.floor(rng() * from.length)];
  }
  // Medium throws away the most points it can without breaking up a near-meld.
  const points = (c: Card) => cardPoints(c, settings.variant);
  return (loose.length ? loose : candidates).reduce((best, c) => (points(c) > points(best) ? c : best));
}

/** How often Easy keeps its near-melds together, and notices a card it could lay off. */
const EASY_CARE = 0.8;

export function getRummyBotAction(obs: RummyObservation, difficulty: BotDifficulty, rng: () => number = Math.random): RummyAction | null {
  const { legal, hand, settings, melds, myId: playerId } = obs;
  if (legal.mustDraw) return chooseDraw(obs, difficulty, rng);
  if (!legal.canPlay) return null;

  if (legal.mustPlayId) {
    const play = playDugCard(obs, legal.mustPlayId);
    if (play) return play;
  }
  // Put melds down as soon as they're there.
  const meld = findMelds(hand, settings.aceRule)[0];
  if (meld) return { type: "MELD", playerId, cardIds: meld.map((c) => c.id) };
  // Easy often forgets to look at the table.
  if (difficulty !== "easy" || rng() < EASY_CARE) {
    for (const c of hand) {
      const target = melds.find((m) => layOffShape(m, [c], settings.aceRule));
      if (target) return { type: "LAY_OFF", playerId, cardIds: [c.id], meldId: target.id };
    }
  }
  return { type: "DISCARD", playerId, cardId: chooseDiscard(obs, difficulty, rng).id };
}
