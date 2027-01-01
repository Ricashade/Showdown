/**
 * BS Poker bots. Everything here works from a `BsObservation`: only what that bot can see.
 */
import type { Card, Rank, StandardCard, Suit } from "@/types/cards";
import type { Bid, BidEntry, BsPokerAction, BsPokerSettings, HandType } from "@/types/bs-poker";
import type { BotDifficulty } from "@/types/game";
import { bidsEqual, compareBids, HAND_TYPE_ORDER, isWildCard, straightRanks } from "@/lib/bs-poker-engine";
import { createDeck } from "@/lib/cards";
import { getLegalActions, type BsPokerView } from "@/lib/bs-poker-game";

/** Everything a BS Poker bot is allowed to know. No other player's hidden cards. */
export interface BsObservation {
  myId: string;
  myHand: Card[];
  /** Face-up cards everyone can see. */
  tableCards: Card[];
  /** Active players in seat order with how many cards each holds. */
  totalCardsPerPlayer: { id: string; cardCount: number }[];
  bidHistoryThisRound: BidEntry[];
  currentBid: BidEntry | null;
  lobbySettings: BsPokerSettings;
  disabledHandTypes: HandType[];
  legalBids: Bid[];
  canCallBS: boolean;
  /** Who acts after this bot. */
  nextPlayerId: string | null;
}

/** Build the observation from the bot's own redacted view. */
export function observeBsPoker(view: BsPokerView, botId: string): BsObservation | null {
  const me = view.players.find((p) => p.id === botId);
  const legal = getLegalActions(view, botId);
  if (!me?.hand || !legal.isMyTurn) return null;
  const active = view.players.filter((p) => p.status === "active");
  const i = active.findIndex((p) => p.id === botId);
  return {
    myId: botId,
    myHand: me.hand,
    tableCards: view.tableCards,
    totalCardsPerPlayer: active.map((p) => ({ id: p.id, cardCount: p.cardCount })),
    bidHistoryThisRound: view.bidHistory,
    currentBid: view.currentBid,
    lobbySettings: view.settings,
    disabledHandTypes: view.disabledHandTypes,
    legalBids: legal.legalBids,
    canCallBS: legal.canCallBS,
    nextPlayerId: active.length > 1 ? active[(i + 1) % active.length].id : null,
  };
}

// ---------------------------------------------------------------------------
// Monte Carlo
// ---------------------------------------------------------------------------

/** The rank a bid is "about" — what a bidder most likely holds. */
export function bidKeyRank(bid: Bid): Rank {
  switch (bid.type) {
    case "TWO_PAIR":
    case "STRAIGHT":
    case "FLUSH":
    case "STRAIGHT_FLUSH":
      return bid.high;
    case "FULL_HOUSE":
      return bid.trips;
    default:
      return bid.rank;
  }
}

export interface Inference {
  playerId: string;
  /** This player probably holds at least one card of this rank… */
  rank: Rank;
  /** …with this probability. */
  likelihood: number;
}

export interface RolloutOptions {
  rollouts: number;
  rng: () => number;
  /** Hard bots read earlier bids: bidders probably hold a card of what they bid. */
  inferences?: Inference[];
}

/**
 * Sample the hidden cards `rollouts` times (each opponent dealt their real hand size from
 * the cards this bot can't see) and return the full pools: known cards + one sample.
 */
export function samplePools(obs: BsObservation, { rollouts, rng, inferences = [] }: RolloutOptions): Card[][] {
  const known = [...obs.myHand, ...obs.tableCards];
  const knownIds = new Set(known.map((c) => c.id));
  const unseen = createDeck(obs.lobbySettings.includeJokers).filter((c) => !knownIds.has(c.id));
  const opponents = obs.totalCardsPerPlayer.filter((p) => p.id !== obs.myId);
  const pools: Card[][] = [];

  for (let n = 0; n < rollouts; n++) {
    const deck = unseen.slice();
    let left = deck.length;
    const draw = (index: number) => {
      const card = deck[index];
      deck[index] = deck[--left];
      return card;
    };
    const pool = known.slice();
    for (const opp of opponents) {
      let need = opp.cardCount;
      const hint = inferences.find((h) => h.playerId === opp.id);
      if (hint && need > 0 && rng() < hint.likelihood) {
        // Give this bidder a card of the rank they bid, if one is still out there.
        const matches: number[] = [];
        for (let k = 0; k < left; k++) {
          const c = deck[k];
          if (c.kind === "standard" && c.rank === hint.rank) matches.push(k);
        }
        if (matches.length) {
          pool.push(draw(matches[Math.floor(rng() * matches.length)]));
          need--;
        }
      }
      for (let k = 0; k < need && left > 0; k++) pool.push(draw(Math.floor(rng() * left)));
    }
    pools.push(pool);
  }
  return pools;
}

