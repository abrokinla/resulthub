import io
import ipaddress
import re
import random
import socket
from urllib.error import HTTPError
from urllib.parse import urljoin, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response

from academics.access import can_manage_class_subject
from academics.models import ClassSubject
from accounts.permissions import has_module
from schools.models import Term
from .models import CurriculumWeek, Question
from .serializers import CurriculumWeekSerializer, QuestionSerializer


class CanManageQuestionBank(BasePermission):
    message = 'Question bank access required.'

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated or not user.school_id:
            return False
        if user.role == 'ADMIN':
            return True
        if user.role == 'STAFF':
            return has_module(user, 'questionbank') or has_module(user, 'academics')
        return user.role == 'TEACHER'


def _can_use_questionbank(user, class_subject):
    if user.role == 'ADMIN':
        return True
    if user.role == 'STAFF':
        return has_module(user, 'questionbank') or has_module(user, 'academics')
    if user.role == 'TEACHER':
        return can_manage_class_subject(user, class_subject)
    return False


def _get_class_subject(user, class_subject_id):
    return get_object_or_404(
        ClassSubject.objects.select_related(
            'class_group', 'subject', 'teacher', 'class_group__school__config'
        ),
        pk=class_subject_id,
        class_group__school_id=user.school_id,
    )


class CurriculumWeekViewSet(viewsets.ModelViewSet):
    serializer_class = CurriculumWeekSerializer
    permission_classes = [CanManageQuestionBank]

    def get_queryset(self):
        user = self.request.user
        qs = CurriculumWeek.objects.filter(
            class_subject__class_group__school_id=user.school_id
        ).select_related(
            'class_subject', 'class_subject__subject', 'class_subject__class_group',
            'class_subject__teacher', 'class_subject__class_group__class_teacher',
            'term', 'covered_by',
        ).prefetch_related('questions')
        class_subject = self.request.query_params.get('class_subject')
        if class_subject:
            qs = qs.filter(class_subject_id=class_subject)
        term = self.request.query_params.get('term')
        if term:
            qs = qs.filter(term_id=term)
        if user.role == 'TEACHER':
            qs = qs.filter(
                Q(class_subject__teacher=user)
                | Q(class_subject__class_group__class_teacher=user)
            )
        return qs.order_by('week_number')

    def perform_create(self, serializer):
        class_subject = serializer.validated_data.get('class_subject')
        if not can_manage_class_subject(self.request.user, class_subject):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied('You cannot manage this subject.')
        serializer.save()

    def perform_update(self, serializer):
        class_subject = serializer.instance.class_subject
        if not can_manage_class_subject(self.request.user, class_subject):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied('You cannot manage this subject.')
        target = serializer.validated_data.get('class_subject')
        if target and target.pk != class_subject.pk and not can_manage_class_subject(self.request.user, target):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied('You cannot manage this subject.')
        serializer.save()

    def perform_destroy(self, instance):
        if not can_manage_class_subject(self.request.user, instance.class_subject):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied('You cannot manage this subject.')
        instance.delete()

    @action(detail=False, methods=['post'], url_path='generate')
    def generate(self, request):
        from django.shortcuts import get_object_or_404
        class_subject_id = request.data.get('class_subject')
        term_id = request.data.get('term')
        if not class_subject_id or not term_id:
            return Response(
                {'error': 'class_subject and term are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        class_subject = get_object_or_404(
            ClassSubject.objects.select_related('class_group', 'subject'),
            pk=class_subject_id,
            class_group__school_id=request.user.school_id,
        )
        if not can_manage_class_subject(request.user, class_subject):
            return Response({'error': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
        term = get_object_or_404(Term, pk=term_id, school_id=request.user.school_id)
        weeks_meta = term.meta['weeks']
        existing = set(
            CurriculumWeek.objects.filter(
                class_subject=class_subject, term=term
            ).values_list('week_number', flat=True)
        )
        to_create = [
            CurriculumWeek(
                term=term,
                class_subject=class_subject,
                week_number=w['number'],
                topic='',
            )
            for w in weeks_meta
            if w['number'] not in existing
        ]
        if to_create:
            CurriculumWeek.objects.bulk_create(to_create)
        weeks = CurriculumWeek.objects.filter(
            class_subject=class_subject, term=term
        ).select_related('class_subject__subject', 'class_subject__class_group', 'covered_by')
        return Response(CurriculumWeekSerializer(weeks, many=True).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], url_path='toggle-covered')
    def toggle_covered(self, request, pk=None):
        week = self.get_object()
        if not can_manage_class_subject(request.user, week.class_subject):
            return Response({'error': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
        week.is_covered = not week.is_covered
        if week.is_covered:
            week.covered_at = timezone.now()
            week.covered_by = request.user
        else:
            week.covered_at = None
            week.covered_by = None
        week.save(update_fields=['is_covered', 'covered_at', 'covered_by', 'updated_at'])
        return Response(CurriculumWeekSerializer(week, context={'request': request}).data)


class QuestionViewSet(viewsets.ModelViewSet):
    serializer_class = QuestionSerializer
    permission_classes = [CanManageQuestionBank]

    def get_queryset(self):
        user = self.request.user
        qs = Question.objects.filter(
            curriculum_week__class_subject__class_group__school_id=user.school_id
        ).select_related(
            'curriculum_week',
            'curriculum_week__class_subject',
            'curriculum_week__class_subject__subject',
            'curriculum_week__class_subject__class_group',
            'curriculum_week__class_subject__teacher',
            'curriculum_week__class_subject__class_group__class_teacher',
        )
        week = self.request.query_params.get('week')
        if week:
            qs = qs.filter(curriculum_week_id=week)
        class_subject = self.request.query_params.get('class_subject')
        if class_subject:
            qs = qs.filter(curriculum_week__class_subject_id=class_subject)
        term = self.request.query_params.get('term')
        if term:
            qs = qs.filter(curriculum_week__term_id=term)
        search = (self.request.query_params.get('search') or '').strip()
        if search:
            qs = qs.filter(question_text__icontains=search)
        if user.role == 'TEACHER':
            qs = qs.filter(
                Q(curriculum_week__class_subject__teacher=user)
                | Q(curriculum_week__class_subject__class_group__class_teacher=user)
            )
        return qs.order_by('curriculum_week__week_number', 'created_at')

    def _check(self, class_subject):
        if not can_manage_class_subject(self.request.user, class_subject):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied('You cannot manage questions for this subject.')

    def perform_create(self, serializer):
        week = serializer.validated_data['curriculum_week']
        self._check(week.class_subject)
        serializer.save(created_by=self.request.user)

    def perform_update(self, serializer):
        current_week = serializer.instance.curriculum_week
        self._check(current_week.class_subject)
        target_week = serializer.validated_data.get('curriculum_week')
        if target_week and target_week.pk != current_week.pk:
            self._check(target_week.class_subject)
        serializer.save()

    def perform_destroy(self, instance):
        self._check(instance.curriculum_week.class_subject)
        instance.delete()


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _is_public_http_url(url):
    try:
        parsed = urlparse(url)
        if parsed.scheme not in ('http', 'https') or not parsed.hostname:
            return False
        port = parsed.port or (443 if parsed.scheme == 'https' else 80)
        infos = socket.getaddrinfo(parsed.hostname, port, type=socket.SOCK_STREAM)
    except (OSError, ValueError):
        return False
    if not infos:
        return False
    for info in infos:
        try:
            address = ipaddress.ip_address(info[4][0])
        except ValueError:
            return False
        if not address.is_global:
            return False
    return True


def _fetch_image(url, timeout=5, max_bytes=5 * 1024 * 1024):
    """Fetch a user-supplied image only from public HTTP(S) hosts."""
    for _ in range(4):
        if not _is_public_http_url(url):
            return None
        opener = build_opener(_NoRedirect)
        request = Request(url, headers={'User-Agent': 'ResultHub/1.0'})
        try:
            with opener.open(request, timeout=timeout) as response:
                content_type = (response.headers.get('Content-Type') or '').lower()
                if not content_type.startswith('image/'):
                    return None
                data = response.read(max_bytes + 1)
                if len(data) > max_bytes:
                    return None
                return data
        except HTTPError as exc:
            if exc.code not in (301, 302, 303, 307, 308):
                return None
            location = exc.headers.get('Location')
            if not location:
                return None
            url = urljoin(url, location)
        except Exception:
            return None
    return None


def _selected_questions(user, class_subject, term, count, mode):
    qs = Question.objects.filter(
        curriculum_week__class_subject=class_subject,
        curriculum_week__term=term,
    ).select_related('curriculum_week')
    all_questions = list(qs)
    if mode == 'random':
        if count and count < len(all_questions):
            return random.sample(all_questions, count)
        random.shuffle(all_questions)
        return all_questions[:count] if count else all_questions
    return all_questions[:count] if count else all_questions


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def random_questions(request):
    user = request.user
    class_subject_id = request.query_params.get('class_subject')
    term_id = request.query_params.get('term')
    if not class_subject_id or not term_id:
        return Response(
            {'error': 'class_subject and term are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    class_subject = _get_class_subject(user, class_subject_id)
    if not _can_use_questionbank(user, class_subject):
        return Response({'error': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
    term = get_object_or_404(Term, pk=term_id, school_id=user.school_id)
    try:
        count = int(request.query_params.get('count', 10))
    except (TypeError, ValueError):
        return Response({'error': 'count must be a number.'}, status=status.HTTP_400_BAD_REQUEST)
    if count < 1 or count > 200:
        return Response({'error': 'count must be between 1 and 200.'}, status=status.HTTP_400_BAD_REQUEST)
    mode = request.query_params.get('mode', 'random')
    questions = _selected_questions(user, class_subject, term, count, mode)
    return Response({
        'class_subject': str(class_subject.id),
        'term': str(term.id),
        'count': len(questions),
        'questions': QuestionSerializer(questions, many=True).data,
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def export_docx(request):
    user = request.user
    class_subject_id = request.query_params.get('class_subject')
    term_id = request.query_params.get('term')
    if not class_subject_id or not term_id:
        return Response(
            {'error': 'class_subject and term are required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    class_subject = _get_class_subject(user, class_subject_id)
    if not _can_use_questionbank(user, class_subject):
        return Response({'error': 'Permission denied.'}, status=status.HTTP_403_FORBIDDEN)
    term = get_object_or_404(Term, pk=term_id, school_id=user.school_id)
    raw_count = request.query_params.get('count')
    if raw_count in (None, ''):
        count = 0
    else:
        try:
            count = int(raw_count)
        except (TypeError, ValueError):
            return Response({'error': 'count must be a number.'}, status=status.HTTP_400_BAD_REQUEST)
    if count < 0 or count > 200:
        return Response({'error': 'count must be between 0 and 200.'}, status=status.HTTP_400_BAD_REQUEST)
    mode = request.query_params.get('mode', 'random')
    title = (request.query_params.get('title') or 'Examination').strip()
    include_answers = request.query_params.get('answers', '1') not in ('0', 'false', 'False')
    questions = _selected_questions(user, class_subject, term, count, mode)

    from docx import Document
    from docx.shared import Pt, Inches
    from docx.enum.text import WD_ALIGN_PARAGRAPH

    document = Document()
    style = document.styles['Normal']
    style.font.name = 'Calibri'
    style.font.size = Pt(11)

    school = class_subject.class_group.school
    heading = document.add_heading(school.name, level=1)
    heading.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p = document.add_paragraph(f'{class_subject.class_group.name} — {class_subject.subject.name}')
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p = document.add_paragraph(f'{title} — {term.get_name_display()}, {term.academic_year}')
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    document.add_paragraph('')

    letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    for index, question in enumerate(questions, start=1):
        qp = document.add_paragraph()
        run = qp.add_run(f'{index}. {question.question_text}')
        run.bold = True
        if question.image_url:
            image_bytes = _fetch_image(question.image_url)
            if image_bytes:
                try:
                    document.add_picture(io.BytesIO(image_bytes), width=Inches(3.5))
                except Exception:
                    document.add_paragraph(f'[Image: {question.image_url}]')
            else:
                document.add_paragraph(f'[Image: {question.image_url}]')
        for opt_index, option in enumerate(question.options or []):
            letter = letters[opt_index] if opt_index < len(letters) else str(opt_index + 1)
            document.add_paragraph(f'{letter}. {option}', style='List Paragraph')
        document.add_paragraph('')

    if include_answers:
        document.add_page_break()
        document.add_heading('Answer Key', level=2)
        for index, question in enumerate(questions, start=1):
            correct = ''
            opts = question.options or []
            if 0 <= question.correct_index < len(opts):
                correct = f'{letters[question.correct_index]}. {opts[question.correct_index]}'
            document.add_paragraph(f'{index}. {correct}')

    output = io.BytesIO()
    document.save(output)
    output.seek(0)
    safe_name = re.sub(r'[^A-Za-z0-9_-]+', '_', f'{class_subject.class_group.name}_{class_subject.subject.name}_{title}').strip('_')
    response = HttpResponse(
        output.read(),
        content_type='application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    response['Content-Disposition'] = f'attachment; filename="{safe_name}.docx"'
    return response
