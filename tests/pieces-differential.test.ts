import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { runDifferential, skipBunOracle } from './support/run-differential.ts'
import { mock, test } from 'node:test'
import { piecesFamily, piecesSources } from '../differential/pieces-families.ts'
import { candidates } from '../differential/srcset.ts'
import type { BrowserCase } from '../differential/strict-browser.ts'
import { UrlPrefix } from '../compiler/url.ts'

test('B3: srcset candidates skip descriptors and retain URL offsets independently of the checker', () => {
	assert.deepStrictEqual(candidates(' \t\n\f\r,/a.png,,, https://h/b.png 2x, /c.png (a,b) 3x, /d.png'), [
		{ url: '/a.png', at: 6 }, { url: 'https://h/b.png', at: 16 }, { url: '/c.png', at: 36 }, { url: '/d.png', at: 53 },
	])
	assert.deepStrictEqual(candidates('data:image/png;base64,AA== 1x, /b.png'), [{ url: 'data:image/png;base64,AA==', at: 0 }, { url: '/b.png', at: 31 }])
})

test('B3: pieces smoke observes real Chromium lists and catches a missing separator restart', { skip: skipBunOracle, timeout: 56000 }, async () => {
	assert.strictEqual(piecesSources().length, 8320)
	const report = await runDifferential<typeof import('../differential/attribute-run.ts').report>('differential/attribute-run.ts', ['pieces', '--smoke'])
	assert.strictEqual(report.sources, 40)
	assert.ok(report.accepted > 0)
	assert.ok(report.listsWithMarker > 0)
	assert.deepStrictEqual(report.failures, [])
})

test('B3: pieces smoke fails when URL checking stops nothing', { timeout: 56000 }, async () => {
	const check = mock.method(UrlPrefix.prototype, 'check', () => {})
	try {
		const report = await piecesFamily(false)
		assert.strictEqual(report.failures.some(item => item.detail.startsWith('forbidden candidate')), true)
	} finally { check.mock.restore() }
})

test('B3: pieces oracle judges every candidate of a marker-bearing list and rejects misplaced markers', { timeout: 11000 }, async () => {
	const observe = async (cases: readonly BrowserCase[]) => cases.map(item => ({ id: item.id, places: ['1|tag'], urls: ['javascript:x'], lists: ['/ok.png 1x, javascript:M1=1 2x'], foreign: false, text: false }))
	const report = await piecesFamily(false, { observe })
	assert.strictEqual(report.sources, 40)
	assert.strictEqual(report.accepted, 12)
	assert.strictEqual(report.observed, 18)
	assert.strictEqual(report.failures.some(item => item.detail === '1|tag'), true)
	assert.strictEqual(report.failures.some(item => item.detail === 'forbidden URL carrying marker'), true)
	assert.strictEqual(report.failures.some(item => item.detail.startsWith('forbidden candidate')), true)
	await assert.rejects(piecesFamily(false, { observe, compile: async () => { throw new Error('compiler unavailable') } }), { message: /compiler unavailable/ })
	const compile = async () => ({ render: () => { throw new Error('renderer unavailable') }, async: false as const, diagnostics: [] })
	await assert.rejects(piecesFamily(false, { observe, compile }), { message: /renderer unavailable/ })
	const invalid = spawnSync('bun', ['differential/attribute-run.ts', 'pieces', '--bad'], { timeout: 10000, encoding: 'utf8' })
	assert.ok((invalid.status ?? 0) > 0)
	assert.ok(invalid.stderr.includes('usage: bun differential/attribute-run.ts'))
})
