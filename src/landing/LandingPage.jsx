import React, { useEffect, useRef, useState } from 'react';
import { FileText, Globe, Pause, PenLine, Play } from 'lucide-react';
import SiteLayout from '../site/SiteLayout.jsx';
import { COMPANY } from '../site/company.js';
import { INDUSTRIES } from '../site/industries.js';
import { GUIDES } from '../site/guides.jsx';
import { AdShot, ReelFoot, useTicker } from '../site/Reel.jsx';
import { AD_ORDER, SAMPLE_ADS, SHOTS_IN_AD } from '../site/sampleAds.js';
import { Closing, GuideCards, IndustryTiles } from '../site/blocks.jsx';
import { cleanWebsiteLink, keepLandingStart, waitingLandingStart } from '../utils/landingStart.js';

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
  { name: 'Saree shop', ad: 'fashion', text: 'Wedding season sale at our saree shop in Jaipur. 20% off silk sarees till Sunday. For brides and their mothers.' },
  { name: 'Skincare', ad: 'skincare', text: 'Launching a vitamin C face serum for oily skin, ₹499. For women aged 20 to 30 who shop online.' },
  { name: 'Gym', ad: 'fitness', text: 'New Year offer at our gym in Pune. Three months for the price of two. For office workers who keep putting it off.' },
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

function StartBox({ onStart, onExample }) {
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
    <form className="lp-box cc-dark" onSubmit={submit} noValidate data-testid="landing-start">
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
                <button key={ex.name} type="button" className="lp-example" onClick={() => { type(ex.text); onExample(ex.ad); fieldRef.current?.focus({ preventScroll: true }); }}>{ex.name}</button>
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

// "Offer ends Sunday", in the languages an ad can be in
const SUNDAY = [
  ['en', 'Offer ends Sunday'], ['hi', 'ऑफ़र रविवार तक'], ['ta', 'சலுகை ஞாயிறு வரை'], ['bn', 'অফার রবিবার পর্যন্ত'], ['te', 'ఆఫర్ ఆదివారం వరకు'], ['hi-Latn', 'Offer Sunday tak'],
  ['mr', 'ऑफर रविवारपर्यंत'], ['gu', 'ઓફર રવિવાર સુધી'], ['kn', 'ಆಫರ್ ಭಾನುವಾರದವರೆಗೆ'], ['pa', 'ਆਫ਼ਰ ਐਤਵਾਰ ਤੱਕ'], ['ml', 'ഓഫർ ഞായറാഴ്ച വരെ'],
];
const SHAPES = [['tall', '9:16', 'Reels, Shorts and Stories'], ['square', '1:1', 'Instagram and Facebook feeds'], ['wide', '16:9', 'YouTube and websites']];

/** The top of the page: the box to start in, and a sample ad that recolours everything around it as it changes. */
function Hero({ onStart, note, onTone }) {
  const ref = useRef(null);
  const [playing, setPlaying] = useState(true);
  const [typing, setTyping] = useState(false); // the page holds still while someone writes
  const [picked, setPicked] = useState({ index: 0, tick: 0 });
  const tick = useTicker(ref, 1900, playing && !typing);
  const since = tick - picked.tick;
  const index = (picked.index + Math.floor(since / SHOTS_IN_AD)) % AD_ORDER.length;
  const ad = AD_ORDER[index];
  const shot = since % SHOTS_IN_AD;
  const last = useRef(ad);
  const behind = last.current;
  useEffect(() => {
    onTone(ad);
    const t = setTimeout(() => { last.current = ad; }, 900);
    return () => clearTimeout(t);
  }, [ad, onTone]);
  const show = (name) => setPicked({ index: AD_ORDER.indexOf(name), tick });

  return (
    <section className={`lp-hero${playing ? '' : ' rl--paused'}`} id="start" data-tone={ad} data-page-top="" ref={ref}>
      <span className="lp-wash" data-tone={behind} aria-hidden="true" />
      <span className="lp-wash lp-wash--in" key={ad} data-tone={ad} aria-hidden="true" />
      <div className="lp-hero-in">
        <h1><span>Tell us what you sell.</span> <span>Get a video ad.</span></h1>
        <p className="lp-lede">Start with a few lines, your website, or a script you already have. CleverCut writes the ad, checks it, and makes the video.</p>
        <div onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}><StartBox onStart={onStart} onExample={show} /></div>
        <p className="lp-note" id="lp-start-note">{note}</p>
      </div>
      <figure className="rl lp-reel">
        <div className="rl-screen"><AdShot key={`${ad}-${shot}`} ad={ad} shot={shot} eager /></div>
        <ReelFoot shot={shot} playing={playing} onToggle={() => setPlaying(!playing)} />
      </figure>
      <div className="lp-trades" role="group" aria-label="Show a sample ad for">
        {AD_ORDER.map((name) => <button key={name} type="button" aria-pressed={name === ad} onClick={() => show(name)}>{SAMPLE_ADS[name].shop}</button>)}
      </div>
    </section>
  );
}

