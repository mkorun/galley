import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { lint } from '../index.ts'

const render = async (source: string, data: object = {}, options = {}) => (await galley(source, options)).render(data)

test('B6: several positional expressions preserve commas, filters and parameter order', async () => {
	assert.strictEqual(await render('{#snippet card(article, featured)}{ article }{ featured }{/snippet}{@render card(b, 3)}', { b: 'B' }), 'B3')
	assert.strictEqual(await render('{#snippet s(a, b, c)}{ a };{ b };{ c }{/snippet}{@render s("a,b", value | replace(",", ";"), (flag | oneOf(true)))}', { value: 'x,y', flag: true }), 'a,b;x;y;true')
	assert.strictEqual(await render('{#each xs as x}{#snippet s(a, b)}{ a }{ b }{/snippet}{@render s(isFirst, isLast)}{/each}', { xs: [1, 2] }), 'truefalsefalsetrue')
})

test('B6: render arity is exact in both directions and resolves lexical declarations', async () => {
	for (const [params, args, expected, actual] of [['x', '', 1, 0], ['', 'value', 0, 1], ['x, y', 'value', 2, 1], ['x', 'value, value', 1, 2]] as const) {
		const source = `{#snippet s(${params})}fixed{/snippet}{@render s(${args})}`
		const diagnostic = (await lint(source))[0]!
		assert.partialDeepStrictEqual(diagnostic, { code: 'G3020', severity: 'error', message: `Snippet s takes ${expected} argument${expected === 1 ? '' : 's'}, {@render} passes ${actual}` })
		assert.strictEqual(diagnostic.span.start, source.indexOf('{@render'))
		await assert.rejects(galley(source), { message: /G3020/ })
	}
	assert.strictEqual(await render('{#snippet s(x)}{ x }{/snippet}{#if true}{#snippet s(x, y)}{ x }{ y }{/snippet}{@render s(1, 2)}{/if}{@render s(3)}'), '123')
	assert.strictEqual(await render('{#snippet s(x)}[{ x }]{/snippet}{@render s(undefined)}'), '[]')
})

test('B6: every parameter is a distinct valid binding and owns its body scope', async () => {
	for (const params of ['x, x', 'x,', ',x', 'x, bad-name', 'x = 1', '...x']) await assert.rejects(galley(`{#snippet s(${params})}x{/snippet}`), { message: /G2222/ })
	for (const name of ['await', 'Array', 'undefined']) await assert.rejects(galley(`{#snippet s(x, ${name})}x{/snippet}`), { message: /G3007/ })
	await assert.rejects(galley('{#snippet s(x, y)}{@const y = 1}{/snippet}'), { message: /G3021/ })
	assert.strictEqual(await render('{#snippet s(x, y)}{#if true}{@const y = 3}{ y }{/if}{ y }{/snippet}{@render s(1, 2)}'), '32')
	for (const args of ['a,', ',a', 'a,,b']) await assert.rejects(galley(`{#snippet s(x, y)}x{/snippet}{@render s(${args})}`), { message: /Empty argument/ })
})

test('B6: JS forwards every parameter and checks argument counts at runtime', async () => {
	const options = { allowCode: true }
	assert.strictEqual(await render("{#snippet s(a, b)}[{ a }][{ b }]{/snippet}{@js}return s('a', 'b'){@js}", {}, options), '[a][b]')
	assert.strictEqual(await render("{#snippet s()}fixed{/snippet}{@js}return s(){@js}", {}, options), 'fixed')
	for (const [params, args, expected, actual] of [['a, b', "'a'", 2, 1], ['a', '', 1, 0], ['', "'a'", 0, 1], ['a', "'a', 'b'", 1, 2]] as const) {
		const error = await render(`{#snippet s(${params})}fixed{/snippet}{@js}return s(${args}){@js}`, {}, options).catch(error => error)
		assert.ok(error instanceof TypeError)
		assert.strictEqual(error.message, `Snippet s takes ${expected} argument${expected === 1 ? '' : 's'}, JavaScript passes ${actual}`)
	}
})

