import React, { useEffect, useRef, useState } from 'react';
import { Building2, CalendarDays, Check, FileText, Link as LinkIcon, ImagePlus, PenLine, ShieldCheck } from 'lucide-react';
import SiteLayout from '../site/SiteLayout.jsx';
import { COMPANY } from '../site/company.js';
import { INDUSTRIES } from '../site/industries.js';
import { CATEGORIES } from '../site/categories.js';
import Story from './Story.jsx';
import { MotionButton, useInView, useRotation, useSteps, useStill } from '../site/motion.jsx';
import { cleanWebsiteLink, keepLandingStart, waitingLandingStart } from '../utils/landingStart.js';

const STARTS = [
  {
    kind: 'brief',
    tab: 'Write a brief',
    Icon: PenLine,
    label: 'What is the ad for?',
    placeholder: 'What do you sell, what is the offer, and who is it for?',
    button: 'Start with this brief',
    empty: 'Write a line about what you sell, or use the example.',
  },
  {
    kind: 'url',
    tab: 'Product link',
    Icon: LinkIcon,
    label: 'Link to the product page',
    placeholder: 'Paste a product link from Amazon or your own store',
    button: 'Start with this product',
    empty: 'Paste the link to one product page first.',
  },
  {
    kind: 'script',
    tab: 'Paste a script',
    Icon: FileText,
    label: 'Your script',
    placeholder: 'Paste the script you already have, in any language. Scene notes and dialogue can stay as they are.',
    button: 'Start with this script',
    empty: 'Paste your script here first.',
  },
];

// The brands across the top. How they are chosen: each stands for one of the app's own business categories
// (site/categories.js), no category twice, and the five are those whose sector advertises the most in India (TAM AdEx 2025
// and 2026: food, personal care, personal accessories and jewellers, clothing) plus homes, which people
// plan and compare for months. Order: the ones that sell online first, as they need new ads most often.
// Each: picture, name, how far across the picture the face is (%), the brief that goes in the box, and its category.
const BRANDS = [
  ['hero-founder', 'Skincare', 29, 'Launching a vitamin C face serum for oily skin, ₹899. For women aged 20 to 30 who shop online.', 'skincare'],
  ['hero-designer', 'Fashion', 38, 'Our wedding edit is live: hand-embroidered jackets, made to order, from ₹18,500. Free shipping till Sunday.', 'fashion'],
  ['hero-jewellery', 'Jewellery', 40, 'Gold necklaces for this wedding season, from ₹85,000, BIS hallmarked. Private viewings in Jaipur all week.', 'jewellery'],
  ['hero-chef', 'Food', 63, 'Our new tasting menu starts this Friday. Seven courses, ₹2,800. For a dinner people will talk about.', 'food'],
  ['hero-team', 'Homes', 33, 'Full home interiors in Mumbai, designed and fitted in 60 days. For people getting their keys soon.', 'real-estate'],
];

// "Offer ends Sunday", in the languages an ad can be in
const TONGUES = [
  ['English', 'en', 'Offer ends Sunday'], ['Hindi', 'hi', 'ऑफ़र रविवार तक'], ['Hinglish', 'hi-Latn', 'Offer Sunday tak'], ['Marathi', 'mr', 'ऑफर रविवारपर्यंत'],
  ['Gujarati', 'gu', 'ઓફર રવિવાર સુધી'], ['Bengali', 'bn', 'অফার রবিবার পর্যন্ত'], ['Punjabi', 'pa', 'ਆਫ਼ਰ ਐਤਵਾਰ ਤੱਕ'], ['Tamil', 'ta', 'சலுகை ஞாயிறு வரை'],
  ['Telugu', 'te', 'ఆఫర్ ఆదివారం వరకు'], ['Kannada', 'kn', 'ಆಫರ್ ಭಾನುವಾರದವರೆಗೆ'], ['Malayalam', 'ml', 'ഓഫർ ഞായറാഴ്ച വരെ'],
];
const CHECKS = ['Dialogue is in the language you chose', 'Every claim comes from your brief', 'No fake testimonials', 'Your must-say points are in a scene', 'Lines sound like people, not brochures', 'The ending answers the opening', 'Settings and characters stay the same', 'The scenes fit the length'];
const RULES = [['Say', 'Free alterations'], ['Say', 'Till Sunday only'], ['Don’t say', 'Cheapest in Pune'], ['Don’t show', 'Other brands']];
const OCCASIONS = ['Diwali', 'Wedding season', 'Onam', 'Eid', 'Navratri', 'Monsoon', 'Pongal', 'Store opening', 'Durga Puja', 'New Year', 'Raksha Bandhan', 'Anniversary sale'];
const SHAPES = [['tall', '9:16', 'Reels, Shorts and Stories'], ['square', '1:1', 'Instagram and Facebook feeds'], ['wide', '16:9', 'YouTube and your website']];
const FIT = [
  ['Use CleverCut when', ['The offer is this week, not next quarter', 'You want to compare three scripts before spending', 'You need the same ad in two languages', 'The product photo is all you have', 'You run ads often and the old one is tired']],
  ['Hire a film crew when', ['Your real store, chef or founder has to be on screen', 'A known face is part of the deal', 'The film will run on TV or in cinemas', 'You are filming a customer’s true story']],
];