/** One ad, changing shape. */
function Shapes() {
  const ref = useRef(null);
  const [playing, setPlaying] = useState(true);
  const [picked, setPicked] = useState(0);
  const tick = useTicker(ref, 2400, playing);
  const at = playing ? (picked + tick) % SHAPES.length : picked;
  return (
    <section className="lp-section lp-block lp-formats" id="formats" data-tone="real-estate" ref={ref}>
      <div className="lp-head">
        <h2>Made for where it will run</h2>
        <p>Choose the shape and a length of 15, 20 or 30 seconds first, and the scenes are planned to fit. <a href="/guides/video-ad-sizes-instagram-youtube">Which size should I use?</a></p>
        <div className="lp-shapes" role="group" aria-label="Shape">
          {SHAPES.map(([id, ratio, use], i) => (
            <button key={id} type="button" aria-pressed={i === at} onClick={() => { setPicked(i); setPlaying(false); }}><strong>{ratio}</strong><span>{use}</span></button>
          ))}
        </div>
        <button type="button" className="lp-play" onClick={() => { setPicked(playing ? at : (at - tick % SHAPES.length + SHAPES.length) % SHAPES.length); setPlaying(!playing); }}>
          {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}{playing ? 'Pause' : 'Play'}
        </button>
      </div>
      <div className="lp-stage" aria-hidden="true"><div className={`lp-frame lp-frame--${SHAPES[at][0]}`}><AdShot ad="jewellery" shot={0} still /></div></div>
    </section>
  );
}

export default function LandingPage({ onStart, onLogin, onSignup, hasInvite = false }) {
  const [language, setLanguage] = useState('English');
  const [chosen, setChosen] = useState(0);
  const [tone, setTone] = useState(AD_ORDER[0]);

  // "Start an ad" on another page links to /#start: put the cursor in the box when it brings someone here
  useEffect(() => {
    if (window.location.hash === '#start') document.getElementById('lp-start-field')?.focus({ preventScroll: true });
  }, []);

  const backToBox = (e) => {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    document.getElementById('lp-start-field')?.focus({ preventScroll: true });
  };

  return (
    <SiteLayout path="/" tone={tone} onLogin={onLogin} onSignup={onSignup}>
      <Hero onStart={onStart} onTone={setTone} note={hasInvite ? 'Your invite code is saved. Sign up and it is added to your account.' : 'You sign up on the next step. What you typed comes with you.'} />

      <section className="lp-tongues cc-dark" aria-label="Languages">
        <p className="lp-hidden">Ads can be in English, Hindi, Hinglish, Marathi, Gujarati, Bengali, Punjabi, Tamil, Telugu, Kannada and Malayalam.</p>
        <div aria-hidden="true">
          {[0, 1].map((n) => <ul key={n}>{SUNDAY.map(([lang, text], i) => <li key={lang} lang={lang} data-tone={AD_ORDER[i % AD_ORDER.length]}>{text}</li>)}</ul>)}
        </div>
      </section>

      <section className="lp-section" id="scripts">
        <div className="lp-wide">
          <h2>One brief in. Three ads to choose from.</h2>
          <div>
            <p>Each script takes a different idea and opens a different way. Here is what a saree shop in Jaipur might see for this brief: “{EXAMPLES[0].text}”</p>
            <div className="lp-lang" role="group" aria-label="Show the sample scripts in">
              {['English', 'Hindi', 'Hinglish'].map((l) => (
                <button key={l} type="button" aria-pressed={language === l} onClick={() => setLanguage(l)}>{l === 'Hindi' ? 'हिन्दी' : l}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="lp-scripts" role="group" aria-label="Sample scripts">
          {SAMPLE_SCRIPTS.map((s, i) => (
            <button key={s.idea} type="button" className="lp-script" data-tone={['fashion', 'food', 'fitness'][i]} aria-pressed={chosen === i} onClick={() => setChosen(i)}>
              <img src="/photos/fashion.webp" alt="" loading="lazy" style={{ objectPosition: ['46% 60%', '24% 100%', '82% 60%'][i], transformOrigin: ['48% 62%', '20% 100%', '72% 62%'][i] }} />
              <span className="lp-script-text">
                <span className="lp-idea">{s.idea}</span>
                <span className="lp-line" lang={language === 'Hindi' ? 'hi' : language === 'Hinglish' ? 'hi-Latn' : 'en'}>{s[language]}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="lp-section" id="control">
        <div className="lp-studio-block" data-tone="skincare">
          <div className="lp-wide">
            <h2>You approve the script before any video is made</h2>
            <p>Simple Studio takes three steps. Director Mode lets you choose the idea, the opening and the scenes. <a href="/how-it-works">See how it works</a></p>
          </div>
          <picture className="lp-studio">
            <source media="(max-width: 600px)" srcSet="/landing-studio-phone.webp" width="980" height="729" />
            <img src="/landing-studio.webp" width="2040" height="1090" loading="lazy" alt="The CleverCut studio with the saree shop brief typed in, and choices for language, length and shape below it." />
          </picture>
        </div>
        <dl className="lp-controls">
          {CONTROLS.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}
        </dl>
        <p className="st-after"><a href="/features">See all features</a></p>
      </section>

      <section className="lp-section" id="industries">
        <div className="lp-wide"><h2>Built around how Indian businesses sell</h2><p>Every business has its own reasons to buy. Pick yours for a sample brief and three script ideas.</p></div>
        <IndustryTiles />
      </section>

      <Shapes />

      <section className="lp-section lp-block lp-price" data-tone="food">
        <h2>Pay for videos, not for a subscription</h2>
        <div><p>One credit makes one video of up to 30 seconds. Writing scripts doesn’t use credits, and a failed video gives the credit back. Early access starts free.</p><a className="cc-btn cc-btn--primary cc-btn--lg" href="/pricing">See pricing</a></div>
      </section>

      <section className="lp-section">
        <div className="lp-head"><h2>Guides to making better ads</h2></div>
        <GuideCards level={3} />
      </section>

      <section className="lp-section lp-questions" id="questions">
        <div className="lp-head"><h2>Before you start</h2><p><a href="/help">All questions</a></p></div>
        <div>
          {QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>

      <Closing tone="jewellery" title="What are you selling this week?" onStart={backToBox} />
    </SiteLayout>
  );
}
