#!/usr/bin/env node
// ساخت نسخهٔ جدید: node tools/release.mjs <patch|minor|major|X.Y.Z> [--no-push]
// پیش‌نیاز: شاخهٔ main، تغییرات فقط در CHANGELOG.md (یا هیچ تغییر دیگری نباشد)، بخش نسخهٔ جدید در CHANGELOG.md موجود باشد.
// این اسکریپت تست‌ها را اجرا می‌کند، نسخهٔ package.json را بالا می‌برد، commit و tag annotated می‌سازد و push می‌کند.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const noPush = args.includes('--no-push');
const bump = args.find((a) => !a.startsWith('--'));
const run = (cmd, cmdArgs, opts = {}) => execFileSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', ...opts });
const capture = (cmd, cmdArgs) => execFileSync(cmd, cmdArgs, { cwd: root, encoding: 'utf8' }).trim();
const fail = (msg) => { console.error('خطا: ' + msg); process.exit(1); };

if (!bump) fail('استفاده: node tools/release.mjs <patch|minor|major|X.Y.Z> [--no-push]');

let status;
try { status = capture('git', ['status', '--porcelain']); }
catch { fail('این پوشه مخزن گیت نیست.'); }
const dirty = status.split('\n').filter(Boolean).filter((l) => !/^ ?M ?CHANGELOG\.md$/.test(l));
if (dirty.length) fail('درخت کاری تمیز نیست؛ اول تغییرات دیگر را commit یا stash کنید:\n' + dirty.join('\n'));
const branch = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
if (branch !== 'main') fail(`فقط از شاخهٔ main می‌توان نسخه ساخت (الان: ${branch}).`);

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const cur = pkg.version;
const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(cur);
if (!m) fail('نسخهٔ فعلی package.json معتبر نیست: ' + cur);
let next;
if (bump === 'patch') next = `${m[1]}.${m[2]}.${+m[3] + 1}`;
else if (bump === 'minor') next = `${m[1]}.${+m[2] + 1}.0`;
else if (bump === 'major') next = `${+m[1] + 1}.0.0`;
else if (/^\d+\.\d+\.\d+$/.test(bump)) next = bump;
else fail('نسخه/نوع نامعتبر: ' + bump);

const cmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
if (cmp(next, cur) <= 0) fail(`نسخهٔ جدید (${next}) باید از نسخهٔ فعلی (${cur}) بزرگ‌تر باشد.`);

const tag = 'v' + next;
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
if (!new RegExp(`^## \\[${next.replace(/\./g, '\\.')}\\]`, 'm').test(changelog)) {
  fail(`بخش «## [${next}]» در CHANGELOG.md پیدا نشد. اول تغییرات نسخه را در CHANGELOG.md بنویسید.`);
}
try { capture('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`]); fail(`تگ ${tag} از قبل وجود دارد.`); } catch (e) { if (e && e.status === 0) throw e; }

console.log(`\n== اجرای تست‌ها (نسخهٔ فعلی ${cur} → ${next}) ==\n`);
run('npm', ['test']);

pkg.version = next;
writeFileSync(join(root, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
run('git', ['add', 'package.json', 'CHANGELOG.md']);
run('git', ['commit', '-m', `chore(release): ${tag}`]);
run('git', ['tag', '-a', tag, '-m', `Release ${tag}`]);
console.log(`\ncommit و تگ ${tag} ساخته شد.`);

if (!noPush) {
  run('git', ['push', 'origin', 'main']);
  run('git', ['push', 'origin', tag]);
  console.log(`\nتگ ${tag} به GitHub push شد. ورک‌فلو Release تست‌ها را اجرا و GitHub Release را می‌سازد؛ اگر auto-deploy فعال باشد نسخه روی VPS مستقر می‌شود.`);
} else {
  console.log('\n--no-push: فقط commit و tag محلی ساخته شد.');
}
