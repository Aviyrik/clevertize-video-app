import React, { useEffect, useRef, useState } from 'react';
import { Check, FileText, Globe, PenLine } from 'lucide-react';
import BrandMark from '../components/v2/BrandMark.jsx';
import LegalDocumentModal from '../components/v2/LegalDocumentModal.jsx';
import { cleanWebsiteLink, keepLandingStart, waitingLandingStart } from '../utils/landingStart.js';
import './landing.css';

const STARTS = [
  {
    kind: 'brief',
    tab: 'Write a brief',
    Icon: PenLine,
    label: 'What is the ad for?',
    placeholder: 'What do you sell, what is the offer, and who is it for?',
    button: 'Start with this brief',
    empty: 'Write a line about what you sell, or pick an example below.',
  },
  {
    kind: 'url',
    tab: 'My website',
    Icon: Globe,
    label: 'Your website link',
    placeholder: 'yourshop.in',
    button: 'Start with this website',
    empty: 'Enter your website address, like yourshop.in.',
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

const EXAMPLES = [
  { name: 'Saree shop', text: 'Wedding season sale at our saree shop in Jaipur. 20% off silk sarees till Sunday. For brides and their mothers.' },
  { name: 'Skincare', text: 'Launching a vitamin C face serum for oily skin, ₹499. For women aged 20 to 30 who shop online.' },
  { name: 'Gym', text: 'New Year offer at our gym in Pune. Three months for the price of two. For office workers who keep putting it off.' },
];

// One made-up shop, used all the way down the page. The lines are samples written for this page.
const SAMPLE_SCRIPTS = [
  {
    idea: 'The mother who says no',
    English: '“We are only looking today.” Forty minutes later, she is choosing a second one.',
    Hindi: '“आज बस देखने आए हैं।” चालीस मिनट बाद, माँ दूसरी साड़ी चुन रही हैं।',
    Hinglish: '“Aaj bas dekhne aaye hain.” Chaalis minute baad, Maa doosri saree chun rahi hain.',
  },
  {
    idea: 'Eleven days to the wedding',
    English: 'The hall is booked and the cards are out. The bride still has nothing to wear.',
    Hindi: 'हॉल बुक है, कार्ड बँट गए हैं। दुल्हन की साड़ी अभी बाकी है।',
    Hinglish: 'Hall book hai, cards bant gaye hain. Dulhan ki saree abhi baaki hai.',
  },
  {
    idea: 'Ask the shopkeeper',
    English: '“Which silk will still look new in twenty years?” He does not even look up. “This one.”',
    Hindi: '“बीस साल बाद भी नई लगे, ऐसी सिल्क कौन सी है?” वे बिना देखे कहते हैं, “यह वाली।”',
    Hinglish: '“Bees saal baad bhi nayi lage, aisi silk kaunsi hai?” Woh bina dekhe kehte hain, “Yeh wali.”',
  },
];

const DIRECTOR_STEPS = ['Brief', 'Settings', 'Understanding', 'Ideas', 'Opening', 'Script', 'Video'];

const CONTROLS = [
  ['Your product, your logo', 'Add a product photo and your logo, and they are used in the video.'],
  ['Do’s and don’ts', 'List what must be said and what must never be. Every script is written around it.'],
  ['Festivals and occasions', 'Tell it the ad is for Diwali, a wedding season or a store opening, and the story changes to suit.'],
  ['Checks before the video', 'The script is checked for mismatched settings, characters and dialogue before any video is made.'],
  ['More than one business', 'Keep a profile for each brand you run and switch between them.'],
  ['Saved as you go', 'Drafts, scripts and finished videos stay in your projects, ready to reopen or download.'],
];

const QUESTIONS = [
  ['Do I need to know how to write a script?', 'No. Say what you sell in your own words and you get three finished scripts to pick from. You can change any line before the video is made.'],
  ['Can I use a script I already have?', 'Yes. Paste it in and it is split into scenes for you to review. You approve the scenes, then make the video.'],
  ['Which languages can the ad be in?', 'English, Hindi, Hinglish, Marathi, Gujarati, Bengali, Punjabi, Tamil, Telugu, Kannada and Malayalam.'],
  ['How long can the video be?', '15, 20 or 30 seconds, in vertical, square or wide.'],
  ['When do I need an account?', 'When you start. It takes a minute, and whatever you typed here is waiting for you inside.'],
];

function StartBox({ onStart }) {
  const kept = useRef(waitingLandingStart()).current;
  const [kind, setKind] = useState(kept?.kind || 'brief');
  const [texts, setTexts] = useState({ brief: '', url: '', script: '', ...(kept ? { [kept.kind]: kept.text } : {}) });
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
      setError(kind === 'url' && typed ? 'That doesn’t look like a website address. Try something like yourshop.in.' : start.empty);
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
    placeholder: start.placeholder,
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
            <div className="lp-examples">
              <span>Try</span>
              {EXAMPLES.map((ex) => (
                <button key={ex.name} type="button" className="lp-example" onClick={() => { type(ex.text); fieldRef.current?.focus(); }}>{ex.name}</button>
              ))}
            </div>
          ) : (
            <p className="lp-box-hint">{kind === 'url' ? 'We read your site for products, offers and brand details.' : 'We split it into scenes for you to review.'}</p>
          )}
          <button type="submit" className="cc-btn cc-btn--primary cc-btn--lg lp-go">{start.button}</button>
        </div>
      </div>
    </form>
  );
}

