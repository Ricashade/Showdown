"use client";

import clsx from "clsx";
import { AnimatePresence, motion } from "framer-motion";
import type { HoldemMove } from "@/types/holdem";
import { nextBlindRise, type HoldemPublicPlayer, type HoldemView } from "@/lib/holdem-game";
import { buildPots } from "@/lib/holdem-pots";
import { handSlot, tableSlot } from "@/lib/deal-plan";
import { BurnPile, DealtCard, DeckPile } from "@/components/table/deal";
import { DIFFICULTY_LABEL } from "@/lib/bot-ai";
import { phoneRows } from "@/components/table/phone";

const chips = (n: number) => n.toLocaleString("en-US");

const MOVE_LABEL: Partial<Record<HoldemMove, string>> = {
  fold: "Fold",
  check: "Check",
  call: "Call",
  bet: "Bet",
  raise: "Raise",
  all_in: "All in",
};

interface HoldemTableProps {
  view: HoldemView;
  /** Cards that make the winning hands, highlighted after a showdown. */
  winningCardIds: Set<string>;
  connectedIds?: Set<string>;
}

function seatOrder(players: HoldemPublicPlayer[], anchorId: string | null) {
  const i = Math.max(0, players.findIndex((p) => p.id === anchorId));
  return [...players.slice(i), ...players.slice(0, i)];
}

