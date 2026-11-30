import assert from 'node:assert/strict'
import { test } from 'node:test'
import galley from '../index.ts'

test('G-39: cached comment terminators ignore data and retain later invalid comments', async () => {
	for (const source of ['--!><p>x</p><!-- valid -->', '--!><!-- valid -->--!><!-- valid -->']) assert.notStrictEqual(await galley(source), undefined)
	for (const source of ['--!><!-- invalid --!> -->', '<!-- valid -->--!><!-- invalid --!> -->']) await assert.rejects(galley(source), { message: /G3014/ })
})
