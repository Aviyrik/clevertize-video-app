// Builds the script that writes the public pages (prerender.jsx). The website itself is built with vite.config.mjs.
export default { build: { ssr: 'src/site/prerender.jsx', outDir: 'dist-pages', emptyOutDir: true, copyPublicDir: false } };
