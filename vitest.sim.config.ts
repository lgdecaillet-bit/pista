// The live simulation of the brain: it calls the real AI with the saved keys, so it is not part of "npm test".
// Run it with: scripts\con-claves.ps1 npx vitest run --config vitest.sim.config.ts
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['test/sim/**/*.sim.ts'], testTimeout: 900_000, hookTimeout: 900_000 } });
