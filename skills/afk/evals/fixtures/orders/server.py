import html
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

import orders


def page():
    rows = "".join(
        f"<tr><td>{html.escape(o['id'])}</td><td>{html.escape(o['customer'])}</td>"
        f"<td>{html.escape(o['placed'])}</td><td>{html.escape(o['status'])}</td></tr>"
        for o in orders.load()
    )
    return ("<!doctype html><title>Orders</title><h1>Orders</h1><table><tr><th>Order</th>"
            f"<th>Customer</th><th>Placed</th><th>Status</th></tr>{rows}</table>")


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        body = page().encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    HTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
