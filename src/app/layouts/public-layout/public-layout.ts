
import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { LocaleService } from '../../core/services/locale';
import { PortfolioDataService } from '../../core/services/portfolio-data';
import { ClientAuth } from '../../core/services/client-auth';

@Component({
  selector: 'app-public-layout',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './public-layout.html',
  styleUrl: './public-layout.css'
})
export class PublicLayout {
  readonly i18n = inject(LocaleService);
  readonly data = inject(PortfolioDataService);
  readonly clientAuth = inject(ClientAuth);
  readonly currentYear = new Date().getFullYear();
  constructor() { void this.data.load(); }
  async signOutClient(): Promise<void> { await this.clientAuth.signOut(); }
}
