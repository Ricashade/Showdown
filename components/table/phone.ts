import { useEffect, useState } from "react";

/** True from the width where the computer layout starts (Tailwind's md). */
export function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return wide;
}

/** Your cards on a phone: one overlapping row, or two even ones past nine, so each stays easy to tap. */
export function phoneHand(cards: number): { step: number; maxWidth: number } {
  const CARD = 56;
  const ROOM = 292;
  const row = cards > 9 ? Math.ceil(cards / 2) : Math.max(1, cards);
  const shows = Math.min(40, Math.floor((ROOM - CARD) / Math.max(1, row - 1)));
  return { step: shows - CARD, maxWidth: row * shows + (CARD - shows) + 1 };
}

/**
 * Seats across the top of a phone, in even rows of up to four (five players make 3 and 2, not 4
 * and 1). Goes on the wrapping list as its widest width; seats are w-20 with gap-x-1.5.
 */
export function phoneRows(seats: number): { maxWidth: string } {
  const across = seats <= 4 ? 4 : Math.ceil(seats / Math.ceil(seats / 4));
  return { maxWidth: `${across * 5 + (across - 1) * 0.375}rem` };
}
