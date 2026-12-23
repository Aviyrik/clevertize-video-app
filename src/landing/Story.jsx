import React, { useRef } from 'react';
import { Check, Clapperboard, Copy, Download, MessageCircle, Mic, Ratio, RotateCcw, Share2, Timer } from 'lucide-react';
import { Film, useInView, useSteps } from '../site/motion.jsx';

/** How an ad gets made, shown with the studio's own screens. The shop, brief and scripts are samples written for this page. */
const BRIEF = 'New winter jackets at our store in Pune. Flat 20% off till Sunday. For people who want one good jacket for work and weekends.';
const SCRIPTS = [
  ['It’s just a jacket', 'Problem and relief', '“It’s just a jacket.” Then she turns to the mirror.'],
  ['Monday to Sunday', 'Customer experience', 'One jacket. A meeting, a wedding, a train.'],
  ['Do you have this in M?', 'Limited-time offer', '“Do you have this in M?” The answer is why she came today.'],
];
const SCENES = [
  ['Opening', '0:00 – 0:05', 'She lifts a jacket off the rail and holds it up.', '“It’s just a jacket.”'],
  ['Turn', '0:05 – 0:10', 'She turns it to the light and stops smiling politely.', '“Oh.”'],
  ['Mirror', '0:10 – 0:15', 'She sees herself in it.', '“Okay. Maybe not just.”'],
  ['Offer', '0:15 – 0:20', 'She walks out wearing it, past the shop window at dusk.', '“Flat 20% off, till Sunday.”'],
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
        <div className="ui-card"><small>Language</small><span className="ui-choices"><b className="on">English</b><b>हिन्दी</b><b>Hinglish</b><b>मराठी</b></span></div>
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

/** What the app shows before a video is made: the script in words. There are no pictures of the scenes at this point. */
function ReadScreen({ on }) {
  const n = useSteps(on, SCENES.length, 520);
  return (
    <>
      <Steps at={1} />
      <div className="ui-card ui-read">
        <span className="ui-row"><strong>It’s just a jacket</strong><em>20s, 9:16</em></span>
        <ol>
          {SCENES.map(([beat, at, shows, says], i) => (
            <li key={beat} className={n > i ? 'ready' : ''}>
              <span className="ui-row"><strong>Scene {i + 1}, {beat.toLowerCase()}</strong><em>{at}</em></span>
              <p><Clapperboard size={13} />{shows}</p>
              <p className="ui-says"><MessageCircle size={13} />{says}</p>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

function VideoScreen() {
  return (
    <>
      <Steps at={2} />
      <div className="ui-player">
        <div className="ui-video"><Film name="film-shop" /></div>
        <div className="ui-side">
          <strong>It’s just a jacket</strong>
          <em>20 seconds, 9:16, English</em>
          <ul>{[[Share2, 'Share'], [RotateCcw, 'Make it again'], [Copy, 'Copy the script']].map(([Icon, t]) => <li key={t}><Icon size={15} />{t}</li>)}</ul>
          <span className="ui-button"><Download size={14} />Download</span>
        </div>
      </div>
    </>
  );
}

const CHAPTERS = [
  { Screen: BriefScreen, title: 'Say what you are selling', text: 'Write it the way you would explain it to a new shop assistant, or dictate it. Or paste a product link, from Amazon or your own store, and the brief is drafted from that page with its photo. You can bring a script you already have, too.', facts: ['A few lines are enough', 'Eleven languages', 'Product photo and logo optional'] },
  { Screen: ScriptScreen, title: 'Choose between three scripts', text: 'Simple Studio writes three from one brief, in a minute or two. Each one takes its own angle: a problem you solve, a customer’s moment, or the offer itself. Compare the opening lines side by side and pick the one that sounds like you.', facts: ['Scripts don’t use credits', 'Ask for three more if none fit'] },
  { Screen: ReadScreen, title: 'Read the whole script first', text: 'Open a script and read it scene by scene: what happens, what is said and how long each part takes. It is all in words. The first time you see the pictures is in the finished video, so read it closely.', facts: ['Nothing is made until you say so', 'Change single lines in Director Mode'] },
  { Screen: VideoScreen, title: 'Then watch the video', text: 'It is made from the script you picked, in the shape and length you chose. Watch it with the sound on, download it and post it where you advertise. If a video fails, the credit comes back by itself.', facts: ['Yours to use in paid ads', 'Saved in your projects'] },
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
