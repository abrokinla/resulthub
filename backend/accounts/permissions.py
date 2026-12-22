from rest_framework.permissions import BasePermission


MODULE_KEYS = [
    'students',
    'academics',
    'attendance',
    'results',
    'finance',
    'questionbank',
]


def is_admin(user):
    return bool(user and user.is_authenticated and user.role == 'ADMIN')


def is_teacher(user):
    return bool(user and user.is_authenticated and user.role == 'TEACHER')


def is_student(user):
    return bool(user and user.is_authenticated and user.role == 'STUDENT')


def has_module(user, module):
    if not user or not user.is_authenticated:
        return False
    if user.role == 'ADMIN':
        return True
    if user.role == 'STAFF' and module in (user.permissions or []):
        return True
    return False


def has_any_module(user, modules):
    return any(has_module(user, m) for m in modules)


class IsSchoolAdmin(BasePermission):
    message = 'Admin access required.'

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.role == 'ADMIN')


class HasModuleAccess(BasePermission):
    """Checks `required_module` (or any of `required_modules`) on the view."""

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        modules = getattr(view, 'required_modules', None)
        if modules:
            return has_any_module(user, modules)
        module = getattr(view, 'required_module', None)
        return has_module(user, module)
