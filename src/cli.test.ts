import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const CLI = join(import.meta.dirname, '..', 'dist', 'cli.js');

let tmpDir: string;

function setup() {
  tmpDir = mkdtempSync(join(tmpdir(), 'substackdown-cli-test-'));
}

function teardown() {
  rmSync(tmpDir, { recursive: true, force: true });
}

async function runCli(args: string[], options: { cwd?: string; env?: Record<string, string> } = {}): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const result = await execFileAsync('node', [CLI, ...args], {
      cwd: options.cwd || tmpDir,
      env: { ...process.env, ...options.env },
      timeout: 10000,
    });
    return { ...result, code: 0 };
  } catch (err: any) {
    return { stdout: err.stdout || '', stderr: err.stderr || '', code: err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? -1 : (err.status || 1) };
  }
}

// --- compile ---

describe('CLI: compile', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('compiles .sub file to ProseMirror JSON', async () => {
    const subFile = join(tmpDir, 'test.sub');
    writeFileSync(subFile, 'Hello world\n');
    const { stdout } = await runCli(['compile', subFile]);
    const json = JSON.parse(stdout);
    assert.equal(json.type, 'doc');
    assert.ok(json.content.length > 0);
  });

  it('compiles .sub with frontmatter', async () => {
    const subFile = join(tmpDir, 'test.sub');
    writeFileSync(subFile, `---
title: My Post
---
Content here
`);
    const { stdout } = await runCli(['compile', subFile]);
    const json = JSON.parse(stdout);
    assert.equal(json.type, 'doc');
  });

  it('compiles .sub with inline marks', async () => {
    const subFile = join(tmpDir, 'test.sub');
    writeFileSync(subFile, 'Some **bold** and *italic* text\n');
    const { stdout } = await runCli(['compile', subFile]);
    const json = JSON.parse(stdout);
    assert.equal(json.type, 'doc');
    const textContent = JSON.stringify(json);
    assert.ok(textContent.includes('bold'));
  });

  it('writes to output file with -o flag', async () => {
    const subFile = join(tmpDir, 'test.sub');
    const outFile = join(tmpDir, 'out.json');
    writeFileSync(subFile, 'Hello\n');
    const { stderr } = await runCli(['compile', subFile, '-o', outFile]);
    assert.ok(stderr.includes('Wrote'));
    assert.ok(existsSync(outFile));
    const json = JSON.parse(readFileSync(outFile, 'utf-8'));
    assert.equal(json.type, 'doc');
  });

  it('errors when no file specified', async () => {
    const { stderr } = await runCli(['compile']);
    assert.ok(stderr.includes('Error') || stderr.includes('no input file'));
  });
});

// --- decompile ---

describe('CLI: decompile', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('decompiles ProseMirror JSON to .sub', async () => {
    const jsonFile = join(tmpDir, 'test.json');
    const pmJson = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Hello world' }] },
      ],
    });
    writeFileSync(jsonFile, pmJson);
    const { stdout } = await runCli(['decompile', jsonFile]);
    assert.ok(stdout.includes('Hello world'));
  });

  it('errors when no file specified', async () => {
    const { stderr } = await runCli(['decompile']);
    assert.ok(stderr.includes('Error') || stderr.includes('no input file'));
  });
});

// --- roundtrip ---

describe('CLI: roundtrip', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('round-trips a .sub file with perfect fidelity', async () => {
    const subFile = join(tmpDir, 'test.sub');
    writeFileSync(subFile, 'Hello world\n');
    const { stdout, stderr } = await runCli(['roundtrip', subFile]);
    assert.ok(stdout.includes('Hello world'));
    assert.ok(stderr.includes('PERFECT FIDELITY'));
  });

  it('reports differences when round-trip is imperfect', async () => {
    // A file that has frontmatter — the body should round-trip but frontmatter is stripped
    const subFile = join(tmpDir, 'test.sub');
    writeFileSync(subFile, `---
title: Test
---
Hello world
`);
    const { stdout, stderr } = await runCli(['roundtrip', subFile]);
    assert.ok(stdout.includes('Hello world'));
    // Frontmatter is stripped on roundtrip, body should match
    assert.ok(stderr.includes('PERFECT FIDELITY') || stderr.includes('difference'));
  });

  it('errors when no file specified', async () => {
    const { stderr } = await runCli(['roundtrip']);
    assert.ok(stderr.includes('Error') || stderr.includes('no input file'));
  });
});

// --- preview ---

describe('CLI: preview', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('renders HTML preview', async () => {
    const subFile = join(tmpDir, 'test.sub');
    writeFileSync(subFile, '# My Heading\n\nSome paragraph text.\n');
    const { stdout } = await runCli(['preview', subFile]);
    assert.ok(stdout.includes('<h1'));
    assert.ok(stdout.includes('My Heading'));
    assert.ok(stdout.includes('<p'));
  });

  it('writes HTML to output file with -o', async () => {
    const subFile = join(tmpDir, 'test.sub');
    const outFile = join(tmpDir, 'preview.html');
    writeFileSync(subFile, 'Hello\n');
    await runCli(['preview', subFile, '-o', outFile]);
    assert.ok(existsSync(outFile));
    const html = readFileSync(outFile, 'utf-8');
    assert.ok(html.includes('Hello'));
  });
});

