// Columns of the compact carrier rows in city and ranking files. Its own tiny module so the list pages
// can read rows without downloading carrier-table.js (which re-exports it).

/** Columns of the compact rows in city and ranking files. */
export const ROW = { dot: 0, name: 1, city: 2, pu: 3, drv: 4, vi: 5, vo: 6, di: 7, do: 8, crashes: 9, rating: 10 };
