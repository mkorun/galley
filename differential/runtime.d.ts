/** Narrow declarations for the offline harness and Bun-only tools. */
declare const Bun: {
	version: string
	spawn(command: string[], options: { timeout: number; stdout: 'pipe'; stderr: 'inherit' | 'pipe' }): { stdout: ReadableStream<Uint8Array>; stderr: ReadableStream<Uint8Array>; exited: Promise<number> }
	CryptoHasher: new (algorithm: 'sha256') => { update(data: string): { digest(encoding: 'hex'): string } }
	file(path: string | URL): { text(): Promise<string> }
	write(path: string | URL, data: string): Promise<number>
	spawnSync(command: string[], options: { timeout: number; stdout: 'pipe'; stderr: 'pipe' }): { exitCode: number | null; exitedDueToTimeout: boolean; stdout: Uint8Array; stderr: Uint8Array }
}
declare const process: { argv: string[]; execPath: string; versions: { bun?: string }; env: Record<string, string | undefined>; exit(code: number): never; exitCode?: number }

interface ImportMeta { readonly main: boolean }
declare module 'node:child_process' {
	export function spawnSync(executable: string, args: string[], options: { timeout: number; maxBuffer: number }): {
		status: number | null
		stdout: Uint8Array
		stderr: Uint8Array
		error?: Error & { code?: string }
	}
	export function execFile(executable: string, args: string[], options: { timeout: number }, callback: (error: Error | null, stdout: string, stderr: string) => void): void
}
declare module 'node:crypto' {
	interface Hash {
		update(data: string): Hash
		digest(encoding: 'hex'): string
	}
	export function createHash(algorithm: 'sha256'): Hash
}
declare module 'node:fs/promises' {
	export function glob(pattern: string[], options: { cwd: string; withFileTypes: true }): AsyncIterable<{
		name: string
		parentPath: string
		isFile(): boolean
	}>
	export function readFile(path: string | URL, encoding: 'utf8'): Promise<string>
	export function writeFile(path: string | URL, data: string): Promise<void>
	export function mkdtemp(prefix: string): Promise<string>
	export function rm(path: string, options: { recursive: boolean; force: boolean }): Promise<void>
}
declare module 'node:os' { export function tmpdir(): string }
declare module 'node:path' {
	export function join(...parts: string[]): string
	export function relative(from: string, to: string): string
	export const sep: '/' | '\\'
}
declare module 'node:url' {
	export function fileURLToPath(url: string | URL): string
	export function pathToFileURL(path: string): URL
}
