"""Answers the one Stripe call the API makes (POST /v1/checkout/sessions) during the ZAP scan."""

import json
from http.server import BaseHTTPRequestHandler, HTTPServer


class FakeStripe(BaseHTTPRequestHandler):
    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if self.path != "/v1/checkout/sessions":
            self.send_error(404)
            return
        body = json.dumps({"id": "cs_test_zap", "url": "https://checkout.stripe.com/c/pay/cs_test_zap"}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


HTTPServer(("127.0.0.1", 12111), FakeStripe).serve_forever()