function StreetVideo() {
  const ref = useRef(null);
  useEffect(() => {
    const quiet = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData;
    const video = ref.current;
    if (quiet || !video) return undefined;
    video.src = '/videos/landing-street.mp4';
    const play = () => video.play().catch(() => {});
    if (typeof IntersectionObserver !== 'function') {
      play();
      return undefined;
    }
    const seen = new IntersectionObserver(([entry]) => (entry.isIntersecting ? play() : video.pause()));
    seen.observe(video);
    return () => seen.disconnect();
  }, []);
  return <video ref={ref} className="lp-street" poster="/videos/background-poster.jpg" muted loop playsInline preload="none" aria-hidden="true" tabIndex={-1} />;
}

export default function LandingPage({ onStart, onLogin, onSignup, hasInvite = false }) {
  const [language, setLanguage] = useState('English');
  const [legal, setLegal] = useState('');
  const [chosen, setChosen] = useState(0);

  const backToBox = () => {
    window.scrollTo({ top: 0, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    document.getElementById('lp-start-field')?.focus({ preventScroll: true });
  };

  return (
    <div className="lp">
      <header className="lp-top">
        <a className="lp-brand" href="/" aria-label="CleverCut home"><BrandMark size={32} title="" /><span>CleverCut</span></a>
        <nav className="lp-nav" aria-label="On this page">
          <a href="#scripts">Scripts</a>
          <a href="#formats">Formats</a>
          <a href="#control">Control</a>
          <a href="#questions">Questions</a>
        </nav>
        <div className="lp-account">
          <button type="button" className="cc-btn cc-btn--ghost" onClick={onLogin}>Log in</button>
          <button type="button" className="cc-btn cc-btn--secondary lp-signup" onClick={onSignup}>Sign up</button>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <StreetVideo />
          <div className="lp-hero-in">
            <h1><span>Tell us what you sell.</span> <span>Get a video ad.</span></h1>
            <p className="lp-lede">Start with a few lines, your website, or a script you already have. CleverCut writes the ad, checks it, and makes the video.</p>
            <StartBox onStart={onStart} />
            <p className="lp-note" id="lp-start-note">
              {hasInvite ? 'Your invite code is saved. Sign up and it is added to your account.' : 'You sign up on the next step. What you typed comes with you.'}
            </p>
          </div>
        </section>

        <section className="lp-section" id="scripts">
          <div className="lp-head">
            <h2>One brief in. Three ads to choose from.</h2>
            <p>Each script takes a different idea and opens a different way. Here is what a saree shop in Jaipur might see.</p>
          </div>
          <div className="lp-desk">
            <div className="lp-brief">
              <span className="lp-small">Sample brief</span>
              <p>{EXAMPLES[0].text}</p>
              <div className="lp-lang" role="group" aria-label="Show the sample scripts in">
                {['English', 'Hindi', 'Hinglish'].map((l) => (
                  <button key={l} type="button" aria-pressed={language === l} onClick={() => setLanguage(l)}>{l === 'Hindi' ? 'हिन्दी' : l}</button>
                ))}
              </div>
              <p className="lp-small">Ads can also be in Marathi, Gujarati, Bengali, Punjabi, Tamil, Telugu, Kannada and Malayalam.</p>
            </div>
            <div className="lp-scripts" role="group" aria-label="Sample scripts">
              {SAMPLE_SCRIPTS.map((s, i) => (
                <button key={s.idea} type="button" className="lp-script" aria-pressed={chosen === i} onClick={() => setChosen(i)}>
                  <span className="lp-script-head"><span>{s.idea}</span><span className="lp-pick" aria-hidden="true">{chosen === i && <Check size={14} strokeWidth={2.6} />}</span></span>
                  <span className="lp-line" lang={language === 'Hindi' ? 'hi' : language === 'Hinglish' ? 'hi-Latn' : 'en'}>{s[language]}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-section" id="formats">
          <div className="lp-formats">
            <div className="lp-head">
              <h2>Made for where it will run</h2>
              <p>Choose the shape and the length before you make the video, and the scenes are planned to fit.</p>
              <dl className="lp-specs">
                <div><dt>Length</dt><dd>15, 20 or 30 seconds</dd></div>
                <div><dt>Shape</dt><dd>Vertical, square or wide</dd></div>
              </dl>
            </div>
            <div className="lp-frames" aria-hidden="true">
              <figure className="lp-frame lp-frame--tall"><i /><figcaption>9:16 for Reels</figcaption></figure>
              <div>
                <figure className="lp-frame lp-frame--wide"><i /><figcaption>16:9 for YouTube</figcaption></figure>
                <figure className="lp-frame lp-frame--square"><i /><figcaption>1:1 for feeds</figcaption></figure>
              </div>
            </div>
          </div>
        </section>

        <section className="lp-section" id="control">
          <div className="lp-head">
            <h2>Hand it over, or direct every step</h2>
            <p>Both ways end in the same place: a script you approved, then the video.</p>
          </div>
          <picture className="lp-studio">
            <source media="(max-width: 600px)" srcSet="/landing-studio-phone.webp" width="980" height="729" />
            <img src="/landing-studio.webp" width="2040" height="1090" loading="lazy" alt="The CleverCut studio with the saree shop brief typed in, and choices for language, length and shape below it." />
          </picture>
          <div className="lp-modes">
            <div>
              <h3>Simple Studio</h3>
              <p>Write the brief, pick one of three scripts, make the video. Good for this week’s offer.</p>
              <ol className="lp-steps"><li>Brief</li><li>Pick a script</li><li>Video</li></ol>
            </div>
            <div>
              <h3>Director Mode</h3>
              <p>Choose the idea, the opening line and the scenes yourself. Good for a launch or a brand film.</p>
              <ol className="lp-steps">{DIRECTOR_STEPS.map((s) => <li key={s}>{s}</li>)}</ol>
            </div>
          </div>
          <dl className="lp-controls">
            {CONTROLS.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}
          </dl>
        </section>

        <section className="lp-section lp-questions" id="questions">
          <div className="lp-head"><h2>Before you start</h2></div>
          <div>
            {QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
          </div>
        </section>

        <section className="lp-close">
          <div>
            <h2>What are you selling this week?</h2>
            <button type="button" className="cc-btn cc-btn--primary cc-btn--lg" onClick={backToBox}>Write a brief</button>
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <span>CleverCut, by Clevertize</span>
        <div>
          <button type="button" onClick={() => setLegal('terms')}>Terms of Service</button>
          <button type="button" onClick={() => setLegal('privacy')}>Privacy Policy</button>
          <button type="button" onClick={onLogin}>Log in</button>
        </div>
      </footer>
      <LegalDocumentModal isOpen={Boolean(legal)} onClose={() => setLegal('')} initialTab={legal || 'terms'} />
    </div>
  );
}
