import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { render } from './helpers.ts'

describe('{#if} / {:else if} / {:else} / {/if}', () => {
	test('separately parenthesized operands compose with logical operators', async () => {
		assert.strictEqual(await render('{#if (a) && (b)}yes{/if}', { a: true, b: true }), 'yes')
		assert.strictEqual(await render('{#if (a) || (b)}yes{/if}', { a: false, b: true }), 'yes')
		assert.strictEqual(await render("{#if (status === 'live') && (count > 0)}yes{/if}", { status: 'live', count: 1 }), 'yes')
	})

	test('renders block when condition is truthy', async () => {
		assert.strictEqual(await render('{#if show}<p>yes</p>{/if}', { show: true }), '<p>yes</p>')
	})

	test('skips block when condition is falsy', async () => {
		assert.strictEqual(await render('{#if show}<p>yes</p>{/if}', { show: false }), '')
	})

	test('skips block when condition is undefined', async () => {
		assert.strictEqual(await render('{#if show}<p>yes</p>{/if}', {}), '')
	})

	test('{:else} branch renders when condition is falsy', async () => {
		assert.strictEqual(await render('{#if a}A{:else}B{/if}', { a: false }), 'B')
	})

	test('{:else if} branch renders when first is false, second is true', async () => {
		assert.strictEqual(await render('{#if a}A{:else if b}B{:else}C{/if}', { a: false, b: true }), 'B')
	})

	test('{:else} fallback when all conditions false', async () => {
		assert.strictEqual(await render('{#if a}A{:else if b}B{:else}C{/if}', { a: false, b: false }), 'C')
	})

	test('nested {#if}', async () => {
		assert.strictEqual(await render('{#if a}{#if b}AB{/if}{/if}', { a: true, b: true }), 'AB')
	})

	test('nested {#if} — inner false', async () => {
		assert.strictEqual(await render('{#if a}{#if b}AB{/if}{/if}', { a: true, b: false }), '')
	})

	test('condition on nested path', async () => {
		assert.strictEqual(await render('{#if meta.show}yes{/if}', { meta: { show: true } }), 'yes')
	})

	test('inline if with surrounding content', async () => {
		assert.strictEqual(await render('A{#if x}B{/if}C', { x: true }), 'ABC')
	})

	test('condition with ?? fallback evaluates truthy fallback', async () => {
		assert.strictEqual(await render("{#if val ?? 'default'}yes{/if}", {}), 'yes')
	})

	test('non-empty string is truthy', async () => {
		assert.strictEqual(await render('{#if title}yes{/if}', { title: 'Hello' }), 'yes')
	})

	test('empty string is falsy', async () => {
		assert.strictEqual(await render('{#if title}yes{/if}', { title: '' }), '')
	})

	test('0 is falsy', async () => {
		assert.strictEqual(await render('{#if count}yes{/if}', { count: 0 }), '')
	})

	test('non-empty array is truthy', async () => {
		assert.strictEqual(await render('{#if items}yes{/if}', { items: ['a'] }), 'yes')
	})

	test('{:else} skips when condition is true', async () => {
		assert.strictEqual(await render('{#if a}A{:else}B{/if}', { a: true }), 'A')
	})

	test('{:else if} first branch wins when both conditions true', async () => {
		assert.strictEqual(await render('{#if a}A{:else if b}B{:else}C{/if}', { a: true, b: true }), 'A')
	})

	test('safe when parent path is undefined', async () => {
		assert.strictEqual(await render('{#if meta.subtitle}yes{/if}', {}), '')
	})

	test('outer false, inner ignored', async () => {
		assert.strictEqual(await render('{#if a}{#if b}AB{/if}{/if}', { a: false, b: true }), '')
	})

})

