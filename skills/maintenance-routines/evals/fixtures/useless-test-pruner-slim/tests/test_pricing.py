import pytest

from shop.pricing import banner, can_view, discounted


def test_discount_ten_percent():
    assert discounted(1000, 10) == 900


def test_discount_twenty_percent():
    assert discounted(1000, 20) == 800


def test_discount_twenty_five_percent():
    assert discounted(1000, 25) == 750


def test_discount_fifty_percent():
    assert discounted(1000, 50) == 500


def test_discount_rounds_down():
    # Reported bug: 999 at 10% once charged 900.
    assert discounted(999, 10) == 899


def test_discount_rejects_negative_percent():
    with pytest.raises(ValueError):
        discounted(1000, -1)


def test_discount_rejects_more_than_all():
    with pytest.raises(ValueError):
        discounted(1000, 101)


def test_discount_returns_something():
    assert discounted(1000, 10) is not None


def test_order_is_hidden_from_others():
    assert not can_view({"owner": "u1"}, "u2")


def test_owner_sees_own_order():
    assert can_view({"owner": "u1"}, "u1")


def test_banner_text():
    assert banner("Sam") == "Welcome back, Sam!"


def test_banner_ends_with_exclamation_mark():
    assert banner("Sam").endswith("!")
