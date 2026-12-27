import type { PlaceBuilder, PlaceId } from './place';

/** Each place is fetched only when it is first visited. */
export const BUILDERS: Record<PlaceId, PlaceBuilder> = {
  town: async (c) => (await import('./town')).buildTown(c),
  bedroom: async (c) => (await import('./bedroom')).buildBedroom(c),
  street: async (c) => (await import('./street')).buildStreet(c),
  cafe: async (c) => (await import('./cafe')).buildCafe(c),
  bookshop: async (c) => (await import('./bookshop')).buildBookshop(c),
  launderette: async (c) => (await import('./launderette')).buildLaunderette(c),
  redsea: async (c) => (await import('./redsea')).buildRedSea(c),
  siwa: async (c) => (await import('./siwa')).buildSiwa(c),
  stockholm: async (c) => (await import('./stockholm')).buildStockholm(c),
};
