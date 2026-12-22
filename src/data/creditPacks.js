/**
 * The credit packs, shown on the public Pricing page and inside the app. One place to change them.
 * `price` is in rupees, before GST. While it is null the pack shows "Price coming soon" and can't be bought.
 */
export const CREDIT_PACKS = [
  { id: 'starter', name: 'Starter', credits: 5, text: 'Try a few ideas for one product.', price: null },
  { id: 'regular', name: 'Regular', credits: 10, text: 'A steady flow of ads for one shop.', price: null },
  { id: 'studio', name: 'Studio', credits: 25, text: 'For agencies and several brands.', price: null },
];
