import React from 'react';
import { INDUSTRIES } from './industries.js';
import { GUIDES } from './guides.jsx';

/** Pieces shared by the home page and the inner pages. */
export const IndustryTiles = () => (
  <ul className="st-tiles">
    {INDUSTRIES.map((i) => (
      <li key={i.slug}><a href={`/industries/${i.slug}`} data-tone={i.photo}><span className="st-tile-photo"><img src={`/photos/${i.photo}.webp`} alt="" loading="lazy" /></span><span className="st-tile-name">{i.name}</span></a></li>
    ))}
  </ul>
);

const GUIDE_LOOK = [['fashion', 'fashion'], ['real-estate', 'real-estate'], ['jewellery', 'jewellery'], ['food', 'food']];
export const GuideCards = ({ level = 2 }) => {
  const H = `h${level}`;
  return (
    <ul className="st-guides">
      {GUIDES.map((g, i) => {
        const [tone, photo] = GUIDE_LOOK[i % GUIDE_LOOK.length];
        return <li key={g.slug}><a href={`/guides/${g.slug}`} data-tone={tone}><span><H>{g.title}</H><p>{g.summary}</p></span><img src={`/photos/${photo}-640.webp`} alt="" loading="lazy" /></a></li>;
      })}
    </ul>
  );
};

export const Closing = ({ tone = 'food', title = 'Start with one product and one offer', text = 'Write a few lines, see three scripts, and decide from there.', onStart }) => (
  <section className="st-closing" data-tone={tone}><div><h2>{title}</h2><p>{text}</p></div><a className="cc-btn cc-btn--primary cc-btn--lg" href="/#start" onClick={onStart}>Start an ad</a></section>
);
