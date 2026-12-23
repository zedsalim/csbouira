import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import tailwindcss from '@tailwindcss/vite';
import { createHtmlPlugin } from 'vite-plugin-html';

// The host opens admin.html at /admin; `npm run dev` would show the home page there.
const adminAddress = {
  name: 'admin-address',
  enforce: 'pre',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      req.url = req.url.replace(/^\/admin\/?(?=\?|$)/, '/admin.html');
      next();
    });
  },
};

export default defineConfig({
  resolve: {
    // daisyui's package "exports" map doesn't expose its CSS entry in a way
    // Vite 8 can resolve, so point the bare specifier at its JS index.
    alias: {
      daisyui: 'daisyui/index.js',
    },
  },
  build: {
    // The site, and the team's dashboard at /admin.
    rollupOptions: { input: { index: 'index.html', admin: 'admin.html' } },
  },
  plugins: [
    adminAddress,
    preact(),
    tailwindcss(),
    createHtmlPlugin({
      minify: {
        collapseWhitespace: true,
        removeComments: true,
        removeRedundantAttributes: true,
        removeEmptyAttributes: true,
        minifyCSS: true,
        minifyJS: true,
      },
    }),
  ],
});
