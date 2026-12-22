import math
import re
import secrets
import string
from datetime import timedelta


def normalize_phone(raw: str | None) -> str:
    """Normalize phone numbers to a consistent international-ish format.

    Accepts local Nigerian formats (0803..., 803..., 234803...) and
    international numbers (+234...). Raises ValueError if it doesn't look
    like a phone number.
    """
    if not raw:
        raise ValueError('Phone number is required')
    digits = re.sub(r'\D', '', str(raw).strip())
    if not digits:
        raise ValueError('Invalid phone number')

    if digits.startswith('234') and len(digits) == 13:
        return f'+{digits}'
    if digits.startswith('0') and len(digits) == 11:
        return f'+234{digits[1:]}'
    if len(digits) == 10:
        return f'+234{digits}'
    if 10 <= len(digits) <= 15:
        return f'+{digits}'
    raise ValueError('Invalid phone number')


def phone_search_variants(raw: str | None) -> list[str]:
    """Return plausible stored phone values for identifier lookups."""
    variants = set()
    if not raw:
        return []
    cleaned = str(raw).strip()
    variants.add(cleaned)
    if cleaned:
        variants.add(cleaned.replace(' ', '').replace('-', ''))
    try:
        norm = normalize_phone(raw)
        variants.add(norm)
        variants.add(norm.lstrip('+'))
        if norm.startswith('+234'):
            local = '0' + norm[4:]
            variants.add(local)
            variants.add(local[1:])
    except ValueError:
        pass
    return list(variants)


def generate_password(length: int = 10) -> str:
    alphabet = string.ascii_letters + string.digits
    return ''.join(secrets.choice(alphabet) for _ in range(length))


def term_meta(start_date, end_date):
    """Return week metadata and an automatically-derived mid-term date."""
    total_days = (end_date - start_date).days + 1
    if total_days < 1:
        return {
            'total_weeks': 0,
            'mid_term_date': start_date,
            'mid_term_week': 1,
            'weeks': [],
        }
    total_weeks = max(1, math.ceil(total_days / 7))
    mid_term_date = start_date + timedelta(days=(total_days - 1) // 2)
    mid_term_week = max(1, min(total_weeks, ((mid_term_date - start_date).days // 7) + 1))
    weeks = []
    for i in range(1, total_weeks + 1):
        week_start = start_date + timedelta(days=(i - 1) * 7)
        week_end_uncapped = week_start + timedelta(days=6)
        week_end = min(week_end_uncapped, end_date)
        weeks.append({
            'number': i,
            'start_date': week_start.isoformat(),
            'end_date': week_end.isoformat(),
            'is_midterm': i == mid_term_week,
        })
    return {
        'total_weeks': total_weeks,
        'mid_term_date': mid_term_date.isoformat(),
        'mid_term_week': mid_term_week,
        'weeks': weeks,
    }
