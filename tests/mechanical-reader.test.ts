import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parse } from '../compiler/parser.ts'
import { readContexts } from '../compiler/context.ts'
import { UrlPrefix } from '../compiler/url.ts'
import { countUrlReads } from './helpers.ts'

const read = (text: string) => readContexts(parse({ id: 'mechanical', text }))

test('G-32: every ASCII name letter and HTML separator is read literally', () => {
	for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz') {
		const source = `<${letter} DATA-${letter}="{ v }"></${letter}>`
		const output = read(source).children.find(n => n.kind === 'output')
		assert.strictEqual(output?.kind === 'output' && output.slot?.place, `attr:${letter.toLowerCase()}.data-${letter.toLowerCase()}`)
	}
	for (const space of ['\t', '\n', '\f', '\r', ' ']) {
		for (const source of [`<a${space}href${space}=${space}"{ v }"></a${space}>`, `<a title=x${space}href="{ v }">`, `<title>x</title${space}><a href="{ v }">`]) {
			assert.strictEqual(read(source).children.find(n => n.kind === 'output')?.slot?.url, true)
		}
		assert.doesNotThrow(() => read(`<a x${space}{#if p}hidden${space}{/if}href="{ v }">`))
	}
	for (const bad of ['<', '"', "'", '=', '`', '\0']) {
		for (const source of [`<a${bad}b>`, `</a${bad}b>`]) assert.throws(() => read(source), { message: /G3014/ })
	}
	for (const bad of ['"', "'", '<', '`', '\0']) assert.throws(() => read(`<a x${bad}b>`), { message: /G3014/ })
	for (const bad of ['"', "'", '<', '=', '`']) assert.throws(() => read(`<a x=a${bad}b>`), { message: /G3014/ })
	for (const source of ['x<!---> -->', 'x<!--x--!> -->', 'x<!--x-->--!>', '<!DOCTYPE\thtml>', '<!DOCTYPE\nhtml>', '<!DOCTYPE\fhtml>', '<!DOCTYPE\rhtml>']) {
		if (source === 'x<!---> -->' || source === 'x<!--x--!> -->') assert.throws(() => read(source), { message: /G3014/ })
		else assert.doesNotThrow(() => read(source))
	}
})

test('G-32: URL prefix transitions cover every ASCII code point and allowed scheme', () => {
	const allowed = ['http', 'https', 'mailto', 'tel']
	const check = (value: string, forbidden: boolean, settled?: boolean) => {
		const prefix = new UrlPrefix('href'); prefix.feed(value)
		assert.strictEqual(prefix.forbidden, forbidden, JSON.stringify(value))
		if (settled !== undefined) assert.strictEqual(prefix.settled, settled, JSON.stringify(value))
		if (forbidden) assert.throws(() => prefix.check(true), { message: /G5001/ })
		else if (!value.includes('&')) assert.doesNotThrow(() => prefix.check(true))
	}
	for (const scheme of allowed) for (const value of [scheme, scheme.toUpperCase()]) check(value + ':', false, true)
	for (let code = 0; code < 128; code++) {
		const c = String.fromCharCode(code)
		const ignored = c === '\t' || c === '\n' || c === '\r'
		const schemeChar = /^[A-Za-z0-9+.-]$/.test(c)
		if (c !== '&') check('z' + c + ':', schemeChar || ignored || c === ':', !(schemeChar || ignored || c === ':'))
		if (code <= 32 && code !== 0) check(c + 'javascript:', true, false)
	}
	for (const value of ['//', '/\\', '\\/', '\\\\']) check(value, true, false)
	for (const value of ['/x', '\\x', '\0javascript:', '0x:', '+x:', '-x:', '.x:']) check(value, false, true)
	const prefix = new UrlPrefix('href')
	prefix.feed('javascript'); prefix.check(false); assert.strictEqual(prefix.checkpoints, 0)
	prefix.feed(':'); assert.throws(() => prefix.check(true), { message: /G5001/ })
	const settled = new UrlPrefix('href'), reads = countUrlReads(settled); settled.feed('/x'); const work = reads.mock.callCount()
	settled.feed('javascript:'); assert.strictEqual(reads.mock.callCount(), work)
	settled.check(true); assert.strictEqual(settled.checkpoints, 1)
})

