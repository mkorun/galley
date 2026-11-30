import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { lint } from '../index.ts'
import { render } from './helpers.ts'

test('G-36: literal scheme completions checkpoint attribute ends, including static snippets', async () => {
	for (const source of [
		'<a href="{ u }:alert(1)">', '<a href="{ u }:8080/">',
		'{#snippet a()}:alert(1){/snippet}<a href="{ u }{@render a()}">',
		'{#snippet a()}:alert(1){/snippet}<a href="{ u }{@render a()}"><a href="{ v }{@render a()}">',
		'{#snippet a()}:alert(1){/snippet}{#snippet b()}{@render a()}{/snippet}<a href="{ u }{@render b()}">',
		'<a href="{ u }{#if p}:alert(1){/if}">',
	]) {
		await assert.rejects(render(source, { u: 'javascript', v: 'javascript', p: true }), { message: /G5001/ })
		assert.ok((await render(source, { u: 'https://example.org', v: 'https://example.org', p: true })).includes('https://example.org'))
	}
	for (const source of ['<a href="{ u }/x">', '<a href="{ u }/x:y">', '<a href="{ u }?x:y">', '<a href="{ u }#x:y">', '<a href="https://{ host }">']) {
		const template = await galley(source, { debug: true })
		assert.strictEqual(template.source?.match(/\.check\(/g)?.length ?? 0, source.includes('{ u }') ? 2 : 0)
	}
	const suffix = await galley('<a href="{ u }:x">', { debug: true })
	assert.strictEqual(suffix.source?.match(/\.check\(/g)?.length, 2)
})



test('G-34/G-36: static-only snippets stay static; actual writes propagate through calls and cycles', async () => {
	assert.strictEqual(await render('{#snippet a()}ftp://x{/snippet}{#snippet b()}{@render a()}{/snippet}<a href="{@render b()}">'), '<a href="ftp://x">')
	assert.strictEqual(await render('{#snippet a()}x{/snippet}<a href="ftp://{@render a()}">'), '<a href="ftp://x">')
	for (const body of ['{#if p}{ v }{/if}', '{#each xs as x}{ x }{/each}', '{@js}return "x"{@js}']) {
		await assert.rejects(galley(`{#snippet a()}${body}{/snippet}{#snippet b()}{@render a()}{/snippet}<a href="ftp://{@render b()}">`, { allowCode: true }), { message: /G3015/ })
	}
	const recursive = '{#snippet a(v)}{#if v.next}{@render b(v.next)}{/if}{/snippet}{#snippet b(v)}{ v.x }{#if v.next}{@render a(v.next)}{/if}{/snippet}<a href="ftp://{@render a(u)}">'
	await assert.rejects(galley(recursive), { message: /G3015/ })
})

test('G-32/G-36: cached suffix and write summaries apply to every caller value', async () => {
	const suffix = '{#snippet s()}:alert(1){/snippet}<a href="{ u }{@render s()}"><a href="{ v }{@render s()}">'
	await assert.rejects(render(suffix, { u: 'https://example.org', v: 'javascript' }), { message: /G5001/ })
	for (const body of ['{ v }', '{@js}return "x"{@js}']) {
		const declarations = `{#snippet s(v)}${body}{/snippet}{#snippet outer(v)}{@render s(v)}{/snippet}`
		for (const name of ['s', 'outer']) await assert.rejects(galley(declarations + `<a href="{@render ${name}(u)}"><a href="ftp://{@render ${name}(u)}">`, { allowCode: true }), { message: /G3015/ })
	}
	for (const source of ['<a href="{ u }:{@const n = 1}">', '{#snippet colon()}:{/snippet}<a href="{ u }{@render colon()}">']) await assert.rejects(render(source, { u: 'javascript' }), { message: /G5001/ })
	const allowed = '{#snippet s(v)}{ v }{/snippet}<a href="{@render s(u)}ps:">'
	assert.strictEqual(await render(allowed, { u: 'htt' }), '<a href="https:">')
	for (const source of ['<a href="{ u }">after:x', '{#snippet s(v)}{ v.x }{#if v.next}{@render s(v.next)}{/if}{/snippet}<a href="{@render s(u)}">']) {
		const template = await galley(source, { debug: true })
		assert.strictEqual(template.source?.includes('$$url.check(true);'), false)
	}
})
