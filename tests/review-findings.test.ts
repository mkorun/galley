// One test per finding of the review of the context model (P1 1 to P3 12, G-12 to G-18). Each holds the review's reproductions.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley, { GalleyDiagnosticError, lint } from '../index.ts'
import { render } from './helpers.ts'

const stop = async (template: string, data: object, prefix: string, options: Parameters<typeof galley>[1] = {}) => {
	const compiled = await galley(template, options)
	let message = 'rendered'
	try { await compiled.render(data) }
	catch (error) { message = (error as Error).message }
	assert.ok(message.startsWith(`G5001: href=${JSON.stringify(prefix)} is no URL`))
}
const refuse = async (source: string, code: string, options: Parameters<typeof galley>[1] = {}): Promise<string> => {
	let failure: unknown
	try { await galley(source, options) }
	catch (error) { failure = error }
	assert.ok(failure instanceof GalleyDiagnosticError)
	const diagnostic = (failure as GalleyDiagnosticError).diagnostic
	assert.strictEqual(diagnostic.code, code)
	return diagnostic.help ?? ''
}

test('G-13/G-17: static references, including decimal x, are G3015; raw references stop undecided', async () => {
	for (const prefix of ['javascript&#58', '/&#47', 'http&#9x:', '&#9x:', '&#x6A;', '&#X6a', '&#0x6a;', '&#49x:']) await refuse(`<a href="${prefix}{ u }">`, 'G3015')
	for (const u of ['javascript&#58x1=1,alert(1)', '/&#47xa.evil.example/p', '&#10x6a;avascript:x']) await stop('<a href="{@raw u}">', { u }, u)
	await stop('<a href="{@raw a}{@raw b}">', { a: 'javascript&#5', b: '8x1' }, 'javascript&#5')
})

test('P2 5 (G-17): conditional attributes in a row, and on lines of their own, compile as on main', async () => {
	const item = { unpublished: true, isCurrent: true }
	assert.strictEqual(await render('<a href="/x"{#if item.unpublished} data-link-unpublished{/if}{#if item.isCurrent} class="series-current" aria-current="true"{/if}>', { item }), '<a href="/x" data-link-unpublished class="series-current" aria-current="true">')
	const two = '<a{#if a} aria-current="page"{/if}{#if b} data-link-unpublished{/if}>'
	assert.strictEqual(await render(two, { a: true, b: true }), '<a aria-current="page" data-link-unpublished>')
	assert.strictEqual(await render(two, { a: false, b: true }), '<a data-link-unpublished>')
	assert.strictEqual(await render(two, { a: true, b: false }), '<a aria-current="page">')
	assert.strictEqual(await render(two, {}), '<a>')
	const lines = '<a href="/x"\n\t{#if a}\n\taria-current="page"\n\t{/if}\n\t{#if b}\n\tdata-link-unpublished\n\t{/if}\n>'
	assert.strictEqual(await render(lines, { a: true, b: true }), '<a href="/x"\n\taria-current="page"\n\tdata-link-unpublished\n>')
	assert.strictEqual(await render(lines, { a: false, b: true }), '<a href="/x"\n\tdata-link-unpublished\n>')
	assert.strictEqual(await render('<body{#if dark} data-color-toggle{/if}{#if scheme} data-color-scheme="{ scheme }"{/if}\n>', { dark: true, scheme: 'dark' }), '<body data-color-toggle data-color-scheme="dark"\n>')
	assert.strictEqual(await render('<img{#if ai} data-ai-generated{/if}/>', { ai: true }), '<img data-ai-generated/>')
})

