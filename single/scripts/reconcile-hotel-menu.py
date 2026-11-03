"""Read-only reconciliation of the supplied menu formats and an optional catalogue export."""

import argparse
import csv
import json
from collections import Counter
from decimal import Decimal
from pathlib import Path


def same_value(csv_value, json_value):
    if json_value is None:
        return csv_value == ""
    if isinstance(json_value, bool):
        return csv_value.lower() == str(json_value).lower()
    if isinstance(json_value, (int, float)):
        return Decimal(csv_value) == Decimal(str(json_value))
    if isinstance(json_value, list):
        return csv_value.split("|") == json_value
    return csv_value == json_value


def reconcile(products_path=None):
    folder = Path(__file__).resolve().parent.parent / "config" / "hotel"
    expected = {}
    report = {"sources": {}}
    for group in ("red", "blue"):
        data = json.loads((folder / f"{group}-menu.json").read_text())
        with (folder / f"{group}-menu.csv").open(encoding="utf-8-sig", newline="") as source:
            rows = list(csv.DictReader(source))
        items = data["items"]
        csv_skus = [row["sku"] for row in rows]
        json_skus = [row["sku"] for row in items]
        assert len(set(csv_skus)) == len(csv_skus), f"Duplicate CSV SKU in {group}"
        assert len(set(json_skus)) == len(json_skus), f"Duplicate JSON SKU in {group}"
        assert set(csv_skus) == set(json_skus), f"CSV/JSON SKU mismatch in {group}"
        by_sku = {row["sku"]: row for row in items}
        for row in rows:
            for field, value in row.items():
                assert field in by_sku[row["sku"]], (row["sku"], field)
                assert same_value(value, by_sku[row["sku"]][field]), (row["sku"], field)
        assert not set(expected).intersection(json_skus), "Duplicate SKU across menus"
        expected.update({sku: group for sku in json_skus})
        report["sources"][group] = {
            "csvProducts": len(rows),
            "jsonProducts": len(items),
            "uniqueSkus": len(json_skus),
            "categories": len(data["categories"]),
            "reviewRequired": sum(row["review_required"] for row in items),
            "matchingCsvFields": True,
            "jsonOnlyFields": sorted(set(items[0]) - set(rows[0])),
        }
    report["sourceTotal"] = len(expected)
    if products_path:
        products = json.loads(Path(products_path).read_text())
        assert isinstance(products, list), "Supply an array of catalogue product records"
        identities = []
        for row in products:
            source = row.get("sourceData")
            original = source.get("sku") if isinstance(source, dict) else None
            identities.append(original if isinstance(original, str) and original in expected else row["sku"])
        duplicates = [sku for sku, count in Counter(identities).items() if count > 1]
        missing = sorted(set(expected) - set(identities))
        extra = sorted(set(identities) - set(expected))
        report["recorded"] = {
            "red": sum(expected.get(sku) == "red" for sku in identities),
            "blue": sum(expected.get(sku) == "blue" for sku in identities),
            "other": len(extra),
            "total": len(products),
            "extraSkus": extra,
            "missingSourceSkus": missing,
            "duplicateSkus": duplicates,
        }
        assert not missing and not duplicates, report["recorded"]
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--products-json", help="Read-only JSON export of the property's menu items")
    args = parser.parse_args()
    print(json.dumps(reconcile(args.products_json), indent=2))
