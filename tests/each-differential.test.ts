import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { runDifferential, skipBunOracle } from './support/run-differential.ts'
import { test } from 'node:test'
import { eachFamily, eachSources } from '../differential/each-families.ts'
import { randomSources } from '../differential/random.ts'

test('B2: joins and moved preserve the prototype populations and reject changed inputs', { timeout: 11000 }, () => {
	assert.strictEqual(eachSources('joins').length, 8960)
	assert.strictEqual(eachSources('moved').length, 3733)
	assert.throws(() => eachSources('unknown'), { message: /Unknown each-else family/ })
	assert.throws(() => eachSources('moved', () => []), { message: /Missing moved source/ })
	assert.throws(() => eachSources('moved', (...args) => randomSources(...args).map(source => source + 'x')), { message: /Pinned moved sources changed/ })
})

test('B2: each-else smoke families compile, render and observe real Chromium pages', { skip: skipBunOracle, timeout: 56000 }, async () => {
	const joins = await runDifferential<typeof import('../differential/each-run.ts').report>('differential/each-run.ts', ['joins', '--smoke'])
	for (const report of [joins, await eachFamily('moved', false)]) {
		assert.strictEqual(report.withElse, 40)
		assert.ok(report.accepted > 0)
		assert.ok(report.observed > 0)
		assert.deepStrictEqual(report.failures, [])
	}
})

test('B2: each-else oracle detects misplaced markers and forbidden URLs across the full join domain', { timeout: 11000 }, async () => {
	const report = await eachFamily('joins', true, async cases => cases.map(item => ({ id: item.id, places: ['1|tag'], urls: ['javascript:x'], lists: [], foreign: false, text: false })))
	assert.strictEqual(report.withElse, 8960)
	assert.strictEqual(report.failures.some(item => item.detail === '1|tag'), true)
	assert.strictEqual(report.failures.some(item => item.detail === 'forbidden URL carrying marker'), true)
	const invalid = spawnSync('bun', ['differential/each-run.ts', 'joins', '--bad'], { timeout: 10000, encoding: 'utf8' })
	assert.ok((invalid.status ?? 0) > 0)
	assert.ok(invalid.stderr.includes('usage: bun differential/each-run.ts'))
})
