/**
 * Difficulty has to mean something: in every game Hard beats Medium and Medium beats Easy, by more
 * where skill decides and less where luck does. The deals are seeded, so these never flake; after
 * changing a bot, a failure here means the levels have drifted.
 */
import { describe, expect, it } from "vitest";
import type { BotDifficulty } from "@/types/game";
import type { GameId } from "@/lib/games";
import { evaluateBid } from "@/lib/bs-poker-engine";
import type { GarbageState } from "@/types/garbage";
import type { BsPokerAction, BsPokerState } from "@/types/bs-poker";
import { playMatch, winShare } from "./helpers/bot-match";

const SLOW = 120_000;

interface Ladder {
  game: GameId;
  name?: string;
  games: number;
  /** The least Hard should win against Medium, and Medium against Easy. */
  hard: number;
  medium: number;
  options?: Parameters<typeof winShare>[4];
}

const LADDERS: Ladder[] = [
  { game: "bs-poker", games: 20, hard: 0.55, medium: 0.8 },
  { game: "texas-holdem", games: 60, hard: 0.54, medium: 0.56, options: { hands: 150 } },
  { game: "bouillotte", games: 50, hard: 0.6, medium: 0.65, options: { others: ["medium"], hands: 80 } },
  { game: "rummy", games: 16, hard: 0.55, medium: 0.75 },
  { game: "go-fish", games: 250, hard: 0.53, medium: 0.53 },
  { game: "go-fish", name: "four players", games: 80, hard: 0.65, medium: 0.7, options: { others: ["medium", "medium"] } },
  { game: "thirteen", games: 100, hard: 0.56, medium: 0.6, options: { others: ["medium"] } },
  { game: "speed", games: 60, hard: 0.75, medium: 0.75 },
  { game: "war", name: "tactical", games: 80, hard: 0.55, medium: 0.75, options: { settings: { mode: "tactical" } } },
];

describe("difficulty levels", () => {
  for (const { game, name, games, hard, medium, options } of LADDERS) {
    it(`${game}${name ? ` (${name})` : ""}: Hard beats Medium, Medium beats Easy`, { timeout: SLOW }, () => {
      const top = winShare(game, "hard", "medium", games, options);
      const middle = winShare(game, "medium", "easy", games, options);
      expect(top).toBeGreaterThan(hard);
      expect(middle).toBeGreaterThan(medium);
    });
  }

  it("garbage is nearly all luck, but the better bot still gets further", { timeout: SLOW }, () => {
    // Cards still to clear when the match ends: steadier than who won, which one lucky round can settle.
    const toGo = { easy: 0, medium: 0, hard: 0 };
    for (let g = 1; g <= 30; g++) {
      const seats: BotDifficulty[] = g % 2 ? ["hard", "easy"] : ["easy", "hard"];
      (playMatch("garbage", seats, g).state as GarbageState).players.forEach((p, i) => (toGo[seats[i]] += p.target));
    }
    expect(toGo.hard).toBeLessThan(toGo.easy);
  });

  it("blackjack: each level gives the house less, and Hard's counting turns the edge its way", { timeout: SLOW }, () => {
    const perChip = (d: BotDifficulty) => {
      let bet = 0;
      let net = 0;
      for (let g = 1; g <= 50; g++) {
        const { chips } = playMatch("blackjack", Array<BotDifficulty>(7).fill(d), g, { hands: 60, onMove: (_, a) => a.type === "PLACE_BET" && (bet += (a as unknown as { amount: number }).amount) });
        net += chips.reduce((n, c) => n + c - 1000, 0);
      }
      return net / bet;
    };
    const [easy, medium, hard] = [perChip("easy"), perChip("medium"), perChip("hard")];
    expect(medium).toBeGreaterThan(easy);
    expect(hard).toBeGreaterThan(medium);
  });
});

describe("how Hard plays BS Poker", () => {
  it("opens boldly, bluffs, and still isn't the first one out", { timeout: SLOW }, () => {
    let opens = 0;
    let tiny = 0;
    let bids = 0;
    let bluffs = 0;
    let firstOut = 0;
    const games = 24;
    for (let g = 0; g < games; g++) {
      const seats: BotDifficulty[] = ["medium", "medium", "medium", "medium"];
      const hard = g % 4;
      seats[hard] = "hard";
      const { state } = playMatch("bs-poker", seats, 700 + g, {
        onMove: (seat, action, s) => {
          const a = action as BsPokerAction;
          const table = s as BsPokerState;
          if (seat !== hard || a.type !== "PLACE_BID") return;
          const pool = [...table.tableCards, ...table.players.filter((p) => p.status === "active").flatMap((p) => p.hand)];
          bids++;
          if (!evaluateBid(a.bid, pool, table.settings).exists) bluffs++;
          if (!table.currentBid) {
            opens++;
            if (a.bid.type === "HIGH_CARD") tiny++;
          }
        },
      });
      const out = (state as BsPokerState).players.map((p) => p.eliminatedInRound ?? Infinity);
      if (out[hard] === Math.min(...out)) firstOut++;
    }
    expect(tiny / opens).toBeLessThan(0.35);
    expect(bluffs / bids).toBeGreaterThan(0.15);
    // A fair share of four would be a quarter.
    expect(firstOut / games).toBeLessThan(0.2);
  });
});
