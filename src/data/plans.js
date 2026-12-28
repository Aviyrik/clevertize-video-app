/**
 * The plans, shown on the public Pricing page and on the Credits page inside the app. One place to change them.
 * PLACEHOLDER PRICES: chosen for the design, not yet agreed. Confirm them before subscriptions open.
 * `monthly` and `yearly` are rupees per month before GST; yearly is paid once for 12 months. One credit is one video.
 * `extra` is the price of one more video in a month where the plan's credits have run out.
 */
export const PLANS = [
  { id: 'free', name: 'Free', for: 'Write and read scripts for your business.', credits: 0, monthly: 0, yearly: 0, photo: 'plan-free', gets: ['No videos included', 'Add an invite code to make videos', 'No card needed'] },
  { id: 'starter', name: 'Starter', for: 'One brand with something new every week.', credits: 4, monthly: 2999, yearly: 2599, extra: 799, photo: 'plan-starter', gets: ['4 videos every month', 'Unused videos carry over', 'Extra videos at ₹799 each'] },
  { id: 'growth', name: 'Growth', for: 'Brands that advertise all the time.', credits: 10, monthly: 6999, yearly: 6199, extra: 749, popular: true, photo: 'plan-growth', gets: ['10 videos every month', 'Unused videos carry over', 'Extra videos at ₹749 each'] },
  { id: 'studio', name: 'Studio', for: 'Agencies and teams with several brands.', credits: 25, monthly: 16499, yearly: 14999, extra: 699, photo: 'plan-studio', gets: ['25 videos every month', 'Unused videos carry over', 'Extra videos at ₹699 each'] },
];
export const rupees = (n) => `₹${n.toLocaleString('en-IN')}`;
/** What the yearly price saves against paying monthly, in whole percent, for the plan that saves most. */
export const YEARLY_SAVING = Math.max(...PLANS.filter((p) => p.monthly).map((p) => Math.floor((1 - p.yearly / p.monthly) * 100)));