const QUESTIONS = [
  ['Do I need to know how to write a script?', 'No. Say what you sell in your own words and you get three scripts to pick from. If you want to change single lines yourself, use Director Mode.'],
  ['Can I use a script I already have?', 'Yes. Paste it in and it is laid out scene by scene for you to read. When you are happy with it, you make the video.'],
  ['Do I see the scenes before the video is made?', 'You read them. The script says what happens in each scene, what is said and how long it lasts, but there are no pictures or previews. You see the pictures for the first time in the finished video.'],
  ['What happens when I paste a product link?', 'CleverCut opens that one page, reads what the product is and what the page says about it, and takes the product photo. It drafts the brief from that, and you correct it before any script is written. It works best with a page for a single product.'],
  ['Which languages can the ad be in?', 'English, Hindi, Hinglish, Marathi, Gujarati, Bengali, Punjabi, Tamil, Telugu, Kannada and Malayalam.'],
  ['How long can the video be?', '15, 20 or 30 seconds, in vertical, square or wide. If you add your logo, a 5-second closing scene comes on top.'],
  ['How long does it take to make?', 'Scripts take a minute or two. The video usually takes four to eight minutes.'],
  ['Will the people in the ad be real?', 'No. The people and places are made by AI, so nobody has to be cast, paid or filmed. If you need your own staff or shop on screen, a crew is the better choice.'],
  ['Can I use the ad anywhere?', 'Yes. The scripts and videos made for you are yours to use, including in paid ads on Instagram, Facebook and YouTube.'],
  ['Is it free?', 'Signing up and writing scripts is free. Making a video uses a credit, and a new account starts with 0. You get credits with a plan or an invite code.'],
  ['When do I need an account?', 'When you start. It takes a minute, and whatever you typed here is waiting for you inside.'],
];

/** Types the example out letter by letter each time it changes. Complete from the start when motion is off. */
function useTyped(text) {
  const still = useStill();
  const first = useRef(text);
  const [n, setN] = useState(text.length);
  useEffect(() => {
    if (first.current === text) return undefined;
    first.current = null;
    if (still) { setN(text.length); return undefined; }
    setN(0);
    const t = setInterval(() => setN((v) => { if (v >= text.length) clearInterval(t); return v + 1; }), 22);
    return () => clearInterval(t);
  }, [text, still]);
  return text.slice(0, n);
}

/** One tall picture for each brand, side by side across the whole screen. The open one is wide; press another to open it. */
function Brands({ at, moving, pick }) {
  return (
    <div className="hb" role="group" aria-label="Example brands">
      {BRANDS.map(([photo, name, face], i) => (
        <button key={photo} type="button" aria-pressed={i === at} className={moving && i === at ? 'moving' : ''} style={{ '--face': `${face}%`, '--shift': `-${face}%` }} onClick={() => pick(i)}>
          <span className="hb-pic"><img src={`/photos/${photo}.webp`} srcSet={`/photos/${photo}-800.webp 800w, /photos/${photo}.webp 1670w`} sizes="66vw" alt="" loading="eager" fetchPriority={i ? 'low' : 'high'} /></span>
          <span className="hb-name">{name}</span>
        </button>
      ))}
    </div>
  );
}

