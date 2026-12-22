import re
from django.utils.text import slugify
from .models import School


def unique_school_slug(name: str) -> str:
    base = slugify(name)[:100] or 'school'
    candidate = base
    counter = 2
    while School.objects.filter(slug=candidate).exists():
        candidate = f'{base}-{counter}'
        counter += 1
    return candidate


def unique_school_code(name: str) -> str:
    base = re.sub(r'[^A-Za-z0-9]', '', name).upper()[:4] or 'SCH'
    candidate = base
    counter = 2
    while School.objects.filter(code=candidate).exists():
        candidate = f'{base}{counter}'
        counter += 1
    return candidate[:20]
