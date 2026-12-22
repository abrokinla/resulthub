from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from . import views

urlpatterns = [
    path('auth/register/', views.register_school, name='register-school'),
    path('auth/login/', views.login, name='login'),
    path('auth/refresh/', TokenRefreshView.as_view(), name='token-refresh'),
    path('auth/me/', views.me, name='me'),
    path('auth/change-password/', views.change_password, name='change-password'),
    path('users/', views.UserListCreateView.as_view(), name='users'),
    path('users/<uuid:pk>/', views.UserDetailView.as_view(), name='user-detail'),
]
