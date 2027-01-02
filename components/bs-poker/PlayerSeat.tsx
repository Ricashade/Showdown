"use client";

import clsx from "clsx";
import type { BsPokerSettings, WildAssignment } from "@/types/bs-poker";
import type { PublicPlayer } from "@/lib/bs-poker-game";
import { isWildCard } from "@/lib/bs-poker-engine";
import { DIFFICULTY_LABEL } from "@/lib/bot-ai";
import { rankShort, sortCards, suitSymbol } from "@/lib/cards";
import { type CardHighlight, type CardSize } from "@/components/ui/PlayingCard";
import { handSlot } from "@/lib/deal-plan";
import { DealtCard } from "@/components/table/deal";

export interface SeatHighlights {
  cardIds: Set<string>;
  kind: Exclude<CardHighlight, null>;
  wilds: Map<string, WildAssignment>;
}

interface PlayerSeatProps {
  player: PublicPlayer;
  round: number;
  settings: BsPokerSettings;
  isTurn: boolean;
  isViewer: boolean;
  highlights?: SeatHighlights | null;
  cardSize?: CardSize;
  /** Your own hand on a phone: the name goes beside the cards, to save height. */
  beside?: boolean;
  /** Fade cards that aren't part of the showdown hand. */
  dimUnmatched?: boolean;
  /** Online play: this player's connection dropped. */
  disconnected?: boolean;
}

export function wildLabel(w: WildAssignment) {
  return `${rankShort(w.rank)}${w.suit ? suitSymbol(w.suit) : ""}`;
}

export function PlayerSeat({
  player,
  round,
  settings,
  isTurn,
  isViewer,
  highlights,
  cardSize = "sm",
  beside = false,
  dimUnmatched,
  disconnected,
}: PlayerSeatProps) {
  const out = player.status === "eliminated";
  const onBrink = !out && player.cardCount >= settings.maxCards;
  const cards = player.hand ? sortCards(player.hand) : null;
  const compact = cardSize === "xs";
  const overlap = cardSize === "md" ? "-ml-6" : compact ? "-ml-4" : "-ml-5";
  // Only fade the rest when something is actually highlighted.
  const shouldDim = !!dimUnmatched && !!highlights && highlights.cardIds.size > 0;

  return (
    <div className={clsx("relative flex items-center", beside ? "justify-center gap-4" : "w-max flex-col", compact ? "w-20! gap-1.5" : !beside && "max-w-44 gap-2.5", out && "opacity-55")}>
      {/* Cards */}
      <div className={clsx("flex items-end", compact ? "min-h-10" : "min-h-14")}>
        {out && !cards?.length ? (
          <span className="text-sm text-ash">Out</span>
        ) : cards ? (
          cards.map((c, i) => {
            const wild = highlights?.wilds.get(c.id);
            const hit = highlights?.cardIds.has(c.id);
            return (
              <div key={`${round}-${c.id}`} className={clsx(i > 0 && overlap)} style={{ zIndex: i }}>
                <DealtCard
                  slot={handSlot(player.id, i)}
                  card={c}
                  size={cardSize}
                  isWild={isWildCard(c, settings)}
                  highlight={hit ? highlights!.kind : null}
                  wildAs={wild ? wildLabel(wild) : undefined}
                  dimmed={shouldDim && !hit}
                  dealDelay={i * 0.06}
                />
              </div>
            );
          })
        ) : (
          Array.from({ length: player.cardCount }, (_, i) => (
            <div key={`${round}-back-${i}`} className={clsx(i > 0 && overlap)} style={{ zIndex: i }}>
              <DealtCard slot={handSlot(player.id, i)} card={null} faceUp={false} size={cardSize} dealDelay={i * 0.06} />
            </div>
          ))
        )}
      </div>

      {/* Nameplate */}
      <div
        className={clsx(
          "flex flex-col items-center transition",
          compact ? "w-full rounded-xl px-1.5 py-0.5 text-center" : "rounded-2xl px-3 py-1.5",
          // Whose turn it is shows on the seat itself: its name box turns brass.
          isTurn ? "bg-brass ring-2 ring-brass-lit" : "bg-leather",
        )}
      >
        <div className={clsx("flex items-baseline", compact ? "max-w-full gap-1" : "max-w-40 gap-1.5")}>
          <span data-seat-of={player.id} className={clsx("truncate font-bold", compact ? "text-xs" : "text-base", isTurn ? "text-smoke" : "text-parchment")}>{player.name}</span>
          {isViewer && <span className={clsx("text-xs", isTurn ? "text-smoke/75" : "text-brass-lit")}>you</span>}
          {player.isBot && !compact && <span className={clsx("text-xs", isTurn ? "text-smoke/75" : "text-brass-lit")}>{DIFFICULTY_LABEL[player.botDifficulty ?? "medium"]}</span>}
        </div>
        {onBrink && (
          <span className={clsx("text-xs font-bold", isTurn ? "text-smoke" : "text-chip-lit")}>{compact ? "One loss left" : `One more loss and ${isViewer ? "you're" : "they're"} out`}</span>
        )}
        {out && <span className="text-xs text-ash">Out in round {player.eliminatedInRound}</span>}
        {disconnected && !out && <span className="text-xs text-parchment">Reconnecting…</span>}
      </div>

    </div>
  );
}
