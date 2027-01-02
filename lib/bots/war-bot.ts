/**
 * The War bot: one for everyone, with no levels. Classic War has no choices, so it just flips. In
 * Tactical War it picks from a three-card hand, seeing only its own hand and what's on the table.
 */
import type { Card } from "@/types/cards";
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

/** How often it throws its best card at an ordinary battle, so it can't be read every time. */
const TEMPTED = 0.1;

export function chooseWarCard(obs: WarObservation, rng: () => number): Card {
  const hand = byRank(obs.hand);
  const highest = hand[hand.length - 1];
  // A War's pot is big, so the best card goes in.
  if (obs.atWar || rng() < TEMPTED) return highest;
  // Aces and Kings win Wars, so they're worth more in the hand than in an ordinary battle.
  return hand.filter((c) => warRank(c) < HIGH).at(-1) ?? hand[0];
}

export function getWarBotAction(obs: WarObservation, rng: () => number = Math.random): WarAction {
  if (!obs.tactical) return { type: "FLIP", playerId: obs.myId };
  return { type: "PLAY", playerId: obs.myId, cardId: chooseWarCard(obs, rng).id };
}
