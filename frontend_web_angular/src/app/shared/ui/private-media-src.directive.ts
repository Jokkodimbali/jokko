import { HttpClient, HttpParams } from '@angular/common/http';
import { Directive, ElementRef, Input, OnChanges, OnDestroy, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { environment } from '../../../environments/environment';
import { privateAssetUrl } from '../utils/private-asset-url';

@Directive({
  selector: '[appPrivateMediaSrc]',
  standalone: true,
})
export class PrivateMediaSrcDirective implements OnChanges, OnDestroy {
  @Input({ required: true }) appPrivateMediaSrc: string | null = null;

  private readonly http = inject(HttpClient);
  private readonly element = inject(ElementRef<HTMLImageElement>);
  private request?: Subscription;
  private objectUrl?: string;

  ngOnChanges(): void {
    this.request?.unsubscribe();
    const source = this.appPrivateMediaSrc;
    if (!source) {
      this.element.nativeElement.removeAttribute('src');
      return;
    }

    const route = privateAssetUrl(source);
    if (!route?.includes('/media/private?url=')) {
      this.element.nativeElement.src = route ?? source;
      return;
    }

    this.request = this.http
      .get(`${environment.apiUrl}/media/private`, {
        params: new HttpParams().set('url', source),
        responseType: 'blob',
      })
      .subscribe({
        next: (blob) => {
          if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
          this.objectUrl = URL.createObjectURL(blob);
          this.element.nativeElement.src = this.objectUrl;
        },
        error: () => this.element.nativeElement.removeAttribute('src'),
      });
  }

  ngOnDestroy(): void {
    this.request?.unsubscribe();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
  }
}
