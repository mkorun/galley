import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render } from './helpers.ts'

describe('Filter/Pipes — { value | filter }', () => {
	test('unknown filter names the misspelled filter', async () => {
		await assert.rejects(render('{ value | slugfiy }', { value: 'Hello' }), { message: /slugfiy/ })
	})

	test('upper', async () => {
		assert.strictEqual(await render('{ title | upper }', { title: 'hello' }), 'HELLO')
	})

	test('lower', async () => {
		assert.strictEqual(await render('{ title | lower }', { title: 'HELLO' }), 'hello')
	})

	test('capitalize', async () => {
		assert.strictEqual(await render('{ title | capitalize }', { title: 'hello world' }), 'Hello world')
	})

	test('trim', async () => {
		assert.strictEqual(await render('{ title | trim }', { title: '  hello  ' }), 'hello')
	})

	test('truncate', async () => {
		assert.strictEqual(await render('{ title | truncate(5) }', { title: 'hello world' }), 'hello…')
	})

	test('truncate with custom suffix', async () => {
		assert.strictEqual(await render("{ title | truncate(5, '...') }", { title: 'hello world' }), 'hello...')
	})

	test('truncate — string shorter than limit unchanged', async () => {
		assert.strictEqual(await render('{ title | truncate(20) }', { title: 'short' }), 'short')
	})

	test('replace', async () => {
		assert.strictEqual(await render("{ title | replace('o', '0') }", { title: 'foo' }), 'f00')
	})

	test('pipe character inside string literal is not a pipe separator', async () => {
		assert.strictEqual(await render("{ title | replace('|', '-') }", { title: 'a|b' }), 'a-b')
		assert.strictEqual(await render('{ title | replace("|", "-") }', { title: 'a|b' }), 'a-b')
	})

	test('escaped quote inside string literal does not break pipe parsing', async () => {
		assert.strictEqual(await render(`{ title | replace("'s", '') }`, { title: "it's" }), 'it')
	})

	test('auto-escape applies after pipes — { } always escapes', async () => {
		assert.strictEqual(await render('{ title | upper }', { title: '<b>hello</b>' }), '&lt;B&gt;HELLO&lt;/B&gt;')
	})

	test('striptags', async () => {
		assert.strictEqual(await render('{ content | striptags }', { content: '<p>Hello <b>world</b></p>' }), 'Hello world')
	})

	test('slugify', async () => {
		assert.strictEqual(await render('{ title | slugify }', { title: 'Héllo Wörld!' }), 'hello-world')
	})

	test('join array', async () => {
		assert.strictEqual(await render('{ tags | join }', { tags: ['a', 'b', 'c'] }), 'a, b, c')
	})

	test('join with custom separator', async () => {
		assert.strictEqual(await render("{ tags | join(' / ') }", { tags: ['a', 'b'] }), 'a / b')
	})

	test('first', async () => {
		assert.strictEqual(await render('{ items | first }', { items: ['x', 'y'] }), 'x')
	})

	test('last', async () => {
		assert.strictEqual(await render('{ items | last }', { items: ['x', 'y'] }), 'y')
	})

	test('length of array', async () => {
		assert.strictEqual(await render('{ items | length }', { items: [1, 2, 3] }), '3')
	})

	test('chained pipes', async () => {
		assert.strictEqual(await render('{ title | truncate(5) | upper }', { title: 'hello world' }), 'HELLO…')
	})

	test('pipe with ?? fallback', async () => {
		assert.strictEqual(await render("{ missing ?? 'default' | upper }", {}), 'DEFAULT')
	})

	test('pipe in loop', async () => {
		assert.strictEqual(await render('{#each tags as tag}{ tag | upper } {/each}', { tags: ['a', 'b'] }), 'A B ')
	})

	test('scope path as pipe argument', async () => {
		// truncate(n) where n comes from context data, not a literal
		assert.strictEqual(await render('{ title | truncate(limit) }', { title: 'hello world', limit: 5 }), 'hello…')
	})

	test('nested scope path as pipe argument', async () => {
		assert.ok((await render("{ d | dateFormat(meta.lang) }", { d: '2024-01-15', meta: { lang: 'en' } })).includes('2024'))
	})

	describe('isoDate', () => {
		test('date string → ISO timestamp', async () => {
			const result = await render('{ d | isoDate }', { d: '2024-01-15' })
			assert.match(result, /^2024-01-15T/)
		})

		test('empty string → empty string', async () => {
			assert.strictEqual(await render('{ d | isoDate }', { d: '' }), '')
		})

		test('undefined → empty (via ??)', async () => {
			assert.strictEqual(await render("{ d ?? '' | isoDate }", {}), '')
		})
	})

	describe('dateFormat', () => {
		test('locale mode: de-DE → long format', async () => {
			const result = await render("{ d | dateFormat('de-DE') }", { d: '2024-01-15' })
			// Should contain the year and be a human-readable string
			assert.ok(result.includes('2024'))
			assert.ok(result.length > 10)
		})

		test('pattern mode: yyyy-MM-dd', async () => {
			assert.strictEqual(await render("{ d | dateFormat('yyyy-MM-dd') }", { d: '2024-01-15' }), '2024-01-15')
		})

		test('pattern mode: dd.MM.yyyy', async () => {
			assert.strictEqual(await render("{ d | dateFormat('dd.MM.yyyy') }", { d: '2024-03-07' }), '07.03.2024')
		})

		test('pattern with repeated token yyyy-MM-dd (yyyy)', async () => {
			assert.strictEqual(await render("{ d | dateFormat('yyyy-MM-dd (yyyy)') }", { d: '2024-03-07' }), '2024-03-07 (2024)')
		})

		test('empty string passthrough', async () => {
			assert.strictEqual(await render("{ d | dateFormat('yyyy-MM-dd') }", { d: '' }), '')
		})
	})

	describe('dateShort', () => {
		test('day + long month, locale-aware', async () => {
			assert.strictEqual(await render("{ d | dateShort('en-US') }", { d: '2024-07-11' }), 'July 11')
			assert.strictEqual(await render("{ d | dateShort('de') }", { d: '2024-07-11' }), '11. Juli')
		})

		test('empty string passthrough', async () => {
			assert.strictEqual(await render("{ d | dateShort('en-US') }", { d: '' }), '')
		})
	})

	describe('dateDay', () => {
		test('day of month as string', async () => {
			assert.strictEqual(await render('{ d | dateDay }', { d: '2024-07-11' }), '11')
		})

		test('empty string passthrough', async () => {
			assert.strictEqual(await render('{ d | dateDay }', { d: '' }), '')
		})
	})

	describe('dateMonthShort', () => {
		test('short month name without trailing period', async () => {
			assert.strictEqual(await render("{ d | dateMonthShort('en-US') }", { d: '2024-07-11' }), 'Jul')
			assert.doesNotMatch(await render("{ d | dateMonthShort('de') }", { d: '2024-09-11' }), /\.$/)
		})

		test('empty string passthrough', async () => {
			assert.strictEqual(await render("{ d | dateMonthShort('en-US') }", { d: '' }), '')
		})
	})

})
