from rest_framework import status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from accounts.permissions import IsSchoolAdmin, is_admin
from .models import DEFAULT_RATING_SCALE, SchoolConfig, Term
from .serializers import SchoolSerializer, SchoolConfigSerializer, TermSerializer


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def school_detail(request):
    school = request.user.school
    if not school:
        return Response({'error': 'No school associated with this account.'}, status=status.HTTP_400_BAD_REQUEST)
    if request.method == 'GET':
        return Response(SchoolSerializer(school).data)
    if not is_admin(request.user):
        return Response({'error': 'Admin access required.'}, status=status.HTTP_403_FORBIDDEN)
    serializer = SchoolSerializer(school, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def school_config(request):
    school = request.user.school
    if not school:
        return Response({'error': 'No school associated with this account.'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        config = school.config
    except SchoolConfig.DoesNotExist:
        return Response({'error': 'School configuration not found.'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response(SchoolConfigSerializer(config).data)
    if not is_admin(request.user):
        return Response({'error': 'Admin access required.'}, status=status.HTTP_403_FORBIDDEN)
    serializer = SchoolConfigSerializer(config, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


class TermViewSet(viewsets.ModelViewSet):
    serializer_class = TermSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve', 'current'):
            return [IsAuthenticated()]
        return [IsSchoolAdmin()]

    def get_queryset(self):
        user = self.request.user
        if not user.school_id:
            return Term.objects.none()
        return Term.objects.filter(school_id=user.school_id)

    def _make_current_if_needed(self, term):
        if term.is_current:
            Term.objects.filter(school=term.school).exclude(pk=term.pk).update(is_current=False)

    def perform_create(self, serializer):
        school = self.request.user.school
        is_current = serializer.validated_data.get('is_current', False)
        if not Term.objects.filter(school=school).exists():
            is_current = True
        if is_current:
            Term.objects.filter(school=school).update(is_current=False)
        serializer.save(school=school, is_current=is_current)

    def perform_update(self, serializer):
        term = serializer.save()
        self._make_current_if_needed(term)

    def destroy(self, request, *args, **kwargs):
        term = self.get_object()
        if term.is_current:
            return Response(
                {'error': 'Set another term as current before deleting this one.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=['get'])
    def current(self, request):
        user = request.user
        if not user.school_id:
            return Response(None)
        term = Term.objects.filter(school_id=user.school_id, is_current=True).first()
        if not term:
            return Response(None)
        return Response(TermSerializer(term).data)

    @action(detail=True, methods=['post'], url_path='set-current')
    def set_current(self, request, pk=None):
        term = self.get_object()
        Term.objects.filter(school=term.school).update(is_current=False)
        term.is_current = True
        term.save(update_fields=['is_current', 'updated_at'])
        return Response(TermSerializer(term).data)
