import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const raw = readFileSync(join(process.cwd(), 'src', 'manifest.json'), 'utf8');
const manifest = JSON.parse(raw) as Record<string, unknown>;

describe('manifest.json', () => {
  it('is a Manifest V3 extension named tutti listing filter', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.name).toBe('tutti listing filter');
    expect(manifest.version).toBe('0.2.0');
    expect(typeof manifest.description).toBe('string');
  });

  it('requests only the storage permission and only the tutti.ch hosts', () => {
    expect(manifest.permissions).toEqual(['storage']);
    expect(manifest.host_permissions).toEqual(['https://tutti.ch/*', 'https://www.tutti.ch/*']);
  });

  it('has no background worker, no web_accessible_resources, no tabs/scripting', () => {
    expect(manifest).not.toHaveProperty('background');
    expect(manifest).not.toHaveProperty('web_accessible_resources');
    expect(manifest.permissions).not.toContain('tabs');
    expect(manifest.permissions).not.toContain('activeTab');
    expect(manifest.permissions).not.toContain('scripting');
  });

  it('registers the content script and the popup', () => {
    const scripts = manifest.content_scripts as Array<Record<string, unknown>>;
    expect(scripts).toHaveLength(1);
    expect(scripts[0].matches).toEqual(['https://tutti.ch/*', 'https://www.tutti.ch/*']);
    expect(scripts[0].js).toEqual(['content.js']);
    expect(scripts[0].run_at).toBe('document_idle');
    const action = manifest.action as Record<string, unknown>;
    expect(action.default_popup).toBe('popup.html');
  });

  it('contains no remote URLs other than the tutti match pattern', () => {
    const urls = raw.match(/https?:\/\/[^"\s]+/g) ?? [];
    for (const url of urls) {
      expect(['https://tutti.ch/*', 'https://www.tutti.ch/*']).toContain(url);
    }
  });
});
