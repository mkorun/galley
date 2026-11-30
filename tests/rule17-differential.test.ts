import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { runDifferential, skipBunOracle } from './support/run-differential.ts'
import { test } from 'node:test'
import { rule17Cases, rule17Family } from '../differential/rule17-families.ts'
import type { BrowserCase } from '../differential/strict-browser.ts'
import { GalleyDiagnosticError } from '../index.ts'

test('B7a: the rule 17 family checks all contexts, call paths and source seams in Chromium', { skip: skipBunOracle, timeout: 56000 }, async () => {
	assert.strictEqual(rule17Cases().length, 448)
	const report = await runDifferential<typeof import('../differential/rule17-run.ts').report>('differential/rule17-run.ts', [])
	assert.strictEqual(report.cases, 448)
	assert.strictEqual(report.accepted, 216)
	assert.strictEqual(report.refused, 232)
	assert.strictEqual(report.observed, 216)
	assert.deepStrictEqual(report.failures, [])
})

test('B7a: rule 17 oracle detects lost or misplaced markers, missing refusals and changed bytes', { timeout: 11000 }, async () => {
	const observe = async (cases: readonly BrowserCase[]) => cases.map((item, index) => ({ id: item.id, places: index % 2 ? ['1|tag'] : [], urls: [], lists: [], foreign: false, text: false }))
	const report = await rule17Family({ observe })
	assert.strictEqual(report.failures.some(item => item.detail === 'Missing marker'), true)
	assert.strictEqual(report.failures.some(item => item.detail === '1|tag'), true)
	const broken = await rule17Family({ observe, compile: async () => ({ render: () => 'lost', async: false, diagnostics: [] }) })
	assert.strictEqual(broken.failures.some(item => item.detail === 'Missing G3018'), true)
	assert.strictEqual(broken.failures.some(item => item.detail === 'Missing G3019'), true)
	assert.strictEqual(broken.failures.some(item => item.detail === 'Unexpected rendered bytes'), true)
	const refusal = (error: Error) => rule17Family({ observe, compile: async () => { throw error } })
	const wrongCode = new GalleyDiagnosticError({ code: 'G9999', severity: 'error', message: 'planted refusal', span: { source: { id: 'fault', text: '' }, start: 0, end: 0 } })
	assert.strictEqual((await refusal(wrongCode)).failures.length, 448)
	const wrongLocation = new GalleyDiagnosticError({ code: 'G3019', severity: 'error', message: 'wrong location', span: { source: { id: 'fault', text: 'xx' }, start: 1, end: 2 } })
	assert.strictEqual((await refusal(wrongLocation)).failures.some(item => item.detail === 'Unexpected refusal location'), true)
	await assert.rejects(refusal(new Error('compiler unavailable')), { message: /compiler unavailable/ })
	const invalid = spawnSync('bun', ['differential/rule17-run.ts', '--bad'], { timeout: 10000, encoding: 'utf8' })
	assert.ok((invalid.status ?? 0) > 0)
	assert.ok(invalid.stderr.includes('usage: bun differential/rule17-run.ts'))
})
