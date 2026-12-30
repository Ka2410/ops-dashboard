import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import Script from 'next/script'
import './globals.css'
import { Inter } from 'next/font/google'
import { Providers } from './providers'
const inter = Inter({ subsets: ['latin'], display: 'swap' })
export const metadata: Metadata = { title: 'OpsBoard — Service Request Operations', manifest: '/manifest.webmanifest', appleWebApp: { capable: true, title: 'OpsBoard' } }
// Legacy migration only: preferences saved before the theme cookie existed
// live in localStorage; this applies them pre-paint in production and the
// toggle then persists the cookie the server renders from.
const themeScript = `try{var t=localStorage.getItem('opsboard-theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t}catch(e){}`
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const saved = (await cookies()).get('opsboard-theme')?.value
  const theme = saved === 'dark' ? 'dark' : 'light'
  return (
    <html lang="en" data-theme={theme} suppressHydrationWarning>
      <body className={inter.className}>
        {/* beforeInteractive: the supported replacement for a raw <script>
            tag, which React 19 warns never executes on client rendering. */}
        <Script id="opsboard-theme" strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: themeScript }} />
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
