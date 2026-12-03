import { jobSummary } from '../../testing/fixtures';
import { boardColumns, workload } from './board-columns';

const tech = (id: number) => ({ id, name: `Tech ${id}` });

describe('boardColumns', () => {
  it('groups jobs by status in workflow order, keeping empty columns', () => {
    const columns = boardColumns(
      [
        jobSummary({ id: 1, status: 'done' }),
        jobSummary({ id: 2, status: 'new' }),
        jobSummary({ id: 3, status: 'en_route' }),
      ],
      { showCancelled: false },
    );
    expect(columns.map((column) => [column.status, column.jobs.map((job) => job.id)])).toEqual([
      ['new', [2]],
      ['assigned', []],
      ['en_route', [3]],
      ['in_progress', []],
      ['done', [1]],
    ]);
  });

  it('shows cancelled jobs only on request, as the last column', () => {
    const jobs = [jobSummary({ id: 1, status: 'cancelled' })];
    expect(boardColumns(jobs, { showCancelled: false }).flatMap((c) => c.jobs)).toEqual([]);
    const columns = boardColumns(jobs, { showCancelled: true });
    expect(columns.at(-1)).toEqual({ status: 'cancelled', jobs });
  });

  it('sorts by window start, then priority (urgent first), then id', () => {
    const columns = boardColumns(
      [
        jobSummary({ id: 4, windowStart: '2026-03-10T10:00:00.000Z' }),
        jobSummary({ id: 3, windowStart: '2026-03-10T07:00:00.000Z', priority: 'low' }),
        jobSummary({ id: 2, windowStart: '2026-03-10T07:00:00.000Z', priority: 'urgent' }),
        jobSummary({ id: 1, windowStart: '2026-03-10T07:00:00.000Z', priority: 'low' }),
      ],
      { showCancelled: false },
    );
    expect(columns[0]?.jobs.map((job) => job.id)).toEqual([2, 1, 3, 4]);
  });
});

describe('workload', () => {
  it('counts the open jobs of each technician', () => {
    const counts = workload([
      jobSummary({ id: 1, status: 'assigned', technician: tech(2) }),
      jobSummary({ id: 2, status: 'in_progress', technician: tech(2) }),
      jobSummary({ id: 3, status: 'done', technician: tech(2) }),
      jobSummary({ id: 4, status: 'en_route', technician: tech(5) }),
      jobSummary({ id: 5, status: 'new' }),
    ]);
    expect([...counts]).toEqual([
      [2, 2],
      [5, 1],
    ]);
  });
});
