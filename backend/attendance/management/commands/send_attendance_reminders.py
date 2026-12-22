from django.core.management.base import BaseCommand
from django.utils import timezone

from attendance.views import recent_weekday
from academics.models import ClassGroup
from attendance.models import AttendanceRecord
from core.email import send_email
from schools.models import Term


class Command(BaseCommand):
    help = 'Email class teachers whose class has no attendance marked for the latest weekday.'

    def add_arguments(self, parser):
        parser.add_argument('--date', help='Date to check (YYYY-MM-DD). Defaults to latest weekday.')

    def handle(self, *args, **options):
        today = timezone.localdate()
        if options.get('date'):
            from django.utils.dateparse import parse_date
            target = parse_date(options['date'])
        else:
            target = recent_weekday(today)

        sent = 0
        for term in Term.objects.filter(is_current=True).select_related('school'):
            if not (term.start_date <= target <= term.end_date):
                continue
            classes = (
                ClassGroup.objects.filter(school=term.school, students__status='ACTIVE')
                .distinct()
                .select_related('class_teacher')
            )
            for class_group in classes:
                marked = AttendanceRecord.objects.filter(
                    school=class_group.school,
                    student__class_group=class_group,
                    date=target,
                ).exists()
                if marked or not class_group.class_teacher or not class_group.class_teacher.email:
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