/** A pool boiled down to what bids ask about, so hundreds of bids can be checked against it quickly. */
export interface PoolTally {
  /** Natural cards by rank. */
  ranks: Uint8Array;
  /** One bit per rank held, for each suit. */
  suits: [number, number, number, number];
  wilds: number;
}

const SUIT_INDEX: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3 };
const bitCount = (n: number) => {
  let count = 0;
  for (let m = n; m; m &= m - 1) count++;
  return count;
};

export function tallyPool(pool: readonly Card[], settings: Pick<BsPokerSettings, "deucesWild">): PoolTally {
  const t: PoolTally = { ranks: new Uint8Array(15), suits: [0, 0, 0, 0], wilds: 0 };
  for (const c of pool) {
    if (c.kind === "joker" || isWildCard(c, settings)) t.wilds++;
    else {
      t.ranks[c.rank]++;
      t.suits[SUIT_INDEX[c.suit]] |= 1 << c.rank;
    }
  }
  return t;
}

/** The engine's `doesHandExistInPool`, on a tally (banned hand types are the caller's business). */
export function bidInTally(bid: Bid, t: PoolTally): boolean {
  const short = (rank: Rank, count: number) => Math.max(0, count - t.ranks[rank]);
  switch (bid.type) {
    case "HIGH_CARD":
      return short(bid.rank, 1) <= t.wilds;
    case "PAIR":
      return short(bid.rank, 2) <= t.wilds;
    case "THREE_OF_A_KIND":
      return short(bid.rank, 3) <= t.wilds;
    case "FOUR_OF_A_KIND":
      return short(bid.rank, 4) <= t.wilds;
    case "TWO_PAIR":
      return short(bid.high, 2) + short(bid.low, 2) <= t.wilds;
    case "FULL_HOUSE":
      return short(bid.trips, 3) + short(bid.pair, 2) <= t.wilds;
    case "STRAIGHT":
      return straightRanks(bid.high).reduce((n, r) => n + short(r, 1), 0) <= t.wilds;
    case "FLUSH":
      // Exactly this top card, and the four best below it.
      return t.suits.some((held) => (held & (1 << bid.high) ? 0 : 1) + Math.max(0, 4 - bitCount(held & ((1 << bid.high) - 1))) <= t.wilds);
    case "STRAIGHT_FLUSH": {
      const need = straightRanks(bid.high).reduce((m, r) => m | (1 << r), 0);
      return t.suits.some((held) => bitCount(need & ~held) <= t.wilds);
    }
  }
}

/** Share of sampled tables where the bid's hand exists. */
export function probabilityIn(bid: Bid, pools: readonly PoolTally[], obs: BsObservation): number {
  if (pools.length === 0 || obs.disabledHandTypes.includes(bid.type)) return 0;
  let hits = 0;
  for (const pool of pools) if (bidInTally(bid, pool)) hits++;
  return hits / pools.length;
}

const tallies = (obs: BsObservation, opts: RolloutOptions) => samplePools(obs, opts).map((pool) => tallyPool(pool, obs.lobbySettings));

/**
 * Chance the bid exists, given this bot's hand, the table, and `totalUnseenCards` dealt at
 * random to the others (optionally assuming earlier bidders hold what they bid).
 */
export function estimateBidProbability(
  bid: Bid,
  obs: BsObservation,
  opts: RolloutOptions,
): number {
  return probabilityIn(bid, tallies(obs, opts), obs);
}

// ---------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------

const pick = <T>(list: readonly T[], rng: () => number) => list[Math.floor(rng() * list.length)];

/** One of these, in proportion to its weight. */
function weighted<T>(list: readonly T[], weight: (item: T) => number, rng: () => number): T {
  const weights = list.map(weight);
  let at = rng() * weights.reduce((a, b) => a + b, 0);
  return list[weights.findIndex((w) => (at -= w) < 0)] ?? list[list.length - 1];
}

