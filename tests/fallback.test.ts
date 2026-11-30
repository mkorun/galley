import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render } from './helpers.ts'

describe('?? fallback operator', () => {

	test('missing key uses fallback string', async () => {
		assert.strictEqual(await render("{ title ?? 'Untitled' }", {}), 'Untitled')
	})

	test('present key ignores fallback', async () => {
		assert.strictEqual(await render("{ title ?? 'Untitled' }", { title: 'Hello' }), 'Hello')
	})

	test('null value uses fallback', async () => {
		assert.strictEqual(await render("{ title ?? 'none' }", { title: null }), 'none')
	})

	test('undefined value uses fallback', async () => {
		assert.strictEqual(await render("{ title ?? 'none' }", { title: undefined }), 'none')
	})

	test('0 is NOT nullish — renders "0"', async () => {
		assert.strictEqual(await render("{ count ?? 'none' }", { count: 0 }), '0')
	})

	test('false is NOT nullish — renders "false"', async () => {
		assert.strictEqual(await render("{ flag ?? 'none' }", { flag: false }), 'false')
	})

	test('empty string is NOT nullish — renders ""', async () => {
		assert.strictEqual(await render("{ label ?? 'none' }", { label: '' }), '')
	})

	test('numeric fallback', async () => {
		assert.strictEqual(await render('{ count ?? 42 }', {}), '42')
	})

	test('nested path missing — fallback used', async () => {
		assert.strictEqual(await render("{ meta.title ?? 'No title' }", {}), 'No title')
	})

	test('nested path present — value used', async () => {
		assert.strictEqual(await render("{ meta.title ?? 'No title' }", { meta: { title: 'Yes' } }), 'Yes')
	})

	test('fallback escapes HTML', async () => {
		assert.strictEqual(await render("{ missing ?? '<b>bold</b>' }", {}), '&lt;b&gt;bold&lt;/b&gt;')
	})

	test('fallback combined with pipe', async () => {
		assert.strictEqual(await render("{ missing ?? 'hello' | upper }", {}), 'HELLO')
	})

	test('double-quoted fallback string', async () => {
		assert.strictEqual(await render('{ title ?? "Untitled" }', {}), 'Untitled')
	})

	test('single-quoted fallback string', async () => {
		assert.strictEqual(await render("{ title ?? 'Kein Titel' }", {}), 'Kein Titel')
	})

})

describe('{@raw} with ?? fallback', () => {

	test('uses value when present — raw output not escaped', async () => {
		assert.strictEqual(await render('{@raw markup ?? "<em>empty</em>"}', { markup: '<b>Hi</b>' }), '<b>Hi</b>')
	})

	test('uses fallback when value is undefined — raw output', async () => {
		assert.strictEqual(await render('{@raw markup ?? "<em>empty</em>"}', {}), '<em>empty</em>')
	})

	test('empty string fallback', async () => {
		assert.strictEqual(await render('{@raw html ?? ""}', {}), '')
	})

})
