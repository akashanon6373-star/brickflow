/** The BrickFlow brick: two studs, a face, and an offset shadow. */
export function Mascot({ size = 96, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" className={className} role="img" aria-label="BrickFlow brick">
      <rect x="18" y="34" width="66" height="52" rx="10" fill="#141414" />
      <rect x="24" y="14" width="18" height="16" rx="5" fill="#141414" />
      <rect x="52" y="14" width="18" height="16" rx="5" fill="#141414" />
      <rect x="20" y="10" width="18" height="18" rx="5" fill="#fdbe45" stroke="#141414" strokeWidth="4" />
      <rect x="48" y="10" width="18" height="18" rx="5" fill="#fdbe45" stroke="#141414" strokeWidth="4" />
      <rect x="12" y="26" width="66" height="54" rx="10" fill="#fff6dc" stroke="#141414" strokeWidth="4" />
      <circle cx="33" cy="50" r="4.5" fill="#141414" />
      <circle cx="57" cy="50" r="4.5" fill="#141414" />
      <ellipse cx="25" cy="59" rx="5" ry="3" fill="#ffa8cf" />
      <ellipse cx="65" cy="59" rx="5" ry="3" fill="#ffa8cf" />
      <path d="M38 60 Q45 67 52 60" fill="none" stroke="#141414" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
