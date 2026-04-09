/**
 * Frontmatter validation
 *
 * Validates audience values, warns on missing title,
 * and checks that schedule dates are in the future.
 */

import type { Frontmatter } from './types.js';

export interface ValidationIssue {
  level: 'error' | 'warning';
  field: string;
  message: string;
}

const VALID_AUDIENCES = ['everyone', 'only_paid', 'founding', 'paid'] as const;

export function validateFrontmatter(fm: Frontmatter | undefined): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!fm) {
    issues.push({ level: 'warning', field: 'title', message: 'No frontmatter found — post will have no title' });
    return issues;
  }

  // Warn on missing title
  if (!fm.title || fm.title.trim() === '') {
    issues.push({ level: 'warning', field: 'title', message: 'Missing title — Substack will show "(untitled)"' });
  }

  // Reject invalid audience values
  if (fm.audience && !VALID_AUDIENCES.includes(fm.audience as any)) {
    issues.push({
      level: 'error',
      field: 'audience',
      message: `Invalid audience "${fm.audience}" — must be one of: ${VALID_AUDIENCES.join(', ')}`,
    });
  }

  // Validate schedule date is a valid ISO date in the future
  if (fm.schedule) {
    const date = new Date(fm.schedule);
    if (isNaN(date.getTime())) {
      issues.push({
        level: 'error',
        field: 'schedule',
        message: `Invalid schedule date "${fm.schedule}" — must be a valid ISO 8601 datetime`,
      });
    } else if (date.getTime() <= Date.now()) {
      issues.push({
        level: 'warning',
        field: 'schedule',
        message: `Schedule date "${fm.schedule}" is in the past`,
      });
    }
  }

  return issues;
}

export function hasErrors(issues: ValidationIssue[]): boolean {
  return issues.some(i => i.level === 'error');
}

export function formatIssues(issues: ValidationIssue[]): string {
  return issues.map(i => {
    const prefix = i.level === 'error' ? 'ERROR' : 'WARN';
    return `[${prefix}] ${i.field}: ${i.message}`;
  }).join('\n');
}
