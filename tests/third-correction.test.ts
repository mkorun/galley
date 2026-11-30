import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { lint } from '../index.ts'
import { render } from './helpers.ts'

test('G-40/P3: rule 14 requires a dynamic write, including through snippets', async () => {
	for (const source of ['<a href="x&amp;y{#if p}z{/if}">', '<a href="page&amp;x=1{@const n = 1}">', '{#snippet s()}z{/snippet}<a href="x&amp;y{@render s()}">']) {
		assert.deepStrictEqual((await lint(source)).filter(d => d.severity === 'error'), [])
		assert.ok((await render(source)).includes('&amp;'))
	}
	for (const source of ['<a href="x&amp;y{ u }">', '{#snippet s(v)}{ v }{/snippet}<a href="x&amp;y{@render s(u)}">']) {
		await assert.rejects(galley(source), { message: /G3015/ })
		assert.strictEqual((await lint(source)).some(d => d.code === 'G3015'), true)
	}
})

test('G-40/P3: settled metadata URLs keep static ampersands before writes', async () => {
	for (const prefix of ['/x?a=1&amp;b=', 'https://example.org/?a=1&amp;b=']) {
		const source = `<link href="${prefix}{ v }">`
		assert.deepStrictEqual(await lint(source), [])
		assert.strictEqual(await render(source, { v: 'z' }), `<link href="${prefix}z">`)
	}
})

test('G-40/P3: lint and compile agree on generated global names', async () => {
	for (const source of ['{@const String = 1}', "{#snippet Object()}x{/snippet}{@js}return ''{@js}", '{#if p}{@const Array = 1}{/if}', '{@partial p.sort}']) {
		const options = { allowCode: true, includes: { import: async () => '{@const TypeError = 1}' } }
		await assert.rejects(galley(source, options), { message: /G3007/ })
		assert.strictEqual((await lint(source, options)).some(d => d.code === 'G3007'), true)
	}
})
