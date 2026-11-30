import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render } from './helpers.ts'

describe('escaped output — { expr }', () => {
	test('numeric dot segments are malformed tags', async () => {
		await assert.rejects(render('{ items.0.name }', { items: [{ name: 'x' }] }), { message: /G3019/ })
	})

	test('U+2028 and U+2029 in literal template text compile safely', async () => {
		assert.strictEqual(await render('a\u2028b\u2029c', {}), 'a\u2028b\u2029c')
	})

	test('simple path', async () => {
		assert.strictEqual(await render('{ title }', { title: 'Hello' }), 'Hello')
	})

	test('nested path', async () => {
		assert.strictEqual(await render('{ meta.title }', { meta: { title: 'Nested' } }), 'Nested')
	})

	test('HTML characters are escaped', async () => {
		assert.strictEqual(await render('{ title }', { title: '<b>Test & "quoted"</b>' }), '&lt;b&gt;Test &amp; &quot;quoted&quot;&lt;/b&gt;')
	})

	// 0.1.0 escaped only strings: an array or object from the data reached the HTML as it was
	test('arrays, objects and other values are escaped as their string form', async () => {
		const evil = '</title><script>alert(1)</script>'
		assert.strictEqual(await render('{ v }', { v: [evil, 'b'] }), '&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;,b')
		assert.strictEqual(await render('{ v }', { v: { toString: () => evil } }), '&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;')
		assert.ok(!(await render('{ v ?? "x" }', { v: [evil] })).includes('<script'))
		assert.ok(!(await render('{ v | first }', { v: [[evil]] })).includes('<script'))
		assert.strictEqual(await render('{ v }', { v: true }), 'true')
	})

	test('apostrophe is escaped', async () => {
		assert.strictEqual(await render("{ title }", { title: "it's" }), 'it&apos;s')
	})

	test('undefined path outputs empty string', async () => {
		assert.strictEqual(await render('{ meta.missing }', { meta: {} }), '')
	})

	test('null value outputs empty string', async () => {
		assert.strictEqual(await render('{ val }', { val: null }), '')
	})

	test('numeric value outputs as string', async () => {
		assert.strictEqual(await render('{ count }', { count: 42 }), '42')
	})

	test('?? fallback used when value is undefined', async () => {
		assert.strictEqual(await render("{ meta.title ?? 'Fallback' }", { meta: {} }), 'Fallback')
	})

	test('?? fallback not used when value is present', async () => {
		assert.strictEqual(await render("{ meta.title ?? 'Fallback' }", { meta: { title: 'Real' } }), 'Real')
	})

	test('bracket notation for keys with colon', async () => {
		assert.strictEqual(await render('{ meta.og:title }', { meta: { 'og:title': 'OG Title' } }), 'OG Title')
	})

	test('array index access', async () => {
		assert.strictEqual(await render('{ tags[0] }', { tags: ['first', 'second'] }), 'first')
	})

	test('expression in attribute', async () => {
		assert.strictEqual(await render('<a href="{ url }">link</a>', { url: '/path/' }), '<a href="/path/">link</a>')
	})

	test('CSS-like content requires escaped opening braces', async () => {
		await assert.rejects(render('<style>.btn {margin: 0}</style>'), { message: /G3019/ })
		assert.strictEqual(await render('<style>.btn \\{margin: 0}</style>'), '<style>.btn {margin: 0}</style>')
	})

	test('no-space variant also works', async () => {
		assert.strictEqual(await render('{title}', { title: 'NoSpace' }), 'NoSpace')
	})

	test('deeply nested path (a.b.c)', async () => {
		assert.strictEqual(await render('{ a.b.c }', { a: { b: { c: 'deep' } } }), 'deep')
	})

	test('deeply undefined path returns empty string', async () => {
		assert.strictEqual(await render('{ a.b.c }', {}), '')
	})

	test('property with hyphen (data-value) via bracket notation', async () => {
		assert.strictEqual(await render('{ meta.data-value }', { meta: { 'data-value': '42' } }), '42')
	})

	test('double spaces inside delimiters are trimmed', async () => {
		assert.strictEqual(await render('{  title  }', { title: 'Hello' }), 'Hello')
	})

	describe('individual HTML escape chars', () => {
		test('escapes &', async () => {
			assert.strictEqual(await render('{ val }', { val: 'a & b' }), 'a &amp; b')
		})

		test('escapes <', async () => {
			assert.strictEqual(await render('{ val }', { val: '<script>' }), '&lt;script&gt;')
		})

		test('escapes "', async () => {
			assert.strictEqual(await render('{ val }', { val: '"quoted"' }), '&quot;quoted&quot;')
		})
	})

})
