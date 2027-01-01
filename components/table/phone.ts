/**
 * Seats across the top of a phone, in even rows of up to four (five players make 3 and 2, not 4
 * and 1). Goes on the wrapping list as its widest width; seats are w-20 with gap-x-1.5.
 */
export function phoneRows(seats: number): { maxWidth: string } {
  const across = seats <= 4 ? 4 : Math.ceil(seats / Math.ceil(seats / 4));
  return { maxWidth: `${across * 5 + (across - 1) * 0.375}rem` };
}