/** Ranks this bot can see: its own hand and the table (wilds don't count as a rank). */
function seenRanks(obs: BsObservation): Set<number> {
  const ranks = new Set<number>();
  for (const c of [...obs.myHand, ...obs.tableCards]) {
    if (c.kind === "standard" && !isWildCard(c, obs.lobbySettings)) ranks.add(c.rank);
  }
  return ranks;
}

/** The next few legal bids, plus ones built on ranks this bot can see. */
function candidateBids(obs: BsObservation, max: number): Bid[] {
  const ranks = seenRanks(obs);
  const out: Bid[] = obs.legalBids.slice(0, 4);
  for (const b of obs.legalBids.slice(0, 60)) {
    if (out.length >= max) break;
    if (ranks.has(bidKeyRank(b)) && !out.some((o) => bidsEqual(o, b))) out.push(b);
  }
  return out.slice(0, max).sort(compareBids);
}

const callBS = (obs: BsObservation): BsPokerAction => ({ type: "CALL_BS", playerId: obs.myId });
const placeBid = (obs: BsObservation, bid: Bid): BsPokerAction => ({ type: "PLACE_BID", playerId: obs.myId, bid });

/** Cards of this hand the bot can't see, on its own cards and the table. */
function cardsMissing(bid: Bid, seen: PoolTally): number {
  // Pretend to hold more and more wilds until the hand is there.
  for (let wilds = 0; wilds < 5; wilds++) if (bidInTally(bid, { ...seen, wilds: seen.wilds + wilds })) return wilds;
  return 5;
}

export const EASY = { cardsPerHelp: 5, doubt: 0.35, whim: 0.15, hopeful: 0.3 };

/** A beginner: counts the cards it can see, hopes the rest are out there, and now and then bids on a whim. */
function easyBot(obs: BsObservation, rng: () => number): BsPokerAction {
  if (obs.legalBids.length === 0) return callBS(obs);
  const seen = tallyPool([...obs.myHand, ...obs.tableCards], obs.lobbySettings);
  const hidden = obs.totalCardsPerPlayer.reduce((n, p) => n + (p.id === obs.myId ? 0 : p.cardCount), 0);
  // One missing card feels fine; more only when there are plenty of cards out.
  const comfortable = 1 + Math.floor(hidden / EASY.cardsPerHelp);
  if (obs.currentBid && obs.canCallBS) {
    const missing = cardsMissing(obs.currentBid.bid, seen);
    if (missing > comfortable || (missing === comfortable && rng() < EASY.doubt)) return callBS(obs);
  }
  const nearby = obs.legalBids.slice(0, 20);
  if (rng() < EASY.whim) return placeBid(obs, pick(nearby.slice(0, 12), rng));
  // Mostly hands it can see already, otherwise one that's a card away.
  const sure = nearby.filter((b) => cardsMissing(b, seen) === 0);
  const close = nearby.filter((b) => cardsMissing(b, seen) === 1);
  const choices = sure.length && rng() > EASY.hopeful ? sure : close.length ? close : sure;
  return placeBid(obs, choices.length ? pick(choices.slice(0, 6), rng) : nearby[0]);
}

export const MEDIUM = { callBelow: 0.25, confident: 0.6, jump: 0.85, stretch: 0.08 };

/** Solid and honest: plays the odds on what it can see, and only now and then stretches a bid. */
function mediumBot(obs: BsObservation, rng: () => number): BsPokerAction {
  const pools = tallies(obs, { rollouts: 100, rng });
  // Usually the next step or two up; sometimes it goes straight to the biggest hand it believes in.
  const pool = rng() < MEDIUM.jump ? obs.legalBids : candidateBids(obs, 8);
  const scored = pool.map((bid) => ({ bid, p: probabilityIn(bid, pools, obs) }));
  if (!scored.length) return callBS(obs);
  if (obs.currentBid && obs.canCallBS && probabilityIn(obs.currentBid.bid, pools, obs) < MEDIUM.callBelow) return callBS(obs);
  if (rng() < MEDIUM.stretch) {
    const stretches = scored.filter((s) => s.p >= 0.3 && s.p < MEDIUM.confident);
    if (stretches.length) return placeBid(obs, pick(stretches, rng).bid);
  }
  // The biggest bid it's confident in; otherwise the likeliest one.
  const confident = scored.filter((s) => s.p >= MEDIUM.confident);
  return placeBid(obs, (confident.at(-1) ?? scored.reduce((a, b) => (b.p > a.p ? b : a))).bid);
}

// ---------------------------------------------------------------------------
// Hard: play the rest of the round out in its head
// ---------------------------------------------------------------------------

