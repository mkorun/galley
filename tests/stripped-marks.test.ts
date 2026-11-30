import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render } from './helpers.ts'

// The marks of stripEmptyMeta leave the text after the check of URL attributes: a value must not bring them along.
describe('a value with the marks of stripEmptyMeta', () => {
	const open = '\uE000galley-meta\uE001', close = '\uE002galley-meta\uE003'
	const meta = '<meta name="description" content="{ d }">'

	test('passes no URL through the check, into either kind of value', async () => {
		for (const u of [`java${open}script:alert(1)`, `java${close}script:alert(1)`, `/${open}/evil.example`]) {
			for (const output of ['{ u }', '{@raw u}']) {
				const html = await render(`${meta}<a href="${output}">x</a>`, { d: 'd', u })
				assert.ok(!html.includes('href="javascript:'))
				assert.ok(!html.includes('href="//'))
			}
		}
	})

	test('stays the same text for a browser', async () => {
		assert.strictEqual(await render('<p>{ v }</p>', { v: 'a\uE000b' }), '<p>a\uE000b</p>')
		assert.strictEqual(await render('<p>{@raw v}</p>', { v: 'a\uE003b' }), '<p>a\uE003b</p>')
	})

	test('leaves a meta element without a value to be removed, as before', async () => {
		assert.strictEqual(await render(meta, { d: '' }), '')
		assert.strictEqual(await render(meta, { d: 'x' }), '<meta name="description" content="x">')
	})
})

describe('a snippet rendered into the target of stripEmptyMeta', () => {
	const tags = [['<meta name="d" content="', '">'], ['<link rel="x" href="', '">']] as const

	test('marks the tag only through the dynamic values the snippet writes when it runs', async () => {
		const kept = [
			['{#snippet s()}{/snippet}', '{@render s()}', {}, ''],
			['{#snippet s()}x{/snippet}', '{@render s()}', {}, 'x'],
			['{#snippet s()}{#if p}x{/if}{/snippet}', '{@render s()}', { p: false }, ''],
			['{#snippet s(v)}{#each v as x}y{/each}{/snippet}', '{@render s(v)}', { v: [] }, ''],
			['{#snippet inner()}{/snippet}{#snippet s()}{@render inner()}{/snippet}', '{@render s()}', {}, ''],
			['{#snippet inner()}{#if p}x{/if}{/snippet}{#snippet s()}{@render inner()}{/snippet}', '{@render s()}{@render inner()}', { p: false }, ''],
			['{#snippet s(v)}{#if v}{ v }{/if}{/snippet}', '{@render s(v)}', { v: '' }, ''],
			['{#snippet inner(v)}{ v }{/snippet}{#snippet s(v)}{#if v}{@render inner(v)}{/if}{/snippet}', '{@render s(v)}', { v: '' }, ''],
		] as const
		const removed = [
			['{#snippet s(v)}{ v }{/snippet}', '{@render s(v)}', { v: '' }],
			['{#snippet s(v)}{@raw v}{/snippet}', '{@render s(v)}', { v: '' }],
			['{#snippet s()}{/snippet}', '{@render s()}{ v }', { v: '' }],
			['{#snippet inner(v)}{ v }{/snippet}{#snippet s(v)}{@render inner(v)}{/snippet}', '{@render s(v)}', { v: '' }],
		] as const
		for (const [open, close] of tags) {
			for (const [declarations, value, data, written] of kept) assert.strictEqual(await render(`${declarations}${open}${value}${close}`, data), `${open}${written}${close}`)
			for (const [declarations, value, data] of removed) assert.strictEqual(await render(`${declarations}${open}${value}${close}`, data), '')
			// A snippet that does write keeps the tag when the value is not empty.
			assert.strictEqual(await render(`{#snippet s(v)}{ v }{/snippet}${open}{@render s(v)}${close}`, { v: 'x' }), `${open}x${close}`)
		}
	})

	test('a snippet decides as its body written in place does', async () => {
		const bodies = ['{#if v}{ v }{/if}', '{ v }', '{@raw v}', '{#if p}x{/if}', 'x', '', '{#if p}{ v }{/if}{ v }', '{#each l as i}{ i }{/each}']
		for (const [open, close] of tags) for (const body of bodies) for (const data of [{ v: '', p: false, l: [] }, { v: '', p: true, l: [''] }, { v: 'x', p: true, l: ['y'] }]) {
			const inPlace = await render(`${open}${body}${close}`, data)
			assert.strictEqual(await render(`{#snippet s()}${body}{/snippet}${open}{@render s()}${close}`, data), inPlace)
			assert.strictEqual(await render(`{#snippet inner()}${body}{/snippet}{#snippet s()}{@render inner()}{/snippet}${open}{@render s()}${close}`, data), inPlace)
		}
		// Side by side, the case 0.5.0 and the first fix removed: an empty value behind {#if} keeps the tag either way.
		for (const [open, close] of tags) {
			assert.strictEqual(await render(`${open}{#if v}{ v }{/if}${close}`, { v: '' }), `${open}${close}`)
			assert.strictEqual(await render(`{#snippet s(v)}{#if v}{ v }{/if}{/snippet}${open}{@render s(v)}${close}`, { v: '' }), `${open}${close}`)
		}
	})

	test('one snippet variant marks each tag it is rendered into by itself', async () => {
		const source = '{#snippet w(v)}{ v }{/snippet}<meta content="{@render w(a)}">\n<meta content="{@render w(b)}">\n<link href="{@render w(b)}">\n<link href="{@render w(a)}">'
		assert.strictEqual(await render(source, { a: 'x', b: '' }), '<meta content="x">\n<link href="x">')
	})

	test('the same snippet keeps a separate decision in each tag', async () => {
		const source = '{#snippet e()}{/snippet}{#snippet w(v)}{ v }{/snippet}<meta content="{@render e()}">\n<meta content="{@render w(v)}">\n<link href="{@render e()}">'
		assert.strictEqual(await render(source, { v: '' }), '<meta content="">\n<link href="">')
	})
})

