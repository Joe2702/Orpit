import { describe, it, expect } from 'vitest';
import { appleAvailable, appleRedirect, cancelled, providerOrder, type AppleConfig } from '../lib/appleAuth';

// Which one-tap sign-ins Sign in offers, and in what order (audit TRU-01).

const none: AppleConfig = { clientId: '', webRedirect: '', androidRedirect: '' };
const web: AppleConfig = { clientId: 'app.orpit.web', webRedirect: 'https://orpit.app/', androidRedirect: '' };

describe('Sign in with Apple', () => {
  it('is always offered on an iPhone, which needs no settings', () => {
    expect(appleAvailable('ios', none)).toBe(true);
    expect(appleRedirect('ios', web)).toBe('');
  });

  it('is offered on the web only once its Services ID and return address are set', () => {
    expect(appleAvailable('web', none)).toBe(false);
    expect(appleAvailable('web', { ...web, webRedirect: '' })).toBe(false);
    expect(appleAvailable('web', web)).toBe(true);
    expect(appleRedirect('web', web)).toBe('https://orpit.app/');
  });

  it('stays off on Android until its server callback is set, even with the web’s settings', () => {
    expect(appleAvailable('android', web)).toBe(false);
    expect(appleAvailable('android', { ...web, androidRedirect: 'https://api.orpit.app/api/auth/apple/callback' })).toBe(true);
  });

  it('comes first on an iPhone; Google comes first everywhere else', () => {
    expect(providerOrder('ios')).toEqual(['apple', 'google']);
    expect(providerOrder('android')).toEqual(['google', 'apple']);
    expect(providerOrder('web')).toEqual(['google', 'apple']);
  });

  it('closing Apple’s sheet is not an error worth a message', () => {
    expect(cancelled('The user canceled the sign-in flow.')).toBe(true);
    expect(cancelled('ASAuthorizationError error 1001')).toBe(true);
    expect(cancelled('popup_closed_by_user')).toBe(true);
    expect(cancelled('Invalid Apple sign-in')).toBe(false);
  });
});
