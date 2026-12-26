/** The BrickFlow brick pfp, served from /public/logo.png so it can be swapped without a code change. */
export function Mascot({ size = 96, className }: { size?: number; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo.png" width={size} height={size} className={className} alt="BrickFlow brick" />;
}
