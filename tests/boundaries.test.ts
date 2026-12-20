import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const FORBIDDEN_PACKAGES = [
  '@rpg-sim/app',
  'react',
  'react-dom',
  'electron',
  'openai',
  'axios',
  'node-fetch',
  'undici',
  '@rpg-sim/llm-adapters',
  '@rpg-sim/persistence'
];

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results;
}

describe('Architecture dependency boundaries', () => {
  it('sim-core package.json does not depend on UI, desktop, persistence, or LLM packages', () => {
    const pkgPath = resolve(import.meta.dirname, '../packages/sim-core/package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    const allDeps = new Set([
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
      ...Object.keys(pkg.peerDependencies ?? {})
    ]);
    for (const forbidden of FORBIDDEN_PACKAGES) {
      expect(allDeps.has(forbidden), `sim-core must not depend on ${forbidden}`).toBe(false);
    }
  });

  it('sim-core source files contain no forbidden imports', () => {
    const srcDir = resolve(import.meta.dirname, '../packages/sim-core/src');
    const files = collectTsFiles(srcDir);
    const importRegex = /(?:from|import\()\s*['"]([^'"]+)['"]/g;
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      for (const match of content.matchAll(importRegex)) {
        const spec = match[1] ?? '';
        for (const forbidden of FORBIDDEN_PACKAGES) {
          expect(
            spec === forbidden || spec.startsWith(`${forbidden}/`),
            `${file} must not import ${spec}`
          ).toBe(false);
        }
      }
    }
  });
});
