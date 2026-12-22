from django.urls import path

from . import views

urlpatterns = [
    path('assessment/scores/', views.ScoreSheetView.as_view(), name='scores'),
    path('assessment/scores/bulk/', views.bulk_scores, name='scores-bulk'),
    path('assessment/results/', views.class_results, name='class-results'),
    path('assessment/results/my/', views.my_result, name='my-result'),
]
