#!/usr/bin/env node

/**
 * substackdown CLI
 *
 * Usage:
 *   substackdown compile <file.sub>        — .sub -> ProseMirror JSON (stdout)
 *   substackdown decompile <file.json>     — PM JSON -> .sub (stdout)
 *   substackdown roundtrip <file.sub>      — .sub -> PM JSON -> .sub (verify fidelity)
 */

import { readFileSync, writeFileSync } from 'fs';
import { parse } from './parser.js';
import { emit } from './emitter.js';
import { decompile, render } from './decompiler.js';

const args = process.argv.slice(2);
const command = args[0];
const file = args[1];

function usage(): never {
  console.error(`substackdown — Substack <-> markdown round-tripper

Commands:
  compile <file.sub>       Convert .sub to ProseMirror JSON
  decompile <file.json>    Convert ProseMirror JSON to .sub
  roundtrip <file.sub>     Compile then decompile (test fidelity)

Options:
  -o <file>                Write output to file instead of stdout
  --help                   Show this help`);
  process.exit(1);
}

if (!command || command === '--help') usage();

const outputIdx = args.indexOf('-o');
const outputFile = outputIdx !== -1 ? args[outputIdx + 1] : null;

function output(text: string) {
  if (outputFile) {
    writeFileSync(outputFile, text);
    console.error(`Wrote ${outputFile}`);
  } else {
    process.stdout.write(text);
  }
}

switch (command) {
  case 'compile': {
    if (!file) { console.error('Error: no input file'); usage(); }
    const input = readFileSync(file, 'utf-8');
    const doc = parse(input);
    const json = emit(doc.body);
    output(json + '\n');
    break;
  }

  case 'decompile': {
    if (!file) { console.error('Error: no input file'); usage(); }
    const input = readFileSync(file, 'utf-8');
    const json = JSON.parse(input);
    const doc = decompile(json);
    const sub = render(doc);
    output(sub);
    break;
  }

  case 'roundtrip': {
    if (!file) { console.error('Error: no input file'); usage(); }
    const input = readFileSync(file, 'utf-8');
    const doc = parse(input);
    const json = emit(doc.body);
    const doc2 = decompile(json);
    const sub2 = render(doc2);

    // Strip frontmatter from original for comparison
    let original = input;
    if (original.startsWith('---\n')) {
      const fmEnd = original.indexOf('\n---\n', 4);
      if (fmEnd !== -1) {
        original = original.slice(fmEnd + 5);
      }
    }

    // Compare
    const originalLines = original.trim().split('\n');
    const roundtripLines = sub2.trim().split('\n');

    let diffs = 0;
    const maxLen = Math.max(originalLines.length, roundtripLines.length);
    for (let i = 0; i < maxLen; i++) {
      const a = originalLines[i] || '(missing)';
      const b = roundtripLines[i] || '(missing)';
      if (a !== b) {
        diffs++;
        console.error(`Line ${i + 1}:`);
        console.error(`  - ${a}`);
        console.error(`  + ${b}`);
      }
    }

    if (diffs === 0) {
      console.error('Round-trip: PERFECT FIDELITY');
    } else {
      console.error(`\nRound-trip: ${diffs} difference(s) found`);
    }

    output(sub2);
    break;
  }

  default:
    console.error(`Unknown command: ${command}`);
    usage();
}
