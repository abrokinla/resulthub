from django.urls import path

from . import views

urlpatterns = [
    path('analytics/admin/', views.admin_analytics, name='analytics-admin'),
    path('analytics/teacher/', views.teacher_analytics, name='analytics-teacher'),
]
