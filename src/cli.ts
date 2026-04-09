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
 * Auth:
 *   substackdown auth add <pub-url> <sid>  — add a publication
 *   substackdown auth list                 — list configured publications
 *   substackdown auth use <name>           — set default publication
 *
 * Cloud sync:
 *   substackdown pull <post-id> [-o file]  — pull draft from Substack -> .sub
 *   substackdown push <file.sub>           — push .sub -> Substack draft
 *   substackdown list                      — list your drafts
 *   substackdown publish <file.sub>        — publish a draft
 *   substackdown schedule <file.sub>       — schedule a draft
 *   substackdown unschedule <file.sub>     — unschedule a draft
 *
 * Project management:
 *   substackdown init                      — initialize project tracking
 *   substackdown status [file.sub]         — show article status
 *   substackdown diff <file.sub>           — diff local vs remote
 *   substackdown logs                      — show operation log
 */

import { readFileSync, writeFileSync, readdirSync } from 'fs';
import { join as pathJoin, resolve as pathResolve } from 'path';
import { parse } from './parser.js';
import { emit } from './emitter.js';
import { decompile, render } from './decompiler.js';
import { renderDocumentToHtml } from './html-emitter.js';
import {
  pull, push, listDrafts, loadAuth,
  addPublication, listPublications, setDefaultPublication,
  publish, schedule, unschedule,
} from './sync.js';
import {
  initManifest, loadManifest, getArticleStatus, getStatusTable,
  updateArticleOnPush, updateArticleOnPull, updateArticleOnPublish,
  updateArticleOnSchedule, updateArticleOnUnschedule,
  computeHash, addLogEntry, getLog,
} from './manifest.js';
import { validateFrontmatter, hasErrors, formatIssues } from './validate.js';

const args = process.argv.slice(2);
const command = args[0];
const subcommand = args[1];

function usage(): never {
  console.error(`substackdown — Substack <-> markdown round-tripper

Local:
  compile <file.sub>       Convert .sub to ProseMirror JSON
  decompile <file.json>    Convert ProseMirror JSON to .sub
  roundtrip <file.sub>     Compile then decompile (test fidelity)
  preview <file.sub>       Render HTML preview to stdout

Auth:
  auth add <url> <sid>     Add publication auth
  auth list                List configured publications
  auth use <name>          Set default publication

Cloud sync:
  pull <post-id>           Pull draft from Substack -> .sub
  push <file.sub>          Push .sub -> Substack draft
  list                     List your recent drafts
  publish <file.sub>       Publish a draft (--send/--no-send)
  schedule <file.sub>      Schedule a draft (--at <ISO-datetime>)
  unschedule <file.sub>    Unschedule a scheduled draft

Batch:
  batch push <glob>        Push multiple .sub files
  batch publish <glob>     Publish multiple drafts

Project:
  init                     Initialize .substackdown/ project tracking
  status [file.sub]        Show article status
  diff <file.sub>          Diff local vs remote content
  logs                     Show operation log

Options:
  -o <file>                Write output to file instead of stdout
  --verbose                Log HTTP request/response details to stderr
  --help                   Show this help`);
  process.exit(1);
}

if (!command || command === '--help') usage();

const outputIdx = args.indexOf('-o');
const outputFile = outputIdx !== -1 ? args[outputIdx + 1] : null;
const hasFlag = (flag: string) => args.includes(flag);
const getFlagValue = (flag: string) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : null;
};

const verbose = hasFlag('--verbose');
const fetchOpts = { verbose };

function output(text: string) {
  if (outputFile) {
    writeFileSync(outputFile, text);
    console.error(`Wrote ${outputFile}`);
  } else {
    process.stdout.write(text);
  }
}

