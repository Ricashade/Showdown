"use client";

import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { AnimatePresence, motion } from "framer-motion";
import { Bot } from "lucide-react";
import type { Card, Rank } from "@/types/cards";
import type { GoFishAction, GoFishEvent } from "@/types/gofish";
import { knownRanks, rankOf, type GoFishLegal, type GoFishPublicPlayer, type GoFishView } from "@/lib/gofish-engine";
import { rankShort, sortCards } from "@/lib/cards";
import { DIFFICULTY_LABEL } from "@/lib/bot-ai";
import { PlayingCard } from "@/components/ui/PlayingCard";
import { bubbleFor, plural } from "./words";

type Ask = Extract<GoFishEvent, { kind: "ask" }>;

interface GoFishTableProps {
  view: GoFishView;
  /** Whose hand is shown at the bottom. */
  focusId: string | null;
  legal: GoFishLegal;
  actingId: string | null;
  onAction: (action: GoFishAction) => void;
  connectedIds?: Set<string>;
}

export function GoFishTable({ view, focusId, legal, actingId, onAction, connectedIds }: GoFishTableProps) {
  const focus = view.players.find((p) => p.id === focusId) ?? null;
  const others = view.players.filter((p) => p.id !== focus?.id);
  const canAsk = legal.isMyTurn && !!actingId && actingId === focus?.id;
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";

  // Two clicks: who to ask, then which rank.
  const [target, setTarget] = useState<string | null>(null);
  const [rank, setRank] = useState<Rank | null>(null);
  useEffect(() => {
    // With just one person to ask, they're already picked.
    setTarget(canAsk && legal.targets.length === 1 ? legal.targets[0] : null);
    setRank(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.version, canAsk]);

  const lastAsk = useMemo(() => {
    const out: Record<string, Ask> = {};
    for (const e of view.log) if (e.kind === "ask") out[e.askerId] = e;
    return out;
  }, [view.log]);
  const latest = [...view.log].reverse().find((e): e is Ask => e.kind === "ask");
  const memory = useMemo(() => (view.settings.memoryHelper ? knownRanks(view.log) : {}), [view.log, view.settings.memoryHelper]);

  const ready = canAsk && !!target && rank !== null && legal.targets.includes(target) && legal.ranks.includes(rank);

  return (
    // On wider screens the felt takes the height the window leaves, and its rows spread evenly in it.
    <section
      aria-label="Table"
      className="felt felt-line relative mx-5 rounded-[2rem] px-2 py-3 max-md:isolate md:mx-4 md:rounded-[2.5rem] md:px-8 md:flex md:h-[calc(100dvh-12.75rem)] md:min-h-fit md:flex-col md:justify-between md:py-6"
    >
      {/* Four others go two and two on a phone. */}
      <ul className={clsx("flex flex-wrap items-start justify-center gap-x-1.5 gap-y-1.5 md:gap-x-6 md:gap-y-6", others.length === 4 && "max-md:mx-auto max-md:max-w-52")}>
        {others.map((p) => {
          const selectable = canAsk && legal.targets.includes(p.id);
          return (
            <li key={p.id}>
              <Seat
                player={p}
                view={view}
                bubble={lastAsk[p.id] ? bubbleFor(lastAsk[p.id], name) : null}
                goFish={latest?.targetId === p.id && latest.got === 0 ? latest.n : null}
                known={memory[p.id]}
                selectable={selectable}
                selected={selectable && target === p.id}
                onSelect={() => setTarget(p.id)}
                disconnected={!!connectedIds && !connectedIds.has(p.id)}
              />
            </li>
          );
        })}
      </ul>

      <Pond view={view} latest={latest ?? null} />

      {focus && (
        <div className="flex flex-col items-center gap-2 max-md:sticky max-md:bottom-20 max-md:z-10 md:gap-3">
          {focus.hand && (
            <Hand
              hand={focus.hand}
              bookSize={view.settings.bookSize}
              selectable={canAsk}
              selected={rank}
              onSelect={setRank}
              fresh={latest?.askerId === focus.id && latest.got > 0 ? latest.rank : null}
            />
          )}
          {/* Your ask button stays through others' turns, greyed out, so it doesn't come and go. */}
          {view.phase === "playing" && focus.id === actingId && (
            <div className="phone-bar">
            <button
              onClick={() => ready && onAction({ type: "ASK", playerId: actingId!, targetId: target!, rank: rank! })}
              disabled={!ready}
              className="min-h-12 rounded-full bg-brass px-3 font-display text-xl max-md:leading-tight font-bold text-smoke shadow-lg transition hover:bg-brass-lit disabled:opacity-40 max-md:w-full md:px-8 md:text-2xl"
            >
              {target && rank !== null ? `Ask ${name(target)} for ${plural(rank)}` : !target ? "Pick who to ask" : "Pick a rank from your hand"}
            </button>
            </div>
          )}
          {/* Your books sit beside your name box (which stays centred), so collecting them never grows the table. */}
          <div className="flex w-full flex-wrap items-center justify-center gap-2 md:grid md:grid-cols-[1fr_auto_1fr] md:gap-4">
            <span className="max-md:hidden" />
            {/* On a phone your own name would only push the cards down. */}
            <div className={clsx(focus.id === view.viewerId && "max-md:hidden")}>
              <Nameplate player={focus} view={view} you={focus.id === view.viewerId} />
            </div>
            <div className="justify-self-start">{focus.books.length > 0 && <Books books={focus.books} size={view.settings.bookSize} />}</div>
          </div>
        </div>
      )}
    </section>
  );
}

function Seat({
  player: p,
  view,
  bubble,
  goFish,
  known,
  selectable,
  selected,
  onSelect,
  disconnected,
}: {
  player: GoFishPublicPlayer;
  view: GoFishView;
  bubble: string | null;
  /** The ask this player just answered with "Go fish!" (to pop the bubble once per ask). */
  goFish: number | null;
  known?: Set<Rank>;
  selectable: boolean;
  selected: boolean;
  onSelect: () => void;
  disconnected: boolean;
}) {
  const isTurn = view.phase === "playing" && view.currentTurnId === p.id;
  const knownList = known ? [...known].sort((a, b) => a - b) : [];
  return (
    <div className="relative flex w-24 flex-col items-center gap-0.5 md:w-48 md:gap-1.5">
      <AnimatePresence>
        {goFish !== null && (
          <motion.span
            key={goFish}
            initial={{ scale: 0.4, opacity: 0, y: 8 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ type: "spring", stiffness: 500, damping: 18 }}
            className="absolute -top-2 right-0 z-10 rounded-2xl rounded-br-sm bg-bone px-2 py-0.5 font-display text-base font-extrabold text-smoke shadow-lg md:-top-4 md:px-3 md:py-1 md:text-lg"
          >
            🐟 Go fish!
          </motion.span>
        )}
      </AnimatePresence>

      <button
        onClick={onSelect}
        disabled={!selectable}
        aria-pressed={selectable ? selected : undefined}
        aria-label={`${p.name}, ${p.handCount} cards, ${p.books.length} books${selectable ? ". Ask them" : ""}`}
        className={clsx(
          "flex w-full flex-col items-center gap-1 rounded-2xl p-1 transition md:gap-1.5 md:rounded-3xl md:p-2",
          selectable && "hover:bg-black/20",
          selected && "bg-black/25 ring-3 ring-brass-lit shadow-[0_0_20px_rgba(214,182,127,0.6)]",
        )}
      >
        <div className="relative flex h-10 items-end pl-5 md:h-14" aria-hidden>
          {Array.from({ length: Math.min(p.handCount, 8) }, (_, i) => (
            <div key={i} className="-ml-5">
              <PlayingCard card={null} faceUp={false} size="seat" entrance={false} />
            </div>
          ))}
          {p.handCount > 0 && <span className="absolute bottom-1 left-1/2 ml-0.5 -translate-x-1/2 rounded-full bg-smoke px-2 font-display text-sm leading-5 font-bold text-bone tabular-nums md:hidden">{p.handCount}</span>}
          {p.handCount === 0 && <span className="-ml-5 pb-2 text-xs text-ash md:ml-0 md:pb-4 md:text-sm">No cards</span>}
        </div>
        {/* Whose turn it is shows on the seat itself: its name box turns brass. */}
        <div className={clsx("flex w-full flex-col items-center rounded-xl px-1.5 py-0.5 md:rounded-2xl md:px-3 md:py-1.5", isTurn ? "bg-brass ring-2 ring-brass-lit" : "bg-leather")}>
          <span data-seat-of={p.id} className={clsx("flex max-w-full items-center gap-1.5 truncate text-xs font-bold md:text-base", isTurn ? "text-smoke" : "text-bone")}>
            {p.isBot && <Bot className={clsx("size-4 shrink-0 max-md:hidden", isTurn ? "text-smoke/75" : "text-brass-lit")} aria-hidden />}
            <span className="truncate">{p.name}</span>
          </span>
          <span className={clsx("text-xs tabular-nums", isTurn ? "text-smoke" : "text-parchment")}>
            <span className="max-md:hidden">
              {p.handCount} {p.handCount === 1 ? "card" : "cards"} ·{" "}
            </span>
            {p.books.length} {p.books.length === 1 ? "book" : "books"}
            {p.isBot && <span className="max-md:hidden"> · {DIFFICULTY_LABEL[p.botDifficulty ?? "medium"]}</span>}
          </span>
          {disconnected && <span className="text-xs text-parchment">Reconnecting…</span>}
        </div>
      </button>

      {/* The last ask and what they're known to hold each keep a line, so seats don't grow as play goes on. */}
      <div className="flex h-7 w-full items-center max-md:hidden">
        {bubble && (
          <p title={`“${bubble}”`} className="w-full truncate rounded-2xl bg-black/30 px-3 py-1.5 text-center text-xs text-bone">
            “{bubble}”
          </p>
        )}
      </div>
      {view.settings.memoryHelper && (
        <div className="flex min-h-6 items-center md:h-6">
          {knownList.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-1" aria-label={`${p.name} is known to hold ${knownList.map(plural).join(", ")}`}>
              <span className="text-xs text-ash max-md:sr-only">Has</span>
              {knownList.map((r) => (
                <span key={r} className="rounded bg-bone px-1 font-display text-sm font-extrabold text-smoke md:rounded-md md:px-1.5">
                  {rankShort(r)}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The pond, and what the last ask did. */
function Pond({ view, latest }: { view: GoFishView; latest: Ask | null }) {
  const stack = Math.min(5, Math.ceil(view.pondCount / 8));
  return (
    <div className="my-2 flex min-h-20 items-center justify-center gap-6 md:min-h-0">
      <div className="flex flex-col items-center gap-1.5">
        <div className="relative h-14 w-10 md:h-20 md:w-14" role="img" aria-label={`The pond, ${view.pondCount} cards`}>
          {view.pondCount === 0 ? (
            <div className="absolute inset-0 rounded-lg border border-dashed border-bone/30" />
          ) : (
            Array.from({ length: stack }, (_, i) => (
              <div key={i} className="card-back absolute inset-0 rounded-lg ring-1 ring-black/40" style={{ transform: `translate(${i * 2}px, ${-i * 2}px) rotate(${(i % 2 ? 1 : -1) * i * 2}deg)` }} />
            ))
          )}
        </div>
        <span className="text-xs text-bone tabular-nums">Pond {view.pondCount}</span>
      </div>
      <AnimatePresence mode="wait">
        {latest?.lucky && latest.shown && (
          <motion.div key={latest.n} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-3">
            <PlayingCard card={latest.shown} size="md" startFaceDown revealDelay={0.2} />
            <span className="font-display text-2xl font-extrabold text-brass-lit">🍀 Lucky catch!</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Books({ books, size }: { books: Rank[]; size: 2 | 4 }) {
  const suits = ["S", "H", "D", "C"] as const;
  return (
    <ul aria-label="Your books" className="flex flex-wrap justify-center gap-1.5 md:justify-start md:gap-3">
      {books.map((r, i) => (
        <li key={`${r}-${i}`} className="flex rounded-lg bg-black/20 p-1 pl-5 md:rounded-xl md:pl-6">
          {suits.slice(0, size).map((s) => (
            <span key={s} className="-ml-4 md:-ml-6">
              <PlayingCard card={{ id: `${r}${s}`, kind: "standard", rank: r, suit: s }} size="seat" entrance={false} />
            </span>
          ))}
        </li>
      ))}
    </ul>
  );
}

/** Your hand, grouped by rank, with how close each rank is to a book. */
function Hand({
  hand,
  bookSize,
  selectable,
  selected,
  onSelect,
  fresh,
}: {
  hand: Card[];
  bookSize: 2 | 4;
  selectable: boolean;
  selected: Rank | null;
  onSelect: (r: Rank) => void;
  /** The rank you just took: those cards glow as they arrive. */
  fresh: Rank | null;
}) {
  const groups = new Map<Rank, Card[]>();
  for (const c of sortCards(hand).reverse()) groups.set(rankOf(c), [...(groups.get(rankOf(c)) ?? []), c]);
  return (
    <ul aria-label="Your hand" className="flex flex-wrap items-end justify-center gap-x-0.5 gap-y-1 md:gap-x-4 md:gap-y-5">
      {[...groups].map(([r, list]) => {
        const on = selected === r;
        const need = bookSize - list.length;
        return (
          <li key={r}>
            <motion.button
              onClick={() => onSelect(r)}
              disabled={!selectable}
              aria-pressed={selectable ? on : undefined}
              aria-label={`${plural(r)}: you hold ${list.length} of ${bookSize}${selectable ? ". Ask for these" : ""}`}
              animate={{ y: on ? -14 : 0 }}
              className={clsx("flex flex-col items-center rounded-2xl p-1 transition md:gap-1.5 md:p-1.5", selectable && "hover:bg-black/20", on && "bg-black/25 ring-3 ring-bone")}
            >
              <div className="flex pl-9 md:pl-8">
                {list.map((c) => (
                  <div key={c.id} className="-ml-9 md:-ml-8">
                    <PlayingCard card={c} size="md" highlight={fresh === r ? "match" : null} />
                  </div>
                ))}
              </div>
              {/* On a phone it sits over the cards' lower edge. */}
              <span className="rounded-full bg-black/35 px-2 text-xs font-bold text-bone tabular-nums max-md:relative max-md:-mt-3 max-md:bg-smoke">
                {list.length}/{bookSize}
                {need > 0 && <span className="text-parchment max-md:hidden"> · need {need}</span>}
              </span>
            </motion.button>
          </li>
        );
      })}
    </ul>
  );
}

function Nameplate({ player: p, view, you }: { player: GoFishPublicPlayer; view: GoFishView; you: boolean }) {
  const isTurn = view.phase === "playing" && view.currentTurnId === p.id;
  return (
    <div className={clsx("flex min-w-32 flex-col items-center rounded-2xl px-3 py-1.5", isTurn ? "bg-brass ring-2 ring-brass-lit" : "bg-leather")}>
      <span data-seat-of={p.id} className={clsx("text-base font-bold", isTurn ? "text-smoke" : "text-bone")}>
        {p.name}
        {you && <span className={clsx("ml-1.5 text-xs font-normal", isTurn ? "text-smoke/75" : "text-brass-lit")}>you</span>}
      </span>
      <span className={clsx("text-xs tabular-nums", isTurn ? "text-smoke" : "text-parchment")}>
        {p.books.length} {p.books.length === 1 ? "book" : "books"}
      </span>
    </div>
  );
}
