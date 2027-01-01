"use client";

import clsx from "clsx";
import { AnimatePresence, motion } from "framer-motion";
import type { BsPokerView, PublicPlayer } from "@/lib/bs-poker-game";
import { bidLabel } from "@/lib/bs-poker-engine";
import { isWildCard } from "@/lib/bs-poker-engine";
import { tableSlot } from "@/lib/deal-plan";
import { BurnPile, DealtCard, DeckPile } from "@/components/table/deal";
import { phoneRows } from "@/components/table/phone";
import { PlayerSeat, wildLabel, type SeatHighlights } from "./PlayerSeat";

interface GameTableProps {
  view: BsPokerView;
  highlights: SeatHighlights | null;
  /** Online play: who is currently connected. */
  connectedIds?: Set<string>;
}

/** Rotate seats so the viewer sits at the bottom of the table. */
function seatOrder(players: PublicPlayer[], anchorId: string | null): PublicPlayer[] {
  const i = Math.max(0, players.findIndex((p) => p.id === anchorId));
  return [...players.slice(i), ...players.slice(0, i)];
}

export function GameTable({ view, highlights, connectedIds }: GameTableProps) {
  const ordered = seatOrder(view.players, view.viewerId);
  const revealing = view.phase !== "bidding";

  const seat = (p: PublicPlayer, size: "xs" | "sm" | "md", beside = false) => (
    <PlayerSeat
      player={p}
      round={view.round}
      settings={view.settings}
      isTurn={view.currentTurnPlayerId === p.id}
      isViewer={view.viewerId === p.id}
      highlights={highlights}
      dimUnmatched={revealing}
      cardSize={size}
      beside={beside}
      disconnected={!!connectedIds && !connectedIds.has(p.id)}
    />
  );

  return (
    <section aria-label="Table">
      {/* Desktop: seats sit on the rail of an oval table. */}
      <div className="relative mx-auto hidden h-[clamp(24rem,calc(100dvh-22.5rem),40rem)] w-full max-w-5xl md:block">
        <div className="felt felt-line absolute inset-x-[5%] inset-y-[9%] rounded-[50%]" />
        <div className="absolute inset-x-[22%] inset-y-[27%] flex items-center justify-center">
          <TableCenter view={view} highlights={highlights} />
        </div>
        <ul>
          {ordered.map((p, i) => {
            const angle = Math.PI / 2 + (i * 2 * Math.PI) / ordered.length;
            const x = 50 + 45 * Math.cos(angle);
            const y = 50 + 41 * Math.sin(angle);
            return (
              // The near seat (yours) rests on the bottom edge, so nothing of it spills onto the panel below.
              <li
                key={p.id}
                className={clsx("absolute -translate-x-1/2", i === 0 ? "bottom-0" : "-translate-y-1/2")}
                style={i === 0 ? { left: "50%", zIndex: 20 } : { left: `${x}%`, top: `${y}%`, zIndex: 10 }}
              >
                {seat(p, i === 0 && view.viewerId ? "md" : "sm")}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Phone: everyone else in a row, the felt with the bid, then your own hand. */}
      <div className="isolate space-y-4 md:hidden">
        <ul className="mx-auto flex flex-wrap justify-center gap-x-1.5 gap-y-2" style={phoneRows(ordered.length - (view.viewerId ? 1 : 0))}>
          {ordered.slice(view.viewerId ? 1 : 0).map((p) => (
            <li key={p.id}>{seat(p, "xs")}</li>
          ))}
        </ul>
        <div className="felt mx-5 rounded-[1.75rem] px-3 py-3">
          <PhoneCenter view={view} highlights={highlights} />
        </div>
        {view.viewerId && <div className="sticky bottom-20 z-10 flex justify-center">{seat(ordered[0], ordered[0].cardCount > 5 ? "sm" : "md", true)}</div>}
      </div>
    </section>
  );
}

function SharedCards({ view, highlights }: { view: BsPokerView; highlights: SeatHighlights | null }) {
  const dim = !!highlights && highlights.cardIds.size > 0;
  return (
    <ul aria-label="Table cards" className="flex gap-1.5">
      {view.tableCards.map((c, i) => {
        const hit = highlights?.cardIds.has(c.id);
        const wild = highlights?.wilds.get(c.id);
        return (
          <li key={`${view.round}-${c.id}`}>
            <DealtCard
              slot={tableSlot(i)}
              card={c}
              size="sm"
              isWild={isWildCard(c, view.settings)}
              highlight={hit ? highlights!.kind : null}
              wildAs={wild ? wildLabel(wild) : undefined}
              dimmed={dim && !hit}
              dealDelay={0.15 + i * 0.07}
            />
          </li>
        );
      })}
    </ul>
  );
}

/** The dealer's spot: deck, the 5 shared face-up cards, and the burn pile. */
function TableCards({ view, highlights }: { view: BsPokerView; highlights: SeatHighlights | null }) {
  if (view.tableCards.length === 0) return null;
  return (
    <div className="flex items-start gap-4">
      <DeckPile />
      <SharedCards view={view} highlights={highlights} />
      <BurnPile count={view.burnCount} round={view.round} />
    </div>
  );
}

const nameOf = (view: BsPokerView, id: string) => view.players.find((p) => p.id === id)?.name ?? "";

/** The same felt on a phone: the bid sits between the deck and the burn pile. */
function PhoneCenter({ view, highlights }: { view: BsPokerView; highlights: SeatHighlights | null }) {
  const bid = view.currentBid;
  const before = view.phase === "bidding" ? view.bidHistory.at(-2) : undefined;
  return (
    <div className="flex flex-col items-center gap-3">
      <SharedCards view={view} highlights={highlights} />
      <div className="grid w-full grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2">
        <DeckPile />
        <div className="flex min-h-24 flex-col items-center justify-center text-center">
          <p className="font-display text-3xl leading-[1.05] font-extrabold text-balance text-bone">{bid ? bidLabel(bid.bid) : "No bids yet"}</p>
          {bid && <p className="mt-1 text-sm text-bone">bid by {nameOf(view, bid.playerId)}</p>}
          {before && (
            <p className="text-xs text-bone">
              {nameOf(view, before.playerId)}: {bidLabel(before.bid)}
            </p>
          )}
          {!bid && <p className="mt-1 text-sm text-bone">Round {view.round}</p>}
        </div>
        <BurnPile count={view.burnCount} round={view.round} />
      </div>
    </div>
  );
}

function TableCenter({ view, highlights }: { view: BsPokerView; highlights: SeatHighlights | null }) {
  const bid = view.currentBid;
  const earlier = view.bidHistory.slice(0, -1).slice(-3).reverse();

  return (
    <div className="flex w-full flex-col items-center text-center">
      <p className="mb-2 text-sm text-bone">Round {view.round}</p>
      <TableCards view={view} highlights={highlights} />
      <AnimatePresence mode="wait" initial={false}>
        {bid ? (
          <motion.div
            key={view.bidHistory.length}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="mt-3"
          >
            <p className="font-display text-5xl leading-none font-extrabold text-bone drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)] lg:text-6xl">
              {bidLabel(bid.bid)}
            </p>
            <p className="mt-2 text-base text-bone">
              bid by {nameOf(view, bid.playerId)}
            </p>
          </motion.div>
        ) : (
          <motion.div key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-3">
            <p className="font-display text-5xl leading-none font-extrabold text-bone">No bids yet</p>
          </motion.div>
        )}
      </AnimatePresence>

      {earlier.length > 0 && view.phase === "bidding" && (
        <ol aria-label="Earlier bids this round" className="mt-4 space-y-0.5 text-sm text-bone">
          {earlier.map((e, i) => (
            <li key={view.bidHistory.length - 1 - i}>
              {nameOf(view, e.playerId)}: {bidLabel(e.bid)}
            </li>
          ))}
        </ol>
      )}

    </div>
  );
}