/** A small version of the box that stays at the bottom of the screen while the real one is out of sight. */
function StickyStart({ onStart, show }) {
  const [text, setText] = useState('');
  const ref = useRef(null);
  const submit = (e) => {
    e.preventDefault();
    if (!text.trim()) { ref.current?.focus(); return; }
    keepLandingStart('brief', text.trim());
    onStart('brief');
  };
  return (
    <form className={`lp-bar${show ? ' on' : ''}`} onSubmit={submit} inert={show ? undefined : true} aria-label="Start an ad">
      <input ref={ref} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="What are you selling?" aria-label="What is the ad for?" />
      <button type="submit" className="cc-btn cc-btn--primary">Start an ad</button>
    </form>
  );
}

function StartBox({ onStart, example }) {
  const typed = useTyped(example);
  const kept = useRef(waitingLandingStart()).current;
  const [kind, setKind] = useState(kept?.kind || 'brief');
  const [texts, setTexts] = useState({ brief: (typeof window !== 'undefined' && window.__typedEarly) || '', url: '', script: '', ...(kept ? { [kept.kind]: kept.text } : {}) });
  const [error, setError] = useState('');
  const fieldRef = useRef(null);
  const tabRefs = useRef({});
  const start = STARTS.find((s) => s.kind === kind);

  const pick = (next) => {
    setKind(next);
    setError('');
  };
  const onTabKey = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = STARTS.findIndex((s) => s.kind === kind);
    const next = STARTS[(i + step + STARTS.length) % STARTS.length].kind;
    pick(next);
    tabRefs.current[next]?.focus();
  };
  const type = (value) => {
    setTexts((t) => ({ ...t, [kind]: value }));
    if (error) setError('');
  };
  const submit = (e) => {
    e.preventDefault();
    const typed = texts[kind].trim();
    const text = kind === 'url' ? cleanWebsiteLink(typed) : typed;
    if (!text) {
      setError(kind === 'url' && typed ? 'That doesn’t look like a link. Open the product page and copy its address.' : start.empty);
      fieldRef.current?.focus();
      return;
    }
    keepLandingStart(kind, text);
    onStart(kind);
  };

  const field = {
    ref: fieldRef,
    id: 'lp-start-field',
    value: texts[kind],
    onChange: (e) => type(e.target.value),
    placeholder: kind === 'brief' ? `For example: ${typed}` : start.placeholder,
    'aria-invalid': Boolean(error),
    'aria-describedby': error ? 'lp-start-error' : 'lp-start-note',
  };

  return (
    <form className="lp-box" onSubmit={submit} noValidate data-testid="landing-start">
      <div className="lp-tabs" role="tablist" aria-label="How do you want to start?" onKeyDown={onTabKey}>
        {STARTS.map(({ kind: k, tab, Icon }) => (
          <button
            key={k}
            ref={(el) => { tabRefs.current[k] = el; }}
            type="button"
            role="tab"
            id={`lp-tab-${k}`}
            aria-selected={k === kind}
            aria-controls="lp-start-panel"
            tabIndex={k === kind ? 0 : -1}
            className="lp-tab"
            onClick={() => pick(k)}
          >
            <Icon size={16} aria-hidden="true" />
            <span>{tab}</span>
          </button>
        ))}
      </div>
      <div id="lp-start-panel" role="tabpanel" aria-labelledby={`lp-tab-${kind}`} className="lp-panel">
        <label htmlFor="lp-start-field" className="lp-hidden">{start.label}</label>
        {kind === 'url'
          ? <input {...field} key="url" type="url" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} className="lp-field" />
          : <textarea {...field} key={kind} rows={3} maxLength={kind === 'brief' ? 2000 : 20000} className="lp-field" />}
        {error && <p id="lp-start-error" role="alert" className="lp-error">{error}</p>}
        <div className="lp-box-foot">
          {kind === 'brief' ? (
            <button type="button" className="lp-example" disabled={Boolean(texts.brief)} onClick={() => { type(example); fieldRef.current?.focus(); }}>Use this example</button>
          ) : (
            <p className="lp-box-hint">{kind === 'url' ? 'We read that page for the product, its details and its photo.' : 'We split it into scenes for you to review.'}</p>
          )}
          <button type="submit" className="cc-btn cc-btn--primary cc-btn--lg lp-go">{start.button}</button>
        </div>
      </div>
    </form>
  );
}

