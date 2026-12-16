import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { jwtInterceptor } from './jwt.interceptor';

describe('jwtInterceptor', () => {
  it('lets a visitor without a session receive the refusal, without refresh or redirect', () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([jwtInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    const url = `${environment.apiUrl}/maps/reverse-geocode`;
    let status = 0;
    TestBed.inject(HttpClient)
      .get(url)
      .subscribe({ error: (error) => (status = error.status) });

    const controller = TestBed.inject(HttpTestingController);
    controller.expectOne(url).flush({}, { status: 401, statusText: 'Unauthorized' });

    controller.verify();
    expect(status).toBe(401);
  });
});