/** How Hard plays. Tuned by playing thousands of games (see tests/bot-calibration.test.ts). */
export const HARD = {
  /** Deals it imagines, and tables each imagined player then weighs their own bids against. */
  worlds: 90,
  beliefs: 16,
  /** How much a bidder is trusted to hold a card of the rank they bid. */
  trust: 0.35,
  /** How sharply people are expected to weigh a call against a raise. */
  sharpness: 0.09,
  /** What raising is worth to them (0–1): a floor, plus more the better their best raise. */
  raiseFloor: 0.25,
  raiseScale: 0.6,
  /** People raise to hands they believe in at least this much. */
  confident: 0.6,
  /**
   * How far it strays from the single best bid, so it can't be read, and how far at most: a bid worse
   * than `reach` is a blunder, not a bluff. Wilder one on one, tighter at a full table, where
   * a loose bid has more people waiting to call it.
   */
  duel: { spread: 0.22, reach: 0.32 },
  table: { spread: 0.03, reach: 0.12 },
};

const logistic = (x: number) => 1 / (1 + Math.exp(-x));

interface Read {
  bid: Bid;
  /** Chance the hand is really there. */
  truth: number;
  /** Chance of getting through the round unhurt after bidding it. */
  value: number;
}

/** One player's view of the ladder: how likely each bid looks to them, and what they'd raise to. */
interface Outlook {
  belief: Float32Array;
  /** The most believable bid above each one. */
  above: Float32Array;
  /** What they'd raise to from each bid: the lowest and the highest they're confident in. */
  step: Int16Array;
  jump: Int16Array;
}

function outlook(belief: Float32Array, confident: number): Outlook {
  const n = belief.length;
  const o: Outlook = { belief, above: new Float32Array(n), step: new Int16Array(n), jump: new Int16Array(n) };
  let best = -1;
  let low = -1;
  let high = -1;
  for (let i = n - 1; i >= 0; i--) {
    o.above[i] = best < 0 ? 0 : belief[best];
    o.step[i] = low < 0 ? best : low;
    o.jump[i] = high < 0 ? best : high;
    if (best < 0 || belief[i] >= belief[best]) best = i;
    if (belief[i] >= confident) {
      low = i;
      if (high < 0) high = i;
    }
  }
  return o;
}

/**
 * Every legal bid, weighed by playing the round out from there over and over: would the next player
 * believe it, where would the bidding go if they raise, and who ends up caught? A bluff nobody
 * dares call comes out as good as the truth.
 */
