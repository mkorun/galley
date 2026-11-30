import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render } from './helpers.ts'

describe('{@const} — local template variable', () => {

	test('binds a simple path to a name', async () => {
		const tpl = '{@const t = meta.title}<p>{ t }</p>'
		assert.strictEqual(await render(tpl, { meta: { title: 'Hello' } }), '<p>Hello</p>')
	})

	test('escapes output when used in { }', async () => {
		const tpl = '{@const t = title}<p>{ t }</p>'
		assert.strictEqual(await render(tpl, { title: '<b>bold</b>' }), '<p>&lt;b&gt;bold&lt;/b&gt;</p>')
	})

	test('supports fallback via ??', async () => {
		const tpl = '{@const t = meta.missing ?? \'Untitled\'}<p>{ t }</p>'
		assert.strictEqual(await render(tpl, { meta: {} }), '<p>Untitled</p>')
	})

	test('supports pipes', async () => {
		const tpl = '{@const up = title | upper}<p>{ up }</p>'
		assert.strictEqual(await render(tpl, { title: 'hello' }, { upper: (s: string) => s.toUpperCase() }), '<p>HELLO</p>')
	})

	test('can be used in {#if} condition', async () => {
		const tpl = '{@const active = meta.status}{#if active}<span>yes</span>{/if}'
		assert.strictEqual(await render(tpl, { meta: { status: true } }), '<span>yes</span>')
		assert.strictEqual(await render(tpl, { meta: { status: false } }), '')
	})

	test('multiple consts in the same template', async () => {
		const tpl = '{@const a = x}{@const b = y}<p>{ a }-{ b }</p>'
		assert.strictEqual(await render(tpl, { x: 'foo', y: 'bar' }), '<p>foo-bar</p>')
	})

	test('inside {#each}: scoped to the loop', async () => {
		const tpl = '{#each items as item}{@const label = item.name}<li>{ label }</li>{/each}'
		assert.strictEqual(await render(tpl, { items: [{ name: 'A' }, { name: 'B' }] }), '<li>A</li><li>B</li>')
	})

	test('inside {#if}: accessible within the block', async () => {
		const tpl = '{#if show}{@const msg = title}<p>{ msg }</p>{/if}'
		assert.strictEqual(await render(tpl, { show: true, title: 'Hi' }), '<p>Hi</p>')
		assert.strictEqual(await render(tpl, { show: false, title: 'Hi' }), '')
	})

	test('inside {#if}: does not leak into the following JavaScript scope', async () => {
		const tpl = '{#if show}{@const msg = title}<p>{ msg }</p>{/if}<footer>ok</footer>'
		assert.strictEqual(await render(tpl, { show: true, title: 'Hi' }), '<p>Hi</p><footer>ok</footer>')
	})

	test('consts are scoped independently across if branches', async () => {
		const tpl = '{#if show}{@const msg = a}{ msg }{:else}{@const msg = b}{ msg }{/if}'
		assert.strictEqual(await render(tpl, { show: true, a: 'A', b: 'B' }), 'A')
		assert.strictEqual(await render(tpl, { show: false, a: 'A', b: 'B' }), 'B')
	})

	test('throws on missing "="', async () => {
		await assert.rejects(render('{@const x title}', {}), { message: /requires "="/ })
	})

	test('throws on invalid variable name', async () => {
		await assert.rejects(render('{@const 1x = title}', {}), { message: /Invalid variable name/ })
	})

	test('throws on invalid galley expression', async () => {
		await assert.rejects(render('{@const x = a + b}', {}), { message: /Invalid expression/ })
	})

})
