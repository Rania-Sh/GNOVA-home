// Small line icons. The phrase pack names a picture per answer ("check", "hand", ...); routine steps name a symbol ("bowl", ...).
const P = {
  check: 'M5 12l5 5 9-10',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18z M12 7v5l3 2',
  cross: 'M6 6l12 12M18 6L6 18',
  hand: 'M8 12V6a1.5 1.5 0 013 0v5 M11 11V4.5a1.5 1.5 0 013 0V11 M14 11V6a1.5 1.5 0 013 0v7a6 6 0 01-6 6h-1a5 5 0 01-4-2l-3-4a1.5 1.5 0 012.3-1.8L8 14',
  skip: 'M5 5l8 7-8 7z M17 5v14',
  person: 'M12 4a4 4 0 100 8 4 4 0 000-8z M4 21c0-4 4-6 8-6s8 2 8 6',
  question: 'M12 3a9 9 0 100 18 9 9 0 000-18z M9.5 9.5a2.5 2.5 0 115 0c0 2-2.5 2-2.5 4 M12 17h.01',
  pause: 'M9 5v14M15 5v14',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z',
  neutral: 'M12 3a9 9 0 100 18 9 9 0 000-18z M8 15h8 M9 10h.01 M15 10h.01',
  sad: 'M12 3a9 9 0 100 18 9 9 0 000-18z M8 16q4-3 8 0 M9 10h.01 M15 10h.01',
  good: 'M12 3a9 9 0 100 18 9 9 0 000-18z M8 14q4 4 8 0 M9 10h.01 M15 10h.01',
  tired: 'M20 14A8 8 0 1110 4a6 6 0 0010 10z',
  loud: 'M4 10v4h4l5 4V6L8 10H4z M16 9a4 4 0 010 6 M18.5 6.5a8 8 0 010 11',
  space: 'M3 9h11a3 3 0 100-3 M3 15h14a3 3 0 110 3',
  mic: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3z M6 11a6 6 0 0012 0 M12 17v4',
  speaker: 'M4 10v4h4l5 4V6L8 10H4z M16 9a4 4 0 010 6',
  help: 'M12 3a9 9 0 100 18 9 9 0 000-18z M9.5 9.5a2.5 2.5 0 115 0c0 2-2.5 2-2.5 4 M12 17h.01',
  stop: 'M6 6h12v12H6z',
  settings: 'M12 9a3 3 0 100 6 3 3 0 000-6z M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M5.6 18.4l2.1-2.1 M16.3 7.7l2.1-2.1',
  lock: 'M5 11h14v9H5z M8 11V8a4 4 0 018 0v3',
  change: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
  flower: 'M12 10a2 2 0 100 4 2 2 0 000-4z M12 3a3 3 0 010 5 M12 16a3 3 0 010 5 M3 12a3 3 0 015 0 M16 12a3 3 0 015 0',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  back: 'M15 5l-7 7 7 7',
  bowl: 'M4 11h16a8 8 0 01-16 0z M8 7c0-2 2-2 2-4 M13 7c0-2 2-2 2-4',
  shirt: 'M8 4l-5 4 3 3 2-1v10h8V10l2 1 3-3-5-4a4 4 0 01-8 0z',
  bag: 'M6 8h12l1 12H5L6 8z M9 8V6a3 3 0 016 0v2',
  shoe: 'M3 16c0-4 3-4 5-6l2 2 4-1c2 2 7 2 7 6v2H3v-3z',
  door: 'M6 21V4h12v17 M4 21h16 M15 12h.01',
};
export default function Icon({ name, size = 28, ...rest }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...rest}>
      <path d={P[name] || P.star} />
    </svg>
  );
}
