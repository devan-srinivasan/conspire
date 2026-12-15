export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <path d="M6 22 14 6l8 16" fill="none" stroke="#c8312b" strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx="14" cy="6" r="3.5" fill="#c8312b" />
      <circle cx="6" cy="22" r="3" fill="#23262f" />
      <circle cx="22" cy="22" r="3" fill="#23262f" />
    </svg>
  );
}