test('G-32: metadata targets and animation element names remain distinct', async () => {
	const { default: galley } = await import('../index.ts')
	for (const source of ['<link content="{ v }" href="x">', '<meta href="{ v }" content="x">', '<div to="{ v }" from="{ v }" by="{ v }" values="{ v }">', '<set to{@const n = 1}>', '<set to {#if p}hidden{/if}>']) {
		const template = await galley(source)
		assert.strictEqual(await template.render({ v: '', p: false }), source.replaceAll('{ v }', '').replace('{@const n = 1}', '').replace('{#if p}hidden{/if}', ''))
	}
	for (const [source, context] of [['<a title="', 'double(a.title;'], ['<svg><title><b>', 'text(title;'], ['<a x="x"href="v">', 'tag(a;']]) {
		assert.throws(() => read(source!), { message: new RegExp(RegExp.escape(context!)) })
	}
})

test('G-32: foreign exits consume all HTML separators; HTML integration names still hold markup', async () => {
	const { default: galley } = await import('../index.ts')
	for (const name of ['svg', 'math', 'template']) for (const space of ['\t', '\n', '\f', '\r', ' ']) {
		const source = `<${name}></${name}${space}><style>a<b</style>`
		const template = await galley(source)
		assert.strictEqual(await template.render({}), source)
	}
	for (const name of ['foreignObject', 'desc', 'mi', 'mo', 'mn', 'ms', 'mtext', 'annotation-xml']) {
		const template = await galley(`<${name}><b><a href="{ u }">x</a></b></${name}>`)
		assert.throws(() => template.render({ u: 'javascript:x' }), { message: /G5001/ })
	}
})

test('G-32: attribute terminators and metadata non-targets keep their meanings', async () => {
	const { default: galley } = await import('../index.ts')
	for (const source of ['<a hidden>', '<a hidden/>', '<a x=v>', '<a x=v/>', '<title><!{ v }</title>', '<title><!--literal--></title>']) assert.doesNotThrow(() => read(source))
	for (const source of ['<a x/y>', '<a x={@const n = 1}"v">']) assert.throws(() => read(source), { message: /G3014/ })
	for (const source of ['<meta content="x" title="{ v }">', '<link href="/x" title="{ v }">']) {
		const template = await galley(source)
		assert.strictEqual(await template.render({ v: '' }), source.replace('{ v }', ''))
	}
	const template = await galley('{#snippet s()}OK{/snippet}{#each xs as x}{@js}return s(){@js}{/each}', { allowCode: true })
	assert.strictEqual(await template.render({ xs: [1] }), 'OK')
})

test('G-32: every variant key field preserves placement and quote grammar', () => {
	const source = '{#snippet s(v)}{ v }{/snippet}<a title="{@render s(u)}"><b title="{@render s(u)}"><b class="{@render s(u)}"><title>{@render s(u)}</title><textarea>{@render s(u)}</textarea>'
	const snippet = read(source).children[0]!
	assert.strictEqual(snippet.kind, 'snippet')
	if (snippet.kind !== 'snippet') throw new Error('Expected snippet')
	assert.deepStrictEqual(snippet.variants?.map(v => v.children.find(n => n.kind === 'output')?.slot?.place), ['attr:a.title', 'attr:b.title', 'attr:b.class', 'text:title', 'text:textarea'])
	assert.throws(() => read(`{#snippet s()}'{/snippet}<a title="{@render s()}"><a title='{@render s()}'>`), { message: /G3011/ })
	assert.throws(() => read('{#snippet s(v)}{ v }{/snippet}<svg><title>{@render s(u)}</title><script>{@render s(u)}</script></svg>'), { message: /G3013/ })
	for (const value of ['telx:', 'httpx:', 'httpsx:', 'mailtox:', 't:', 'te:', 'htt:', 'mail:']) {
		const prefix = new UrlPrefix('href'); prefix.feed(value)
		assert.throws(() => prefix.check(true), { message: /G5001/ }, value)
	}
})

