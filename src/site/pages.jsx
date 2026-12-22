import React from 'react';
import { Check } from 'lucide-react';
import { COMPANY, SITE_URL } from './company.js';
import { TERMS, PRIVACY, REFUNDS, ACCEPTABLE_USE, LEGAL_UPDATED } from './legal.js';
import { INDUSTRIES } from './industries.js';
import { GUIDES } from './guides.jsx';
import { CREDIT_PACKS } from '../data/creditPacks.js';
import { keepLandingStart } from '../utils/landingStart.js';

const LANGUAGES = 'English, Hindi, Hinglish, Marathi, Gujarati, Bengali, Punjabi, Tamil, Telugu, Kannada and Malayalam';
const dateText = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

const Photo = ({ name, alt, eager }) => (
  <img className="st-photo" src={`/photos/${name}.webp`} srcSet={`/photos/${name}-640.webp 640w, /photos/${name}.webp 1300w`} sizes="(max-width: 960px) 100vw, 50vw" alt={alt} loading={eager ? 'eager' : 'lazy'} />
);
const Head = ({ title, lead, children }) => <header className="st-head"><h1>{title}</h1>{lead && <p className="st-lead">{lead}</p>}{children}</header>;
const Closing = ({ title = 'Start with one product and one offer', text = 'Write a few lines, see three scripts, and decide from there.' }) => (
  <section className="st-closing"><div><h2>{title}</h2><p>{text}</p></div><a className="cc-btn cc-btn--primary cc-btn--lg" href="/#start">Start an ad</a></section>
);
const Shot = () => (
  <picture className="lp-studio">
    <source media="(max-width: 600px)" srcSet="/landing-studio-phone.webp" width="980" height="729" />
    <img src="/landing-studio.webp" width="2040" height="1090" loading="lazy" alt="The CleverCut studio with a brief typed in, and choices for language, length and shape below it." />
  </picture>
);

