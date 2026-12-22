from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register('classes', views.ClassGroupViewSet, basename='class')
router.register('subjects', views.SubjectViewSet, basename='subject')
router.register('class-subjects', views.ClassSubjectViewSet, basename='class-subject')
router.register('students', views.StudentViewSet, basename='student')
router.register('student-subjects', views.StudentSubjectViewSet, basename='student-subject')

urlpatterns = router.urls
