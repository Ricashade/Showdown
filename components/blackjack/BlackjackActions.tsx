"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import type { BlackjackAction } from "@/types/blackjack";
import { CHIP_VALUES, MIN_BET, type BlackjackLegal, type BlackjackView } from "@/lib/blackjack-engine";
import { chips } from "./BlackjackTable";

/** Chip faces by value, from the table's own materials. */
const CHIP_FACE: Record<number, string> = {
  10: "var(--color-baize-lit)",
  25: "var(--color-leather-lit)",
  50: "var(--color-brass-deep)",
  100: "var(--color-smoke)",
};

/** Seconds left until `deadline` (host clock), ticking down. */
export function useSecondsLeft(deadline: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadline === null) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [deadline]);
  return deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** Time left for the current decision, as a number and a bar that runs down. */
export function Countdown({ deadline, total, label }: { deadline: number | null; total: number; label: string }) {
  const left = useSecondsLeft(deadline);
  if (left === null) return null;
  return (
    <div className="flex items-center gap-3" role="timer" aria-label={`${label}: ${left} seconds`}>
      <div className="h-1.5 w-28 overflow-hidden rounded-full bg-smoke">
        <div
          className={clsx("h-full rounded-full transition-[width] duration-300 ease-linear", left <= 5 ? "bg-bone" : "bg-brass")}
          style={{ width: `${Math.min(100, (left / total) * 100)}%` }}
        />
      </div>
      <span aria-hidden className={clsx("font-display text-xl font-bold tabular-nums", left <= 5 ? "text-bone" : "text-parchment")}>
        {left}s
      </span>
    </div>
  );
}

interface ActionsProps {
  view: BlackjackView;
  legal: BlackjackLegal;
  actingId: string;
  onAction: (action: BlackjackAction) => void;
}

/** Stack chips into a bet, then place it. A placed bet can be changed until the cards come out. */
export function BettingPanel({ view, legal, actingId, onAction }: ActionsProps) {
  const me = view.players.find((p) => p.id === actingId)!;
  const [amount, setAmount] = useState(() => me.bet || Math.min(me.lastBet, me.chips));
  const placed = me.bet;
  const add = (v: number) => setAmount((a) => Math.min(legal.maxBet, a + v));
  const ok = amount >= MIN_BET && amount <= legal.maxBet;

  return (
    <section aria-label="Your bet" className="flex flex-wrap items-end justify-between gap-x-10 gap-y-2.5 md:gap-y-6">
      <div className="bar-wide max-md:w-full max-md:flex-auto">
        <h2 className="max-md:hidden font-display text-xl font-bold text-bone">Place your bet</h2>
        <div className="flex flex-wrap items-center gap-2.5 md:mt-2.5 md:gap-3" role="group" aria-label="Add chips">
          {CHIP_VALUES.map((v) => (
            <button
              key={v}
              onClick={() => add(v)}
              disabled={amount + v > legal.maxBet}
              aria-label={`Add ${v}`}
              className="bet-chip relative grid size-13 place-items-center md:size-16 rounded-full shadow-[0_6px_16px_rgba(0,0,0,0.45)] transition hover:-translate-y-0.5"
              style={{ "--chip-face": CHIP_FACE[v] } as React.CSSProperties}
            >
              <span className="relative font-display text-lg font-extrabold text-bone md:text-xl">{v}</span>
            </button>
          ))}
          <button
            onClick={() => setAmount(legal.maxBet)}
            className="min-h-11 rounded-full px-4 text-sm font-bold text-parchment ring-1 ring-leather-lit hover:text-bone hover:ring-brass"
          >
            All in
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 max-md:w-full md:gap-3">
        <output aria-live="polite" className="min-w-14 font-display text-3xl font-extrabold text-bone tabular-nums md:min-w-24 md:text-4xl">
          {chips(amount)}
        </output>
        <button
          onClick={() => setAmount(0)}
          disabled={amount === 0}
          className="min-h-12 rounded-full border-2 border-bone/60 px-4 font-display text-xl md:px-5 font-bold text-bone hover:border-bone disabled:opacity-40"
        >
          Clear
        </button>
        <button
          onClick={() => onAction({ type: "PLACE_BET", playerId: actingId, amount })}
          disabled={!ok || amount === placed}
          className="min-h-12 rounded-full bg-brass px-3 font-display text-2xl font-bold text-smoke max-md:flex-1 md:px-7 transition hover:bg-brass-lit disabled:opacity-40"
        >
          {placed > 0 ? "Change bet" : "Place bet"}
        </button>
        {placed > 0 && (
          <button
            onClick={() => onAction({ type: "PLACE_BET", playerId: actingId, amount: 0 })}
            className="min-h-12 px-2 text-base text-parchment underline-offset-4 hover:text-bone hover:underline"
          >
            Sit this one out
          </button>
        )}
      </div>
    </section>
  );
}

