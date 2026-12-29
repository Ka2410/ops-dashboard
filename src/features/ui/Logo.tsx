'use client'
import { useId } from 'react'
import type { Role } from '@/shared/types'

/**
 * OpsBoard mark: one curved route between two points inside a circle.
 * Single stroke weight, geometric, no gradient — reads at 16px and 160px,
 * in light and dark (inherits currentColor; route keeps brand blue).
 */
export function LogoMark({ size = 40, engraved = false, className = '' }: {
  size?: number; engraved?: boolean; className?: string
}) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden
      className={className}
      style={engraved ? { filter: 'drop-shadow(0 1px 0 rgba(255,255,255,.55)) drop-shadow(0 -1px 1px rgba(16,24,40,.18))' } : undefined}>
      <circle cx="24" cy="24" r="19" stroke="currentColor" strokeWidth="3" opacity=".92" />
      <path d="M15.5 31.5 C 20 24, 24 30, 27.5 21.5 C 29.5 16.8, 31 15.5, 33 14.5"
        stroke="#2f6bff" strokeWidth="3" strokeLinecap="round" />
      <circle cx="15.5" cy="31.5" r="3.4" fill="currentColor" />
      <circle cx="33" cy="14.5" r="3.4" fill="#2f6bff" />
      <circle cx="33" cy="14.5" r="1.3" fill="#fff" />
    </svg>
  )
}

export function LogoLockup({ size = 40, engraved = false }: { size?: number; engraved?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 text-(--text)">
      <LogoMark size={size} engraved={engraved} />
      <span className="text-[20px] leading-6 font-extrabold tracking-[-0.02em]">OpsBoard</span>
    </span>
  )
}

/**
 * Local portrait-style default avatars (no external photos): soft studio
 * backdrop, head + shoulders, distinct person per role.
 */
export function UserAvatar({ role, size = 44, className = '' }: {
  role: Role; size?: number; className?: string
}) {
  const id = useId().replace(/:/g, '')
  const admin = role === 'admin'
  const skin = admin ? '#c68863' : '#e8b48f'
  const hair = admin ? '#2b2118' : '#4a2f22'
  const shirt = admin ? '#2459d6' : '#0f766e'
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden
      className={`shrink-0 rounded-full ${className}`}
      style={{ boxShadow: '0 6px 16px rgba(16,24,40,.22), inset 0 0 0 2px rgba(255,255,255,.55)' }}>
      <defs>
        <linearGradient id={`bg${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={admin ? '#dbeafe' : '#ccfbf1'} />
          <stop offset="1" stopColor={admin ? '#93c5fd' : '#5eead4'} />
        </linearGradient>
        <clipPath id={`clip${id}`}><circle cx="48" cy="48" r="48" /></clipPath>
      </defs>
      <g clipPath={`url(#clip${id})`}>
        <rect width="96" height="96" fill={`url(#bg${id})`} />
        <circle cx="78" cy="20" r="26" fill="rgba(255,255,255,.35)" />
        {/* shoulders / shirt */}
        <path d="M14 96 C16 74, 30 64, 48 64 C66 64, 80 74, 82 96 Z" fill={shirt} />
        <path d="M40 66 L48 78 L56 66 L52 63 L44 63 Z" fill="rgba(255,255,255,.9)" />
        {/* neck + head */}
        <rect x="42" y="52" width="12" height="14" rx="5" fill={skin} />
        <ellipse cx="48" cy="40" rx="17" ry="19" fill={skin} />
        {/* ears */}
        <circle cx="31" cy="42" r="4" fill={skin} /><circle cx="65" cy="42" r="4" fill={skin} />
        {/* hair */}
        {admin ? (
          <path d="M31 38 C30 24, 38 18, 48 18 C58 18, 66 24, 65 38 C63 30, 57 27, 48 27 C39 27, 33 30, 31 38 Z" fill={hair} />
        ) : (
          <>
            <path d="M29 44 C26 22, 36 15, 48 15 C60 15, 70 22, 67 44 L63 58 C60 44, 62 32, 56 27 C50 23, 40 24, 35 29 C31 34, 33 46, 33 58 Z" fill={hair} />
          </>
        )}
        {/* face, kept minimal and calm */}
        <circle cx="42" cy="42" r="1.8" fill="#26221f" />
        <circle cx="54" cy="42" r="1.8" fill="#26221f" />
        <path d="M43 51 C46 53.5, 50 53.5, 53 51" stroke="#8a5a3b" strokeWidth="2" strokeLinecap="round" fill="none" />
        <ellipse cx="38" cy="48" rx="3.4" ry="2.2" fill="rgba(244,114,182,.35)" />
        <ellipse cx="58" cy="48" rx="3.4" ry="2.2" fill="rgba(244,114,182,.35)" />
        {admin && <path d="M38 36.5 C40 35.5, 43 35.5, 45 36.5 M51 36.5 C53 35.5, 56 35.5, 58 36.5" stroke={hair} strokeWidth="2" strokeLinecap="round" fill="none" />}
      </g>
    </svg>
  )
}
