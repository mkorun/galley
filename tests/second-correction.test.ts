import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { GalleyDiagnosticError, lint, lex } from '../index.ts'
import { render } from './helpers.ts'

test('G-32/P3: JS inside a partial marks visible snippets and keeps the lexer line flag', async () => {
	const options = { allowCode: true, includes: { import: async () => '{@js}return s(){@js}' } }
	assert.strictEqual(await render('{#snippet s()}OK{/snippet}{@partial js.sort}', {}, options), 'OK')
	const source = '{@js}return 1{@js}<!-- same line -->\n'
	assert.deepStrictEqual(lex({ id: 'js', text: source }).map(t => t.kind), ['js', 'text'])
	assert.strictEqual(await render(source, {}, { allowCode: true }), '1<!-- same line -->\n')
	assert.strictEqual(await render('<svg><title>x</title>{@raw x}</svg>', { x: '<path/>' }), '<svg><title>x</title><path/></svg>')
})

test('G-32/P3: rule 5 and 9 refusals point to the start tag, including a split start tag', async () => {
	for (const source of ['hello\n<title/>', 'hello\n<select>', 'hello\n<template><col>', 'hello\n<title {#if p}x{/if}/>']) {
		try { await galley(source); throw new Error('Expected refusal') }
		catch (error) {
			assert.ok(error instanceof GalleyDiagnosticError)
			const diagnostic = (error as GalleyDiagnosticError).diagnostic
			assert.strictEqual(diagnostic.span.start, source.indexOf(source.includes('<col>') ? '<col>' : source.includes('<select>') ? '<select>' : '<title'))
		}
	}
})

test('G-32/P3: config and standalone comments commute in both orders', async () => {
	for (const comment of ['<!-- c -->', '<!-- {#if p}x{/if} -->']) for (const ending of ['', '\nafter', '\r\nafter']) {
		for (const text of [comment + '<galley:config>{}</galley:config>', '<galley:config>{}</galley:config>' + comment]) {
			assert.strictEqual(await render(text + ending), ending ? 'after' : '')
			assert.strictEqual(await render('before\n  ' + text + ending), ending ? 'before\nafter' : 'before')
		}
	}
	assert.strictEqual(await render('inline<!-- c --><galley:config>{}</galley:config>\nafter'), 'inline<!-- c -->\nafter')
})

test('G-32/P3: empty metadata removes static indentation across blocks and leaves values intact', async () => {
	assert.strictEqual(await render('<head>\n  {#if p}<meta content="{ a }">{/if}\n</head>', { p: true }), '<head>\n</head>')
	assert.strictEqual(await render('{ x } \t{#if p}<meta content="{ a }">{/if}\n', { x: 'keep  ', p: true }), 'keep  ')
	assert.strictEqual(await render('  {#if p}{ x }<meta content="{ a }">{/if}', { x: 'keep  ', p: true }), '  keep  ')
	assert.strictEqual(await render('  {#if p}<meta content="{ a }">{/if}', { p: false }), '  ')
})

test('G-32/P3: context identity mismatches show both tag identities', async () => {
	await assert.rejects(galley('<a {#if p}><a {/if}>'), { message: /tagId=1.*tagId=2/ })
})

test('G-32/P3: foreign count underflow is killed without Chromium', async () => {
	for (const foreign of ['svg', 'math']) await assert.rejects(galley(`</${foreign}><${foreign}><style>a<b</style>`), { message: /G3013/ })
	await assert.rejects(galley('</template><template><col>'), { message: /G3013/ })
})
