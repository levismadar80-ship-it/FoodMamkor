import importlib.util
from pathlib import Path
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / "check-icu-parity.py"
SPEC = importlib.util.spec_from_file_location("check_icu_parity", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class ParsePluralSelectorsTest(unittest.TestCase):
    def test_contraction_does_not_hide_later_plural_branches(self):
        value = "{count, plural, one {weren't requested once} other {# times}}"
        self.assertEqual(MODULE.parse_plural_selectors(value), ["one", "other"])

    def test_apostrophe_quoted_braces_do_not_change_nesting(self):
        value = "{count, plural, one {'{'literal'}'} other {# items}}"
        self.assertEqual(MODULE.parse_plural_selectors(value), ["one", "other"])


if __name__ == "__main__":
    unittest.main()
