"""Offline P09-18 batch comparison. No network, posting, or activation."""
import csv
import json
import re
import sys

FIELDS = "gross commission refunds settlement revenue".split()
HEADER = ["batch", "source", *FIELDS, "adjustment"]
SOURCES = {"control", "partner", "accounts"}
REQUIRED = {
    "control": set(FIELDS) - {"settlement"},
    "partner": set(FIELDS) - {"revenue"},
    "accounts": set(FIELDS),
}


def compare(stream):
    reader = csv.DictReader(stream, strict=True)
    if reader.fieldnames != HEADER:
        raise ValueError("Use the exact template header")
    batches = {}
    for row in reader:
        key, source = row["batch"], row["source"]
        if (None in row or None in row.values() or source not in SOURCES
                or not re.fullmatch(r"[A-Za-z0-9_-]{1,48}", key)):
            raise ValueError(f"Invalid identifiers or columns on line {reader.line_num}")
        group = batches.setdefault(key, {})
        if source in group:
            raise ValueError(f"Repeated source on line {reader.line_num}")
        amounts = {}
        for field in HEADER[2:]:
            raw = row[field]
            if raw == "" and field not in REQUIRED[source] and field != "adjustment":
                continue
            pattern = r"-?[0-9]{1,16}" if field in ("adjustment", "settlement", "revenue") else r"[0-9]{1,16}"
            if not re.fullmatch(pattern, raw):
                raise ValueError(f"Invalid kobo for {field} on line {reader.line_num}")
            amounts[field] = int(raw)
        group[source] = amounts
    if not batches:
        raise ValueError("Empty batch file")
    result = []
    for batch, group in batches.items():
        missing = sorted(SOURCES - set(group))
        flags = ["missing " + x for x in missing]
        if not missing:
            expected = group["control"].copy()
            net = expected["gross"] - expected["commission"] - expected["refunds"] + expected["adjustment"]
            expected["settlement"] = net
            for source, row in group.items():
                for field, value in row.items():
                    if value != expected[field]:
                        flags.append(f"{source} {field} delta {value - expected[field]:+d} kobo")
        result.append({"batch": batch, "differences": flags, "status": "REVIEW" if flags else "MATCH"})
    return result


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python3 settlement.py input.csv")
    try:
        with open(sys.argv[1], newline="", encoding="utf-8-sig") as f:
            checks = compare(f)
    except (ValueError, csv.Error, OSError) as exc:
        sys.exit(str(exc))
    print(json.dumps(checks, indent=2))
    sys.exit(2 if any(c["differences"] for c in checks) else 0)
