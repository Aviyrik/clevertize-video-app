import React from 'react';
import SiteLayout from './SiteLayout.jsx';
import { PAGES } from './pages.jsx';

/** One page of the public website, by address. */
export default function SitePage({ path }) {
  const at = path.replace(/\/+$/, '') || '/';
  const page = PAGES.find((p) => p.path === at);
  if (!page) return null;
  return <SiteLayout path={at} tone={page.tone}><div className="st-page">{page.render()}</div></SiteLayout>;
}
