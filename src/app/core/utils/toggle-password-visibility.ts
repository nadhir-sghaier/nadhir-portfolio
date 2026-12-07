import type { WritableSignal } from '@angular/core';

export function togglePasswordVisibility(visibility: WritableSignal<boolean>): void {
  visibility.update(isVisible => !isVisible);
}
