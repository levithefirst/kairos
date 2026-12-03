import { defineConfig } from 'vitepress'

const REPO = 'https://github.com/levithefirst/kairos'

export default defineConfig({
  title: 'Kairos docs',
  titleTemplate: ':title · Kairos docs',
  description: 'How Kairos keeps a vault on target with no keeper: the reactive loop, real-money mainnet vaults, the Chainlink-priced v3, the AI Pilot, every address and every receipt.',
  lang: 'en',
  cleanUrls: true,
  appearance: 'force-dark',
  lastUpdated: false,
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    ['link', { rel: 'preload', href: '/fonts/switzer-400.woff2', as: 'font', type: 'font/woff2', crossorigin: '' }],
    ['link', { rel: 'preload', href: '/fonts/gambarino-400.woff2', as: 'font', type: 'font/woff2', crossorigin: '' }],
    ['meta', { name: 'robots', content: 'noindex' }],
    ['meta', { name: 'theme-color', content: '#0c0d0b' }],
  ],
  themeConfig: {
    logo: { src: '/brand/kairos-mark.svg', alt: 'Kairos' },
    siteTitle: 'kairos docs',
    nav: [
      { text: 'Overview', link: '/' },
      { text: 'Addresses', link: '/reference/addresses' },
      { text: 'Live site', link: 'https://kairosvault.vercel.app' },
    ],
    sidebar: [
      { text: 'Start here', items: [
        { text: 'What Kairos does for you', link: '/' },
        { text: 'How the loop works', link: '/concepts/how-it-works' },
      ]},
      { text: 'Proof', items: [
        { text: 'Tests', link: '/proof/tests' },
      ]},
      { text: 'Safety', items: [
        { text: 'Security and guardrails', link: '/security/guardrails' },
      ]},
      { text: 'Reference', items: [
        { text: 'Contract addresses', link: '/reference/addresses' },
      ]},
    ],
    outline: { level: [2, 3], label: 'On this page' },
    search: { provider: 'local', options: { detailedView: true } },
    socialLinks: [{ icon: 'github', link: REPO }],
    docFooter: { prev: 'Previous', next: 'Next' },
    footer: { message: 'Every number on these pages comes from the kairos repo and links to its receipt.', copyright: 'kairos by levithefirst' },
  },
})
