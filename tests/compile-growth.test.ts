import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GROWTH_LIMIT, measureGrowth } from './support/compile-growth.ts'

test('G-41: compiler time at 64n stays below 32 times 4n across seventeen shapes', { timeout: 300000 }, async () => {
	const rows = await measureGrowth()
	assert.strictEqual(rows.length, 17)
	for (const row of rows) assert.ok(row.ratio < GROWTH_LIMIT, JSON.stringify(row))
})

test('growth uses the least delayed sample at each size and retains quadratic failures', async () => {
	for (const large of [160, 490]) {
		const samples = [[10, 10, 10, 100, 100], [large, 400 + large, 400 + large, 400 + large, 900 + large]]
		const timings = samples[0]!.flatMap((small, index) => index % 2 ? [samples[1]![index]!, small] : [small, samples[1]![index]!])
		const [row] = await measureGrowth(['textElements'], async () => JSON.stringify({ ms: timings.shift(), bytes: 1 }))
		assert.deepStrictEqual(row!.samples, samples)
		assert.strictEqual(row!.smallMs, 10)
		assert.strictEqual(row!.largeMs, large)
		assert.strictEqual(row!.ratio < GROWTH_LIMIT, large === 160)
	}
})
