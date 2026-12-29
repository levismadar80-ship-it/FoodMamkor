# .claude/rules/rtl.md: notes

## RTL rules

- Every positional class, every map layer, every password input has to be thought through — physical left/right don't mean what they look like on an RTL page.

## Intentional physical-property exceptions (keep as-is, add `// rtl-ok` comment)

- Each exception exists because the surrounding element is `dir="ltr"` or the property is logically symmetric (horizontal center).

## The full live table (MEH-2093 chunk C · MEH-3169 names)

- Custom cursor dot: the native pointer is hidden site-wide, so an overlay that ties the dot leaves no pointer at all (MEH-2300).

## A block that carries `dir="auto"` (MEH-4467, 28/12/2026)

A name that starts in English lands on the other side of its card: the text side
follows the element's own direction. Put the text in a `<bdi>` inside the block.
`frontend/__tests__/BlockDirAutoGuard.test.js` fails it.
