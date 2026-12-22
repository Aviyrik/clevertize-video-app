/**
 * The app's addresses. Shared by the browser (address bar <-> view) and the server
 * (which answers unknown addresses with a real 404), so the two never disagree.
 *
 * Views: 'hub' (creation hub), 'studio', 'projects', 'businesses', 'credits'. 'home', 'library' and
 * 'business' are older aliases still used in places.
 */

const VIEW_PATHS = {
  hub: '/',
  home: '/',
  studio: '/studio',
  projects: '/projects',
  library: '/projects',
  businesses: '/businesses',
  business: '/businesses',
  credits: '/credits',
};

// Screens opened from emailed links; handled by their own components
const LINK_PATHS = ['/verify-email', '/reset-password'];

const KNOWN_PATHS = ['/', '/studio', '/projects', '/businesses', '/credits', '/login', ...LINK_PATHS];

// The public website (src/site): separate pages anyone can read. The home page is '/', which is the hub once signed in.
const SITE_PATHS = [
  '/features', '/how-it-works', '/pricing', '/about', '/contact', '/help', '/terms', '/privacy', '/refunds', '/acceptable-use',
  '/industries', ...['fashion', 'jewellery', 'food', 'skincare', 'fitness', 'real-estate'].map((s) => `/industries/${s}`),
  '/guides', ...['how-to-write-a-video-ad-brief', 'video-ad-sizes-instagram-youtube', 'ai-ad-labels-india', 'festival-ad-calendar-2027'].map((s) => `/guides/${s}`),
];

function normalizePath(pathname) {
  const p = String(pathname || '/').split('?')[0].split('#')[0];
  if (p.length > 1 && p.endsWith('/')) return p.replace(/\/+$/, '') || '/';
  return p || '/';
}

function isKnownAppPath(pathname) {
  return KNOWN_PATHS.includes(normalizePath(pathname));
}

function isSitePath(pathname) {
  return SITE_PATHS.includes(normalizePath(pathname));
}

// The admin page is its own small app (src/admin). It is left out of KNOWN_PATHS on purpose: to everyone but an admin
// its address is "Page not found", like any other address that doesn't exist
function isAdminPath(pathname) {
  return normalizePath(pathname) === '/admin';
}

// The log-in screen, for someone signed out. Signed in, it is the hub.
function isLoginPath(pathname) {
  return normalizePath(pathname) === '/login';
}

// Address for a view. The studio's entry step renders the hub, so it lives at '/'.
function pathForView(view, studioStage) {
  if (view === 'studio' && studioStage === 'entry') return '/';
  return VIEW_PATHS[view] || '/';
}

// View for an address (null for link screens and unknown addresses)
function viewForPath(pathname) {
  const p = normalizePath(pathname);
  if (p === '/' || p === '/login') return 'hub';
  if (p === '/studio') return 'studio';
  if (p === '/projects') return 'projects';
  if (p === '/businesses') return 'businesses';
  if (p === '/credits') return 'credits';
  return null;
}

// View to open on a fresh page load. A reload mid-film can't restore unsaved studio state,
// so /studio opens the hub (where Recent Projects resumes drafts) rather than an empty studio.
function initialViewForPath(pathname) {
  const v = viewForPath(pathname);
  return v === 'projects' || v === 'businesses' || v === 'credits' ? v : 'hub';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { VIEW_PATHS, KNOWN_PATHS, SITE_PATHS, isSitePath, normalizePath, isKnownAppPath, isAdminPath, isLoginPath, pathForView, viewForPath, initialViewForPath };
}
