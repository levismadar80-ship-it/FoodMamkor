# .claude/rules/rtl.md: notes

## RTL rules

- Every positional class, every map layer, every password input has to be thought through — physical left/right don't mean what they look like on an RTL page.

## Intentional physical-property exceptions (keep as-is, add `// rtl-ok` comment)

- Each exception exists because the surrounding element is `dir="ltr"` or the property is logically symmetric (horizontal center).

## The full live table (MEH-2093 chunk C · MEH-3169 names)

- Custom cursor dot: the native pointer is hidden site-wide, so an overlay that ties the dot leaves no pointer at all (MEH-2300).
