import React, { useState } from 'react';
import { Building2, CalendarDays, Check, Clapperboard, ImagePlus, Languages, Link2, ListChecks, Minus, Ratio, RotateCcw, ScrollText } from 'lucide-react';
import { PLANS, YEARLY_SAVING, rupees } from '../data/plans.js';
import SubscribeModal from '../components/v2/SubscribeModal.jsx';

const priceOf = (p, yearly) => (yearly ? p.yearly : p.monthly);
const perVideo = (p, yearly) => rupees(Math.round(priceOf(p, yearly) / p.credits));

const INCLUDED = [
  [ScrollText, 'Scripts don’t use credits', 'Simple Studio writes three at a time. Read them, and ask for more if none fit.'],
  [Clapperboard, 'Both ways to work', 'Simple Studio for speed, Director Mode when you want a say in every line.'],
  [Languages, '11 languages', 'English, Hindi, Hinglish and eight more, with dialogue in that language’s own script.'],
  [Ratio, 'Every shape and length', 'Vertical, square and wide. 15, 20 or 30 seconds, all for one credit.'],
  [Link2, 'Start from a product link', 'Paste one from Amazon or your own store and the brief is drafted for you.'],
  [ImagePlus, 'Your product and logo', 'Add a product photo and your logo to go into the video.'],
  [CalendarDays, 'Festivals and occasions', 'Set the occasion and how strongly it should show in the ad.'],
  [Building2, 'Several businesses', 'Keep a profile for each shop, brand or client on one account.'],
  [ListChecks, 'Yours to use in paid ads', 'Run your videos on Instagram, Facebook, YouTube or your own site.'],
  [RotateCcw, 'Failed videos are returned', 'If a video can’t be made, its credit comes back by itself.'],
];
const MONTHS = {
  starter: ['A clothing store in Pune', ['Weekend offer', 'New arrivals', 'The same offer in Marathi', 'Month-end sale'], [2, 2]],
  growth: ['A sweets brand in three cities', ['Three openings for one gift box', 'Two best sellers, in Hindi and English', 'A festival offer', 'Two square ads for the feed'], [5, 2]],
  studio: ['An agency with five clients', ['Five videos for each client', 'A separate profile for every brand', 'Different languages for different cities', 'Extra videos when a launch needs them'], [5, 5]],
};
const ROWS = [
  ['Videos', (p) => (p.monthly ? `${p.credits} a month` : 'With an invite code')],
  ['Price for each video', (p, y) => (p.monthly ? perVideo(p, y) : false)],
  ['Extra videos', (p) => (p.extra ? `${rupees(p.extra)} each` : false)],
  ['Unused videos carry over', (p) => Boolean(p.monthly)],
  ['Scripts don’t use credits', () => true],
  ['Simple Studio and Director Mode', () => true],
  ['11 languages, all shapes, up to 30 seconds', () => true],
  ['Several businesses on one account', () => true],
  ['Use in paid ads', () => true],
];
const USES = [['Get scripts, change them or ask for more', 'Free'], ['Make a video of 15, 20 or 30 seconds', '1 credit'], ['Make a new version of a video', '1 credit'], ['A video that fails', 'Returned']];
const QUESTIONS = [
  ['What is a credit?', 'One credit makes one video of up to 30 seconds, in any shape and language. Scripts never use credits.'],
  ['Do I get a free video?', 'No. A new account starts with 0 credits. You can write and read scripts straight away. To make a video, choose a plan or add an invite code if we gave you one. An invite code gives you 2 videos.'],
  ['What if I run out of videos?', 'You can buy extra videos at your plan’s price, or move to a bigger plan.'],
  ['Do unused videos carry over?', 'Yes, on every paid plan, for as long as you are subscribed.'],
  ['Can I cancel?', 'Yes, at any time. Your plan runs to the end of the period you have paid for and doesn’t renew.'],
  ['What if I don’t like a video?', 'A finished video uses its credit even if it isn’t what you hoped for, because making it costs us computing time. That is why you read the full script first. If the video has a clear fault, such as missing sound or the wrong product, tell us and we will look at returning it.'],
  ['Can I get a refund?', 'Within 7 days of paying, if none of that payment’s credits have been used. The full rules are in the refund policy.'],
  ['Is GST included?', 'No. Prices are shown without GST, which is added when you pay.'],
  ['Where do I put an invite code?', 'Sign up, open Credits in the app and type it there. The credits are added at once. If you came through an invite link, it is added for you.'],
];
/** One picture seen through as many frames as the plan has videos: more videos, more frames. */
function Frames({ plan }) {
  const [cols, rows] = MONTHS[plan.id][2];
  return (
    <div className="pr-films" role="img" aria-label={`${plan.credits} videos`} style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
      {Array.from({ length: plan.credits }, (_, i) => <i key={i} style={{ backgroundImage: `url(/photos/month-${plan.id}.webp)`, backgroundSize: `${cols * 100}% ${rows * 100}%`, backgroundPosition: `${((i % cols) / (cols - 1)) * 100}% ${(Math.floor(i / cols) / (rows - 1)) * 100}%` }} />)}
    </div>
  );
}
const cell = (v) => (v === true ? <><Check size={17} aria-hidden="true" /><span className="pr-sr">Yes</span></> : v === false ? <><Minus size={17} aria-hidden="true" /><span className="pr-sr">No</span></> : v);

