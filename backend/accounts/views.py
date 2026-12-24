from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from core.utils import phone_search_variants
from schools.models import DEFAULT_RATING_SCALE, School, SchoolConfig, Term
from schools.serializers import SchoolSerializer, TermSerializer
from schools.utils import unique_school_code, unique_school_slug
from .models import User
from .permissions import MODULE_KEYS, IsSchoolAdmin, is_admin
from .serializers import (
    ChangePasswordSerializer,
    RegisterSchoolSerializer,
    UserCreateSerializer,
    UserSerializer,
    UserUpdateSerializer,
)


def user_payload(user):
    data = UserSerializer(user).data
    data['school'] = SchoolSerializer(user.school).data if user.school else None
    if user.role == 'STUDENT':
        student = getattr(user, 'student_profile', None)
        if student:
            data['student'] = {
                'id': str(student.id),
                'reg_number': student.reg_number,
                'class_id': str(student.class_group_id),
                'class_name': student.class_group.name,
                'parent_phone': student.parent_phone,
            }
    return data


def _tokens_for(user):
    refresh = RefreshToken.for_user(user)
    return {
        'access': str(refresh.access_token),
        'refresh': str(refresh),
    }


@api_view(['POST'])
@permission_classes([AllowAny])
def register_school(request):
    serializer = RegisterSchoolSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data

    with transaction.atomic():
        school = School.objects.create(
            name=data['school_name'].strip(),
            slug=unique_school_slug(data['school_name']),
            code=unique_school_code(data['school_name']),
            email=data['email'],
            phone=data['phone'],
            address=data.get('school_address', '').strip(),
        )
        SchoolConfig.objects.create(school=school, rating_scale=DEFAULT_RATING_SCALE)
        admin = User(
            school=school,
            name=data['admin_name'].strip(),
            email=data['email'],
            phone=data['phone'],
            role='ADMIN',
        )
        admin.set_password(data['password'])
        admin.save()
        term = Term.objects.create(
            school=school,
            name=data['term_name'],
            academic_year=data['term_academic_year'].strip(),
            start_date=data['term_start_date'],
            end_date=data['term_end_date'],
            is_current=True,
        )

    tokens = _tokens_for(admin)
    return Response({
        **tokens,
        'user': user_payload(admin),
        'term': TermSerializer(term).data,
    }, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([AllowAny])
def login(request):
    identifier = str(request.data.get('identifier', '')).strip()
    password = request.data.get('password', '')
    if not identifier or not password:
        return Response(
            {'error': 'Email/phone/registration number and password are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = None
    if '@' in identifier:
        user = User.objects.select_related('school').filter(email__iexact=identifier).first()
    else:
        for variant in phone_search_variants(identifier):
            user = User.objects.select_related('school').filter(phone=variant).first()
            if user:
                break
        if not user:
            from academics.models import Student
            student = Student.objects.select_related('user', 'user__school').filter(
                reg_number__iexact=identifier
            ).first()
            if student and student.user:
                user = student.user

    if not user or not user.is_active or not user.check_password(password):
        return Response({'error': 'Invalid credentials.'}, status=status.HTTP_401_UNAUTHORIZED)

    return Response({
        **_tokens_for(user),
        'user': user_payload(user),
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def me(request):
    return Response(user_payload(request.user))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def change_password(request):
    serializer = ChangePasswordSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    user = request.user
    if not user.check_password(serializer.validated_data['current_password']):
        return Response({'error': 'Current password is incorrect.'}, status=status.HTTP_400_BAD_REQUEST)
    user.set_password(serializer.validated_data['new_password'])
    user.save(update_fields=['password', 'updated_at'])
    return Response({'status': 'ok'})


class UserListCreateView(APIView):
    permission_classes = [IsSchoolAdmin]

    def get(self, request):
        qs = User.objects.filter(school_id=request.user.school_id)
        role = request.query_params.get('role')
        if role:
            qs = qs.filter(role=role)
        search = (request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(name__icontains=search)
        return Response(UserSerializer(qs, many=True).data)

    def post(self, request):
        serializer = UserCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save(school=request.user.school)
        data = UserSerializer(user).data
        if getattr(serializer, 'password_generated', False):
            data['initial_password'] = serializer.initial_password
        return Response(data, status=status.HTTP_201_CREATED)


class UserDetailView(APIView):
    permission_classes = [IsSchoolAdmin]

    def get_object(self, request, pk):
        return get_object_or_404(User, pk=pk, school_id=request.user.school_id)

    def get(self, request, pk):
        return Response(UserSerializer(self.get_object(request, pk)).data)

    def patch(self, request, pk):
        user = self.get_object(request, pk)
        serializer = UserUpdateSerializer(user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        if user.pk == request.user.pk and serializer.validated_data.get('is_active') is False:
            return Response(
                {'error': 'You cannot deactivate your own account.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        serializer.save()
        return Response(UserSerializer(user).data)

    def delete(self, request, pk):
        user = self.get_object(request, pk)
        if user.pk == request.user.pk:
            return Response({'error': 'You cannot deactivate your own account.'}, status=status.HTTP_400_BAD_REQUEST)
        user.is_active = False
        user.save(update_fields=['is_active', 'updated_at'])
        return Response(status=status.HTTP_204_NO_CONTENT)
