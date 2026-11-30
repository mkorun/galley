import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render } from './helpers.ts'

describe('{@raw}', () => {

	test('outputs unescaped HTML', async () => {
		assert.strictEqual(await render('{@raw markup}', { markup: '<p>Hello</p>' }), '<p>Hello</p>')
	})

	test('HTML is not double-escaped', async () => {
		assert.strictEqual(await render('{@raw markup}', { markup: '<b>bold</b>' }), '<b>bold</b>')
	})

	test('undefined outputs empty string', async () => {
		assert.strictEqual(await render('{@raw missing}'), '')
	})

	test('?? fallback', async () => {
		assert.strictEqual(await render("{@raw markup ?? '<em>none</em>'}", { }), '<em>none</em>')
	})

	test('nested path', async () => {
		assert.strictEqual(await render('{@raw article.html}', { article: { html: '<p>text</p>' } }), '<p>text</p>')
	})

	test('null outputs empty string', async () => {
		assert.strictEqual(await render('{@raw val}', { val: null }), '')
	})

	test('is distinct from { } escaped output', async () => {
		const data = { val: '<b>test</b>' }
		const escaped = await render('{ val }', data)
		const raw     = await render('{@raw val}', data)
		assert.strictEqual(escaped, '&lt;b&gt;test&lt;/b&gt;')
		assert.strictEqual(raw, '<b>test</b>')
	})

	test('{@raw} with present value — fallback ignored', async () => {
		assert.strictEqual(await render("{@raw markup ?? '<em>empty</em>'}", { markup: '<b>Hi</b>' }), '<b>Hi</b>')
	})

	test('{@raw} with absent value — fallback is raw HTML', async () => {
		assert.strictEqual(await render("{@raw markup ?? '<em>empty</em>'}", {}), '<em>empty</em>')
	})

})
