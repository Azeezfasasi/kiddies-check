import { Fraunces } from 'next/font/google'

/** Warm, bookish serif for landing-page headings (exposed as --font-display / font-display). */
export const displayFont = Fraunces({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
  axes: ['SOFT', 'opsz'],
})
