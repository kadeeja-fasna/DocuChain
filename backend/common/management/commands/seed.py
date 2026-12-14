"""Fill a fresh database with demo data. Owner: Accounts & Auth.

    python manage.py seed
    python manage.py seed --password Demo@2026
    python manage.py seed --reset          # delete the demo users first

Demo users are always created. Documents, notifications and audit rows are
added only when Person B / Person C have defined those models, so this command
never blocks another person's work.
"""

import hashlib
import re

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand

from accounts.models import User

DEMO_USERS = [
    # username, email, full name, role, workspace
    ("admin", "admin@docuchain.local", "Ada Admin", User.Role.ADMIN, "DocuChain"),
    (
        "reviewer",
        "reviewer@docuchain.local",
        "Ravi Reviewer",
        User.Role.REVIEWER,
        "Verification desk",
    ),
    ("asha", "asha@example.com", "Asha K", User.Role.MEMBER, "Personal workspace"),
    ("rahul", "rahul@example.com", "Rahul M", User.Role.MEMBER, "Legal team"),
]

DEMO_DOCUMENTS = [
    ("Degree Certificate.pdf", "verified", "education"),
    ("Employment Contract.pdf", "pending", "employment"),
    ("Property Deed.pdf", "rejected", "property"),
]


class Command(BaseCommand):
    help = "Create demo users (and demo documents/logs when those apps exist)."

    def add_arguments(self, parser):
        parser.add_argument("--password", default="Demo@2026")
        parser.add_argument(
            "--reset",
            action="store_true",
            help="Delete the demo users and their data before seeding.",
        )

    def handle(self, *args, **options):
        password = options["password"]
        self.verbosity = options.get("verbosity", 1)

        if options["reset"]:
            usernames = [row[0] for row in DEMO_USERS]
            removed = User.objects.filter(username__in=usernames).delete()
            self._say(f"removed demo users: {removed[0]} objects")

        users = self._seed_users(password)
        self._seed_documents(users)
        self._seed_notifications(users)
        self._seed_chain(users)
        self._seed_audit(users)

        self._say(self.style.SUCCESS("seed complete"))
        self._say("sign in with: " + ", ".join(user.username for user in users.values()))
        self._say(f"password: {password}")

    # -- output ----------------------------------------------------------------

    def _say(self, message):
        if getattr(self, "verbosity", 1):
            self.stdout.write(message)

    # -- users -----------------------------------------------------------------

    def _seed_users(self, password):
        users = {}
        for username, email, full_name, role, workspace in DEMO_USERS:
            first, _, last = full_name.partition(" ")
            user, created = User.objects.get_or_create(
                username=username,
                defaults={
                    "email": email,
                    "first_name": first,
                    "last_name": last,
                    "role": role,
                    "workspace": workspace,
                },
            )
            changed = False
            for field, value in (
                ("email", email),
                ("role", role),
                ("workspace", workspace),
                ("first_name", first),
                ("last_name", last),
            ):
                if getattr(user, field) != value:
                    setattr(user, field, value)
                    changed = True
            if created or not user.check_password(password):
                user.set_password(password)
                changed = True
            if changed:
                user.save()
            users[username] = user
            self._say(
                f"  user {username:<9} {role:<9} {'created' if created else 'updated'}"
            )
        return users

    # -- optional: documents ---------------------------------------------------

    def _seed_documents(self, users):
        try:
            from documents.models import Document
        except Exception:
            self._say("  documents app has no models yet - skipped")
            return

        fields = {f.name for f in Document._meta.get_fields()}
        if not {"owner", "title", "file"}.issubset(fields):
            self._say("  documents.Document shape not ready - skipped")
            return

        owner = users["asha"]
        for title, status, category in DEMO_DOCUMENTS:
            if Document.objects.filter(owner=owner, title=title).exists():
                continue
            payload = f"%PDF-1.4\n% DocuChain demo: {title}\n".encode()
            slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
            kwargs = {
                "owner": owner,
                "title": title,
                "file": ContentFile(payload, name=f"{slug}.pdf"),
            }
            if "sha256" in fields:
                kwargs["sha256"] = hashlib.sha256(payload).hexdigest()
            if "fingerprint" in fields:
                kwargs["fingerprint"] = hashlib.sha256(payload).hexdigest()
            if "size" in fields:
                kwargs["size"] = len(payload)
            if "status" in fields:
                kwargs["status"] = status
            if "category" in fields:
                kwargs["category"] = category
            try:
                Document.objects.create(**kwargs)
                self._say(f"  document {title} ({status})")
            except Exception as error:  # a half-built model must not stop seeding
                self.stderr.write(f"  document {title} skipped: {error}")

    # -- optional: notifications -----------------------------------------------

    def _seed_notifications(self, users):
        try:
            from notifications.models import Notification
        except Exception:
            return

        fields = {f.name for f in Notification._meta.get_fields()}
        if not {"user", "message"}.issubset(fields):
            return

        for user in (users["asha"], users["rahul"]):
            if Notification.objects.filter(user=user).exists():
                continue
            kwargs = {"user": user, "message": "Welcome to DocuChain."}
            if "type" in fields:
                kwargs["type"] = "system"
            try:
                Notification.objects.create(**kwargs)
            except Exception:
                return

    # -- optional: blockchain chain -------------------------------------------

    def _seed_chain(self, users):
        """Anchor every demo document that is already verified.

        This makes the explorer show real rows immediately after seeding,
        without inventing a second mock chain in the browser.
        """

        try:
            from blockchain.models import Anchor
            from blockchain.services import anchor_document
            from documents.models import Document
        except Exception:
            self._say("  blockchain app is not ready - skipped")
            return

        existing = set(
            Anchor.objects.exclude(document__isnull=True).values_list(
                "document_id", flat=True
            )
        )
        verified = Document.objects.filter(status="verified").exclude(
            pk__in=existing
        )
        for document in verified:
            try:
                block, _anchor, _record = anchor_document(
                    document,
                    actor=users["admin"],
                )
                self._say(
                    f"  anchored {document.display_name} in block #{block.height}"
                )
            except Exception as error:
                self.stderr.write(
                    f"  anchor {document.display_name} skipped: {error}"
                )

    # -- optional: audit log ---------------------------------------------------

    def _seed_audit(self, users):
        try:
            from audit.models import log_event
        except Exception:
            return
        try:
            log_event(
                actor=users["admin"],
                action="seed",
                target="demo data",
                description="Demo data created by manage.py seed.",
            )
        except Exception as error:
            self.stderr.write(f"  audit log skipped: {error}")
