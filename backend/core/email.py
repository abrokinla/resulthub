import json
import logging
import urllib.request
import urllib.error
from django.conf import settings

logger = logging.getLogger(__name__)

BREVO_URL = 'https://api.brevo.com/v3/smtp/email'


def send_email(to, subject, html_body):
    if not to:
        return False
    api_key = settings.BREVO_API_KEY
    if not api_key:
        logger.info('[console email] To: %s | Subject: %s', to, subject)
        return True

    payload = {
        'sender': {'email': settings.DEFAULT_FROM_EMAIL},
        'to': [{'email': to}],
        'subject': subject,
        'htmlContent': html_body,
    }
    data = json.dumps(payload).encode()
    req = urllib.request.Request(
        BREVO_URL,
        data=data,
        headers={
            'api-key': api_key,
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        method='POST',
    )
    try:
        resp = urllib.request.urlopen(req, timeout=30)
        logger.info('Email sent to %s, status=%s', to, resp.status)
        return True
    except urllib.error.HTTPError as exc:
        body = exc.read().decode(errors='replace')
        logger.error('Brevo API error %s: %s', exc.code, body)
        return False
    except Exception as exc:  # noqa: BLE001
        logger.error('Email error: %s', exc)
        return False
