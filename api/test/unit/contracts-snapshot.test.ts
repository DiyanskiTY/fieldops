import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import {
  OPENAPI_SNAPSHOT_PATH,
  openApiSnapshot,
  WORKFLOW_SNAPSHOT_PATH,
  workflowSnapshot,
} from '../../src/contracts-export.js';

/* The committed contracts must never fall behind the code (npm run contracts:export). */
describe('committed contracts', () => {
  it('openapi.json matches the document the API serves', async () => {
    expect(await readFile(OPENAPI_SNAPSHOT_PATH, 'utf8')).toBe(openApiSnapshot());
  });

  it('workflow.json matches the workflow the API applies', async () => {
    expect(await readFile(WORKFLOW_SNAPSHOT_PATH, 'utf8')).toBe(workflowSnapshot());
  });
});
