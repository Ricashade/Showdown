"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { motion, type PanInfo } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { GAMES, type GameId } from "@/lib/games";
import { PlayingCard } from "@/components/ui/PlayingCard";
import { RoomLink } from "@/components/ui/RoomTransition";
import { cards } from "@/components/rules/sample-cards";
import { HOW_TO } from "@/components/party/how-to";
import { JoinWithCode } from "./JoinWithCode";
import { GAME_ART } from "./game-art";

interface Slide {
  id: GameId;
  /** Face-up cards for the showcase, plus how many face down. */
  show: string;
  hidden: number;
  /** "How to play" goes to this page instead of the game's dialog (HOW_TO). */
  rulesHref?: string;
  /** The button's wording, if not "How to play & demo". */
  howToLabel?: string;
}

const slide = (id: GameId, extra?: Pick<Slide, "rulesHref" | "howToLabel">): Slide => ({ id, ...GAME_ART[id], ...extra });

const SLIDES: Slide[] = [
  slide("texas-holdem"),
  slide("bs-poker", { rulesHref: "/rules" }),
  slide("blackjack"),
  slide("garbage"),
  slide("rummy"),
  slide("war"),
  slide("go-fish", { howToLabel: "Learn to play" }),
  slide("thirteen"),
  slide("speed"),
  slide("bouillotte"),
];

const SLIDE_KEY = "showdown:menu-slide";

/** Holding an arrow key: one game this often (ms), slow enough for each to settle into view. */
const HOLD_STEP_MS = 380;

/** How the side games sit: pushed out most of a card's width, smaller and dimmed (darkened, not see-through, so the background stays behind them). */
const PEEK = { x: 92, scale: 0.8, brightness: 0.35 };

/** Where each game sits relative to the current one: 0 in front, −1 / +1 peeking at the sides. */
function offsetOf(i: number, index: number) {
  const n = SLIDES.length;
  let d = (i - index + n) % n;
  if (d > n / 2) d -= n;
  return d;
}

/** The main menu: the current game up front, its neighbours peeking either side. */
export function GameCarousel() {
  const [index, setIndex] = useState(0);
  // No animation until the remembered game is back in front.
  const [settled, setSettled] = useState(false);
  const [dialog, setDialog] = useState<"join" | "howto" | null>(null);
  const current = SLIDES[index];
  const HowTo = HOW_TO[current.id];
  // Last offsets, so a card that wraps round (left peek → right peek) jumps instead of sweeping across.
  const lastOffsets = useRef<Record<string, number>>({});
  useEffect(() => {
    lastOffsets.current = Object.fromEntries(SLIDES.map((s, i) => [s.id, offsetOf(i, index)]));
  }, [index]);

  // Come back to the game you left from.
  useEffect(() => {
    try {
      const saved = SLIDES.findIndex((s) => s.id === sessionStorage.getItem(SLIDE_KEY));
      if (saved > 0) setIndex(saved);
    } catch {
      // Storage blocked: start at the first game.
    }
    const t = setTimeout(() => setSettled(true), 50);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem(SLIDE_KEY, current.id);
    } catch {
      // Not critical.
    }
  }, [current.id]);

  const go = useCallback((step: number) => setIndex((i) => (i + step + SLIDES.length) % SLIDES.length), []);

  // A held arrow key moves through the games at a steady pace, not at the keyboard's repeat rate.
  const lastKeyStep = useRef(0);
  useEffect(() => {
    if (dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest("input, textarea, [role=tablist]")) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      const now = performance.now();
      if (e.repeat && now - lastKeyStep.current < HOLD_STEP_MS) return;
      lastKeyStep.current = now;
      go(e.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialog, go]);

  const onDragEnd = (_: unknown, { offset, velocity }: PanInfo) => {
    if (offset.x < -80 || velocity.x < -500) go(1);
    else if (offset.x > 80 || velocity.x > 500) go(-1);
  };

  const arrow = "grid size-11 shrink-0 sm:size-12 place-items-center rounded-full bg-smoke-raised text-bone ring-1 ring-leather-lit transition hover:bg-leather hover:ring-brass";

  return (
    <main className="relative flex h-dvh flex-col overflow-hidden px-4 pt-6 pb-4 sm:px-8">
      <PointerLight />

      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-8 sm:gap-12">
        <h1 className="text-center font-display text-7xl leading-[0.8] font-extrabold tracking-tight text-bone sm:text-9xl lg:text-[10rem]">Showdown</h1>

        <section aria-roledescription="carousel" aria-label="Games" className="relative grid w-full max-w-[50rem] place-items-center px-3 md:px-0">
          {SLIDES.map((s, i) => {
            const offset = offsetOf(i, index);
            const front = offset === 0;
            const last = lastOffsets.current[s.id];
            const wrapped = last !== undefined && Math.abs(offset - last) > 1;
            const opacity = Math.abs(offset) <= 1 ? 1 : 0;
            return (
              <motion.div
                key={s.id}
                initial={false}
                animate={{ x: `${offset * PEEK.x}%`, scale: front ? 1 : PEEK.scale, filter: `brightness(${front ? 1 : PEEK.brightness})`, opacity: wrapped ? [0, opacity] : opacity }}
                transition={!settled ? { duration: 0 } : wrapped ? { duration: 0.25 } : { type: "spring", stiffness: 260, damping: 32 }}
                style={{ zIndex: front ? 10 : 0 }}
                drag={front ? "x" : false}
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.25}
                onDragEnd={front ? onDragEnd : undefined}
                onClick={front ? undefined : () => go(offset)}
                aria-hidden={!front}
                className={clsx("col-start-1 row-start-1 w-full touch-pan-y", !front && "cursor-pointer")}
              >
                <article
                  inert={!front}
                  aria-roledescription="slide"
                  aria-label={`${i + 1} of ${SLIDES.length}: ${GAMES[s.id].title}`}
                  className="felt rounded-[2.5rem] p-6 sm:p-10"
                >
                  <SlideFace slide={s} onJoin={() => setDialog("join")} onHowTo={() => setDialog("howto")} />
                </article>
              </motion.div>
            );
          })}
        </section>
      </div>

      {/* Previous / next flank the dots, so every way to move between games sits together under the cards. Dots are narrower on a phone so all ten fit. */}
      <nav aria-label="Choose a game" className="relative mt-4 flex items-center justify-center sm:mt-6 sm:gap-2">
        <button onClick={() => go(-1)} aria-label="Previous game" className={clsx(arrow, "mr-1 sm:mr-3")}>
          <ChevronLeft className="size-6" />
        </button>
        {SLIDES.map((s, i) => (
          <button
            key={s.id}
            onClick={() => setIndex(i)}
            aria-label={GAMES[s.id].title}
            aria-current={i === index}
            className="grid min-h-11 min-w-6 place-items-center sm:min-w-11"
          >
            <span className={clsx("block h-2.5 rounded-full transition-all", i === index ? "w-5 bg-brass sm:w-9" : "w-2.5 bg-bone/40 hover:bg-bone/70")} />
          </button>
        ))}
        <button onClick={() => go(1)} aria-label="Next game" className={clsx(arrow, "ml-1 sm:ml-3")}>
          <ChevronRight className="size-6" />
        </button>
      </nav>

      {dialog === "join" && <JoinWithCode onClose={() => setDialog(null)} />}
      {dialog === "howto" && !current.rulesHref && <HowTo onClose={() => setDialog(null)} />}
    </main>
  );
}

