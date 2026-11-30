import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { GalleyDiagnosticError, lint } from '../index.ts'

test('G-40: lint visits filter arguments and declaration expressions', async () => {
	for (const source of [
		'{ x | known(y | missing) }',
		'{@const n = x | missing}', '{#if x | missing}x{/if}',
		'{#snippet s(v)}{ v }{/snippet}{@render s(x | missing)}',
		'{#each xs as x}{ x | missing }{/each}',
		'{#snippet s()}{ x | missing }{/snippet}{@render s()}',
	]) {
		const diagnostics = await lint(source, { filters: { known: (value: unknown) => value } })
		assert.deepStrictEqual(diagnostics.map(d => d.code), ['G3001'], source)
		assert.ok(diagnostics[0]?.message.includes('missing'))
	}
	assert.deepStrictEqual(await lint('{ x | known }', { filters: { known: (value: unknown) => value } }), [])
})

test('G-40: lint resolves snippets through partial scopes and suppresses duplicate unused warnings', async () => {
	const options = { includes: { import: async () => '{#snippet s()}x{/snippet}{@render s()}' } }
	assert.deepStrictEqual(await lint('{@partial p.sort}', options), [])
	const duplicates = await lint('{#snippet s()}x{/snippet}{#snippet s()}y{/snippet}')
	assert.deepStrictEqual(duplicates.map(d => d.code), ['G3003', 'G3006'])
	assert.deepStrictEqual(await lint('{#snippet s()}x{/snippet}{@render s()}'), [])
})

test('G-40: compile and lint preserve async flags and debug output', async () => {
	for (const allowCode of [false, true]) {
		const template = await galley('text', { allowCode, debug: true })
		assert.strictEqual(template.async, allowCode)
		assert.ok(template.source.includes('[galley] AST compiler debug output'))
		if (allowCode) assert.ok(template.render({}) instanceof Promise)
	}
})

test('G-40: reserved names diagnose declarations and partial declarations share their enclosing scope', async () => {
	assert.deepStrictEqual((await lint('{@render String()}')).map(d => d.code), ['G3005'])
	const options = { includes: { import: async () => '{#snippet s()}inner{/snippet}{@render s()}' } }
	assert.deepStrictEqual((await lint('{#snippet s()}outer{/snippet}{@partial p.sort}', options)).map(d => d.code), ['G3003'])
})

test('lint and compile report the same G3014 message after stripping trailing whitespace', async () => {
	const source = '<p>a < b</p> '
	const diagnostics = await lint(source, { strip: true })
	assert.deepStrictEqual(diagnostics.map(item => item.code), ['G3014'])
	const error = await galley(source, { strip: true }).then(() => undefined, error => error)
	assert.ok(error instanceof GalleyDiagnosticError)
	assert.strictEqual(error.diagnostic.code, 'G3014')
	assert.strictEqual(diagnostics[0]!.message, error.diagnostic.message)
})
