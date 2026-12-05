import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { claimUploadDir } from '../../src/modules/files/file-store.js';

describe('claimUploadDir', () => {
  const dirs: string[] = [];
  const fresh = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'fieldops-claim-'));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('claims a folder no database has claimed, and lets that database use it again', () => {
    const dir = fresh();
    claimUploadDir(dir, 'fieldops');
    claimUploadDir(dir, 'fieldops');
    expect(readFileSync(path.join(dir, '.database'), 'utf8').trim()).toBe('fieldops');
  });

  it('makes the folder when it is not there yet', () => {
    const dir = path.join(fresh(), 'uploads');
    claimUploadDir(dir, 'fieldops');
    expect(existsSync(path.join(dir, '.database'))).toBe(true);
  });

  it('refuses a folder another database claimed, saying whose it is', () => {
    const dir = fresh();
    claimUploadDir(dir, 'fieldops');
    expect(() => claimUploadDir(dir, 'fieldops_agent')).toThrow(
      `UPLOAD_DIR ${dir} holds the files of database fieldops, not fieldops_agent`,
    );
  });
});
