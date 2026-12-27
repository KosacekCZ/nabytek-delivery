/**
 * What can be delivered. Models follow the user's product photos (2026-12-27).
 * Entries marked "real" use the shop's name and price; the rest are descriptions with placeholder prices.
 * `shape` picks the model in render/furniture.ts; `weight` is how often it turns up.
 */
export interface Product { name: string; price: number; shape: string; weight: number }

export const CATALOG: Product[] = [
  { name: 'Navy console desk', price: 6990, shape: 'console', weight: 10 },
  { name: 'Round slatted table', price: 12990, shape: 'roundTable', weight: 8 },
  { name: 'Stůl Cali', price: 8299, shape: 'crossTable', weight: 8 }, // real
  { name: 'Black bar stool', price: 3490, shape: 'blackStool', weight: 10 },
  { name: 'White kitchen cabinet', price: 4490, shape: 'kitchenUnit', weight: 10 },
  { name: 'Gold bar stool', price: 24990, shape: 'goldStool', weight: 4 },
  { name: 'Canari (2ks)', price: 4399, shape: 'ropeChair', weight: 9 }, // real, price for two
  { name: 'Cuenca', price: 3999, shape: 'bistroSet', weight: 8 }, // real
  { name: 'C16-160', price: 10499, shape: 'paddedBed', weight: 5 }, // real
  // A generic mattress, not a specific product.
  { name: 'Mattress', price: 7990, shape: 'mattress', weight: 9 },
  // Price from the product page.
  { name: 'Stone figure', price: 89, shape: 'stoneFigure', weight: 7 },
];
