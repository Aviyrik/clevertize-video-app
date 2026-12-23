import React from 'react';
import { Check } from 'lucide-react';
import { COMPANY, SITE_URL } from './company.js';
import { TERMS, PRIVACY, REFUNDS, ACCEPTABLE_USE, LEGAL_UPDATED } from './legal.js';
import { INDUSTRIES } from './industries.js';
import { GUIDES } from './guides.jsx';
import { CREDIT_PACKS } from '../data/creditPacks.js';
import { Film, useRotation } from './motion.jsx';
import { keepLandingStart } from '../utils/landingStart.js';

const LANGUAGES = 'English, Hindi, Hinglish, Marathi, Gujarati, Bengali, Punjabi, Tamil, Telugu, Kannada and Malayalam';
const anchor = (t) => t.toLowerCase().replace(/[^a-z]+/g, '-');
const dateText = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const Head = ({ title, lead, children }) => <header className="st-head"><h1>{title}</h1><div>{lead && <p className="st-lead">{lead}</p>}{children}</div></header>;
const Closing = ({ title = 'Start with one product and one offer', text = 'Write a few lines and read three scripts for it.' }) => (
  <section className="st-closing"><div><h2>{title}</h2><p>{text}</p></div><a className="cc-btn cc-btn--primary cc-btn--lg" href="/#start">Start an ad</a></section>
);

const STARTS = [
  ['From a brief', 'Type what you sell, the offer and who it is for, or dictate it. If you get stuck there are sample ideas for your kind of business.', 'You get three scripts to choose from.'],
  ['From a product link', 'Paste the link to one product, on Amazon or in your own store. CleverCut reads that page, takes the product photo and drafts the brief.', 'You correct the draft before anything is written.'],
  ['From your own script', 'Paste a script in any language. It is laid out scene by scene, with timings, characters and the setting.', 'You read it through, then make the video.'],
];
const STAGES = [
  ['Brief', 'What you sell, the offer and who it is for. The same brief works in both modes, so you can start simple and switch.'],
  ['Settings', 'Language, length, shape and style. This is also where the product photo, the logo, the occasion and your do’s and don’ts go in.'],
  ['Understanding', 'CleverCut shows what it understood about your business, your customer and why they would buy. Correct it here and every later step improves.'],
  ['Ideas', 'Several directions for the ad, each with its plot and its reason. Keep one, or ask for others.'],
  ['Opening', 'The first line and the first shot decide whether anyone stays. Compare openings for the idea you chose.'],
  ['Script', 'The full ad, scene by scene. Change what is said, who says it or where it happens. It is in words, not pictures. The script check runs here.'],
  ['Video', 'The video is made from the script you approved. Watch it, download it, or go back and change a scene.'],
];
const GATE = [
  ['Is it true?', ['Every claim and offer comes from your brief', 'Needed disclaimers are there', 'No fake testimonials, no rival brands, no copied taglines', 'Your do’s and don’ts are all met']],
  ['Does it work as an ad?', ['One idea and one mood from start to end', 'The ending answers the opening', 'No brochure lines or empty slogans', 'The number of scenes fits the length']],
  ['Can it be filmed well?', ['The same two people throughout', 'Each scene is one clear picture', 'Lines are short enough to be spoken in time', 'Sound and the cut to the next scene are planned']],
];
const SPECS = [
  ['Languages', LANGUAGES],
  ['Lengths', '15, 20 or 30 seconds, planned as 3, 4 or 6 scenes'],
  ['Shapes', '9:16 vertical, 1:1 square, 16:9 wide'],
  ['Styles', 'A creator talking to camera, a voice-over with your product, or a short acted story'],
  ['Start from', 'A written or dictated brief, a product link, or your own script'],
  ['You can add', 'A product photo, your logo, the audience, an occasion, and do’s and don’ts'],
  ['Scripts', 'Three to choose from in Simple Studio. One that you shape step by step in Director Mode'],
  ['Before the video', 'You read the script scene by scene. There are no pictures or previews of the scenes'],
  ['Script check', 'In Director Mode, and on scripts you bring yourself'],
  ['Keeps', 'Drafts, scripts and videos in your projects, for every business on your account'],
  ['Use of the ads', 'Yours, including in paid ads'],
];

