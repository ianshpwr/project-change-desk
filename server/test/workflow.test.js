import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAiOutput, verifyChanges, AiError } from '../src/ai.js';
import { start, projectId, aiResult, facadeChange, V1, V2 } from './helpers.js';

test('parseAiOutput accepts fenced JSON and rejects junk', () => {
  const ok = parseAiOutput('```json\n' + JSON.stringify({ changes: [facadeChange()] }) + '\n```');
  assert.equal(ok[0].field, 'Entrance facade');
  for (const bad of ['', 'not json', '{"changes":"nope"}', '{"changes":[{"field":"x"}]}']) {
    assert.throws(() => parseAiOutput(bad), (e) => e instanceof AiError && e.code === 'bad_output');
  }
});

test('verifyChanges flags invented evidence as uncertain and drops no-ops', () => {
  const invented = facadeChange({ evidence_new: 'Entrance facade: marble' });
  const noop = facadeChange({ old_value: 'same', new_value: 'same' });
  const [a, ...rest] = verifyChanges([invented, noop, facadeChange()].map((c) => parseAiOutput(JSON.stringify({ changes: [c] }))[0]), V1, V2);
  assert.equal(rest.length, 1);
  assert.equal(a.evidence_verified, 0);
  assert.equal(a.certainty, 'uncertain');
  assert.equal(rest[0].evidence_verified, 1);
  assert.equal(rest[0].certainty, 'explicit');
});

test('full workflow: AI timeout keeps state, retry works, approval is single-use and alerts the department', async () => {
  const t = await start([new AiError('timeout', 'AI request timed out'), aiResult([facadeChange(), facadeChange({ field: 'Sales gallery opening', old_value: '15 March 2027', new_value: '22 March 2027',
    evidence_old: 'Sales gallery opening: 15 March 2027', evidence_new: 'Sales gallery opening: 22 March 2027', affected_department: 'Sales' })])]);
  try {
    const pid = projectId(t.db, 'alpha');
    const designer = await t.client('designer@alpha.test');

    // invalid uploads don't crash and don't create versions
    assert.equal((await designer.upload(`/projects/${pid}/versions`, 'bad.exe', 'x')).status, 400);
    assert.equal((await designer.upload(`/projects/${pid}/versions`, 'empty.txt', '')).status, 400);
    assert.equal((await designer.upload(`/projects/${pid}/versions`, 'fake.pdf', 'not a pdf')).status, 400);
    assert.equal((await designer.upload(`/projects/${pid}/versions`, 'v1.txt', V1)).body.version_number, 1);
    assert.equal((await designer.post(`/projects/${pid}/comparisons`)).status, 400); // only one version
    assert.equal((await designer.upload(`/projects/${pid}/versions`, 'v1-again.txt', V1)).status, 409); // duplicate
    assert.equal((await designer.upload(`/projects/${pid}/versions`, 'v2.txt', V2)).body.version_number, 2);

    // versions are immutable
    assert.throws(() => t.db.prepare('UPDATE document_versions SET content=? WHERE version_number=1').run('x'), /immutable/);

    // AI timeout -> 502, comparison preserved as ai_failed, no changes
    const failed = await designer.post(`/projects/${pid}/comparisons`);
    assert.equal(failed.status, 502);
    assert.equal(failed.body.status, 'ai_failed');
    assert.equal(t.db.prepare('SELECT COUNT(*) n FROM changes').get().n, 0);

    // retry succeeds; duplicate retry is refused
    const retried = await designer.post(`/projects/${pid}/comparisons/${failed.body.id}/retry`);
    assert.equal(retried.status, 200);
    assert.equal(retried.body.status, 'ready');
    assert.equal((await designer.post(`/projects/${pid}/comparisons/${failed.body.id}/retry`)).status, 409);

    const reviewer = await t.client('reviewer@alpha.test');
    const pending = (await reviewer.get('/changes?status=pending')).body;
    assert.equal(pending.length, 2);

    // nothing is visible/current until approved
    const marketing = await t.client('marketing@alpha.test');
    assert.deepEqual((await marketing.get('/feed')).body, []);
    assert.deepEqual((await reviewer.get(`/projects/${pid}`)).body.currentApprovedValues, {});

    // reject requires a comment (Alpha policy), then approve the facade change
    const [sales, facade] = [pending.find((c) => c.department === 'Sales'), pending.find((c) => c.department === 'Marketing')];
    assert.equal((await reviewer.post(`/changes/${sales.id}/decision`, { decision: 'rejected' })).status, 400);
    assert.equal((await reviewer.post(`/changes/${sales.id}/decision`, { decision: 'rejected', comment: 'Date not confirmed' })).status, 200);
    const approved = await reviewer.post(`/changes/${facade.id}/decision`, { decision: 'approved', comment: 'ok' });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.decisions.length, 1);

    // decisions are final: no second decision, no bypass
    assert.equal((await reviewer.post(`/changes/${facade.id}/decision`, { decision: 'rejected', comment: 'flip' })).status, 409);
    assert.equal((await reviewer.post(`/changes/${sales.id}/decision`, { decision: 'approved' })).status, 409);

    // feed + current values + alerts reflect only the approved change
    const feed = (await marketing.get('/feed')).body;
    assert.deepEqual(feed.map((c) => c.field), ['Entrance facade']);
    assert.equal((await reviewer.get(`/projects/${pid}`)).body.currentApprovedValues['Entrance facade'].value, 'terracotta');
    const alerts = (await marketing.get('/alerts')).body;
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].message, /terracotta/);
    assert.deepEqual((await (await t.client('sales@alpha.test')).get('/alerts')).body, []); // rejected change -> no Sales alert
  } finally { t.close(); }
});
