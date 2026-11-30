import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import galley, { GalleyDiagnosticError, lint } from '../index.ts'

// In-memory virtual filesystem — maps path → template source
const withFiles = (files: Record<string, string>) => ({
	import: (path: string) => {
		// Normalise path: strip leading "./" and "//"
		const key = path.replace(/^\.\//, '').replace(/\/\//g, '/')
		const src = files[key]
		if (src === undefined) return Promise.reject(new Error(`Partial not found: ${path}`))
		return Promise.resolve(src)
	},
	basedir: '.',
})

const render = async (
	template: string,
	data: object,
	files: Record<string, string> = {},
) => {
	const tpl = await galley(template, { includes: withFiles(files) })
	const result = tpl.render(data)
	if (result instanceof Promise) return result
	return result as string
}

describe('{@partial}', () => {
	test('a following error is reported against the parent source', async () => {
		await assert.rejects(render(
			'{@partial partials/_ok.sort}\n{#each broken}',
			{},
			{ 'partials/_ok.sort': 'ok' },
		), { message: /line 2/ })
	})

	test('inlines partial content', async () => {
		assert.strictEqual(await render(
			'before{@partial partials/_nav.sort}after',
			{},
			{ 'partials/_nav.sort': '<nav>menu</nav>' },
		), 'before<nav>menu</nav>after')
	})

	test('partial has access to template data', async () => {
		assert.strictEqual(await render(
			'{@partial partials/_title.sort}',
			{ title: 'Hello' },
			{ 'partials/_title.sort': '<h1>{ title }</h1>' },
		), '<h1>Hello</h1>')
	})

	test('partial has access to nested data', async () => {
		assert.strictEqual(await render(
			'{@partial partials/_lang.sort}',
			{ meta: { lang: 'de' } },
			{ 'partials/_lang.sort': '{ meta.lang }' },
		), 'de')
	})

	test('partial with conditional', async () => {
		const partial = '{#if isDraft}<span>draft</span>{/if}'
		const files = { 'partials/_badge.sort': partial }

		assert.strictEqual(await render('{@partial partials/_badge.sort}', { isDraft: true }, files), '<span>draft</span>')
		assert.strictEqual(await render('{@partial partials/_badge.sort}', { isDraft: false }, files), '')
	})

	test('partial with loop', async () => {
		assert.strictEqual(await render(
			'[{@partial partials/_list.sort}]',
			{ items: ['a', 'b', 'c'] },
			{ 'partials/_list.sort': '{#each items as item}{@raw item}{/each}' },
		), '[abc]')
	})

	test('multiple partials', async () => {
		assert.strictEqual(await render(
			'{@partial partials/_head.sort}{@partial partials/_foot.sort}',
			{},
			{ 'partials/_head.sort': '<head></head>', 'partials/_foot.sort': '<footer></footer>' },
		), '<head></head><footer></footer>')
	})

	test('partial shares scope with parent template', async () => {
		// Partials are compiled inline — they see the same data as the parent
		assert.strictEqual(await render(
			'{#each tags as tag}{@partial partials/_tag.sort}{/each}',
			{ tags: ['JS', 'TS'] },
			{ 'partials/_tag.sort': '<li>{ tag }</li>' },
		), '<li>JS</li><li>TS</li>')
	})

	test('partial nested inside another partial', async () => {
		assert.strictEqual(await render(
			'{@partial partials/_outer.sort}',
			{ text: 'hello' },
			{
				'partials/_outer.sort': '<div>{@partial partials/_inner.sort}</div>',
				'partials/_inner.sort': '<p>{ text }</p>',
			},
		), '<div><p>hello</p></div>')
	})

	test('unsafe traversal and absolute partial paths are rejected before import', async () => {
		let imports = 0
		const includes = { import: async () => { imports++; return 'secret' }, basedir: '/templates' }
		for (const path of ['../secret.sort', '/etc/passwd', 'C:\\secret.sort', 'C:relative.sort']) {
			await assert.rejects(galley(`{@partial ${path}}`, { includes }), { message: /unsafe partial path/i })
		}
		assert.strictEqual(imports, 0)
	})

	test('partial paths reject either quote before the resolver, without swallowing later template text', async () => {
		let imports = 0
		const includes = { import: async () => { imports++; return 'unexpected' } }
		for (const [source, path] of [
			["{@partial 'card.sort'}", "'card.sort'"], ['{@partial "card.sort"}', '"card.sort"'],
			["{@partial it's.sort}", "it's.sort"], ['{@partial a"b.sort}', 'a"b.sort'],
			["{@partial it's.sort}\n", "it's.sort"], ['{@partial a"b.sort}\n', 'a"b.sort'],
			["{@partial o'brien.sort}<p>it's</p>{@partial x.sort}", "o'brien.sort"],
			['{@partial o"brien.sort}<p>it"s</p>{@partial x.sort}', 'o"brien.sort'],
		]) {
			const error = await galley(source!, { includes }).catch(error => error)
			assert.ok(error instanceof GalleyDiagnosticError, source)
			assert.strictEqual(error.diagnostic.code, 'G2109', source)
			assert.strictEqual(error.diagnostic.message, `Unsafe partial path ${JSON.stringify(path)}`)
			assert.ok(error.diagnostic.help.includes("'"))
			assert.ok(error.diagnostic.help.includes('"'))
			assert.strictEqual(error.diagnostic.span.start, 0)
			assert.strictEqual(error.diagnostic.span.end, source!.indexOf('}') + 1)
			assert.deepStrictEqual(await lint(source!, { includes }), [error.diagnostic])
			assert.strictEqual(imports, 0)
		}
	})

	test('partial paths may contain spaces', async () => {
		const paths: string[] = []
		const includes = { basedir: 'templates', import: async (path: string) => { paths.push(path); return '<p>{ title }</p>' } }
		const source = '{@partial parts with spaces/card name.sort}'
		assert.strictEqual((await galley(source, { includes })).render({ title: 'ok' }), '<p>ok</p>')
		assert.deepStrictEqual(await lint(source, { includes }), [])
		assert.deepStrictEqual(paths, ['templates/parts with spaces/card name.sort', 'templates/parts with spaces/card name.sort'])
	})

})

// ── HTML comment stripping ────────────────────────────────────────────────────

describe('HTML comment stripping', () => {

	const noPartials = { import: () => Promise.resolve(''), basedir: '.' }

	const compile = async (template: string) => {
		const tpl = await galley(template, { includes: noPartials })
		const result = tpl.render({})
		if (result instanceof Promise) return result
		return result as string
	}

	test('comment on its own line is removed', async () => {
		assert.strictEqual(await compile('before\n<!-- comment -->\nafter'), 'before\nafter')
	})

	test('standalone comment on the first line is removed', async () => {
		assert.strictEqual(await compile('<!-- comment -->\nHello'), 'Hello')
	})

	test('comment with leading whitespace on its own line is removed', async () => {
		assert.strictEqual(await compile('before\n  <!-- indented comment -->\nafter'), 'before\nafter')
	})

	test('multiline comment block is removed', async () => {
		assert.strictEqual(await compile('before\n<!-- line 1\n     line 2 -->\nafter'), 'before\nafter')
	})

	test('inline comment (same line as content) is NOT removed', async () => {
		assert.strictEqual(await compile('text <!-- inline --> more'), 'text <!-- inline --> more')
	})

	test('comment at end of file with no trailing newline', async () => {
		assert.strictEqual(await compile('before\n<!-- eof comment -->'), 'before')
	})

	test('multiple standalone comments are all removed', async () => {
		assert.strictEqual(await compile('a\n<!-- one -->\nb\n<!-- two -->\nc'), 'a\nb\nc')
	})

	test('template without comments is unaffected', async () => {
		assert.strictEqual(await compile('<p>hello</p>'), '<p>hello</p>')
	})

})
