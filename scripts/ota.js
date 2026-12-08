#!/usr/bin/env node
/**
 * Publishes an over-the-air update to the production channel, for iOS and Android.
 *
 * The in-app "What's new" card shows `expo.extra.changelog` from app.json, so that list must describe
 * this push. The script refuses to publish when the changelog is the same as the last update it sent
 * (recorded in scripts/.ota-last.json); write the new items first.
 *
 *   node scripts/ota.js              publish (message = the changelog's English lines)
 *   node scripts/ota.js --force      publish even if the changelog has not changed
 *   node scripts/ota.js --dry-run    show what would be published
 *
 * Each changelog item: { "icon": "<SF Symbol from icon-map>", "text": "English", "t": { "hi": "...", ... } }
 * Web is left out: the app is not shipped for web, and its bundle does not build (expo-sqlite wasm).
 */
/* global __dirname */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
const lastFile = path.join(__dirname, '.ota-last.json');
const args = new Set(process.argv.slice(2));

const changelog = appJson.expo?.extra?.changelog;
if (!Array.isArray(changelog) || !changelog.length) {
  console.error('app.json has no expo.extra.changelog. Add the items this update brings.');
  process.exit(1);
}
const lines = changelog.map((c) => (typeof c === 'string' ? c : c.text)).filter(Boolean);
const current = JSON.stringify(changelog);
const last = fs.existsSync(lastFile) ? JSON.parse(fs.readFileSync(lastFile, 'utf8')) : null;
if (last && last.changelog === current && !args.has('--force')) {
  console.error(`The changelog is the same as the last update (${last.at}). Rewrite expo.extra.changelog in app.json for this push, or pass --force.`);
  process.exit(1);
}

const message = lines.map((l) => l.replace(/\.$/, '')).join('. ');
console.log(`Version ${appJson.expo.version}\nWhat's new:\n${lines.map((l) => `  - ${l}`).join('\n')}`);
if (args.has('--dry-run')) process.exit(0);

for (const platform of ['ios', 'android']) {
  console.log(`\nPublishing ${platform}...`);
  const cli = ['eas-cli', 'update', '--channel', 'production', '--environment', 'production', '--platform', platform, '--message', message, '--non-interactive'];
  // Windows runs npx through cmd, which needs the arguments quoted by hand.
  const win = process.platform === 'win32';
  execFileSync('npx', win ? cli.map((a) => `"${a.replace(/"/g, '\\"')}"`) : cli, { cwd: root, stdio: 'inherit', shell: win });
}
fs.writeFileSync(lastFile, JSON.stringify({ changelog: current, message, at: new Date().toISOString() }, null, 2) + '\n');
console.log('\nPublished.');
