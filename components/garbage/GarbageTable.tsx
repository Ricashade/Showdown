"use client";

import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { motion } from "framer-motion";
import type { Card } from "@/types/cards";
import type { GarbageAction } from "@/types/garbage";
import { fitsSlot, isWildCard, slotLabel, type GarbageLegal, type GarbagePublicPlayer, type GarbageView } from "@/lib/garbage-engine";
import { DIFFICULTY_LABEL } from "@/lib/bot-ai";
import { cardName, PlayingCard } from "@/components/ui/PlayingCard";

/** Shared-layout id: the same card moving between hand, slot and discard pile glides across. */
const cardKey = (c: Card) => `garbage-${c.id}`;

interface GarbageTableProps {
  view: GarbageView;
  /** Whose board is shown big at the bottom. */
  focusId: string | null;
  /** Moves this screen may make (empty when it isn't this player's turn). */
  legal: GarbageLegal;
  actingId: string | null;
  onAction: (action: GarbageAction) => void;
  connectedIds?: Set<string>;
}

export function GarbageTable({ view, focusId, legal, actingId, onAction, connectedIds }: GarbageTableProps) {
  const focus = view.players.find((p) => p.id === focusId) ?? null;
  const others = view.players.filter((p) => p.id !== focus?.id);
  const canAct = legal.isMyTurn && !!actingId && actingId === focus?.id;
  const canRearrange = legal.canRearrange && !!actingId && actingId === focus?.id;
  // Rearranging: pick a turned-over card, then the one to swap it with.
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [view.phase, focusId]);
  const pick = (i: number) => {
    if (picked === null) return setPicked(i);
    if (picked !== i) onAction({ type: "SWAP_REVEALED", playerId: actingId!, from: picked, to: i });
    setPicked(null);
  };

  return (
    <section aria-label="Table" className="felt felt-line relative mx-5 rounded-[2rem] px-2 py-3 max-md:isolate md:mx-4 md:rounded-[2.5rem] md:px-8 md:py-8">
      {/* With one or two opponents, their boards sit in a column beside yours so it all fits on screen. */}
      <div className={clsx("flex flex-col items-center gap-4 md:gap-7", others.length <= 2 && "lg:flex-row lg:items-start lg:justify-center lg:gap-14")}>
        {others.length > 0 && (
          // Everyone else's boards, small, so you can see how close they are.
          <ul className={clsx("flex flex-wrap items-start justify-center gap-x-2 gap-y-2.5 md:gap-x-6 md:gap-y-5", others.length <= 2 && "lg:flex-col lg:flex-nowrap")}>
            {others.map((p) => (
              <li key={p.id}>
                <MiniBoard player={p} view={view} tiles={others.length > 2} disconnected={!!connectedIds && !connectedIds.has(p.id)} />
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-col items-center gap-3 md:gap-6">
          <Middle view={view} legal={legal} canAct={canAct} actingId={actingId} onAction={onAction} />
          {focus && (
            <div className="flex flex-col items-center gap-3">
              <Board
                player={focus}
                view={view}
                size="hand"
                targets={canAct ? legal.slots : []}
                onPlace={(slot) => onAction({ type: "PLACE", playerId: actingId!, slot })}
                rearrange={canRearrange ? { picked, onPick: pick } : undefined}
              />
              {/* On a phone your own name would only push the table down. */}
              <div className={clsx(focus.id === view.viewerId && "max-md:hidden")}>
                <Nameplate player={focus} view={view} big you={focus.id === view.viewerId} disconnected={!!connectedIds && !connectedIds.has(focus.id)} />
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** How long the card picked up from a board's last slot shows in hand before it goes on the discard pile. */
export const LAST_CARD_MS = 900;

/** Draw pile, the card in hand, and the discard pile. */
function Middle({ view, legal, canAct, actingId, onAction }: { view: GarbageView; legal: GarbageLegal; canAct: boolean; actingId: string | null; onAction: (a: GarbageAction) => void }) {
  const faceCards = view.settings.faceCards;
  const drawable = canAct && legal.mustDraw;
  const takeable = drawable && legal.canTakeDiscard;
  const dumpable = canAct && legal.mustDiscard;
  const flipIn = view.activeFrom?.source === "stock" || view.activeFrom?.source === "slot";
  const holder = view.players.find((p) => p.id === view.currentTurnId);

  // Filling a board's last slot picks up the card under it, which goes straight on the discard
  // pile in the same move. Turn it over in hand first, so it's seen going there.
  const lastCard = useLastCard(view);
  const active = view.active ?? lastCard;
  const pile = lastCard ? view.discard.slice(0, -1) : view.discard;
  const top = pile[pile.length - 1];
  const under = pile[pile.length - 2];

  return (
    <div className="flex items-start justify-center gap-7 md:gap-10">
      <button
        onClick={() => onAction({ type: "DRAW", playerId: actingId!, source: "stock" })}
        disabled={!drawable}
        aria-label={`Draw from the stock, ${view.stockCount} cards`}
        className={clsx("relative h-20 w-14 rounded-xl transition md:h-28 md:w-20", drawable && "ring-3 ring-brass-lit shadow-[0_0_18px_rgba(214,182,127,0.6)] hover:-translate-y-0.5")}
      >
        <span className="card-back absolute inset-0 translate-x-1 translate-y-1 rounded-xl ring-1 ring-black/40" />
        <span className="card-back absolute inset-0 rounded-xl shadow-md ring-1 ring-black/40" />
      </button>

      {/* The card in hand: everyone watches the chain. */}
      <div className="flex flex-col items-center gap-1.5">
        <div className="grid h-20 w-14 place-items-center rounded-xl border border-dashed border-bone/30 md:h-28 md:w-20">
          {active && (
            <motion.div key={active.id} layoutId={cardKey(active)} className={clsx("rounded-xl", isWildCard(active, faceCards) ? "shadow-[0_0_24px_rgba(214,182,127,0.85)]" : "shadow-[0_0_18px_rgba(242,235,221,0.35)]")}>
              <PlayingCard card={active} size="hand" entrance={false} startFaceDown={flipIn || active === lastCard} revealDelay={0.15} isWild={isWildCard(active, faceCards)} />
            </motion.div>
          )}
        </div>
        <span className="text-xs text-bone">{view.active && holder ? `${holder.name}'s card` : "In hand"}</span>
      </div>

      <div className="flex flex-col items-center gap-1.5">
        <button
          onClick={() => onAction(dumpable ? { type: "DISCARD", playerId: actingId! } : { type: "DRAW", playerId: actingId!, source: "discard" })}
          disabled={!takeable && !dumpable}
          aria-label={dumpable ? "Throw the card in hand on the discard pile" : top ? `Take the ${cardName(top, true)} from the discard pile` : "Discard pile, empty"}
          className={clsx(
            "relative grid h-20 w-14 place-items-center md:h-28 md:w-20 rounded-xl border border-dashed border-bone/30 transition",
            takeable && "ring-3 ring-brass-lit shadow-[0_0_18px_rgba(214,182,127,0.6)] hover:-translate-y-0.5",
            dumpable && "ring-3 ring-chip-lit shadow-[0_0_20px_rgba(200,16,46,0.7)] hover:-translate-y-0.5",
          )}
        >
          {under && (
            <span className="absolute inset-0 rotate-6">
              <PlayingCard card={under} size="hand" entrance={false} />
            </span>
          )}
          {top && (
            <motion.span key={top.id} layoutId={cardKey(top)} className="absolute inset-0">
              <PlayingCard card={top} size="hand" entrance={false} isWild={isWildCard(top, faceCards)} />
            </motion.span>
          )}
        </button>
        <span className={clsx("text-xs", dumpable ? "font-bold text-chip-lit" : "text-bone")}>{dumpable ? "Discard" : "Discard pile"}</span>
      </div>
    </div>
  );
}

/**
 * The card a move put on the discard pile without it ever being in hand: the one picked up from a
 * board's last slot. Held back for LAST_CARD_MS (or until the next card is in hand), else null.
 */
function useLastCard(view: GarbageView): Card | null {
  const [before, setBefore] = useState(view);
  const [card, setCard] = useState<Card | null>(null);
  // Worked out while rendering the new view, so the card never shows on the pile first.
  if (before !== view) {
    setBefore(view);
    const top = view.discard[view.discard.length - 1];
    const wasTop = before.discard[before.discard.length - 1];
    // The card in hand went into a slot and a different card landed on the pile.
    const landed = before.phase === "playing" && !!before.active && !view.active && !!top && top.id !== wasTop?.id && top.id !== before.active.id;
    if (landed) setCard(top);
    else if (view.active) setCard(null);
  }
  useEffect(() => {
    if (!card) return;
    const t = setTimeout(() => setCard(null), LAST_CARD_MS);
    return () => clearTimeout(t);
  }, [card]);
  return card;
}

/** A player's slots: face-down cards, or what's been placed face up. */
function Board({
  player,
  view,
  size,
  targets,
  onPlace,
  rearrange,
}: {
  player: GarbagePublicPlayer;
  view: GarbageView;
  /** Big (yours), or small for everyone else. */
  size: "hand" | "seat";
  targets: number[];
  onPlace: (slot: number) => void;
  /** End of round: your turned-over cards can be swapped. */
  rearrange?: { picked: number | null; onPick: (slot: number) => void };
}) {
  const n = player.slots.length;
  const faceCards = view.settings.faceCards;
  // Turned-over cards flip once, at the reveal; one swapped into another slot arrives face up.
  const flipped = useRef(new Set<string>());
  const flipRound = useRef(view.round);
  if (flipRound.current !== view.round) {
    flipRound.current = view.round;
    flipped.current = new Set();
  }
  useEffect(() => {
    for (const slot of player.slots) if (slot.revealed) flipped.current.add(slot.revealed.id);
  });
  // Ace to 5 on top, 6 to 10 below.
  const cols = Math.min(5, n);
  const small = size === "seat";
  const box = small ? "h-10 w-7 rounded md:h-14 md:w-10 md:rounded-md" : "h-20 w-14 rounded-lg md:h-28 md:w-20 md:rounded-xl";
  return (
    <ol className={clsx("grid", small ? "gap-0.5 md:gap-1" : "gap-x-1.5 gap-y-1 md:gap-x-3 md:gap-y-3")} style={{ gridTemplateColumns: `repeat(${cols}, auto)` }} aria-label={`${player.name}'s board`}>
      {player.slots.map((slot, i) => {
        const target = targets.includes(i);
        const label = slotLabel(i);
        const loose = slot.revealed;
        const fits = !!loose && fitsSlot(loose, i, faceCards);
        const movable = !!rearrange && !!loose;
        const picked = movable && rearrange!.picked === i;
        const describe = slot.shown
          ? cardName(slot.shown, true, isWildCard(slot.shown, faceCards))
          : loose
            ? `${cardName(loose, true, isWildCard(loose, faceCards))}, turned over, ${fits ? "fits" : "doesn't fit"}`
            : "face down";
        return (
          <li key={i} className="flex flex-col items-center gap-1">
            <button
              onClick={() => (movable ? rearrange!.onPick(i) : onPlace(i))}
              disabled={!target && !movable}
              aria-label={`Slot ${label}, ${describe}${target ? ". Place here" : movable ? (picked ? ". Picked: choose a card to swap with" : ". Pick to swap") : ""}`}
              aria-pressed={movable ? picked : undefined}
              className={clsx(
                "relative transition",
                box,
                target && "ring-3 ring-brass-lit shadow-[0_0_20px_rgba(214,182,127,0.75)] hover:-translate-y-1",
                movable && "hover:-translate-y-1",
                movable && !picked && !fits && "outline-2 outline-offset-2 outline-dashed outline-bone/60",
                picked && "-translate-y-2 ring-3 ring-bone shadow-[0_0_20px_rgba(242,235,221,0.6)]",
              )}
            >
              {/* Keyed by card: a slot whose card changes gets a new element, so each card keeps its own layout id. */}
              {loose ? (
                <motion.div key={cardKey(loose)} layoutId={cardKey(loose)} className="absolute inset-0">
                  <PlayingCard
                    card={loose}
                    size={size}
                    entrance={false}
                    startFaceDown={!flipped.current.has(loose.id)}
                    revealDelay={i * 0.06}
                    isWild={isWildCard(loose, faceCards)}
                    highlight={fits ? "match" : null}
                    dimmed={!fits && !movable}
                  />
                </motion.div>
              ) : slot.shown ? (
                <motion.div key={cardKey(slot.shown)} layoutId={cardKey(slot.shown)} className="absolute inset-0">
                  <PlayingCard card={slot.shown} size={size} entrance={false} isWild={isWildCard(slot.shown, faceCards)} />
                </motion.div>
              ) : slot.faceDown ? (
                <PlayingCard key={`${view.round}-${i}`} card={null} faceUp={false} size={size} dealDelay={i * 0.05} />
              ) : null}
            </button>
            <span className={clsx("font-display font-bold tabular-nums", small ? "text-xs max-md:hidden" : "text-sm leading-tight md:leading-normal", target || fits ? "text-brass-lit" : "text-bone")}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function MiniBoard({ player, view, tiles, disconnected }: { player: GarbagePublicPlayer; view: GarbageView; tiles: boolean; disconnected: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1 md:gap-2">
      <div className={clsx(tiles && "max-md:hidden")}>
        <Board player={player} view={view} size="seat" targets={[]} onPlace={() => {}} />
      </div>
      {tiles && <Tiles player={player} view={view} />}
      <Nameplate player={player} view={view} you={false} disconnected={disconnected} />
    </div>
  );
}

/** A busy table on a phone: each slot as a small numbered tile, lit once it's filled. */
function Tiles({ player, view }: { player: GarbagePublicPlayer; view: GarbageView }) {
  return (
    <ol className="grid gap-0.5 md:hidden" style={{ gridTemplateColumns: `repeat(${Math.min(5, player.slots.length)}, auto)` }} aria-label={`${player.name}'s board`}>
      {player.slots.map((slot, i) => {
        const filled = !!slot.shown || (!!slot.revealed && fitsSlot(slot.revealed, i, view.settings.faceCards));
        return (
          <li
            key={i}
            aria-label={`Slot ${slotLabel(i)}, ${filled ? "filled" : "not filled"}`}
            className={clsx("grid h-5 w-4 place-items-center rounded-sm font-display text-xs font-bold", filled ? "bg-bone text-smoke" : "bg-leather text-parchment")}
          >
            {slotLabel(i)}
          </li>
        );
      })}
    </ol>
  );
}

function Nameplate({ player: p, view, big, you, disconnected }: { player: GarbagePublicPlayer; view: GarbageView; big?: boolean; you: boolean; disconnected: boolean }) {
  const isTurn = view.phase === "playing" && view.currentTurnId === p.id;
  const left = p.slots.filter((s) => s.faceDown).length;
  return (
    // Whose turn it is shows on the seat itself: its name box turns brass.
    <div className={clsx("flex flex-col items-center md:min-w-28 md:rounded-2xl md:px-3 md:py-1.5", big ? "min-w-28 rounded-2xl px-3 py-1" : "w-23 rounded-xl px-1 py-0.5 md:w-auto", isTurn ? "bg-brass ring-2 ring-brass-lit" : "bg-leather")}>
      <div className="flex max-w-full items-baseline gap-1.5 md:max-w-40">
        <span data-seat-of={p.id} className={clsx("truncate font-bold md:text-base", big ? "text-base" : "text-xs", isTurn ? "text-smoke" : "text-parchment")}>{p.name}</span>
        {you && <span className={clsx("text-xs", isTurn ? "text-smoke/75" : "text-brass-lit")}>you</span>}
        {p.isBot && <span className={clsx("text-xs max-md:hidden", isTurn ? "text-smoke/75" : "text-brass-lit")}>{DIFFICULTY_LABEL[p.botDifficulty ?? "medium"]}</span>}
      </div>
      <span className={clsx("text-xs tabular-nums", isTurn ? "text-smoke" : "text-parchment")}>
        {p.finished ? "Board cleared" : view.phase === "reveal" ? (p.revealDone ? "Done" : "Rearranging…") : `${left} of ${p.slots.length} to go`}
      </span>
      {disconnected && <span className="text-xs text-parchment">Reconnecting…</span>}
    </div>
  );
}
