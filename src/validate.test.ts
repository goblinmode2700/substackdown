import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateFrontmatter, hasErrors, formatIssues } from './validate.js';

describe('validateFrontmatter', () => {
  it('warns when no frontmatter', () => {
    const issues = validateFrontmatter(undefined);
    assert.equal(issues.length, 1);
    assert.equal(issues[0].level, 'warning');
    assert.equal(issues[0].field, 'title');
  });

  it('warns on missing title', () => {
    const issues = validateFrontmatter({ subtitle: 'sub' });
    assert.ok(issues.some(i => i.level === 'warning' && i.field === 'title'));
  });

  it('warns on empty title', () => {
    const issues = validateFrontmatter({ title: '  ' });
    assert.ok(issues.some(i => i.level === 'warning' && i.field === 'title'));
  });

  it('no warning when title is present', () => {
    const issues = validateFrontmatter({ title: 'My Post' });
    assert.ok(!issues.some(i => i.field === 'title'));
  });

  it('rejects invalid audience value', () => {
    const issues = validateFrontmatter({ title: 'Test', audience: 'invalid' as any });
    assert.ok(issues.some(i => i.level === 'error' && i.field === 'audience'));
  });

  it('accepts valid audience "everyone"', () => {
    const issues = validateFrontmatter({ title: 'Test', audience: 'everyone' });
    assert.ok(!issues.some(i => i.field === 'audience'));
  });

  it('accepts valid audience "only_paid"', () => {
    const issues = validateFrontmatter({ title: 'Test', audience: 'only_paid' });
    assert.ok(!issues.some(i => i.field === 'audience'));
  });

  it('accepts valid audience "founding"', () => {
    const issues = validateFrontmatter({ title: 'Test', audience: 'founding' });
    assert.ok(!issues.some(i => i.field === 'audience'));
  });

  it('accepts valid audience "paid"', () => {
    const issues = validateFrontmatter({ title: 'Test', audience: 'paid' });
    assert.ok(!issues.some(i => i.field === 'audience'));
  });

  it('errors on invalid schedule date', () => {
    const issues = validateFrontmatter({ title: 'Test', schedule: 'not-a-date' });
    assert.ok(issues.some(i => i.level === 'error' && i.field === 'schedule'));
  });

  it('warns on past schedule date', () => {
    const issues = validateFrontmatter({ title: 'Test', schedule: '2020-01-01T00:00:00Z' });
    assert.ok(issues.some(i => i.level === 'warning' && i.field === 'schedule'));
  });

  it('accepts future schedule date', () => {
    const futureDate = new Date(Date.now() + 86400000).toISOString();
    const issues = validateFrontmatter({ title: 'Test', schedule: futureDate });
    assert.ok(!issues.some(i => i.field === 'schedule'));
  });

  it('returns no issues for valid frontmatter', () => {
    const issues = validateFrontmatter({ title: 'Test', audience: 'everyone' });
    assert.equal(issues.length, 0);
  });
});

describe('hasErrors', () => {
  it('returns false for empty issues', () => {
    assert.equal(hasErrors([]), false);
  });

  it('returns false for warnings only', () => {
    assert.equal(hasErrors([{ level: 'warning', field: 'title', message: 'test' }]), false);
  });

  it('returns true when errors present', () => {
    assert.equal(hasErrors([{ level: 'error', field: 'audience', message: 'test' }]), true);
  });
});

describe('formatIssues', () => {
  it('formats errors and warnings with prefixes', () => {
    const result = formatIssues([
      { level: 'error', field: 'audience', message: 'bad' },
      { level: 'warning', field: 'title', message: 'missing' },
    ]);
    assert.ok(result.includes('[ERROR]'));
    assert.ok(result.includes('[WARN]'));
    assert.ok(result.includes('audience'));
    assert.ok(result.includes('title'));
  });
});
