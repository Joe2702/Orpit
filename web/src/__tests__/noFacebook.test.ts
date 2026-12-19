import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The privacy policy and the App Store's privacy answers say Orpit has no
// advertising or third-party analytics code. The sign-in plugin brings
// Facebook's in unless ios/scripts/no-facebook.mjs takes it out.
describe('Facebook’s SDK', () => {
  const swift = readFileSync(new URL('../../node_modules/@capgo/capacitor-social-login/Package.swift', import.meta.url), 'utf8');

  it('isn’t built into the iPhone app', () => {
    expect(swift).not.toMatch(/facebook|FBSDK/i);
  });

  it('is the only thing taken out of the sign-in plugin', () => {
    expect(swift).toContain('.product(name: "GoogleSignIn", package: "GoogleSignIn-iOS")');
    expect(swift).toContain('.product(name: "Alamofire", package: "Alamofire")');
  });
});
