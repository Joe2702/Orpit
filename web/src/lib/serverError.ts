import { t, tk } from '../i18n';

// The server answers in English; both apps show its words in the reader's
// language. Every message it can send a person is listed here so the Arabic
// dictionary has to keep up with it (the i18n test reads these tk() calls).
// Anything not listed still shows, in English, rather than nothing.

tk('Server error');
tk('Not found');
tk('Enter your date of birth');
tk('Your date of birth is already set');
tk('That date does not look right');
tk('You already have a partner');
// Friends, partners and shared notes (server/src/friends.ts, partner.ts, sharedNotes.ts)
tk('They have a partner now');
tk('You’re not friends any more');
tk('That request isn’t there any more');
tk('That phone number doesn’t look right');
tk('That invite doesn’t work any more. Ask them for a new one.');
tk('That’s your own invite');
tk('You can have up to 200 friends');
tk('That note isn’t shared with you any more');
tk('You can share up to 500 notes');
tk('This note has as many replies as it can hold');
tk('No partner');
tk('Unknown tracker');
tk('Write something first');
tk('Your partner has not opened that tracker for comments');
tk('Chat is not open yet — you both need to turn it on');
tk('That is a lot of messages at once. Try again shortly.');
tk('No partner to report');
tk('Session ended on this device');
tk('Starting up — the database is still waking. Try again in a moment.');
tk('That entry could not be saved');
tk('Enter a valid email');
tk('That email is already registered');
tk('Incorrect email or password');
tk('Missing Google credential');
tk('Google sign-in is not configured');
tk('Could not verify Google sign-in');
tk('Invalid Google sign-in');
tk('Invalid Google account');
tk('Missing Apple credential');
tk('Apple sign-in is not configured');
tk('Could not verify Apple sign-in');
tk('Invalid Apple sign-in');
tk('Apple didn’t share an email address');
tk('A transfer needs an account to move money from');
tk('Pick two different accounts');
tk('Hours must be between 0 and 24');
tk('Quality must be between 0 and 10');
tk('That night is gone');
tk('This reset link is invalid or has expired');
tk("Email isn't set up on the server yet");
tk('That Google account has a different email');
tk('This link is invalid or has expired');
tk('That email is taken');
tk('Name required');
tk('Habit not found');
tk('This habit is permanent and can’t be edited');
tk('This habit is permanent and can’t be deleted');
tk('This habit is permanent and can’t be paused');
tk('Keep at least one category');
tk('Unknown category');
tk('Say how many minutes it was');
tk('That’s as many routines as Orpit keeps');
tk('That’s as many exercises as Orpit keeps');
tk('No receipt');
tk('That image is too large — try a smaller photo');
tk('Amount required');
tk('Those two can’t be one transfer');
tk('Category required');
tk('You already have a category with that name');
tk('Pick another account');
tk('Account not found');
tk('Currency required');
tk('Rates unavailable');
tk('Pick a date');
tk('Name the list');
tk('That’s as many lists as Orpit keeps');
tk('Write the task');
tk('List not found');
tk('Clear some finished tasks first');
tk('Task not found');
tk('Add an amount');
tk('Counter not found');
tk('Enter your password to confirm');
tk('That password is incorrect');
tk('Current password is incorrect');
tk('That file does not look like an Orpit export');
tk('Push not configured on the server yet');
tk('No device is subscribed yet');
tk('Write a message first');
tk('Nothing to send');
tk('Wrong password');
tk('Inbox not configured on the server');
tk('Fitbit isn’t set up on the server yet');
tk('Fitbit isn’t connected');
tk('Connect Fitbit again to keep syncing');
tk('Your Fitbit account isn’t in Google yet. Open the Fitbit app and move it to your Google account, then sync again.');
tk('Couldn’t reach Fitbit just now. Try again in a moment.');

/** A server error message, in the reader's language. */
export function serverError(msg: string): string {
  let m = /^Too many attempts\. Try again in (\d+)s\.$/.exec(msg);
  if (m) return t('Too many attempts. Try again in {n}s.', { n: Number(m[1]) });
  m = /^(New password|Password) must be at least (\d+) characters$/.exec(msg);
  if (m)
    return m[1] === 'Password'
      ? t('Password must be at least {n} characters', { n: Number(m[2]) })
      : t('New password must be at least {n} characters', { n: Number(m[2]) });
  // A sign-in that's no longer valid: say what to do, not what broke.
  if (msg === 'Invalid token' || msg === 'Missing token') return t('Please sign in again');
  return t(msg);
}
