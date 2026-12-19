#!/usr/bin/env node
// Keeps Facebook's SDK out of the iPhone app. Runs after every npm install.
//
// The sign-in plugin (@capgo/capacitor-social-login) lists Facebook's SDK, ads
// and analytics code included, in its Package.swift. Its own switch for that
// (`SocialLogin.providers` in capacitor.config.ts) reaches Android and
// CocoaPods only, not Swift packages, which Orpit uses. The plugin's Swift
// compiles without the SDK (`#if canImport(FBSDKLoginKit)`), so taking the
// three lines out is enough.
//
// It never fails an install: the server's deploy runs npm install here too.
// __tests__/noFacebook.test.ts fails instead if an update changes the file.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../node_modules/@capgo/capacitor-social-login/Package.swift');
try {
  const before = fs.readFileSync(file, 'utf8');
  const after = before
    .split('\n')
    .filter((line) => !/facebook|FBSDK/i.test(line))
    .join('\n');
  if (after !== before) fs.writeFileSync(file, after);
} catch (e) {
  console.warn(`no-facebook: ${e instanceof Error ? e.message : e}`);
}