describe('what a template may not do to the generated code', () => {
	test('a scripted snippet or a constant may not take a global the generated code reads', async () => {
		for (const name of ['String', 'Object', 'Array', 'TypeError', 'undefined']) {
			await assert.rejects(render(`{#snippet ${name}(x)}{/snippet}{@js}return ''{@js}`, {}, { allowCode: true }), { message: /cannot be bound by the generated code/ })
			await assert.rejects(render(`{@const ${name} = 1}`), { message: /cannot be bound by the generated code/ })
		}
	})

	test('a value whose toString is no function writes as an object, and stops no render', async () => {
		assert.strictEqual(await render('<p>{ v }</p>', { v: { toString: 1 } }), '<p>[object Object]</p>')
		assert.strictEqual(await render('<p>{@raw v}</p>', { v: { toString: 1 } }), '<p>[object Object]</p>')
	})
})

describe('a partial that includes itself', () => {
	test('stops with the chain, directly and through another', async () => {
		const files: Record<string, string> = { './a.sort': 'x{@partial a.sort}', './b.sort': '{@partial c.sort}', './c.sort': '{@partial b.sort}' }
		const includes = { import: (path: string) => Promise.resolve(files[path] ?? ''), basedir: '.' }
		await assert.rejects(render('{@partial a.sort}', {}, { includes }), { message: /includes itself/ })
		await assert.rejects(render('{@partial b.sort}', {}, { includes }), { message: /b\.sort.*c\.sort.*b\.sort/ })
	})

	test('a partial used twice side by side is no cycle', async () => {
		const includes = { import: () => Promise.resolve('p'), basedir: '.' }
		assert.strictEqual(await render('{@partial a.sort}{@partial a.sort}', {}, { includes }), 'pp')
	})
})
