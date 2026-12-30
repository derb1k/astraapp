// Original line icons on a 24-unit grid.
const paths = {
  home: 'M3 10 12 2.8 21 10v9q0 2-2 2h-4.5v-6a2.5 2.5 0 0 0-5 0v6H5q-2 0-2-2Z',
  book: 'M5 18V5q0-2 2-2h12v18H7a2 2 0 1 1 0-4h12M9 8h6M9 11h4M3 7h3m-3 6h3',
  stats: 'M4 20v-8h3v8zM10.5 20V4h3v16zM17 20V9h3v11Z',
  moon: 'M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z',
  profile: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21q0-6 8-6t8 6Z',
  calendar:
    'M4 10h16M8 3v4m8-4v4M6 5h12q2 0 2 2v12q0 2-2 2H6q-2 0-2-2V7q0-2 2-2ZM8 14h.3m3.7 0h.3m3.7 0h.3M8 17h.3m3.7 0h.3',
  heart: 'M12 21C9 19 2 14 2 8.5a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3C22 14 15 19 12 21Z',
  star: 'm12 2 3.2 6.4 7 1-5.1 5 1.2 7-6.3-3.3-6.3 3.3 1.2-7-5.1-5 7-1Z',
  right: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  close: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
  check: 'm4 12 5 5L20 6',
  search: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM16 16l5 5',
  arrow: 'M3 12h17m-6-6 6 6-6 6',
  fire: 'M12 22c-7 0-10-6-6-13q0 3 2 3c3-2-1-6 5-11-1 6 8 8 7 15q-1 6-8 6Z',
  cloud: 'M7 18H6a4 4 0 0 1 0-8 6 6 0 0 1 12-1q6 2 3 7M10 19l2 2 6-6',
  edit: 'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1ZM14 6l4 4',
};

export type IconName = keyof typeof paths | 'paw';
export function Icon({ name, size = 21 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={'i-' + name}
    >
      {name === 'paw' ? (
        <g fill="currentColor" stroke="none">
          <ellipse cx="3.3" cy="10" rx="2.55" ry="3.5" transform="rotate(-24 3 10)" />
          <ellipse cx="8.6" cy="5.6" rx="2.65" ry="3.7" transform="rotate(-12 9 6)" />
          <ellipse cx="15.4" cy="5.6" rx="2.65" ry="3.7" transform="rotate(12 15 6)" />
          <ellipse cx="20.7" cy="10" rx="2.55" ry="3.5" transform="rotate(24 21 10)" />
          <path d="M5 16Q12 5 19 16C23 22 17 23 14 21.5Q12 21 10 21.5C7 23 1 22 5 16" />
        </g>
      ) : (
        <path d={paths[name]} />
      )}
    </svg>
  );
}
