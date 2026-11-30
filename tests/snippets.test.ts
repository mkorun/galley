import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { GalleyDiagnosticError, lint } from '../index.ts'
import { render } from './helpers.ts'

describe('{#snippet} / {@render}', () => {

	test('basic snippet definition and render', async () => {
		assert.strictEqual(await render(
			'{#snippet greet(name)}<b>Hello { name }</b>{/snippet}{@render greet(who)}',
			{ who: 'World' }
		), '<b>Hello World</b>')
	})

	test('snippet without parameter', async () => {
		assert.strictEqual(await render(
			'{#snippet banner()}<div>Banner</div>{/snippet}{@render banner()}',
			{}
		), '<div>Banner</div>')
	})

	test('snippet called multiple times', async () => {
		assert.strictEqual(await render(
			'{#snippet item(x)}<li>{ x }</li>{/snippet}{@render item(a)}{@render item(b)}',
			{ a: 'first', b: 'second' }
		), '<li>first</li><li>second</li>')
	})

	test('snippet used inside {#each}', async () => {
		assert.strictEqual(await render(
			'{#snippet card(article)}<article>{ article.title }</article>{/snippet}' +
			'{#each articles as article}{@render card(article)}{/each}',
			{ articles: [{ title: 'A' }, { title: 'B' }] }
		), '<article>A</article><article>B</article>')
	})

	test('snippet sees outer loop variable via closure', async () => {
		assert.strictEqual(await render(
			'{#each sections as section}' +
			'{#snippet card(article)}<p>{ section.name }: { article.title }</p>{/snippet}' +
			'{#each section.articles as article}{@render card(article)}{/each}' +
			'{/each}',
			{ sections: [{ name: 'S1', articles: [{ title: 'A1' }] }] }
		), '<p>S1: A1</p>')
	})

	test('snippet with HTML escaping', async () => {
		assert.strictEqual(await render(
			'{#snippet item(x)}<b>{ x }</b>{/snippet}{@render item(val)}',
			{ val: '<script>' }
		), '<b>&lt;script&gt;</b>')
	})

	test('nested snippet restores its parent snippet buffer', async () => {
		assert.strictEqual(await render(
			'{#snippet outer(x)}A{#snippet inner(y)}I{ y }{/snippet}B{@render inner(x)}C{/snippet}{@render outer(v)}',
			{ v: 'V' },
		), 'ABIVC')
	})

	test('snippet declared in an if branch is not visible outside it', async () => {
		const source = '{#if false}{#snippet local()}Hi{/snippet}{/if}{@render local()}'
		assert.ok((await lint(source)).map(diagnostic => diagnostic.code).includes('G3005'))
		await assert.rejects(render(source), GalleyDiagnosticError)
	})

	test('snippet declared in a loop is not visible outside it', async () => {
		const source = '{#each items as item}{#snippet local()}Hi{/snippet}{/each}{@render local()}'
		assert.ok((await lint(source)).map(diagnostic => diagnostic.code).includes('G3005'))
		await assert.rejects(render(source, { items: [] }), GalleyDiagnosticError)
	})

	test('same snippet name is allowed in independent branches', async () => {
		const source = '{#if first}{#snippet local()}A{/snippet}{@render local()}{:else}{#snippet local()}B{/snippet}{@render local()}{/if}'
		assert.deepStrictEqual((await lint(source)).filter(diagnostic => diagnostic.severity === 'error'), [])
		assert.strictEqual(await render(source, { first: true }), 'A')
		assert.strictEqual(await render(source, { first: false }), 'B')
	})

	test('nested snippet shadowing cannot replace the outer binding', async () => {
		const source = '{#snippet local()}OUTER{/snippet}{#if show}{#snippet local()}INNER{/snippet}{@render local()}{/if}{@render local()}'
		assert.deepStrictEqual((await lint(source)).filter(diagnostic => diagnostic.severity === 'error'), [])
		assert.strictEqual(await render(source, { show: true }), 'INNEROUTER')
	})

	test('unrendered nested snippet cannot affect an outer render', async () => {
		const source = '{#snippet local()}OUTER{/snippet}{#if show}{#snippet local()}INNER{/snippet}{/if}{@render local()}'
		assert.deepStrictEqual((await lint(source)).map(diagnostic => diagnostic.code), ['G3006'])
		assert.strictEqual(await render(source, { show: true }), 'OUTER')
	})

	test('loop-local snippet shadowing remains local to each iteration', async () => {
		const source = '{#snippet local()}OUTER{/snippet}{#each items as item}{#snippet local()}INNER{/snippet}{@render local()}{/each}{@render local()}'
		assert.strictEqual(await render(source, { items: [1, 2] }), 'INNERINNEROUTER')
	})

	test('strict mode preserves render-before-declaration and recursion', async () => {
		assert.strictEqual(await render('{@render later()}{#snippet later()}L{/snippet}'), 'L')
		assert.strictEqual(await render('{#snippet self(x)}{#if x}A{@render self(false)}{/if}{/snippet}{@render self(true)}'), 'A')
		assert.strictEqual(await render('{#snippet a(x)}A{#if x}{@render b(false)}{/if}{/snippet}{#snippet b(x)}B{/snippet}{@render a(true)}'), 'AB')
	})

	test('util is a regular snippet parameter and cannot shadow compiler filters', async () => {
		assert.strictEqual(await render('{#snippet card(util)}{util|upper}{/snippet}{@render card(title)}', { title: 'hello' }), 'HELLO')
	})

})
