def discounted(cents: int, percent: int) -> int:
    """Price after a percentage discount, rounded down to whole cents."""
    if not 0 <= percent <= 100:
        raise ValueError("percent must be from 0 to 100")
    return cents * (100 - percent) // 100


def can_view(order: dict, user_id: str) -> bool:
    """An order is visible to its owner only."""
    return order["owner"] == user_id


def banner(name: str) -> str:
    return f"Welcome back, {name}!"
