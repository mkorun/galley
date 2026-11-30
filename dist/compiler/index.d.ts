import type { CompileOptions, CompiledTemplate, Diagnostic } from './types.ts';
export type * from './ast.ts';
export type * from './types.ts';
export { GalleyDiagnosticError, formatDiagnostic, locate } from './diagnostics.ts';
export { lex } from './lexer.ts';
export { parse } from './parser.ts';
/** Lint uses the compiler's reader; unresolved partials preserve their entry context. */
export declare function lint(template: string, options?: CompileOptions): Promise<Diagnostic[]>;
export default function galley<Data extends object = Record<string, unknown>>(template?: string, options?: CompileOptions): Promise<CompiledTemplate<Data>>;
//# sourceMappingURL=index.d.ts.map