// Home food stock: how many meals are in the pantry. Eating needs one, a
// grocery run refills. Kept as plain constants so the shop's buy price and the
// agent's stock agree. No DOM, no Three.js.

/** Meals the pantry starts with. */
export const START_FOOD_STOCK = 2;
/** Meals one grocery run adds. */
export const GROCERY_MEALS = 6;
/** Food-security points (money need) one grocery run costs. */
export const GROCERY_COST = 12;
/** At or below this many meals the character starts thinking about shopping. */
export const LOW_FOOD_STOCK = 1;