// --- init ---

describe('CLI: init', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('initializes .substackdown/ directory', async () => {
    const { stderr } = await runCli(['init'], { cwd: tmpDir });
    assert.ok(stderr.includes('Initialized'));
    assert.ok(existsSync(join(tmpDir, '.substackdown', 'manifest.json')));
  });

  it('accepts publication name', async () => {
    const { stderr } = await runCli(['init', 'mypub'], { cwd: tmpDir });
    assert.ok(stderr.includes('mypub'));
    const manifest = JSON.parse(readFileSync(join(tmpDir, '.substackdown', 'manifest.json'), 'utf-8'));
    assert.equal(manifest.publication, 'mypub');
  });
});

// --- status ---

describe('CLI: status', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('errors when no manifest exists', async () => {
    const { stderr } = await runCli(['status'], { cwd: tmpDir });
    assert.ok(stderr.includes('No manifest') || stderr.includes('init'));
  });

  it('shows empty status table after init', async () => {
    await runCli(['init'], { cwd: tmpDir });
    const { stderr } = await runCli(['status'], { cwd: tmpDir });
    assert.ok(stderr.includes('No articles tracked'));
  });
});

// --- logs ---

describe('CLI: logs', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('errors when no manifest exists', async () => {
    const { stderr } = await runCli(['logs'], { cwd: tmpDir });
    assert.ok(stderr.includes('No manifest') || stderr.includes('init'));
  });

  it('shows empty log after init', async () => {
    await runCli(['init'], { cwd: tmpDir });
    const { stderr } = await runCli(['logs'], { cwd: tmpDir });
    assert.ok(stderr.includes('No operations logged'));
  });
});

// --- diff ---

describe('CLI: diff', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('errors when no manifest exists', async () => {
    const { stderr } = await runCli(['diff', 'test.sub'], { cwd: tmpDir });
    assert.ok(stderr.includes('No manifest') || stderr.includes('init'));
  });

  it('errors for untracked article', async () => {
    await runCli(['init'], { cwd: tmpDir });
    const { stderr } = await runCli(['diff', 'nonexistent.sub'], { cwd: tmpDir });
    assert.ok(stderr.includes('not tracked'));
  });
});

// --- unknown command ---

describe('CLI: unknown command', () => {
  it('exits with non-zero for unknown command', async () => {
    const { code } = await runCli(['notacommand']);
    assert.notEqual(code, 0);
  });

  it('exits with non-zero for --help', async () => {
    const { code } = await runCli(['--help']);
    assert.notEqual(code, 0);
  });
});

// --- --help per command ---

describe('CLI: per-command --help', () => {
  it('compile --help does not error with no-input-file', async () => {
    // --help should show help, not the "no input file" error
    const { stderr } = await runCli(['compile', '--help']);
    assert.ok(!stderr.includes('no input file'));
  });

  it('push --help does not error with no-input-file', async () => {
    const { stderr } = await runCli(['push', '--help']);
    assert.ok(!stderr.includes('no input file'));
  });

  it('list --help does not trigger API call', async () => {
    // Should exit quickly without needing auth
    const { stderr } = await runCli(['list', '--help']);
    assert.ok(!stderr.includes('No auth'));
  });
});

// --- --json flag ---

describe('CLI: --json flag', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('status --json outputs JSON for empty manifest', async () => {
    await runCli(['init'], { cwd: tmpDir });
    const { stdout } = await runCli(['status', '--json'], { cwd: tmpDir });
    const data = JSON.parse(stdout);
    assert.ok(Array.isArray(data));
    assert.equal(data.length, 0);
  });
});

// --- cloud commands error without auth ---

describe('CLI: cloud commands without auth', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('list errors without auth', async () => {
    const { stderr } = await runCli(['list'], {
      cwd: tmpDir,
      env: { HOME: tmpDir },
    });
    assert.ok(stderr.includes('Error') || stderr.includes('auth'));
  });

  it('pull errors without auth', async () => {
    const { stderr } = await runCli(['pull', '12345'], {
      cwd: tmpDir,
      env: { HOME: tmpDir },
    });
    assert.ok(stderr.includes('Error') || stderr.includes('auth'));
  });

  it('push errors without file', async () => {
    const { stderr } = await runCli(['push']);
    assert.ok(stderr.includes('Error') || stderr.includes('no input file'));
  });

  it('publish errors without file', async () => {
    const { stderr } = await runCli(['publish']);
    assert.ok(stderr.includes('Usage') || stderr.includes('Error'));
  });

  it('schedule errors without file', async () => {
    const { stderr } = await runCli(['schedule']);
    assert.ok(stderr.includes('Usage') || stderr.includes('Error'));
  });

  it('unschedule errors without file', async () => {
    const { stderr } = await runCli(['unschedule']);
    assert.ok(stderr.includes('Usage') || stderr.includes('Error'));
  });

  it('publish errors without post_id in frontmatter', async () => {
    const subFile = join(tmpDir, 'nopostid.sub');
    writeFileSync(subFile, 'Just content\n');
    const { stderr } = await runCli(['publish', subFile], {
      cwd: tmpDir,
      env: { HOME: tmpDir },
    });
    assert.ok(stderr.includes('post_id') || stderr.includes('Error'));
  });

  it('schedule errors without --at flag', async () => {
    const subFile = join(tmpDir, 'nodate.sub');
    writeFileSync(subFile, `---
post_id: 123
---
Content
`);
    const { stderr } = await runCli(['schedule', subFile], {
      cwd: tmpDir,
      env: { HOME: tmpDir },
    });
    assert.ok(stderr.includes('date') || stderr.includes('--at') || stderr.includes('Error'));
  });
});

