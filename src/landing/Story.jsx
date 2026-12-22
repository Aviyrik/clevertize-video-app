import React, { useRef } from 'react';
import { Check, Clapperboard, Download, MessageCircle, Mic, Ratio, Timer } from 'lucide-react';
import { Film, useInView, useSteps } from '../site/motion.jsx';

/** How an ad gets made, shown with the studio's own screens. The shop, brief and scripts are samples written for this page. */
const BRIEF = 'New winter jackets at our store in Pune. Flat 20% off till Sunday. For people who want one good jacket for work and weekends.';
const SCRIPTS = [
  ['It’s just a jacket', 'Emotional turn', '“It’s just a jacket.” Then she turns to the mirror.'],
  ['Monday to Sunday', 'Everyday use', 'One jacket. A meeting, a wedding, a train.'],
  ['Do you have this in M?', 'Urgency', '“Do you have this in M?” The answer is why she came today.'],
];
const SCENES = [
  ['Opening', '0:00', 'She lifts a jacket off the rail and holds it up.', '“It’s just a jacket.”'],
  ['Turn', '0:05', 'She turns it to the light and stops smiling politely.', '“Oh.”'],
  ['Mirror', '0:10', 'She sees herself in it.', '“Okay. Maybe not just.”'],
  ['Offer', '0:15', 'The shop window at dusk, the price and the last day.', '“Flat 20% off, till Sunday.”'],
];

const Steps = ({ at }) => (
  <div className="ui-steps">{['Your offer', 'Choose script', 'Produce video'].map((s, i) => <span key={s} className={i < at ? 'done' : i === at ? 'now' : ''}><i>{i < at ? <Check size={11} strokeWidth={3} /> : `0${i + 1}`}</i>{s}</span>)}</div>
);

function BriefScreen({ on }) {
  const n = useSteps(on, BRIEF.length, 22);
  return (
    <>
      <Steps at={0} />
      <div className="ui-card ui-brief">
        <strong>What are you promoting?</strong>
        <p>{BRIEF.slice(0, n)}{n < BRIEF.length && <b className="ui-caret" />}</p>
        <span className="ui-row"><em>{n} characters</em><span className="ui-chip"><Mic size={12} />Dictate</span></span>
      </div>
      <div className="ui-pair">
        <div className="ui-card"><small>Language</small><span className="ui-choices"><b>English</b><b>हिन्दी</b><b className="on">Hinglish</b><b>मराठी</b></span></div>
        <div className="ui-card"><small>Length</small><span className="ui-choices"><b>15s</b><b className="on">20s</b><b>30s</b></span></div>
        <div className="ui-card"><small>Shape</small><span className="ui-choices"><b className="on">9:16</b><b>1:1</b><b>16:9</b></span></div>
      </div>
    </>
  );
}

function ScriptScreen({ on }) {
  const n = useSteps(on, 4, 650);
  return (
    <>
      <Steps at={1} />
      {SCRIPTS.map(([title, angle, line], i) => (
        <div key={title} className={`ui-card ui-script${n > i ? ' ready' : ''}${n > 3 && i === 0 ? ' on' : ''}`}>
          <span className="ui-row"><span><b className="ui-tag">Script {i + 1}</b><em>{angle}</em></span><span className="ui-radio">{n > 3 && i === 0 && <Check size={12} strokeWidth={3} />}</span></span>
          <strong>{title}</strong>
          <p>{line}</p>
          <span className="ui-row ui-meta"><span><Timer size={12} />20s</span><span><Ratio size={12} />9:16</span></span>
        </div>
      ))}
    </>
  );
}

function SceneScreen({ on }) {
  const n = useSteps(on, 22, 190);
  const passed = Math.max(0, Math.min(18, n - 4));
  return (
    <>
      <Steps at={1} />
      <div className="ui-scenes">
        {SCENES.map(([beat, at, shows, says], i) => (
          <div key={beat} className={`ui-card ui-scene${n > i ? ' ready' : ''}`}>
            <img src={`/videos/scene-${i + 1}.webp`} alt="" loading="lazy" />
            <span className="ui-row"><strong>{beat}</strong><em>{at}</em></span>
            <p><Clapperboard size={12} />{shows}</p>
            <p><MessageCircle size={12} />{says}</p>
          </div>
        ))}
      </div>
      <div className="ui-card ui-gate"><span className="ui-row"><strong>Script check</strong><em>{passed} of 18 passed</em></span><span className="ui-ticks">{Array.from({ length: 18 }, (_, i) => <i key={i} className={i < passed ? 'on' : ''} />)}</span></div>
    </>
  );
}

function VideoScreen() {
  return (
    <>
      <Steps at={2} />
      <div className="ui-player">
        <div className="ui-video"><Film name="film-shop" /><span>“It’s just a jacket.”</span></div>
        <div className="ui-side">
          <strong>It’s just a jacket</strong>
          <em>20 seconds, 9:16, Hinglish</em>
          <ul>{SCENES.map(([beat, at], i) => <li key={beat} className={i === 0 ? 'now' : ''}><img src={`/videos/scene-${i + 1}.webp`} alt="" loading="lazy" /><span>{beat}<em>{at}</em></span></li>)}</ul>
          <span className="ui-button"><Download size={14} />Download</span>
        </div>
      </div>
    </>
  );
}

const CHAPTERS = [
  { Screen: BriefScreen, title: 'Say what you are selling', text: 'Write it the way you would explain it to a new shop assistant, or dictate it. Or paste a product link, from Amazon or your own store, and the brief is drafted from that page with its photo. You can bring a script you already have, too.', facts: ['A few lines are enough', 'Eleven languages', 'Product photo and logo optional'] },
  { Screen: ScriptScreen, title: 'Choose between three different ads', text: 'You don’t get one script reworded three times. Each has its own idea, its own opening line and its own reason to buy today. Read them side by side, pick one and change any line you like.', facts: ['No credit used yet', 'Ask for three more if none fit'] },
  { Screen: SceneScreen, title: 'See every scene before it is made', text: 'The script is laid out second by second: who is on screen, what happens and what is said. Then it is checked on 18 points, from the language of the dialogue to whether each claim was really in your brief.', facts: ['Edit any scene', 'Problems are explained in plain words'] },
  { Screen: VideoScreen, title: 'Get an ad you can run today', text: 'The video is made in the shape and length you chose. Watch it with the sound on, download it and put it on Instagram, YouTube or your own site. If a video fails, the credit comes back by itself.', facts: ['Yours to use in paid ads', 'Saved in your projects'] },
];

function Chapter({ chapter: c, index }) {
  const ref = useRef(null);
  const on = useInView(ref, 0.45);
  const { Screen } = c;
  return (
    <li className={`sy-chapter${index % 2 ? ' sy-chapter--flip' : ''}`} ref={ref}>
      <div className="sy-text">
        <h3><span>{index + 1}</span>{c.title}</h3>
        <p>{c.text}</p>
        <ul>{c.facts.map((f) => <li key={f}>{f}</li>)}</ul>
      </div>
      <div className="sy-screen" aria-hidden="true"><div className="ui"><Screen on={on} /></div></div>
    </li>
  );
}

export default function Story() {
  return <ol className="sy">{CHAPTERS.map((c, i) => <Chapter key={c.title} chapter={c} index={i} />)}</ol>;
}
