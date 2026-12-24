// Makes the two ready-made shortcuts that pass payments to Orpit on an iPhone,
// bank texts and Apple Pay:
//   node ios/scripts/bank-shortcut.mjs            (from web/, on a Mac)
//   node ios/scripts/bank-shortcut.mjs apple-pay  (or bank-payments: only that one)
//
// iOS lets no app read texts, so the way in is an automation in Apple's
// Shortcuts app. Since iOS 27 an automation lives inside its shortcut and goes
// with it when it's shared, switched off until whoever adds it turns it on.
// So instead of building it step by step, people add this file and flip its
// switch (src/sheets/ShortcutSetup.tsx).
//
// Apple Pay: set off by any card in Wallet, it hands over what Wallet says of the
// payment (src/lib/applePay.ts).
//
// Bank payments: what sets it off is a text with the pound in it, in English or Arabic, or an
// alert from one of the banks' own apps (src/lib/egyptBanks.json; their
// ids are from the Egyptian App Store). InstaPay, Fawry and the phone wallets are left out
// of the apps: what's paid with them already arrives as a text, and one
// payment heard of twice from two senders would be counted twice.
//
// The action names the app by its bundle id, so the file has to be made again
// if that changes: set ORPIT_BUNDLE_ID. Signed for anyone to open by Apple,
// through the Mac's own `shortcuts` tool, which needs iCloud and a connection.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bundle = process.env.ORPIT_BUNDLE_ID || 'com.joeejoeyy.orpit';
/** Where they go: into the web build, or OUT to look at them. */
const dir = process.env.OUT || path.resolve(here, '../../public');
const only = process.argv[2];
const banks = JSON.parse(fs.readFileSync(process.env.BANKS || path.resolve(here, '../../src/lib/egyptBanks.json'), 'utf8'));
/** More than this and the Shortcuts editor struggles. */
if (banks.length > 30) throw new Error('At most 30 apps');

/** Each is an automation with a switch of its own, so as few as cover the banks' texts: "amount" is in nearly every Arabic one. */
const TEXT = ['EGP', 'جنيه', 'مبلغ'];
/** A bank card, from Shortcuts' own set of icons. */
const GLYPH = 59719;
const uuid = (n) => `0A9B1C2D-0000-4000-8000-${String(n).padStart(12, '0')}`;

const message = (word, i) => ({
  WFTriggerIdentifier: 'WFMessageTrigger',
  WFTriggerUUID: uuid(i + 1),
  WFTriggerSerializedParameters: {
    WFMessageConditions: {
      Value: {
        WFActionParameterFilterPrefix: 1,
        WFActionParameterFilterTemplates: [{ Operator: 1, Property: 'Message', Removable: false, Values: { Text: word } }],
        WFContentPredicateBoundedDate: false,
      },
      WFSerializationType: 'WFContentPredicateTableTemplate',
    },
  },
});
const notification = {
  WFTriggerIdentifier: 'WFNotificationTrigger',
  WFTriggerUUID: uuid(100),
  WFTriggerSerializedParameters: {
    Conditions: {
      Value: { WFActionParameterFilterPrefix: 1, WFActionParameterFilterTemplates: [], WFContentPredicateBoundedDate: false },
      WFSerializationType: 'WFContentPredicateTableTemplate',
    },
    SelectedApps: banks.map((b) => ({ BundleIdentifier: b.app, Name: b.appName })),
  },
};

/** A part of whichever of the two set it off; the other one is empty. */
const part = (trigger, property) => ({
  Type: 'TriggerOutput',
  TriggerIdentifier: trigger,
  Aggrandizements: [{ Type: 'WFPropertyVariableAggrandizement', PropertyName: property }],
});
const either = (text, alert) => ({
  Value: { string: '\uFFFC\uFFFC', attachmentsByRange: { '{0, 1}': part('WFMessageTrigger', text), '{1, 1}': part('WFNotificationTrigger', alert) } },
  WFSerializationType: 'WFTextTokenString',
});

/** One of them: what sets it off, and the Orpit action it runs. */
const shortcut = (triggers, intent, id, parameters) => ({
  WFWorkflowMinimumClientVersion: 900,
  WFWorkflowMinimumClientVersionString: '900',
  WFWorkflowClientVersion: '5114.0.8.3',
  WFWorkflowIcon: { WFWorkflowIconStartColor: 463140863, WFWorkflowIconGlyphNumber: GLYPH },
  WFWorkflowTypes: [],
  WFWorkflowInputContentItemClasses: [],
  WFWorkflowOutputContentItemClasses: [],
  WFWorkflowImportQuestions: [],
  WFWorkflowHasShortcutInputVariables: false,
  WFWorkflowHasOutputFallback: false,
  WFWorkflowTriggers: triggers,
  WFWorkflowActions: [
    {
      WFWorkflowActionIdentifier: `${bundle}.${intent}`,
      WFWorkflowActionParameters: {
        AppIntentDescriptor: { AppIntentIdentifier: intent, BundleIdentifier: bundle, Name: 'Orpit' },
        UUID: uuid(id),
        ...parameters,
      },
    },
  ],
});

/** Any card, at any shop. The names are Wallet's own for what it gives. */
const wallet = { WFTriggerIdentifier: 'WFWalletTransactionTrigger', WFTriggerUUID: uuid(300), WFTriggerSerializedParameters: {} };
const ofPayment = (property) => ({ Value: { string: '\uFFFC', attachmentsByRange: { '{0, 1}': part('WFWalletTransactionTrigger', property) } }, WFSerializationType: 'WFTextTokenString' });

const all = {
  // Shortcuts names each after its file.
  'bank-payments': ['Orpit bank payments', shortcut([...TEXT.map(message), notification], 'AddBankMessageIntent', 200, { message: either('Content', 'Body'), sender: either('Sender', 'App') })],
  'apple-pay': ['Orpit Apple Pay', shortcut([wallet], 'AddApplePayIntent', 400, { amount: ofPayment('Amount'), merchant: ofPayment('Merchant'), card: ofPayment('Card or Pass') })],
};
if (only && !all[only]) throw new Error(`One of: ${Object.keys(all).join(', ')}`);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orpit-shortcut-'));
fs.mkdirSync(dir, { recursive: true });
for (const [key, [name, made]] of Object.entries(all)) {
  if (only && key !== only) continue;
  const json = path.join(tmp, `${key}.json`);
  const plain = path.join(tmp, `${name}.shortcut`);
  const out = path.join(dir, `orpit-${key}.shortcut`);
  fs.writeFileSync(json, JSON.stringify(made));
  execFileSync('plutil', ['-convert', 'binary1', '-o', plain, json]);
  // Signed beside the plain one, then copied: a file `shortcuts` wrote itself
  // has been seen to disappear again a minute later.
  const signed = path.join(tmp, `${key}.signed.shortcut`);
  execFileSync('shortcuts', ['sign', '--mode', 'anyone', '--input', plain, '--output', signed], { stdio: 'inherit' });
  fs.writeFileSync(out, fs.readFileSync(signed), { mode: 0o644 });
  console.log(`${path.relative(process.cwd(), out)}: ${fs.statSync(out).size} bytes, for ${bundle}`);
}
// Which app they're for, so setup-ios.mjs can say when they need making again.
if (!process.env.OUT && !only) fs.writeFileSync(path.join(here, 'bank-shortcut.for'), `${bundle}\n`);
