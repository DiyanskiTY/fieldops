import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { NOW } from '../core/clock';
import { DispatchStore } from '../core/dispatch/dispatch-store';
import { LIVE_CONNECTION } from '../core/live/live-connection';
import { answerOutstanding, isDayJobsRequest } from '../testing/dispatch-requests';
import { FakeLiveConnection } from '../testing/fake-live-connection';
import { DaySwitcher } from './day-switcher';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('DaySwitcher', () => {
  let fixture: ComponentFixture<DaySwitcher>;
  let http: HttpTestingController;
  let store: DispatchStore;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        DispatchStore,
        { provide: LIVE_CONNECTION, useValue: new FakeLiveConnection() },
        { provide: NOW, useValue: () => new Date(2026, 2, 10, 9, 30) }, // Tuesday 10 March 2026
      ],
    });
    http = TestBed.inject(HttpTestingController);
    store = TestBed.inject(DispatchStore);
    await answerLoad(new Date(2026, 2, 10));
    fixture = TestBed.createComponent(DaySwitcher);
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  /** Answers the store's load of the day, checking it is that day's. */
  async function answerLoad(day: Date): Promise<void> {
    const jobs = http.expectOne(isDayJobsRequest);
    expect(jobs.request.params.get('from')).toBe(day.toISOString());
    jobs.flush({ data: [] });
    http.expectOne('/api/technicians').flush({ data: [] });
    answerOutstanding(http);
    await settle();
  }

  const byTestId = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${id}"]`);

  async function click(id: string): Promise<void> {
    (byTestId(id)?.querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();
  }

  it('shows the day, and no way back to today while it is today', () => {
    expect(byTestId('day')?.textContent?.trim()).toBe('Tuesday, 10 March 2026');
    expect(byTestId('today')).toBeNull();
  });

  it('moves a day at a time, and back to today', async () => {
    await click('next-day');
    await answerLoad(new Date(2026, 2, 11));
    expect(byTestId('day')?.textContent?.trim()).toBe('Wednesday, 11 March 2026');
    expect(byTestId('today')).not.toBeNull();

    await click('previous-day');
    await answerLoad(new Date(2026, 2, 10));
    await click('previous-day');
    await answerLoad(new Date(2026, 2, 9));
    expect(store.day()).toEqual(new Date(2026, 2, 9));

    await click('today');
    await answerLoad(new Date(2026, 2, 10));
    expect(byTestId('today')).toBeNull();
  });
});
