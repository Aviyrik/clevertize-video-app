import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { SAMPLE_ADS, SHOTS_IN_AD } from './sampleAds.js';

const SHOT_MS = 1900;

/** Counts up while the element is on screen, the tab is open and nothing asks for less motion. */
export function useTicker(ref, ms, on = true) {
  const [tick, setTick] = useState(0);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.25 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [ref]);
  useEffect(() => {
    if (!on || !seen || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const t = setInterval(() => { if (!document.hidden) setTick((n) => n + 1); }, ms);
    return () => clearInterval(t);
  }, [on, seen, ms]);
  return tick;
}

/** One moment of a sample ad. The photo fills whatever shape the frame has, so the same ad fits every size. */
export function AdShot({ ad: name, shot, alt = '', eager = false, still = false }) {
  const ad = SAMPLE_ADS[name];
  const s = ad.shots[shot];
  return (
    <span className={`rl-shot${still ? ' rl-shot--still' : ''}`} key={`${name}-${shot}`} data-tone={s ? undefined : name}>
      {s ? (
        <>
          <img src={`/photos/${name}.webp`} alt={alt} loading={eager ? 'eager' : 'lazy'} style={{ objectPosition: s.at, transformOrigin: s.on, '--from': s.from, '--to': s.to }} />
          <span className="rl-line">{s.line.split(' ').map((w, i) => <span key={i} style={{ '--i': i }}>{w} </span>)}</span>
        </>
      ) : (
        <span className="rl-end"><strong>{ad.offer}</strong><span>{ad.where}</span><img src={`/photos/${name}.webp`} alt="" style={{ objectPosition: ad.shots[0].at }} /></span>
      )}
    </span>
  );
}

/** A sample ad that plays by itself, with a pause button. */
export default function Reel({ ad, alt, eager }) {
  const ref = useRef(null);
  const [playing, setPlaying] = useState(true);
  const shot = useTicker(ref, SHOT_MS, playing) % SHOTS_IN_AD;
  return (
    <figure className={`rl${playing ? '' : ' rl--paused'}`} ref={ref}>
      <div className="rl-screen"><AdShot key={shot} ad={ad} shot={shot} alt={shot ? '' : alt} eager={eager} /></div>
      <ReelFoot shot={shot} playing={playing} onToggle={() => setPlaying(!playing)} />
    </figure>
  );
}

export function ReelFoot({ shot, playing, onToggle }) {
  return (
    <figcaption className="rl-foot">
      <span>Sample ad</span>
      <span className="rl-bars" aria-hidden="true">{Array.from({ length: SHOTS_IN_AD }, (_, i) => <i key={i} className={i < shot ? 'done' : i === shot ? 'now' : ''} />)}</span>
      <button type="button" onClick={onToggle} aria-label={playing ? 'Pause the sample ad' : 'Play the sample ad'}>{playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}</button>
    </figcaption>
  );
}
