import { INDUSTRIES } from './industries.js';

/**
 * Every kind of business the app offers when someone sets up their profile (STANDARD_BUSINESS_CATEGORIES in
 * UrlResearchModal.jsx, in the same order), and where the website talks about it. A test keeps the two in step.
 * The six with their own section are in industries.js; the others have a shorter entry here.
 */
const MORE = {
  grocery: {
    lead: 'Show the moment someone runs out, not the shelves. Then say how fast you can help.',
    brief: 'Fresh fruit and vegetables from our store in Indiranagar, at your door in 45 minutes. Order on WhatsApp before 8 pm. For people who cook after work.',
    idea: ['The missing lemon', 'Guests are on the way and the dal is ready. There is just one thing missing.'],
    include: 'Delivery areas, timings and how to order',
  },
  electronics: {
    lead: 'People compare for days. Show one thing the product changes at home, then the price.',
    brief: 'The new 55-inch TV range is at our store in Kochi, from ₹42,990, with installation the next day. For families replacing an old TV.',
    idea: ['The argument about the remote', 'Three people, one sofa and a very old TV. By Sunday they are fighting over the seat instead.'],
    include: 'The model, the price, and what the warranty covers',
  },
  healthcare: {
    lead: 'Be calm and clear. Explain one worry in plain words, and say how to book.',
    brief: 'Weekend dental check-ups at our clinic in Pune, 9 am to 2 pm, by appointment. For people who keep putting it off.',
    idea: ['The call she kept postponing', 'It has been on her list since March. The appointment takes less time than the worrying did.'],
    include: 'The doctor or service, timings, and no promises about results',
  },
  education: {
    lead: 'Parents and students want to know what a normal week looks like. Show one.',
    brief: 'A new weekend data analytics batch at our institute in Hyderabad. 12 weeks, live classes, 20 seats, starts on the 10th. For working people changing careers.',
    idea: ['Saturday, 9 am', 'Everyone else is asleep. She opens her laptop, and one question finally makes sense.'],
    include: 'Course length, class size, start date and fees',
  },
  automobile: {
    lead: 'Nobody enjoys leaving their car with a stranger. Show how you keep them informed.',
    brief: 'Full car service with pick-up and drop in Gurugram, from ₹3,999. You get photos of every part we change. For people without a free Saturday.',
    idea: ['What did you change?', 'He expects a long bill and a short answer. He gets a photo of each part instead.'],
    include: 'The price, what it covers, and pick-up areas',
  },
};

/** [app category, name on the website, section on /industries] */
const LIST = [
  ['Saree, Clothing & Apparel', 'Fashion and clothing', 'fashion'],
  ['Jewellery & Accessories', 'Jewellery and accessories', 'jewellery'],
  ['Sweets, Bakery & Restaurant', 'Food, bakeries and restaurants', 'food'],
  ['Kirana, Grocery & Supermarket', 'Grocery and supermarkets', 'grocery'],
  ['Electronics, Mobile & Appliances', 'Electronics and appliances', 'electronics'],
  ['Salon, Spa & Beauty', 'Beauty, skincare and salons', 'skincare'],
  ['Healthcare, Clinic & Pharmacy', 'Clinics and healthcare', 'healthcare'],
  ['Real Estate & Home Decor', 'Real estate and home decor', 'real-estate'],
  ['Gym, Fitness & Yoga', 'Gyms, fitness and yoga', 'fitness'],
  ['Education, Coaching & Tuition', 'Education and coaching', 'education'],
  ['Automobile & Garage', 'Cars, bikes and garages', 'automobile'],
];
export const CATEGORIES = LIST.map(([app, name, slug]) => ({ app, name, slug, ...(INDUSTRIES.some((i) => i.slug === slug) ? {} : MORE[slug]) }));
export const MORE_CATEGORIES = CATEGORIES.filter((c) => c.brief);
