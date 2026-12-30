import contextlib
import io
import unittest
from decimal import Decimal
from compare import compare


class Comparison(unittest.TestCase):
    def test_drift(self):
        key = ('site', 'NGN', 'advance')
        source = {key: (2, Decimal('123456'), 0, 'A')}
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(compare(source, source), 0)
            for change in [
                {},
                {key: (2, Decimal('123457'), 0, 'A')},
                {key: (3, Decimal('123456'), 0, 'A')},
                {key: (2, Decimal('123456'), 0, 'B')},
                {key: (2, Decimal('123456'), 1, 'A')},
                {('other', 'NGN', 'advance'): source[key]},
            ]:
                self.assertEqual(compare(source, change), 1)


if __name__ == '__main__':
    unittest.main()
