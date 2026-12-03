/*
 * Writes the API's contracts next to package.json (npm run contracts:export):
 *   openapi.json   the HTTP API; the dashboard generates its TypeScript types from it.
 *   workflow.json  the job workflow; the Android app's tests check its copy against it.
 * Both are committed, and unit tests fail when they fall behind the code.
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { JOB_ACTIONS, JOB_STATUSES } from './db/types.js';
import { EDITABLE_STATUSES, TRANSITIONS } from './modules/workflow/workflow.js';
import { buildOpenApiDocument } from './openapi/document.js';

export const OPENAPI_SNAPSHOT_PATH = fileURLToPath(new URL('../openapi.json', import.meta.url));
export const WORKFLOW_SNAPSHOT_PATH = fileURLToPath(new URL('../workflow.json', import.meta.url));

const serialize = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export const openApiSnapshot = () => serialize(buildOpenApiDocument());

export const workflowSnapshot = () =>
  serialize({
    statuses: JOB_STATUSES,
    actions: JOB_ACTIONS,
    transitions: TRANSITIONS,
    editableStatuses: EDITABLE_STATUSES,
    rules: [
      'A technician may act only on a job assigned to them.',
      'assign to the technician who already has the job is refused.',
      'complete needs the customer signature (POST /jobs/{id}/complete).',
    ],
  });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  Promise.all([
    writeFile(OPENAPI_SNAPSHOT_PATH, openApiSnapshot(), 'utf8'),
    writeFile(WORKFLOW_SNAPSHOT_PATH, workflowSnapshot(), 'utf8'),
  ])
    .then(() =>
      process.stdout.write(`Wrote ${OPENAPI_SNAPSHOT_PATH}\nWrote ${WORKFLOW_SNAPSHOT_PATH}\n`),
    )
    .catch((error: unknown) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    });
}
