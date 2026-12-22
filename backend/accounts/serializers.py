from rest_framework import serializers

from core.utils import generate_password, normalize_phone
from .models import User
from .permissions import MODULE_KEYS


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = [
            'id', 'name', 'email', 'phone', 'role', 'permissions',
            'is_active', 'created_at',
        ]


class UserCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=255)
    email = serializers.EmailField(required=False, allow_blank=True, allow_null=True)
    phone = serializers.CharField(max_length=32)
    role = serializers.ChoiceField(choices=['ADMIN', 'STAFF', 'TEACHER'])
    permissions = serializers.ListField(
        child=serializers.ChoiceField(choices=MODULE_KEYS),
        required=False,
        default=list,
    )
    password = serializers.CharField(
        write_only=True, required=False, allow_blank=True, min_length=6,
    )

    def validate_phone(self, value):
        try:
            phone = normalize_phone(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))
        if User.objects.filter(phone=phone).exists():
            raise serializers.ValidationError('A user with this phone number already exists.')
        return phone

    def validate_email(self, value):
        if not value:
            return None
        email = value.strip().lower()
        if User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError('A user with this email already exists.')
        return email

    def validate_permissions(self, value):
        if not isinstance(value, list):
            return []
        return [p for p in value if p in MODULE_KEYS]

    def create(self, validated_data):
        password = validated_data.pop('password', '') or ''
        generated = not password
        if generated:
            password = generate_password()
        self.initial_password = password
        self.password_generated = generated
        user = User(**validated_data)
        user.set_password(password)
        user.save()
        return user


class UserUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=255, required=False)
    email = serializers.EmailField(required=False, allow_blank=True, allow_null=True)
    phone = serializers.CharField(max_length=32, required=False)
    is_active = serializers.BooleanField(required=False)
    permissions = serializers.ListField(
        child=serializers.ChoiceField(choices=MODULE_KEYS),
        required=False,
    )
    password = serializers.CharField(
        write_only=True, required=False, allow_blank=True, min_length=6,
    )

    def validate_phone(self, value):
        try:
            phone = normalize_phone(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))
        qs = User.objects.filter(phone=phone)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('A user with this phone number already exists.')
        return phone

    def validate_email(self, value):
        if not value:
            return None
        email = value.strip().lower()
        qs = User.objects.filter(email__iexact=email)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('A user with this email already exists.')
        return email

    def update(self, instance, validated_data):
        password = validated_data.pop('password', None)
        for field, value in validated_data.items():
            setattr(instance, field, value)
        if password:
            instance.set_password(password)
        instance.save()
        return instance


class RegisterSchoolSerializer(serializers.Serializer):
    school_name = serializers.CharField(max_length=255)
    school_address = serializers.CharField(required=False, allow_blank=True, default='')
    admin_name = serializers.CharField(max_length=255)
    email = serializers.EmailField()
    phone = serializers.CharField(max_length=32)
    password = serializers.CharField(min_length=6)
    term_name = serializers.ChoiceField(choices=['FIRST', 'SECOND', 'THIRD'])
    term_academic_year = serializers.CharField(max_length=20)
    term_start_date = serializers.DateField()
    term_end_date = serializers.DateField()

    def validate_email(self, value):
        email = value.strip().lower()
        if User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError('A user with this email already exists.')
        return email

    def validate_phone(self, value):
        try:
            phone = normalize_phone(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc))
        if User.objects.filter(phone=phone).exists():
            raise serializers.ValidationError('A user with this phone number already exists.')
        return phone

    def validate(self, attrs):
        if attrs['term_start_date'] >= attrs['term_end_date']:
            raise serializers.ValidationError({'term_end_date': 'Term end date must be after start date.'})
        if not attrs['term_academic_year'].strip():
            raise serializers.ValidationError({'term_academic_year': 'Academic year is required.'})
        return attrs


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField()
    new_password = serializers.CharField(min_length=6)
