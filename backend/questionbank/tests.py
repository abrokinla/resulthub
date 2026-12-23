import socket
from unittest.mock import patch

from django.test import SimpleTestCase

from questionbank.views import _fetch_image, _is_public_http_url


class QuestionBankUrlSafetyTests(SimpleTestCase):
    def test_rejects_non_http_schemes_and_invalid_urls(self):
        for url in [
            '',
            'file:///etc/passwd',
            'ftp://example.com/image.jpg',
            'javascript:alert(1)',
            'http:///nohost',
        ]:
            self.assertFalse(_is_public_http_url(url), url)

    def test_rejects_non_public_ip_resolutions(self):
        for address in [
            '127.0.0.1',
            '10.0.0.5',
            '172.16.0.5',
            '192.168.1.10',
            '169.254.169.254',
            '::1',
            'fc00::1',
        ]:
            family = socket.AF_INET6 if ':' in address else socket.AF_INET
            infos = [(family, socket.SOCK_STREAM, 6, '', (address, 443))]
            with patch('questionbank.views.socket.getaddrinfo', return_value=infos):
                self.assertFalse(_is_public_http_url('https://example.com/image.jpg'), address)

    def test_rejects_mixed_public_and_private_resolutions(self):
        infos = [
            (socket.AF_INET, socket.SOCK_STREAM, 6, '', ('93.184.216.34', 443)),
            (socket.AF_INET, socket.SOCK_STREAM, 6, '', ('127.0.0.1', 443)),
        ]
        with patch('questionbank.views.socket.getaddrinfo', return_value=infos):
            self.assertFalse(_is_public_http_url('https://example.com/image.jpg'))

    @patch(
        'questionbank.views.socket.getaddrinfo',
        return_value=[(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('93.184.216.34', 443))],
    )
    def test_accepts_public_http_resolution(self, _getaddrinfo):
        self.assertTrue(_is_public_http_url('https://example.com/image.jpg'))

    @patch('questionbank.views.socket.getaddrinfo', side_effect=socket.gaierror)
    def test_rejects_unresolvable_host(self, _getaddrinfo):
        self.assertFalse(_is_public_http_url('https://does-not-resolve.invalid/image.jpg'))

    def test_fetch_image_rejects_private_host_without_request(self):
        infos = [(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('127.0.0.1', 80))]
        with patch('questionbank.views.socket.getaddrinfo', return_value=infos):
            self.assertIsNone(_fetch_image('http://127.0.0.1/private.png'))