const LINK = 'amazon.in/vitamin-c-face-serum-30ml/dp/…';
const FOUND = [['Product', 'Vitamin C face serum, 30 ml'], ['What the page says', 'For oily skin. Light, dries in a minute.'], ['Offer', '₹899, free delivery'], ['Photo', 'Taken from the page']];
const DRAFT = 'A light vitamin C serum for oily skin that dries in a minute. ₹899 with free delivery. For women aged 20 to 30 who shop online.';

function LinkStart() {
  const ref = useRef(null);
  const on = useInView(ref, 0.35);
  const n = useSteps(on, LINK.length + 40, 45);
  const read = Math.max(0, n - LINK.length);
  return (
    <section className="lp-section" id="product-link" ref={ref}>
      <div className="lk">
        <div className="lk-text">
          <h2>Already have a product page? Paste the link.</h2>
          <p>Copy the address of one product, on Amazon or in your own store. CleverCut reads that page, takes the product photo and drafts the brief. You correct it, and the three scripts are written from there.</p>
          <a className="cc-btn cc-btn--secondary cc-btn--lg" href="/product#start-with">Other ways to start</a>
        </div>
        <div className="lk-demo" aria-hidden="true">
          <div className="lk-field"><LinkIcon size={16} /><span>{LINK.slice(0, n)}{n < LINK.length && <b className="ui-caret" />}</span></div>
          <div className="lk-page">
            <div className={`lk-photo${read > 4 ? ' on' : ''}`}><img src="/photos/product-page-800.webp" alt="" loading="lazy" /></div>
            <dl>{FOUND.map(([k, v], i) => <div key={k} className={read > 6 + i * 5 ? 'on' : ''}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </div>
          <div className={`lk-brief${read > 30 ? ' on' : ''}`}><span>Draft brief</span><p>{DRAFT}</p></div>
        </div>
      </div>
      <p className="lk-note">A made-up product, to show the steps.</p>
    </section>
  );
}

function Tongues() {
  const { ref, at, pick } = useRotation(TONGUES.length, 1900);
  const [name, lang, line] = TONGUES[at];
  return (
    <section className="lp-tongues" id="languages" ref={ref}>
      <div className="lp-head lp-head--mid"><h2>Speaks the way your customers do</h2><p>Scripts are written in the language, not translated into it. Dialogue comes in that language’s own script, ready for the voice.</p></div>
      <p className="lp-say" lang={lang} key={lang} aria-label={`Offer ends Sunday, in ${name}`}>{line}</p>
      <div className="lp-langs" role="group" aria-label="Languages">
        {TONGUES.map(([n], i) => <button key={n} type="button" aria-pressed={i === at} onClick={() => pick(i)}>{n}</button>)}
      </div>
    </section>
  );
}

function Control() {
  const ref = useRef(null);
  const on = useInView(ref, 0.3);
  const n = useSteps(on, CHECKS.length, 420);
  return (
    <section className="lp-section" id="control">
      <div className="lp-head"><h2>You stay in charge of what gets said</h2><p>An ad with a wrong price or a promise you can’t keep is worse than no ad. These are the parts that keep it true to your business.</p></div>
      <div className="lp-bento">
        <article className="bn bn-check" ref={ref}>
          <div><ShieldCheck size={20} aria-hidden="true" /><h3>Scripts are checked before they are filmed</h3><p>In Director Mode the script goes through a list of checks like these. Some are fixed rules, others are the AI reviewing its own work, so read it yourself as well.</p></div>
          <ul>{CHECKS.map((c, i) => <li key={c} className={i < n ? 'on' : ''}><i><Check size={12} strokeWidth={3} aria-hidden="true" /></i>{c}</li>)}</ul>
        </article>
        <article className="bn bn-rules">
          <h3>Do’s and don’ts it has to follow</h3>
          <ul>{RULES.map(([k, v]) => <li key={v} className={k === 'Say' ? 'yes' : 'no'}><span>{k}</span>{v}</li>)}</ul>
          <p>Write the rules once for a video. Every script is written around them.</p>
        </article>
        <article className="bn bn-product">
          <img src="/photos/product-bag.webp" alt="" loading="lazy" />
          <div><ImagePlus size={20} aria-hidden="true" /><h3>Your real product and logo</h3><p>Add a photo of the piece you are selling and your logo. They go to the video maker with your script. AI can still get a detail wrong, so compare the video with the real thing before you post it.</p></div>
        </article>
        <article className="bn bn-days">
          <div><CalendarDays size={20} aria-hidden="true" /><h3>Knows what day it is</h3><p>Set the occasion and choose how strongly it should show: the whole mood of the ad, or just a mention at the end.</p></div>
          <div className="bn-roll" aria-hidden="true">{[0, 1].map((k) => <ul key={k}>{OCCASIONS.slice(0, 6).map((o) => <li key={o}>{o}</li>)}</ul>)}</div>
          <div className="bn-roll bn-roll--back" aria-hidden="true">{[0, 1].map((k) => <ul key={k}>{OCCASIONS.slice(6).map((o) => <li key={o}>{o}</li>)}</ul>)}</div>
        </article>
        <article className="bn bn-brands">
          <Building2 size={20} aria-hidden="true" /><h3>More than one business</h3><p>Keep a profile for each brand or client. Switch, and the next brief starts with the right name, town and category.</p>
        </article>
      </div>
    </section>
  );
}

function Shapes() {
  return (
    <section className="lp-section" id="formats">
      <div className="lp-shapes" aria-hidden="true">{SHAPES.map(([id, ratio]) => <div key={id} className={`sh sh--${id}`}><img src={`/photos/coffee${id === 'wide' ? '' : '-800'}.webp`} alt="" loading="lazy" /><span>{ratio}</span></div>)}</div>
      <div className="lp-shape-text">
        <h2>Framed for the place it will run</h2>
        <div>
          <p>A wide film cropped to a phone loses the face, the price or both. Here the shape comes first, and each scene is planned to fit it.</p>
          <dl>
            {SHAPES.map(([id, ratio, use]) => <div key={id}><dt>{ratio}</dt><dd>{use}</dd></div>)}
            {[['15 seconds', 3, 'One idea, one offer'], ['20 seconds', 4, 'Room for a small turn'], ['30 seconds', 6, 'A short story']].map(([l, n, use]) => <div key={l}><dt>{l}</dt><dd>{use}<span className="lp-beats">{Array.from({ length: n }, (_, i) => <i key={i} />)}</span></dd></div>)}
          </dl>
          <p><a href="/guides/video-ad-sizes-instagram-youtube">Which size should I use?</a></p>
        </div>
      </div>
    </section>
  );
}

function Trades({ onStart }) {
  const { ref, at, moving, pick } = useRotation(INDUSTRIES.length, 6000);
  const i = INDUSTRIES[at];
  return (
    <section className="lp-section" id="industries" ref={ref}>
      <div className="lp-head"><h2>A jeweller doesn’t sell like a gym</h2><p>People buy a necklace, a home and a box of chocolates for different reasons. Here is a sample brief for each, and the first idea it could turn into.</p></div>
      <div className="tr">
        <div className="tr-list" role="group" aria-label="Kind of business">
          {INDUSTRIES.map((x, k) => <button key={x.slug} type="button" aria-pressed={k === at} className={moving && k === at ? 'moving' : ''} onClick={() => pick(k)}>{x.name}</button>)}
        </div>
        <div className="tr-stage">
          {INDUSTRIES.map((x, k) => <img key={x.slug} src={`/photos/${x.photo}.webp`} alt="" loading="lazy" className={k === at ? 'on' : ''} />)}
          <div className="tr-card" key={i.slug}>
            <span>Sample brief</span><p>{i.brief}</p>
            <span>{i.ideas[0][0]}</span><p className="tr-idea">{i.ideas[0][1]}</p>
            <button type="button" className="cc-btn cc-btn--secondary" onClick={() => { keepLandingStart('brief', i.brief); onStart('brief'); }}>Use this brief</button>
            <a href={`/industries#${i.slug}`}>More ideas for {i.name.toLowerCase()}</a>
          </div>
        </div>
      </div>
      <div className="tr-all">
        <h3>Every kind of business you can choose in the app</h3>
        <ul>{CATEGORIES.map((c) => <li key={c.slug}><a href={`/industries#${c.slug}`}>{c.name}</a></li>)}<li><a className="own" href="/industries#your-own">Something else? Add your own</a></li></ul>
      </div>
    </section>
  );
}

export default function LandingPage({ onStart, onLogin, onSignup, hasInvite = false }) {
  // "Start an ad" on another page links to /#start: put the cursor in the box when it brings someone here
  useEffect(() => {
    if (window.location.hash === '#start') document.getElementById('lp-start-field')?.focus({ preventScroll: true });
  }, []);

  const hero = useRotation(BRANDS.length, 7000);
  const end = useRef(null);
  const [started, setStarted] = useState(false); // false until the page has been scrolled, so the bar never flashes on load
  const heroSeen = useInView(hero.ref, 0.05);
  const [endSeen, setEndSeen] = useState(false); // true from the last section down, footer included
  useEffect(() => {
    if (!end.current || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(([e]) => setEndSeen(e.isIntersecting), { rootMargin: '20000px 0px -80px 0px' });
    io.observe(end.current);
    return () => io.disconnect();
  }, []);
  useEffect(() => { if (heroSeen) setStarted(true); }, [heroSeen]);

  const backToBox = () => {
    window.scrollTo({ top: 0, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    document.getElementById('lp-start-field')?.focus({ preventScroll: true });
  };

  return (
    <SiteLayout path="/" onLogin={onLogin} onSignup={onSignup}>
      <section className="lp-hero" id="start" ref={hero.ref}>
        <Brands {...hero} />
        <div className="lp-hero-in">
          <div className="lp-hero-text">
            <h1><span>Tell us what you sell.</span> <span>Get a video ad.</span></h1>
            <p className="lp-lede">CleverCut writes three scripts for your brand. You read them, pick one, and it makes the video. In English, Hindi and nine more Indian languages.</p>
          </div>
          <div>
            <StartBox onStart={onStart} example={BRANDS[hero.at][3]} />
            <div className="lp-under">
              <p className="lp-note" id="lp-start-note">
              {hasInvite ? 'Your invite code is saved. Sign up and it is added to your account.' : 'You sign up on the next step. Scripts are free, and making a video needs credits.'}
            </p>
              <MotionButton />
            </div>
          </div>
        </div>
      </section>

      <section className="lp-from">
        <p>From Clevertize, the agency that has worked with</p>
        <ul>{COMPANY.agencyClients.map((c) => <li key={c}>{c}</li>)}</ul>
        <p><a href="/about">About us</a></p>
      </section>

      <section className="lp-section" id="how">
        <div className="lp-head lp-head--mid"><h2>From a few lines to a finished ad</h2><p>This is Simple Studio, the quick way. Nothing is filmed until you have read the script. The clothing store, its scripts and the film below are samples made for this page.</p></div>
        <Story />
        <p className="lp-other">Want a say in every line? <b>Director Mode</b> works differently: you pick one of three ideas, then an opening, and edit one script scene by scene. <a href="/product#director">Compare the two ways</a></p>
      </section>

      <LinkStart />
      <Tongues />
      <Control />
      <Shapes />
      <Trades onStart={onStart} />

      <section className="lp-section" id="fit">
        <div className="lp-head"><h2>When it’s the right tool, and when it isn’t</h2><p>We run an advertising agency too, so we know what a crew is for.</p></div>
        <div className="lp-fit">{FIT.map(([title, items]) => <div key={title}><h3>{title}</h3><ul>{items.map((t) => <li key={t}>{t}</li>)}</ul></div>)}</div>
      </section>

      <section className="lp-section" id="price">
        <div className="lp-price">
          <div><h2>Scripts are free. Videos use credits.</h2><p>Sign up and read your three scripts first. When you want the video, choose a plan or add an invite code.</p><a className="cc-btn cc-btn--secondary cc-btn--lg" href="/pricing">See the plans</a></div>
          <dl>
            <div><dt>1 credit</dt><dd>One video of up to 30 seconds, in any shape and language</dd></div>
            <div><dt>0 credits</dt><dd>Writing scripts, changing them and asking for new ones</dd></div>
            <div><dt>Returned</dt><dd>If a video fails, its credit goes back to your balance by itself</dd></div>
          </dl>
        </div>
      </section>

      <section className="lp-section lp-questions" id="questions">
        <div className="lp-head"><h2>Before you start</h2><p><a href="/contact">All questions</a></p></div>
        <div>
          {QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>

      <section className="lp-end" ref={end}>
        <img src="/photos/boots.webp" alt="" loading="lazy" />
        <div><h2>What are you selling this week?</h2><p>Write a few lines and read three scripts for it.</p><button type="button" className="cc-btn cc-btn--primary cc-btn--lg" onClick={backToBox}>Start an ad</button></div>
      </section>
      <StickyStart onStart={onStart} show={started && !heroSeen && !endSeen} />
    </SiteLayout>
  );
}
