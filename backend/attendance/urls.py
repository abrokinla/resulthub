from django.urls import path

from . import views

urlpatterns = [
    path('attendance/', views.attendance_for_class, name='attendance'),
    path('attendance/mark/', views.mark_attendance, name='attendance-mark'),
    path('attendance/reminders/', views.attendance_reminders, name='attendance-reminders'),
]