export function readBids(obs: BsObservation, rng: () => number, h: typeof HARD = HARD): { reads: Read[]; current: number } {
  const bids = obs.legalBids;
  const n = bids.length;
  const known = new Set([...obs.myHand, ...obs.tableCards].map((c) => c.id));
  const deck = createDeck(obs.lobbySettings.includeJokers).filter((c) => !known.has(c.id));
  const me = obs.totalCardsPerPlayer.findIndex((p) => p.id === obs.myId);
  // Everyone else, in the order they'll act.
  const opponents = [...obs.totalCardsPerPlayer.slice(me + 1), ...obs.totalCardsPerPlayer.slice(0, me)];
  const allHidden = obs.totalCardsPerPlayer.reduce((sum, p) => sum + p.cardCount, 0);
  const hints = new Map(obs.bidHistoryThisRound.filter((e) => e.playerId !== obs.myId).map((e) => [e.playerId, bidKeyRank(e.bid)]));
  const settings = obs.lobbySettings;
  const allowed = bids.map((b) => !obs.disabledHandTypes.includes(b.type));

  let left = deck.length;
  const draw = (index: number) => {
    const card = deck[index];
    deck[index] = deck[--left];
    deck[left] = card;
    return card;
  };
  /** Deal a player's hidden cards, leaning toward the rank they've been bidding. */
  const dealTo = (id: string, count: number) => {
    const hand: Card[] = [];
    const rank = hints.get(id);
    if (rank !== undefined && count > 0 && rng() < h.trust) {
      const matches: number[] = [];
      for (let k = 0; k < left; k++) if ((deck[k] as Partial<StandardCard>).rank === rank) matches.push(k);
      if (matches.length) hand.push(draw(matches[Math.floor(rng() * matches.length)]));
    }
    while (hand.length < count && left > 0) hand.push(draw(Math.floor(rng() * left)));
    return hand;
  };

  /** How the ladder looks to someone holding these cards: everything else is a guess. */
  const lookFrom = (hand: Card[]): Outlook => {
    const belief = new Float32Array(n);
    const held = new Set(hand);
    const cloud = [...deck, ...obs.myHand].filter((c) => !held.has(c));
    const unknown = Math.min(cloud.length, allHidden - hand.length);
    for (let k = 0; k < h.beliefs; k++) {
      for (let c = 0; c < unknown; c++) {
        const j = c + Math.floor(rng() * (cloud.length - c));
        const swap = cloud[c];
        cloud[c] = cloud[j];
        cloud[j] = swap;
      }
      const t = tallyPool([...obs.tableCards, ...hand, ...cloud.slice(0, unknown)], settings);
      for (let i = 0; i < n; i++) if (allowed[i] && bidInTally(bids[i], t)) belief[i] += 1 / h.beliefs;
    }
    return outlook(belief, h.confident);
  };

  const worlds: { truths: Uint8Array; looks: Outlook[] }[] = [];
  const truth = new Float32Array(n);
  let current = 0;
  for (let w = 0; w < h.worlds; w++) {
    left = deck.length;
    const hands = opponents.map((p) => dealTo(p.id, p.cardCount));
    const t = tallyPool([...obs.myHand, ...obs.tableCards, ...hands.flat()], settings);
    if (obs.currentBid && bidInTally(obs.currentBid.bid, t)) current++;
    const truths = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (allowed[i] && bidInTally(bids[i], t)) {
        truths[i] = 1;
        truth[i] += 1 / h.worlds;
      }
    }
    worlds.push({ truths, looks: hands.map(lookFrom) });
  }

  const mine = outlook(truth, h.confident);
  const callChance = (o: Outlook, i: number) => (i === n - 1 ? 1 : logistic((1 - o.belief[i] - h.raiseFloor - h.raiseScale * o.above[i]) / h.sharpness));
  const raiseFrom = (o: Outlook, i: number) => (rng() < 0.4 ? o.step[i] : o.jump[i]);
  const seats = opponents.length + 1;
  const reads = bids.map((bid, start): Read => {
    let unhurt = 0;
    for (const { truths, looks } of worlds) {
      // The next player's answer, weighed both ways…
      const called = callChance(looks[0], start);
      unhurt += called * truths[start];
      if (called > 0.995) continue;
      // …and if they raise, on round the table until somebody calls. Seat 0 is this bot.
      let at = raiseFrom(looks[0], start);
      let bidder = 1;
      let loser = -1;
      while (loser < 0) {
        const turn = (bidder + 1) % seats;
        const view = turn === 0 ? mine : looks[turn - 1];
        if (rng() < callChance(view, at)) loser = truths[at] ? turn : bidder;
        else {
          at = raiseFrom(view, at);
          bidder = turn;
        }
      }
      if (loser !== 0) unhurt += 1 - called;
    }
    return { bid, truth: truth[start], value: unhurt / h.worlds };
  });
  return { reads, current: current / h.worlds };
}

function hardBot(obs: BsObservation, rng: () => number): BsPokerAction {
  if (obs.legalBids.length === 0) return callBS(obs);
  const { reads, current } = readBids(obs, rng);
  const best = reads.reduce((a, b) => (b.value > a.value ? b : a));
  // Calling works out whenever the hand isn't there. If no bid beats that, it calls.
  if (obs.currentBid && obs.canCallBS && 1 - current > best.value) return callBS(obs);
  const { spread, reach } = obs.totalCardsPerPlayer.length === 2 ? HARD.duel : HARD.table;
  // Pick a kind of hand, then one of them, leaning toward the best: truth and bluff alike, so it can't be read.
  const inPlay = reads.filter((r) => r.value >= best.value - reach);
  const top = (list: Read[]) => Math.max(...list.map((r) => r.value));
  const kinds = [...new Set(inPlay.map((r) => r.bid.type))].map((type) => inPlay.filter((r) => r.bid.type === type));
  const kind = weighted(kinds, (list) => Math.exp(top(list) / spread), rng);
  return placeBid(obs, weighted(kind, (r) => Math.exp(r.value / spread), rng).bid);
}

export function getBSPokerBotAction(obs: BsObservation, difficulty: BotDifficulty, rng: () => number = Math.random): BsPokerAction {
  if (difficulty === "easy") return easyBot(obs, rng);
  return difficulty === "medium" ? mediumBot(obs, rng) : hardBot(obs, rng);
}
