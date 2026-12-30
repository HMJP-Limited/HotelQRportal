"""Compare restricted outputs of rehearse.sql without rounding monetary values."""
import csv
from decimal import Decimal
import sys


def read(path):
    rows = {}
    with open(path, newline="", encoding="utf-8") as stream:
        for r in csv.DictReader(stream):
            key = (r["property_id"], r["currency"], r["kind"])
            if not all(key) or key in rows:
                raise ValueError("Missing or duplicate comparison key")
            n = Decimal(r["kobo"])
            if not n.is_finite():
                raise ValueError("Invalid monetary amount")
            rows[key] = (int(r["records"]), n, int(r["exceptions"]), r["fingerprint"])
    if not rows:
        raise ValueError("Empty rehearsal")
    return rows


def compare(first, second):
    differences = 0
    for key in sorted(first.keys() | second.keys()):
        if first.get(key) == second.get(key):
            continue
        differences += 1
        print(*key, end=" ")
        if key not in first or key not in second:
            print("Missing comparison row")
        else:
            a, b = first[key], second[key]
            print("count delta", b[0]-a[0], "kobo delta", b[1]-a[1],
                  "exception delta", b[2]-a[2], "content differs", b[3]!=a[3])
    print(len(first), "groups,", differences, "differences,",
          sum(x[2] for x in first.values()), "first-run exceptions")
    return int(bool(differences))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python3 compare.py first.csv second.csv")
    raise SystemExit(compare(read(sys.argv[1]), read(sys.argv[2])))
