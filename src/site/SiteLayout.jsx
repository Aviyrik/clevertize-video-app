import React from 'react';
import { Menu, X } from 'lucide-react';
import BrandMark from '../components/v2/BrandMark.jsx';
import { COMPANY } from './company.js';
import { INDUSTRIES } from './industries.js';
import { GUIDES } from './guides.jsx';
import './site.css';

const NAV = [['Product', '/product'], ['Industries', '/industries'], ['Pricing', '/pricing'], ['Guides', '/guides'], ['Help', '/contact']];
const FOOTER = [
  ['Product', [['How it works', '/product'], ['Director Mode', '/product#director'], ['Pricing', '/pricing'], ['Start an ad', '/#start'], ['Log in', '/login']]],
  ['Industries', INDUSTRIES.map((i) => [i.name, `/industries#${i.slug}`])],
  ['Guides', GUIDES.map((g) => [g.title, `/guides/${g.slug}`])],
  ['Company', [['About', '/about'], ['Help and contact', '/contact'], ['Clevertize', COMPANY.site]]],
  ['Policies', [['Terms of Service', '/terms'], ['Privacy Policy', '/privacy'], ['Refunds and cancellation', '/refunds'], ['Acceptable use', '/acceptable-use']]],
];
const outside = (href) => (href.startsWith('http') ? { target: '_blank', rel: 'noopener' } : {});

/** Header, footer and page frame for every public page. Links are plain links: each page is its own address. */
export default function SiteLayout({ path = '/', onLogin, onSignup, children }) {
  const go = (fn) => (fn ? (e) => { if (!(e.metaKey || e.ctrlKey || e.shiftKey)) { e.preventDefault(); fn(); } } : undefined);
  const here = (href) => (path === href || path.startsWith(`${href}/`) ? 'page' : undefined);
  const links = NAV.map(([name, href]) => <a key={href} href={href} aria-current={here(href)}>{name}</a>);
  return (
    <div className="lp">
      <a className="st-skip" href="#main">Skip to content</a>
      <header className="lp-top">
        <a className="lp-brand" href="/" aria-label="CleverCut home"><BrandMark size={32} title="" /><span>CleverCut</span></a>
        <nav className="lp-nav" aria-label="Main">{links}</nav>
        <div className="lp-account">
          <a className="cc-btn cc-btn--ghost st-login" href="/login" onClick={go(onLogin)}>Log in</a>
          <a className="cc-btn cc-btn--secondary" href="/login" onClick={go(onSignup)}>Sign up</a>
          <details className="st-menu">
            <summary aria-label="Menu"><Menu size={20} aria-hidden="true" className="st-open" /><X size={20} aria-hidden="true" className="st-shut" /></summary>
            <nav aria-label="Main">{links}<a href="/about">About</a><a href="/login" onClick={go(onLogin)}>Log in</a></nav>
          </details>
        </div>
      </header>
      <main id="main" tabIndex={-1}>{children}</main>
      <footer className="st-foot">
        <div className="st-foot-cols">
          <div className="st-foot-brand">
            <span className="lp-brand"><BrandMark size={32} title="" /><span>CleverCut</span></span>
            <p>Video ads for Indian businesses, made by the advertising people at Clevertize.</p>
          </div>
          {FOOTER.map(([title, items]) => (
            <nav key={title} aria-label={title}>
              <h2>{title}</h2>
              <ul>{items.map(([name, href]) => <li key={href}><a href={href} {...outside(href)}>{name}</a></li>)}</ul>
            </nav>
          ))}
        </div>
        <div className="st-foot-end">
          <span>© 2026 {COMPANY.legalName}. <a href="/about#pictures">Most pictures here are made with AI.</a></span>
          <ul>{COMPANY.social.map(([name, href]) => <li key={name}><a href={href} {...outside(href)}>{name}</a></li>)}</ul>
        </div>
      </footer>
    </div>
  );
}
