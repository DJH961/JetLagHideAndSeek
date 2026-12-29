// A hook behind an early return or a condition breaks its part of the app the
// moment that changes: once the clock was gone from every phone after a find.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";
import { expect, it } from "vitest";

/** Named like a hook, but plain functions. */
const NO_HOOKS = ["useOwn"];

const filesIn = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
            ? filesIn(join(dir, entry.name))
            : /\.tsx?$/.test(entry.name)
              ? [join(dir, entry.name)]
              : [],
    );

const LAZY = [
    ts.SyntaxKind.AmpersandAmpersandToken,
    ts.SyntaxKind.BarBarToken,
    ts.SyntaxKind.QuestionQuestionToken,
];

const misplacedHooks = (file: string, text: string) => {
    const source = ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
    );
    const found: string[] = [];
    const checkBody = (body: ts.Node) => {
        let returned = false;
        const visit = (node: ts.Node, maybe: boolean): void => {
            if (ts.isFunctionLike(node)) return;
            if (ts.isCallExpression(node)) {
                const { expression } = node;
                const name = ts.isIdentifier(expression)
                    ? expression.text
                    : ts.isPropertyAccessExpression(expression)
                      ? expression.name.text
                      : "";
                if (
                    /^use[A-Z]/.test(name) &&
                    !NO_HOOKS.includes(name) &&
                    (returned || maybe)
                ) {
                    const { line } = source.getLineAndCharacterOfPosition(
                        node.getStart(),
                    );
                    found.push(`${file}:${line + 1} ${name}`);
                }
            }
            const [always, sometimes]: (readonly ts.Node[])[] =
                ts.isIfStatement(node)
                    ? [
                          [node.expression],
                          [node.thenStatement, node.elseStatement].filter(
                              (x) => x !== undefined,
                          ),
                      ]
                    : ts.isConditionalExpression(node)
                      ? [[node.condition], [node.whenTrue, node.whenFalse]]
                      : ts.isBinaryExpression(node) &&
                          LAZY.includes(node.operatorToken.kind)
                        ? [[node.left], [node.right]]
                        : [node.getChildren(), []];
            always.forEach((child) => visit(child, maybe));
            sometimes.forEach((child) => visit(child, true));
            if (ts.isReturnStatement(node)) returned = true;
        };
        visit(body, false);
    };
    const findBodies = (node: ts.Node) => {
        if (ts.isFunctionLike(node) && "body" in node && node.body) {
            checkBody(node.body as ts.Node);
        }
        ts.forEachChild(node, findBodies);
    };
    findBodies(source);
    return found;
};

it("finds a hook which is not always called", () => {
    const early = "const A = () => { if (x) return null; useStore(y); };";
    const lazy = "const A = () => { const b = x && useStore(y); };";
    const fine = "const A = () => { const b = !!useStore(y); return b; };";
    expect(misplacedHooks("a.tsx", early)).toEqual(["a.tsx:1 useStore"]);
    expect(misplacedHooks("a.tsx", lazy)).toEqual(["a.tsx:1 useStore"]);
    expect(misplacedHooks("a.tsx", fine)).toEqual([]);
});

it("calls every hook always and in the same order", () => {
    const wrong = filesIn("src").flatMap((file) =>
        misplacedHooks(file, readFileSync(file, "utf8")),
    );
    expect(wrong).toEqual([]);
});
