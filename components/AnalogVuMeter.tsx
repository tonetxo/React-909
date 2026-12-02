import React, { useEffect, useRef } from 'react';
import type { SkinId } from '../services/skinSettings';

interface AnalogVuMeterProps {
  skin?: SkinId;
  getLevel: () => number;
}

const CX = 90;
const CY = 100;
const ARC_RADIUS = 74;
const MIN_ANGLE = -45;
const MAX_ANGLE = 45;

const dbToAngle = (db: number): number => {
  const t = Math.min(1, Math.max(0, (db + 36) / 39));
  return MIN_ANGLE + t * (MAX_ANGLE - MIN_ANGLE);
};

const polarToCartesian = (cx: number, cy: number, r: number, angleDeg: number) => {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
};

const describeArc = (cx: number, cy: number, r: number, startAngle: number, endAngle: number) => {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
};

const SCALE_MARKS: { db: number; label?: string; major: boolean }[] = [
  { db: -36, major: true },
  { db: -30, label: '-30', major: true },
  { db: -25, major: false },
  { db: -20, label: '-20', major: true },
  { db: -15, major: false },
  { db: -10, label: '-10', major: true },
  { db: -5, major: false },
  { db: -3, label: '-3', major: true },
  { db: 0, label: '0', major: true },
  { db: 3, label: '+3', major: true },
];

const ZERO_DB_ANGLE = dbToAngle(0);
const ZERO_DB_THRESHOLD = (0 + 36) / 39;

const PALETTES: Record<
  SkinId,
  {
    bezelClass: string;
    faceTop: string;
    faceBottom: string;
    glow: string;
    scale: string;
    overload: string;
    text: string;
    needle: string;
    capOuter: string;
    capInner: string;
    ledColor: string;
  }
> = {
  'carbon-bronze': {
    bezelClass: 'bg-gray-900 border-gray-600 shadow-[inset_0_2px_6px_rgba(0,0,0,0.8)]',
    faceTop: '#2a2016',
    faceBottom: '#15110c',
    glow: 'rgba(198, 159, 104, 0.22)',
    scale: '#c69f68',
    overload: '#b85044',
    text: '#d8be98',
    needle: '#e8d4b4',
    capOuter: '#454b54',
    capInner: '#a87f4b',
    ledColor: '#bd6157',
  },
  classic: {
    bezelClass: 'bg-gray-900 border-gray-600 shadow-inner',
    faceTop: '#242b38',
    faceBottom: '#111827',
    glow: 'rgba(250, 204, 21, 0.16)',
    scale: '#facc15',
    overload: '#ef4444',
    text: '#e5e7eb',
    needle: '#fef08a',
    capOuter: '#4b5563',
    capInner: '#eab308',
    ledColor: '#ef4444',
  },
};

