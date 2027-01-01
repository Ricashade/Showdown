/**
 * Go Fish bots. Everything here works from a `GoFishObservation`: the bot's own hand, card counts,
 * and the public record of asks, steals and books. Never anyone else's hand.
 */
import type { Rank } from "@/types/cards";
import type { BotDifficulty } from "@/types/game";
import type { GoFishAction, GoFishEvent } from "@/types/gofish";
import { getGoFishLegal, knownRanks, rankOf, type GoFishView } from "@/lib/gofish-engine";

export interface GoFishObservation {
  myId: string;
  /** How many of each rank the bot holds. */
  mine: Map<Rank, number>;
  /** Players it may ask, with how many cards each holds. */
  targets: { id: string; cards: number }[];
  log: GoFishEvent[];
  bookSize: number;
}

export function observeGoFish(view: GoFishView, botId: string): GoFishObservation | null {
  const me = view.players.find((p) => p.id === botId);
  const legal = getGoFishLegal(view, botId);
  if (!me?.hand || !legal.isMyTurn) return null;
  const mine = new Map<Rank, number>();
  for (const c of me.hand) mine.set(rankOf(c), (mine.get(rankOf(c)) ?? 0) + 1);
  return {
    myId: botId,
    mine,
    targets: legal.targets.map((id) => ({ id, cards: view.players.find((p) => p.id === id)!.handCount })),
    log: view.log,
    bookSize: view.settings.bookSize,
  };
}

const pick = <T,>(list: T[], rng: () => number) => list[Math.floor(rng() * list.length)];

/** Someone the bot knows holds a rank it has, preferring ranks it holds most of. */
function knownHit(obs: GoFishObservation, memory: Record<string, Set<Rank>>) {
  const ranks = [...obs.mine.keys()].sort((a, b) => obs.mine.get(b)! - obs.mine.get(a)!);
  for (const rank of ranks) {
    const holder = obs.targets.find((t) => memory[t.id]?.has(rank));
    if (holder) return { targetId: holder.id, rank };
  }
  return null;
}

/** Chance this player holds the rank, from every ask, draw and book so far. */
function chanceHolds(obs: GoFishObservation, target: { id: string; cards: number }, rank: Rank, known: Record<string, Set<Rank>>): number {
  if (known[target.id]?.has(rank)) return 1;
  const booked = obs.log.filter((e) => e.kind === "book");
  const mine = [...obs.mine.values()].reduce((a, b) => a + b, 0);
  const unseen = Math.max(1, 52 - mine - booked.length * obs.bookSize);
  // Copies nobody has shown: each player known to hold the rank has at least one of them.
  const elsewhere = Object.entries(known).filter(([id, ranks]) => id !== obs.myId && id !== target.id && ranks.has(rank)).length;
  const loose = 4 - obs.mine.get(rank)! - booked.filter((e) => e.rank === rank).length * obs.bookSize - elsewhere;
  if (loose <= 0) return 0;
  // Once they've said "Go fish" to it (or handed theirs over), only cards they've drawn since can be one.
  const cleared = obs.log.findLastIndex((e) => (e.kind === "ask" && e.targetId === target.id && e.rank === rank) || (e.kind === "book" && e.playerId === target.id && e.rank === rank));
  const drawn = obs.log.slice(cleared + 1).reduce((n, e) => n + (e.kind === "ask" && e.askerId === target.id && e.fished ? 1 : e.kind === "refill" && e.playerId === target.id ? e.count : 0), 0);
  const chances = cleared < 0 ? target.cards : Math.min(target.cards, drawn);
  return 1 - Math.pow(1 - Math.min(1, loose / unseen), chances);
}

export function chooseAsk(obs: GoFishObservation, difficulty: BotDifficulty, rng: () => number): { targetId: string; rank: Rank } {
  const ranks = [...obs.mine.keys()];

  // Easy forgets everything: anyone, any rank it holds.
  if (difficulty === "easy") return { targetId: pick(obs.targets, rng).id, rank: pick(ranks, rng) };

  if (difficulty === "medium") {
    // Remembers the last four asks: whoever asked for a rank it holds still has some, and there's no
    // point trying again for what it just asked for.
    const recent = obs.log.filter((e) => e.kind === "ask").slice(-4);
    const fresh = ranks.filter((rank) => !recent.some((e) => e.askerId === obs.myId && e.rank === rank));
    return knownHit(obs, knownRanks(obs.log, 4)) ?? { targetId: pick(obs.targets, rng).id, rank: pick(fresh.length ? fresh : ranks, rng) };
  }

  // Hard remembers every ask, steal and book since the deal, and works out the odds on the rest.
  const known = knownRanks(obs.log);
  const hit = knownHit(obs, known);
  if (hit) return hit;
  const options = obs.targets.flatMap((t) =>
    ranks.map((rank) => ({
      targetId: t.id,
      rank,
      score:
        chanceHolds(obs, t, rank, known) * Math.pow(obs.mine.get(rank)!, 1.5) +
        // Asking gives the rank away. Better one the table already knows about.
        (known[obs.myId]?.has(rank) ? 0.05 : 0) +
        rng() * 0.02,
    })),
  );
  const { targetId, rank } = options.reduce((a, b) => (b.score > a.score ? b : a));
  return { targetId, rank };
}

export function getGoFishBotAction(obs: GoFishObservation, difficulty: BotDifficulty, rng: () => number = Math.random): GoFishAction {
  const { targetId, rank } = chooseAsk(obs, difficulty, rng);
  return { type: "ASK", playerId: obs.myId, targetId, rank };
}
