import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { GalleyDiagnosticError, lint, parse } from '../index.ts'
import type { SnippetNode, TextNode } from '../compiler/ast.ts'
import { readContexts } from '../compiler/context.ts'

const render = async (source: string, data: object = {}, options = {}) => (await galley(source, options)).render(data)
const errorAt = async (source: string, code: string, offset: number, options = {}) => {
	const error = await galley(source, { sourceId: 'reader.chase', ...options }).catch(error => error)
	assert.ok(error instanceof GalleyDiagnosticError, source)
	assert.strictEqual(error.diagnostic.code, code, source)
	assert.strictEqual(error.diagnostic.span.start, offset, source)
	assert.ok(error.message.includes('reader.chase:'))
	assert.strictEqual((await lint(source, options)).some(item => item.code === code), true)
	return error
}

test('B7a: every listed migration is always on', async () => {
	for (const source of ['<style>b{margin:0}</style>', '<script>var o={k:1}</script>', '<script>var n = "{ user-name }"</script>']) await errorAt(source, 'G3019', source.indexOf('{'))
	for (const source of ['[{ n-1 }]', '{ user-name }']) await errorAt(source, 'G3019', source.indexOf('{'))
	assert.strictEqual(await render('{ $.user-name }', { 'user-name': 'Ada' }), 'Ada')
	const script = '<script>var l = "{ lang }"</script>'
	await errorAt(script, 'G3018', script.indexOf('{ lang }'))
	const snippet = '{#snippet s(x)}{ x }{/snippet}<script>var l = "{@render s(lang)}"</script>'
	const error = await errorAt(snippet, 'G3018', snippet.indexOf('{ x }'))
	assert.ok(error.diagnostic.help.includes('Rendered by {@render s(lang)} at reader.chase:1:'))
})

test('B7a: first-name failures in every context keep their brace and original source location', async () => {
	for (const strip of [false, true]) {
		for (const body of ['{ user-name }', '<title>{ user-name }</title>', '<textarea>{ user-name }</textarea>', '<p title="{ user-name }">', "<p title='{ user-name }'>", 'x<!-- { user-name } -->', '<script>{ user-name }</script>{ user-name }', '<style>{ user-name }</style>{ user-name }']) {
			const source = '<galley:config>config</galley:config>\n<!-- removed -->\n\\{ ignored-name }\n' + body
			await errorAt(source, 'G3019', source.indexOf('{ user-name }'), { strip })
		}
		const escaped = '\\{ user-name }<title>\\{ user-name }</title><p title="\\{ user-name }">'
		assert.strictEqual(await render(escaped, {}, { strip }), escaped.replaceAll('\\{', '{'))
	}
})

test('B7a: later path names stay broad; every first path name is checked after the whole expression parses', async () => {
	const data = { 'user-name': [{ value: 'Ada' }], meta: { 'og:image': 'cover', 'a+b': 'plus', 'a-b': 'minus' }, key: 'og:image', values: { 'a-b': 'key' }, 'key-name': 'a-b' }
	assert.strictEqual(await render('{ meta.og:image } { meta.a+b } { meta.a-b } { values[$.key-name] }', data), 'cover plus minus key')
	for (const source of ['{ user-name || a }', '{ user-name | f }', '{ a || user-name }', '{ a | f(user-name) }', '{ values[key-name] }', '{ a ?? user+name }']) await errorAt(source, 'G3019', 0)
	for (const source of ['{ user-name + 1 }', '{ user-name || bad() }', '{ a | f(user-name, bad()) }', '{ n + 1 }', '{ user name }', '{ x.toString() }']) await errorAt(source, 'G3019', 0)
	for (const source of ['{#if user-name}x{/if}', '{@const c = user-name}', '{#each user-name as x}{ x }{/each}', '{@raw user-name}', '{#snippet s(x)}{ x }{/snippet}{@render s(user-name)}']) await assert.rejects(galley(source), GalleyDiagnosticError)
	assert.strictEqual(await render('{#if $.user-name}{@const c = $.user-name}{#each c as x}{ x.value }{/each}{/if}', data), 'Ada')
	await assert.rejects(galley('{#if !user-name}x{/if}'), { message: /G1007/ })
})