export function InsurancePanel({ legal, actingId, onAction }: Omit<ActionsProps, "view">) {
  const cost = legal.insuranceOffer!;
  return (
    <section aria-label="Insurance">
      <h2 className="font-display text-xl font-bold text-bone">Insurance?</h2>
      <p className="mt-1 text-base text-parchment">Costs {chips(cost)}, pays {chips(cost * 2)} if the dealer has blackjack.</p>
      <div className="mt-2 flex gap-2 md:mt-4 md:flex-wrap">
        <button
          onClick={() => onAction({ type: "INSURANCE", playerId: actingId, take: true })}
          className="min-h-12 rounded-full bg-bone px-3 font-display text-xl max-md:flex-1 md:px-6 md:text-2xl font-bold text-smoke hover:bg-parchment"
        >
          Take insurance
        </button>
        <button
          onClick={() => onAction({ type: "INSURANCE", playerId: actingId, take: false })}
          className="min-h-12 rounded-full border-2 border-bone/60 px-3 font-display text-xl max-md:flex-1 md:px-6 md:text-2xl font-bold text-bone hover:border-bone"
        >
          No insurance
        </button>
      </div>
    </section>
  );
}

export function PlayPanel({ view, legal, actingId, onAction }: ActionsProps) {
  const me = view.players.find((p) => p.id === actingId)!;
  // Off your turn (shown greyed out) the current hand may be someone else's: fall back to your first.
  const hand = me.hands[view.currentHand] ?? me.hands[0];
  const btn = "min-h-12 rounded-full px-1 font-display text-xl max-md:leading-[1.05] font-bold transition disabled:opacity-35 max-md:flex-1 md:min-h-14 md:px-7 md:text-2xl";
  return (
    <section aria-label="Your move">
      <h2 className="font-display text-xl font-bold text-bone max-md:hidden">
        Your move
        {me.hands.length > 1 && <span className="ml-3 text-base text-parchment">Hand {view.currentHand + 1} of {me.hands.length}</span>}
      </h2>
      <div className="flex gap-2 md:mt-2.5 md:flex-wrap">
        <button onClick={() => onAction({ type: "HIT", playerId: actingId })} className={clsx(btn, "bg-brass text-smoke hover:bg-brass-lit")}>
          Hit
        </button>
        <button onClick={() => onAction({ type: "STAND", playerId: actingId })} className={clsx(btn, "bg-bone text-smoke hover:bg-parchment")}>
          Stand
        </button>
        <button
          onClick={() => onAction({ type: "DOUBLE", playerId: actingId })}
          disabled={!legal.canDouble}
          className={clsx(btn, "border-2 border-bone/60 text-bone hover:border-bone")}
        >
          Double{hand ? ` ${chips(hand.bet)}` : ""}
        </button>
        <button
          onClick={() => onAction({ type: "SPLIT", playerId: actingId })}
          disabled={!legal.canSplit}
          className={clsx(btn, "border-2 border-bone/60 text-bone hover:border-bone")}
        >
          Split
        </button>
      </div>
    </section>
  );
}
