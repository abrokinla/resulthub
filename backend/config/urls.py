from django.conf import settings
from django.conf.urls.static import static
from django.urls import path, include

urlpatterns = [
    path('api/v1/', include('accounts.urls')),
    path('api/v1/', include('schools.urls')),
    path('api/v1/', include('academics.urls')),
    path('api/v1/', include('attendance.urls')),
    path('api/v1/', include('assessment.urls')),
    path('api/v1/', include('finance.urls')),
    path('api/v1/', include('questionbank.urls')),
    path('api/v1/', include('analytics.urls')),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
