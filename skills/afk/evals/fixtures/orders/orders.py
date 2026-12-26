import json
from pathlib import Path

DATA = Path(__file__).parent / "data" / "orders.json"


def load(path=DATA):
    return json.loads(Path(path).read_text())


def money(cents):
    return f"€{cents / 100:.2f}"