const AnalogVuMeter: React.FC<AnalogVuMeterProps> = React.memo(({ skin = 'carbon-bronze', getLevel }) => {
  const needleRef = useRef<SVGGElement>(null);
  const peakLedRef = useRef<SVGCircleElement>(null);
  const smoothedRef = useRef(0);
  const peakHoldRef = useRef(0);

  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      const target = getLevel();
      const current = smoothedRef.current;
      const coeff = target > current ? 0.32 : 0.10;
      const next = current + (target - current) * coeff;
      smoothedRef.current = next < 0.0005 && target === 0 ? 0 : next;

      if (needleRef.current) {
        const angle = MIN_ANGLE + smoothedRef.current * (MAX_ANGLE - MIN_ANGLE);
        needleRef.current.style.transform = `rotate(${angle.toFixed(2)}deg)`;
      }

      if (target >= ZERO_DB_THRESHOLD) {
        peakHoldRef.current = 1;
      } else {
        peakHoldRef.current = Math.max(0.15, peakHoldRef.current * 0.92);
      }
      if (peakLedRef.current) {
        peakLedRef.current.style.opacity = peakHoldRef.current.toFixed(2);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [getLevel]);

  const palette = PALETTES[skin];
  const uid = `vu-${skin}`;

  return (
    <div
      className={`w-48 h-28 rounded-md border p-1.5 shrink-0 select-none ${palette.bezelClass}`}
      aria-label="Vúmetro analóxico da saída principal"
    >
      <svg viewBox="0 0 180 112" className="w-full h-full rounded-sm overflow-hidden">
        <defs>
          <linearGradient id={`${uid}-face`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={palette.faceTop} />
            <stop offset="100%" stopColor={palette.faceBottom} />
          </linearGradient>
          <radialGradient id={`${uid}-glow`} cx="50%" cy="85%" r="75%">
            <stop offset="0%" stopColor={palette.glow} />
            <stop offset="100%" stopColor="transparent" />
          </radialGradient>
        </defs>

        {/* Meter face + warm backlight */}
        <rect x="0" y="0" width="180" height="112" fill={`url(#${uid}-face)`} />
        <rect x="0" y="0" width="180" height="112" fill={`url(#${uid}-glow)`} />

        {/* Scale arcs */}
        <path
          d={describeArc(CX, CY, ARC_RADIUS, MIN_ANGLE, ZERO_DB_ANGLE)}
          fill="none"
          stroke={palette.scale}
          strokeWidth="1.4"
          strokeOpacity="0.85"
        />
        <path
          d={describeArc(CX, CY, ARC_RADIUS, ZERO_DB_ANGLE, MAX_ANGLE)}
          fill="none"
          stroke={palette.overload}
          strokeWidth="2.8"
          strokeLinecap="round"
        />

        {/* Ticks and dB labels */}
        {SCALE_MARKS.map(({ db, label, major }) => {
          const angle = dbToAngle(db);
          const isOver = db >= 0;
          const innerR = major ? ARC_RADIUS - 6 : ARC_RADIUS - 3.5;
          const p1 = polarToCartesian(CX, CY, innerR, angle);
          const p2 = polarToCartesian(CX, CY, ARC_RADIUS, angle);
          const labelPos = polarToCartesian(CX, CY, ARC_RADIUS - 14, angle);

          return (
            <g key={db}>
              <line
                x1={p1.x.toFixed(2)}
                y1={p1.y.toFixed(2)}
                x2={p2.x.toFixed(2)}
                y2={p2.y.toFixed(2)}
                stroke={isOver ? palette.overload : palette.scale}
                strokeWidth={major ? '1.3' : '0.9'}
              />
              {label && (
                <text
                  x={labelPos.x.toFixed(2)}
                  y={labelPos.y.toFixed(2)}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={isOver ? palette.overload : palette.text}
                  fontSize="7.5"
                  fontFamily="ui-monospace, monospace"
                  fontWeight="700"
                >
                  {label}
                </text>
              )}
            </g>
          );
        })}

        {/* Classic VU badge */}
        <text
          x={CX}
          y="74"
          textAnchor="middle"
          fill={palette.text}
          fillOpacity="0.82"
          fontSize="11"
          fontFamily="ui-serif, Georgia, serif"
          fontWeight="700"
          letterSpacing="2"
        >
          VU
        </text>
        <text
          x={CX}
          y="83"
          textAnchor="middle"
          fill={palette.scale}
          fillOpacity="0.55"
          fontSize="5.5"
          fontFamily="ui-monospace, monospace"
          letterSpacing="1"
        >
          MASTER dBFS
        </text>

        {/* Peak LED (> 0 dB) */}
        <circle
          ref={peakLedRef}
          cx="166"
          cy="14"
          r="3.2"
          fill={palette.ledColor}
          style={{ opacity: 0.15 }}
        />

        {/* Needle */}
        <g
          ref={needleRef}
          style={{
            transformOrigin: `${CX}px ${CY}px`,
            transform: `rotate(${MIN_ANGLE}deg)`,
          }}
        >
          <line
            x1={CX + 1}
            y1={CY}
            x2={CX + 1}
            y2="20"
            stroke="rgba(0,0,0,0.55)"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1={CX}
            y1={CY}
            x2={CX}
            y2="20"
            stroke={palette.needle}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </g>

        {/* Machined pivot cap */}
        <circle cx={CX} cy={CY} r="9" fill={palette.capOuter} stroke="rgba(0,0,0,0.65)" strokeWidth="1" />
        <circle cx={CX} cy={CY} r="4.5" fill={palette.capInner} />

        {/* Subtle glass sheen */}
        <path
          d="M 0 0 L 180 0 L 180 28 Q 90 48 0 24 Z"
          fill="rgba(255, 255, 255, 0.045)"
          pointerEvents="none"
        />
      </svg>
    </div>
  );
});

export default AnalogVuMeter;