/** One game's card: its name, a hand of its cards, and the ways in. */
function SlideFace({ slide, onJoin, onHowTo }: { slide: Slide; onJoin: () => void; onHowTo: () => void }) {
  const info = GAMES[slide.id];
  const secondary = "flex min-h-14 items-center rounded-full border-2 border-bone/60 px-6 text-base font-bold text-bone transition hover:border-bone";
  return (
    <>
      <div className="flex items-center justify-between gap-6">
        <h2 className="min-w-0 font-display text-6xl leading-[0.9] font-extrabold text-bone sm:text-7xl lg:text-8xl">{info.title}</h2>
        <Showcase slide={slide} />
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <RoomLink href={info.path} className="flex min-h-14 items-center rounded-full bg-brass px-8 font-display text-2xl font-bold text-smoke transition hover:bg-brass-lit">
          Play
        </RoomLink>
        <button onClick={onJoin} className={secondary}>
          Join with code
        </button>
        {slide.rulesHref ? (
          <Link href={slide.rulesHref} className={secondary}>
            {slide.howToLabel ?? "How to play & demo"}
          </Link>
        ) : (
          <button onClick={onHowTo} className={secondary}>
            {slide.howToLabel ?? "How to play & demo"}
          </button>
        )}
      </div>
    </>
  );
}

/** A soft lamp that drifts after the mouse. Touch screens keep the fixed overhead lamp. */
function PointerLight() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let target = { x: window.innerWidth / 2, y: window.innerHeight * 0.3 };
    let pos = { ...target };
    let frame = 0;
    const paint = () => {
      el.style.setProperty("--lx", `${pos.x}px`);
      el.style.setProperty("--ly", `${pos.y}px`);
    };
    // Ease toward the pointer so the light trails it a little, like a lamp being swung over.
    const step = () => {
      pos = { x: pos.x + (target.x - pos.x) * 0.12, y: pos.y + (target.y - pos.y) * 0.12 };
      paint();
      frame = Math.hypot(target.x - pos.x, target.y - pos.y) > 0.5 ? requestAnimationFrame(step) : 0;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      target = { x: e.clientX, y: e.clientY };
      if (reduce) {
        pos = { ...target };
        paint();
      } else if (!frame) frame = requestAnimationFrame(step);
    };
    paint();
    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute inset-0"
      style={{ background: "radial-gradient(240px circle at var(--lx, 50%) var(--ly, 30%), rgba(214, 182, 127, 0.11), rgba(214, 182, 127, 0.06) 25%, rgba(214, 182, 127, 0.025) 50%, rgba(214, 182, 127, 0.008) 75%, transparent)" }}
    />
  );
}

/** A little hand of the game's cards, fanned. */
function Showcase({ slide }: { slide: Slide }) {
  const faceUp = cards(slide.show);
  const n = faceUp.length + slide.hidden;
  return (
    <div aria-hidden className="hidden shrink-0 pt-2 pr-2 sm:flex [@media(max-height:640px)]:hidden">
      {[...faceUp, ...Array.from({ length: slide.hidden }, () => null)].map((c, i) => (
        <div key={i} className={clsx(i > 0 && "-ml-8")} style={{ transform: `rotate(${(i - (n - 1) / 2) * 8}deg) translateY(${Math.abs(i - (n - 1) / 2) * 6}px)` }}>
          <PlayingCard card={c} faceUp={c !== null} size="lg" dealDelay={0.15 + i * 0.07} />
        </div>
      ))}
    </div>
  );
}
