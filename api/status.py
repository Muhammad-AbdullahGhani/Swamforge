"""Vercel function: tells the page it is running as a hosted demo (no live evolution) and whether Claude is connected."""
import json
import os
from http.server import BaseHTTPRequestHandler


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        data = json.dumps(dict(claude=bool(os.environ.get('ANTHROPIC_API_KEY')), static=True, live=False)).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)
