from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register('terms', views.TermViewSet, basename='term')

urlpatterns = [
    path('school/', views.school_detail, name='school-detail'),
    path('school-config/', views.school_config, name='school-config'),
]
urlpatterns += router.urls
