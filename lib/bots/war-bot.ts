/**
 * War bots. Classic War has no choices, so bots just flip. In Tactical War they pick from a
 * three-card hand, seeing only their own hand, the table and card counts.
 */
import type { Card } from "@/types/cards";
import type { BotDifficulty } from "@/types/game";
import type { WarAction } from "@/types/war";
import { getWarLegal, warRank, type WarView } from "@/lib/war-engine";

export interface WarObservation {
  myId: string;
  tactical: boolean;
  hand: Card[];
  /** A War is on: the pot is big. */
  atWar: boolean;
}

export function observeWar(view: WarView, botId: string): WarObservation | null {
  const legal = getWarLegal(view, botId);
  if (!legal.canAct || !view.sides) return null;
  return {
    myId: botId,
    tactical: view.settings.mode === "tactical",
    hand: legal.hand,
    atWar: view.stage === "war",
  };
}

const HIGH = 13;
const byRank = (cards: Card[]) => [...cards].sort((a, b) => warRank(a) - warRank(b));

export function chooseWarCard(obs: WarObservation, difficulty: BotDifficulty, rng: () => number): Card {
  const hand = byRank(obs.hand);
  const lowest = hand[0];
  const highest = hand[hand.length - 1];
  // Easy plays whatever it fancies, though half the time it thinks twice about an Ace or King.
  if (difficulty === "easy") {
    const modest = hand.filter((c) => warRank(c) < HIGH);
    const from = modest.length && rng() < 0.5 ? modest : hand;
    return from[Math.floor(rng() * from.length)];
  }
  // Everyone sensible throws their best card at a War: the pot's big.
  if (obs.atWar) return highest;

  // High cards win Wars, so they're worth more in the hand than in an ordinary battle.
  if (difficulty === "medium") {
    // Knows to save Aces and Kings, but can't always resist playing its best card.
    if (rng() < MEDIUM_TEMPTED) return highest;
    return hand.filter((c) => warRank(c) < HIGH).at(-1) ?? lowest;
  }

  // Hard keeps its Queens back too, fights with its best middling card, and if that wouldn't win much, gives up its worst.
  const fighter = hand.filter((c) => warRank(c) < HIGH - 1).at(-1);
  return fighter && warRank(fighter) >= WORTH_FIGHTING ? fighter : lowest;
}

/** How often Medium throws its best card at an ordinary battle. */
const MEDIUM_TEMPTED = 0.1;
/** The lowest card Hard fights an ordinary battle with. */
const WORTH_FIGHTING = 7;

export function getWarBotAction(obs: WarObservation, difficulty: BotDifficulty, rng: () => number = Math.random): WarAction {
  if (!obs.tactical) return { type: "FLIP", playerId: obs.myId };
  return { type: "PLAY", playerId: obs.myId, cardId: chooseWarCard(obs, difficulty, rng).id };
}
