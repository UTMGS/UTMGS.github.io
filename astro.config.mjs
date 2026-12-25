import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://utmgs.com',
  integrations: [sitemap()],
});