test('P1 4 (G-16): {@js} calls the variant of a snippet for ordinary content, whatever was rendered first', async () => {
	const data = { a: 'ok', b: '/ok', u: 'javascript:alert(1)' }
	await stop('{#snippet s(u)}<a href="{ u }">link</a>{/snippet}<title>{@render s(a)}</title>{@js}return s($.u){@js}{@render s(b)}', data, 'javascript:alert(1)', { allowCode: true })
	// The other way round: a snippet first rendered into href is plain text when {@js} calls it.
	assert.strictEqual(await render('{#snippet s(u)}{ u }{/snippet}<a href="{@render s(a)}">x</a>{@js}return s($.u){@js}', data, { allowCode: true }), '<a href="ok">x</a>javascript:alert(1)')
	// A snippet in a partial and a snippet inside a snippet have their own.
	const includes = { import: async () => '{#snippet s(u)}<a href="{ u }">p</a>{/snippet}' }
	await stop('<title>{@render s(a)}</title>{@partial s.sort}{@js}return s($.u){@js}', data, 'javascript:alert(1)', { allowCode: true, includes })
	await stop('{#snippet outer(u)}{#snippet s(u)}<a href="{ u }">i</a>{/snippet}<title>{@render s(u)}</title>{@js}return s($.u){@js}{/snippet}{@render outer(a)}', data, 'javascript:alert(1)', { allowCode: true })
})

test('P3 9 (G-18): a boolean content or href that ends at a block boundary is the first target of stripEmptyMeta', async () => {
	assert.strictEqual(await render('<meta content content="{ a }">', { a: '' }), '<meta content content="">')
	assert.strictEqual(await render('<meta {#if p}content{/if} content="{ a }">', { p: true, a: '' }), '<meta content content="">')
	assert.strictEqual(await render('<meta {#if p}content{/if} content="{ a }">', { p: false, a: '' }), '')
	assert.strictEqual(await render('<link {#if p}href {/if} href="{ a }">', { p: true, a: '' }), '<link href  href="">')
	assert.strictEqual(await render('<meta {@partial p.sort} content="{ a }">', { a: '' }, { includes: { import: async () => 'content' } }), '<meta content content="">')
	assert.strictEqual(await render('<meta content{#if p} name="x"{/if} content="{ a }">', { a: '' }), '<meta content content="">')
	assert.strictEqual(await render('<meta{#if p} name="x"{/if} content="{ a }">\nnext', { p: true, a: '' }), 'next')
	assert.strictEqual(await render('<meta{#if p} name="x"{/if} content="{ a }">\nnext', { p: true, a: 'v' }), '<meta name="x" content="v">\nnext')
	assert.strictEqual(await render('<meta {#if p}content{/if} content="{ a }">', { p: true, a: '' }, { stripEmptyMeta: false }), '<meta content content="">')
})

