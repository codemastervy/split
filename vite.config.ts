/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { configDefaults } from 'vitest/config';
import { defineConfig, type Plugin } from 'vite';

/**
 * Content-Security-Policy for the built page (GitHub Pages can't send headers). Only the app's own files
 * run, and it can only talk to its own address, plus the sync server if one was set at build time.
 */
function csp(): Plugin {
  let cloud = '';
  const policy = () =>
    ["default-src 'self'", "img-src 'self' data: blob:", "style-src 'self' 'unsafe-inline'", `connect-src 'self'${cloud}`, "object-src 'none'", "base-uri 'none'", "form-action 'none'"].join('; ');
  return {
    name: 'csp',
    apply: 'build',
    configResolved: (c) => {
      if (c.env.VITE_CLOUD_URL) cloud = ` ${new URL(c.env.VITE_CLOUD_URL).origin}`;
    },
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy() }, injectTo: 'head-prepend' }],
  };
}

export default defineConfig({ base: './', plugins: [react(), tailwindcss(), csp()], test: { exclude: [...configDefaults.exclude, 'worker/**'] } });