test('B7a: a first-name failure before a less-than operator names the brace fix', async () => {
	for (const operator of ['<', '<=']) for (const owner of ['p', 'svg><title', 'math><textarea']) {
		const source = `<${owner}>{ user-name ${operator} a }`
		const error = await errorAt(source, 'G3019', source.indexOf('{'))
		assert.ok(error.diagnostic.help.includes('Write \\{'))
		assert.ok(error.diagnostic.help.includes('$.'))
	}
})

test('brace diagnostics are produced directly by parsing, without source-object state', () => {
	const source = { id: 'braces.chase', text: '{ user-name }' }
	for (const input of [source, { ...source }]) assert.throws(() => parse(input), { message: /G3019/ })
})

test('B7a: script and style diagnostics explain how to keep a literal brace', async () => {
	for (const owner of ['script', 'style']) {
		const error = await errorAt(`<${owner}>{ value }</${owner}>`, 'G3018', owner.length + 2)
		assert.ok(error.diagnostic.help.includes('Write \\{ for a literal brace'))
		assert.strictEqual(await render(`<${owner}>\\{ value }</${owner}>`), `<${owner}>{ value }</${owner}>`)
	}
})

test('B7a: rule 17 follows each rendered variant; static, raw and JS content retain their contracts', async () => {
	for (const owner of ['script', 'style']) {
		for (const source of [`<${owner}>{ value }</${owner}>`, `{#each xs as x}{:else}<${owner}>{ value }</${owner}>{/each}`, `{#snippet s(x)}{ x }{/snippet}<p>{@render s(value)}</p><${owner}>{@render s(value)}</${owner}>`]) await errorAt(source, 'G3018', source.includes('{ x }') ? source.indexOf('{ x }') : source.indexOf('{ value }'))
		const source = `{#snippet s()}(\\{k:1}){/snippet}{#snippet r(x)}{@raw x}{/snippet}<${owner}>{@render s()}{@render r(value)}</${owner}>`
		assert.strictEqual(await render(source, { value: 'RAW' }), `<${owner}>({k:1})RAW</${owner}>`)
		assert.strictEqual(await render(`<${owner}>{@js}return 'JS'{@js}</${owner}>`, {}, { allowCode: true }), `<${owner}>JS</${owner}>`)
		const braces = `{#snippet s()}{ user-name }{/snippet}<${owner}>{@render s()}</${owner}>`
		await errorAt(braces, 'G3019', braces.indexOf('{ user-name }'))
		await errorAt(braces + '<p>{@render s()}</p>', 'G3019', braces.indexOf('{ user-name }'))
	}
	const partial = '<script>{@partial p.sort}</script>'
	const error = await galley(partial, { includes: { import: async () => '{ value }' } }).catch(error => error)
	assert.strictEqual(error.diagnostic.code, 'G3018')
	assert.strictEqual(error.diagnostic.span.source.id, './p.sort')
})


test('B7a: specializing a snippet preserves unrelated failures', async () => {
	const source = '{#snippet s()}< 1{/snippet}{@render s()}'
	const ast = parse({ id: 'other', text: source })
	const snippet = ast.children[0] as SnippetNode
	const body = snippet.children[0] as TextNode
	for (const failure of [new Error('reader unavailable'), new GalleyDiagnosticError({ code: 'G3014', severity: 'error', message: 'other refusal', span: ast.span })]) {
		const fault = { ...body, get sourceSpans(): never { throw failure } }
		const input = { ...ast, children: [{ ...snippet, children: [fault] }, ...ast.children.slice(1)] }
		assert.throws(() => readContexts(input), error => error === failure)
	}
})

test('B7a: escaped literal braces need no source lookup during HTML reading', () => {
	const count = 400
	const ast = parse({ id: 'spans', text: '\\{ literal }'.repeat(count) })
	const body = ast.children[0] as TextNode
	let reads = 0
	const sourceSpans = body.sourceSpans!.map(part => new Proxy(part, {
		get(target, key) { if (key === 'start' || key === 'end') reads++; return Reflect.get(target, key) },
	}))
	readContexts({ ...ast, children: [{ ...body, sourceSpans }] })
	assert.strictEqual(reads, 0)
})

test('B7a: static snippet variants still distinguish foreign counts', async () => {
	const snippet = '{#snippet s()}<style><b></style>{/snippet}{@render s()}'
	assert.strictEqual(await render(snippet), '<style><b></style>')
	for (const foreign of ['svg', 'math']) await assert.rejects(galley(snippet + `<${foreign}>{@render s()}</${foreign}>`), { message: /G3013/ })
})
