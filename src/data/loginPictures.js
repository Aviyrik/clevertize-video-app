// The pictures drifting behind the log-in form. They are the website's own pictures (public/photos), made with AI.
// `label` is only the kind of business. `focus` is the part to keep when a wide picture is cut to a tall card.
const at = (label, photo, focus) => ({ label, focus, src: `/photos/${photo}-800.webp` });

export const LOGIN_PICTURES = [
  at('Beauty brand', 'hero-founder', '32% 50%'),
  at('Real estate', 'real-estate', '78% 50%'),
  at('Jewellery', 'jewellery', '55% 50%'),
  at('Coffee', 'coffee', '50% 50%'),
  at('Agency', 'plan-studio', '45% 50%'),
  at('Chocolate', 'food', '55% 50%'),
  at('Fitness studio', 'fitness', '52% 50%'),
  at('Startup', 'hero-team', '32% 50%'),
  at('Fashion label', 'fashion', '45% 50%'),
  at('Skincare', 'skincare', '60% 50%'),
  at('Brand team', 'plan-growth', '76% 50%'),
];
