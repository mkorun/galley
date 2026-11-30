import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import galley, { GalleyDiagnosticError, lint } from '../index.ts'
import util from '../util.ts'
import { existsSync } from 'node:fs'
import { glob, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const legacyPath = new URL('../../private/legacy/index.ts', import.meta.url)
const legacyAvailable = existsSync(legacyPath)
const galleyLegacy = legacyAvailable ? (await import(legacyPath.href)).default : undefined
if (legacyAvailable && typeof galleyLegacy !== 'function') throw new Error('Expected the legacy oracle to export a compiler')
const skip = legacyAvailable ? false : 'requires the maintainer-only legacy compiler'

const render = async (template: string, data: Record<string, unknown> = {}) => {
	const compiled = await galley(template)
	return compiled.render(data)
}

describe('AST compiler baseline', () => {
	test('matches the current compiler on representative language features', { skip }, async () => {
		const cases: Array<[string, Record<string, unknown>]> = [
			['plain text', {}],
			['{ title }/{@raw html}', { title: '<x>', html: '<b>ok</b>' }],
			['{ missing ?? "fallback" }', {}],
			['{#if a}A{:else if b}B{:else}C{/if}', { a: false, b: true }],
			['{#each items as item, i}{ i }:{ item }/{ length }/{ isFirst }/{ isLast };{/each}', { items: ['a', 'b'] }],
			['{@const x = title | upper}{ x }', { title: 'hello' }],
			['{#snippet card(x)}<b>{ x }</b>{/snippet}{@render card(value)}', { value: 'v' }],
			['{ meta["og:title"] }/{ items[0] }', { meta: { 'og:title': 'OG' }, items: ['first'] }],
			['before\\{ title }after', { title: 'ignored' }],
			['<galley:config>ignored</galley:config>ok', {}],
			['before\n<!-- standalone -->\nafter', {}],
		]
		for (const [template, data] of cases) {
			const legacy = await galleyLegacy!(template, { includes: { import: async () => '' } })
			const compiled = await galley(template)
			assert.strictEqual(await compiled.render(data), await legacy.render(data, util))
		}
	})

	test('expands partial ASTs while preserving their source identity', async () => {
		const compiled = await galley('A{@partial p.sort}B', {
			includes: { import: async path => path.endsWith('/p.sort') ? '<b>{ title }</b>' : '' },
		})
		assert.strictEqual(compiled.render({ title: 'T' }), 'A<b>T</b>B')
	})

	test('matches ADR-014 structural whitespace behavior', { skip }, async () => {
		const cases: Array<[string, Record<string, unknown>]> = [
			['<div>\n{#if show}\n  content\n{/if}\n</div>', { show: true }],
			['before\n{#if show}\n  hidden\n{/if}\nafter', { show: false }],
			['<p>\n{#if a}\nyes\n{:else}\nno\n{/if}\n</p>', { a: false }],
			['<ul>\n{#each items as item}\n<li>{ item }</li>\n{/each}\n</ul>', { items: ['a', 'b'] }],
			['[\n{#if a}\n{#if b}\nAB\n{/if}\n{/if}\n]', { a: true, b: true }],
		]
		for (const [template, data] of cases) {
			const legacy = await galleyLegacy!(template, { includes: { import: async () => '' } })
			const compiled = await galley(template)
			assert.strictEqual(compiled.render(data), legacy.render(data, util))
		}
	})

	test('matches dynamic empty meta/link behavior without removing static empty tags', { skip }, async () => {
		const template = '<meta name="literal" content="">\n<meta name="dynamic" content="{ description }">\n<link href="{ url }">'
		for (const data of [{}, { description: 'D', url: '/x' }]) {
			const legacy = await galleyLegacy!(template, { includes: { import: async () => '' } })
			const compiled = await galley(template)
			assert.strictEqual(compiled.render(data), legacy.render(data, util))
		}
		const preserved = await galley('<meta content="{ value }">', { stripEmptyMeta: false })
		assert.strictEqual(preserved.render({}), '<meta content="">')
	})

	test('compiler production patterns avoid unsupported RE2 constructs', async () => {
		const directory = join(import.meta.dirname, '../compiler')
		let files = 0
		for await (const file of glob('*.ts', { cwd: directory })) {
			files++
			const source = await readFile(join(directory, file), 'utf8')
			assert.doesNotMatch(source, /\(\?<?[=!]/)
			assert.doesNotMatch(source, /\\[1-9]/)
		}
		assert.ok(files > 0)
	})

	test('renders escaped/raw output, conditions, loops and fallbacks', async () => {
		const template = '{#if show}<h1>{ title ?? "Untitled" }</h1>{/if}<ul>{#each tags as tag, i}<li>{ i }:{ tag }</li>{/each}</ul>{@raw html}'
		assert.strictEqual(await render(template, { show: true, title: '<Hi>', tags: ['a', 'b'], html: '<b>x</b>' }), '<h1>&lt;Hi&gt;</h1><ul><li>0:a</li><li>1:b</li></ul><b>x</b>')
	})

	test('supports const, snippets and pipes', async () => {
		const template = '{@const heading = title | upper}{#snippet card(x)}<b>{ x }</b>{/snippet}{ heading }:{@render card(value)}'
		assert.strictEqual(await render(template, { title: 'hello', value: 'v' }), 'HELLO:<b>v</b>')
	})

	test('produces structured, speaking diagnostics', async () => {
		try {
			await galley('{#each items as length}{ length }{/each}', { sourceId: 'page.chase' })
			throw new Error('expected compilation to fail')
		} catch (error) {
			assert.ok(error instanceof GalleyDiagnosticError)
			assert.strictEqual((error as GalleyDiagnosticError).diagnostic.code, 'G2213')
			assert.ok(String(error).includes('page.chase:1:1'))
			assert.ok(String(error).includes('Choose another item or index name'))
		}
	})

	test('lint reports unknown filters and unused snippets without codegen', async () => {
		const diagnostics = await lint('{#snippet unused(x)}{ x }{/snippet}{ title | slugfiy }', {
			filters: { slugify: util.slugify },
		})
		assert.deepStrictEqual(diagnostics.map(d => d.code), ['G3001', 'G3006'])
	})

	test('compile rejects unknown filters with a diagnostic', async () => {
		await assert.rejects(galley('{ title | slugfiy }'), { message: /G3001/ })
	})

	test('compiler internals cannot be shadowed by template variables', async () => {
		assert.strictEqual(await render('{@const util = title}{util|upper}', { title: 'hello' }), 'HELLO')
		assert.strictEqual(await render('{#each list as util}{util|upper}{/each}', { list: ['a', 'b'] }), 'AB')
	})

	test('multiline string literals fail with a structured diagnostic', async () => {
		for (const newline of ['\n', '\r']) {
			try {
				await galley(`{@const x = 'hello${newline}world'}{x}`, { sourceId: 'literal.chase' })
				throw new Error('expected compilation to fail')
			} catch (error) {
				assert.ok(error instanceof GalleyDiagnosticError)
				assert.strictEqual((error as GalleyDiagnosticError).diagnostic.code, 'G2108')
				assert.ok(String(error).includes('String literals may not contain line breaks'))
			}
		}
	})

	test('loop metadata is emitted only when referenced', async () => {
		const plain = await galley('{#each items as item}{ item }{/each}', { debug: true })
		const withMeta = await galley('{#each items as item}{ item }/{ length }{/each}', { debug: true })
		assert.ok(!plain.source.includes('const length='))
		assert.ok(!plain.source.includes('Object.keys'))
		assert.ok(withMeta.source.includes('const length='))
	})

	test('generated render functions opt into strict JavaScript semantics', async () => {
		const compiled = await galley('ok', { debug: true })
		assert.strictEqual(compiled.source?.startsWith("'use strict';"), true)
	})

	test('await in trusted JS creates a discriminated async template', async () => {
		const compiled = await galley('{@js}return await Promise.resolve("ok"){@js}', { allowCode: true })
		assert.strictEqual(compiled.async, true)
		assert.strictEqual(await compiled.render({}), 'ok')
	})
})
