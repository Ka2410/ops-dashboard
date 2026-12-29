import type { Metadata } from 'next'
import './globals.css'
import { Inter } from 'next/font/google'
import { Providers } from './providers'
const inter = Inter({ subsets: ['latin'], display: 'swap' })
export const metadata: Metadata = { title: 'OpsBoard — Service Request Operations', manifest: '/manifest.webmanifest', appleWebApp: { capable: true, title: 'OpsBoard' } }
const themeScript = `try{var t=localStorage.getItem('opsboard-theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t}catch(e){}`
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <body className={inter.className}>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
