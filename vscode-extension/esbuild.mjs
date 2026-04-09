/**
 * esbuild configuration for the VS Code extension.
 *
 * Produces two bundles:
 * 1. out/extension.js — the extension host code (CommonJS, externals: vscode)
 * 2. out/webview-bundle.js — the TipTap webview code (IIFE, no externals)
 */

import * as esbuild from 'esbuild';

const isWatch = process.argv.includes('--watch');

// Extension host bundle
const extensionConfig = {
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'out/extension.js',
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  sourcemap: true,
  minify: false,
};

// Webview bundle (TipTap + custom extensions)
const webviewConfig = {
  entryPoints: ['src/webview.ts'],
  bundle: true,
  outfile: 'out/webview-bundle.js',
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  sourcemap: true,
  minify: false,
  define: {
    'process.env.NODE_ENV': '"production"',
  },
};

if (isWatch) {
  const extCtx = await esbuild.context(extensionConfig);
  const webCtx = await esbuild.context(webviewConfig);
  await Promise.all([extCtx.watch(), webCtx.watch()]);
  console.log('Watching for changes...');
} else {
  await Promise.all([
    esbuild.build(extensionConfig),
    esbuild.build(webviewConfig),
  ]);
  console.log('Build complete.');
}
