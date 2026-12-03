import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** The FieldOps logo: a map pin on a blue tile, and the name. */
@Component({
  selector: 'app-brand-mark',
  template: `
    <span class="flex items-center gap-2.5">
      <svg [class]="large() ? 'size-10' : 'size-8'" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" class="fill-primary" />
        <path
          d="M16 6.5c-3.9 0-7 3-7 6.8 0 5 7 12.2 7 12.2s7-7.2 7-12.2c0-3.8-3.1-6.8-7-6.8z"
          fill="none"
          stroke="white"
          stroke-width="2.25"
          stroke-linejoin="round"
        />
        <circle cx="16" cy="13.3" r="2.6" fill="white" />
      </svg>
      <span
        class="font-semibold tracking-tight text-color"
        [class]="large() ? 'text-2xl' : 'text-lg'"
        [class.max-sm:sr-only]="compactOnPhones()"
      >
        Field<span class="text-primary">Ops</span>
      </span>
    </span>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandMark {
  readonly large = input(false);
  /** Only the pin on narrow screens (the name stays for screen readers). */
  readonly compactOnPhones = input(false);
}
