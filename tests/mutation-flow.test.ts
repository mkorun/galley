import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { lint } from '../index.ts'
import { render } from './helpers.ts'

test('G-40: single-quoted suffixes stop forbidden schemes', async () => {
	await assert.rejects(render("<a href='{ u }:alert(1)'>", { u: 'javascript' }), { message: /G5001/ })
})

test('G-40: writes propagate through three snippet levels to a second caller', async () => {
	const declarations = '{#snippet a(v)}{ v }{/snippet}{#snippet b(v)}{@render a(v)}{/snippet}{#snippet c(v)}{@render b(v)}{/snippet}'
	await assert.rejects(render(declarations + '<a href="{@render c(x)}"><a href="{@render c(u)}:alert(1)">', { x: '/ok', u: 'javascript' }), { message: /G5001/ })
	await assert.rejects(galley(declarations + '<a href="{@render c(x)}"><a href="ftp://{@render c(u)}">'), { message: /G3015/ })
})

test('G-40: removable metadata at the start of a snippet owns its indentation', async () => {
	const source = '{#snippet s()}<meta content="{ a }"><p>kept</p>{/snippet}    {@render s()}'
	assert.strictEqual(await render(source, { a: '' }), '    <p>kept</p>')
})


test('G-40: cached conditional and loop writes propagate to every caller', async () => {
	for (const body of ['{#if p}{ v }{/if}', '{#each xs as x}{ x }{/each}']) {
		await assert.rejects(galley(`{#snippet s(v)}${body}{/snippet}<a href="{@render s(x)}"><a href="ftp://{@render s(u)}">`), { message: /G3015/ })
	}
})

test('G-40: a template boundary clears the previous attribute in diagnostics', async () => {
	await assert.rejects(galley('<a hidden{@const n = 1}href="x">'), { message: /tag\(a;/ })
})

test('G-40: literal metadata after an empty write keeps its tag', async () => {
	assert.strictEqual(await render('<meta content="{ a }x">', { a: '' }), '<meta content="x">')
})

test('G-40: snippets own the pending metadata newline flag', async () => {
	const source = 'x{#snippet s()}\n<p>x</p>{/snippet}<meta content="{ a }">{@render s()}'
	assert.strictEqual(await render(source, { a: '' }), 'x\n<p>x</p>')
})

test('G-40: an unmatched JS delimiter is a malformed tag', async () => {
	await assert.rejects(render('a{@js}missing'), { message: /G3019/ })
	assert.strictEqual(await render('a\\{@js}missing'), 'a{@js}missing')
})
