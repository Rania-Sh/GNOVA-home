// Nova, the bunny: an original character for G-NOVA Home (soft shape, long ears, app colours, a star clip on one ear).
// One drawing, with parts that change per mood (eyes, brows, mouth, arms, right ear) and 3 mouth shapes for talking.
//   Moods (design name -> key used by the screens):
//     happy -> 'happy' · proud -> 'excited' · listening -> 'kind' · calm -> 'calm' · curious -> 'curious'
//   Talking mouths: 'small' (closed) · 'mid' (half open) · 'wide' (open)

const C = {
  // G-NOVA colours: outline = dark brand blue, fur = brand sky blue (#84B1D9), belly = its lightest tint
  line: '#3A5A9C', fur: '#A9C8E6', belly: '#F3F7FC', earIn: '#F4C6C0', cheek: '#E8B4AC',
  ink: '#1E2A36', nose: '#F2A097', star: '#F7C948', starLine: '#B9850F',
};
const stroke = { stroke: C.line, strokeWidth: 4 };
const inkLine = { stroke: C.ink, strokeWidth: 3, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' };

function Ear({ x, tilt }) {
  return (
    <g transform={`rotate(${tilt} ${x} 84)`}>
      <ellipse cx={x} cy="46" rx="15" ry="38" fill={C.fur} {...stroke} />
      <ellipse cx={x} cy="50" rx="7" ry="27" fill={C.earIn} />
    </g>
  );
}

function Arms({ up }) {
  return up ? (
    <>
      <ellipse cx="62" cy="150" rx="10" ry="19" transform="rotate(-40 62 150)" fill={C.fur} {...stroke} />
      <ellipse cx="158" cy="150" rx="10" ry="19" transform="rotate(40 158 150)" fill={C.fur} {...stroke} />
    </>
  ) : (
    <>
      <ellipse cx="73" cy="176" rx="10" ry="19" transform="rotate(18 73 176)" fill={C.fur} {...stroke} />
      <ellipse cx="147" cy="176" rx="10" ry="19" transform="rotate(-18 147 176)" fill={C.fur} {...stroke} />
    </>
  );
}

const EYES = {
  open: (r) => (
    <>
      <circle cx="92" cy="108" r={r} fill={C.ink} /><circle cx={92 + r * 0.3} cy={108 - r * 0.35} r={r * 0.36} fill="#FFFFFF" />
      <circle cx="128" cy="108" r={r} fill={C.ink} /><circle cx={128 + r * 0.3} cy={108 - r * 0.35} r={r * 0.36} fill="#FFFFFF" />
    </>
  ),
  calm: () => <path d="M84 109q8 6 16 0 M120 109q8 6 16 0" {...inkLine} strokeWidth="3.5" />,
  proud: () => <path d="M84 111q8-8 16 0 M120 111q8-8 16 0" {...inkLine} strokeWidth="3.5" />,
};

const BROWS = {
  normal: 'M85 93q7-4 14 0 M121 93q7-4 14 0',
  soft: 'M85 95q7-3 14 0 M121 95q7-3 14 0',
  curious: 'M85 89q7-6 14 0 M121 95q7-2 14 0',
};

const NOSE_LINE = <path d="M110 122v4" {...inkLine} strokeWidth="2.5" />;
const MOUTHS = {
  small: (<>{NOSE_LINE}<path d="M103 128q3.5 4 7 0q3.5 4 7 0" {...inkLine} /></>),
  mid: (<>{NOSE_LINE}<ellipse cx="110" cy="131" rx="4.5" ry="4" fill={C.ink} /></>),
  wide: (<>{NOSE_LINE}<ellipse cx="110" cy="132" rx="6.5" ry="7" fill={C.ink} /><ellipse cx="110" cy="136.5" rx="4" ry="2.3" fill={C.nose} /></>),
  smile: (<><path d="M101 126q9 14 18 0z" fill={C.ink} stroke={C.ink} strokeWidth="2" strokeLinejoin="round" /><ellipse cx="110" cy="132.5" rx="4.2" ry="2.3" fill={C.nose} /></>),
  oh: (<>{NOSE_LINE}<ellipse cx="110" cy="132" rx="3.4" ry="4.4" fill={C.ink} /></>),
};

// What changes per mood. Screens use the keys on the left; the design names are in the comments.
const LOOK = {
  happy: { eyes: () => EYES.open(8), brows: 'normal', mouth: 'small', arms: false, ear: 8 },      // happy
  kind: { eyes: () => EYES.open(9), brows: 'normal', mouth: 'small', arms: false, ear: 38 },      // listening
  calm: { eyes: EYES.calm, brows: 'soft', mouth: 'small', arms: false, ear: 8 },                  // calm
  excited: { eyes: EYES.proud, brows: 'normal', mouth: 'smile', arms: true, ear: 8 },             // proud
  curious: { eyes: () => EYES.open(8), brows: 'curious', mouth: 'oh', arms: false, ear: 8 },      // curious
};
const ALIASES = { proud: 'excited', listening: 'kind' };

// The whole bunny for a mood. `talk` ('small' | 'mid' | 'wide') replaces the mouth while Nova speaks.
export function renderNova(mood = 'happy', talk) {
  const look = LOOK[ALIASES[mood] || mood] || LOOK.happy;
  return (
    <>
      <ellipse cx="110" cy="224" rx="56" ry="6" fill={C.line} opacity=".12" />
      <Ear x={86} tilt={-8} />
      <Ear x={134} tilt={look.ear} />
      <ellipse cx="92" cy="216" rx="18" ry="8" fill={C.fur} {...stroke} />
      <ellipse cx="128" cy="216" rx="18" ry="8" fill={C.fur} {...stroke} />
      <ellipse cx="110" cy="178" rx="38" ry="40" fill={C.fur} {...stroke} />
      <ellipse cx="110" cy="182" rx="24" ry="26" fill={C.belly} />
      <Arms up={look.arms} />
      <ellipse cx="110" cy="110" rx="54" ry="42" fill={C.fur} {...stroke} />
      <ellipse cx="110" cy="127" rx="21" ry="15" fill={C.belly} />
      <circle cx="76" cy="127" r="9" fill={C.cheek} opacity=".75" />
      <circle cx="144" cy="127" r="9" fill={C.cheek} opacity=".75" />
      <path d={BROWS[look.brows]} {...inkLine} strokeWidth="2.6" />
      {look.eyes()}
      <path d="M105 117h10l-5 5.5z" fill={C.nose} stroke={C.ink} strokeWidth="1.6" strokeLinejoin="round" />
      {MOUTHS[talk] || MOUTHS[look.mouth]}
      <path d="M110 8l7 14 15.5 2.3-11.2 10.9 2.6 15.4-13.9-7.3-13.9 7.3 2.6-15.4-11.2-10.9 15.5-2.3z"
        transform="translate(142 78) scale(.42) translate(-110 -30)" fill={C.star} stroke={C.starLine} strokeWidth="5" strokeLinejoin="round" />
    </>
  );
}

export const TALK_FRAMES = ['small', 'mid', 'wide', 'mid'];
// Kept for code that reads MOODS[mood] directly.
export const MOODS = Object.fromEntries(['happy', 'excited', 'kind', 'curious', 'calm', 'proud', 'listening'].map((m) => [m, renderNova(m)]));
