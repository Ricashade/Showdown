/**
 * Plays whole games between bots, so difficulty levels can be measured against each other.
 * Everything is seeded: the same seats and seed always play out the same way.
 */
import type { ActionResult, BotDifficulty, PlayerSeed } from "@/types/game";
import type { GameId } from "@/lib/games";
import type { BotRunner } from "@/lib/bot-ai";
import { blackjackBots, bouillotteBots, bsPokerBots, garbageBots, getSpeedBotAction, goFishBots, holdemBots, observeSpeed, rummyBots, speedDueAt, thirteenBots, warBots } from "@/lib/bot-ai";
import { seededRandom } from "@/lib/cards";
import { applyAction, createRoom } from "@/lib/bs-poker-game";
import { applyHoldemAction, createHoldemRoom } from "@/lib/holdem-game";
import { applyBlackjackAction, createBlackjackRoom } from "@/lib/blackjack-engine";
import { applyGarbageAction, createGarbageRoom } from "@/lib/garbage-engine";
import { applyRummyAction, createRummyRoom } from "@/lib/rummy-engine";
import { applyWarAction, createWarRoom } from "@/lib/war-engine";
import { applyGoFishAction, createGoFishRoom } from "@/lib/gofish-engine";
import { applyThirteenAction, createThirteenRoom } from "@/lib/thirteen-engine";
import { applyBouillotteAction, createBouillotteRoom } from "@/lib/bouillotte-engine";
import { applySpeedAction, createSpeedRoom, getSpeedView, speedClock } from "@/lib/speed-engine";

interface Table {
  phase: string;
  hostId: string;
  players: { id: string; chips?: number }[];
}

interface MatchOptions {
  /** House rules, where they aren't the defaults. */
  settings?: object;
  /** Chip games stop after this many hands; the biggest stack wins. */
  hands?: number;
  /** Sees every decision as it's made. */
  onMove?: (seat: number, action: { type: string }, state: unknown) => void;
}

export interface MatchResult {
  /** Seat numbers of whoever won (several for a tie). */
  winners: number[];
  /** Chips at the end, by seat (chip games only). */
  chips: number[];
  /** Where the game stopped. */
  state: unknown;
}

const seed = (i: number, botDifficulty: BotDifficulty): PlayerSeed => ({ id: `b${i}`, name: `B${i}`, isBot: true, botDifficulty });

/** Moves the table makes between turns, by phase. */
const BETWEEN: Record<string, string> = { showdown: "NEXT_ROUND", hand_over: "NEXT_HAND", dealer: "DEALER_STEP", settled: "NEXT_ROUND", round_over: "NEXT_ROUND" };

function runTable<S extends Table, A extends { type: string }>(
  create: (host: PlayerSeed, settings?: object) => S,
  apply: (s: S, a: A) => ActionResult<S>,
  bots: BotRunner<S, A>,
  seats: BotDifficulty[],
  dealSeed: number,
  { settings, hands = Infinity, onMove }: MatchOptions,
): S {
  let s = create(seed(0, seats[0]), settings);
  const move = (a: A) => {
    const r = apply(s, a);
    if (!r.ok) throw new Error(`${JSON.stringify(a)}: ${r.error}`);
    s = r.state;
  };
  seats.slice(1).forEach((d, i) => move({ type: "JOIN_ROOM", player: seed(i + 1, d) } as unknown as A));
  move({ type: "START_GAME", playerId: s.hostId, seed: dealSeed } as unknown as A);
  const rng = seededRandom(dealSeed * 7919 + 13);
  let played = 0;
  for (let step = 0; step < 60_000 && s.phase !== "game_over"; step++) {
    const between = BETWEEN[s.phase];
    if (between) {
      if (s.phase !== "dealer" && ++played >= hands) break;
      move({ type: between, playerId: s.hostId } as unknown as A);
      continue;
    }
    const pending = bots.pending(s);
    if (!pending) throw new Error(`Nobody to move in ${s.phase}`);
    const action = bots.decide(s, pending.botId, rng);
    if (!action) throw new Error(`${pending.botId} has no move in ${s.phase}`);
    onMove?.(Number(pending.botId.slice(1)), action, s);
    move(action);
  }
  return s;
}