test('B6: hidden URL and metadata parameters remain after the complete author list', async () => {
	const snippet = '{#snippet s(a, b)}{ a }{ b }{/snippet}'
	assert.strictEqual(await render(snippet + '<a href="{@render s(a, b)}">', { a: 'https:', b: '//example.org' }), '<a href="https://example.org">')
	await assert.rejects(render(snippet + '<a href="{@render s(a, b)}">', { a: 'java', b: 'script:x' }), { message: /G5001/ })
	assert.strictEqual(await render(snippet + '<meta content="{@render s(a, b)}">', { a: '', b: '' }), '')
	assert.strictEqual(await render(snippet + '<meta content="{@render s(a, b)}">', { a: '', b: 'x' }), '<meta content="x">')
	const js = snippet + '<a href="https://example.org/{@js}s("java", "script:x"); return "ok"{@js}">'
	assert.strictEqual(await render(js, {}, { allowCode: true }), '<a href="https://example.org/ok">')
	assert.strictEqual(await render('{#snippet empty()}fixed{/snippet}<a href="/{@render empty()}">'), '<a href="/fixed">')
})

test('B6: partial snippet libraries suppress only their unused warnings and retain argument places', async () => {
	const options = { includes: { import: async () => '{#snippet card(a, b)}{ a }{ b }{/snippet}{#snippet badge()}B{/snippet}' } }
	const source = '{@partial library.sort}{@render card("A", "B")}'
	assert.deepStrictEqual(await lint(source, options), [])
	assert.strictEqual(await render(source, {}, options), 'AB')
	assert.deepStrictEqual((await lint(source + '{#snippet unused()}U{/snippet}', options)).map(item => item.code), ['G3006'])
	await assert.rejects(galley('{@partial library.sort}{@render card("A")}', options), { message: /G3020/ })
	const bad = '{#snippet s(a, b)}{ a }{ b }{/snippet}{@render s(x, s | missing)}'
	const diagnostic = (await lint(bad))[0]!
	assert.strictEqual(diagnostic.code, 'G3001')
	assert.strictEqual(diagnostic.span.start, bad.indexOf('missing'))
})


test('B6: nested filter argument failures retain their exact original offsets', async () => {
	const source = '{#snippet s(a, b)}{ a }{ b }{/snippet}{@render s(x, x | oneOf(y | missing))}'
	const diagnostic = (await lint(source))[0]!
	assert.strictEqual(diagnostic.code, 'G3001')
	assert.strictEqual(diagnostic.span.start, source.indexOf('missing'))
})


test('B6: every identifier character is accepted in snippet names and parameters', async () => {
	for (const char of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_0123456789') {
		const names = ['name' + char, ...(/[0-9]/.test(char) ? [] : [char + 'name'])]
		for (const name of names) {
			assert.strictEqual(await render(`{#snippet ${name}(${name}, other)}{ ${name} }{ other }{/snippet}{@render ${name}(1, 2)}`), '12')
		}
	}
})

test('B6: recursive calls and zero-parameter dynamic snippets preserve hidden arguments', async () => {
	assert.strictEqual(await render('{#snippet s(x, y)}{ y }{#if x}{@render s(false, "B")}{/if}{/snippet}{@render s(true, "A")}'), 'AB')
	const source = '{#snippet s()}{ value }{/snippet}<a href="{@render s()}">'
	assert.strictEqual(await render(source, { value: '/ok' }), '<a href="/ok">')
	await assert.rejects(render(source, { value: 'javascript:x' }), { message: /G5001/ })
})


test('B6: malformed snippet declarations and calls retain their structural diagnostic codes', async () => {
	for (const [source, code] of [
		['{@render (value)}', 'G2106'],
		['{@render s(value) trailing}', 'G2106'],
		['{@render s(value}', 'G2106'],
		['{@render bad-name(value)}', 'G2107'],
		['{@render 1s()}', 'G2107'],
		['{#snippet (x)}x{/snippet}', 'G2220'],
		['{#snippet s(x) trailing}x{/snippet}', 'G2220'],
		['{#snippet s(x}x{/snippet}', 'G2220'],
		['{#snippet bad-name(x)}x{/snippet}', 'G2221'],
		['{#snippet 1s()}x{/snippet}', 'G2221'],
	]) {
		assert.strictEqual((await lint(source!))[0]?.code, code, source)
		await assert.rejects(galley(source!), { message: new RegExp(RegExp.escape(code!)) })
	}
})