function expandGlob(pattern: string): string[] {
  // Simple glob expansion for *.sub and dir/*.sub patterns
  // Supports: *.sub, posts/*.sub, ./posts/*.sub
  const parts = pattern.replace(/\\/g, '/').split('/');
  const filePattern = parts.pop()!;
  const dir = parts.length > 0 ? pathResolve(parts.join('/')) : process.cwd();

  if (!filePattern.includes('*')) {
    // Literal file path
    return [pattern];
  }

  // Convert glob to regex: *.sub -> ^.*\.sub$
  const regex = new RegExp('^' + filePattern.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$');

  try {
    return readdirSync(dir)
      .filter(f => regex.test(f))
      .map(f => pathJoin(dir, f))
      .sort();
  } catch {
    return [];
  }
}

async function main() {
  switch (command) {
    // ========== LOCAL COMMANDS ==========

    case 'compile': {
      if (!subcommand) { console.error('Error: no input file'); usage(); }
      const input = readFileSync(subcommand, 'utf-8');
      const doc = parse(input);
      const json = emit(doc.body);
      output(json + '\n');
      break;
    }

    case 'decompile': {
      if (!subcommand) { console.error('Error: no input file'); usage(); }
      const input = readFileSync(subcommand, 'utf-8');
      const json = JSON.parse(input);
      const doc = decompile(json);
      const sub = render(doc);
      output(sub);
      break;
    }

    case 'roundtrip': {
      if (!subcommand) { console.error('Error: no input file'); usage(); }
      const input = readFileSync(subcommand, 'utf-8');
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
      if (!subcommand) { console.error('Error: no input file'); usage(); }
      const input = readFileSync(subcommand, 'utf-8');
      const doc = parse(input);
      const html = renderDocumentToHtml(doc.body, doc.frontmatter);
      output(html);
      break;
    }

    // ========== AUTH ==========

    case 'auth': {
      switch (subcommand) {
        case 'add': {
          const pubUrl = args[2];
          const sid = args[3];
          if (!pubUrl || !sid) {
            console.error('Usage: substackdown auth add <publication-url> <sid>');
            console.error('Example: substackdown auth add https://transpacific.substack.com s%3A...');
            console.error('\nTo get your SID cookie:');
            console.error('  1. Open Substack in Chrome');
            console.error('  2. DevTools -> Application -> Cookies -> substack.com');
            console.error('  3. Copy the value of "substack.sid"');
            process.exit(1);
          }

          const name = addPublication(pubUrl, sid);
          console.error(`Added publication "${name}" (${pubUrl})`);
          console.error(`Config saved to ~/.substackdown/config.json`);

          // Test the connection
          try {
            const auth = loadAuth(name);
            const drafts = await listDrafts(auth, fetchOpts);
            console.error(`Connected! Found ${drafts.length} drafts.`);
          } catch (err) {
            console.error(`Warning: could not verify connection: ${err}`);
          }
          break;
        }

        case 'list': {
          const pubs = listPublications();
          if (pubs.length === 0) {
            console.error('No publications configured. Run: substackdown auth add <url> <sid>');
            break;
          }
          console.error('Configured publications:\n');
          for (const pub of pubs) {
            const marker = pub.isDefault ? ' (default)' : '';
            console.log(`  ${pub.name}${marker}  ${pub.url}`);
          }
          break;
        }

        case 'use': {
          const name = args[2];
          if (!name) {
            console.error('Usage: substackdown auth use <name>');
            process.exit(1);
          }
          setDefaultPublication(name);
          console.error(`Default publication set to "${name}"`);
          break;
        }

        default: {
          // Legacy compat: `substackdown auth <url> <sid>`
          if (subcommand && subcommand.startsWith('http')) {
            const sid = args[2];
            if (!sid) {
              console.error('Usage: substackdown auth add <publication-url> <sid>');
              process.exit(1);
            }
            const name = addPublication(subcommand, sid);
            console.error(`Added publication "${name}" (${subcommand})`);

            try {
              const auth = loadAuth(name);
              const drafts = await listDrafts(auth, fetchOpts);
              console.error(`Connected! Found ${drafts.length} drafts.`);
            } catch (err) {
              console.error(`Warning: could not verify connection: ${err}`);
            }
          } else {
            console.error('Usage: substackdown auth <add|list|use>');
            process.exit(1);
          }
          break;
        }
      }
      break;
    }

    // ========== CLOUD SYNC ==========

    case 'pull': {
      if (!subcommand) {
        console.error('Usage: substackdown pull <post-id> [-o output.sub]');
        console.error('\nFind your post ID in the Substack URL:');
        console.error('  https://yourpub.substack.com/publish/post/189339371');
        console.error('                                           ^^^^^^^^^');
        process.exit(1);
      }

      console.error(`Pulling draft ${subcommand}...`);
      const result = await pull(subcommand, undefined, fetchOpts);
      output(result.sub);
      const title = result.meta.draft_title || result.meta.title || '(untitled)';
      console.error(`Pulled: ${title}`);

      // Update manifest if it exists
      if (outputFile) {
        try {
          const manifest = loadManifest();
          if (manifest) {
            const doc = parse(result.sub);
            const pmJson = emit(doc.body);
            const hash = computeHash(pmJson);
            updateArticleOnPull(outputFile, subcommand, hash, result.meta);
            addLogEntry('pull', outputFile, subcommand);
          }
        } catch { /* no manifest, that's fine */ }
      }
      break;
    }

    case 'push': {
      if (!subcommand) { console.error('Error: no input file'); usage(); }
      const input = readFileSync(subcommand, 'utf-8');

      // Validate frontmatter
      const pushDoc = parse(input);
      const pushIssues = validateFrontmatter(pushDoc.frontmatter);
      if (pushIssues.length > 0) {
        console.error(formatIssues(pushIssues));
        if (hasErrors(pushIssues)) {
          console.error('Fix validation errors before pushing.');
          process.exit(1);
        }
      }

      console.error(`Pushing ${subcommand} to Substack...`);
      const result = await push(input, undefined, fetchOpts);
      console.error(`Pushed! Post ID: ${result.postId}`);
      console.error(`Editor: ${result.url}`);

      // Update manifest if it exists
      try {
        const manifest = loadManifest();
        if (manifest) {
          const doc = parse(input);
          const pmJson = emit(doc.body);
          const hash = computeHash(pmJson);
          updateArticleOnPush(subcommand, result.postId, hash, doc.frontmatter);
          addLogEntry('push', subcommand, result.postId);
        }
      } catch { /* no manifest */ }

      const doc = parse(input);
      if (!doc.frontmatter?.post_id) {
        console.error(`\nTip: Add "post_id: ${result.postId}" to your frontmatter for future pushes.`);
      }
      break;
    }

    case 'list': {
      const drafts = await listDrafts(undefined, fetchOpts);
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

    case 'publish': {
      if (!subcommand) {
        console.error('Usage: substackdown publish <file.sub> [--send|--no-send]');
        process.exit(1);
      }

      const input = readFileSync(subcommand, 'utf-8');
      const doc = parse(input);
      const postId = doc.frontmatter?.post_id;

      if (!postId) {
        console.error('Error: file must have a post_id in frontmatter. Push it first with: substackdown push');
        process.exit(1);
      }

      // Determine email send behavior
      let sendEmail = true;
      if (hasFlag('--no-send')) sendEmail = false;
      if (hasFlag('--send')) sendEmail = true;
      if (doc.frontmatter?.send_email === 'false') sendEmail = false;
      if (doc.frontmatter?.send_email === 'true') sendEmail = true;

      // Push latest content first
      console.error(`Pushing latest content...`);
      await push(input, undefined, fetchOpts);

      // Publish
      console.error(`Publishing post ${postId}${sendEmail ? ' (with email)' : ' (no email)'}...`);
      const result = await publish(postId, { send: sendEmail }, undefined, fetchOpts);
      console.error(`Published!`);

      // Update manifest
      try {
        const manifest = loadManifest();
        if (manifest) {
          updateArticleOnPublish(subcommand, postId);
          addLogEntry('publish', subcommand, postId);
        }
      } catch { /* no manifest */ }

      break;
    }

    case 'schedule': {
      if (!subcommand) {
        console.error('Usage: substackdown schedule <file.sub> --at <ISO-datetime>');
        process.exit(1);
      }

      const input = readFileSync(subcommand, 'utf-8');
      const doc = parse(input);
      const postId = doc.frontmatter?.post_id;

      if (!postId) {
        console.error('Error: file must have a post_id in frontmatter. Push it first.');
        process.exit(1);
      }

      // Validate frontmatter
      const schedIssues = validateFrontmatter(doc.frontmatter);
      if (schedIssues.length > 0) {
        console.error(formatIssues(schedIssues));
        if (hasErrors(schedIssues)) {
          console.error('Fix validation errors before scheduling.');
          process.exit(1);
        }
      }

      const dateStr = getFlagValue('--at') || doc.frontmatter?.schedule;
      if (!dateStr) {
        console.error('Error: provide a date with --at <ISO-datetime> or set "schedule:" in frontmatter');
        process.exit(1);
      }

      // Validate schedule date
      const schedDate = new Date(dateStr);
      if (isNaN(schedDate.getTime())) {
        console.error(`Error: invalid date "${dateStr}" — use ISO 8601 format`);
        process.exit(1);
      }
      if (schedDate.getTime() <= Date.now()) {
        console.error(`Warning: schedule date "${dateStr}" is in the past`);
      }

      // Push latest content first
      console.error(`Pushing latest content...`);
      await push(input, undefined, fetchOpts);

      console.error(`Scheduling post ${postId} for ${dateStr}...`);
      await schedule(postId, dateStr, undefined, fetchOpts);
      console.error(`Scheduled!`);

      // Update manifest
      try {
        const manifest = loadManifest();
        if (manifest) {
          updateArticleOnSchedule(subcommand, postId, dateStr);
          addLogEntry('schedule', subcommand, postId);
        }
      } catch { /* no manifest */ }

      break;
    }

    case 'unschedule': {
      if (!subcommand) {
        console.error('Usage: substackdown unschedule <file.sub>');
        process.exit(1);
      }

      const input = readFileSync(subcommand, 'utf-8');
      const doc = parse(input);
      const postId = doc.frontmatter?.post_id;

      if (!postId) {
        console.error('Error: file must have a post_id in frontmatter.');
        process.exit(1);
      }

      console.error(`Unscheduling post ${postId}...`);
      await unschedule(postId, undefined, fetchOpts);
      console.error(`Unscheduled.`);

      // Update manifest
      try {
        const manifest = loadManifest();
        if (manifest) {
          updateArticleOnUnschedule(subcommand, postId);
          addLogEntry('unschedule', subcommand, postId);
        }
      } catch { /* no manifest */ }

      break;
    }

    // ========== PROJECT MANAGEMENT ==========

    case 'init': {
      const pubName = subcommand || undefined;
      initManifest(pubName);
      console.error('Initialized .substackdown/ project tracking.');
      if (pubName) console.error(`Linked to publication: ${pubName}`);
      break;
    }

    case 'status': {
      const manifest = loadManifest();
      if (!manifest) {
        console.error('No manifest found. Run "substackdown init" first.');
        process.exit(1);
      }

      if (subcommand && !subcommand.startsWith('-')) {
        // Single article status
        const article = getArticleStatus(subcommand);
        if (!article) {
          console.error(`Article "${subcommand}" not tracked. Push it first.`);
          process.exit(1);
        }
        console.log(`File:        ${subcommand}`);
        console.log(`Post ID:     ${article.postId}`);
        console.log(`Status:      ${article.status}`);
        console.log(`Dirty:       ${article.dirty ? 'yes (local changes not pushed)' : 'no'}`);
        console.log(`Audience:    ${article.audience || 'everyone'}`);
        if (article.publishedAt) console.log(`Published:   ${article.publishedAt}`);
        if (article.scheduledAt) console.log(`Scheduled:   ${article.scheduledAt}`);
        if (article.lastPushed) console.log(`Last pushed: ${article.lastPushed}`);
        if (article.lastPulled) console.log(`Last pulled: ${article.lastPulled}`);
      } else {
        // Table of all articles
        const table = getStatusTable();
        if (table.length === 0) {
          console.error('No articles tracked yet. Push a .sub file to start tracking.');
          break;
        }
        console.log(`${'FILE'.padEnd(40)} ${'STATUS'.padEnd(12)} ${'DIRTY'.padEnd(6)} ${'POST ID'.padEnd(14)} AUDIENCE`);
        console.log('-'.repeat(90));
        for (const row of table) {
          console.log(
            `${row.file.padEnd(40)} ${row.status.padEnd(12)} ${(row.dirty ? 'yes' : 'no').padEnd(6)} ${row.postId.padEnd(14)} ${row.audience}`
          );
        }
      }
      break;
    }

    case 'diff': {
      if (!subcommand) {
        console.error('Usage: substackdown diff <file.sub>');
        process.exit(1);
      }

      const manifest = loadManifest();
      if (!manifest) {
        console.error('No manifest found. Run "substackdown init" first.');
        process.exit(1);
      }

      const article = getArticleStatus(subcommand);
      if (!article) {
        console.error(`Article "${subcommand}" not tracked.`);
        process.exit(1);
      }

      // Compute local hash
      const localInput = readFileSync(subcommand, 'utf-8');
      const localDoc = parse(localInput);
      const localPmJson = emit(localDoc.body);
      const localHash = computeHash(localPmJson);

      if (localHash === article.remoteHash) {
        console.error('No differences — local content matches remote.');
      } else {
        console.error('Local content differs from last pushed version.');
        console.error(`  Local hash:  ${localHash.slice(0, 16)}...`);
        console.error(`  Remote hash: ${(article.remoteHash || 'unknown').slice(0, 16)}...`);

        // Pull remote and diff
        try {
          const remote = await pull(article.postId, undefined, fetchOpts);
          const localLines = localInput.trim().split('\n');
          const remoteLines = remote.sub.trim().split('\n');
          const maxLen = Math.max(localLines.length, remoteLines.length);
          let diffs = 0;
          for (let i = 0; i < maxLen; i++) {
            const a = localLines[i];
            const b = remoteLines[i];
            if (a !== b) {
              diffs++;
              if (a !== undefined) console.log(`- L${i + 1}: ${a}`);
              if (b !== undefined) console.log(`+ L${i + 1}: ${b}`);
            }
          }
          console.error(`\n${diffs} line(s) differ.`);
        } catch (err) {
          console.error(`Could not fetch remote for diff: ${err}`);
        }
      }
      break;
    }

    case 'logs': {
      const manifest = loadManifest();
      if (!manifest) {
        console.error('No manifest found. Run "substackdown init" first.');
        process.exit(1);
      }

      const log = getLog();
      if (log.length === 0) {
        console.error('No operations logged yet.');
        break;
      }

      for (const entry of log) {
        const date = new Date(entry.timestamp).toLocaleString();
        console.log(`${date}  ${entry.operation.padEnd(12)} ${entry.file}  ${entry.postId || ''}`);
      }
      break;
    }

    // ========== BATCH COMMANDS ==========

    case 'batch': {
      if (subcommand !== 'push' && subcommand !== 'publish') {
        console.error('Usage: substackdown batch <push|publish> <glob-pattern>');
        console.error('Example: substackdown batch push "posts/*.sub"');
        process.exit(1);
      }

      const pattern = args[2];
      if (!pattern) {
        console.error(`Usage: substackdown batch ${subcommand} <glob-pattern>`);
        process.exit(1);
      }

      // Simple glob: support *.sub and dir/*.sub patterns
      const files = expandGlob(pattern);
      if (files.length === 0) {
        console.error(`No .sub files matched pattern: ${pattern}`);
        process.exit(1);
      }

      console.error(`Found ${files.length} file(s) matching "${pattern}"`);

      let succeeded = 0;
      let failed = 0;

      for (const file of files) {
        try {
          const input = readFileSync(file, 'utf-8');
          const doc = parse(input);

          if (subcommand === 'push') {
            // Validate
            const issues = validateFrontmatter(doc.frontmatter);
            if (hasErrors(issues)) {
              console.error(`  SKIP ${file}: ${formatIssues(issues)}`);
              failed++;
              continue;
            }

            const result = await push(input, undefined, fetchOpts);
            console.error(`  OK ${file} -> post ${result.postId}`);

            // Update manifest
            try {
              const manifest = loadManifest();
              if (manifest) {
                const pmJson = emit(doc.body);
                const hash = computeHash(pmJson);
                updateArticleOnPush(file, result.postId, hash, doc.frontmatter);
                addLogEntry('push', file, result.postId);
              }
            } catch { /* no manifest */ }

            succeeded++;
          } else {
            // batch publish
            const postId = doc.frontmatter?.post_id;
            if (!postId) {
              console.error(`  SKIP ${file}: no post_id in frontmatter`);
              failed++;
              continue;
            }

            await push(input, undefined, fetchOpts);
            await publish(postId, { send: !hasFlag('--no-send') }, undefined, fetchOpts);
            console.error(`  OK ${file} -> published post ${postId}`);

            try {
              const manifest = loadManifest();
              if (manifest) {
                updateArticleOnPublish(file, postId);
                addLogEntry('publish', file, postId);
              }
            } catch { /* no manifest */ }

            succeeded++;
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error(`  FAIL ${file}: ${msg}`);
          failed++;
        }
      }

      console.error(`\nBatch ${subcommand}: ${succeeded} succeeded, ${failed} failed`);
      if (failed > 0) process.exit(1);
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