export default function Pricing() {
  const [yearly, setYearly] = useState(false);
  const [chosen, setChosen] = useState(null);
  const Cta = ({ p, small }) => (p.monthly
    ? <button type="button" className={`cc-btn ${p.popular && !small ? 'cc-btn--primary' : 'cc-btn--secondary'}`} aria-label={`Subscribe to ${p.name}`} onClick={() => setChosen(p)}>Subscribe</button>
    : <a className="cc-btn cc-btn--secondary" href="/login">Start free</a>);
  return (
    <>
      <header className="pr-head">
        <h1>Pick a plan by how often you advertise</h1>
        <p className="st-lead">Every plan has every feature. You only choose how many videos you need in a month.</p>
        <div className="pr-toggle" role="group" aria-label="How to pay">
          <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>Monthly</button>
          <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>Yearly<em>Save up to {YEARLY_SAVING}%</em></button>
        </div>
      </header>

      <section className="pr-plans" aria-label="Plans">
        {PLANS.map((p) => (
          <article key={p.id} className={`pr-plan${p.popular ? ' pr-plan--pick' : ''}`}>
            <div className="pr-photo"><img src={`/photos/${p.photo}-800.webp`} alt="" />{p.popular && <span>Recommended</span>}</div>
            <div className="pr-body">
              <h2>{p.name}</h2>
              <p className="pr-for">{p.for}</p>
              <p className="pr-price"><strong>{rupees(priceOf(p, yearly))}</strong>{p.monthly > 0 && <span>a month</span>}</p>
              <p className="pr-bill">{!p.monthly ? 'No card, no time limit' : yearly ? `${rupees(p.yearly * 12)} paid once a year, plus GST` : 'Paid monthly, plus GST'}</p>
              <Cta p={p} />
              <p className="pr-count"><b>{p.credits}</b><span>{p.monthly ? 'videos a month' : 'credits to start'}<em>{p.monthly ? `${perVideo(p, yearly)} for each video` : 'Scripts don’t use credits'}</em></span></p>
              <ul>{p.gets.slice(1).map((t) => <li key={t}><Check size={16} aria-hidden="true" />{t}</li>)}<li><Check size={16} aria-hidden="true" />Every feature</li></ul>
            </div>
          </article>
        ))}
      </section>
      <p className="pr-more">Need more than 25 videos a month? <a href="/contact#contact-us">Talk to us</a>.</p>

      <section className="pd-block">
        <h2>What you get on every plan</h2>
        <ul className="pr-in">{INCLUDED.map(([Icon, t, d]) => <li key={t}><Icon size={20} aria-hidden="true" /><h3>{t}</h3><p>{d}</p></li>)}</ul>
      </section>

      <section className="pd-block">
        <h2>What a month could look like</h2>
        <div className="pr-months">
          {PLANS.filter((p) => MONTHS[p.id]).map((p) => (
            <div key={p.id}>
              <h3>{p.name}</h3>
              <p>{MONTHS[p.id][0]}</p>
              <Frames plan={p} />
              <ul>{MONTHS[p.id][1].map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          ))}
        </div>
      </section>

      <section className="pd-block">
        <h2>Compare the plans</h2>
        <div className="st-table pr-table" tabIndex={0} role="region" aria-label="Compare the plans"><table>
          <thead><tr><td />{PLANS.map((p) => <th key={p.id} scope="col"><b>{p.name}</b>{p.monthly ? `${rupees(priceOf(p, yearly))} a month` : 'Free'}</th>)}</tr></thead>
          <tbody>{ROWS.map(([name, get]) => <tr key={name}><th scope="row">{name}</th>{PLANS.map((p) => <td key={p.id}>{cell(get(p, yearly))}</td>)}</tr>)}</tbody>
          <tfoot><tr><td />{PLANS.map((p) => <td key={p.id}><Cta p={p} small /></td>)}</tr></tfoot>
        </table></div>
      </section>

      <section className="pd-block pr-uses">
        <h2>What uses a credit</h2>
        <dl>{USES.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
      </section>

      <section className="lp-questions pd-block"><h2>Questions about paying</h2><div>{QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}<p className="st-after">See the <a href="/refunds">refund and cancellation policy</a>.</p></div></section>

      <SubscribeModal plan={chosen} yearly={yearly} onClose={() => setChosen(null)}>
        <p>Have an invite code from us? Create an account and add it on the Credits page to make videos now.</p>
        <div className="cc-subscribe-actions"><a className="cc-btn cc-btn--primary" href="/login">Create a free account</a></div>
      </SubscribeModal>
    </>
  );
}