/** Speed runs on a pretend clock: each bot's reaction comes due, and the earliest goes. */
function runSpeed(seats: BotDifficulty[], dealSeed: number, { settings }: MatchOptions) {
  let now = 1_000_000;
  let s = createSpeedRoom({ roomId: "t", host: seed(0, seats[0]), settings });
  const apply = (a: Parameters<typeof applySpeedAction>[1]) => {
    const r = applySpeedAction(s, a, now);
    if (!r.ok) throw new Error(`${JSON.stringify(a)}: ${r.error}`);
    s = r.state;
  };
  apply({ type: "JOIN_ROOM", player: seed(1, seats[1]) });
  apply({ type: "START_GAME", playerId: s.hostId, seed: dealSeed });
  const rng = seededRandom(dealSeed * 7919 + 13);
  for (let step = 0; step < 5000 && s.phase !== "game_over"; step++) {
    const tick = speedClock(s);
    if (tick) {
      now = Math.max(now, tick.at);
      apply(tick.action);
      continue;
    }
    const due = s.sides!.flatMap((side) => {
      const obs = observeSpeed(getSpeedView(s, side.id), side.id);
      const difficulty = seats[Number(side.id.slice(1))];
      if (!obs || !getSpeedBotAction(obs, difficulty, () => 0)) return [];
      return [{ obs, difficulty, at: speedDueAt({ botId: `${side.id}-${dealSeed}`, difficulty, lastPlayAt: side.lastPlayAt, boardAt: s.boardAt, chaining: obs.chainPile !== null, slapping: s.phase === "slap" }) }];
    });
    if (due.length === 0) throw new Error(`Nobody to move in ${s.phase}`);
    const next = due.reduce((a, b) => (b.at < a.at ? b : a));
    now = Math.max(now + 1, next.at);
    apply(getSpeedBotAction(next.obs, next.difficulty, rng)!);
  }
  return s;
}

const room = (host: PlayerSeed, settings?: object) => ({ roomId: "t", host, settings });

function runGame(game: GameId, seats: BotDifficulty[], n: number, o: MatchOptions): Table & { winnerId?: string | null; winnerIds?: string[] } {
  switch (game) {
    case "bs-poker":
      return runTable((h, st) => createRoom(room(h, st)), applyAction, bsPokerBots, seats, n, o);
    case "texas-holdem":
      return runTable((h, st) => createHoldemRoom(room(h, st)), applyHoldemAction, holdemBots, seats, n, o);
    case "blackjack":
      return runTable((h, st) => createBlackjackRoom(room(h, st)), applyBlackjackAction, blackjackBots, seats, n, o);
    case "garbage":
      return runTable((h, st) => createGarbageRoom(room(h, st)), applyGarbageAction, garbageBots, seats, n, o);
    case "rummy":
      return runTable((h, st) => createRummyRoom(room(h, st)), applyRummyAction, rummyBots, seats, n, o);
    case "war":
      return runTable((h, st) => createWarRoom(room(h, st)), applyWarAction, warBots, seats, n, o);
    case "go-fish":
      return runTable((h, st) => createGoFishRoom(room(h, st)), applyGoFishAction, goFishBots, seats, n, o);
    case "thirteen":
      return runTable((h, st) => createThirteenRoom(room(h, st)), applyThirteenAction, thirteenBots, seats, n, o);
    case "bouillotte":
      return runTable((h, st) => createBouillotteRoom(room(h, st)), applyBouillotteAction, bouillotteBots, seats, n, o);
    case "speed":
      return runSpeed(seats, n, o);
  }
}

/** One whole game. */
export function playMatch(game: GameId, seats: BotDifficulty[], dealSeed: number, options: MatchOptions = {}): MatchResult {
  const s = runGame(game, seats, dealSeed, options);
  const chips = s.players.map((p) => p.chips ?? 0);
  const seatOf = (id: string) => Number(id.slice(1));
  const ids = s.winnerIds?.length ? s.winnerIds : s.winnerId ? [s.winnerId] : null;
  const winners = ids ? ids.map(seatOf) : chips.flatMap((c, i) => (c === Math.max(...chips) ? [i] : []));
  return { winners, chips, state: s };
}

/**
 * How often `a` comes out ahead of `b`, sharing out ties, over `games` deals. Every deal is played
 * with the seats both ways round, and with `others` filling the rest of the table.
 */
export function winShare(game: GameId, a: BotDifficulty, b: BotDifficulty, games: number, options: MatchOptions & { others?: BotDifficulty[]; from?: number } = {}): number {
  const { others = [], from = 1, ...rest } = options;
  let won = 0;
  let decided = 0;
  for (let i = 0; i < games; i++) {
    for (const mine of [0, 1]) {
      const pair = mine === 0 ? [a, b] : [b, a];
      const { winners } = playMatch(game, [...pair, ...others], from + i, rest);
      const hit = winners.includes(mine);
      const miss = winners.includes(1 - mine);
      if (!hit && !miss) continue; // Somebody else won.
      decided++;
      won += hit && miss ? 0.5 : hit ? 1 : 0;
    }
  }
  return won / decided;
}
