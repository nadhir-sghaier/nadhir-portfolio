import { Component, effect, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LocaleService } from '../../core/services/locale';

@Component({
  selector: 'app-not-found',
  imports: [RouterLink],
  templateUrl: './not-found.html',
  styleUrl: './not-found.css',
})
export class NotFound {
  readonly i18n = inject(LocaleService);
  private readonly metadata = effect(() => {
    const english = this.i18n.locale() === 'en';
    this.i18n.setPageMetadata(
      english ? 'Page not found | Nadhir' : 'Page introuvable | Nadhir',
      english ? 'The page you requested could not be found.' : 'La page demandée est introuvable.',
    );
  });
}