export function HoldemTable({ view, winningCardIds, connectedIds }: HoldemTableProps) {
  const ordered = seatOrder(view.players, view.viewerId);
  const seat = (p: HoldemPublicPlayer, size: "xs" | "sm" | "md", showBet: boolean) => (
    <Seat
      player={p}
      view={view}
      size={size}
      showBet={showBet}
      winningCardIds={winningCardIds}
      disconnected={!!connectedIds && !connectedIds.has(p.id)}
    />
  );

  return (
    <section aria-label="Table">
      {/* Desktop: oval table, bets pushed out in front of each seat; as tall as the window leaves room for. */}
      <div className="relative mx-auto hidden h-[clamp(24rem,calc(100dvh-20rem),40rem)] w-full max-w-5xl md:block">
        <div className="felt felt-line absolute inset-x-[5%] inset-y-[9%] rounded-[50%]" />
        <div className="absolute inset-x-[24%] inset-y-[30%] flex items-center justify-center">
          <Center view={view} winningCardIds={winningCardIds} />
        </div>
        <ul>
          {ordered.map((p, i) => {
            const angle = Math.PI / 2 + (i * 2 * Math.PI) / ordered.length;
            const at = (rx: number, ry: number) => ({ left: `${50 + rx * Math.cos(angle)}%`, top: `${50 + ry * Math.sin(angle)}%` });
            const seatAt = at(45, 41);
            // A bet sits a fixed distance in from its seat, so it never lands on the cards however short the
            // table. Yours sits beside your cards, clear of the board in the middle.
            const betAt =
              i === 0
                ? { left: "calc(50% - 8.5rem)", top: "calc(100% - 7.5rem)" }
                : {
                    left: `calc(${seatAt.left} - ${Math.round(Math.cos(angle) * 130)}px)`,
                    top: `calc(${seatAt.top} - ${Math.round(Math.sin(angle) * 108)}px)`,
                  };
            return (
              <li key={p.id}>
                {/* The near seat (yours) rests on the bottom edge, so nothing of it spills onto the panel below. */}
                <div
                  className={clsx("absolute -translate-x-1/2", i === 0 ? "bottom-0" : "-translate-y-1/2")}
                  style={i === 0 ? { left: "50%", zIndex: 20 } : { ...seatAt, zIndex: 10 }}
                >
                  {seat(p, i === 0 && view.viewerId ? "md" : "sm", false)}
                </div>
                {p.bet > 0 && (
                  <div className="absolute -translate-x-1/2 -translate-y-1/2" style={betAt}>
                    <BetChips amount={p.bet} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Phone: everyone else in rows, the felt with the board, then your own hand. */}
      <div className="isolate space-y-4 md:hidden">
        <ul className="mx-auto flex flex-wrap justify-center gap-x-1.5 gap-y-2" style={phoneRows(ordered.length - (view.viewerId ? 1 : 0))}>
          {ordered.slice(view.viewerId ? 1 : 0).map((p) => (
            <li key={p.id}>{seat(p, "xs", true)}</li>
          ))}
        </ul>
        <div className="felt mx-5 rounded-[1.75rem] px-3 py-3">
          <PhoneCenter view={view} winningCardIds={winningCardIds} />
        </div>
        {view.viewerId && <div className="sticky bottom-32 z-10 flex justify-center">{seat(ordered[0], "md", true)}</div>}
      </div>
    </section>
  );
}

function Seat({
  player: p,
  view,
  size,
  showBet,
  winningCardIds,
  disconnected,
}: {
  player: HoldemPublicPlayer;
  view: HoldemView;
  size: "xs" | "sm" | "md";
  /** On the phone: the bet sits with the seat, and your own cards go beside your name. */
  showBet: boolean;
  winningCardIds: Set<string>;
  disconnected: boolean;
}) {
  // Whose turn it is shows on the seat itself: its name box turns brass.
  const isTurn = view.phase === "betting" && view.currentTurnId === p.id;
  const isViewer = view.viewerId === p.id;
  const busted = p.status === "busted";
  const won = view.result?.won[p.id];
  const move = view.lastActions[p.id]?.move;
  const tag = move ? MOVE_LABEL[move] : undefined;
  const handOver = view.phase !== "betting";
  const overlap = size === "md" ? "-ml-4" : "-ml-3";
  const small = size === "xs";
  const mine = showBet && !small;
  // The oval and the phone list are both on the page; each moves its own buttons.
  const scope = showBet ? "list" : "oval";

  return (
    <div className={clsx("relative flex w-max items-center", mine ? "gap-4" : "flex-col", small ? "gap-1.5" : !mine && "gap-2.5", (busted || p.folded) && "opacity-50")}>
      <div className={clsx("flex items-end", small ? "min-h-10" : "min-h-14")}>
        {busted ? (
          <span className="text-sm text-ash">Out</span>
        ) : !p.inHand || p.folded ? null : p.hand ? (
          p.hand.map((c, i) => (
            <div key={`${view.handNumber}-${c.id}`} className={clsx(i > 0 && overlap)}>
              <DealtCard
                slot={handSlot(p.id, i)}
                card={c}
                size={size}
                highlight={handOver && winningCardIds.has(c.id) ? "match" : null}
                dimmed={handOver && winningCardIds.size > 0 && !winningCardIds.has(c.id)}
              />
            </div>
          ))
        ) : (
          [0, 1].map((i) => (
            <div key={`${view.handNumber}-back-${i}`} className={clsx(i > 0 && overlap)}>
              <DealtCard slot={handSlot(p.id, i)} card={null} faceUp={false} size={size} />
            </div>
          ))
        )}
      </div>

      <div
        className={clsx(
          "relative flex flex-col items-center",
          small ? "w-20 rounded-xl px-1.5 py-0.5" : "min-w-24 rounded-2xl px-3 py-1.5",
          isTurn ? "bg-brass ring-2 ring-brass-lit" : won ? "bg-leather ring-2 ring-brass-lit" : "bg-leather",
        )}
      >
        {/* The blinds glide to their next seats each hand. */}
        {(view.smallBlindId === p.id || view.bigBlindId === p.id) && !busted && view.phase !== "lobby" && (
          <motion.span layoutId={`${scope}-${view.bigBlindId === p.id ? "bb" : "sb"}`} transition={GLIDE} className={clsx("absolute", small ? "-top-3.5 left-1" : "-top-2.5 left-2")}>
            <BlindTag kind={view.bigBlindId === p.id ? "bb" : "sb"} amount={view.bigBlindId === p.id ? view.bigBlind : view.smallBlind} />
          </motion.span>
        )}
        <div className={clsx("flex items-baseline gap-1.5", small ? "max-w-full" : "max-w-36")}>
          <span data-seat-of={p.id} className={clsx("truncate font-bold", small ? "text-xs" : "text-base", isTurn ? "text-smoke" : "text-parchment")}>{p.name}</span>
          {isViewer && <span className={clsx("text-xs", isTurn ? "text-smoke/75" : "text-brass-lit")}>you</span>}
          {p.isBot && !small && <span className={clsx("text-xs", isTurn ? "text-smoke/75" : "text-brass-lit")}>{DIFFICULTY_LABEL[p.botDifficulty ?? "medium"]}</span>}
        </div>
        {!busted && <span className={clsx("font-display leading-tight font-bold tabular-nums", small ? "text-base" : "text-lg", isTurn ? "text-smoke" : "text-brass-lit")}>{chips(p.chips)}</span>}
        {disconnected && !busted && <span className="text-xs text-parchment">Reconnecting…</span>}
      </div>

      {/* Kept even when empty, so a seat doesn't change height as moves come and go. */}
      <div className={clsx("flex items-center", mine ? "min-w-16 flex-col items-start gap-1" : "h-5")}>
        {won ? (
          <span className="text-sm font-bold text-brass-lit">+{chips(won)}</span>
        ) : small && p.bet > 0 ? (
          <BetChips amount={p.bet} />
        ) : tag && !busted ? (
          <span className={clsx("text-xs font-bold", move === "all_in" ? "text-bone" : "text-parchment")}>{tag}</span>
        ) : null}
        {mine && p.bet > 0 && <BetChips amount={p.bet} />}
      </div>
    </div>
  );
}

/** A small stack of chips with the amount, in front of a seat. */
function BetChips({ amount }: { amount: number }) {
  return (
    <div className="flex items-center gap-1.5 rounded-full bg-black/35 py-0.5 pr-2.5 pl-1" aria-label={`Bet ${chips(amount)}`}>
      <span aria-hidden className="relative h-4 w-4">
        <span className="absolute inset-0 translate-y-0.5 rounded-full bg-brass-deep" />
        <span className="absolute inset-0 rounded-full border-2 border-dashed border-bone/80 bg-brass" />
      </span>
      <span className="text-sm font-bold text-bone tabular-nums">{chips(amount)}</span>
    </div>
  );
}

interface CenterProps {
  view: HoldemView;
  winningCardIds: Set<string>;
}

function Center({ view, winningCardIds }: CenterProps) {
  return (
    <div className="flex w-full flex-col items-center gap-4 text-center">
      <div className="flex items-start gap-4">
        <DeckPile />
        <Board view={view} winningCardIds={winningCardIds} />
        <BurnPile count={view.burnCount} round={view.handNumber} />
      </div>
      <Pots view={view} />
      <BlindsNews view={view} className="h-7 translate-y-2" />
    </div>
  );
}

/** The same felt on a phone: the pot sits between the deck and the burn pile. */
function PhoneCenter({ view, winningCardIds }: CenterProps) {
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      <Board view={view} winningCardIds={winningCardIds} />
      <div className="grid w-full grid-cols-[2.75rem_1fr_2.75rem] items-center gap-1.5">
        <DeckPile />
        <div className="flex min-h-18 flex-col items-center justify-center gap-1">
          <Pots view={view} />
          <BlindsNews view={view} className="min-h-5" />
        </div>
        <BurnPile count={view.burnCount} round={view.handNumber} />
      </div>
    </div>
  );
}

function Board({ view, winningCardIds }: CenterProps) {
  const handOver = view.phase !== "betting";
  return (
    <ul aria-label="Board" className="flex gap-1.5">
      {Array.from({ length: 5 }, (_, i) => {
        const c = view.board[i];
        return (
          <li key={c ? `${view.handNumber}-${c.id}` : `empty-${i}`}>
            {c ? (
              <DealtCard
                slot={tableSlot(i)}
                card={c}
                size="sm"
                highlight={handOver && winningCardIds.has(c.id) ? "match" : null}
                dimmed={handOver && winningCardIds.size > 0 && !winningCardIds.has(c.id)}
              />
            ) : (
              <div className="h-14 w-10 rounded-md border border-dashed border-bone/25" />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Pots({ view }: { view: HoldemView }) {
  // What's already in the middle: everything bet on earlier streets.
  const settled = view.players.filter((p) => p.inHand).map((p) => ({ id: p.id, amount: p.totalBet - p.bet, folded: p.folded }));
  const { pots } = buildPots(settled);
  const middle = settled.reduce((n, c) => n + c.amount, 0);
  if (view.phase !== "betting" || middle === 0) return null;
  return (
    <div className="space-y-0.5">
      {pots.length <= 1 ? (
        <p className="font-display text-3xl font-extrabold text-bone tabular-nums">Pot {chips(middle)}</p>
      ) : (
        pots.map((pot, i) => (
          <p key={i} className={clsx("font-display font-extrabold text-bone tabular-nums", i === 0 ? "text-3xl" : "text-xl")}>
            {i === 0 ? "Main pot" : "Side pot"} {chips(pot.amount)}
          </p>
        ))
      )}
    </div>
  );
}

/** The blinds, quietly, while they're news: until someone makes a real move this hand. The row keeps its height. */
function BlindsNews({ view, className }: { view: HoldemView; className: string }) {
  const rise = nextBlindRise(view.settings, view.handNumber);
  const blindsNews =
    view.phase === "betting" && view.street === "preflop" && Object.values(view.lastActions).every((a) => a.move === "small_blind" || a.move === "big_blind");

  return (
    <div className={clsx("flex items-center justify-center", className)}>
      <AnimatePresence>
        {blindsNews && (
          <motion.p
            key={view.handNumber}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.6 } }}
            className="rounded-full bg-black/25 px-3 py-0.5 text-xs text-bone/80 tabular-nums"
          >
            Small blind {chips(view.smallBlind)} · Big blind {chips(view.bigBlind)}
            {rise && (
              <span className="text-bone/55">
                {" "}
                · {chips(rise.small)}/{chips(rise.big)} in {rise.handsLeft} {rise.handsLeft === 1 ? "hand" : "hands"}
              </span>
            )}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

/** How the blinds move to their next seats. */
const GLIDE = { type: "spring", stiffness: 140, damping: 22 } as const;

/** Marks the small or big blind on its seat: a small tab on the name box. */
function BlindTag({ kind, amount }: { kind: "sb" | "bb"; amount: number }) {
  const label = kind === "sb" ? "Small blind" : "Big blind";
  return (
    <span
      title={`${label} ${chips(amount)}`}
      className={clsx(
        "block rounded-full px-1.5 py-px text-[10px] leading-tight font-bold whitespace-nowrap shadow",
        kind === "sb" ? "bg-smoke text-brass-lit ring-1 ring-brass-lit/60" : "bg-brass-lit text-smoke",
      )}
    >
      {label}
    </span>
  );
}