function Stages() {
  const { ref, at, moving, pick } = useRotation(STAGES.length, 4200);
  return (
    <div className="pd-stages" ref={ref}>
      <ol>{STAGES.map(([name], i) => <li key={name}><button type="button" aria-pressed={i === at} className={moving && i === at ? 'moving' : ''} onClick={() => pick(i)}><i>{i + 1}</i>{name}</button></li>)}</ol>
      <div className="pd-stage" key={at}><h3>{STAGES[at][0]}</h3><p>{STAGES[at][1]}</p></div>
    </div>
  );
}

function Product() {
  return (
    <>
      <Head title="A small ad agency, in the order an agency works" lead="First what to say, then how to say it, then the film. CleverCut takes you through all three and waits for your yes in between."><a className="cc-btn cc-btn--primary cc-btn--lg" href="/#start">Start an ad</a></Head>
      <figure className="pd-shot"><img src="/screen-brief.webp" width="2040" height="1290" alt="The CleverCut studio with a brief for winter jackets typed in, and choices for language, length and shape." /></figure>

      <section className="pd-block" id="start-with">
        <h2>Three ways to begin</h2>
        <div className="pd-rows">{STARTS.map(([t, d, n]) => <div key={t}><h3>{t}</h3><p>{d}</p><p>{n}</p></div>)}</div>
      </section>

      <section className="pd-pair" id="scripts">
        <div>
          <h2>Read the whole ad before it exists</h2>
          <p>Each script opens into its scenes, in words: the seconds each one takes, what the camera sees and what people say. There are no pictures at this stage, so what you read is what you approve.</p>
          <p>If the first three miss, change the brief or ask again. To rewrite single lines, use Director Mode. Scripts don’t use credits.</p>
        </div>
        <img src="/screen-scenes.webp" width="1410" height="1030" loading="lazy" alt="A script called It’s just a jacket, opened to show four scenes with their timings, visuals and dialogue." />
      </section>

      <section className="pd-block" id="director">
        <h2>Two ways to work</h2>
        <div className="pd-modes">
          <div><h3>Simple Studio</h3><p>Brief, pick a script, video. Three steps, for this week’s offer. You choose a script as it is written.</p></div>
          <div><h3>Director Mode</h3><p>The same start, with a say in every decision, down to a single line. Seven steps, for a launch or a campaign. You can switch from one to the other and your brief comes with you.</p></div>
        </div>
        <Stages />
      </section>

      <section className="pd-block" id="checks">
        <h2>What the script check looks for</h2>
        <p className="pd-lead">It runs in Director Mode and on scripts you paste in, before the video, because a mistake is free to fix there. Some checks are fixed rules. Others are the AI reviewing its own script, so it can miss things. The last read is yours.</p>
        <div className="pd-gate">{GATE.map(([t, items]) => <div key={t}><h3>{t}</h3><ul>{items.map((x) => <li key={x}><Check size={16} aria-hidden="true" />{x}</li>)}</ul></div>)}</div>
      </section>

      <section className="pd-block" id="specs">
        <h2>The details</h2>
        <dl className="pd-specs">{SPECS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </section>

      <section className="pd-block" id="limits">
        <h2>What it can’t do</h2>
        <div className="pd-rows">
          <div><h3>It is not a camera</h3><p>The people and places are made by AI. If you need your real shop or your real staff on screen, film them.</p></div>
          <div><h3>It can get details wrong</h3><p>Look closely at small text, labels and hands in the finished video. The last check is always yours.</p></div>
          <div><h3>It doesn’t run your ads</h3><p>You download the video and publish it from your own ad account.</p></div>
        </div>
      </section>
      <Closing />
    </>
  );
}

const PRICE_QUESTIONS = [
  ['When is a credit used?', 'When you press the button to make the video. Not when you write, read or change scripts.'],
  ['What if I don’t like the video?', 'A finished video uses its credit even if it isn’t what you hoped for, because making it costs us computing time. That is why you read the full script first. If the video has a clear fault, such as missing sound or the wrong product, tell us and we will look at returning it.'],
  ['What if the video fails?', 'The credit goes back to your balance by itself, even if you have closed the page.'],
  ['Do I need a card to start?', 'No. Early access is free and there is nothing to pay yet.'],
  ['Where do I put an invite code?', 'Open Credits in the app and type it there. If you came through an invite link, it is added for you.'],
  ['Can I get a refund on a pack?', 'Yes, within 7 days if none of its credits have been used. The full rules are in the refund policy.'],
];
function Pricing() {
  const onSale = CREDIT_PACKS.some((p) => p.price);
  return (
    <>
      <Head title="Pay per video, not per month" lead="One credit makes one video of up to 30 seconds. Everything before the video is free." />
      <section className="st-plans" aria-label="Plans">
        <article className="st-plan">
          <h2>Early access</h2>
          <p className="st-price">Free</p>
          <p>Make an account and try it properly. If someone sent you an invite code, it adds more credits.</p>
          <ul>{['Your first video credit', 'Writing scripts doesn’t use credits', 'All 11 languages, all three shapes', 'Simple Studio and Director Mode', 'Several businesses on one account'].map((t) => <li key={t}><Check size={16} aria-hidden="true" />{t}</li>)}</ul>
          <a className="cc-btn cc-btn--primary" href="/login">Create a free account</a>
        </article>
        <div className="st-packs">
          <h2>Credit packs</h2>
          <p>{onSale ? 'Buy once and use the credits when you need them. Prices don’t include GST.' : 'For when you need more. Packs go on sale after early access, and the prices will be published here first.'}</p>
          <ul>
            {CREDIT_PACKS.map((p) => (
              <li key={p.id}>
                <div><h3>{p.name}</h3><p>{p.text}</p></div>
                <div><strong>{p.credits} credits</strong><span>{p.price ? `₹${p.price.toLocaleString('en-IN')}` : 'Price coming soon'}</span></div>
              </li>
            ))}
          </ul>
          <p>Making ads for clients, or need an invoice? <a href="/contact">Talk to us</a>.</p>
        </div>
      </section>
      <section className="pd-block">
        <h2>What uses a credit</h2>
        <div className="st-table" tabIndex={0} role="region" aria-label="What uses a credit"><table>
          <thead><tr><th scope="col">What you do</th><th scope="col">Credits</th></tr></thead>
          <tbody>{[['Write a brief, or have one drafted from a product link', 'Free'], ['Get three scripts, and ask for more', 'Free'], ['Change scenes, dialogue or characters in Director Mode', 'Free'], ['Run the script check', 'Free'], ['Make a video of 15, 20 or 30 seconds', '1 credit'], ['Make a new version after changing the script', '1 credit'], ['A video that fails', 'Returned']].map(([a, b]) => <tr key={a}><th scope="row">{a}</th><td>{b}</td></tr>)}</tbody>
        </table></div>
      </section>
      <section className="lp-questions pd-block"><h2>Questions about paying</h2><div>{PRICE_QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}<p className="st-after">See the <a href="/refunds">refund and cancellation policy</a>.</p></div></section>
      <Closing title="The first one is on us" />
    </>
  );
}

function Industries() {
  return (
    <>
      <Head title="Every trade has its own reason to buy" lead="What makes someone choose a jeweller is not what gets them into a gym. For each kind of business: how a good ad works, a sample brief you can use, three ideas and what to put in your own." />
      <nav className="in-nav" aria-label="Kinds of business">{INDUSTRIES.map((i) => <a key={i.slug} href={`#${i.slug}`}>{i.name}</a>)}</nav>
      {INDUSTRIES.map((i) => (
        <section key={i.slug} id={i.slug} className="in">
          <div className="in-photo"><img src={`/photos/${i.photo}.webp`} alt={i.alt} loading="lazy" /><h2>{i.name}</h2></div>
          <div className="in-body">
            <p className="in-lead">{i.lead}</p>
            <div className="in-brief"><h3>A sample brief</h3><p>{i.brief}</p><a className="cc-btn cc-btn--secondary" href="/login" onClick={() => keepLandingStart('brief', i.brief)}>Use this brief</a></div>
            <div className="in-ideas"><h3>Three ways it could go</h3><dl>{i.ideas.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></div>
            <div className="in-more">
              <div><h3>Put in yours</h3><ul>{i.include.map((t) => <li key={t}>{t}</li>)}</ul></div>
              <div><h3>Good times to run it</h3><p>{i.when}</p><p><a href="/guides/festival-ad-calendar-2027">2027 festival calendar</a></p></div>
            </div>
          </div>
        </section>
      ))}
      <p className="st-after">Sell something else? CleverCut isn’t limited to these. <a href="/#start">Write a brief</a> and see what comes back. The briefs and ideas here are samples written for this page.</p>
      <Closing />
    </>
  );
}

const GUIDE_PHOTO = ['fashion', 'real-estate', 'jewellery', 'food'];
function GuidesList() {
  return (
    <>
      <Head title="Guides to making better ads" lead="Short, practical and checked against the source. Useful whether or not you use CleverCut." />
      <ul className="gd">{GUIDES.map((g, i) => <li key={g.slug}><a href={`/guides/${g.slug}`}><span className="gd-photo"><img src={`/photos/${GUIDE_PHOTO[i % 4]}.webp`} alt="" loading={i ? 'lazy' : 'eager'} /></span><h2>{g.title}</h2><p>{g.summary}</p></a></li>)}</ul>
    </>
  );
}

function Guide({ guide: g }) {
  const photo = GUIDE_PHOTO[GUIDES.indexOf(g) % 4];
  return (
    <article className="st-article">
      <header><p className="st-crumb"><a href="/guides">Guides</a></p><h1>{g.title}</h1><p className="st-note">By the CleverCut team. Updated {dateText(g.date)}.</p></header>
      <img className="st-cover" src={`/photos/${photo}.webp`} alt="" />
      <g.Body />
      {g.sources && <section><h2>Sources</h2><ul>{g.sources.map(([t, u]) => <li key={u}><a href={u} target="_blank" rel="noopener">{t}</a></li>)}</ul></section>}
      <nav className="st-more" aria-label="More guides"><h2>More guides</h2><ul>{GUIDES.filter((x) => x !== g).map((x) => <li key={x.slug}><a href={`/guides/${x.slug}`}>{x.title}</a></li>)}</ul></nav>
      <Closing title="Ready to try it?" />
    </article>
  );
}

function About() {
  return (
    <>
      <Head title="Made by people who make ads" lead="CleverCut comes from Clevertize, an advertising agency in Bengaluru and Mumbai. We build it for businesses that need good ads more often than they can hire an agency." />
      <div className="ab-film"><Film name="film-cafe" /><p>A sale this Sunday can’t wait three weeks for a film.</p></div>
      <section className="ab"><h2>Why we made it</h2><div>
        <p>A shop with an offer this week needs an ad this week. It also can’t afford one that says nothing. Most tools solve the first problem and forget the second: they make a video quickly, but nobody has thought about what it should say.</p>
        <p>So CleverCut starts where an agency starts. What are you selling? Who is it for? Why would they care today? The script comes before the video, and you approve it.</p>
      </div></section>
      <section className="ab"><h2>Who is behind it</h2><div>
        <p>{COMPANY.legalName} is a marketing and advertising agency. The agency’s clients include {COMPANY.agencyClients.slice(0, -1).join(', ')} and {COMPANY.agencyClients.at(-1)}. They are clients of the agency’s own work, not customers of CleverCut.</p>
        <p><a href={COMPANY.site} target="_blank" rel="noopener">See the agency’s work</a></p>
      </div></section>
      <section className="ab"><h2>What we think about AI</h2><div><dl>
        <div><dt>An ad should be true</dt><dd>Whoever or whatever made it. Our <a href="/acceptable-use">acceptable use policy</a> says so, and the script check in Director Mode looks for it.</dd></div>
        <div><dt>People should be told</dt><dd>When it matters to what they decide. We wrote a <a href="/guides/ai-ad-labels-india">guide to AI labels in India</a>.</dd></div>
        <div><dt>A person should approve every ad</dt><dd>In CleverCut that person is you.</dd></div>
      </dl></div></section>
      <section className="ab"><h2>The pictures on this site</h2><div>
        <p>The moving films are samples made with AI for this site. They are not customers’ ads. The studio screens are real, with a sample shop in them. The shop photos are real places photographed by contributors to <a href="https://unsplash.com/license" target="_blank" rel="noopener">Unsplash</a>, and they are not our customers. Sample briefs and scripts were written for these pages.</p>
      </div></section>
      <Closing />
    </>
  );
}

export const HELP = [
  ['Getting started', [
    ['Do I need to know how to write a script?', 'No. Say what you sell in your own words and you get three scripts to pick from. If you want to change single lines yourself, use Director Mode.'],
    ['What do I need before I start?', 'Your business name, what you want to advertise and the offer. A clear product photo and your logo help, but you can start without them.'],
    ['Can I use a script I already have?', 'Yes. Paste it in. It is laid out scene by scene for you to read before the video is made.'],
    ['Can I start from a product link?', 'Yes. Paste the link to one product page, on Amazon or in your own store. CleverCut reads that page and its photo and drafts a brief. It doesn’t go through the rest of the site. Some shops block automatic reading; if a link can’t be opened you are told why, and you can write the brief yourself.'],
  ]],
  ['Making videos', [
    ['Which languages can the ad be in?', `${LANGUAGES}. Ask someone who speaks the language to check the script before you publish.`],
    ['How long can a video be?', '15, 20 or 30 seconds, in vertical, square or wide.'],
    ['Can I see the scenes before the video is made?', 'You can read them: what happens, what is said and how long each scene lasts. There are no pictures or previews. You see the pictures for the first time in the finished video.'],
    ['How long does it take?', 'Scripts take a minute or two. A video takes longer, usually some minutes. You can close the page and find it in your projects.'],
    ['Can I change a finished video?', 'You can change the script in Director Mode and make a new version, which uses another credit. Small edits such as trimming are quicker in a video editor.'],
    ['Are the people in the videos real?', 'No. They are made by AI. Never present them as real customers or doctors.'],
  ]],
  ['Credits and payment', [
    ['What does it cost?', 'One credit makes one video of up to 30 seconds. Early access starts free. Pack prices will be on the pricing page when they go on sale.'],
    ['Where do I enter an invite code?', 'Open Credits in the app and type it there. If you came through an invite link, it is added for you after you sign up.'],
    ['What if a video fails?', 'The credit goes back to your balance automatically.'],
  ]],
  ['Using your ads', [
    ['Do I own the video?', 'Yes, as between you and us. You can use it commercially, including in paid ads. The details are in the terms.'],
    ['Do I have to say it was made with AI?', 'Sometimes. In India it depends on whether it could affect what people decide. Our guide to AI ad labels explains when.'],
    ['How do I delete my account?', 'Open Account settings and choose Delete account. It removes your projects and videos for good, so download what you need first.'],
  ]],
];
function Help() {
  return (
    <>
      <Head title="Help and contact" lead="The answers people ask for most. If yours isn’t here, there is a way to reach us at the end." />
      <div className="hp">
        <nav aria-label="On this page">{[...HELP.map(([g]) => g), 'Contact us'].map((g) => <a key={g} href={`#${anchor(g)}`}>{g}</a>)}</nav>
        <div>
          {HELP.map(([group, items]) => (
            <section key={group} id={anchor(group)} className="lp-questions hp-group"><h2>{group}</h2><div>{items.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div></section>
          ))}
          <section id="contact-us" className="hp-group hp-contact">
            <h2>Contact us</h2>
            <dl>
              <div><dt>You have an account</dt><dd>Log in and press Feedback at the top of the app. Your message reaches our team with your account details. Say which project it was. <a href="/login">Log in</a></dd></div>
              <div><dt>You can’t log in</dt><dd>Try “Forgot password” first. If that doesn’t work, write to us through the <a href={COMPANY.contactPage} target="_blank" rel="noopener">Clevertize contact page</a>.</dd></div>
              <div><dt>Agencies and larger teams</dt><dd>For several brands, more videos or an invoice, use the <a href={COMPANY.contactPage} target="_blank" rel="noopener">Clevertize contact page</a>.</dd></div>
              <div><dt>Privacy and complaints</dt><dd>Use the <a href={COMPANY.contactPage} target="_blank" rel="noopener">Clevertize contact page</a> and start with “CleverCut privacy” or “CleverCut complaint”. We reply within 30 days, and sooner for urgent reports.</dd></div>
            </dl>
          </section>
        </div>
      </div>
    </>
  );
}

export function LegalText({ doc, level = 2 }) {
  const H = `h${level}`;
  return doc.sections.map((s) => (
    <section key={s.h}>
      <H>{s.h}</H>
      {s.p?.map((t) => <p key={t}>{t}</p>)}
      {s.list && <ul>{s.list.map((t) => <li key={t}>{t}</li>)}</ul>}
      {s.after?.map((t) => <p key={t}>{t}</p>)}
    </section>
  ));
}
const Legal = ({ doc }) => (
  <article className="st-article st-legal"><header><h1>{doc.title}</h1><p className="st-note">Last updated {LEGAL_UPDATED}</p><p>{doc.intro}</p></header><LegalText doc={doc} /></article>
);

const page = (path, title, description, render, extra = {}) => ({ path, title, description, render, ...extra });
/** Every public page except the home page: address, search title and description, and what it shows. */
export const PAGES = [
  page('/product', 'How it works: from a brief to a video ad', 'Three scripts from one brief, read before anything is filmed, and a video in 11 languages and three shapes. See each step, both modes and the full details.', () => <Product />),
  page('/pricing', 'Pricing: pay per video, no subscription', 'One credit makes one video ad of up to 30 seconds. Start free during early access. No monthly fee, and failed videos return the credit.', () => <Pricing />),
  page('/industries', 'Video ads by industry', 'How to advertise a fashion, jewellery, food, skincare, fitness or real estate business: a sample brief, three ad ideas and what to include for each.', () => <Industries />),
  page('/guides', 'Guides to making better video ads', 'Practical guides on briefs, video sizes, AI labels in India and the 2027 festival calendar.', () => <GuidesList />),
  ...GUIDES.map((g) => page(`/guides/${g.slug}`, g.title, g.description, () => <Guide guide={g} />, { crumbs: [['Guides', '/guides'], [g.title]], article: g.date, image: `/photos/${g.photo}.webp` })),
  page('/about', 'About CleverCut', 'CleverCut is made by Clevertize, an advertising agency in Bengaluru and Mumbai. Why we built it and how we think about AI in ads.', () => <About />),
  page('/contact', 'Help and contact', 'Answers about starting an ad, languages, video length, credits, ownership and your account, and how to reach CleverCut.', () => <Help />),
  page('/terms', 'Terms of Service', 'The terms for using CleverCut.', () => <Legal doc={TERMS} />),
  page('/privacy', 'Privacy Policy', 'What CleverCut collects, why, who processes it and how to delete it.', () => <Legal doc={PRIVACY} />),
  page('/refunds', 'Refund and Cancellation Policy', 'How credits and payments are returned, and how to ask.', () => <Legal doc={REFUNDS} />),
  page('/acceptable-use', 'Acceptable Use Policy', 'What you can’t make with CleverCut, and how to report it.', () => <Legal doc={ACCEPTABLE_USE} />),
];
export const HOME = { path: '/', title: 'CleverCut: AI video ads for Indian businesses', description: 'Tell CleverCut what you sell and get a video ad. Three scripts to choose from in English, Hindi and nine more Indian languages, for Reels, YouTube and feeds.', image: '/og-image.png' };

/** Machine-readable details for search engines. Only things that are visible on the page. */
export function structuredData(p) {
  const org = { '@type': 'Organization', '@id': `${SITE_URL}/#org`, name: COMPANY.product, legalName: COMPANY.legalName, url: `${SITE_URL}/`, logo: `${SITE_URL}/og-image.png`, sameAs: COMPANY.social.map(([, u]) => u) };
  const graph = [];
  if (p.path === '/') graph.push(org, { '@type': 'WebSite', name: COMPANY.product, url: `${SITE_URL}/`, publisher: { '@id': org['@id'] } });
  if (p.path === '/contact' || p.path === '/about') graph.push(org);
  if (p.crumbs) graph.push({ '@type': 'BreadcrumbList', itemListElement: [['Home', '/'], ...p.crumbs].map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, ...(href ? { item: SITE_URL + href } : {}) })) });
  if (p.article) graph.push({ '@type': 'Article', headline: p.title, description: p.description, datePublished: p.article, dateModified: p.article, image: SITE_URL + p.image, author: { '@type': 'Organization', name: COMPANY.product, url: `${SITE_URL}/about` }, publisher: { '@type': 'Organization', name: COMPANY.legalName } });
  return graph.length ? { '@context': 'https://schema.org', '@graph': graph } : null;
}
