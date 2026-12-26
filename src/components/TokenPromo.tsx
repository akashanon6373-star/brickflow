import { TOKEN_URL, X_URL } from "@/lib/token";

export function TokenPromo() {
  return (
    <div className="card w-full max-w-2xl p-3 text-left sm:p-5">
      <p className="eyebrow">BrickFlow token · Elysium</p>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm font-bold sm:mt-4 sm:gap-y-2">
        <a href={TOKEN_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
          View on Montra ↗
        </a>
        <a href={X_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center hover:underline">
          Follow on X ↗
        </a>
      </div>
    </div>
  );
}
