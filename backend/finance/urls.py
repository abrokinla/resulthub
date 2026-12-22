from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register('finance/fees', views.FeeItemViewSet, basename='fee-item')
router.register('finance/discounts', views.DiscountViewSet, basename='discount')
router.register('finance/payments', views.PaymentViewSet, basename='payment')
router.register('finance/expenses', views.ExpenseViewSet, basename='expense')

urlpatterns = [
    path('finance/summary/', views.finance_summary, name='finance-summary'),
    path('finance/ledger/', views.finance_ledger, name='finance-ledger'),
] + router.urls
