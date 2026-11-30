import type { Expression } from './ast.ts';
import type { SourceSpan } from './types.ts';
/** Pipe and snippet arguments share one top-level comma splitter and retain each argument's source. */
export declare const parseArguments: (raw: string, at: SourceSpan, owner: string) => Expression[];
export declare const checkRoots: (expression: Expression) => void;
export declare const parseExpression: (raw: string, at: SourceSpan) => Expression;
//# sourceMappingURL=expression.d.ts.map