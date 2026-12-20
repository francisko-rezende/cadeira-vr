import { defineConfig } from 'vite';

// Served from https://francisko-rezende.github.io/cadeira-vr/
export default defineConfig({
  base: '/cadeira-vr/',
  build: { target: 'es2022' }, // top-level await in main.js
});
