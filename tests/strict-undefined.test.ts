import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { lint } from '../index.ts'

const filters = { text: (value: unknown) => value == null ? '' : String(value), vanish: () => undefined, second: (_: unknown, value: unknown) => value, keep: (value: unknown) => value }
const render = async (source: string, data: object = {}, options = {}) => (await galley(source, { filters, strictUndefined: true, ...options })).render(data)
const stops = async (source: string, expression: string, data: object = {}, options = {}) => {
	const template = await galley(source, { filters, strictUndefined: true, sourceId: 'strict.chase', ...options })
	const offset = source.indexOf(expression), before = source.slice(0, offset).split('\n')
	const message = `G5002: ${expression} is undefined at strict.chase:${before.length}:${before.at(-1)!.length + 1}`
	try { await template.render(data); throw new Error('Expected G5002') }
	catch (error) { assert.strictEqual((error as Error).message, message) }
}

test('B8: output, raw, collection and const check the whole value before coercion', async () => {
	for (const source of ['{ user.address.city }', '{@raw user.address.city}', '<a href="{ user.address.city }">link</a>', '{@const x = user.address.city}', '{@const x = user.address.city}{#if x}yes{/if}', '{#each user.address.city as x}{ x }{/each}']) {
		for (const data of [{}, { user: {} }, { user: { address: {} } }]) await stops('\n' + source, 'user.address.city', data)
		for (const options of [{}, { strictUndefined: false }]) assert.strictEqual(await (await galley(source, options)).render({}), source.startsWith('<a') ? '<a href="">link</a>' : '')
	}
	for (const value of [null, false, 0, '']) assert.strictEqual(await render('[{ value }][{@raw value}]{@const x = value}[{ x }]', { value }), value === null ? '[][][]' : `[${value}][${value}][${value}]`)
	for (const fallback of ['', '{:else}empty']) {
		const source = `{#each xs as x}{ x }${fallback}{/each}`
		await stops(source, 'xs')
		for (const xs of [null, [], {}]) assert.strictEqual(await render(source, { xs }), fallback ? 'empty' : '')
	}
	assert.strictEqual(await render("{ missing ?? 'd' }{ a || b }", { b: 'B' }), 'dB')
	assert.strictEqual(await render("{@const optional = missing ?? ''}{#if optional}yes{:else}no{/if}"), 'no')
})

test('B8: only the first filter input is checked; results and arguments belong to the filter', async () => {
	await stops('{ missing | upper }', 'missing')
	await stops('{ value | vanish }', 'value | vanish', { value: 'x' })
	await stops('{ value | vanish | upper }', 'value | vanish | upper', { value: 'x' })
	assert.strictEqual(await render('{ value | vanish | text }', { value: 'x' }), '')
	assert.strictEqual(await render('{ value | second(missing) | text }', { value: 'x' }), '')
	await stops('{ value | second(missing) }', 'value | second(missing)', { value: 'x' })
	await stops('{ value | second(missing | upper) }', 'missing', { value: 'x' })
	await stops('{@const live = missing | oneOf(1)}', 'missing')
	assert.strictEqual(await render("{@const live = missing ?? '' | oneOf(1)}{ live }"), 'false')
})

test('B8: conditions propagate leniency through every operand and nested filter argument', async () => {
	for (const condition of ['missing', '!missing', '!(missing | upper)', '(missing | upper) | text', 'missing || (other | upper)', '(missing | upper) === other', 'value | second(missing | upper)']) {
		assert.deepStrictEqual(await lint(`{#if ${condition}}yes{:else if ${condition}}yes{:else}no{/if}`, { filters, strictUndefined: true }), [])
		await render(`{#if ${condition}}yes{:else if ${condition}}yes{:else}no{/if}`, { value: 'x' })
	}
	await stops('{ a || (missing | upper) }', 'missing', { a: false })
	await stops('{@const live = !(missing | upper)}', 'missing')
	await stops('{@const live = (missing | upper) | text}', 'missing')
	await stops('{@raw (missing | upper) || value}', 'missing', { value: 'x' })
	for (const [expression, data, expected] of [['a || (missing | upper)', { a: 'A' }, 'A'], ['a && (missing | upper)', { a: false }, 'false'], ['a ?? (missing | upper)', { a: '' }, '']] as const) {
		assert.strictEqual(await render(`{ ${expression} }`, data), expected)
	}
})

test('B8: snippet arguments are checked at use, but a pipe in an argument is checked there', async () => {
	const declaration = '{#snippet s(x)}{#if x}yes{:else}no{/if}{/snippet}'
	assert.strictEqual(await render(declaration + '{@render s(missing)}'), 'no')
	await stops(declaration + '{@render s(missing | upper)}', 'missing')
	for (const body of ['{ x }', '{@const y = x}', '{#each x as y}{ y }{/each}', '{ x | upper }']) {
		const template = await galley(`{#snippet s(x)}${body}{/snippet}{@render s(missing)}`, { strictUndefined: true })
		assert.throws(() => template.render({}), { message: /G5002: x is undefined/ })
	}
})

test('B8: getters and proxies are read once in all four positions, also when undefined', async () => {
	for (const source of ['{ value }', '{@raw value}', '{@const x = value}', '{#each value as x}{ x }{/each}', '{#snippet s(x)}static{/snippet}{@render s(value | keep)}']) for (const value of [undefined, ['ok']]) {
		let reads = 0
		const data = new Proxy({ get value() { reads++; return value } }, { get(target, key, receiver) { return Reflect.get(target, key, receiver) } })
		if (value === undefined) await stops(source, 'value', data)
		else await render(source, data)
		assert.strictEqual(reads, 1)
	}
})

test('B8: source places survive partials, strip, async render and snippet specialization', async () => {
	const source = '\n<!-- removed -->\n<galley:config>ignored</galley:config>\n  { missing.path }'
	for (const allowCode of [false, true]) for (const strip of [false, true]) await stops(source, 'missing.path', {}, { allowCode, strip })
	const template = await galley('{@partial p.sort}', { strictUndefined: true, strip: true, includes: { basedir: 'parts', import: async () => '\n{ missing.path }' } })
	assert.throws(() => template.render({}), { message: /G5002: missing\.path is undefined at parts\/p\.sort:2:3/ })
	const off = await galley('{ value }', { debug: true })
	assert.strictEqual(off.source, (await galley('{ value }', { debug: true, strictUndefined: false })).source)
	assert.ok(!off.source.includes('$$defined'))
})
