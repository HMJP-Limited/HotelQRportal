"""Offline agreement examples for one synthetic room pool. No partner or DB access."""
import json
from datetime import date, timedelta
from pathlib import Path


def check(condition):
    if not condition:
        raise ValueError("Invalid synthetic agreement or event")


def labels(obj, keys):
    check(isinstance(obj, dict) and set(obj) == set(keys.split()))
    check(all(isinstance(x, str) and x.strip() for x in obj.values()))


def simulate(config):
    check(set(config) == set("environment mapping local units protected max_age_seconds events".split()))
    check(config["environment"] == "synthetic")
    labels(config["mapping"], "partner property room rate tax currency")
    labels(config["local"], "property type plan tax")
    check(config["mapping"]["partner"] == "TEST")
    units, protected, limit = (config[k] for k in ("units", "protected", "max_age_seconds"))
    check(all(type(n) is int for n in (units, protected, limit)))
    check(0 <= protected <= units and limit > 0)
    check(isinstance(config["events"], list) and config["events"])
    seen, active, revisions = {}, {}, {}
    stopped = False

    def process(event):
        nonlocal stopped
        labels({k: event[k] for k in ("id", "booking", "action")}, "id booking action")
        key, ref, op = event["id"], event["booking"], event["action"]
        check(op in ("create", "amend", "cancel"))
        fields = set("id booking revision action age_seconds".split())
        if op != "cancel":
            fields.update(("arrival", "departure"))
        check(set(event) == fields)
        age, revision = event["age_seconds"], event["revision"]
        check(type(age) is int and age >= 0 and type(revision) is int and revision > 0)
        if key in seen:
            return "duplicate" if seen[key] == event else "conflict"
        if stopped or age > limit:
            stopped = True
            return "stop-sale"
        if revision != revisions.get(ref, 0) + 1:
            return "review-revision"
        if (op == "create" and ref in revisions) or (op != "create" and ref not in active):
            return "review-state"
        if op == "cancel":
            del active[ref]
        else:
            start, end = (date.fromisoformat(event[k]) for k in ("arrival", "departure"))
            check(1 <= (end - start).days <= 365)
            nights = {start + timedelta(days=i) for i in range((end - start).days)}
            for night in nights:
                used = sum(night in stay for other, stay in active.items() if other != ref)
                if used >= units - protected:
                    return "no-capacity"
            active[ref] = nights
        revisions[ref] = revision
        seen[key] = event
        return op

    outcomes = [process(event) for event in config["events"]]
    return {"outcomes": outcomes, "active": len(active), "live_writes": False}


if __name__ == "__main__":
    print(json.dumps(simulate(json.loads(Path(__file__).with_name("sample.json").read_text()))))
