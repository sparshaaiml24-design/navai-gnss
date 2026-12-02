import { useId } from "react";

export function NavAILogo({ size = 36, className }: { size?: number; className?: string }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-label="NavAI logo" role="img">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--primary)" />
          <stop offset=".6" stopColor="var(--electric)" />
          <stop offset="1" stopColor="var(--accent)" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="var(--logo-bg)" />
      <ellipse cx="32" cy="32" rx="25" ry="10" fill="none" stroke={`url(#${id})`} strokeWidth="2.5" opacity=".8" transform="rotate(-30 32 32)" />
      <path d="M20 46V18l24 28V18" fill="none" stroke={`url(#${id})`} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="52" cy="19" r="4.5" fill="var(--primary)" />
    </svg>
  );
}
