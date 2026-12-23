/**
 * Category-Specific Brief Suggestions & Placeholders
 * Situations to film for each kind of business. An idea never states a price, a discount, a guarantee or a quality claim:
 * whatever is clicked becomes the brief, and the shop hasn't said any of that.
 */

export function getCategoryBriefSuggestions(businessType, businessName, town, offer) {
  const brand = (businessName && businessName.trim()) || 'your brand';
  const city = (town && town.trim()) || '';
  const citySuffix = city ? ` in ${city}` : '';
  const bType = (businessType || '').toLowerCase();

  // 1. Healthcare, Clinic, Pharmacy & Medical (High Priority - protects against 'care' substring collisions)
  if (
    bType.includes('health') ||
    bType.includes('clinic') ||
    bType.includes('pharmacy') ||
    bType.includes('doctor') ||
    bType.includes('hospital') ||
    bType.includes('medical') ||
    bType.includes('dental') ||
    bType.includes('chemist') ||
    bType.includes('medicine') ||
    bType.includes('practo') ||
    bType.includes('diagnostic') ||
    bType.includes('pathology') ||
    bType.includes('consultation') ||
    bType.includes('telehealth') ||
    bType.includes('pediatric')
  ) {
    return {
      placeholder: `e.g. Show why patients come to ${brand}${citySuffix}. Say which doctor or service it is for, how to book, your timings and the offer if there is one...`,
      suggestions: [
        `Show how easy it is to book a doctor consultation with us, from home or at the clinic`,
        `Show a caring doctor patiently listening to a worried parent`,
        `Someone keeps putting off a health checkup, and finally books one`,
        `Explain one common health question in simple words, and say when to see a doctor`,
        `Show ordering medicine from home instead of going out in the rain`,
        `Show what a first visit looks like for someone who feels nervous`,
      ],
    };
  }

  // 2. Jewellery & Accessories
  if (bType.includes('jewel') || bType.includes('gold') || bType.includes('ornament') || bType.includes('diamond') || bType.includes('silver')) {
    return {
      placeholder: `e.g. Announce our festive collection at ${brand}${citySuffix}. Say which pieces, the offer and its last date, and whether the pieces are hallmarked...`,
      suggestions: [
        `Show our lightweight jewellery being tried on for a festive evening`,
        `Show a heartwarming story of a husband surprising his wife with a delicate necklace`,
        `Announce our wedding season offer on necklaces`,
        `Show everyday gold and silver pieces that go with office clothes`,
        `A mother brings her old jewellery and chooses a new design`,
        `Show a daughter choosing bridal jewellery with her parents`,
      ],
    };
  }

  // 3. Sarees, Ethnic & Bridal Wear
  if (bType.includes('saree') || bType.includes('ethnic') || bType.includes('bridal') || bType.includes('lehenga') || bType.includes('silk')) {
    return {
      placeholder: `e.g. Show our wedding and festive sarees at ${brand}${citySuffix}. Say the fabric, the price or offer, its last date and the occasion...`,
      suggestions: [
        `Showcase our new bridal saree collection for the wedding season`,
        `Announce our festive offer on partywear sarees`,
        `Show a daughter helping her mother choose a saree at ${brand}`,
        `Show light sarees that are easy to wear to the office`,
        `Show a bride trying lehengas with her friends`,
      ],
    };
  }

  // 4. Clothing & Fashion Apparel
  if (bType.includes('clothing') || bType.includes('apparel') || bType.includes('fashion') || bType.includes('boutique') || bType.includes('tailor')) {
    return {
      placeholder: `e.g. Launch our new collection at ${brand}${citySuffix}. Say what is new, the price or offer, its last date and who it is for...`,
      suggestions: [
        `Launch our new festive collection`,
        `Someone orders the wrong size online, then finds the right fit at ${brand}`,
        `Announce our festive sale and its last day`,
        `Show college students putting together an everyday outfit on a budget`,
        `Show one shirt worn to work, to dinner and on a trip`,
      ],
    };
  }

  // 5. Sweets, Bakery & Confectionery
  if (bType.includes('sweet') || bType.includes('bakery') || bType.includes('mithai') || bType.includes('cake') || bType.includes('snack')) {
    return {
      placeholder: `e.g. Create a festive video for ${brand}${citySuffix}. Say which sweets, the price, the last order date and where you deliver...`,
      suggestions: [
        `Show fresh sweets being packed into festive gift hampers`,
        `Create a funny family video about sneaking the last piece of Kaju Katli from the box`,
        `Announce our festival gift boxes and the last day to order`,
        `Show the kitchen early in the morning, before the shop opens`,
        `Show a birthday cake being finished just in time`,
      ],
    };
  }

  // 6. Restaurants, Cafes & Dining
  if (bType.includes('restaurant') || bType.includes('cafe') || bType.includes('kitchen') || bType.includes('food') || bType.includes('dining') || bType.includes('diner') || bType.includes('hotel')) {
    return {
      placeholder: `e.g. Show why people come to ${brand}${citySuffix}. Say the dish to try, the offer, the days it runs and how to book or order...`,
      suggestions: [
        `Showcase our signature dish and a family sharing it`,
        `Create a fun video of friends arguing over who gets the last bite of our platter`,
        `Announce our weekend special`,
        `Show how one regional recipe is cooked, step by step`,
        `Show a small dinner celebration at our place`,
      ],
    };
  }

  // 7. Kirana, Supermarkets & Grocery
  if (bType.includes('kirana') || bType.includes('grocery') || bType.includes('supermarket') || (bType.includes('mart') && !bType.includes('smart')) || bType.includes('provisions')) {
    return {
      placeholder: `e.g. Show why neighbours shop at ${brand}${citySuffix}. Say what you stock, how to order, where you deliver and the offer...`,
      suggestions: [
        `Show a family doing the monthly grocery shopping at ${brand}`,
        `A husband remembers forgotten grocery items through a quick WhatsApp list`,
        `Announce our festive offer on cooking oil, staples and dry fruit`,
        `Show vegetables and fruit being laid out in the morning`,
      ],
    };
  }

  // 8. Salon, Parlour & Spa
  if (bType.includes('salon') || bType.includes('parlour') || bType.includes('spa') || bType.includes('beauty') || bType.includes('hair')) {
    return {
      placeholder: `e.g. Promote our festive makeover and bridal packages at ${brand}${citySuffix}. Say what is included, the price, the last date and how to book...`,
      suggestions: [
        `Show a bride getting ready with her family around her at ${brand}`,
        `Announce our festive beauty package`,
        `A busy professional finally takes an hour for herself`,
        `Show a new haircut before a big interview`,
      ],
    };
  }

  // 9. Skincare, Cosmetics & Wellness
  if (bType.includes('skin') || bType.includes('cosmetic') || bType.includes('wellness') || bType.includes('ayurveda') || bType.includes('derma')) {
    return {
      placeholder: `e.g. Introduce our skincare from ${brand}. Say who it is for, how it feels, the price and where to buy. Add only claims you can prove...`,
      suggestions: [
        `Show how our serum fits into a busy morning`,
        `Someone compares labels and chooses the simple one`,
        `Launch our festive skincare gift kit`,
        `Answer one doubt people have before buying our product`,
      ],
    };
  }

  // 10. Mobile, Electronics & Appliances
  if (((bType.includes('mobile') && !bType.includes('auto')) || bType.includes('smartphone') || bType.includes('laptop') || bType.includes('electronics') || bType.includes('appliance') || bType.includes('gadget'))) {
    return {
      placeholder: `e.g. Show why people buy their gadgets at ${brand}${citySuffix}. Say the product, the price, the exchange or EMI offer and its last date...`,
      suggestions: [
        `Show someone trying a phone in the shop before buying it at ${brand}`,
        `Announce our festive exchange offer`,
        `Someone helps their parents move to a new smartphone, with friendly guidance`,
        `Show our team setting up a new laptop for a student`,
      ],
    };
  }

  // 11. Home Decor, Furniture & Interior
  if (bType.includes('decor') || bType.includes('furniture') || bType.includes('modular') || bType.includes('interior') || bType.includes('furnishing')) {
    return {
      placeholder: `e.g. Show a home makeover by ${brand}${citySuffix}. Say what you make, the material, the price or offer and how to book a visit...`,
      suggestions: [
        `Show how a modular kitchen makes room in a small flat`,
        `Show a family's first dinner at their new dining table`,
        `Create a cosy festive home makeover with new lights and curtains`,
        `Show a room before and after the furniture arrives`,
      ],
    };
  }

  // 12. Real Estate, Builders & Properties
  if (bType.includes('real estate') || bType.includes('builder') || bType.includes('property') || bType.includes('developer')) {
    return {
      placeholder: `e.g. Show our homes at ${brand}${citySuffix}. Say the location, the configuration, possession status, your RERA number and how to book a visit...`,
      suggestions: [
        `Show a family walking through a ready-to-move flat for the first time`,
        `Test the commute from the gate on a weekday morning`,
        `Announce site visits this weekend`,
        `Children pick their rooms while the adults measure the kitchen`,
      ],
    };
  }

  // 13. Education, Coaching & Tuition
  if (
    bType.includes('education') ||
    bType.includes('coaching') ||
    bType.includes('tuition') ||
    bType.includes('school') ||
    bType.includes('academy') ||
    bType.includes('institute') ||
    bType.includes('class') ||
    bType.includes('learning') ||
    bType.includes('training')
  ) {
    return {
      placeholder: `e.g. Show what learning is like at ${brand}${citySuffix}. Say the course, the batch dates, the fees or offer and how to join...`,
      suggestions: [
        `Show a teacher clearing one doubt before the exam at ${brand}`,
        `Invite parents and students to a demo class`,
        `A shy student asks a first question in our coaching class`,
        `Announce our new batch and the last date to join`,
      ],
    };
  }

  // 14. Fitness, Gym & Yoga
  if (bType.includes('gym') || bType.includes('fitness') || bType.includes('yoga') || bType.includes('workout')) {
    return {
      placeholder: `e.g. Invite people to join ${brand}${citySuffix}. Say the offer, its last date, the timings and who the batches are for...`,
      suggestions: [
        `Someone packs the gym bag every Sunday, and finally goes on Monday`,
        `Announce our new membership offer`,
        `Show a friendly group workout and how a beginner is welcomed`,
        `Show the first ten minutes of a new member's first day`,
      ],
    };
  }

  // 15. Automobile, Bikes & Garage Services (Strictly check non-care words to prevent collision with 'healthcare' or 'skincare')
  const isAutomobile =
    (bType.includes('auto') ||
      bType.includes('bike') ||
      bType.includes('garage') ||
      bType.includes('mechanic') ||
      bType.includes('motor') ||
      /\b(cars?|vehicles?|motorcycles?|scooters?|dealership|detailing)\b/i.test(bType)) &&
    !bType.includes('care');

  if (isAutomobile) {
    return {
      placeholder: `e.g. Highlight what is on at ${brand}${citySuffix}. Say the vehicle or service, the price or offer, its last date and how to book...`,
      suggestions: [
        `Show a family taking delivery of their new vehicle for the festival`,
        `Show a dusty car leaving our workshop shining`,
        `Announce our exchange offer on two-wheelers`,
        `Show how a regular servicing visit works, start to finish`,
      ],
    };
  }

  // Universal fallback tailored to brand name and city
  return {
    placeholder: `e.g. Announce your offer, or show why people choose ${brand}${citySuffix}. Say what you sell, the price, the last date and what to do next...`,
    suggestions: [
      `Show the moment a customer finds what they were looking for at ${brand}`,
      `Announce our offer and its last day`,
      `Tell the true story of how ${brand} started`,
      `Show one everyday problem that ${brand} solves`,
    ],
  };
}

export function getBriefSuggestions(businessType, businessName, town, offer) {
  try {
    return getCategoryBriefSuggestions(businessType, businessName, town, offer) || {
      placeholder: 'Tell us what you want to promote, explain, announce or show.',
      suggestions: [
        'Show the moment a customer finds what they were looking for',
        'Announce our offer and its last day',
        'Tell the true story of how our brand started',
        'Show one everyday problem that our brand solves',
      ],
    };
  } catch (err) {
    console.warn('[getBriefSuggestions] fallback on error:', err);
    return {
      placeholder: 'Tell us what you want to promote, explain, announce or show.',
      suggestions: [
        'Show the moment a customer finds what they were looking for',
        'Announce our offer and its last day',
        'Tell the true story of how our brand started',
        'Show one everyday problem that our brand solves',
      ],
    };
  }
}
