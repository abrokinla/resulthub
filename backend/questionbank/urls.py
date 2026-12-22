from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register('curriculum/weeks', views.CurriculumWeekViewSet, basename='curriculum-week')
router.register('curriculum/questions', views.QuestionViewSet, basename='question')

urlpatterns = [
    path('curriculum/questions/random/', views.random_questions, name='random-questions'),
    path('curriculum/export/', views.export_docx, name='export-docx'),
] + router.urls