test('P3 10 (G-18): standalone comments go as on main, across text nodes, after <meta> and at the end', async () => {
	// The review expected "hello" here; main prints "hello\n", and so does this.
	assert.strictEqual(await render('hello\n<!-- first -->\n<!-- second -->'), 'hello\n')
	assert.strictEqual(await render('<meta name="x">\n<!-- comment -->'), '<meta name="x">')
	assert.strictEqual(await render('  <!-- { a + b } -->\nafter'), 'after')
	assert.strictEqual(await render('  <!-- \\{ -->\nafter'), 'after')
	assert.strictEqual(await render('<meta content="{ a }">\n<!-- comment -->\nnext', { a: '' }), 'next')
	assert.strictEqual(await render('<meta content="{ a }">\n<!-- comment -->', { a: 'v' }), '<meta content="v">')
	// Metadata and URL records are made at the positions in the resulting text.
	assert.strictEqual(await render('x\n<!-- c -->\n  <meta content="{ a }">\nnext', { a: '' }), 'x\nnext')
	assert.strictEqual(await render('x\n<!-- c -->\n<meta content="{ a }">\n<!-- d -->\n<a href="java{ u }">', { a: 'v', u: '' }), 'x\n<meta content="v">\n<a href="java">')
	await stop('x\n<!-- c -->\n<a href="java{ u }">', { u: 'script:x' }, 'javascript:x')
	assert.strictEqual(await render('a\r\n\t<!-- c -->  \r\nb'), 'a\r\nb')
	assert.strictEqual(await render('a\n<!-- one\n  two -->\nb\n<!-- c -->\n<!-- d -->'), 'a\nb\n')
	assert.strictEqual(await render('<!-- only -->'), '')
	assert.strictEqual(await render('a <!-- inline -->\nb\n<!-- c --> d'), 'a <!-- inline -->\nb\n<!-- c --> d')
	// Lexical comment-line removal also applies in raw text, RCDATA, attributes and tags.
	for (const source of ['<script>\n<!-- c -->\n</script>', '<style>\n<!-- c -->\n</style>', '<title>\n<!-- c -->\n</title>', '<textarea>\n<!-- c -->\n</textarea>', '<p title="\n<!-- c -->\n">', '<p\n<!-- c -->\n>']) assert.strictEqual(await render(source), source.replace('<!-- c -->\n', ''))
	// The lexer removes the line before specialization, in both insertion contexts.
	assert.strictEqual(await render('{#snippet s()}\n<!-- c -->\nx{/snippet}<p>{@render s()}</p><title>{@render s()}</title>'), '<p>x</p><title>x</title>')
	// Template tags held by a standalone comment line go with that line.
	assert.strictEqual(await render('a\n<!-- {#if p}x{/if} -->\nb', { p: true }), 'a\nb')
	assert.strictEqual(await render('a\n<!-- {@partial p.sort} -->\nb', {}, { includes: { import: async () => 'x' } }), 'a\nb')
	assert.strictEqual(await render('a\n<!<galley:config>x</galley:config>-- c -->\nb'), 'a\n<!-- c -->\nb')
	assert.strictEqual(await render('{#each xs as x}\n<!-- c -->\n{ x }\n{/each}', { xs: [1, 2] }), '1\n2\n')
})

test('a name the template ends in is an incomplete root, not a block that runs on', async () => {
	await refuse('<a hidden{#if p}{/if}', 'G3012')
	await refuse('<a{#if p} hidden{/if}', 'G3012')
})

test('P3 11 (G-18): lint keeps its warnings beside a context error, and reads contexts around a partial', async () => {
	const codes = async (source: string, options: Parameters<typeof lint>[1] = {}) => (await lint(source, { ...options, includes: { import: async () => '' } })).map(item => item.code)
	assert.deepStrictEqual(await codes('{#snippet unused()}x{/snippet}{@raw y | unknownPipe}<a { z }>'), ['G3001', 'G3002', 'G3006'])
	assert.deepStrictEqual(await codes('<a { x }>{@partial p.sort}'), ['G3008'])
	assert.deepStrictEqual(await codes('{@partial p.sort}<a href={ x }>'), ['G3008'])
	// G-26: use resolved empty partials; unresolved partials defer context checks.
	assert.deepStrictEqual(await codes('<a hidden{@partial attrs.sort}>{@partial body.sort}</a><p title="{@partial t.sort}">'), [])
	assert.deepStrictEqual(await codes('{@raw y}{:else}'), ['G2002'])
	assert.deepStrictEqual(await codes('{@render missing()}<a { z }>'), ['G3005'])
})

test('P3 9: the target that ends at a boundary is recorded in its own text, whatever was read in between', async () => {
	// With {@js} in the template a snippet declaration is read as ordinary content where it stands.
	const source = '<meta {#if p}content{#snippet s()}<i>x</i>{/snippet}{/if} content="{ a }">{@js}return ""{@js}'
	assert.strictEqual(await render(source, { p: true, a: '' }, { allowCode: true }), '<meta content content="">')
	assert.strictEqual(await render(source, { p: false, a: '' }, { allowCode: true }), '')
})

test('G-22: lexer removes the whole CRLF before a final comment, everywhere', async () => {
	assert.strictEqual(await render('a\r\n<!-- c -->'), 'a')
	for (const tag of ['script', 'title']) assert.strictEqual(await render(`<${tag}>\n<!-- { missing } -->\n</${tag}>`), `<${tag}>\n</${tag}>`)
})
