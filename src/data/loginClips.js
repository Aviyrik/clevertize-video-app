// Background clips for the login screen's clip wall.
//
// Stock footage from Coverr (https://coverr.co), picked once through the Coverr API
// and hotlinked from Coverr's CDN. The browser never calls the API and no API key is
// shipped: these are plain CDN links. `src` is Coverr's light 360p preview file, which
// is all a small, dimmed background card needs.
//
// `label` is only the kind of business. The clips are stock footage, not ads made with CleverCut, and the wall says so.

const cdn = (slug) => ({
  src: `https://cdn.coverr.co/videos/${slug}/360p.mp4`,
  poster: `https://cdn.coverr.co/videos/${slug}/thumbnail?width=640`,
});

export const COVERR_URL = 'https://coverr.co';

export const LOGIN_CLIPS = [
  { id: '1hzSvVyXva', label: 'Skincare D2C', ...cdn('user-ai-generation-0IwhHACz2N6l') },
  { id: 'O2znLScMSR', label: 'Electronics', ...cdn('coverr-woman-putting-on-headphones-6468') },
  { id: 'RbSJgHh5Nf', label: 'Real estate', ...cdn('user-ai-generation-bIStZ9igaGr5') },
  { id: 'j4QKugY5DI', label: 'Fintech app', ...cdn('coverr-male-hands-typing-on-a-smartphone-3876') },
  { id: 'jNCQ05yWYX', label: 'Jewellery', ...cdn('coverr-diverse-collection-of-rings-on-display') },
  { id: '8fJofGzq9M', label: 'Fitness studio', ...cdn('coverr-man-biking-in-the-gym-2972') },
  { id: 'aO3Auaf5ys', label: 'Coffee chain', ...cdn('coverr-coffee-machine-in-action-4632') },
  { id: '5Ic0LgEUgE', label: 'Automobile', ...cdn('coverr-electric-car-driving-in-the-dark-woods-668') },
  { id: 'NhNS42pYVy', label: 'Agency', ...cdn('user-ai-generation-PcuCvB12ZMyg') },
  { id: 'OnngKjBdTk', label: 'Restaurant', ...cdn('coverr-grilling-meat-on-skewers-2903') },
  { id: 'ivQHnXKOkS', label: 'Fashion retail', ...cdn('coverr-woman-looking-at-boots-in-the-mirror-9178') },
  { id: 'DtxWNmjQmr', label: 'Hotel & travel', ...cdn('coverr-resort-in-the-philippines-7789') },
];
