// Doc 19 §A4: the most plots one save may add, or change the price of.
export const MANY_UNITS_MAX = 500;
// MongoDB sends the first 101 records and waits to be asked for the rest: a
// second round trip for every estate with more plots than that. Asked for in
// one piece instead (a plot is under 1 KB; an answer may be 16 MB).
export const UNITS_IN_ONE_PIECE = 2000;
// How many plot numbers an answer names before it says "and N more".
export const NAMED_IN_ANSWER = 10;
