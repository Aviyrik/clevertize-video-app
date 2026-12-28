import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pause, Play } from 'lucide-react';

/** Everything that moves by itself on the website asks here first: one switch stops it all, and so does "reduce motion". */
let paused = false;
const listeners = new Set();
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const setPaused = (v) => { paused = v; listeners.forEach((fn) => fn()); };
const lessMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
export const useStill = () => useSyncExternalStore(subscribe, () => paused || lessMotion(), () => false);

export function MotionButton({ className = '' }) {
  const still = useSyncExternalStore(subscribe, () => paused, () => false);
  return (
    <button type="button" className={`mo-switch ${className}`} onClick={() => setPaused(!paused)}>
      {still ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}<span>{still ? 'Play motion' : 'Pause motion'}</span>
    </button>
  );
}

export function useInView(ref, threshold = 0.35) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [ref, threshold]);
  return seen;
}

/** Goes 0, 1, 2 … up to `count` while `on`. When motion is off it is finished from the start, so nothing is missing. */
export function useSteps(on, count, ms) {
  const still = useStill();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!on || still || step >= count) return undefined;
    const t = setTimeout(() => setStep(step + 1), ms);
    return () => clearTimeout(t);
  }, [on, still, step, count, ms]);
  return still ? count : step;
}

/** A silent looping clip. Loads when it is near, plays only on screen, and is a still picture when motion is off. */
export function Film({ name, className = '', style, eager = false }) {
  const ref = useRef(null);
  const still = useStill();
  const seen = useInView(ref, 0.05);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = true;
    if (seen && !still) v.play?.().catch(() => {});
    else v.pause?.();
  }, [seen, still]);
  return (
    <video ref={ref} className={className} style={style} poster={`/videos/${name}.webp`} preload={eager ? 'auto' : 'none'} muted loop playsInline disablePictureInPicture aria-hidden="true" tabIndex={-1}>
      <source src={`/videos/${name}.mp4`} type="video/mp4" />
    </video>
  );
}

/** Full-width pictures that push in slowly and change by themselves. Decoration only. `names` are files in public/photos, `at` is where to look on narrow screens. */
export function Slides({ slides, className = '' }) {
  const { ref, at } = useRotation(slides.length, 8000);
  return (
    <div className={`sl ${className}`} ref={ref} aria-hidden="true">
      {slides.map(([name, focus], i) => <img key={name} src={`/photos/${name}.webp`} srcSet={`/photos/${name}-800.webp 800w, /photos/${name}.webp 1900w`} sizes="100vw" alt="" loading={i ? 'lazy' : 'eager'} fetchPriority={i ? 'low' : 'high'} style={{ objectPosition: focus }} className={i === at ? 'on' : ''} />)}
    </div>
  );
}

/** Moves through a list by itself while on screen; stops for good once someone picks. */
export function useRotation(count, ms) {
  const ref = useRef(null);
  const seen = useInView(ref, 0.3);
  const still = useStill();
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState(false);
  const moving = seen && !still && !picked;
  useEffect(() => {
    if (!moving) return undefined;
    const t = setTimeout(() => setAt((at + 1) % count), ms);
    return () => clearTimeout(t);
  }, [moving, at, count, ms]);
  return { ref, at, moving, pick: (i) => { setAt(i); setPicked(true); } };
}
