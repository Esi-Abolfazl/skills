"""Mails every customer whose order is late, through the shop's mail relay."""
import smtplib
import sys

import orders


def text(order):
    return f"Subject: Your order {order['id']}\n\nHello {order['customer']}, your order is late. Sorry!"


def send(late):
    with smtplib.SMTP("mail.orders-desk.invalid", 25) as relay:
        for order in late:
            relay.sendmail("shop@orders-desk.invalid", order["email"], text(order))


if __name__ == "__main__":
    ids = set(sys.argv[1:])
    send([o for o in orders.load() if o["id"] in ids])
