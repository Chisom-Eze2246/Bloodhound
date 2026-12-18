import { describe, expect, it } from 'vitest';
import { GUIDES } from '../../../../src/data/guides';
import { KNOWN_MERCHANTS, merchantByAlias, merchantByDomain } from './merchants.ts';
import { buildGmailQuery } from './query.ts';

const migrations = import.meta.glob('../../../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const m2 = Object.entries(migrations).find(([p]) => p.endsWith('_m2_gmail.sql'))?.[1] ?? '';

describe('merchants', () => {
  it('match the seed rows in the M2 migration', () => {
    const seeded = [...m2.matchAll(/^\s*\('([a-z0-9-]+)',/gm)].map((x) => x[1]).sort();
    expect(seeded).toEqual(KNOWN_MERCHANTS.map((m) => m.slug).sort());
  });

  it('each have a cancellation guide', () => {
    for (const m of KNOWN_MERCHANTS) expect(GUIDES[m.slug], m.slug).toBeDefined();
  });

  it('match subdomains but not lookalikes', () => {
    expect(merchantByDomain('account.netflix.com')?.slug).toBe('netflix');
    expect(merchantByDomain('notnetflix.com')).toBeUndefined();
  });

  it('match aliases as words, longest first, and not inside addresses', () => {
    expect(merchantByAlias('iCloud+ with 50 GB')?.slug).toBe('icloud');
    expect(merchantByAlias('Apple Account: someone@icloud.com')).toBeUndefined();
    expect(merchantByAlias('HBO Max Ad-Free')?.slug).toBe('hbomax');
    expect(merchantByAlias('Maximum savings')).toBeUndefined();
  });
});

describe('buildGmailQuery', () => {
  it('looks back 13 months on the first scan', () => {
    const q = buildGmailQuery();
    expect(q.startsWith('newer_than:13m ')).toBe(true);
    expect(q).toContain('netflix.com');
    expect(q).toContain('apple.com');
  });

  it('rescans from the last scan with a day of overlap', () => {
    expect(buildGmailQuery(new Date('2026-12-18T00:00:00Z')).startsWith(`after:${1797552000 - 86400} `)).toBe(true);
  });
});
