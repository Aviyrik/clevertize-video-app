import React, { useEffect } from 'react';
import { LOGIN_PICTURES } from '../../data/loginPictures.js';

/**
 * AuthClipWall - full-screen login background: a tilted wall of tall pictures, one per kind of business,
 * that drifts slowly behind the auth panel. The pictures are the website's own (see src/data/loginPictures.js).
 *
 * - On phones and with prefers-reduced-motion nothing drifts.
 * - If the pictures can't be loaded, onUnavailable() lets the screen fall back to the bundled video.
 */

const COLUMNS = 7;
const ROWS = 5;

// Spread the pictures so neighbours (across and down) are never the same.
const pictureFor = (col, row) => LOGIN_PICTURES[(col * 5 + row * 3) % LOGIN_PICTURES.length];

const Card = ({ picture: p }) => (
  <figure className="clip-card">
    <figcaption className="clip-card__label">{p.label}</figcaption>
    <div className="clip-card__frame"><img className="clip-card__media" src={p.src} alt="" decoding="async" draggable={false} style={{ objectPosition: p.focus }} /></div>
  </figure>
);

export default function AuthClipWall({ onUnavailable }) {
  // One cheap probe: if the first picture can't be loaded, hand back to the fallback video.
  useEffect(() => {
    if (!onUnavailable) return undefined;
    let cancelled = false;
    const probe = new Image();
    probe.onerror = () => { if (!cancelled) onUnavailable(); };
    probe.src = LOGIN_PICTURES[0].src;
    return () => { cancelled = true; };
  }, [onUnavailable]);

  const columns = Array.from({ length: COLUMNS }, (_, col) =>
    Array.from({ length: ROWS }, (_, row) => pictureFor(col, row)),
  );

  return (
    <>
      <style>{`
        .clip-wall {
          position: fixed;
          inset: 0;
          z-index: 0;
          overflow: hidden;
          background-color: var(--cc-bg);
          pointer-events: none;
          user-select: none;
        }
        .clip-wall__grid {
          position: absolute;
          top: 50%;
          left: 50%;
          display: grid;
          grid-template-columns: repeat(${COLUMNS}, var(--clip-w));
          gap: 0 var(--clip-gap);
          --clip-w: clamp(150px, 13.5vw, 210px);
          --clip-gap: clamp(20px, 2.2vw, 36px);
          transform: translate(-50%, -50%) rotate(-8deg);
        }
        .clip-wall__col {
          display: flex;
          flex-direction: column;
          gap: var(--clip-gap);
          animation: clip-drift 70s var(--cc-ease) infinite alternate;
        }
        .clip-wall__col:nth-child(even) {
          margin-top: calc(var(--clip-w) * 0.75);
          animation-direction: alternate-reverse;
        }
        @keyframes clip-drift {
          from { transform: translateY(-4%); }
          to { transform: translateY(4%); }
        }
        .clip-card {
          margin: 0;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .clip-card__label {
          font-family: var(--cc-font-text);
          padding-left: 2px;
          font-size: 13px;
          font-weight: 500;
          color: var(--cc-text-2);
        }
        .clip-card__frame {
          position: relative;
          aspect-ratio: 2 / 3;
          border-radius: var(--cc-radius-md);
          overflow: hidden;
          background-color: var(--cc-raised);
          box-shadow: inset 0 0 0 1px var(--cc-line-1);
        }
        .clip-card__media {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
                  }

        /* Shading: the pictures stay visible on the left and centre, while a dark pool around the form
           (right) keeps it the focal point. Bottom-left copy and top-left logo get local shading. */
        .clip-wall__shade {
          position: absolute;
          inset: 0;
          background:
            radial-gradient(ellipse 34% 75% at 81% 50%, color-mix(in srgb, var(--cc-bg) 60%, transparent) 0%, transparent 100%),
            linear-gradient(0deg,
              color-mix(in srgb, var(--cc-bg) 92%, transparent) 0%,
              color-mix(in srgb, var(--cc-bg) 78%, transparent) 30%,
              transparent 62%),
            linear-gradient(180deg, color-mix(in srgb, var(--cc-bg) 65%, transparent) 0%, transparent 18%),
            linear-gradient(90deg,
              color-mix(in srgb, var(--cc-bg) 20%, transparent) 0%,
              transparent 40%,
              color-mix(in srgb, var(--cc-bg) 72%, transparent) 74%,
              color-mix(in srgb, var(--cc-bg) 82%, transparent) 100%);
        }
        /* Narrow screens: the form sits centred over the wall, so dim evenly behind it */
        @media (max-width: 900px) {
          .clip-wall__shade {
            background:
              linear-gradient(0deg, color-mix(in srgb, var(--cc-bg) 80%, transparent) 0%, transparent 40%),
              color-mix(in srgb, var(--cc-bg) 55%, transparent);
          }
        }

        @media (prefers-reduced-motion: reduce), (max-width: 640px) {
          .clip-wall__col { animation: none; }
        }
      `}</style>

      <div className="clip-wall" aria-hidden="true">
        <div className="clip-wall__grid">
          {columns.map((pictures, col) => (
            <div className="clip-wall__col" key={col}>
              {pictures.map((p, row) => <Card key={`${col}-${row}`} picture={p} />)}
            </div>
          ))}
        </div>
        <div className="clip-wall__shade" />
      </div>
    </>
  );
}
