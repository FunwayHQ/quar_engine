#!/usr/bin/env python3
"""
Simple HTTPS server for trying the site on a phone in the same network.
Generates a self-signed certificate automatically.

It hands out the site (docs/) and nothing else of the checkout: until
2026-12-23 it served all of it, the certificate's private key and the git
history with it, to anyone on the network. Folders are not listed.
"""

import http.server
import ssl
import os
import subprocess
import sys

PORT = 8443
SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'docs')
CERT_FILE = '.dev-cert.pem'
KEY_FILE = '.dev-key.pem'

def generate_cert():
    """Generate a self-signed certificate for local development."""
    if os.path.exists(CERT_FILE) and os.path.exists(KEY_FILE):
        print(f"Using existing certificate: {CERT_FILE}")
        return

    print("Generating self-signed certificate...")

    # Get local IP for the certificate
    import socket
    hostname = socket.gethostname()
    local_ip = socket.gethostbyname(hostname)

    cmd = [
        'openssl', 'req', '-x509', '-newkey', 'rsa:2048',
        '-keyout', KEY_FILE,
        '-out', CERT_FILE,
        '-days', '365',
        '-nodes',
        '-subj', f'/CN=localhost',
        '-addext', f'subjectAltName=DNS:localhost,IP:127.0.0.1,IP:{local_ip}'
    ]

    try:
        subprocess.run(cmd, check=True, capture_output=True)
        os.chmod(KEY_FILE, 0o600)
        print(f"Certificate generated for localhost and {local_ip}")
    except subprocess.CalledProcessError as e:
        print(f"Error generating certificate: {e}")
        print("Trying simpler command...")
        # Fallback for older openssl versions
        cmd = [
            'openssl', 'req', '-x509', '-newkey', 'rsa:2048',
            '-keyout', KEY_FILE,
            '-out', CERT_FILE,
            '-days', '365',
            '-nodes',
            '-subj', '/CN=localhost'
        ]
        subprocess.run(cmd, check=True)
        os.chmod(KEY_FILE, 0o600)
        print("Certificate generated (localhost only)")

def get_local_ip():
    """Get the local IP address."""
    import socket
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('8.8.8.8', 80))
        ip = s.getsockname()[0]
    except Exception:
        ip = '127.0.0.1'
    finally:
        s.close()
    return ip

class Site(http.server.SimpleHTTPRequestHandler):
    """The files of docs/, under the address they had when the whole
    checkout was served (/docs/...) as well."""

    def __init__(self, *args, **options):
        super().__init__(*args, directory=SITE, **options)

    def translate_path(self, path):
        if path == '/docs' or path.startswith('/docs/'):
            path = path[len('/docs'):] or '/'
        return super().translate_path(path)

    def send_head(self):
        # Nothing hidden, and nothing a link leads to outside the site.
        real = os.path.realpath(self.translate_path(self.path))
        inside = real == os.path.realpath(SITE) or real.startswith(os.path.realpath(SITE) + os.sep)
        hidden = any(part.startswith('.') for part in os.path.relpath(real, os.path.realpath(SITE)).split(os.sep) if part != '.')
        if not inside or hidden:
            self.send_error(http.HTTPStatus.NOT_FOUND)
            return None
        return super().send_head()

    def list_directory(self, path):
        self.send_error(http.HTTPStatus.NOT_FOUND)
        return None


def main():
    # The certificate is kept beside this script, wherever it is run from.
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    generate_cert()

    local_ip = get_local_ip()

    # Create SSL context
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(CERT_FILE, KEY_FILE)

    # Create and configure server
    server = http.server.ThreadingHTTPServer(('0.0.0.0', PORT), Site)
    server.socket = context.wrap_socket(server.socket, server_side=True)

    print(f"""
QUAR Engine, served over HTTPS (a phone only hands out its camera and
motion sensors to a secure page).

  On this computer:  https://localhost:{PORT}/
  On your phone:     https://{local_ip}:{PORT}/

The phone will warn about the certificate, which this script made itself.
Choose "Advanced", then "Proceed".
""")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")

if __name__ == '__main__':
    main()
