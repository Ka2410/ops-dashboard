import type { MetadataRoute } from 'next'
export default function manifest(): MetadataRoute.Manifest {
  return { name: 'OpsBoard Logistics', short_name: 'OpsBoard', start_url: '/', display: 'standalone',
    background_color: '#f7f2e9', theme_color: '#2f6bff',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }] }
}
