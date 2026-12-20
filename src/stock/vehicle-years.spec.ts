import { vehicleYears } from './vehicle-years.js';

describe('vehicleYears', () => {
  it('merges year ranges without repeats, newest first', () => {
    expect(
      vehicleYears(
        [
          { yearFrom: 2003, yearTo: 2005 },
          { yearFrom: 2004, yearTo: 2007 },
        ],
        2026,
      ),
    ).toEqual([2007, 2006, 2005, 2004, 2003]);
  });

  it('an open range runs until next year', () => {
    expect(vehicleYears([{ yearFrom: 2024, yearTo: null }], 2026)).toEqual([
      2027, 2026, 2025, 2024,
    ]);
  });

  it('without cars there are no years', () => {
    expect(vehicleYears([], 2026)).toEqual([]);
  });
});