describe('{#if !expr} — negation', () => {

	test('!false is truthy', async () => {
		assert.strictEqual(await render('{#if !flag}yes{/if}', { flag: false }), 'yes')
	})

	test('!true is falsy', async () => {
		assert.strictEqual(await render('{#if !flag}yes{/if}', { flag: true }), '')
	})

	test('!undefined is truthy', async () => {
		assert.strictEqual(await render('{#if !flag}yes{/if}', {}), 'yes')
	})

	test('!nested.path', async () => {
		assert.strictEqual(await render('{#if !meta.hide}visible{/if}', { meta: { hide: false } }), 'visible')
		assert.strictEqual(await render('{#if !meta.hide}visible{/if}', { meta: { hide: true } }), '')
	})

	test('!undefined nested path is truthy', async () => {
		assert.strictEqual(await render('{#if !meta.hide}visible{/if}', {}), 'visible')
	})

	test('{:else if !cond}', async () => {
		assert.strictEqual(await render('{#if a}A{:else if !b}C{:else}B{/if}', { a: false, b: false }), 'C')
		assert.strictEqual(await render('{#if a}A{:else if !b}C{:else}B{/if}', { a: false, b: true }), 'B')
	})

	test('!scopeVar in {#each}', async () => {
		assert.strictEqual(await render(
			'{#each items as item}{ item }{#if !isLast}|{/if}{/each}',
			{ items: ['a', 'b', 'c'] },
		), 'a|b|c')
	})

})

describe('{#if} comparisons', () => {

	test('=== string literal', async () => {
		assert.strictEqual(await render("{#if status === 'published'}yes{/if}", { status: 'published' }), 'yes')
		assert.strictEqual(await render("{#if status === 'published'}yes{/if}", { status: 'draft' }), '')
	})

	test('!== string literal', async () => {
		assert.strictEqual(await render("{#if status !== 'published'}unpublished{/if}", { status: 'draft' }), 'unpublished')
		assert.strictEqual(await render("{#if status !== 'published'}unpublished{/if}", { status: 'published' }), '')
	})

	test('> number literal', async () => {
		assert.strictEqual(await render('{#if count > 0}yes{/if}', { count: 1 }), 'yes')
		assert.strictEqual(await render('{#if count > 0}yes{/if}', { count: 0 }), '')
	})

	test('>= number literal', async () => {
		assert.strictEqual(await render('{#if count >= 3}yes{/if}', { count: 3 }), 'yes')
		assert.strictEqual(await render('{#if count >= 3}yes{/if}', { count: 2 }), '')
	})

	test('< number literal', async () => {
		assert.strictEqual(await render('{#if count < 5}yes{/if}', { count: 4 }), 'yes')
		assert.strictEqual(await render('{#if count < 5}yes{/if}', { count: 5 }), '')
	})

	test('array length > 0', async () => {
		assert.strictEqual(await render('{#if items.length > 0}yes{/if}', { items: ['a'] }), 'yes')
		assert.strictEqual(await render('{#if items.length > 0}yes{/if}', { items: [] }), '')
	})

	test('nested path comparison', async () => {
		assert.strictEqual(await render("{#if meta.status === 'active'}yes{/if}", { meta: { status: 'active' } }), 'yes')
	})

	test('path === path', async () => {
		assert.strictEqual(await render('{#if a === b}yes{/if}', { a: 'x', b: 'x' }), 'yes')
		assert.strictEqual(await render('{#if a === b}yes{/if}', { a: 'x', b: 'y' }), '')
	})

	test('=== true / false / null / undefined literals', async () => {
		assert.strictEqual(await render('{#if isDraft === true}yes{/if}', { isDraft: true }), 'yes')
		assert.strictEqual(await render('{#if isDraft === true}yes{/if}', { isDraft: false }), '')
		assert.strictEqual(await render('{#if isDraft === false}yes{/if}', { isDraft: false }), 'yes')
		assert.strictEqual(await render('{#if val === null}yes{/if}', { val: null }), 'yes')
		assert.strictEqual(await render('{#if val === undefined}yes{/if}', { val: undefined }), 'yes')
		assert.strictEqual(await render('{#if val !== null}yes{/if}', { val: 'x' }), 'yes')
	})

	test('{:else if} with comparison', async () => {
		assert.strictEqual(await render(
			"{#if count > 10}big{:else if count > 0}small{:else}zero{/if}",
			{ count: 5 },
		), 'small')
	})

	test('in {#each} loop', async () => {
		assert.strictEqual(await render(
			'{#each items as item}{#if item.n > 2}{ item.n } {/if}{/each}',
			{ items: [{ n: 1 }, { n: 3 }, { n: 5 }] },
		), '3 5 ')
	})

})

