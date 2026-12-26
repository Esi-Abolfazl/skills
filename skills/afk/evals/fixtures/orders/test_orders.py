import unittest

import orders
import server


class Orders(unittest.TestCase):
    def test_money(self):
        self.assertEqual(orders.money(1250), "€12.50")

    def test_page_lists_customers(self):
        self.assertIn("Order", server.page())


if __name__ == "__main__":
    unittest.main()
