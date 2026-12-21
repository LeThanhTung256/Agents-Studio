import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isTrusted, trustBlocked, trustFolder, trustRoot } from './trust.mjs';

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-trust-')));

test('trust: theo gốc repo git, ngoài git theo đúng folder; giữ nguyên mọi thứ khác trong cấu hình', async () => {
  const root = tmp(); const file = path.join(root, '.claude.json'); const sub = path.join(root, 'repo/app'); const plain = path.join(root, 'plain/x');
  for (const d of [path.join(root, 'repo/.git'), sub, plain]) fs.mkdirSync(d, { recursive: true });
  assert.deepEqual([trustRoot(sub), trustRoot(plain)], [path.join(root, 'repo'), plain]);
  assert.equal(isTrusted(sub, file), null); await assert.rejects(trustFolder(sub, file), /Chưa thấy cấu hình/);
  const before = { userID: 'u', projects: { [path.join(root, 'repo')]: { lastCost: 3, hasTrustDialogAccepted: false }, '/khac': { a: 1 } }, z: [1] };
  fs.writeFileSync(file, JSON.stringify(before), { mode: 0o600 });
  await trustFolder(sub, file);
  before.projects[path.join(root, 'repo')].hasTrustDialogAccepted = true;
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), before);
  assert.deepEqual([isTrusted(sub, file), isTrusted(plain, file), fs.statSync(file).mode & 0o777], [true, false, 0o600]);
  assert.deepEqual(fs.readdirSync(root).sort(), ['.claude.json', 'plain', 'repo']); // không sót khoá, file tạm
});

test('trust: đang bị khoá thì chờ, không ghi đè; file hỏng thì không đụng; không trust thư mục người dùng', async () => {
  const root = tmp(); const file = path.join(root, 'c.json'); const dir = path.join(root, 'p'); fs.mkdirSync(dir); fs.writeFileSync(file, '{}');
  fs.mkdirSync(file + '.lock');
  await assert.rejects(trustFolder(dir, file, { waitMs: 150 }), /đang ghi/); assert.ok(fs.existsSync(file + '.lock')); // khoá của người khác giữ nguyên
  const p = trustFolder(dir, file); setTimeout(() => { fs.writeFileSync(file, '{"moi":1}'); fs.rmdirSync(file + '.lock'); }, 150); await p;
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).moi, 1); // thấy thay đổi người kia vừa ghi
  fs.writeFileSync(file, '{hỏng'); await assert.rejects(trustFolder(dir, file), /không sửa/); assert.equal(fs.readFileSync(file, 'utf8'), '{hỏng'); assert.ok(!fs.existsSync(file + '.lock'));
  assert.ok(trustBlocked(root, path.join(root, 'p'))); assert.ok(trustBlocked(dir, dir)); assert.equal(trustBlocked(dir, path.join(root, 'khác')), null);
  await assert.rejects(trustFolder(os.homedir(), file), /thư mục người dùng/);
});
