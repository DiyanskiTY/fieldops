import { InjectionToken } from '@angular/core';

/** The dashboard's clock ("today", new jobs' default window, how old a position is); specs replace it. */
export const NOW = new InjectionToken<() => Date>('Now', { factory: () => () => new Date() });