function Features() {
  const groups = [
    ['Starting', [
      ['Start from a brief', 'Type what you sell and the offer, or dictate it. A few lines are enough.'],
      ['Start from your website', 'Paste your link. CleverCut reads your products, offers and brand details and drafts the brief for you to correct.'],
      ['Start from your own script', 'Paste a script you already have. It is split into scenes, checked, and shown to you before anything is made.'],
    ]],
    ['Writing', [
      ['Three scripts each time', 'Every script takes a different idea, so you compare ads and not wordings.'],
      ['Eleven languages', `${LANGUAGES}.`],
      ['Do’s and don’ts', 'Say what must be mentioned and what must never be. Scripts follow your list.'],
      ['Festivals and occasions', 'Tell it what the ad is for. Names, settings and details follow the occasion.'],
      ['Different styles', 'A person talking to camera, a voice-over, or a small acted story.'],
    ]],
    ['Making the video', [
      ['Your product and logo', 'Add a photo and your logo and they are used in the video.'],
      ['Vertical, square and wide', '9:16 for Reels and Shorts, 1:1 for feeds, 16:9 for YouTube.'],
      ['15, 20 or 30 seconds', 'The scenes are planned for the length you choose.'],
      ['Checks before you spend a credit', 'Settings, characters and dialogue are checked for mismatches first. If a video still fails, the credit comes back.'],
    ]],
    ['Keeping it together', [
      ['Several businesses', 'One account can hold a profile for each brand or client.'],
      ['Projects', 'Drafts save as you go. Reopen, change or download anything later.'],
      ['Yours to use', 'You own the scripts and videos made for you and can run them as paid ads.'],
    ]],
  ];
  return (
    <>
      <Head title="Everything you need to get from an offer to an ad" lead="CleverCut writes the script, checks it with you and makes the video. Here is what it does at each step." />
      <Shot />
      {groups.map(([name, items]) => (
        <section key={name} className="st-group"><h2>{name}</h2><dl>{items.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl></section>
      ))}
      <Closing />
    </>
  );
}

function HowItWorks() {
  const steps = [
    ['Tell us about the ad', 'Write a brief, paste your website or paste a script. The first time, you also add your business name, category and town.'],
    ['Choose the basics', 'Pick the language, length, shape and style. Add a product photo, your logo and any do’s and don’ts.'],
    ['Pick a script', 'Read three scripts. Choose one and change any line you like. Nothing has been spent yet.'],
    ['Make the video', 'The script is checked, then the video is made. This takes some minutes. You can leave the page and come back.'],
    ['Check it, then publish', 'Watch it with the sound on. Confirm the price, the dates and the claims. Download it and upload it to Instagram, YouTube or anywhere else.'],
  ];
  return (
    <>
      <Head title="How CleverCut makes an ad" lead="Five steps. You decide at every one of them, and you see the script before a video is made." />
      <ol className="st-steps">{steps.map(([t, d]) => <li key={t}><h2>{t}</h2><p>{d}</p></li>)}</ol>
      <section className="st-group">
        <h2>Two ways to work</h2>
        <dl>
          <div><dt>Simple Studio</dt><dd>Brief, pick a script, video. Best for this week’s offer.</dd></div>
          <div><dt>Director Mode</dt><dd>You approve how your business was understood, choose the idea, choose the opening and shape the scenes. Best for a launch.</dd></div>
        </dl>
      </section>
      <section className="st-group">
        <h2>What it can’t do</h2>
        <dl>
          <div><dt>It is not a camera</dt><dd>The people and places are made by AI. If you need your real shop or your real staff on screen, film them.</dd></div>
          <div><dt>It can get details wrong</dt><dd>Check small text, labels and hands in the finished video. That is why the last step is yours.</dd></div>
          <div><dt>It doesn’t run your ads</dt><dd>You download the video and publish it from your own ad account.</dd></div>
        </dl>
      </section>
      <Closing />
    </>
  );
}

function Pricing() {
  const onSale = CREDIT_PACKS.some((p) => p.price);
  return (
    <>
      <Head title="Pay for videos, not for a subscription" lead="One credit makes one video of up to 30 seconds. Writing and changing scripts doesn’t use credits." />
      <section className="st-plans" aria-label="Plans">
        <article className="st-plan st-plan--free">
          <h2>Early access</h2>
          <p className="st-price">Free</p>
          <p>Create an account and try it. Add an invite code if you have one to get more credits.</p>
          <ul>{['Your first video credit', 'Scripts in 11 languages', 'All three shapes, up to 30 seconds', 'Simple Studio and Director Mode'].map((t) => <li key={t}><Check size={16} aria-hidden="true" />{t}</li>)}</ul>
          <a className="cc-btn cc-btn--primary" href="/login">Create a free account</a>
        </article>
        <div className="st-packs">
          <h2>Credit packs</h2>
          <p>{onSale ? 'Buy once and use the credits when you need them. Prices don’t include GST.' : 'Packs go on sale after early access. We will publish the prices here first.'}</p>
          <ul>
            {CREDIT_PACKS.map((p) => (
              <li key={p.id}>
                <div><h3>{p.name}</h3><p>{p.text}</p></div>
                <div><strong>{p.credits} credits</strong><span>{p.price ? `₹${p.price.toLocaleString('en-IN')}` : 'Price coming soon'}</span></div>
              </li>
            ))}
          </ul>
          <p>Need more, or making ads for clients? <a href="/contact">Talk to us</a>.</p>
        </div>
      </section>
      <section className="st-group">
        <h2>How credits work</h2>
        <dl>
          <div><dt>When a credit is used</dt><dd>When you press the button to make the video. Not before.</dd></div>
          <div><dt>If the video fails</dt><dd>The credit returns to your balance by itself.</dd></div>
          <div><dt>No monthly fee</dt><dd>There is no subscription and nothing to cancel.</dd></div>
          <div><dt>Refunds</dt><dd>See the <a href="/refunds">refund and cancellation policy</a>.</dd></div>
        </dl>
      </section>
    </>
  );
}

function Industries() {
  return (
    <>
      <Head title="Video ads for the business you run" lead="What works for a jeweller doesn’t work for a gym. Each page has a sample brief, three script ideas and what to include." />
      <ul className="st-tiles">
        {INDUSTRIES.map((i) => <li key={i.slug}><a href={`/industries/${i.slug}`}><Photo name={i.photo} alt="" /><span>{i.name}</span></a></li>)}
      </ul>
      <p className="st-after">Sell something else? CleverCut isn’t limited to these. <a href="/#start">Write a brief</a> and see what comes back.</p>
    </>
  );
}

function Industry({ industry: i }) {
  const start = () => keepLandingStart('brief', i.brief);
  return (
    <>
      <div className="st-split">
        <Head title={i.title} lead={i.lead}><a className="cc-btn cc-btn--primary cc-btn--lg" href="/#start">Start an ad</a></Head>
        <Photo name={i.photo} alt={i.alt} eager />
      </div>
      <section className="st-sample">
        <div>
          <h2>A sample brief</h2>
          <blockquote><p>{i.brief}</p></blockquote>
          <a className="cc-btn cc-btn--secondary" href="/login" onClick={start}>Try this brief</a>
        </div>
        <div>
          <h2>Three ways the ad could go</h2>
          <dl>{i.ideas.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
          <p className="st-note">Samples written for this page, to show the range.</p>
        </div>
      </section>
      <section className="st-two">
        <div><h2>What to put in yours</h2><ul>{i.include.map((t) => <li key={t}>{t}</li>)}</ul></div>
        <div><h2>When to run it</h2><p>{i.when}</p><p><a href="/guides/festival-ad-calendar-2027">See the 2027 festival calendar</a></p></div>
      </section>
      <nav className="st-more" aria-label="Other industries"><h2>Other industries</h2><ul>{INDUSTRIES.filter((x) => x !== i).map((x) => <li key={x.slug}><a href={`/industries/${x.slug}`}>{x.name}</a></li>)}</ul></nav>
    </>
  );
}

function GuidesList() {
  return (
    <>
      <Head title="Guides to making better ads" lead="Short, practical and checked. Useful whether or not you use CleverCut." />
      <ul className="st-guides">{GUIDES.map((g) => <li key={g.slug}><a href={`/guides/${g.slug}`}><h2>{g.title}</h2><p>{g.summary}</p></a></li>)}</ul>
    </>
  );
}

function Guide({ guide: g }) {
  return (
    <article className="st-article">
      <header><p className="st-crumb"><a href="/guides">Guides</a></p><h1>{g.title}</h1><p className="st-note">By the CleverCut team. Updated {dateText(g.date)}.</p></header>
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
      <div className="st-split">
        <Head title="Made by people who make ads" lead="CleverCut comes from Clevertize, an advertising agency in Bengaluru and Mumbai. We build it for businesses that need good ads more often than they can hire an agency." />
        <Photo name="jewellery" alt="Bangles and gold jewellery on the shelves of a small Indian shop" eager />
      </div>
      <div className="st-prose">
        <h2>Why we made it</h2>
        <p>A shop with a sale this Sunday can’t wait three weeks for a film. It also can’t afford one that says nothing. Most tools solve the first problem and forget the second: they make a video quickly, but nobody has thought about what it should say.</p>
        <p>So CleverCut starts where an agency starts. What are you selling? Who is it for? Why would they care today? The script comes before the video, and you approve it.</p>
        <h2>Who is behind it</h2>
        <p>{COMPANY.legalName} is a marketing and advertising agency. The agency’s clients include {COMPANY.agencyClients.slice(0, -1).join(', ')} and {COMPANY.agencyClients.at(-1)}. They are clients of the agency’s own work, not customers of CleverCut. You can see that work at <a href={COMPANY.site} target="_blank" rel="noopener">clevertize.com</a>.</p>
        <h2>What we think about AI</h2>
        <ul>
          <li>An ad should be true, whoever or whatever made it. Our <a href="/acceptable-use">acceptable use policy</a> says so.</li>
          <li>People should know when something was made with AI if it matters to their decision. We wrote a <a href="/guides/ai-ad-labels-india">guide to labels</a>.</li>
          <li>A person should approve every ad. In CleverCut that person is you.</li>
        </ul>
        <h2>About the pictures on this site</h2>
        <p>The studio pictures are real screens from CleverCut. The shop photos are real places photographed by contributors to <a href="https://unsplash.com/license" target="_blank" rel="noopener">Unsplash</a>. They are not our customers. Sample briefs and scripts were written for these pages.</p>
      </div>
      <Closing />
    </>
  );
}

function Contact() {
  return (
    <>
      <Head title="Contact us" lead="Tell us what you are trying to do and we will point you the right way." />
      <div className="st-contact">
        <section><h2>Help with your account</h2><p>Write from the email address you signed up with. If a video went wrong, add its project name.</p><p><a href={`mailto:${COMPANY.email}?subject=Help%20with%20CleverCut`}>{COMPANY.email}</a></p><p>Already logged in? The Feedback button in the app reaches us too.</p></section>
        <section><h2>Agencies and larger teams</h2><p>For several brands, more videos or an invoice, call or write.</p><p><a href={`tel:${COMPANY.phoneLink}`}>{COMPANY.phone}</a></p></section>
        <section><h2>Privacy and complaints</h2><p>To ask about your data or report an ad, write with “Privacy” or “Complaint” in the subject. We reply within 30 days, and sooner for urgent reports.</p><p><a href={`mailto:${COMPANY.email}?subject=Privacy`}>{COMPANY.email}</a></p></section>
        {COMPANY.offices.map((o) => <section key={o.city}><h2>{o.city} office</h2><address>{o.lines.map((l) => <span key={l}>{l}</span>)}</address></section>)}
      </div>
    </>
  );
}

export const HELP = [
  ['Getting started', [
    ['Do I need to know how to write a script?', 'No. Say what you sell in your own words and you get three scripts to pick from. You can change any line before the video is made.'],
    ['What do I need before I start?', 'Your business name, what you want to advertise and the offer. A clear product photo and your logo help, but you can start without them.'],
    ['Can I use a script I already have?', 'Yes. Paste it in. It is split into scenes for you to review before the video is made.'],
    ['Can CleverCut read my website?', 'Yes. Paste the link and it drafts a brief from your products and offers. Check it before you go on.'],
  ]],
  ['Making videos', [
    ['Which languages can the ad be in?', `${LANGUAGES}. Ask someone who speaks the language to check the script before you publish.`],
    ['How long can a video be?', '15, 20 or 30 seconds, in vertical, square or wide.'],
    ['How long does it take?', 'Scripts take a minute or two. A video takes longer, usually some minutes. You can close the page and find it in your projects.'],
    ['Can I change a finished video?', 'You can change the script and make a new version, which uses another credit. Small edits such as trimming are quicker in a video editor.'],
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
      <Head title="Help and questions" lead="Can’t find it here? Write to us and a person will answer."><a className="cc-btn cc-btn--secondary" href="/contact">Contact us</a></Head>
      {HELP.map(([group, items]) => (
        <section key={group} className="lp-questions st-help"><h2>{group}</h2><div>{items.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div></section>
      ))}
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
  page('/features', 'Features: AI scripts and video ads in 11 Indian languages', 'Start from a brief, website or script. Get three ad scripts, checks before the video, your product and logo, and every shape for Reels and YouTube.', () => <Features />),
  page('/how-it-works', 'How it works: from a brief to a video ad in five steps', 'How CleverCut turns a few lines about your offer into a video ad, what you approve on the way, and what it can’t do.', () => <HowItWorks />),
  page('/pricing', 'Pricing: pay per video, no subscription', 'One credit makes one video ad of up to 30 seconds. Start free during early access. No monthly fee, and failed videos return the credit.', () => <Pricing />),
  page('/industries', 'Video ads by industry', 'Sample briefs and script ideas for fashion, jewellery, food, skincare, fitness and real estate businesses in India.', () => <Industries />),
  ...INDUSTRIES.map((i) => page(`/industries/${i.slug}`, i.title, i.description, () => <Industry industry={i} />, { crumbs: [['Industries', '/industries'], [i.name]], image: `/photos/${i.photo}.webp` })),
  page('/guides', 'Guides to making better video ads', 'Practical guides on briefs, video sizes, AI labels in India and the 2027 festival calendar.', () => <GuidesList />),
  ...GUIDES.map((g) => page(`/guides/${g.slug}`, g.title, g.description, () => <Guide guide={g} />, { crumbs: [['Guides', '/guides'], [g.title]], article: g.date, image: `/photos/${g.photo}.webp` })),
  page('/about', 'About CleverCut', 'CleverCut is made by Clevertize, an advertising agency in Bengaluru and Mumbai. Why we built it and how we think about AI in ads.', () => <About />),
  page('/contact', 'Contact CleverCut', 'Email, phone and office addresses for CleverCut support, agencies and privacy questions.', () => <Contact />),
  page('/help', 'Help and questions', 'Answers about starting an ad, languages, video length, credits, ownership and deleting your account.', () => <Help />),
  page('/terms', 'Terms of Service', 'The terms for using CleverCut.', () => <Legal doc={TERMS} />),
  page('/privacy', 'Privacy Policy', 'What CleverCut collects, why, who processes it and how to delete it.', () => <Legal doc={PRIVACY} />),
  page('/refunds', 'Refund and Cancellation Policy', 'How credits and payments are returned, and how to ask.', () => <Legal doc={REFUNDS} />),
  page('/acceptable-use', 'Acceptable Use Policy', 'What you can’t make with CleverCut, and how to report it.', () => <Legal doc={ACCEPTABLE_USE} />),
];
export const HOME = { path: '/', title: 'CleverCut: AI video ads for Indian businesses', description: 'Tell CleverCut what you sell and get a video ad. Three scripts to choose from in English, Hindi and nine more Indian languages, for Reels, YouTube and feeds.', image: '/og-image.png' };

/** Machine-readable details for search engines. Only things that are visible on the page. */
export function structuredData(p) {
  const org = { '@type': 'Organization', '@id': `${SITE_URL}/#org`, name: COMPANY.product, legalName: COMPANY.legalName, url: `${SITE_URL}/`, logo: `${SITE_URL}/og-image.png`, email: COMPANY.email, telephone: COMPANY.phone, sameAs: COMPANY.social.map(([, u]) => u), address: { '@type': 'PostalAddress', streetAddress: '43, Residency Road, Ashok Nagar', addressLocality: 'Bengaluru', addressRegion: 'Karnataka', postalCode: '560025', addressCountry: 'IN' } };
  const graph = [];
  if (p.path === '/') graph.push(org, { '@type': 'WebSite', name: COMPANY.product, url: `${SITE_URL}/`, publisher: { '@id': org['@id'] } });
  if (p.path === '/contact' || p.path === '/about') graph.push(org);
  if (p.crumbs) graph.push({ '@type': 'BreadcrumbList', itemListElement: [['Home', '/'], ...p.crumbs].map(([name, href], i) => ({ '@type': 'ListItem', position: i + 1, name, ...(href ? { item: SITE_URL + href } : {}) })) });
  if (p.article) graph.push({ '@type': 'Article', headline: p.title, description: p.description, datePublished: p.article, dateModified: p.article, image: SITE_URL + p.image, author: { '@type': 'Organization', name: COMPANY.product, url: `${SITE_URL}/about` }, publisher: { '@type': 'Organization', name: COMPANY.legalName } });
  return graph.length ? { '@context': 'https://schema.org', '@graph': graph } : null;
}