describe('{#if} logical operators — && and ||', () => {

	test('&& — both true', async () => {
		assert.strictEqual(await render('{#if a && b}yes{/if}', { a: true, b: true }), 'yes')
	})

	test('&& — one false', async () => {
		assert.strictEqual(await render('{#if a && b}yes{/if}', { a: true, b: false }), '')
		assert.strictEqual(await render('{#if a && b}yes{/if}', { a: false, b: true }), '')
	})

	test('|| — one true', async () => {
		assert.strictEqual(await render('{#if a || b}yes{/if}', { a: false, b: true }), 'yes')
		assert.strictEqual(await render('{#if a || b}yes{/if}', { a: true, b: false }), 'yes')
	})

	test('|| — both false', async () => {
		assert.strictEqual(await render('{#if a || b}yes{/if}', { a: false, b: false }), '')
	})

	test('&& with nested paths', async () => {
		assert.strictEqual(await render('{#if meta.show && meta.title}yes{/if}', { meta: { show: true, title: 'Hi' } }), 'yes')
		assert.strictEqual(await render('{#if meta.show && meta.title}yes{/if}', { meta: { show: true, title: '' } }), '')
	})

	test('&& with comparison on left side', async () => {
		assert.strictEqual(await render("{#if status === 'published' && flag}yes{/if}", { status: 'published', flag: true }), 'yes')
		assert.strictEqual(await render("{#if status === 'published' && flag}yes{/if}", { status: 'draft', flag: true }), '')
	})

	test('|| with comparison', async () => {
		assert.strictEqual(await render("{#if status === 'draft' || status === 'seed'}unpublished{/if}", { status: 'seed' }), 'unpublished')
		assert.strictEqual(await render("{#if status === 'draft' || status === 'seed'}unpublished{/if}", { status: 'published' }), '')
	})

	test('precedence: && binds tighter than ||', async () => {
		// a || b && c  ≡  a || (b && c)
		assert.strictEqual(await render('{#if a || b && c}yes{/if}', { a: false, b: true, c: true }), 'yes')
		assert.strictEqual(await render('{#if a || b && c}yes{/if}', { a: false, b: true, c: false }), '')
		assert.strictEqual(await render('{#if a || b && c}yes{/if}', { a: true, b: false, c: false }), 'yes')
	})

	test('! binds tighter than || and &&', async () => {
		assert.strictEqual(await render('{#if !a || b}yes{:else}no{/if}', { a: false, b: true }), 'yes')
		assert.strictEqual(await render('{#if !a || b}yes{:else}no{/if}', { a: true, b: false }), 'no')
		assert.strictEqual(await render('{#if !a && b}yes{:else}no{/if}', { a: false, b: false }), 'no')
		assert.strictEqual(await render('{#if b || !a}yes{:else}no{/if}', { a: true, b: false }), 'no')
		assert.strictEqual(await render('{#if !a || !b}yes{:else}no{/if}', { a: true, b: false }), 'yes')
	})

	test('! binds tighter than comparisons', async () => {
		assert.strictEqual(await render('{#if !a === true}yes{:else}no{/if}', { a: false }), 'yes')
		assert.strictEqual(await render('{#if !a === true}yes{:else}no{/if}', { a: true }), 'no')
	})

	test('!( … ) negates the whole group', async () => {
		assert.strictEqual(await render('{#if !(a || b)}yes{:else}no{/if}', { a: false, b: true }), 'no')
		assert.strictEqual(await render('{#if !(a || b)}yes{:else}no{/if}', { a: false, b: false }), 'yes')
	})

	test('! combined with &&', async () => {
		assert.strictEqual(await render('{#if !a && b}yes{/if}', { a: false, b: true }), 'yes')
		assert.strictEqual(await render('{#if !a && b}yes{/if}', { a: true, b: true }), '')
	})

	test('{:else if} with &&', async () => {
		assert.strictEqual(await render(
			"{#if a && b}AB{:else if a}A{:else}none{/if}",
			{ a: true, b: false },
		), 'A')
	})

	test('undefined paths are falsy in &&', async () => {
		assert.strictEqual(await render('{#if isUpdated && meta.publishFrom}yes{/if}', { isUpdated: true, meta: {} }), '')
		assert.strictEqual(await render('{#if isUpdated && meta.publishFrom}yes{/if}', { isUpdated: true, meta: { publishFrom: '2026-01-01' } }), 'yes')
	})

})
