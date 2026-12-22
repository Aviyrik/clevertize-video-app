/**
 * The sample ads that play on the website: a shop photo cut into three shots and an end card, with the lines from that
 * industry's sample brief. `at` picks the part of the photo (object-position), `from`/`to` the zoom, `on` where it zooms.
 */
export const SAMPLE_ADS = {
  food: {
    shop: 'Sweet shop', offer: 'Order by the 20th', where: 'Gift boxes, Indore',
    shots: [
      { line: 'Four in the morning.', at: '78% 50%', on: '50% 60%', from: 1.02, to: 1.16 },
      { line: 'The street is asleep.', at: '44% 100%', on: '55% 92%', from: 1.5, to: 1.3 },
      { line: 'The kadhai is not.', at: '6% 80%', on: '20% 80%', from: 1.12, to: 1.3 },
    ],
  },
  fashion: {
    shop: 'Saree shop', offer: '20% off silk sarees', where: 'Till Sunday, Jaipur',
    shots: [
      { line: '“We are only looking today.”', at: '45% 50%', on: '50% 62%', from: 1.15, to: 1.32 },
      { line: 'Forty minutes later,', at: '26% 100%', on: '50% 95%', from: 1.7, to: 1.5 },
      { line: 'she is choosing a second one.', at: '48% 50%', on: '60% 60%', from: 1.7, to: 1.9 },
    ],
  },
  jewellery: {
    shop: 'Jewellery shop', offer: '15% off making charges', where: 'This Dhanteras, Coimbatore',
    shots: [
      { line: 'She says it suits her mother.', at: '31% 20%', on: '50% 22%', from: 1.25, to: 1.45 },
      { line: 'Her mother says it suits her.', at: '88% 80%', on: '50% 80%', from: 1.3, to: 1.12 },
      { line: 'Grandmother is already wearing it.', at: '0% 60%', on: '45% 65%', from: 1.15, to: 1.35 },
    ],
  },
  fitness: {
    shop: 'Gym', offer: 'Three months for the price of two', where: 'New Year offer, Pune',
    shots: [
      { line: 'Every Sunday night he packs the bag.', at: '76% 50%', on: '50% 40%', from: 1.02, to: 1.14 },
      { line: 'Every Monday it stays by the door.', at: '36% 60%', on: '55% 60%', from: 1.7, to: 1.5 },
      { line: 'Until it doesn’t.', at: '66% 30%', on: '50% 24%', from: 1.5, to: 1.75 },
    ],
  },
  skincare: {
    shop: 'Skincare brand', offer: 'Vitamin C serum, ₹499', where: 'Light, not sticky',
    shots: [
      { line: 'Six half-used bottles on her shelf.', at: '20% 50%', on: '50% 60%', from: 1, to: 1.12 },
      { line: 'She explains why she stopped.', at: '20% 40%', on: '50% 38%', from: 2, to: 1.75 },
      { line: 'Then she picks up this one.', at: '18% 70%', on: '50% 66%', from: 1.35, to: 1.55 },
    ],
  },
  'real-estate': {
    shop: 'Flats', offer: 'Visit this weekend', where: '2 and 3 BHK near Whitefield',
    shots: [
      { line: 'We leave the gate at 8.30.', at: '24% 100%', on: '50% 85%', from: 1.35, to: 1.15 },
      { line: 'On a Tuesday.', at: '100% 40%', on: '60% 45%', from: 1.05, to: 1.2 },
      { line: 'Let’s see what happens.', at: '62% 100%', on: '50% 90%', from: 1.6, to: 1.4 },
    ],
  },
};
export const AD_ORDER = ['food', 'fashion', 'jewellery', 'fitness', 'skincare', 'real-estate'];
export const SHOTS_IN_AD = 4; // three shots and the end card
