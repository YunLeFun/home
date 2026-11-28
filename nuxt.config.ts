import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { pwa } from './config/pwa'
import { appDescription, appName, appTagline } from './constants/index'

// The CDN and the local SDK follow the exact same installed (lockfile) version.
const cloudbasePackage = new URL('../package.json', import.meta.resolve('@cloudbase/js-sdk'))
const cloudbaseVersion: string = JSON.parse(readFileSync(cloudbasePackage, 'utf8')).version

const siteOrigin = (process.env.NUXT_PUBLIC_SITE_ORIGIN || 'https://home.yunle.fun').replace(/\/+$/, '')
const ssoOrigin = (process.env.NUXT_PUBLIC_SSO_ORIGIN || 'https://www.yunle.fun').replace(/\/+$/, '')
// Pages override the title and description with useShareMeta; the card is shared.
const shareDescription = `${appTagline}。${appDescription}，空调、风扇、电视、扫地机器人、暖手宝与床头小夜灯都在云上。`

export default defineNuxtConfig({
  compatibilityDate: '2026-07-16',
  srcDir: '.',
  // srcDir is the repository root, so keep the watcher out of non-web trees:
  // session worktrees and Swift build output hold tens of thousands of files,
  // and past macOS's 10240-descriptor limit every child spawn fails with EBADF.
  ignore: ['.claude/**', '.build/**', '.edgeone/**', 'apps/**', 'packages/**', 'infra/**', 'docs/**', 'dist/**'],

  modules: [
    '@vueuse/nuxt',
    '@unocss/nuxt',
    '@pinia/nuxt',
    '@nuxtjs/color-mode',
    '@vite-pwa/nuxt',
    '@nuxt/eslint',
  ],

  css: [
    '@unocss/reset/tailwind.css',
    // YunLeFun Design tokens; Home's palette in css-vars.css builds on them.
    '@yunlefun/ui/css',
    '~/styles/css-vars.css',
    '~/styles/index.scss',
    '~/styles/controls.scss',
    '@yunlefun-home/air-conditioner/controls.css',
  ],

  vite: {
    define: { 'import.meta.env.CLOUDBASE_SDK_VERSION': JSON.stringify(cloudbaseVersion) },
    server: {
      watch: {
        ignored: ['**/.claude/**', '**/.build/**', '**/apps/**', '**/packages/**'],
      },
    },
    resolve: {
      alias: [{
        // Keep the renderer's relative font URL out of Nuxt's root assets alias.
        find: /^\.?\/?assets\/fonts\/digital-7-mono\.ttf$/,
        replacement: fileURLToPath(new URL('./assets/fonts/digital-7-mono.ttf', import.meta.resolve('@yunlefun-home/air-conditioner/style.css'))),
      }],
    },
  },

  runtimeConfig: {
    public: {
      siteOrigin,
      deviceSyncEnabled: process.env.NUXT_PUBLIC_DEVICE_SYNC_ENABLED !== 'false',
      homeSyncEnabled: process.env.NUXT_PUBLIC_HOME_SYNC_ENABLED !== 'false',
      ssoClientId: process.env.NUXT_PUBLIC_SSO_CLIENT_ID || 'home-web',
      ssoOrigin,
      ssoExchangeUrl: process.env.NUXT_PUBLIC_SSO_EXCHANGE_URL || 'https://api.yunle.fun/sso-ticket',
      ssoRedirectUri: process.env.NUXT_PUBLIC_SSO_REDIRECT_URI || `${siteOrigin}/`,
      cloudbaseEnvId: process.env.NUXT_PUBLIC_CLOUDBASE_ENV_ID || '',
      cloudbaseRegion: process.env.NUXT_PUBLIC_CLOUDBASE_REGION || 'ap-shanghai',
      cloudbaseAccessKey: process.env.NUXT_PUBLIC_CLOUDBASE_ACCESS_KEY || '',
      cloudbaseDeviceStatesCollection: process.env.NUXT_PUBLIC_CLOUDBASE_DEVICE_STATES_COLLECTION || 'home_device_states',
      cloudbaseDeviceBindingsCollection: process.env.NUXT_PUBLIC_CLOUDBASE_DEVICE_BINDINGS_COLLECTION || 'home_device_bindings',
      cloudbaseHomeLayoutsCollection: process.env.NUXT_PUBLIC_CLOUDBASE_HOME_LAYOUTS_COLLECTION || 'home_layouts',
    },
  },

  colorMode: {
    classSuffix: '',
  },

  nitro: {
    preset: process.env.NITRO_PRESET || 'static',
    esbuild: {
      options: {
        target: 'esnext',
      },
    },
    prerender: {
      failOnError: true,
      crawlLinks: false,
      routes: [
        '/',
        '/market',
        '/items/air-conditioner',
        '/items/fan',
        '/items/robot-vacuum',
        '/items/hand-warmer',
        '/items/television',
        '/items/night-light',
      ],
      ignore: ['/hi'],
    },
  },

  app: {
    head: {
      htmlAttrs: {
        lang: 'zh-CN',
      },
      viewport: 'width=device-width,initial-scale=1',
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/brand-mark.svg' },
        { rel: 'icon', type: 'image/png', href: '/favicon-32x32.png', sizes: '32x32' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'description', content: appDescription },
        { name: 'theme-color', content: '#eef5ff' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        // Link previews; crawlers need absolute image URLs.
        { property: 'og:type', content: 'website' },
        { property: 'og:site_name', content: appName },
        { property: 'og:locale', content: 'zh_CN' },
        { property: 'og:title', content: appName },
        { property: 'og:description', content: shareDescription },
        { property: 'og:image', content: `${siteOrigin}/og-image.jpg` },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        { property: 'og:image:alt', content: `${appName}：${appTagline}` },
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:title', content: appName },
        { name: 'twitter:description', content: shareDescription },
        { name: 'twitter:image', content: `${siteOrigin}/og-image.jpg` },
      ],
    },
  },

  experimental: {
    // Morph the device glyph between the quick control and the detail page.
    viewTransition: true,
  },

  pwa,

  devtools: {
    enabled: process.env.NODE_ENV !== 'production',
  },
})