test('G-32: URL scans stop at settled and absorbing prefixes', () => {
	const relative = new UrlPrefix('href'), reads = countUrlReads(relative); relative.feed('/x' + 'a'.repeat(1000)); assert.strictEqual(reads.mock.callCount(), 2)
	for (const value of ['javascript:', 'x&amp;']) {
		const prefix = new UrlPrefix('href'), reads = countUrlReads(prefix); prefix.feed(value); const work = reads.mock.callCount()
		prefix.feed('a'.repeat(1000)); assert.strictEqual(reads.mock.callCount(), work)
	}
})

test('G-32: static metadata, slot flags, strip boundaries and empty each paths are pinned', async () => {
	const { default: galley } = await import('../index.ts')
	const text = read('{ v }').children[0]!
	assert.deepStrictEqual(text.kind === 'output' && text.slot, { place: 'text', url: false, metadata: false })
	const source = '<meta content="x{@const n = 1}">'
	const template = await galley(source)
	assert.strictEqual(await template.render({}), '<meta content="x">')
	const stripped = await galley('<b>  { v }', { strip: true })
	assert.strictEqual(await stripped.render({ v: 'x' }), '<b>  x')
	for (const source of ['<a{#each xs as x} {/each}href="{ u }">', '<a {#each xs as x}hidden{/each}href="{ u }">']) await assert.rejects(galley(source), { message: /G3014/ })
	await assert.rejects(galley('{#if p}<a {@const n = 1}{/if}'), { message: /G3010/ })
	await assert.rejects(galley('{#if p}<a {@const n = 1}\n{/if}', { strip: true }), { message: /G3010/ })
})

test('G-32: metadata indentation accumulates only static text and consumes one adjacent newline', async () => {
	const { render } = await import('./helpers.ts')
	assert.strictEqual(await render('  {@const n = 1}  {#if p}<meta content="{ a }">{/if}', { p: true }), '')
	assert.strictEqual(await render('  {#if p}<meta content="{ a }">{/if}x{#if q}\n{/if}', { p: true, q: true }), 'x\n')
	const suffix = '{#if p}<meta content="{ a }">{/if}'
	assert.strictEqual(await render('  {#snippet s(v)}{ v }{/snippet}{@render s(x)}' + suffix, { x: 'keep  ', p: true }), '  keep  ')
	assert.strictEqual(await render('  {@js}return "keep  "{@js}' + suffix, { p: true }, { allowCode: true }), '  keep  ')
})

test('G-32: each exit delimiters, strip traversal and nonempty metadata are pinned', async () => {
	const { render } = await import('./helpers.ts')
	const { default: galley } = await import('../index.ts')
	await assert.rejects(galley('<a {#each xs as x} hidden{/each}href="{ u }">'), { message: /G3014/ })
	await assert.rejects(galley('x<!--x--!>{ v }'), { message: /G3014/ })
	await assert.rejects(galley('{#snippet bad()}><select>{/snippet}<div {@render bad()}>'), { message: /G3009/ })
	assert.strictEqual(await render('<meta content="{ a }{ b }">', { a: 'keep', b: '' }), '<meta content="keep">')
	assert.strictEqual(await render('<meta content="{ a }" title="{ b }">', { a: '', b: 'keep' }), '')
	const options = { strip: true, includes: { import: async () => 'x\n <b>\n' } }
	for (const source of ['{#each xs as x}x\n <b>\n{/each}', '{#snippet s()}x\n <b>\n{/snippet}{@render s()}', '{@partial p.sort}']) assert.strictEqual(await render(source, { xs: [1] }, options), 'x<b>')
})

test('G-32: ordinary tag names cannot alter private context fields', async () => {
	const { render } = await import('./helpers.ts')
	assert.strictEqual(await render('<strict>{@raw v}</strict>', { v: '<b>' }), '<strict><b></strict>')
})