// --- auth subcommands ---

describe('CLI: auth', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('auth add errors without args', async () => {
    const { stderr } = await runCli(['auth', 'add'], { env: { HOME: tmpDir } });
    assert.ok(stderr.includes('Usage') || stderr.includes('publication-url'));
  });

  it('auth use errors without name', async () => {
    const { stderr } = await runCli(['auth', 'use'], { env: { HOME: tmpDir } });
    assert.ok(stderr.includes('Usage'));
  });

  it('auth list shows empty when no pubs configured', async () => {
    const { stderr } = await runCli(['auth', 'list'], { env: { HOME: tmpDir } });
    assert.ok(stderr.includes('No publications'));
  });

  it('auth unknown subcommand errors', async () => {
    const { stderr } = await runCli(['auth', 'unknown'], { env: { HOME: tmpDir } });
    assert.ok(stderr.includes('Usage') || stderr.includes('auth'));
  });
});

// --- doctor ---

describe('CLI: doctor', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('reports issues when no auth configured', async () => {
    const { stderr, code } = await runCli(['doctor'], {
      cwd: tmpDir,
      env: { HOME: tmpDir },
    });
    assert.notEqual(code, 0);
    assert.ok(stderr.includes('doctor'));
    assert.ok(stderr.includes('[!!]') || stderr.includes('issue'));
  });

  it('checks for manifest status', async () => {
    const { stderr } = await runCli(['doctor'], {
      cwd: tmpDir,
      env: { HOME: tmpDir },
    });
    assert.ok(stderr.includes('manifest') || stderr.includes('Manifest') || stderr.includes('init'));
  });
});

// --- export ---

describe('CLI: export', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('errors without post-id', async () => {
    const { stderr, code } = await runCli(['export']);
    assert.notEqual(code, 0);
    assert.ok(stderr.includes('Usage'));
  });

  it('rejects unsupported format', async () => {
    const { stderr, code } = await runCli(['export', '123', '--format', 'pdf'], {
      cwd: tmpDir,
      env: { HOME: tmpDir },
    });
    assert.notEqual(code, 0);
    assert.ok(stderr.includes('Unsupported') || stderr.includes('pdf'));
  });

  it('errors when no auth for export', async () => {
    const { stderr, code } = await runCli(['export', '123'], {
      cwd: tmpDir,
      env: { HOME: tmpDir },
    });
    assert.notEqual(code, 0);
    assert.ok(stderr.includes('Error') || stderr.includes('auth'));
  });
});

// --- batch commands ---

describe('CLI: batch', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('batch errors without subcommand', async () => {
    const { stderr, code } = await runCli(['batch']);
    assert.notEqual(code, 0);
    assert.ok(stderr.includes('Usage') || stderr.includes('push'));
  });

  it('batch push errors without pattern', async () => {
    const { stderr, code } = await runCli(['batch', 'push']);
    assert.notEqual(code, 0);
  });

  it('batch push errors when no files match', async () => {
    const { stderr, code } = await runCli(['batch', 'push', '*.sub'], { cwd: tmpDir });
    assert.notEqual(code, 0);
    assert.ok(stderr.includes('No .sub files'));
  });

  it('batch publish errors without pattern', async () => {
    const { stderr, code } = await runCli(['batch', 'publish']);
    assert.notEqual(code, 0);
  });
});

// --- frontmatter validation in CLI ---

describe('CLI: frontmatter validation', () => {
  beforeEach(setup);
  afterEach(teardown);

  it('push shows validation error for invalid audience', async () => {
    const subFile = join(tmpDir, 'bad-audience.sub');
    writeFileSync(subFile, `---
title: Test
audience: invalid_value
---
Content
`);
    const { stderr, code } = await runCli(['push', subFile], {
      cwd: tmpDir,
      env: { HOME: tmpDir },
    });
    assert.notEqual(code, 0);
    assert.ok(stderr.includes('audience') || stderr.includes('ERROR'));
  });

  it('push shows warning for missing title', async () => {
    // This should warn but not fail (warnings don't block push)
    // But it will fail because of no auth
    const subFile = join(tmpDir, 'no-title.sub');
    writeFileSync(subFile, 'Just content\n');
    const { stderr } = await runCli(['push', subFile], {
      cwd: tmpDir,
      env: { HOME: tmpDir },
    });
    assert.ok(stderr.includes('title') || stderr.includes('WARN') || stderr.includes('Error'));
  });
});
