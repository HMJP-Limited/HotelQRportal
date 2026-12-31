"""P08-14 fictional shadow ledger rehearsal. No production imports or writes."""
import csv
import sys
from collections import Counter

FIELDS = ("room", "arrival", "departure", "state", "verified_kobo", "pending_kobo")


def compare(book, shadow):
    expected = {r[0]: r[1:] for r in book}
    if len(expected) != len(book):
        raise ValueError("Duplicate reference in authoritative book")
    counts = Counter(r[0] for r in shadow)
    observed = {r[0]: r[1:] for r in shadow}
    for key in sorted(expected.keys() | observed.keys()):
        if counts[key] > 1:
            yield key, "duplicate"
        elif key not in expected:
            yield key, "unexpected"
        elif key not in observed:
            yield key, "missing"
        else:
            gaps = [k for k, a, b in zip(FIELDS, expected[key], observed[key], strict=True) if a != b]
            yield key, ", ".join(gaps) or "match"


def run():
    # Synthetic two-night window and balances in kobo.
    book = [(f"T{i}", f"R{i}", "D1", "D3", "held", 1000000, 500000) for i in range(1, 9)]
    shadow = list(book)
    for i, field, value in [(1, 1, "R9"), (2, 3, "D4"), (3, 4, "cancelled"),
                            (4, 5, 999999), (5, 5, 1000001), (6, 6, 0)]:
        row = list(shadow[i])
        row[field] = value
        shadow[i] = tuple(row)
    shadow[-1] = shadow[0]
    shadow.append(("T9", "R10", "D1", "D3", "held", 0, 0))
    first = dict(compare(book, shadow))
    assert first == {"T1": "duplicate", "T2": "room", "T3": "departure", "T4": "state",
                     "T5": "verified_kobo", "T6": "verified_kobo", "T7": "pending_kobo",
                     "T8": "missing", "T9": "unexpected"}
    assert sum(r[5] for r in book) == sum(r[5] for r in shadow)
    # Reconstruct the practice copy from the adjudicated fixture. Never overwrite a real ledger.
    corrected = dict(compare(book, list(reversed(book))))
    assert len(corrected) == 8 and set(corrected.values()) == {"match"}
    out = csv.writer(sys.stdout, lineterminator="\n")
    out.writerow(["Fictional reference", "First comparison", "After fixture reset"])
    for key, issue in first.items():
        out.writerow([key, issue, corrected.get(key, "removed from training copy")])


if __name__ == "__main__":
    run()
