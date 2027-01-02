"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import clsx from "clsx";
import type { BsPokerView } from "@/lib/bs-poker-game";
import { bidLabel, isWildCard } from "@/lib/bs-poker-engine";
import { sortCards } from "@/lib/cards";
import { PlayingCard } from "@/components/ui/PlayingCard";
import { wildLabel } from "./PlayerSeat";
import { says } from "@/lib/grammar";

interface ShowdownModalProps {
  view: BsPokerView;
  onContinue: () => void;
  continueLabel: string;
  /** Online guests wait for the host to deal; this explains who they're waiting for. */
  waitingText?: string;
}

const FLIP_MS = 600;

/** The game's single orchestrated moment: stamp, flip every hand, then the verdict. */
export function ShowdownModal({ view, onContinue, continueLabel, waitingText }: ShowdownModalProps) {
  const sd = view.showdown!;
  const [flipped, setFlipped] = useState(false);
  const [verdict, setVerdict] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    dialogRef.current?.focus();
    const a = setTimeout(() => setFlipped(true), reduce ? 0 : 400);
    const b = setTimeout(() => setVerdict(true), reduce ? 0 : 400 + FLIP_MS + 300);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
  }, [sd.round]);

  useEffect(() => {
    if (verdict) continueRef.current?.focus();
  }, [verdict]);


  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? "?";
  const { evaluation: ev } = sd;
  const used = new Set(ev.cardIds);
  const wilds = new Map(ev.wildAssignments.map((w) => [w.cardId, w]));
  const loser = name(sd.loserId);
  const seated = view.players.filter((p) => sd.revealedHands[p.id]);
  const gameOver = view.phase === "game_over";
  const dimOthers = verdict && used.size > 0;

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 max-md:px-3 max-md:pb-20"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="showdown-title"
        aria-describedby="showdown-verdict"
        tabIndex={-1}
        className="relative my-auto w-full max-w-2xl rounded-[2rem] bg-smoke-raised p-4 shadow-2xl ring-1 ring-leather-lit outline-none sm:p-9"
      >
        <div className="text-center">
          <motion.div
            aria-hidden
            initial={{ scale: 2.2, rotate: -14, opacity: 0 }}
            animate={{ scale: 1, rotate: -5, opacity: 1 }}
            transition={{ type: "spring", stiffness: 420, damping: 16 }}
            className="inline-block rounded-lg border-4 border-chip px-4 pt-1 font-display text-5xl font-extrabold text-chip-lit"
          >
            BS!
          </motion.div>
          <h2 id="showdown-title" className="mt-2 text-base text-parchment sm:mt-4 sm:text-lg">
            {name(sd.callerId)} called BS on {name(sd.bidderId)}&apos;s bid
          </h2>
          <p className="font-display text-4xl leading-tight font-extrabold text-bone sm:text-5xl">{bidLabel(sd.bid)}</p>
        </div>

        <ul className="mt-4 divide-y sm:mt-6 divide-leather-lit border-y border-leather-lit">
          {sd.tableCards.length > 0 && (
            <li className="flex items-center gap-2 py-2 sm:py-3">
              <span className="w-20 shrink-0 text-base text-parchment sm:w-32">Table</span>
              <div className="flex flex-wrap gap-1 pb-1 sm:gap-1.5 sm:pb-2">
                {sd.tableCards.map((c) => {
                  const w = wilds.get(c.id);
                  return (
                    <PlayingCard
                      key={c.id}
                      card={c}
                      size="sm"
                      isWild={isWildCard(c, view.settings)}
                      highlight={verdict && used.has(c.id) ? (ev.exists ? "match" : "partial") : null}
                      wildAs={verdict && w ? wildLabel(w) : undefined}
                      dimmed={dimOthers && !used.has(c.id)}
                    />
                  );
                })}
              </div>
            </li>
          )}
          {seated.map((p, row) => (
            <li key={p.id} className="flex items-center gap-2 py-2 sm:py-3">
              <span className="w-20 shrink-0 text-sm leading-tight text-parchment sm:w-32 sm:truncate sm:text-base">{p.name}</span>
              <div className="flex flex-wrap gap-1 pb-1 sm:gap-1.5 sm:pb-2">
                {sortCards(sd.revealedHands[p.id]).map((c, i) => {
                  const w = wilds.get(c.id);
                  return (
                    <PlayingCard
                      key={c.id}
                      card={c}
                      faceUp={flipped}
                      size="sm"
                      isWild={isWildCard(c, view.settings)}
                      highlight={verdict && used.has(c.id) ? (ev.exists ? "match" : "partial") : null}
                      wildAs={verdict && w ? wildLabel(w) : undefined}
                      dimmed={dimOthers && !used.has(c.id)}
                      dealDelay={row * 0.04 + i * 0.03}
                    />
                  );
                })}
              </div>
            </li>
          ))}
        </ul>

        <div id="showdown-verdict" aria-live="polite" className="mt-4 min-h-40 text-center sm:mt-6">
          {!verdict ? (
            null
          ) : (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
              <p className={clsx("font-display text-3xl font-bold", ev.exists ? "text-bone" : "text-chip-lit")}>
                {ev.exists ? "The hand is there." : "Caught bluffing."}
              </p>
              {!ev.exists && <p className="mt-1 text-base text-parchment">{ev.summary}</p>}
              <p className="mt-4 text-lg text-bone">
                {sd.loserBusted ? (
                  <span className="font-bold text-chip-lit">{says(loser, "is", "are")} out of the game.</span>
                ) : (
                  <>{says(loser, "takes", "take")} a card.</>
                )}
              </p>
              {gameOver && view.winnerId && (
                <p className="mt-1 text-lg text-brass-lit">{says(name(view.winnerId), "is", "are")} the last player standing.</p>
              )}
              {waitingText ? (
                <p className="mt-6 text-base text-ash">{waitingText}</p>
              ) : (
                <button
                  ref={continueRef}
                  onClick={onContinue}
                  className="mt-6 min-h-12 rounded-full bg-brass px-8 font-display text-2xl font-bold text-smoke transition hover:bg-brass-lit"
                >
                  {continueLabel}
                </button>
              )}
            </motion.div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
