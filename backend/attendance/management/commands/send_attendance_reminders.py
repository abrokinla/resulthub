from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone
from django.utils.dateparse import parse_date

from attendance.views import recent_weekday
from academics.models import ClassGroup, Student
from attendance.models import AttendanceRecord
from core.email import send_email
from schools.models import School, Term


class Command(BaseCommand):
    help = 'Email class teachers whose class has no attendance marked for the latest weekday.'

    def add_arguments(self, parser):
        parser.add_argument('--date', help='Date to check (YYYY-MM-DD). Defaults to latest weekday.')

    def handle(self, *args, **options):
        today = timezone.localdate()
        if options.get('date'):
            target = parse_date(options['date'])
            if not target:
                raise CommandError('Invalid --date. Use YYYY-MM-DD.')
        else:
            target = recent_weekday(today)

        sent = 0
        for school in School.objects.all():
            current = Term.objects.filter(school=school, is_current=True).first()
            if current and not (current.start_date <= target <= current.end_date):
                continue
            classes = list(
                ClassGroup.objects.filter(school=school, students__status='ACTIVE')
                .distinct()
                .select_related('class_teacher')
                .order_by('order', 'name')
            )
            active_by_class = {}
            for class_id, student_id in Student.objects.filter(
                school=school,
                class_group_id__in=[cg.id for cg in classes],
                status='ACTIVE',
            ).values_list('class_group_id', 'id'):
                active_by_class.setdefault(class_id, set()).add(student_id)
            marked_by_class = {}
            for class_id, student_id in AttendanceRecord.objects.filter(
                school=school,
                date=target,
                student__class_group_id__in=[cg.id for cg in classes],
            ).values_list('student__class_group_id', 'student_id'):
                marked_by_class.setdefault(class_id, set()).add(student_id)
            for class_group in classes:
                active_ids = active_by_class.get(class_group.id, set())
                if not active_ids or active_ids.issubset(marked_by_class.get(class_group.id, set())):
                    continue
                if not class_group.class_teacher or not class_group.class_teacher.email:
                    continue
                send_email(
                    to=class_group.class_teacher.email,
                    subject=f'Attendance reminder — {class_group.name} ({target.isoformat()})',
                    html_body=(
                        f'<p>Hello {class_group.class_teacher.name},</p>'
                        f'<p>Attendance for <b>{class_group.name}</b> has not been marked for '
                        f'<b>{target.strftime("%A, %d %B %Y")}</b>.</p>'
                        f'<p>Please mark it in ResultHub.</p>'
                    ),
                )
                sent += 1
        self.stdout.write(self.style.SUCCESS(f'Attendance reminders sent: {sent}'))
