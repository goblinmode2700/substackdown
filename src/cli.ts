#!/usr/bin/env node

/**
 * substackdown CLI
 *
 * Local workflow:
 *   substackdown compile <file.sub>        — .sub -> ProseMirror JSON
 *   substackdown decompile <file.json>     — PM JSON -> .sub
 *   substackdown roundtrip <file.sub>      — verify round-trip fidelity
 *   substackdown preview <file.sub>        — render HTML preview
 *
 * Cloud sync:
 *   substackdown auth <publication-url>    — configure Substack auth
 *   substackdown pull <post-id> [-o file]  — pull draft from Substack -> .sub
 *   substackdown push <file.sub>           — push .sub -> Substack draft
 *   substackdown list                      — list your drafts
 */

import { readFileSync, writeFileSync } from 'fs';
import { parse } from './parser.js';
import { emit } from './emitter.js';
import { decompile, render } from './decompiler.js';
import { renderDocumentToHtml } from './html-emitter.js';
import { pull, push, listDrafts, saveAuth, loadAuth } from './sync.js';
import type { AuthConfig } from './sync.js';

const args = process.argv.slice(2);
const command = args[0];
const file = args[1];

function usage(): never {
  console.error(`substackdown — Substack <-> markdown round-tripper

Local:
  compile <file.sub>       Convert .sub to ProseMirror JSON
  decompile <file.json>    Convert ProseMirror JSON to .sub
  roundtrip <file.sub>     Compile then decompile (test fidelity)
  preview <file.sub>       Render HTML preview to stdout

Cloud sync:
  auth <publication-url>   Configure Substack auth (interactive)
  pull <post-id>           Pull draft from Substack -> .sub
  push <file.sub>          Push .sub -> Substack draft
  list                     List your recent drafts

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

async function main() {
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

      let original = input;
      if (original.startsWith('---\n')) {
        const fmEnd = original.indexOf('\n---\n', 4);
        if (fmEnd !== -1) {
          original = original.slice(fmEnd + 5);
        }
      }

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

    case 'preview': {
      if (!file) { console.error('Error: no input file'); usage(); }
      const input = readFileSync(file, 'utf-8');
      const doc = parse(input);
      const html = renderDocumentToHtml(doc.body, doc.frontmatter);
      output(html);
      break;
    }

    // --- Cloud Sync ---

    case 'auth': {
      if (!file) {
        console.error('Usage: substackdown auth <publication-url>');
        console.error('Example: substackdown auth https://transpacific.substack.com');
        console.error('\nTo get your SID cookie:');
        console.error('  1. Open Substack in Chrome');
        console.error('  2. DevTools -> Application -> Cookies -> substack.com');
        console.error('  3. Copy the value of "substack.sid"');
        process.exit(1);
      }

      const baseUrl = file.replace(/\/$/, '');

      // Read SID from stdin or env
      const sid = process.env.SUBSTACK_SID || args[2];
      if (!sid) {
        console.error('Pass your substack.sid cookie as the third argument or set SUBSTACK_SID env var:');
        console.error(`  substackdown auth ${baseUrl} <your-sid-cookie>`);
        console.error(`  SUBSTACK_SID=xxx substackdown auth ${baseUrl}`);
        process.exit(1);
      }

      const config: AuthConfig = { sid, baseUrl };
      saveAuth(config);
      console.error(`Auth saved to ~/.substackdown/auth.json`);
      console.error(`Publication: ${baseUrl}`);

      // Test the connection
      try {
        const drafts = await listDrafts(config);
        console.error(`Connected! Found ${drafts.length} drafts.`);
      } catch (err) {
        console.error(`Warning: could not verify connection: ${err}`);
      }
      break;
    }

    case 'pull': {
      if (!file) {
        console.error('Usage: substackdown pull <post-id> [-o output.sub]');
        console.error('\nFind your post ID in the Substack URL:');
        console.error('  https://yourpub.substack.com/publish/post/189339371');
        console.error('                                           ^^^^^^^^^');
        process.exit(1);
      }

      console.error(`Pulling draft ${file}...`);
      const result = await pull(file);
      output(result.sub);
      console.error(`Pulled: ${(result.meta.draft_title || result.meta.title || '(untitled)')}`);
      break;
    }

    case 'push': {
      if (!file) { console.error('Error: no input file'); usage(); }
      const input = readFileSync(file, 'utf-8');

      console.error(`Pushing ${file} to Substack...`);
      const result = await push(input);
      console.error(`Pushed! Post ID: ${result.postId}`);
      console.error(`Editor: ${result.url}`);

      // Update the .sub file with the post_id if it wasn't there
      const doc = parse(input);
      if (!doc.frontmatter?.post_id) {
        console.error(`\nTip: Add "post_id: ${result.postId}" to your frontmatter for future pushes.`);
      }
      break;
    }

    case 'list': {
      const drafts = await listDrafts();
      if (drafts.length === 0) {
        console.error('No drafts found.');
        break;
      }
      console.error('Recent drafts:\n');
      for (const d of drafts) {
        const date = d.updated ? new Date(d.updated).toLocaleDateString() : '';
        console.log(`  ${d.id}  ${d.title}  ${date}`);
      }
      break;
    }

    default:
      console.error(`Unknown command: ${command}`);
      usage();
  }
}

main().catch(err => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
