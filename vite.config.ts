import { defineConfig } from 'vitest/config';
import pyodideAssets from 'crypto-lab-hidden-bit/vite-pyodide';
import pythonKit from 'crypto-lab-hidden-bit/vite-python-kit';
export default defineConfig({
  build: { target: 'es2022' },
  worker: { format: 'es' as const },
  plugins: [
    pyodideAssets(),
    pythonKit({ directory: 'python', fileName: 'twist-trap-python-kit.zip', prefix: 'twist-trap-python-kit' }),
  ],
base: '/crypto-lab-twist-trap/', test: { include: ['src/**/*.test.ts'] } });
