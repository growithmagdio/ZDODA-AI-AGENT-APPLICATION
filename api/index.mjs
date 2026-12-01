// Vercel Function for the Zdoda API (free setup). The bundle is built during install:
//   pnpm --filter @zdoda/functions build:vercel  →  apps/functions/dist-vercel/server.mjs
export { default } from '../apps/functions/dist-vercel/server.mjs';
