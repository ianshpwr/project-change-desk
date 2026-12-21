import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, projectId, aiResult, facadeChange, V1, V2 } from './helpers.js';

let t, alphaProject, changeId;
before(async () => {
  t = await start([aiResult([facadeChange()])]);
  alphaProject = projectId(t.db, 'alpha');
  const d = await t.client('designer@alpha.test');
  await d.upload(`/projects/${alphaProject}/versions`, 'v1.txt', V1);
  await d.upload(`/projects/${alphaProject}/versions`, 'v2.txt', V2);
  await d.post(`/projects/${alphaProject}/comparisons`);
  changeId = t.db.prepare('SELECT id FROM changes').get().id;
});
after(() => t.close());

test('unauthenticated requests are rejected', async () => {
  const anon = await t.client();
  assert.equal((await anon.get('/projects')).status, 401);
  assert.equal((await anon.get('/feed')).status, 401);
});

test('Beta reviewer cannot see or touch Alpha data (org isolation)', async () => {
  const beta = await t.client('reviewer@beta.test');
  assert.equal((await beta.get(`/projects/${alphaProject}`)).status, 404);
  assert.equal((await beta.get(`/projects/${alphaProject}/versions`)).status, 404);
  assert.equal((await beta.get(`/projects/${alphaProject}/versions/1`)).status, 404);
  assert.equal((await beta.post(`/changes/${changeId}/decision`, { decision: 'approved', comment: 'x' })).status, 404);
  assert.deepEqual((await beta.get('/changes')).body, []);
  assert.deepEqual((await beta.get('/projects')).body.map((p) => p.name), ['Maple Court']);
  assert.equal(t.db.prepare('SELECT status FROM changes WHERE id=?').get(changeId).status, 'pending');
});

test('non-reviewers cannot approve; marketing cannot see pending or documents', async () => {
  for (const email of ['designer@alpha.test', 'marketing@alpha.test', 'sales@alpha.test']) {
    const c = await t.client(email);
    assert.equal((await c.post(`/changes/${changeId}/decision`, { decision: 'approved' })).status, 403, email);
  }
  const m = await t.client('marketing@alpha.test');
  assert.equal((await m.get('/changes')).status, 403);
  assert.equal((await m.get(`/projects/${alphaProject}/versions`)).status, 403);
  assert.equal((await m.upload(`/projects/${alphaProject}/versions`, 'x.txt', 'a: b')).status, 403);
  assert.deepEqual((await m.get('/feed')).body, []); // pending change is not in the feed
  assert.equal(t.db.prepare('SELECT status FROM changes WHERE id=?').get(changeId).status, 'pending');
});

test('reviewers cannot upload (designer-only)', async () => {
  const r = await t.client('reviewer@alpha.test');
  assert.equal((await r.upload(`/projects/${alphaProject}/versions`, 'x.txt', 'a: b')).status, 403);
});
