/**
 * Selectable years for a model, from its cars' year ranges.
 * A range without year_to is still current: it runs until next year (next model year).
 */
export function vehicleYears(
  ranges: Array<{ yearFrom: number; yearTo: number | null }>,
  currentYear: number,
): number[] {
  const years = new Set<number>();
  for (const { yearFrom, yearTo } of ranges) {
    for (let y = yearFrom; y <= (yearTo ?? currentYear + 1); y++) years.add(y);
  }
  return [...years].sort((a, b) => b - a);
}
